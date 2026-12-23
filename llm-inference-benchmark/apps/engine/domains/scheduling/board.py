"""Persistance du tableau de banc : cartes, placement et transitions.

Le tableau est une vue de la table ``scheduled_experiments``. Ce module ne
connaît ni site, ni client, ni contrôleur de déploiement : il reçoit une
configuration et une connexion PostgreSQL injectable, écrit toujours dans le
schéma porté par la configuration, et ne manipule que des faits de tableau
(position, placement, drapeaux, état d'exécution).

Les deux statuts durables sont ``scheduled`` et ``done``. Les états
d'exécution (``deploying``, ``benching``, ``failed``, ``cancelled``) sont
distincts : une carte annulée ou échouée reste ``scheduled`` et peut être
replacée, tandis qu'une carte ``done`` rejoint la colonne terminale.
"""

from __future__ import annotations

import json
from collections.abc import Generator, Iterable, Mapping, Sequence
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

from apps.engine.constants import DATASETS_SETTINGS_PATH
from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml, select_datasets
from apps.engine.domains.campaigns.profiles import (
    campaign_file_for,
    campaign_snapshot,
    check_campaign_workloads,
    resolve_campaign_recipe,
)
from apps.engine.domains.scheduling.dropzone import (
    arm_directory_name,
    inspect_manifest,
    validate_manifest,
)
from apps.engine.domains.scheduling.grid import (
    gpu_footprint_of_metadata,
    insertion_shifts,
    validate_placement,
)
from apps.engine.infra.postgres import get_postgres_connection
from apps.engine.models.bench_card import (
    BenchBoardName,
    BenchCard,
    BenchCardStatus,
    ExecutionState,
)
from apps.engine.models.bench_progress import BenchProgressReport
from apps.engine.models.early_stop_settings import EarlyStopSettings
from apps.engine.models.manifest_inspection import ManifestInspection

__all__ = [
    "CARD_COLUMNS",
    "DELETE_CARD_SQL",
    "INSERT_CARD_SQL",
    "PURGE_EXPIRED_DONE_SQL",
    "SELECT_CARDS_SQL",
    "SELECT_CARD_SQL",
    "UPDATE_CARD_SQL",
    "BoardError",
    "CardNotFoundError",
    "all_workload_names",
    "cancel_card",
    "cancel_requested_cards",
    "claim_card",
    "configured_datasets_file",
    "create_card",
    "default_workload_names",
    "delete_card",
    "garage_card",
    "inspect_card_manifest",
    "load_card",
    "load_cards",
    "mark_benching",
    "mark_cancelled",
    "mark_deploying",
    "mark_done",
    "mark_failed",
    "mark_progress",
    "place_card",
    "purge_expired_done",
    "block_card",
    "release_claim",
    "renew_claim",
    "requeue_card",
    "set_blocked",
    "unplace_card",
]

#: Colonnes lues dans l'ordre, pour reconstruire une :class:`BenchCard`.
CARD_COLUMNS: tuple[str, ...] = (
    "id",
    "slug",
    "manifest_path",
    "status",
    "position",
    "board",
    "datasets",
    "gpu_footprint",
    "metadata_overrides",
    "campaign_profile",
    "campaign_source",
    "campaign_snapshot",
    "grid_row",
    "grid_col",
    "scheduled_start_at",
    "execution_state",
    "deploy_started_at",
    "bench_started_at",
    "finished_at",
    "error_note",
    "progress",
    "early_stop_settings",
    "blocked",
    "cancel_requested",
    "garage_after_bench",
    "created_at",
    "updated_at",
)

