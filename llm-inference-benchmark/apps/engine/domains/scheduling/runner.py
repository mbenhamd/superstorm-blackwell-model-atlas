"""Pipeline d'une carte de banc : publication, route, mesure et repli.

Le planificateur (034) démarre ce module dans un fil par carte. Le pipeline
est volontairement tolérant : toute panne d'infrastructure est transformée en
note d'échec sur la carte, jamais en exception qui tuerait le fil. Les seules
frontières persistées ici sont la publication, l'attente de route et le repli ;
le sous-processus de banc écrit ses propres étapes structurées (022) dans
``bench.log``, que ce module relit de façon incrémentale.
"""

from __future__ import annotations

import json
import logging
import os
import signal
import subprocess
import sys
import time
from collections.abc import Callable, Mapping, Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from apps.engine.constants import (
    BENCH_WATCHDOG_HOURS,
    CANCEL_POLL_INTERVAL_SECONDS,
    DATASETS_SETTINGS_PATH,
    DEPLOY_PROBE_INTERVAL_SECONDS,
    DEPLOY_READY_TIMEOUT_SECONDS,
    PROJECT_ROOT,
    RUNS_PATH,
)
from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml, select_datasets
from apps.engine.domains.benchmarks.deployments import read_and_parse_deployment_file
from apps.engine.domains.benchmarks.progress import BenchLogProgressReader
from apps.engine.domains.campaigns.profiles import (
    CampaignProfileError,
    campaign_file_for,
    campaign_snapshot,
    check_campaign_workloads,
    resolve_campaign_recipe,
)
from apps.engine.domains.scheduling import board, dropzone
from apps.engine.infra.endpoint_probe import endpoint_ready
from apps.engine.models.bench_card import (
    BenchBoardName,
    BenchCard,
    BenchCardStatus,
    ExecutionState,
)
from apps.engine.models.bench_progress import BenchProgressReport, BenchProgressStage
from apps.engine.models.early_stop_settings import EarlyStopMode, EarlyStopSettings

__all__ = [
    "BENCH_WATCHDOG_HOURS",
    "CANCEL_POLL_INTERVAL_SECONDS",
    "DEPLOY_PROBE_INTERVAL_SECONDS",
    "DEPLOY_READY_TIMEOUT_SECONDS",
    "bench_log_path",
    "build_bench_command",
    "existing_endpoint_mode",
    "readiness_target",
    "run_card_pipeline",
    "should_cancel",
    "tail_bench_log",
]

_TERMINAL_EXECUTION_STATES = frozenset({ExecutionState.FAILED, ExecutionState.CANCELLED})
_TERMINATE_GRACE_SECONDS = 15.0
_FAILURE_TAIL_LINES = 40
_FAILURE_TAIL_BYTES = 16_384

logger = logging.getLogger(__name__)


class _PipelineCancelled(Exception):
    """Signal interne : l'opérateur a demandé l'annulation de la carte."""


class _ClaimLost(Exception):
    """Signal interne : le bail de la carte a expiré dans une autre instance."""


class _GarageFailure(Exception):
    """Signal interne : le repli du manifeste a échoué après la mesure."""


# ---------------------------------------------------------------------------
# Accès souple à la configuration
# ---------------------------------------------------------------------------


def _setting(settings: object, *names: str, default: Any = None) -> Any:
    for name in names:
        if isinstance(settings, Mapping) and name in settings:
            value = settings[name]
        else:
            value = getattr(settings, name, None)
        if value is not None and value != "":
            return value
    return default


def _text_setting(settings: object, *names: str) -> str:
    value = _setting(settings, *names, default="")
    return str(value).strip() if value is not None else ""


def existing_endpoint_mode(settings: object) -> bool:
    """Vrai quand la carte pointe un endpoint déjà servi (aucune publication)."""
    mode = _text_setting(
        settings,
        "deployment_mode",
        "mode",
        "publish_mode",
        "endpoint_mode",
        "mode_existant",
    ).lower()
    if mode in {"existing", "existing_endpoint", "endpoint", "endpoint-existant"}:
        return True
    return bool(
        _setting(
            settings,
            "existing_endpoint",
            "existing_endpoint_mode",
            "existing_deployment",
            "skip_git_publication",
            default=False,
        )
    )


# ---------------------------------------------------------------------------
# Wrappers de dépendances
# ---------------------------------------------------------------------------


