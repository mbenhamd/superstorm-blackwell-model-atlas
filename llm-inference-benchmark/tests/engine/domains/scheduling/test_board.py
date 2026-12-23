"""Tests hors ligne du tableau de banc, sans PostgreSQL réel.

La connexion est un faux curseur injecté : les tests vérifient les requêtes
émises, les paramètres JSONB et les transitions, jamais un serveur distant.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest

from apps.engine.domains.campaigns.profiles import CampaignProfileError
from apps.engine.domains.scheduling import board
from apps.engine.domains.scheduling.board import (
    CARD_COLUMNS,
    BoardError,
    CardNotFoundError,
    all_workload_names,
    block_card,
    cancel_card,
    cancel_requested_cards,
    claim_card,
    create_card,
    default_workload_names,
    delete_card,
    garage_card,
    inspect_card_manifest,
    load_card,
    load_cards,
    mark_benching,
    mark_cancelled,
    mark_deploying,
    mark_done,
    mark_failed,
    mark_progress,
    place_card,
    purge_expired_done,
    release_claim,
    renew_claim,
    requeue_card,
    set_blocked,
    unplace_card,
)
from apps.engine.models.bench_card import (
    BenchBoardName,
    BenchCard,
    BenchCardStatus,
    ExecutionState,
)
from apps.engine.models.bench_progress import BenchProgressReport, BenchProgressStage
from apps.engine.models.early_stop_settings import EarlyStopMode, EarlyStopSettings
from apps.engine.models.manifest_inspection import ManifestInspection
from apps.engine.models.metadata import SystemMetadata

FIXED = datetime(2026, 1, 2, 3, 4, 5, tzinfo=UTC)


class FakeCursor:
    """Curseur minimal : file de résultats et journal des exécutions."""

    def __init__(self, rows: list[Any] | None = None, rowcount: int = 0) -> None:
        self.rows = list(rows or [])
        self.executions: list[tuple[str, Any]] = []
        self.rowcount = rowcount
        self.closed = False

    def execute(self, sql: str, parameters: Any = None) -> None:
        self.executions.append((sql, parameters))

    def fetchone(self) -> Any:
        return self.rows.pop(0) if self.rows else None

    def fetchall(self) -> list[Any]:
        rows, self.rows = self.rows, []
        return rows

    def close(self) -> None:
        self.closed = True


class FakeConnection:
    """Connexion factice qui expose le même curseur à chaque ouverture."""

    def __init__(self, cursor: FakeCursor) -> None:
        self.fake_cursor = cursor
        self.commits = 0
        self.rollbacks = 0
        self.closed = False

    def cursor(self) -> FakeCursor:
        return self.fake_cursor

    def commit(self) -> None:
        self.commits += 1

    def rollback(self) -> None:
        self.rollbacks += 1

    def close(self) -> None:
        self.closed = True


def card(
    *,
    identifier: UUID | None = None,
    slug: str = "arm-a",
    position: int = 0,
    board_name: BenchBoardName = BenchBoardName.BENCH,
    status: BenchCardStatus = BenchCardStatus.SCHEDULED,
    grid_row: int | None = None,
    grid_col: int | None = None,
    execution_state: ExecutionState = ExecutionState.PENDING,
    deploy_started_at: datetime | None = None,
    bench_started_at: datetime | None = None,
    finished_at: datetime | None = None,
    error_note: str | None = None,
    blocked: bool = False,
    cancel_requested: bool = False,
    garage_after_bench: bool = True,
    progress: BenchProgressReport | None = None,
) -> BenchCard:
    return BenchCard(
        id=identifier or uuid4(),
        slug=slug,
        manifest_path=f"/workspace/{slug}/manifest.yaml",
        status=status,
        position=position,
        board=board_name,
        datasets=["dataset-a"],
        gpu_footprint=1,
        metadata_overrides={},
        grid_row=grid_row,
        grid_col=grid_col,
        execution_state=execution_state,
        deploy_started_at=deploy_started_at,
        bench_started_at=bench_started_at,
        finished_at=finished_at,
        error_note=error_note,
        progress=progress,
        blocked=blocked,
        cancel_requested=cancel_requested,
        garage_after_bench=garage_after_bench,
        created_at=FIXED,
        updated_at=FIXED,
    )


def row_of(value: BenchCard, *, status: str | None = None) -> tuple[Any, ...]:
    """Sérialise une carte dans l'ordre de ``CARD_COLUMNS``."""
    values: dict[str, Any] = {
        "id": value.id,
        "slug": value.slug,
        "manifest_path": value.manifest_path,
        "status": status or value.status.value,
        "position": value.position,
        "board": value.board.value,
        "datasets": list(value.datasets),
        "gpu_footprint": value.gpu_footprint,
        "metadata_overrides": dict(value.metadata_overrides),
        "campaign_profile": value.campaign_profile,
        "campaign_source": value.campaign_source,
        "campaign_snapshot": dict(value.campaign_snapshot),
        "grid_row": value.grid_row,
        "grid_col": value.grid_col,
        "scheduled_start_at": value.scheduled_start_at,
        "execution_state": value.execution_state.value,
        "deploy_started_at": value.deploy_started_at,
        "bench_started_at": value.bench_started_at,
        "finished_at": value.finished_at,
        "error_note": value.error_note,
        "progress": value.progress.model_dump(mode="json") if value.progress else None,
        "early_stop_settings": value.early_stop_settings.model_dump(mode="json"),
        "blocked": value.blocked,
        "cancel_requested": value.cancel_requested,
        "garage_after_bench": value.garage_after_bench,
        "created_at": value.created_at,
        "updated_at": value.updated_at,
    }
    return tuple(values[column] for column in CARD_COLUMNS)