_COLUMN_LIST = ", ".join(CARD_COLUMNS)
_JSONB_COLUMNS = frozenset(
    {"metadata_overrides", "campaign_snapshot", "progress", "early_stop_settings"}
)
_INSERT_PLACEHOLDERS = ", ".join(
    "%s::jsonb" if column in _JSONB_COLUMNS else "%s" for column in CARD_COLUMNS
)
SELECT_CARDS_SQL = f"""
SELECT {_COLUMN_LIST}
FROM scheduled_experiments
ORDER BY status, position, created_at
""".strip()
SELECT_CARD_SQL = f"""
SELECT {_COLUMN_LIST}
FROM scheduled_experiments
WHERE id = %s
""".strip()
SELECT_CARD_FOR_UPDATE_SQL = f"{SELECT_CARD_SQL} FOR UPDATE"
SELECT_NEXT_POSITION_SQL = """
SELECT COALESCE(MAX(position), -1) + 1
FROM scheduled_experiments
""".strip()
INSERT_CARD_SQL = f"""
INSERT INTO scheduled_experiments (
    {_COLUMN_LIST}
) VALUES (
    {_INSERT_PLACEHOLDERS}
)
""".strip()
UPDATE_CARD_SQL = """
UPDATE scheduled_experiments
SET {assignments}, updated_at = %s
WHERE id = %s
""".strip()
DELETE_CARD_SQL = "DELETE FROM scheduled_experiments WHERE id = %s"
CLAIM_CARD_SQL = """
UPDATE scheduled_experiments
SET claimed_by = %s,
    claim_expires_at = now() + make_interval(secs => %s),
    updated_at = now()
WHERE id = %s
  AND status IN ('scheduled', 'backlog')
  AND COALESCE(execution_state, 'pending') NOT IN ('failed', 'cancelled')
  AND COALESCE(blocked, false) = false
  AND (
      (
          COALESCE(cancel_requested, false) = true
          AND COALESCE(execution_state, 'pending') IN ('deploying', 'benching')
      )
      OR (
          COALESCE(cancel_requested, false) = false
          AND grid_row IS NOT NULL
          AND grid_col IS NOT NULL
      )
  )
  AND (
      claimed_by IS NULL
      OR claim_expires_at IS NULL
      OR claim_expires_at < now()
  )
RETURNING id
""".strip()
RENEW_CLAIM_SQL = """
UPDATE scheduled_experiments
SET claim_expires_at = now() + make_interval(secs => %s),
    updated_at = now()
WHERE id = %s
  AND claimed_by = %s
  AND claim_expires_at > now()
RETURNING id
""".strip()
RELEASE_CLAIM_SQL = """
UPDATE scheduled_experiments
SET claimed_by = NULL,
    claim_expires_at = NULL,
    updated_at = now()
WHERE id = %s
  AND claimed_by = %s
RETURNING id
""".strip()
PURGE_EXPIRED_DONE_SQL = """
DELETE FROM scheduled_experiments
WHERE status = %s
  AND COALESCE(finished_at, updated_at) < %s
""".strip()
CANCEL_REQUESTED_SQL = """
UPDATE scheduled_experiments
SET execution_state = %s,
    finished_at = COALESCE(finished_at, now()),
    claimed_by = NULL,
    claim_expires_at = NULL,
    updated_at = now()
WHERE COALESCE(cancel_requested, false) = true
  AND status IN ('scheduled', 'backlog')
  AND COALESCE(execution_state, 'pending') = 'pending'
  AND COALESCE(blocked, false) = false
  AND (
      claimed_by IS NULL
      OR claim_expires_at IS NULL
      OR claim_expires_at < now()
  )
RETURNING id
""".strip()

DEFAULT_DONE_RETENTION_DAYS = 7


class BoardError(ValueError):
    """Le tableau n'a pas pu être lu ou muté."""


class CardNotFoundError(BoardError):
    """La carte demandée n'existe pas."""


def _rowcount(cursor: Any) -> int:
    value = getattr(cursor, "rowcount", 0)
    return value if isinstance(value, int) else 0


def _now() -> datetime:
    return datetime.now(UTC)


def _json(value: Any) -> str:
    return json.dumps(value, allow_nan=False, sort_keys=True, separators=(",", ":"))


def _as_mapping(value: Any, *, default: dict[str, Any] | None = None) -> dict[str, Any]:
    if value is None:
        return dict(default or {})
    if isinstance(value, str):
        try:
            parsed = json.loads(value)
        except json.JSONDecodeError as error:
            raise BoardError("JSONB de carte invalide") from error
        if not isinstance(parsed, dict):
            raise BoardError("JSONB de carte invalide : objet attendu")
        return parsed
    if isinstance(value, Mapping):
        return dict(value)
    raise BoardError("JSONB de carte invalide : objet attendu")


def _as_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        return [value] if value else []
    return [str(item) for item in value]


def _as_datetime(value: Any) -> datetime | None:
    if value is None or isinstance(value, datetime):
        return value
    if isinstance(value, str):
        text = value.strip().replace("Z", "+00:00")
        if not text:
            return None
        return datetime.fromisoformat(text)
    return None


def _as_enum(value: Any, enum_type: Any, default: Any) -> Any:
    if value is None or value == "":
        return default
    try:
        return enum_type(value)
    except ValueError:
        if enum_type is BenchCardStatus and str(value) == "backlog":
            return BenchCardStatus.SCHEDULED
        raise


def _row_mapping(row: Any) -> dict[str, Any]:
    if isinstance(row, Mapping):
        return dict(row)
    try:
        keys = row.keys()
    except (AttributeError, TypeError):
        keys = None
    if keys is not None and not isinstance(keys, (str, bytes)):
        try:
            return {str(key): row[key] for key in keys}
        except (TypeError, KeyError, IndexError):
            pass
    if isinstance(row, Sequence) and not isinstance(row, (str, bytes, bytearray)):
        return dict(zip(CARD_COLUMNS, row, strict=False))
    raise BoardError("ligne de carte illisible")