def load_card(settings: object, card_id: object) -> BenchCard | None:
    """Wrapper injectable de :func:`board.load_card` (patché par les tests)."""
    return board.load_card(settings, card_id)


def mark_deploying(settings: object, card_id: object) -> BenchCard:
    return board.mark_deploying(settings, card_id)


def mark_benching(settings: object, card_id: object) -> BenchCard:
    return board.mark_benching(settings, card_id)


def mark_progress(settings: object, card_id: object, report: BenchProgressReport) -> BenchCard:
    return board.mark_progress(settings, card_id, report)


def mark_failed(
    settings: object,
    card_id: object,
    note: str | None = None,
    *,
    cleanup_error: str | None = None,
) -> BenchCard:
    return board.mark_failed(settings, card_id, note, cleanup_error=cleanup_error)


def mark_done(settings: object, card_id: object) -> BenchCard:
    return board.mark_done(settings, card_id)


def mark_cancelled(settings: object, card_id: object) -> BenchCard:
    return board.mark_cancelled(settings, card_id)


def deploy_manifest(
    settings: object,
    manifest_path: str | Path,
    *,
    board: BenchBoardName | str | None = None,
    keep_source: bool = False,
    expected_manifest_sha256: str | None = None,
) -> str | None:
    return dropzone.deploy_manifest(
        settings,
        manifest_path,
        board=board,
        keep_source=keep_source,
        expected_manifest_sha256=expected_manifest_sha256,
    )


def garage_manifest(
    settings: object,
    manifest_path: str | Path,
    *,
    board: BenchBoardName | str | None = None,
) -> str | None:
    return dropzone.garage_manifest(settings, manifest_path, board=board)


def should_cancel(
    settings: object,
    card_id: object = None,
    *,
    card: BenchCard | None = None,
) -> bool:
    """Relit le drapeau coopératif sur la carte, sans supposer un cache local.

    Accepte aussi une carte déjà chargée (tests et planificateur), pour éviter
    une requête inutile quand l'appelant vient de la lire.
    """
    if card is None:
        if isinstance(card_id, BenchCard):
            card = card_id
        elif isinstance(settings, BenchCard) and card_id is None:
            card = settings
        else:
            card = load_card(settings, card_id)
    return bool(card is not None and card.cancel_requested)


# ---------------------------------------------------------------------------
# Commande de banc
# ---------------------------------------------------------------------------


def _as_early_stop(value: object) -> EarlyStopSettings:
    if isinstance(value, EarlyStopSettings):
        return value
    if isinstance(value, Mapping):
        return EarlyStopSettings.model_validate(value)
    if value is None:
        return EarlyStopSettings()
    raise TypeError(f"réglages d'arrêt précoce invalides : {value!r}")


def _override_text(value: object) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if value is None:
        return ""
    if isinstance(value, (Mapping, list, tuple)):
        return json.dumps(value, sort_keys=True, ensure_ascii=False)
    return str(value)


def build_bench_command(
    deployment_abspath: str | Path,
    datasets: Sequence[str] | None = None,
    metadata_overrides: Mapping[str, Any] | None = None,
    early_stop_settings: EarlyStopSettings | Mapping[str, Any] | None = None,
    *,
    datasets_file: str | Path | None = None,
    campaign_profile: str | None = None,
    campaign_source: str | None = None,
    expected_campaign_snapshot: Mapping[str, Any] | None = None,
) -> list[str]:
    """Assemble l'argv du CLI 029 pour une carte, sans exécuter de processus."""
    profile = str(campaign_profile or "").strip()
    source = str(campaign_source or "").strip().lower()
    if source and not profile:
        raise ValueError("campaign_source exige campaign_profile")
    if profile:
        source = source or "campaign"
    command: list[str] = [
        sys.executable,
        "-m",
        "apps.engine.main",
        "--write-to-remote-storage",
        "--target-deployment-filepath",
        str(Path(deployment_abspath).expanduser()),
    ]
    for dataset in datasets or ():
        command.extend(["--datasets", str(dataset)])
    if datasets_file is not None:
        command.extend(["--datasets-file", str(Path(datasets_file).expanduser())])
    if profile:
        command.extend(
            [
                "--campaign-profile",
                profile,
                "--campaign-file",
                str(campaign_file_for(source)),
            ]
        )
        if expected_campaign_snapshot:
            command.extend(
                [
                    "--campaign-snapshot",
                    json.dumps(expected_campaign_snapshot, sort_keys=True, separators=(",", ":")),
                ]
            )
    for field, value in (metadata_overrides or {}).items():
        command.extend(["--metadata-override", f"{field}={_override_text(value)}"])
    early_stop = _as_early_stop(early_stop_settings)
    if early_stop.mode is EarlyStopMode.RECOMMENDED:
        command.append("--early-stop")
    elif early_stop.mode is EarlyStopMode.CUSTOM:
        command.extend(
            [
                "--early-stop",
                "--max-itl-ms",
                str(early_stop.custom_max_itl_ms),
                "--min-prefill-tok-s",
                str(early_stop.custom_min_prefill_tok_s),
            ]
        )
    return command


