"""Service de snapshot : sonde compilée, cache et sentinelle de corpus.

Le document servi par ``/api/snapshot`` est produit par la sonde TypeScript
compilée. Le service ne fabrique jamais de document hors ligne : il conserve
le dernier bon document et le sert pendant qu'une sonde défaillante est
réessayée. La couche HTTP (040) retombe sur le catalogue embarqué quand aucun
document n'a encore été construit.
"""

from __future__ import annotations

import json
import logging
import os
import shutil
import subprocess
import threading
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from apps.engine.constants import PROJECT_ROOT
from apps.engine.infra.postgres import get_postgres_connection

__all__ = [
    "SNAPSHOT_MIN_REFRESH_INTERVAL_S",
    "SNAPSHOT_NEGATIVE_BACKOFF_S",
    "SNAPSHOT_STDERR_TAIL_CHARACTERS",
    "SnapshotProbeError",
    "SnapshotService",
    "SnapshotStateSummary",
    "parse_probe_document",
]

LOGGER = logging.getLogger(__name__)

SNAPSHOT_MIN_REFRESH_INTERVAL_S = 5.0
SNAPSHOT_NEGATIVE_BACKOFF_S = 20.0
SNAPSHOT_STDERR_TAIL_CHARACTERS = 400
SNAPSHOT_SENTINEL_INTERVAL_S = 30.0
SNAPSHOT_SAFETY_TTL_S = 600.0
SNAPSHOT_PROBE_TIMEOUT_S = 45.0

_TS_PROBE_PATH = PROJECT_ROOT / "apps" / "web" / "scripts" / "snapshot-probe.ts"
_STOP_JOIN_TIMEOUT_S = 5.0
_MATCHED_KEYS = (
    "matchedruns",
    "matchedruncount",
    "matchedrun",
    "matchedcount",
    "matched",
)
_UNMATCHED_KEYS = (
    "unmatchedruns",
    "unmatchedruncount",
    "unmatchedrun",
    "unmatchedcount",
    "unmatched",
)


class SnapshotProbeError(RuntimeError):
    """La sonde est absente, a échoué ou a produit une sortie illisible."""


@dataclass(frozen=True)
class SnapshotStateSummary:
    """État observable du service, sans exposer le document lui-même."""

    probe_available: bool = False
    snapshot_ready: bool = False
    refreshing: bool = False
    document_bytes: int = 0
    matched_runs: int = 0
    unmatched_runs: int = 0
    corpus_signature: tuple[int, str | None] | None = None
    last_refresh_at: str | None = None
    last_error: str | None = None
    stale: bool = False

    @property
    def available(self) -> bool:
        return self.probe_available

    @property
    def ready(self) -> bool:
        return self.snapshot_ready

    @property
    def document_ready(self) -> bool:
        return self.snapshot_ready

    @property
    def signature(self) -> str | None:
        if self.corpus_signature is None:
            return None
        count, updated_at = self.corpus_signature
        return f"{count}:{updated_at or ''}"

    def as_dict(self) -> dict[str, Any]:
        return {
            "probe_available": self.probe_available,
            "snapshot_ready": self.snapshot_ready,
            "refreshing": self.refreshing,
            "document_bytes": self.document_bytes,
            "matched_runs": self.matched_runs,
            "unmatched_runs": self.unmatched_runs,
            "corpus_signature": list(self.corpus_signature)
            if self.corpus_signature is not None
            else None,
            "last_refresh_at": self.last_refresh_at,
            "last_error": self.last_error,
            "stale": self.stale,
        }

    def __getitem__(self, key: str) -> Any:
        return getattr(self, key)