def _card_from_row(row: Any) -> BenchCard:
    data = _row_mapping(row)
    created_at = _as_datetime(data.get("created_at")) or _now()
    updated_at = _as_datetime(data.get("updated_at")) or created_at
    progress = data.get("progress")
    if isinstance(progress, str) and progress.strip():
        progress = json.loads(progress)
    if progress is not None and not isinstance(progress, Mapping):
        raise BoardError("progression de carte invalide")
    early_stop = data.get("early_stop_settings")
    if isinstance(early_stop, str) and early_stop.strip():
        early_stop = json.loads(early_stop)
    if early_stop is None:
        early_stop = {}
    if not isinstance(early_stop, Mapping):
        raise BoardError("réglages d'arrêt anticipé invalides")
    return BenchCard.model_validate(
        {
            "id": data.get("id"),
            "slug": str(data.get("slug") or ""),
            "manifest_path": str(data.get("manifest_path") or ""),
            "status": _as_enum(data.get("status"), BenchCardStatus, BenchCardStatus.SCHEDULED),
            "position": int(data.get("position") or 0),
            "board": _as_enum(data.get("board"), BenchBoardName, BenchBoardName.BENCH),
            "datasets": _as_list(data.get("datasets")),
            "gpu_footprint": int(data.get("gpu_footprint") or 1),
            "metadata_overrides": _as_mapping(data.get("metadata_overrides")),
            "campaign_profile": str(data.get("campaign_profile") or "").strip() or None,
            "campaign_source": str(data.get("campaign_source") or "").strip() or None,
            "campaign_snapshot": _as_mapping(data.get("campaign_snapshot")),
            "grid_row": data.get("grid_row"),
            "grid_col": data.get("grid_col"),
            "scheduled_start_at": _as_datetime(data.get("scheduled_start_at")),
            "execution_state": _as_enum(
                data.get("execution_state"), ExecutionState, ExecutionState.PENDING
            ),
            "deploy_started_at": _as_datetime(data.get("deploy_started_at")),
            "bench_started_at": _as_datetime(data.get("bench_started_at")),
            "finished_at": _as_datetime(data.get("finished_at")),
            "error_note": data.get("error_note"),
            "progress": BenchProgressReport.model_validate(progress) if progress else None,
            "early_stop_settings": EarlyStopSettings.model_validate(dict(early_stop)),
            "blocked": bool(data.get("blocked", False)),
            "cancel_requested": bool(data.get("cancel_requested", False)),
            "garage_after_bench": bool(data.get("garage_after_bench", True)),
            "created_at": created_at,
            "updated_at": updated_at,
        }
    )


@contextmanager
def _cursor(
    settings: Any,
    *,
    connection: Any = None,
    write: bool = False,
) -> Generator[Any]:
    """Ouvre un curseur, en réutilisant une connexion injectée si fournie."""
    owned = connection is None
    active = get_postgres_connection(settings) if owned else connection
    cursor = active.cursor()
    try:
        yield cursor
        if write:
            active.commit()
    except BaseException:
        if write:
            active.rollback()
        raise
    finally:
        close_cursor = getattr(cursor, "close", None)
        if callable(close_cursor):
            close_cursor()
        if owned:
            active.close()


def _card_id(value: Any) -> UUID:
    if isinstance(value, UUID):
        return value
    try:
        return UUID(str(value))
    except (TypeError, ValueError) as error:
        raise CardNotFoundError(f"identifiant de carte invalide : {value!r}") from error


def load_cards(settings: Any, *, connection: Any = None) -> list[BenchCard]:
    """Lit toutes les cartes, tous tableaux confondus, dans l'ordre du tableau."""
    with _cursor(settings, connection=connection) as cursor:
        cursor.execute(SELECT_CARDS_SQL)
        rows = cursor.fetchall() or []
    return [_card_from_row(row) for row in rows]


def load_card(settings: Any, card_id: Any, *, connection: Any = None) -> BenchCard:
    """Lit une carte ; lève :class:`CardNotFoundError` si elle n'existe pas."""
    identifier = _card_id(card_id)
    with _cursor(settings, connection=connection) as cursor:
        cursor.execute(SELECT_CARD_SQL, (identifier,))
        row = cursor.fetchone()
    if row is None:
        raise CardNotFoundError(f"carte introuvable : {identifier}")
    return _card_from_row(row)


def claim_card(
    settings: Any,
    card_id: Any,
    owner: str,
    *,
    lease_seconds: float = 300.0,
    connection: Any = None,
) -> bool:
    """Réserve atomiquement une carte à un propriétaire.

    La réservation vit en base, pas seulement dans le processus : deux
    planificateurs qui lisent la même carte ne peuvent pas la démarrer tous les
    deux. Le bail expire pour qu'une carte laissée par un processus mort soit
    reprise sans intervention manuelle.
    """
    identifier = _card_id(card_id)
    owner_text = owner.strip()
    if not owner_text:
        raise BoardError("le propriétaire d'une réservation ne peut pas être vide")
    if lease_seconds <= 0:
        raise BoardError("le bail de réservation doit être positif")
    with _cursor(settings, connection=connection, write=True) as cursor:
        cursor.execute(CLAIM_CARD_SQL, (owner_text, float(lease_seconds), identifier))
        return cursor.fetchone() is not None


def renew_claim(
    settings: Any,
    card_id: Any,
    owner: str,
    *,
    lease_seconds: float = 300.0,
    connection: Any = None,
) -> bool:
    """Prolonge un bail encore valide, sans ressusciter un bail expiré."""
    identifier = _card_id(card_id)
    owner_text = owner.strip()
    if not owner_text:
        raise BoardError("le propriétaire d'une réservation ne peut pas être vide")
    if lease_seconds <= 0:
        raise BoardError("le bail de réservation doit être positif")
    with _cursor(settings, connection=connection, write=True) as cursor:
        cursor.execute(RENEW_CLAIM_SQL, (float(lease_seconds), identifier, owner_text))
        return cursor.fetchone() is not None