# ---------------------------------------------------------------------------
# Chemins, cibles et horloge
# ---------------------------------------------------------------------------


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _safe_slug(value: object, fallback: object) -> str:
    text = str(value or fallback).strip()
    for separator in ("/", "\\", os.sep):
        text = text.replace(separator, "-")
    text = text.replace("..", "-").strip(". -")
    return text or "card"


def bench_log_path(settings: object, card: BenchCard) -> Path:
    """Chemin du journal de banc, surchargeable pour les déploiements locaux."""
    explicit = _setting(settings, "bench_log_path", "bench_log_file", "bench_log")
    if explicit:
        path = Path(str(explicit)).expanduser()
        return path / "bench.log" if path.is_dir() else path
    root = _setting(
        settings,
        "bench_log_directory",
        "runs_path",
        "run_directory",
        "runs_directory",
        default=RUNS_PATH,
    )
    return Path(str(root)).expanduser() / _safe_slug(card.slug, card.id) / "bench.log"


def readiness_target(settings: object, card: BenchCard) -> str:
    """Cible HTTP à sonder : réglage explicite, sinon ``target`` du manifeste."""
    configured = _text_setting(
        settings,
        "inference_endpoint",
        "inference_url",
        "endpoint_url",
        "bench_target",
        "model_endpoint",
        "base_url",
        "endpoint",
        "target",
        "url",
    )
    if configured:
        return configured.rstrip("/")
    metadata = read_and_parse_deployment_file(card.manifest_path)
    target = str(getattr(metadata, "target", "") or "").strip()
    if not target:
        raise ValueError(f"aucune cible d'inférence dans {card.manifest_path}")
    return target.rstrip("/")


def _failure_tail(log_path: Path | None) -> str:
    if log_path is None:
        return ""
    try:
        with log_path.open("rb") as handle:
            handle.seek(0, os.SEEK_END)
            size = handle.tell()
            handle.seek(max(0, size - _FAILURE_TAIL_BYTES))
            data = handle.read()
    except OSError:
        return ""
    lines = data.decode("utf-8", errors="replace").splitlines()
    return "\n".join(lines[-_FAILURE_TAIL_LINES:]).strip()


def tail_bench_log(log_path: str | Path | None, *, max_lines: int = 40) -> str:
    """Dernières lignes lisibles du journal, sans lever si le fichier manque."""
    if log_path is None:
        return ""
    try:
        with Path(log_path).open("rb") as handle:
            handle.seek(0, os.SEEK_END)
            size = handle.tell()
            handle.seek(max(0, size - _FAILURE_TAIL_BYTES))
            data = handle.read()
    except OSError:
        return ""
    lines = data.decode("utf-8", errors="replace").splitlines()
    return "\n".join(lines[-max_lines:]).strip()


# ---------------------------------------------------------------------------
# Progression et transitions
# ---------------------------------------------------------------------------


def _report(
    settings: object,
    card_id: object,
    stage: BenchProgressStage,
    detail: str,
) -> None:
    report = BenchProgressReport(stage=stage, detail=detail, reported_at=_utcnow())
    mark_progress(settings, card_id, report)


def _updated_card(original: BenchCard, updated: object) -> BenchCard:
    return updated if isinstance(updated, BenchCard) else original


def _check_cancel(
    settings: object,
    card_id: object,
    fence: Callable[[], bool] | None = None,
) -> None:
    if fence is not None and not fence():
        raise _ClaimLost
    if should_cancel(settings, card_id):
        raise _PipelineCancelled