def parse_probe_document(probe_stdout: str | bytes) -> tuple[bytes, int, int]:
    """Valide la sortie de la sonde et en extrait les compteurs de runs.

    La charge utile complète est conservée telle quelle : c'est elle que
    ``/api/snapshot`` sert, et les compteurs ne servent qu'au résumé d'état.
    Une sortie vide ou illisible est une panne de sonde, pas un document.
    """

    raw = probe_stdout.encode("utf-8") if isinstance(probe_stdout, str) else bytes(probe_stdout)
    if not raw.strip():
        raise SnapshotProbeError("sortie de sonde vide")
    text = raw.decode("utf-8", errors="replace").strip()
    payload = _load_json(text)
    if payload is None:
        lines = [line for line in text.splitlines() if line.strip()]
        parsed_lines = [_load_json(line) for line in lines]
        parsed_lines = [line for line in parsed_lines if line is not None]
        if not parsed_lines:
            raise SnapshotProbeError("sortie de sonde illisible")
        matched = 0
        unmatched = 0
        for line in parsed_lines:
            line_matched, line_unmatched = _run_counts(line)
            matched = max(matched, line_matched)
            unmatched = max(unmatched, line_unmatched)
        return raw, matched, unmatched

    matched, unmatched = _run_counts(payload)
    return raw, matched, unmatched


def _load_json(text: str) -> Any:
    try:
        return json.loads(text)
    except (json.JSONDecodeError, TypeError):
        return None


def _normalized_key(key: object) -> str:
    return "".join(character for character in str(key).lower() if character.isalnum())


def _integer(value: object) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str):
        try:
            return int(value.strip())
        except ValueError:
            return None
    return None


def _count_in(value: object, keys: Sequence[str]) -> int | None:
    if isinstance(value, Mapping):
        normalized = {_normalized_key(key): item for key, item in value.items()}
        for key in keys:
            if key in normalized:
                found = _count_in(normalized[key], keys)
                if found is not None:
                    return found
        for key in ("count", "total", "value", "n"):
            if key in normalized:
                found = _count_in(normalized[key], keys)
                if found is not None:
                    return found
        return None
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes, bytearray)):
        return len(value)
    return _integer(value)


def _run_counts(payload: Any) -> tuple[int, int]:
    if not isinstance(payload, Mapping):
        return 0, 0
    matched = _count_in(payload, _MATCHED_KEYS)
    unmatched = _count_in(payload, _UNMATCHED_KEYS)
    if matched is None and unmatched is None:
        for key in (
            "stats",
            "counts",
            "summary",
            "meta",
            "metadata",
            "wrapper",
            "document",
            "snapshot",
            "payload",
            "data",
        ):
            normalized = {_normalized_key(item): value for item, value in payload.items()}
            nested = normalized.get(key)
            if isinstance(nested, Mapping):
                matched = _count_in(nested, _MATCHED_KEYS)
                unmatched = _count_in(nested, _UNMATCHED_KEYS)
                if matched is not None or unmatched is not None:
                    break
    return int(matched or 0), int(unmatched or 0)


def _setting(settings: Any, name: str, default: Any = None) -> Any:
    if isinstance(settings, Mapping):
        return settings.get(name, default)
    return getattr(settings, name, default)


def _dsn_of(settings: Any) -> str:
    value = _setting(settings, "postgres_dsn", "")
    if hasattr(value, "get_secret_value"):
        try:
            return str(value.get_secret_value())
        except Exception:  # pragma: no cover - secrets opaques
            return ""
    return str(value or "")


def _corpus_signature(settings: Any) -> tuple[int, str | None] | None:
    """Lit le couple (nombre d'expériences, dernière mise à jour) dans PG."""

    if not _dsn_of(settings):
        return None
    connection: Any = None
    try:
        connection = get_postgres_connection(settings)
        cursor = connection.cursor()
        try:
            cursor.execute("SELECT COUNT(*), MAX(updated_at) FROM experiments")
            row = cursor.fetchone()
        finally:
            close = getattr(cursor, "close", None)
            if callable(close):
                close()
        if row is None:
            return (0, None)
        count = _integer(row[0]) or 0
        updated = row[1]
        if isinstance(updated, datetime):
            updated_text = updated.astimezone(UTC).isoformat()
        elif updated is None:
            updated_text = None
        else:
            updated_text = str(updated)
        return (count, updated_text)
    except Exception as error:  # noqa: BLE001 - dégradation volontaire
        LOGGER.warning("signature du corpus indisponible : %s", error)
        return None
    finally:
        close = getattr(connection, "close", None)
        if callable(close):
            try:
                close()
            except Exception:  # pragma: no cover - fermeture best-effort
                pass


def _iso_now() -> str:
    return datetime.now(UTC).isoformat()