def release_claim(
    settings: Any,
    card_id: Any,
    owner: str,
    *,
    connection: Any = None,
) -> bool:
    """Libère le bail d'un propriétaire ; un autre propriétaire n'est pas touché."""
    identifier = _card_id(card_id)
    with _cursor(settings, connection=connection, write=True) as cursor:
        cursor.execute(RELEASE_CLAIM_SQL, (identifier, owner.strip()))
        return cursor.fetchone() is not None


def _persist(
    settings: Any,
    card: BenchCard,
    updates: Mapping[str, Any],
    *,
    connection: Any = None,
) -> BenchCard:
    """Écrit les colonnes modifiées et renvoie la carte validée."""
    timestamp = _now()
    assignments = ", ".join(
        f"{column} = %s::jsonb" if column in _JSONB_COLUMNS else f"{column} = %s"
        for column in updates
    )
    parameters = tuple(
        _json(value) if isinstance(value, (dict, list)) else value for value in updates.values()
    ) + (timestamp, card.id)
    with _cursor(settings, connection=connection, write=True) as cursor:
        cursor.execute(UPDATE_CARD_SQL.format(assignments=assignments), parameters)
    return BenchCard.model_validate({**card.model_dump(), **updates, "updated_at": timestamp})


def create_card(
    settings: Any,
    manifest_path: str | Path,
    datasets: Iterable[str] | str | None = None,
    *,
    board: BenchBoardName | str | None = None,
    metadata_overrides: Mapping[str, Any] | None = None,
    early_stop_settings: EarlyStopSettings | Mapping[str, Any] | None = None,
    garage_after_bench: bool = True,
    campaign_profile: str | None = None,
    campaign_source: str | None = None,
    connection: Any = None,
) -> BenchCard:
    """Crée une carte en backlog après validation du manifeste et de l'empreinte.

    L'identité et les corrections suivent 005/006 : ``metadata_overrides`` est
    stocké sur la carte et appliqué à la validation, mais la cible et le nom
    servi restent hors des corrections. Le tableau vient de l'affinité de nœud
    du manifeste, sauf ``board`` explicite (utile aux tests et aux imports).
    """
    selected = _as_list(datasets)
    if not selected:
        raise BoardError("au moins un dataset est requis pour créer une carte")
    if any(not name.strip() for name in selected):
        raise BoardError("les noms de datasets ne peuvent pas être vides")
    overrides = _as_mapping(metadata_overrides)
    metadata = validate_manifest(manifest_path, settings, metadata_overrides=overrides)
    inspection: ManifestInspection = inspect_manifest(
        manifest_path, settings, metadata_overrides=overrides
    )
    selected_profile = str(campaign_profile or "").strip()
    selected_source = str(campaign_source or "").strip().lower()
    if metadata.observed_launch_sha256 and not selected_profile:
        raise BoardError("un manifeste de campagne exige un profil")
    if selected_source and not selected_profile:
        raise BoardError("campaign_source exige campaign_profile")
    snapshot: dict[str, Any] = {}
    if selected_profile:
        selected_source = selected_source or "campaign"
        # Résout la source allowlistée avant toute publication : un chemin
        # client ou une source inconnue ne peut jamais atteindre le runner.
        campaign_file_for(selected_source)
        metadata, recipe = resolve_campaign_recipe(metadata, selected_profile, selected_source)
        if recipe.hardware:
            check_campaign_workloads(recipe, select_datasets(_dataset_registry(settings), selected))
        selected_profile = recipe.profile_id
        snapshot = campaign_snapshot(recipe, metadata.manifest_sha256)
    elif selected_source:
        raise BoardError("campaign_source exige campaign_profile")
    board_name = (
        _as_enum(board, BenchBoardName, inspection.board) if board is not None else inspection.board
    )
    if not isinstance(board_name, BenchBoardName):
        board_name = BenchBoardName(board_name)
    footprint = gpu_footprint_of_metadata(metadata)
    stop_settings = (
        early_stop_settings
        if isinstance(early_stop_settings, EarlyStopSettings)
        else EarlyStopSettings.model_validate(dict(early_stop_settings or {}))
    )
    identifier = uuid4()
    timestamp = _now()
    resolved_manifest = str(Path(manifest_path).expanduser().resolve())
    slug = arm_directory_name(manifest_path)
    with _cursor(settings, connection=connection, write=True) as cursor:
        cursor.execute(SELECT_NEXT_POSITION_SQL)
        row = cursor.fetchone()
        position = int(row[0]) if row and row[0] is not None else 0
        card = BenchCard(
            id=identifier,
            slug=slug,
            manifest_path=resolved_manifest,
            status=BenchCardStatus.SCHEDULED,
            position=position,
            board=board_name,
            datasets=selected,
            gpu_footprint=footprint,
            metadata_overrides=overrides,
            campaign_profile=selected_profile or None,
            campaign_source=selected_source or None,
            campaign_snapshot=snapshot,
            grid_row=None,
            grid_col=None,
            scheduled_start_at=None,
            execution_state=ExecutionState.PENDING,
            deploy_started_at=None,
            bench_started_at=None,
            finished_at=None,
            error_note=None,
            progress=None,
            early_stop_settings=stop_settings,
            blocked=False,
            cancel_requested=False,
            garage_after_bench=garage_after_bench,
            created_at=timestamp,
            updated_at=timestamp,
        )
        cursor.execute(
            INSERT_CARD_SQL,
            (
                card.id,
                card.slug,
                card.manifest_path,
                card.status.value,
                card.position,
                card.board.value,
                list(card.datasets),
                card.gpu_footprint,
                _json(card.metadata_overrides),
                card.campaign_profile or "",
                card.campaign_source or "",
                _json(card.campaign_snapshot),
                card.grid_row,
                card.grid_col,
                card.scheduled_start_at,
                card.execution_state.value,
                card.deploy_started_at,
                card.bench_started_at,
                card.finished_at,
                card.error_note,
                None,
                _json(card.early_stop_settings.model_dump(mode="json")),
                card.blocked,
                card.cancel_requested,
                card.garage_after_bench,
                card.created_at,
                card.updated_at,
            ),
        )
    return card