def _fence_lost(fence: Callable[[], bool] | None) -> bool:
    """Vrai si le bail est perdu ; une erreur de fence est traitée comme perte."""
    if fence is None:
        return False
    try:
        return not fence()
    except Exception:
        return True


def _safe_mark_cancelled(settings: object, card_id: object) -> None:
    try:
        mark_cancelled(settings, card_id)
    except Exception:
        return


# ---------------------------------------------------------------------------
# Attente de route et surveillance
# ---------------------------------------------------------------------------


def _wait_for_route(
    settings: object,
    card: BenchCard,
    target: str,
    sleep: Callable[[float], None],
    fence: Callable[[], bool] | None = None,
) -> None:
    now = _utcnow()
    anchor = _as_utc(card.deploy_started_at) if card.deploy_started_at else now
    deadline = anchor + timedelta(seconds=DEPLOY_READY_TIMEOUT_SECONDS)
    _report(
        settings,
        card.id,
        BenchProgressStage.AWAITING_ROUTE,
        f"attente de la route {target}",
    )
    while True:
        _check_cancel(settings, card.id, fence)
        if endpoint_ready(target):
            return
        if _utcnow() >= deadline:
            raise TimeoutError(f"route indisponible après {DEPLOY_READY_TIMEOUT_SECONDS} secondes")
        sleep(DEPLOY_PROBE_INTERVAL_SECONDS)


def _check_watchdog(card: BenchCard) -> None:
    now = _utcnow()
    anchor = _as_utc(card.bench_started_at) if card.bench_started_at else now
    deadline = anchor + timedelta(hours=BENCH_WATCHDOG_HOURS)
    if now >= deadline:
        raise TimeoutError(f"garde de banc dépassée après {BENCH_WATCHDOG_HOURS} heures")


def _terminate_process_group(process: subprocess.Popen[bytes]) -> None:
    """Tue le groupe de processus du banc, sans jamais lever."""
    try:
        if process.poll() is not None:
            return
    except Exception:
        pass
    pid = getattr(process, "pid", None)
    sent = False
    if isinstance(pid, int):
        try:
            os.killpg(os.getpgid(pid), signal.SIGTERM)
            sent = True
        except (OSError, ProcessLookupError):
            sent = False
    if not sent:
        try:
            process.kill()
        except Exception:
            return
    try:
        process.wait(timeout=_TERMINATE_GRACE_SECONDS)
        return
    except Exception:
        pass
    if isinstance(pid, int):
        try:
            os.killpg(os.getpgid(pid), signal.SIGKILL)
        except (OSError, ProcessLookupError):
            pass


# ---------------------------------------------------------------------------
# Sous-processus de banc
# ---------------------------------------------------------------------------


def _drain_progress(
    reader: BenchLogProgressReader,
    settings: object,
    card: BenchCard,
    fence: Callable[[], bool] | None = None,
) -> None:
    for report in reader.read_reports():
        if fence is not None and not fence():
            raise _ClaimLost
        mark_progress(settings, card.id, report)