class SnapshotService:
    """Sonde + cache stale-while-failure pour ``GET /api/snapshot``."""

    def __init__(
        self,
        settings: Any,
        *,
        probe: Callable[[], str | bytes] | None = None,
        probe_runner: Callable[[], str | bytes] | None = None,
        subprocess_runner: Callable[..., Any] | None = None,
        clock: Callable[[], float] | None = None,
        sleep: Callable[[float], None] | None = None,
    ) -> None:
        self.settings = settings
        self._probe = probe if probe is not None else probe_runner
        self._subprocess_runner = subprocess_runner or subprocess.run
        self._clock = clock or time.monotonic
        self._sleep = sleep or time.sleep
        self._lock = threading.RLock()
        self._document: bytes | None = None
        self._matched_runs = 0
        self._unmatched_runs = 0
        self._signature: tuple[int, str | None] | None = None
        self._last_refresh_at: str | None = None
        self._last_success_at: float | None = None
        self._last_attempt_at: float | None = None
        self._negative_until = 0.0
        self._last_error: str | None = None
        self._refreshing = False
        self._thread: threading.Thread | None = None
        self._stop_event = threading.Event()
        self._started = False
        self._probe_missing_logged = False

    @property
    def probe_available(self) -> bool:
        if self._probe is not None:
            return True
        return self._resolve_probe() is not None

    @property
    def snapshot_ready(self) -> bool:
        with self._lock:
            return self._document is not None

    @property
    def document(self) -> bytes | None:
        with self._lock:
            return self._document

    def request_document(self) -> bytes | None:
        """Renvoie le dernier bon document, en rafraîchissant si nécessaire."""

        with self._lock:
            document = self._document
            expired = self._is_expired()
        if document is not None and not expired:
            return document
        self.refresh_now()
        with self._lock:
            return self._document

    def state_summary(self) -> SnapshotStateSummary:
        with self._lock:
            return SnapshotStateSummary(
                probe_available=self.probe_available,
                snapshot_ready=self._document is not None,
                refreshing=self._refreshing,
                document_bytes=len(self._document or b""),
                matched_runs=self._matched_runs,
                unmatched_runs=self._unmatched_runs,
                corpus_signature=self._signature,
                last_refresh_at=self._last_refresh_at,
                last_error=self._last_error,
                stale=self._document is not None and self._is_expired(),
            )

    def start(self) -> None:
        with self._lock:
            if self._started:
                return
            self._started = True
            self._stop_event.clear()
            self._thread = threading.Thread(
                target=self._sentinel_loop,
                name="snapshot-sentinel",
                daemon=True,
            )
            self._thread.start()

    def stop(self) -> None:
        with self._lock:
            self._started = False
            self._stop_event.set()
            thread = self._thread
            self._thread = None
        if thread is not None and thread.is_alive():
            thread.join(timeout=_STOP_JOIN_TIMEOUT_S)

    def refresh_now(self, *, force: bool = False) -> bool:
        """Exécute une tentative de rafraîchissement ; vrai si un document est né."""

        now = self._clock()
        with self._lock:
            if self._refreshing:
                return False
            if not force and now < self._negative_until:
                return False
            if not force and self._last_attempt_at is not None:
                if now - self._last_attempt_at < SNAPSHOT_MIN_REFRESH_INTERVAL_S:
                    return False
            signature = self._safe_signature()
            changed = signature is not None and signature != self._signature
            if not force and self._document is not None and not changed and not self._is_expired():
                return False
            self._refreshing = True
            self._last_attempt_at = now

        try:
            stdout = self._run_probe()
            document, matched, unmatched = parse_probe_document(stdout)
            if not document:
                raise SnapshotProbeError("document de sonde vide")
            with self._lock:
                self._document = document
                self._matched_runs = matched
                self._unmatched_runs = unmatched
                self._signature = signature
                self._last_refresh_at = _iso_now()
                self._last_success_at = self._clock()
                self._last_error = None
            return True
        except Exception as error:  # noqa: BLE001 - la panne ne doit pas remonter
            with self._lock:
                self._last_error = str(error) or error.__class__.__name__
                self._negative_until = self._clock() + SNAPSHOT_NEGATIVE_BACKOFF_S
            LOGGER.warning("sonde de snapshot en échec : %s", error)
            return False
        finally:
            with self._lock:
                self._refreshing = False

    def _sentinel_loop(self) -> None:
        interval = float(
            _setting(
                self.settings, "snapshot_sentinel_interval_seconds", SNAPSHOT_SENTINEL_INTERVAL_S
            )
            or SNAPSHOT_SENTINEL_INTERVAL_S
        )
        while not self._stop_event.is_set():
            try:
                self.refresh_now()
            except Exception as error:  # noqa: BLE001 - la boucle survit
                LOGGER.warning("sentinelle de snapshot : %s", error)
            if self._stop_event.wait(max(interval, 0.001)):
                return

    def _is_expired(self) -> bool:
        if self._document is None or self._last_success_at is None:
            return self._document is None
        ttl = float(
            _setting(self.settings, "snapshot_safety_ttl_seconds", SNAPSHOT_SAFETY_TTL_S)
            or SNAPSHOT_SAFETY_TTL_S
        )
        return self._clock() - self._last_success_at >= ttl

    def _corpus_signature(self) -> tuple[int, str | None] | None:
        return _corpus_signature(self.settings)

    def _safe_signature(self) -> tuple[int, str | None] | None:
        try:
            return self._corpus_signature()
        except Exception as error:  # noqa: BLE001 - dégradation volontaire
            LOGGER.warning("signature du corpus en échec : %s", error)
            return None

    def _resolve_probe(self) -> list[str] | None:
        configured = _setting(self.settings, "snapshot_probe_binary", None)
        if configured:
            binary = Path(str(configured)).expanduser()
            if binary.is_file():
                return [str(binary)]
        if _TS_PROBE_PATH.is_file():
            bun = shutil.which("bun")
            if bun:
                return [bun, str(_TS_PROBE_PATH)]
        return None

    def _probe_environment(self) -> dict[str, str]:
        environment = os.environ.copy()
        dsn = _dsn_of(self.settings)
        if dsn:
            environment["DATABASE_URL"] = dsn
            environment["POSTGRES_DSN"] = dsn
        schema = str(_setting(self.settings, "postgres_schema", "") or "")
        if schema:
            options = environment.get("PGOPTIONS", "")
            environment["PGOPTIONS"] = f"{options} -c search_path={schema}".strip()
        return environment

    def _run_probe(self) -> str | bytes:
        if self._probe is not None:
            return self._probe()
        command = self._resolve_probe()
        if command is None:
            with self._lock:
                first = not self._probe_missing_logged
                self._probe_missing_logged = True
            if first:
                LOGGER.warning("sonde de snapshot absente ; catalogue embarqué conservé")
            raise SnapshotProbeError("sonde de snapshot absente")
        timeout = float(
            _setting(self.settings, "snapshot_subprocess_timeout_seconds", SNAPSHOT_PROBE_TIMEOUT_S)
            or SNAPSHOT_PROBE_TIMEOUT_S
        )
        try:
            completed = self._subprocess_runner(
                command,
                capture_output=True,
                timeout=timeout,
                check=False,
                cwd=str(PROJECT_ROOT),
                env=self._probe_environment(),
            )
        except FileNotFoundError as error:
            raise SnapshotProbeError(f"sonde introuvable : {command[0]}") from error
        except subprocess.TimeoutExpired as error:
            raise SnapshotProbeError(f"sonde expirée après {timeout:.0f} s") from error
        except OSError as error:
            raise SnapshotProbeError(f"sonde non exécutable : {error}") from error
        returncode = int(getattr(completed, "returncode", 1) or 0)
        stdout = getattr(completed, "stdout", b"") or b""
        stderr = getattr(completed, "stderr", b"") or b""
        if returncode != 0:
            tail = _stderr_tail(stderr)
            raise SnapshotProbeError(
                f"sonde sortie avec le code {returncode}" + (f" : {tail}" if tail else "")
            )
        return stdout


def _stderr_tail(stderr: bytes | str) -> str:
    if isinstance(stderr, bytes):
        text = stderr.decode("utf-8", errors="replace")
    else:
        text = str(stderr)
    text = text.strip()
    if len(text) <= SNAPSHOT_STDERR_TAIL_CHARACTERS:
        return text
    return text[-SNAPSHOT_STDERR_TAIL_CHARACTERS:]