def inspect_card_manifest(
    manifest_path: object,
    settings: Any = None,
    *,
    metadata_overrides: Mapping[str, Any] | None = None,
) -> ManifestInspection:
    """Inspecte un manifeste de carte sans le persister (031/041).

    Accepte le chemin, une carte déjà chargée, ou la forme
    ``(settings, manifest_path)`` utilisée par les routes.
    """
    reference = getattr(manifest_path, "manifest_path", None)
    if reference is not None and not isinstance(manifest_path, (str, Path, Mapping)):
        manifest_path = reference
    return inspect_manifest(
        manifest_path,
        settings,
        metadata_overrides=metadata_overrides,
    )


def _same_board(cards: Sequence[BenchCard], target: BenchCard) -> list[BenchCard]:
    selected = [card for card in cards if card.board is target.board]
    if all(card.id != target.id for card in selected):
        selected.append(target)
    return selected


def place_card(
    settings: Any,
    card_id: Any,
    grid_row: int,
    grid_col: int,
    *,
    cards: Sequence[BenchCard] | None = None,
    connection: Any = None,
) -> BenchCard:
    """Place ou déplace une carte, en appliquant la cascade de la grille 030.

    La validation et le décalage sont calculés sur les cartes du même tableau
    uniquement ; les deux tableaux ont des chaînes indépendantes. Seuls
    ``grid_row`` et ``grid_col`` sont écrits pour la cible et les cartes
    décalées.
    """
    target = load_card(settings, card_id, connection=connection)
    if target.blocked:
        raise BoardError("une carte bloquée doit être débloquée avant d'être placée")
    collection = list(cards) if cards is not None else load_cards(settings, connection=connection)
    same_board = _same_board(collection, target)
    validate_placement(same_board, target, grid_row, grid_col)
    shifted = insertion_shifts(same_board, target, grid_row, grid_col)
    timestamp = _now()
    with _cursor(settings, connection=connection, write=True) as cursor:
        cursor.execute(
            UPDATE_CARD_SQL.format(assignments="grid_row = %s, grid_col = %s"),
            (grid_row, grid_col, timestamp, target.id),
        )
        for card in shifted:
            if card.id == target.id:
                continue
            cursor.execute(
                UPDATE_CARD_SQL.format(assignments="grid_row = %s, grid_col = %s"),
                (card.grid_row, card.grid_col, timestamp, card.id),
            )
    return target.model_copy(
        update={
            "grid_row": grid_row,
            "grid_col": grid_col,
            "updated_at": timestamp,
        }
    )


def unplace_card(settings: Any, card_id: Any, *, connection: Any = None) -> BenchCard:
    """Retire une carte de la grille sans toucher à son statut.

    Une carte en déploiement ou en mesure occupe encore ses GPU : la retirer
    libérerait sa ligne et permettrait à une autre carte de réserver les mêmes
    cartes. L'appelant doit d'abord annuler ou terminer l'exécution.
    """
    identifier = _card_id(card_id)
    timestamp = _now()
    with _cursor(settings, connection=connection, write=True) as cursor:
        cursor.execute(SELECT_CARD_FOR_UPDATE_SQL, (identifier,))
        row = cursor.fetchone()
        if row is None:
            raise CardNotFoundError(f"carte introuvable : {identifier}")
        card = _card_from_row(row)
        if card.execution_state in {ExecutionState.DEPLOYING, ExecutionState.BENCHING}:
            raise BoardError("une carte active ne peut pas être retirée de la grille")
        cursor.execute(
            UPDATE_CARD_SQL.format(assignments="grid_row = %s, grid_col = %s")
            + " AND NOT (claimed_by IS NOT NULL AND claim_expires_at > now())",
            (None, None, timestamp, card.id),
        )
        if _rowcount(cursor) == 0:
            raise BoardError("une carte réservée ne peut pas être retirée de la grille")
    return BenchCard.model_validate(
        {
            **card.model_dump(),
            "grid_row": None,
            "grid_col": None,
            "updated_at": timestamp,
        }
    )