def _run_bench(
    settings: object,
    card: BenchCard,
    log_path: Path,
    sleep: Callable[[float], None],
    fence: Callable[[], bool] | None = None,
) -> None:
    log_path.parent.mkdir(parents=True, exist_ok=True)
    command = build_bench_command(
        card.manifest_path,
        card.datasets,
        card.metadata_overrides,
        card.early_stop_settings,
        datasets_file=board.configured_datasets_file(settings),
        campaign_profile=card.campaign_profile,
        campaign_source=card.campaign_source,
        expected_campaign_snapshot=card.campaign_snapshot,
    )
    reader = BenchLogProgressReader(log_path)
    with log_path.open("a", encoding="utf-8") as stream:
        process = subprocess.Popen(
            command,
            cwd=str(PROJECT_ROOT),
            stdout=stream,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
        try:
            while True:
                _drain_progress(reader, settings, card, fence)
                returncode = process.poll()
                if returncode is not None:
                    break
                _check_cancel(settings, card.id, fence)
                _check_watchdog(card)
                sleep(CANCEL_POLL_INTERVAL_SECONDS)
            _drain_progress(reader, settings, card, fence)
        finally:
            _terminate_process_group(process)
    if returncode != 0:
        raise RuntimeError(f"commande de banc sortie avec le code {returncode}")


# ---------------------------------------------------------------------------
# Échec et repli
# ---------------------------------------------------------------------------


def _garage_before_failure(
    settings: object,
    card: BenchCard,
    *,
    already_failed: bool,
) -> str | None:
    if already_failed or existing_endpoint_mode(settings):
        return None
    if not card.garage_after_bench:
        return None
    try:
        _report(
            settings,
            card.id,
            BenchProgressStage.GARAGING,
            "repli du manifeste après échec",
        )
        garage_manifest(settings, card.manifest_path, board=card.board)
    except Exception as exc:
        return str(exc) or exc.__class__.__name__
    return None


def _garage_before_preflight_block(
    settings: object,
    card: BenchCard,
    fence: Callable[[], bool] | None,
) -> str | None:
    """Nettoie un manifeste déjà publié avant de libérer sa place.

    Le préflight ne s'exécute qu'après une reprise ou avant un déploiement.
    Une carte ``deploying``/``benching`` a donc pu publier un manifeste : le
    replier évite de laisser une ressource orpheline. Le fence local est
    vérifié juste avant l'effet Git ; le bail DB reste l'arbitre du blocage.
    """
    if _fence_lost(fence):
        raise _ClaimLost
    return _garage_before_failure(settings, card, already_failed=False)


def _failure_note(note: str, log_path: Path | None) -> str:
    message = note.strip() or "échec du pipeline"
    tail = _failure_tail(log_path)
    if not tail:
        return message
    return f"{message}\n{tail}"


def _fail(
    settings: object,
    card_id: object,
    card: BenchCard | None,
    note: str,
    log_path: Path | None,
    *,
    cleanup_error: str | None = None,
    already_garaged: bool = False,
) -> None:
    if card is not None and cleanup_error is None:
        try:
            cleanup_error = _garage_before_failure(
                settings,
                card,
                already_failed=already_garaged,
            )
        except Exception as exc:
            cleanup_error = str(exc) or exc.__class__.__name__
    try:
        mark_failed(
            settings,
            card_id,
            _failure_note(note, log_path),
            cleanup_error=cleanup_error,
        )
    except Exception:
        return


# ---------------------------------------------------------------------------
# Point d'entrée du pipeline
# ---------------------------------------------------------------------------


def _campaign_preflight(settings: object, card: BenchCard) -> None:
    """Revalide la recette persistée avant tout déploiement ou appel.

    Une modification du CSV entre la création et le démarrage ne doit pas
    lancer une autre recette que celle annoncée par la carte.
    """
    if not card.campaign_profile:
        return
    metadata = dropzone.validate_manifest(
        card.manifest_path,
        settings,
        metadata_overrides=card.metadata_overrides,
    )
    _updated, recipe = resolve_campaign_recipe(
        metadata,
        card.campaign_profile,
        card.campaign_source,
    )
    if campaign_snapshot(recipe, metadata.manifest_sha256) != card.campaign_snapshot:
        raise CampaignProfileError(
            f"profil {recipe.profile_id} modifié depuis la création de la carte"
        )
    if recipe.hardware:
        registry = board.configured_datasets_file(settings) or DATASETS_SETTINGS_PATH
        check_campaign_workloads(
            recipe, select_datasets(load_datasets_from_yml(registry), card.datasets)
        )


def run_card_pipeline(
    settings: object,
    card_id: object,
    *,
    sleep: Callable[[float], None] = time.sleep,
    fence: Callable[[], bool] | None = None,
    owner: str | None = None,
) -> None:
    """Exécute une carte de bout en bout ; ne lève jamais vers le planificateur."""
    card: BenchCard | None = None
    log_path: Path | None = None
    existing = False
    garaged = False
    try:
        card = load_card(settings, card_id)
        if card is None:
            return
        terminal_state = card.execution_state in _TERMINAL_EXECUTION_STATES
        if card.status is BenchCardStatus.DONE or terminal_state:
            return
        log_path = bench_log_path(settings, card)
        existing = existing_endpoint_mode(settings)
        # Une annulation demandée avant ce fil doit être traitée avant toute
        # préparation de campagne : la recette peut avoir changé ou manquer,
        # et le nettoyage reste la seule action utile.
        _check_cancel(settings, card.id, fence)
        if card.campaign_profile:
            try:
                _campaign_preflight(settings, card)
            except Exception as exc:
                if _fence_lost(fence):
                    return
                cleanup_error: str | None = None
                # Le manifeste source est supprimé après publication : son
                # absence ne prouve pas qu'il faut replier la copie publiée,
                # qui peut rester la seule trace exploitable par l'opérateur.
                source_missing = isinstance(exc, dropzone.DropzoneError) and (
                    "manifeste introuvable" in str(exc)
                )
                cleanup_required = not existing and card.execution_state in {
                    ExecutionState.DEPLOYING,
                    ExecutionState.BENCHING,
                }
                cleanup_complete = not cleanup_required
                if cleanup_required and not source_missing and card.garage_after_bench:
                    try:
                        cleanup_error = _garage_before_preflight_block(settings, card, fence)
                    except _ClaimLost:
                        return
                    cleanup_complete = cleanup_error is None
                note = f"campagne non publiable : {exc}"
                if cleanup_error:
                    note += f"\ngarage: {cleanup_error}"
                try:
                    board.block_card(
                        settings,
                        card.id,
                        note,
                        owner=owner,
                        keep_placement=cleanup_required and not cleanup_complete,
                    )
                except Exception:
                    logger.warning(
                        "blocage de la carte %s impossible après un préflight en échec",
                        card.id,
                        exc_info=True,
                    )
                return
        _check_cancel(settings, card.id, fence)
        card = _updated_card(card, mark_deploying(settings, card.id))
        if not existing:
            _report(
                settings,
                card.id,
                BenchProgressStage.DEPLOYING,
                "publication du manifeste",
            )
            deploy_manifest(
                settings,
                card.manifest_path,
                board=card.board,
                keep_source=True,
                expected_manifest_sha256=card.campaign_snapshot.get("manifest_sha256"),
            )
        target = readiness_target(settings, card)
        _wait_for_route(settings, card, target, sleep, fence)
        _check_cancel(settings, card.id, fence)
        card = _updated_card(card, mark_benching(settings, card.id))
        _check_watchdog(card)
        _run_bench(settings, card, log_path, sleep, fence)
        _check_cancel(settings, card.id, fence)
        # Le drapeau peut avoir changé pendant la mesure : relire la carte
        # avant de décider du repli, plutôt que d'utiliser la copie chargée au
        # début du pipeline. Sans repli possible, la copie suffit.
        if not existing:
            latest = load_card(settings, card.id)
            if latest is not None:
                card = latest
        if card.garage_after_bench and not existing:
            _report(
                settings,
                card.id,
                BenchProgressStage.GARAGING,
                "repli du manifeste",
            )
            try:
                garage_manifest(settings, card.manifest_path, board=card.board)
                garaged = True
            except Exception as exc:
                raise _GarageFailure(str(exc) or exc.__class__.__name__) from exc
        _check_cancel(settings, card.id, fence)
        mark_done(settings, card.id)
    except _ClaimLost:
        # Le bail appartient désormais à une autre instance : ne pas écrire de
        # statut terminal, ne pas masquer une annulation opérateur.
        return
    except _PipelineCancelled:
        if _fence_lost(fence):
            return
        cleanup_error: str | None = None
        if (
            card is not None
            and not existing
            and not garaged
            and card.execution_state in {ExecutionState.DEPLOYING, ExecutionState.BENCHING}
        ):
            try:
                garage_manifest(settings, card.manifest_path, board=card.board)
            except Exception as exc:
                cleanup_error = str(exc) or exc.__class__.__name__
        if cleanup_error:
            try:
                board.block_card(
                    settings,
                    card_id,
                    f"annulation en attente : garage: {cleanup_error}",
                    owner=owner,
                    keep_placement=True,
                )
            except Exception:
                logger.warning(
                    "blocage de la carte %s impossible après un garage d'annulation en échec",
                    card_id,
                    exc_info=True,
                )
            return
        _safe_mark_cancelled(settings, card_id)
    except _GarageFailure as exc:
        if _fence_lost(fence):
            return
        _fail(
            settings,
            card_id,
            card,
            f"repli du manifeste échoué : {exc}",
            log_path,
            cleanup_error=str(exc),
            already_garaged=True,
        )
    except Exception as exc:
        if _fence_lost(fence):
            return
        _fail(settings, card_id, card, str(exc) or exc.__class__.__name__, log_path)