def test_load_cards_reads_all_columns_and_maps_backlog_to_scheduled() -> None:
    stored = card(grid_col=2, position=4)
    cursor = FakeCursor(rows=[row_of(stored, status="backlog")])
    connection = FakeConnection(cursor)

    loaded = load_cards(object(), connection=connection)

    assert loaded == [
        stored.model_copy(
            update={"status": BenchCardStatus.SCHEDULED, "grid_col": 2, "position": 4}
        )
    ]
    assert cursor.executions[0][0].startswith("SELECT")
    assert connection.commits == 0
    assert cursor.closed is True
    assert connection.closed is False


def test_load_cards_returns_an_empty_list() -> None:
    assert load_cards(object(), connection=FakeConnection(FakeCursor())) == []


def test_load_card_raises_when_the_row_is_absent() -> None:
    with pytest.raises(CardNotFoundError):
        load_card(object(), uuid4(), connection=FakeConnection(FakeCursor()))


def test_load_card_rejects_an_invalid_identifier() -> None:
    with pytest.raises(CardNotFoundError):
        load_card(object(), "not-a-uuid", connection=FakeConnection(FakeCursor()))


def test_create_card_validates_manifest_and_persists_position_and_jsonb(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    manifest = tmp_path / "arm-a" / "manifest.yaml"
    manifest.parent.mkdir()
    manifest.write_text("kind: Deployment\n", encoding="utf-8")
    metadata = SystemMetadata(num_gpus=2, max_system_replicas=1)
    monkeypatch.setattr(board, "validate_manifest", lambda *args, **kwargs: metadata)
    monkeypatch.setattr(
        board,
        "inspect_manifest",
        lambda *args, **kwargs: ManifestInspection(board=BenchBoardName.TESTING),
    )
    cursor = FakeCursor(rows=[(7,)])
    connection = FakeConnection(cursor)

    created = create_card(
        object(),
        manifest,
        ["dataset-a", "dataset-b"],
        metadata_overrides={"num_gpus": 2},
        early_stop_settings=EarlyStopSettings(mode=EarlyStopMode.DISABLED),
        connection=connection,
    )

    assert created.slug == "arm-a"
    assert created.board is BenchBoardName.TESTING
    assert created.position == 7
    assert created.gpu_footprint == 2
    assert created.manifest_path == str(manifest.resolve())
    assert created.datasets == ["dataset-a", "dataset-b"]
    assert cursor.executions[0][1] is None
    insert_sql, parameters = cursor.executions[1]
    assert "INSERT INTO scheduled_experiments" in insert_sql
    assert parameters[3] == "scheduled"
    assert parameters[4] == 7
    assert parameters[5] == "testing"
    assert parameters[6] == ["dataset-a", "dataset-b"]
    assert parameters[8] == '{"num_gpus":2}'
    assert parameters[9] == ""
    assert parameters[10] == ""
    assert parameters[11] == "{}"
    assert json.loads(parameters[21])["mode"] == "disabled"
    assert parameters[24] is True
    assert connection.commits == 1


def test_create_card_applies_a_fixture_campaign_before_footprint(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    manifest = tmp_path / "arm-campaign" / "manifest.yaml"
    manifest.parent.mkdir()
    manifest.write_text("kind: Deployment\n", encoding="utf-8")
    metadata = SystemMetadata(
        gpu_type="B300",
        num_gpus=2,
        model="mistralai/Mistral-Medium-3.5-128B",
        runtime_version="vllm-openai-v0.8.1",
    )
    monkeypatch.setattr(board, "validate_manifest", lambda *args, **kwargs: metadata)
    monkeypatch.setattr(
        board,
        "inspect_manifest",
        lambda *args, **kwargs: ManifestInspection(board=BenchBoardName.BENCH),
    )
    cursor = FakeCursor(rows=[(0,)])
    created = create_card(
        object(),
        manifest,
        "dataset-a",
        campaign_profile="FIX-MS-VLLM",
        campaign_source="fixtures",
        connection=FakeConnection(cursor),
    )

    assert created.gpu_footprint == 2
    assert created.campaign_profile == "FIX-MS-VLLM"
    assert created.campaign_source == "fixtures"
    assert created.campaign_snapshot["tp"] == 2
    assert created.campaign_snapshot["context_cap"] == 16384
    insert_sql, parameters = cursor.executions[1]
    assert "INSERT INTO scheduled_experiments" in insert_sql
    assert parameters[9] == "FIX-MS-VLLM"
    assert parameters[10] == "fixtures"
    assert json.loads(parameters[11])["recorded_model_name"] == "mistral-medium-3.5"


def test_create_card_refuses_pending_or_unknown_campaign_source(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    manifest = tmp_path / "arm-pending" / "manifest.yaml"
    manifest.parent.mkdir()
    manifest.write_text("kind: Deployment\n", encoding="utf-8")
    metadata = SystemMetadata(
        gpu_type="B300",
        num_gpus=1,
        model="deepseek-ai/DeepSeek-V4.1-Flash-1017",
        runtime_version="vllm-openai-v0.8.1",
    )
    monkeypatch.setattr(board, "validate_manifest", lambda *args, **kwargs: metadata)
    monkeypatch.setattr(
        board,
        "inspect_manifest",
        lambda *args, **kwargs: ManifestInspection(board=BenchBoardName.BENCH),
    )
    cursor = FakeCursor(rows=[(0,)])

    with pytest.raises(CampaignProfileError, match="en attente"):
        create_card(
            object(),
            manifest,
            "dataset-a",
            campaign_profile="MI-078",
            campaign_source="campaign",
            connection=FakeConnection(cursor),
        )
    with pytest.raises(CampaignProfileError, match="source de campagne inconnue"):
        create_card(
            object(),
            manifest,
            "dataset-a",
            campaign_profile="FIX-MS-VLLM",
            campaign_source="../../etc/passwd",
            connection=FakeConnection(cursor),
        )
    assert all("INSERT INTO" not in sql for sql, _ in cursor.executions)


def test_create_card_requires_at_least_one_dataset() -> None:
    with pytest.raises(ValueError, match="dataset"):
        create_card(object(), Path("/tmp/manifest.yaml"), [])


def test_create_card_keeps_explicit_board_and_overrides(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    manifest = tmp_path / "arm-b" / "manifest.yaml"
    manifest.parent.mkdir()
    manifest.write_text("kind: Deployment\n", encoding="utf-8")
    captured: dict[str, Any] = {}

    def fake_validate(path: object, settings: object, **kwargs: Any) -> SystemMetadata:
        captured.update(kwargs)
        return SystemMetadata(num_gpus=1)

    monkeypatch.setattr(board, "validate_manifest", fake_validate)
    monkeypatch.setattr(
        board,
        "inspect_manifest",
        lambda *args, **kwargs: ManifestInspection(board=BenchBoardName.BENCH),
    )
    cursor = FakeCursor(rows=[(0,)])
    created = create_card(
        object(),
        manifest,
        "dataset-a",
        board=BenchBoardName.TESTING,
        metadata_overrides={"gpu_type": "B300"},
        connection=FakeConnection(cursor),
    )

    assert created.board is BenchBoardName.TESTING
    assert created.metadata_overrides == {"gpu_type": "B300"}
    assert captured["metadata_overrides"] == {"gpu_type": "B300"}


def test_inspect_card_manifest_delegates_to_the_dropzone_inspection(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    expected = ManifestInspection(board=BenchBoardName.BENCH, gpu_footprint=4)
    calls: list[tuple[Any, ...]] = []

    def fake_inspect(*args: Any, **kwargs: Any) -> ManifestInspection:
        calls.append((*args, kwargs))
        return expected

    monkeypatch.setattr(board, "inspect_manifest", fake_inspect)
    result = inspect_card_manifest("manifest.yaml", object(), metadata_overrides={"a": 1})

    assert result is expected
    assert calls[0][2] == {"metadata_overrides": {"a": 1}}


def test_place_card_writes_target_and_cascades_same_board_cards() -> None:
    target = card(identifier=uuid4(), grid_col=None)
    blocker = card(identifier=uuid4(), grid_row=0, grid_col=0)
    other_board = card(
        identifier=uuid4(),
        board_name=BenchBoardName.TESTING,
        grid_row=0,
        grid_col=0,
    )
    cursor = FakeCursor(rows=[row_of(target), row_of(target), row_of(blocker), row_of(other_board)])
    connection = FakeConnection(cursor)

    placed = place_card(
        object(),
        target.id,
        0,
        0,
        connection=connection,
    )

    assert placed.grid_row == 0
    assert placed.grid_col == 0
    updates = [execution for execution in cursor.executions if "UPDATE" in execution[0]]
    assert len(updates) == 2
    assert updates[0][1][:2] == (0, 0)
    assert updates[0][1][3] == target.id
    assert updates[1][1][:2] == (0, 1)
    assert updates[1][1][3] == blocker.id
    assert connection.commits == 1


def test_place_card_refuses_an_in_flight_target() -> None:
    target = card(execution_state=ExecutionState.BENCHING)
    cursor = FakeCursor(rows=[row_of(target)])
    with pytest.raises(ValueError, match="in flight"):
        place_card(object(), target.id, 0, 0, connection=FakeConnection(cursor))
    assert all("UPDATE" not in execution[0] for execution in cursor.executions)


def test_place_card_ignores_cards_of_the_other_board() -> None:
    target = card()
    other_board = card(identifier=uuid4(), board_name=BenchBoardName.TESTING, grid_col=0)
    cursor = FakeCursor(rows=[row_of(target), row_of(target), row_of(other_board)])
    connection = FakeConnection(cursor)

    place_card(object(), target.id, 0, 0, connection=connection)

    updates = [execution for execution in cursor.executions if "UPDATE" in execution[0]]
    assert len(updates) == 1
    assert updates[0][1][3] == target.id


def test_place_card_uses_an_explicit_card_collection() -> None:
    target = card(grid_col=0)
    cursor = FakeCursor(rows=[row_of(target)])
    connection = FakeConnection(cursor)

    place_card(object(), target.id, 0, 3, cards=[target], connection=connection)

    updates = [execution for execution in cursor.executions if "UPDATE" in execution[0]]
    assert len(updates) == 1
    assert updates[0][1][:2] == (0, 3)


def test_unplace_card_only_clears_the_grid_columns() -> None:
    target = card(grid_row=2, grid_col=4, blocked=True, execution_state=ExecutionState.FAILED)
    cursor = FakeCursor(rows=[row_of(target)], rowcount=1)
    connection = FakeConnection(cursor)

    result = unplace_card(object(), target.id, connection=connection)

    assert result.grid_row is None
    assert result.grid_col is None
    assert result.blocked is True
    assert result.execution_state is ExecutionState.FAILED
    update = next(
        execution
        for execution in cursor.executions
        if execution[0].startswith("UPDATE scheduled_experiments")
    )
    assert "grid_row = %s, grid_col = %s" in update[0]
    assert update[1] == (None, None, result.updated_at, target.id)
    assert "claimed_by IS NOT NULL" in update[0]


def test_unplace_card_refuses_a_live_claim_without_clearing() -> None:
    target = card(grid_row=1, grid_col=1)
    cursor = FakeCursor(rows=[row_of(target)], rowcount=0)
    connection = FakeConnection(cursor)

    with pytest.raises(board.BoardError, match="réservée"):
        unplace_card(object(), target.id, connection=connection)

    assert connection.rollbacks == 1


def test_unplace_card_refuses_an_active_card_without_writing() -> None:
    target = card(grid_row=1, grid_col=1, execution_state=ExecutionState.BENCHING)
    cursor = FakeCursor(rows=[row_of(target)])
    connection = FakeConnection(cursor)

    with pytest.raises(board.BoardError, match="active"):
        unplace_card(object(), target.id, connection=connection)

    assert not any(
        execution[0].startswith("UPDATE scheduled_experiments") for execution in cursor.executions
    )
    assert connection.rollbacks == 1


def test_claim_card_is_atomic_and_refuses_a_live_claim() -> None:
    identifier = uuid4()
    claimed_cursor = FakeCursor(rows=[(identifier,)])
    claimed_connection = FakeConnection(claimed_cursor)

    assert claim_card(object(), identifier, "owner-a", connection=claimed_connection) is True
    statement, parameters = claimed_cursor.executions[0]
    assert statement.startswith("UPDATE scheduled_experiments")
    assert "claimed_by = %s" in statement
    assert "claim_expires_at < now()" in statement
    assert "grid_row IS NOT NULL" in statement
    assert "grid_col IS NOT NULL" in statement
    assert parameters == ("owner-a", 300.0, identifier)

    refused_cursor = FakeCursor(rows=[])
    refused_connection = FakeConnection(refused_cursor)
    assert claim_card(object(), identifier, "owner-b", connection=refused_connection) is False


def test_claim_card_allows_an_active_cancel_request_without_grid() -> None:
    identifier = uuid4()
    cursor = FakeCursor(rows=[(identifier,)])
    connection = FakeConnection(cursor)

    assert claim_card(object(), identifier, "cleanup-owner", connection=connection) is True

    statement = cursor.executions[0][0]
    assert "COALESCE(cancel_requested, false) = true" in statement
    assert "IN ('deploying', 'benching')" in statement
    assert "COALESCE(cancel_requested, false) = false" in statement
    assert "grid_row IS NOT NULL" in statement


def test_renew_and_release_claim_are_owner_scoped() -> None:
    identifier = uuid4()
    renew_cursor = FakeCursor(rows=[(identifier,)])
    renew_connection = FakeConnection(renew_cursor)
    assert renew_claim(object(), identifier, "owner-a", connection=renew_connection) is True
    assert renew_cursor.executions[0][1] == (300.0, identifier, "owner-a")
    assert "claim_expires_at > now()" in renew_cursor.executions[0][0]

    release_cursor = FakeCursor(rows=[(identifier,)])
    release_connection = FakeConnection(release_cursor)
    assert release_claim(object(), identifier, "owner-a", connection=release_connection) is True
    assert release_cursor.executions[0][1] == (identifier, "owner-a")
    assert "claimed_by = %s" in release_cursor.executions[0][0]


def test_set_blocked_clears_the_grid_when_raised() -> None:
    target = card(grid_row=1, grid_col=2)
    cursor = FakeCursor(rows=[row_of(target)], rowcount=1)
    result = set_blocked(object(), target.id, True, connection=FakeConnection(cursor))

    assert result.blocked is True
    assert result.grid_row is None
    assert result.grid_col is None


def test_persist_binds_updated_at_exactly_once() -> None:
    target = card(grid_row=1, grid_col=2)
    cursor = FakeCursor(rows=[row_of(target)], rowcount=1)

    result = set_blocked(object(), target.id, True, connection=FakeConnection(cursor))

    update = next(execution for execution in cursor.executions if execution[0].startswith("UPDATE"))
    assert update[0].count("updated_at = %s") == 1
    assert update[1] == (True, None, None, result.updated_at, target.id)


def test_set_blocked_keeps_the_grid_when_lowered() -> None:
    target = card(grid_row=1, grid_col=2, blocked=True)
    cursor = FakeCursor(rows=[row_of(target)])
    result = set_blocked(object(), target.id, False, connection=FakeConnection(cursor))

    assert result.blocked is False
    assert result.grid_row == 1
    assert result.grid_col == 2


def test_cancel_card_is_idempotent_and_does_not_land_the_card() -> None:
    target = card(cancel_requested=True)
    cursor = FakeCursor(rows=[row_of(target)])
    result = cancel_card(object(), target.id, connection=FakeConnection(cursor))

    assert result.cancel_requested is True
    assert result.status is BenchCardStatus.SCHEDULED
    assert result.execution_state is ExecutionState.PENDING


def test_cancel_requested_cards_lands_only_unclaimed_rows() -> None:
    identifier = uuid4()
    cursor = FakeCursor(rows=[(identifier,)])
    connection = FakeConnection(cursor)
    landed = cancel_requested_cards(object(), connection=connection)

    assert landed == [identifier]
    sql, parameters = cursor.executions[0]
    assert "UPDATE scheduled_experiments" in sql
    assert "cancel_requested" in sql
    assert "COALESCE(execution_state, 'pending') = 'pending'" in sql
    assert "COALESCE(blocked, false) = false" in sql
    assert "claimed_by IS NULL" in sql
    assert "claim_expires_at < now()" in sql
    assert parameters == ("cancelled",)
    assert connection.commits == 1


def test_delete_card_reports_whether_a_row_was_removed() -> None:
    target = card()
    cursor = FakeCursor(rows=[row_of(target)], rowcount=1)
    connection = FakeConnection(cursor)
    assert delete_card(object(), target.id, connection=connection) is True
    delete = next(execution for execution in cursor.executions if "DELETE" in execution[0])
    assert delete[1] == (target.id,)
    assert connection.commits == 1

    missing_cursor = FakeCursor(rows=[])
    assert delete_card(object(), target.id, connection=FakeConnection(missing_cursor)) is False


def test_set_blocked_refuses_an_active_card() -> None:
    target = card(execution_state=ExecutionState.BENCHING)
    cursor = FakeCursor(rows=[row_of(target)], rowcount=1)

    with pytest.raises(BoardError, match="active"):
        set_blocked(object(), target.id, True, connection=FakeConnection(cursor))

    assert not any(statement.startswith("UPDATE") for statement, _ in cursor.executions)


def test_set_blocked_refuses_a_live_claim() -> None:
    target = card()
    cursor = FakeCursor(rows=[row_of(target)], rowcount=0)

    with pytest.raises(BoardError, match="réservée"):
        set_blocked(object(), target.id, True, connection=FakeConnection(cursor))

    update = next(execution for execution in cursor.executions if execution[0].startswith("UPDATE"))
    assert "claim_expires_at > now()" in update[0]


def test_delete_card_refuses_an_active_card() -> None:
    target = card(execution_state=ExecutionState.DEPLOYING)
    cursor = FakeCursor(rows=[row_of(target)], rowcount=1)

    with pytest.raises(BoardError, match="active"):
        delete_card(object(), target.id, connection=FakeConnection(cursor))

    assert not any("DELETE" in statement for statement, _ in cursor.executions)


def test_delete_card_refuses_a_live_claim() -> None:
    target = card()
    cursor = FakeCursor(rows=[row_of(target)], rowcount=0)

    with pytest.raises(BoardError, match="réservée"):
        delete_card(object(), target.id, connection=FakeConnection(cursor))

    delete = next(execution for execution in cursor.executions if "DELETE" in execution[0])
    assert "claim_expires_at > now()" in delete[0]


def test_requeue_card_clears_terminal_flags_and_claim() -> None:
    stored = card(
        execution_state=ExecutionState.FAILED,
        cancel_requested=True,
        error_note="boom",
        finished_at=FIXED,
    )
    cursor = FakeCursor(rows=[row_of(stored)], rowcount=1)
    connection = FakeConnection(cursor)

    requeued = requeue_card(object(), stored.id, connection=connection)

    assert requeued.execution_state is ExecutionState.PENDING
    assert requeued.cancel_requested is False
    assert requeued.error_note is None
    assert requeued.finished_at is None
    assert requeued.progress is None
    assert connection.commits == 1
    updates = [sql for sql, _ in cursor.executions if sql.startswith("UPDATE")]
    assert len(updates) == 1
    assert "FOR UPDATE" in cursor.executions[0][0]
    assert "NOT (claimed_by IS NOT NULL AND claim_expires_at > now())" in updates[0]


def test_requeue_card_refuses_a_live_claim_without_clearing_it() -> None:
    stored = card(execution_state=ExecutionState.PENDING)
    cursor = FakeCursor(rows=[row_of(stored)], rowcount=0)
    connection = FakeConnection(cursor)

    with pytest.raises(BoardError, match="réservée"):
        requeue_card(object(), stored.id, connection=connection)

    assert connection.commits == 0
    assert connection.rollbacks == 1
    assert [sql for sql, _ in cursor.executions if sql.startswith("UPDATE")]


def test_block_card_requires_the_current_claim_when_owner_is_known() -> None:
    stored = card(grid_row=0, grid_col=1)
    cursor = FakeCursor(rows=[row_of(stored)], rowcount=1)
    connection = FakeConnection(cursor)

    blocked = block_card(
        object(),
        stored.id,
        "campagne non publiable",
        owner="owner-a",
        connection=connection,
    )

    assert blocked.blocked is True
    assert blocked.execution_state is ExecutionState.PENDING
    assert blocked.grid_row is None and blocked.grid_col is None
    assert connection.commits == 1
    update_sql, update_parameters = next(
        execution for execution in cursor.executions if execution[0].startswith("UPDATE")
    )
    assert "claimed_by = %s AND claim_expires_at > now()" in update_sql
    assert update_parameters[-1] == "owner-a"


def test_block_card_can_keep_placement_after_a_failed_cleanup() -> None:
    stored = card(grid_row=0, grid_col=1)
    cursor = FakeCursor(rows=[row_of(stored)], rowcount=1)
    blocked = block_card(
        object(),
        stored.id,
        "campagne non publiable",
        owner="owner-a",
        keep_placement=True,
        connection=FakeConnection(cursor),
    )

    assert blocked.blocked is True
    assert blocked.grid_row == 0 and blocked.grid_col == 1
    update_sql, _ = next(
        execution for execution in cursor.executions if execution[0].startswith("UPDATE")
    )
    assert "grid_row" not in update_sql
    assert "grid_col" not in update_sql


def test_block_card_refuses_a_stale_owner_without_writing() -> None:
    stored = card()
    cursor = FakeCursor(rows=[row_of(stored)], rowcount=0)
    connection = FakeConnection(cursor)

    with pytest.raises(BoardError, match="bail"):
        block_card(
            object(), stored.id, "campagne non publiable", owner="owner-a", connection=connection
        )

    assert connection.commits == 0
    assert connection.rollbacks == 1
    assert [sql for sql, _ in cursor.executions if sql.startswith("UPDATE")]


def test_block_card_without_owner_refuses_a_live_claim() -> None:
    stored = card()
    cursor = FakeCursor(rows=[row_of(stored)], rowcount=1)
    connection = FakeConnection(cursor)

    blocked = block_card(object(), stored.id, "campagne non publiable", connection=connection)

    assert blocked.blocked is True
    update_sql, _ = next(
        execution for execution in cursor.executions if execution[0].startswith("UPDATE")
    )
    assert (
        "claimed_by IS NULL OR claim_expires_at IS NULL OR claim_expires_at < now()" in update_sql
    )


def test_garage_card_marks_the_card_as_already_garaged() -> None:
    target = card(garage_after_bench=True)
    cursor = FakeCursor(rows=[row_of(target)])
    result = garage_card(object(), target.id, connection=FakeConnection(cursor))

    assert result.garage_after_bench is False
    update = next(execution for execution in cursor.executions if execution[0].startswith("UPDATE"))
    assert "garage_after_bench = %s" in update[0]
    assert update[1][0] is False


def test_mark_deploying_anchors_deadlines_once() -> None:
    target = card()
    cursor = FakeCursor(rows=[row_of(target)])
    result = mark_deploying(object(), target.id, connection=FakeConnection(cursor))

    assert result.execution_state is ExecutionState.DEPLOYING
    assert result.deploy_started_at is not None
    assert result.scheduled_start_at is not None
    assert result.deploy_started_at == result.scheduled_start_at

    existing = result.model_copy(update={"deploy_started_at": FIXED, "scheduled_start_at": FIXED})
    second_cursor = FakeCursor(rows=[row_of(existing)])
    second = mark_deploying(object(), target.id, connection=FakeConnection(second_cursor))
    assert second.deploy_started_at == FIXED
    assert second.scheduled_start_at == FIXED


def test_mark_benching_anchors_the_watchdog_once() -> None:
    target = card()
    cursor = FakeCursor(rows=[row_of(target)])
    result = mark_benching(object(), target.id, connection=FakeConnection(cursor))

    assert result.execution_state is ExecutionState.BENCHING
    assert result.bench_started_at is not None

    existing = result.model_copy(update={"bench_started_at": FIXED})
    second_cursor = FakeCursor(rows=[row_of(existing)])
    second = mark_benching(object(), target.id, connection=FakeConnection(second_cursor))
    assert second.bench_started_at == FIXED


def test_mark_progress_persists_the_report_as_jsonb() -> None:
    target = card()
    report = BenchProgressReport(
        stage=BenchProgressStage.BENCHMARKING,
        detail="dataset-a@8",
        reported_at=FIXED,
    )
    cursor = FakeCursor(rows=[row_of(target)])
    result = mark_progress(object(), target.id, report, connection=FakeConnection(cursor))

    assert result.progress == report
    update = next(execution for execution in cursor.executions if execution[0].startswith("UPDATE"))
    assert json.loads(update[1][0]) == report.model_dump(mode="json")


def test_mark_failed_preserves_the_first_note_and_appends_cleanup() -> None:
    target = card(error_note="bench failed", execution_state=ExecutionState.BENCHING)
    cursor = FakeCursor(rows=[row_of(target)])
    result = mark_failed(
        object(),
        target.id,
        "bench failed",
        cleanup_error="git push refused",
        connection=FakeConnection(cursor),
    )

    assert result.execution_state is ExecutionState.FAILED
    assert result.error_note == "bench failed\ngarage: git push refused"
    assert result.finished_at is not None


def test_mark_failed_keeps_the_original_note_when_cleanup_fails_later() -> None:
    target = card(error_note="bench failed", execution_state=ExecutionState.FAILED)
    cursor = FakeCursor(rows=[row_of(target)])
    result = mark_failed(
        object(),
        target.id,
        cleanup_error="garage timeout",
        connection=FakeConnection(cursor),
    )
    assert result.error_note == "bench failed\ngarage: garage timeout"


def test_mark_done_lands_the_card_and_keeps_finished_at_stable() -> None:
    target = card(execution_state=ExecutionState.BENCHING)
    cursor = FakeCursor(rows=[row_of(target)])
    result = mark_done(object(), target.id, connection=FakeConnection(cursor))
    assert result.status is BenchCardStatus.DONE
    assert result.finished_at is not None

    existing = result.model_copy(update={"finished_at": FIXED})
    second_cursor = FakeCursor(rows=[row_of(existing)])
    second = mark_done(object(), target.id, connection=FakeConnection(second_cursor))
    assert second.finished_at == FIXED


def test_mark_cancelled_lands_the_cooperative_cancel() -> None:
    target = card(execution_state=ExecutionState.BENCHING, cancel_requested=True)
    cursor = FakeCursor(rows=[row_of(target)])
    result = mark_cancelled(object(), target.id, connection=FakeConnection(cursor))

    assert result.execution_state is ExecutionState.CANCELLED
    assert result.status is BenchCardStatus.SCHEDULED
    assert result.cancel_requested is True
    assert result.finished_at is not None


def test_purge_expired_done_uses_the_configured_retention() -> None:
    cursor = FakeCursor(rowcount=3)
    connection = FakeConnection(cursor)
    now = datetime(2026, 2, 1, tzinfo=UTC)
    removed = purge_expired_done(object(), retention_days=7, now=now, connection=connection)

    assert removed == 3
    sql, parameters = cursor.executions[0]
    assert "DELETE FROM scheduled_experiments" in sql
    assert parameters[0] == "done"
    assert parameters[1] == now - timedelta(days=7)
    assert connection.commits == 1


def test_purge_expired_done_rejects_negative_retention() -> None:
    with pytest.raises(ValueError, match="négative"):
        purge_expired_done(object(), retention_days=-1, connection=FakeConnection(FakeCursor()))


def test_workload_names_read_the_dataset_registry(monkeypatch: pytest.MonkeyPatch) -> None:
    class Dataset:
        def __init__(self, default: bool) -> None:
            self.is_run_by_default = default

    monkeypatch.setattr(
        board,
        "_dataset_registry",
        lambda settings=None: {
            "default": Dataset(True),
            "other": Dataset(False),
        },
    )

    assert all_workload_names() == ["default", "other"]
    assert default_workload_names() == ["default"]


def test_get_postgres_connection_is_used_when_no_connection_is_injected(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    cursor = FakeCursor(rows=[])
    connection = FakeConnection(cursor)
    seen: list[Any] = []
    monkeypatch.setattr(
        board,
        "get_postgres_connection",
        lambda settings: seen.append(settings) or connection,
    )

    assert load_cards("settings") == []
    assert seen == ["settings"]
    assert connection.closed is True


def test_mi355x_card_checks_route_registry_and_snapshot_before_publication(tmp_path: Path) -> None:
    from types import SimpleNamespace

    import yaml

    from apps.engine.constants import PROJECT_ROOT
    from apps.engine.domains.campaigns.profiles import load_campaign_profile
    from apps.engine.domains.scheduling.runner import _campaign_preflight
    from scripts.mi355x import predictor_fragment

    profile = load_campaign_profile("MI-009")
    settings = SimpleNamespace(workspace_root=tmp_path, datasets_file=None)
    path = tmp_path / "garage" / "bench" / "qwen" / "manifest.yaml"
    path.parent.mkdir(parents=True)
    service = {"kind": "InferenceService", **predictor_fragment(profile, "vllm-v1.0.0")}
    path.write_text(yaml.safe_dump(service))
    cursor = FakeCursor(rows=[(0,)])
    connection = FakeConnection(cursor)

    def schedule(dataset: str) -> BenchCard:
        return create_card(
            settings, path, dataset, campaign_profile=profile.profile_id, connection=connection
        )

    with pytest.raises(CampaignProfileError, match="route KServe"):
        schedule("unique-prompts-smoke")
    service["status"] = {"url": "https://service.invalid"}
    path.write_text(yaml.safe_dump(service))
    with pytest.raises(CampaignProfileError, match="126976 > contexte 16384"):
        schedule("agentic-code")
    settings.datasets_file = PROJECT_ROOT / "config/datasets.e2e.yml"
    assert all_workload_names(settings) == ["unique-prompts-smoke"]
    with pytest.raises(ValueError):
        schedule("chatbot-multiturn")
    assert not cursor.executions
    created = schedule("unique-prompts-smoke")
    assert created.gpu_footprint == 1
    assert created.campaign_snapshot["manifest_sha256"]
    _campaign_preflight(settings, created)
    with pytest.raises(CampaignProfileError, match="modifié"):
        _campaign_preflight(settings, created.model_copy(update={"campaign_snapshot": {}}))