def set_blocked(
    settings: Any,
    card_id: Any,
    blocked: bool = True,
    *,
    connection: Any = None,
) -> BenchCard:
    """Pose ou lève le drapeau de blocage.

    Une carte bloquée quitte la grille pour libérer sa chaîne ; elle reste en
    backlog et peut être replacée après déblocage. Le blocage refuse une carte
    active ou réservée par un bail vivant : libérer sa cellule pendant qu'un
    runner déploie ou mesure rendrait les GPU à d'autres cartes.
    """
    identifier = _card_id(card_id)
    timestamp = _now()
    updates: dict[str, Any] = {"blocked": bool(blocked)}
    if blocked:
        updates.update({"grid_row": None, "grid_col": None})
    if not blocked:
        card = load_card(settings, card_id, connection=connection)
        return _persist(settings, card, updates, connection=connection)
    assignments = ", ".join(f"{column} = %s" for column in updates)
    parameters = tuple(updates.values()) + (timestamp, identifier)
    with _cursor(settings, connection=connection, write=True) as cursor:
        cursor.execute(SELECT_CARD_FOR_UPDATE_SQL, (identifier,))
        row = cursor.fetchone()
        if row is None:
            raise CardNotFoundError(f"carte introuvable : {identifier}")
        card = _card_from_row(row)
        if card.execution_state in {ExecutionState.DEPLOYING, ExecutionState.BENCHING}:
            raise BoardError("une carte active ne peut pas être bloquée")
        cursor.execute(
            UPDATE_CARD_SQL.format(assignments=assignments)
            + " AND NOT (claimed_by IS NOT NULL AND claim_expires_at > now())",
            parameters,
        )
        if _rowcount(cursor) == 0:
            raise BoardError("une carte réservée ne peut pas être bloquée")
    return BenchCard.model_validate({**card.model_dump(), **updates, "updated_at": timestamp})


def block_card(
    settings: Any,
    card_id: Any,
    note: str,
    *,
    owner: str | None = None,
    keep_placement: bool = False,
    connection: Any = None,
) -> BenchCard:
    """Bloque une carte avant publication et conserve le motif lisible.

    L'écriture est conditionnée au bail : un runner qui a perdu la propriété
    de la carte ne doit pas bloquer une tentative plus récente. Sans jeton
    explicite (appels historiques), l'écriture reste possible seulement si
    aucun bail vivant n'existe.

    ``keep_placement`` conserve la cellule lorsqu'un nettoyage a échoué : la
    carte reste bloquée et lisible, mais sa place n'est pas perdue tant que
    l'opérateur n'a pas repris le nettoyage.
    """
    identifier = _card_id(card_id)
    timestamp = _now()
    updates: dict[str, Any] = {
        "blocked": True,
        "error_note": str(note).strip(),
        "execution_state": ExecutionState.PENDING,
    }
    if not keep_placement:
        updates.update({"grid_row": None, "grid_col": None})
    assignments = ", ".join(f"{column} = %s" for column in updates)
    parameters = tuple(updates.values()) + (timestamp, identifier)
    owner_text = str(owner or "").strip()
    if owner_text:
        claim_guard = " AND claimed_by = %s AND claim_expires_at > now()"
        parameters += (owner_text,)
        lost_message = "le bail de la carte a été perdu avant le blocage"
    else:
        claim_guard = (
            " AND (claimed_by IS NULL OR claim_expires_at IS NULL OR claim_expires_at < now())"
        )
        lost_message = "une carte réservée ne peut pas être bloquée sans jeton de bail"
    with _cursor(settings, connection=connection, write=True) as cursor:
        cursor.execute(SELECT_CARD_FOR_UPDATE_SQL, (identifier,))
        row = cursor.fetchone()
        if row is None:
            raise CardNotFoundError(f"carte introuvable : {identifier}")
        card = _card_from_row(row)
        cursor.execute(
            UPDATE_CARD_SQL.format(assignments=assignments) + claim_guard,
            parameters,
        )
        if _rowcount(cursor) == 0:
            raise BoardError(lost_message)
    return BenchCard.model_validate({**card.model_dump(), **updates, "updated_at": timestamp})


def requeue_card(settings: Any, card_id: Any, *, connection: Any = None) -> BenchCard:
    """Remet une carte échouée ou annulée en attente, sans toucher aux mesures.

    Une carte terminée, en cours d'exécution ou encore réservée par un
    planificateur vivant est refusée : la reprise ne doit jamais interrompre un
    déploiement ou un banc vivant, ni permettre à un second planificateur de
    réclamer la même carte. La lecture verrouillée et l'écriture conditionnelle
    partagent une seule transaction.
    """
    identifier = _card_id(card_id)
    timestamp = _now()
    updates: dict[str, Any] = {
        "execution_state": ExecutionState.PENDING,
        "finished_at": None,
        "error_note": None,
        "progress": None,
        "blocked": False,
        "cancel_requested": False,
        "deploy_started_at": None,
        "bench_started_at": None,
    }
    assignments = ", ".join(
        f"{column} = %s::jsonb" if column in _JSONB_COLUMNS else f"{column} = %s"
        for column in updates
    )
    parameters = tuple(
        _json(value) if isinstance(value, (dict, list)) else value for value in updates.values()
    ) + (timestamp, identifier)
    with _cursor(settings, connection=connection, write=True) as cursor:
        cursor.execute(SELECT_CARD_FOR_UPDATE_SQL, (identifier,))
        row = cursor.fetchone()
        if row is None:
            raise CardNotFoundError(f"carte introuvable : {identifier}")
        card = _card_from_row(row)
        if card.status is BenchCardStatus.DONE:
            raise BoardError("une carte terminée ne peut pas être remise en attente")
        if card.execution_state in {ExecutionState.DEPLOYING, ExecutionState.BENCHING}:
            raise BoardError("une carte en cours d'exécution ne peut pas être remise en attente")
        cursor.execute(
            UPDATE_CARD_SQL.format(assignments=assignments)
            + " AND status <> %s"
            + " AND COALESCE(execution_state, 'pending') NOT IN (%s, %s)"
            + " AND NOT (claimed_by IS NOT NULL AND claim_expires_at > now())",
            parameters
            + (
                BenchCardStatus.DONE.value,
                ExecutionState.DEPLOYING.value,
                ExecutionState.BENCHING.value,
            ),
        )
        if _rowcount(cursor) == 0:
            raise BoardError("une carte réservée ne peut pas être remise en attente")
    return BenchCard.model_validate({**card.model_dump(), **updates, "updated_at": timestamp})


def cancel_card(settings: Any, card_id: Any, *, connection: Any = None) -> BenchCard:
    """Demande l'annulation coopérative ; le pipeline la constatera au checkpoint."""
    card = load_card(settings, card_id, connection=connection)
    return _persist(
        settings,
        card,
        {"cancel_requested": True},
        connection=connection,
    )


def delete_card(settings: Any, card_id: Any, *, connection: Any = None) -> bool:
    """Supprime une carte ; une carte déjà absente reste idempotente.

    Une carte active ou encore réservée n'est jamais supprimée : la ligne est
    le seul lien entre le runner et les ressources qu'il doit ranger.
    """
    identifier = _card_id(card_id)
    with _cursor(settings, connection=connection, write=True) as cursor:
        cursor.execute(SELECT_CARD_FOR_UPDATE_SQL, (identifier,))
        row = cursor.fetchone()
        if row is None:
            return False
        card = _card_from_row(row)
        if card.execution_state in {ExecutionState.DEPLOYING, ExecutionState.BENCHING}:
            raise BoardError("une carte active ne peut pas être supprimée")
        cursor.execute(
            DELETE_CARD_SQL + " AND NOT (claimed_by IS NOT NULL AND claim_expires_at > now())",
            (identifier,),
        )
        if _rowcount(cursor) == 0:
            raise BoardError("une carte réservée ne peut pas être supprimée")
    return True


def garage_card(
    settings: Any,
    card_id: Any,
    *,
    garage_after_bench: bool = False,
    connection: Any = None,
) -> BenchCard:
    """Consigne qu'une carte a été rangée et ne doit plus l'être automatiquement."""
    card = load_card(settings, card_id, connection=connection)
    return _persist(
        settings,
        card,
        {"garage_after_bench": bool(garage_after_bench)},
        connection=connection,
    )


def mark_deploying(settings: Any, card_id: Any, *, connection: Any = None) -> BenchCard:
    """Entre en déploiement ; les horodatages déjà posés ne sont jamais déplacés."""
    card = load_card(settings, card_id, connection=connection)
    timestamp = _now()
    return _persist(
        settings,
        card,
        {
            "execution_state": ExecutionState.DEPLOYING,
            "deploy_started_at": card.deploy_started_at or timestamp,
            "scheduled_start_at": card.scheduled_start_at or timestamp,
        },
        connection=connection,
    )


def mark_benching(settings: Any, card_id: Any, *, connection: Any = None) -> BenchCard:
    """Entre en mesure ; ``bench_started_at`` reste l'ancre du watchdog."""
    card = load_card(settings, card_id, connection=connection)
    timestamp = _now()
    return _persist(
        settings,
        card,
        {
            "execution_state": ExecutionState.BENCHING,
            "bench_started_at": card.bench_started_at or timestamp,
        },
        connection=connection,
    )


def mark_progress(
    settings: Any,
    card_id: Any,
    report: BenchProgressReport | Mapping[str, Any],
    *,
    connection: Any = None,
) -> BenchCard:
    """Stocke le dernier rapport de progression dans le JSONB de la carte."""
    card = load_card(settings, card_id, connection=connection)
    parsed = (
        report
        if isinstance(report, BenchProgressReport)
        else BenchProgressReport.model_validate(dict(report))
    )
    return _persist(
        settings,
        card,
        {"progress": parsed.model_dump(mode="json")},
        connection=connection,
    )


def _merge_failure_note(
    existing: str | None,
    note: str | None,
    cleanup_error: str | None,
) -> str | None:
    current = existing or ""
    parts: list[str] = []
    if note and note.strip() and note.strip() not in current:
        parts.append(note.strip())
    if cleanup_error and cleanup_error.strip():
        cleanup = f"garage: {cleanup_error.strip()}"
        if cleanup not in current:
            parts.append(cleanup)
    if not parts:
        return existing
    if not current:
        return "\n".join(parts)
    return f"{current}\n{'\n'.join(parts)}"


def mark_failed(
    settings: Any,
    card_id: Any,
    note: str | None = None,
    *,
    cleanup_error: str | None = None,
    connection: Any = None,
) -> BenchCard:
    """Lande une carte en échec en conservant la note d'origine.

    Une erreur de rangement est ajoutée à la suite de la note de banc, jamais
    à sa place : le diagnostic initial reste lisible pour la triage manuelle.
    """
    card = load_card(settings, card_id, connection=connection)
    timestamp = _now()
    return _persist(
        settings,
        card,
        {
            "execution_state": ExecutionState.FAILED,
            "finished_at": card.finished_at or timestamp,
            "error_note": _merge_failure_note(card.error_note, note, cleanup_error),
        },
        connection=connection,
    )


def mark_done(settings: Any, card_id: Any, *, connection: Any = None) -> BenchCard:
    """Lande la carte dans la colonne terminale ; ``finished_at`` est stable."""
    card = load_card(settings, card_id, connection=connection)
    timestamp = _now()
    return _persist(
        settings,
        card,
        {
            "status": BenchCardStatus.DONE,
            "finished_at": card.finished_at or timestamp,
        },
        connection=connection,
    )


def mark_cancelled(settings: Any, card_id: Any, *, connection: Any = None) -> BenchCard:
    """Lande une annulation coopérative ; la carte reste replaçable."""
    card = load_card(settings, card_id, connection=connection)
    timestamp = _now()
    return _persist(
        settings,
        card,
        {
            "execution_state": ExecutionState.CANCELLED,
            "finished_at": card.finished_at or timestamp,
            "cancel_requested": True,
        },
        connection=connection,
    )


def cancel_requested_cards(
    settings: Any,
    *,
    connection: Any = None,
) -> list[UUID]:
    """Lande les annulations en attente qui ne sont possédées par personne.

    Une carte réclamée reste au runner, qui voit le drapeau et termine son
    annulation coopérative. Une carte encore en attente n'a aucun runner pour
    lire le drapeau : sans ce balayage, elle resterait active indéfiniment.
    Une carte déjà en déploiement ou en mesure n'est jamais landée ici : ses
    ressources ne sont libérées que par le chemin de nettoyage du runner.
    Le prédicat de bail rend l'opération sûre entre plusieurs planificateurs.
    """
    with _cursor(settings, connection=connection, write=True) as cursor:
        cursor.execute(CANCEL_REQUESTED_SQL, (ExecutionState.CANCELLED.value,))
        rows = cursor.fetchall() or []
    return [row[0] for row in rows]


def purge_expired_done(
    settings: Any,
    *,
    retention_days: int | None = None,
    now: datetime | None = None,
    connection: Any = None,
) -> int:
    """Supprime les cartes ``done`` plus anciennes que la rétention configurée."""
    if retention_days is None:
        configured = getattr(settings, "done_retention_days", None)
        retention_days = int(configured) if configured is not None else DEFAULT_DONE_RETENTION_DAYS
    if retention_days < 0:
        raise BoardError("la rétention des cartes terminées ne peut pas être négative")
    reference = now or _now()
    cutoff = reference - timedelta(days=retention_days)
    with _cursor(settings, connection=connection, write=True) as cursor:
        cursor.execute(PURGE_EXPIRED_DONE_SQL, (BenchCardStatus.DONE.value, cutoff))
        return _rowcount(cursor)


def configured_datasets_file(settings: object) -> Path | None:
    """Même registre pour le formulaire, la carte, le runner et son sous-processus."""
    for name in ("datasets_file", "bench_datasets_file", "datasets_path"):
        value = (
            settings.get(name) if isinstance(settings, Mapping) else getattr(settings, name, None)
        )
        if value:
            return Path(value).expanduser().resolve()
    return None


def _dataset_registry(settings: Any = None) -> dict[str, Any]:
    return load_datasets_from_yml(configured_datasets_file(settings) or DATASETS_SETTINGS_PATH)


def all_workload_names(settings: Any = None) -> list[str]:
    """Noms de tous les workloads déclarés dans ``config/datasets.yml``."""
    return list(_dataset_registry(settings))


def default_workload_names(settings: Any = None) -> list[str]:
    """Noms des workloads marqués ``is_run_by_default``."""
    return [
        name
        for name, dataset in _dataset_registry(settings).items()
        if bool(getattr(dataset, "is_run_by_default", False))
    ]
