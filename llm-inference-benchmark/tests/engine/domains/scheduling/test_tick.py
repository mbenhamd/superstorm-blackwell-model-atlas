"""Tests hors ligne du répartiteur 034 et du DDL portable.

Aucun test n'ouvre de connexion PostgreSQL : les connexions sont des doubles
qui enregistrent les statements, et les cartes sont de simples objets. Les
fils de pipeline sont des callables injectés, ce qui rend les ticks
déterministes.
"""

from __future__ import annotations

import threading
import time
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any
from uuid import uuid4

import pytest

from apps.engine.domains.scheduling import tick
from apps.engine.domains.scheduling.tick import BenchScheduler, needs_runner
from apps.engine.models.bench_card import BenchBoardName, BenchCardStatus, ExecutionState
from scripts.db import create_scheduled_experiments_table as ddl

NOW = datetime(2026, 1, 2, 3, 4, 5, tzinfo=UTC)


def _card(
    identifier: Any | None = None,
    *,
    board: BenchBoardName | str = BenchBoardName.BENCH,
    row: int | None = 0,
    col: int | None = 0,
    status: BenchCardStatus | str = BenchCardStatus.SCHEDULED,
    execution_state: ExecutionState | str | None = ExecutionState.PENDING,
    blocked: bool = False,
    cancel_requested: bool = False,
    footprint: int = 1,
) -> SimpleNamespace:
    return SimpleNamespace(
        id=identifier or uuid4(),
        board=board,
        grid_row=row,
        grid_col=col,
        status=status,
        execution_state=execution_state,
        blocked=blocked,
        cancel_requested=cancel_requested,
        gpu_footprint=footprint,
    )


def _wait_until(predicate: Any, timeout: float = 3.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(0.005)
    raise AssertionError("condition non atteinte avant l'échéance")


def _install(
    monkeypatch: pytest.MonkeyPatch,
    cards: list[Any],
    *,
    purged: list[Any] | None = None,
) -> None:
    monkeypatch.setattr(tick, "load_cards", lambda settings: list(cards))
    monkeypatch.setattr(
        tick,
        "purge_expired_done",
        lambda settings, *, now=None: (purged.append(now) if purged is not None else 0) or 0,
    )
    monkeypatch.setattr(tick, "cancel_requested_cards", lambda settings: [])


# ---------------------------------------------------------------------------
# Prédicat de dispatch
# ---------------------------------------------------------------------------


def test_placed_pending_card_is_ready() -> None:
    card = _card()
    assert needs_runner(card, [card]) is True


def test_unplaced_blocked_cancelled_and_terminal_cards_are_not_ready() -> None:
    unplaced = _card(row=None, col=None)
    blocked = _card(blocked=True)
    cancelled = _card(cancel_requested=True)
    failed = _card(execution_state=ExecutionState.FAILED)
    cancelled_state = _card(execution_state=ExecutionState.CANCELLED)
    done = _card(status=BenchCardStatus.DONE)
    for card in (unplaced, blocked, cancelled, failed, cancelled_state, done):
        assert needs_runner(card, [card]) is False


def test_active_cancel_request_is_dispatchable_for_cleanup() -> None:
    deploying = _card(
        col=1,
        row=0,
        execution_state=ExecutionState.DEPLOYING,
        cancel_requested=True,
    )
    benching = _card(
        col=1,
        row=0,
        execution_state=ExecutionState.BENCHING,
        cancel_requested=True,
    )
    predecessor = _card(col=0, row=0)
    assert needs_runner(deploying, [predecessor, deploying]) is True
    assert needs_runner(benching, [predecessor, benching]) is True
    assert needs_runner(_card(cancel_requested=True), []) is False


def test_chain_waits_for_every_row_sharing_predecessor() -> None:
    first = _card(col=0, row=0)
    second = _card(col=1, row=0)
    cards = [first, second]
    assert needs_runner(second, cards) is False
    first.execution_state = ExecutionState.FAILED
    assert needs_runner(second, cards) is True


def test_disjoint_rows_run_in_parallel() -> None:
    first = _card(col=0, row=0)
    parallel = _card(col=1, row=1)
    assert needs_runner(parallel, [first, parallel]) is True


def test_done_predecessor_frees_the_chain() -> None:
    first = _card(col=0, row=0)
    second = _card(col=1, row=0)
    first.status = BenchCardStatus.DONE
    assert needs_runner(second, [first, second]) is True


def test_two_boards_have_independent_chains() -> None:
    bench = _card(board=BenchBoardName.BENCH, col=0, row=0)
    testing = _card(board=BenchBoardName.TESTING, col=1, row=0)
    assert needs_runner(testing, [bench, testing]) is True


def test_same_board_still_waits() -> None:
    bench = _card(board=BenchBoardName.BENCH, col=0, row=0)
    waiting = _card(board=BenchBoardName.BENCH, col=1, row=0)
    assert needs_runner(waiting, [bench, waiting]) is False


@pytest.mark.parametrize("state", [ExecutionState.DEPLOYING, ExecutionState.BENCHING])
def test_resume_accepts_in_flight_states_without_an_owner(state: ExecutionState) -> None:
    card = _card(execution_state=state)
    assert needs_runner(card, [card]) is True


def test_backlog_status_is_still_scheduled() -> None:
    card = _card(status="backlog")
    assert needs_runner(card, [card]) is True


# ---------------------------------------------------------------------------
# Tick et possession des fils
# ---------------------------------------------------------------------------


def test_tick_lands_pending_cancellations_before_dispatch(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    card = _card(cancel_requested=True)
    _install(monkeypatch, [card])
    swept: list[Any] = []
    monkeypatch.setattr(
        tick,
        "cancel_requested_cards",
        lambda settings: swept.append(settings) or [],
    )
    scheduler = BenchScheduler(SimpleNamespace(), lambda *args, **kwargs: None)
    assert scheduler.tick_once(NOW) == []
    assert swept


def test_tick_purges_then_dispatches_ready_cards(monkeypatch: pytest.MonkeyPatch) -> None:
    ready = _card(col=0, row=0)
    waiting = _card(col=1, row=0)
    purged: list[Any] = []
    _install(monkeypatch, [ready, waiting], purged=purged)
    calls: list[Any] = []
    release = threading.Event()

    def fake_runner(settings: Any, card_id: Any, *, sleep: Any) -> None:
        calls.append(card_id)
        release.wait(timeout=3)

    scheduler = BenchScheduler(SimpleNamespace(), fake_runner)
    try:
        claimed = scheduler.tick_once(NOW)
        _wait_until(lambda: len(calls) == 1)
        assert claimed == [ready.id]
        assert purged == [NOW]
        assert scheduler.running_card_ids == {ready.id}
    finally:
        release.set()
    _wait_until(lambda: scheduler.running_card_ids == set())


def test_second_tick_does_not_double_own_a_running_card(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    card = _card()
    _install(monkeypatch, [card])
    calls: list[Any] = []
    release = threading.Event()

    def fake_runner(settings: Any, card_id: Any, *, sleep: Any) -> None:
        calls.append(card_id)
        release.wait(timeout=3)

    scheduler = BenchScheduler(SimpleNamespace(), fake_runner)
    try:
        assert scheduler.tick_once(NOW) == [card.id]
        assert scheduler.tick_once(NOW) == []
        _wait_until(lambda: len(calls) == 1)
        assert calls == [card.id]
    finally:
        release.set()
    _wait_until(lambda: scheduler.running_card_ids == set())


def test_two_scheduler_instances_cannot_claim_the_same_card(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    card = _card()
    _install(monkeypatch, [card])
    claimed: set[Any] = set()
    lock = threading.Lock()

    def claim(settings: Any, card_id: Any, owner: str, *, lease_seconds: float) -> bool:
        with lock:
            if card_id in claimed:
                return False
            claimed.add(card_id)
            return True

    def release(settings: Any, card_id: Any, owner: str) -> bool:
        with lock:
            claimed.discard(card_id)
            return True

    calls: list[Any] = []
    release_event = threading.Event()

    def fake_runner(settings: Any, card_id: Any, *, sleep: Any) -> None:
        calls.append(card_id)
        release_event.wait(timeout=3)

    first = BenchScheduler(SimpleNamespace(), fake_runner, claim=claim, release=release)
    second = BenchScheduler(SimpleNamespace(), fake_runner, claim=claim, release=release)
    try:
        assert first.tick_once(NOW) == [card.id]
        assert second.tick_once(NOW) == []
        _wait_until(lambda: calls == [card.id])
    finally:
        release_event.set()
    _wait_until(lambda: first.running_card_ids == set())
    _wait_until(lambda: not claimed)


def test_claim_failure_prevents_dispatch(monkeypatch: pytest.MonkeyPatch) -> None:
    card = _card()
    _install(monkeypatch, [card])
    calls: list[Any] = []

    def failing_claim(settings: Any, card_id: Any, owner: str, *, lease_seconds: float) -> bool:
        raise RuntimeError("db")

    scheduler = BenchScheduler(
        SimpleNamespace(),
        lambda *args, **kwargs: calls.append(args),
        claim=failing_claim,
    )

    assert scheduler.tick_once(NOW) == []
    assert calls == []


def test_claim_loss_fences_the_running_pipeline(monkeypatch: pytest.MonkeyPatch) -> None:
    card = _card()
    _install(monkeypatch, [card])
    observed: list[str] = []
    released: list[Any] = []

    def fake_runner(settings: Any, card_id: Any, *, sleep: Any, fence: Any) -> None:
        while fence():
            time.sleep(0.005)
        observed.append("fenced")

    scheduler = BenchScheduler(
        SimpleNamespace(),
        fake_runner,
        claim=lambda *args, **kwargs: True,
        release=lambda settings, card_id, owner: released.append(card_id) or True,
        renew=lambda *args, **kwargs: False,
        lease_seconds=1.0,
        heartbeat_seconds=0.01,
    )

    assert scheduler.tick_once(NOW) == [card.id]
    _wait_until(lambda: observed == ["fenced"])
    _wait_until(lambda: released == [card.id])
    _wait_until(lambda: scheduler.running_card_ids == set())


def test_fence_expires_while_a_renewal_is_blocked(monkeypatch: pytest.MonkeyPatch) -> None:
    card = _card()
    _install(monkeypatch, [card])
    observed: list[str] = []
    released: list[Any] = []

    def fake_runner(settings: Any, card_id: Any, *, sleep: Any, fence: Any) -> None:
        while fence():
            time.sleep(0.002)
        observed.append("fenced")

    def blocked_renew(*args: Any, **kwargs: Any) -> bool:
        time.sleep(0.5)
        return True

    scheduler = BenchScheduler(
        SimpleNamespace(),
        fake_runner,
        claim=lambda *args, **kwargs: True,
        release=lambda settings, card_id, owner: released.append(card_id) or True,
        renew=blocked_renew,
        lease_seconds=0.1,
        heartbeat_seconds=0.01,
    )

    assert scheduler.tick_once(NOW) == [card.id]
    _wait_until(lambda: observed == ["fenced"])
    _wait_until(lambda: released == [card.id])
    _wait_until(lambda: scheduler.running_card_ids == set())


def test_default_pipeline_wrapper_forwards_fence(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: dict[str, Any] = {}

    def fake_runner(
        settings: Any,
        card_id: Any,
        *,
        sleep: Any,
        fence: Any = None,
        owner: Any = None,
    ) -> None:
        seen["settings"] = settings
        seen["card_id"] = card_id
        seen["fence"] = fence
        seen["owner"] = owner

    monkeypatch.setattr(tick.runner, "run_card_pipeline", fake_runner)

    def fence() -> bool:
        return False

    settings = SimpleNamespace()

    tick.run_card_pipeline(
        settings,
        "card-1",
        sleep=lambda _: None,
        fence=fence,
        owner="owner-a",
    )

    assert seen["settings"] is settings
    assert seen["card_id"] == "card-1"
    assert seen["fence"] is fence
    assert seen["owner"] == "owner-a"


def test_invoke_runner_forwards_owner_only_to_signatures_that_accept_it() -> None:
    seen: dict[str, Any] = {}

    def with_owner(settings: Any, card_id: Any, *, sleep: Any, owner: Any) -> None:
        seen["owner"] = owner

    def legacy(settings: Any, card_id: Any, *, sleep: Any) -> None:
        seen["legacy"] = True

    tick._invoke_runner(with_owner, object(), "card-1", lambda _: None, owner="owner-a")
    tick._invoke_runner(legacy, object(), "card-1", lambda _: None, owner="owner-a")

    assert seen == {"owner": "owner-a", "legacy": True}


def test_heartbeat_start_failure_releases_the_claim(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    released: list[Any] = []
    scheduler = BenchScheduler(
        SimpleNamespace(),
        lambda *args, **kwargs: None,
        claim=lambda *args, **kwargs: True,
        release=lambda settings, card_id, owner: released.append(card_id) or True,
        renew=lambda *args, **kwargs: True,
    )
    real_thread = threading.Thread

    class FailingHeartbeatThread(real_thread):
        def start(self) -> None:
            if self.name.startswith("bench-claim-"):
                raise RuntimeError("thread indisponible")
            super().start()

    monkeypatch.setattr(tick.threading, "Thread", FailingHeartbeatThread)
    scheduler._run_card(uuid4())

    assert len(released) == 1
    assert scheduler.running_card_ids == set()


def test_two_boards_are_dispatched_in_the_same_tick(monkeypatch: pytest.MonkeyPatch) -> None:
    bench = _card(board=BenchBoardName.BENCH, col=0, row=0)
    testing = _card(board=BenchBoardName.TESTING, col=1, row=0)
    _install(monkeypatch, [bench, testing])
    calls: list[Any] = []
    release = threading.Event()

    def fake_runner(settings: Any, card_id: Any, *, sleep: Any) -> None:
        calls.append(card_id)
        release.wait(timeout=3)

    scheduler = BenchScheduler(SimpleNamespace(), fake_runner)
    try:
        claimed = scheduler.tick_once(NOW)
        _wait_until(lambda: len(calls) == 2)
        assert set(claimed) == {bench.id, testing.id}
        assert set(calls) == {bench.id, testing.id}
    finally:
        release.set()
    _wait_until(lambda: scheduler.running_card_ids == set())


def test_resume_dispatches_benching_card_after_restart(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    card = _card(execution_state=ExecutionState.BENCHING)
    _install(monkeypatch, [card])
    calls: list[Any] = []
    release = threading.Event()

    def fake_runner(settings: Any, card_id: Any, *, sleep: Any) -> None:
        calls.append(card_id)
        release.wait(timeout=3)

    scheduler = BenchScheduler(SimpleNamespace(), fake_runner)
    try:
        assert scheduler.tick_once(NOW) == [card.id]
        _wait_until(lambda: calls == [card.id])
    finally:
        release.set()


def test_chain_advances_only_after_predecessor_leaves(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    first = _card(col=0, row=0)
    second = _card(col=1, row=0)
    cards = [first, second]
    _install(monkeypatch, cards)
    calls: list[Any] = []
    first_release = threading.Event()
    second_release = threading.Event()

    def fake_runner(settings: Any, card_id: Any, *, sleep: Any) -> None:
        calls.append(card_id)
        if card_id == first.id:
            first_release.wait(timeout=3)
        else:
            second_release.wait(timeout=3)

    scheduler = BenchScheduler(SimpleNamespace(), fake_runner)
    try:
        assert scheduler.tick_once(NOW) == [first.id]
        _wait_until(lambda: calls == [first.id])
        assert scheduler.tick_once(NOW) == []
        first.execution_state = ExecutionState.FAILED
        first_release.set()
        _wait_until(lambda: first.id not in scheduler.running_card_ids)
        assert scheduler.tick_once(NOW) == [second.id]
        _wait_until(lambda: calls == [first.id, second.id])
    finally:
        first_release.set()
        second_release.set()
    _wait_until(lambda: scheduler.running_card_ids == set())


def test_purge_failure_does_not_block_dispatch(monkeypatch: pytest.MonkeyPatch) -> None:
    card = _card()
    monkeypatch.setattr(tick, "load_cards", lambda settings: [card])
    monkeypatch.setattr(
        tick,
        "purge_expired_done",
        lambda settings, *, now=None: (_ for _ in ()).throw(RuntimeError("db")),
    )
    calls: list[Any] = []
    release = threading.Event()

    def fake_runner(settings: Any, card_id: Any, *, sleep: Any) -> None:
        calls.append(card_id)
        release.wait(timeout=3)

    scheduler = BenchScheduler(SimpleNamespace(), fake_runner)
    try:
        assert scheduler.tick_once(NOW) == [card.id]
        _wait_until(lambda: calls == [card.id])
    finally:
        release.set()


def test_load_failure_does_not_raise(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        tick,
        "load_cards",
        lambda settings: (_ for _ in ()).throw(RuntimeError("db")),
    )
    monkeypatch.setattr(tick, "purge_expired_done", lambda settings, *, now=None: 0)
    scheduler = BenchScheduler(SimpleNamespace(), lambda *args, **kwargs: None)
    assert scheduler.tick_once(NOW) == []


def test_disabled_backend_dispatches_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    card = _card()
    _install(monkeypatch, [card])
    calls: list[Any] = []
    scheduler = BenchScheduler(
        SimpleNamespace(execution_backend="kubernetes"),
        lambda *args, **kwargs: calls.append(args),
    )
    assert scheduler.tick_once(NOW) == []
    assert calls == []


def test_start_and_stop_are_explicit_and_idempotent(monkeypatch: pytest.MonkeyPatch) -> None:
    card = _card()
    _install(monkeypatch, [card])
    calls: list[Any] = []
    release = threading.Event()

    def fake_runner(settings: Any, card_id: Any, *, sleep: Any) -> None:
        calls.append(card_id)
        release.wait(timeout=3)

    scheduler = BenchScheduler(SimpleNamespace(), fake_runner, interval_seconds=0.01)
    try:
        assert scheduler.started is False
        scheduler.start()
        scheduler.start()
        _wait_until(lambda: calls == [card.id])
        assert scheduler.started is True
    finally:
        release.set()
        scheduler.stop()
    assert scheduler.started is False


def test_runner_without_a_sleep_parameter_is_supported(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    card = _card()
    _install(monkeypatch, [card])
    calls: list[Any] = []

    def simple_runner(settings: Any, card_id: Any) -> None:
        calls.append(card_id)

    scheduler = BenchScheduler(SimpleNamespace(), simple_runner)
    assert scheduler.tick_once(NOW) == [card.id]
    _wait_until(lambda: calls == [card.id])


def test_runner_exception_is_contained_and_releases_ownership(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    card = _card()
    _install(monkeypatch, [card])
    finished = threading.Event()

    def failing_runner(settings: Any, card_id: Any, *, sleep: Any) -> None:
        finished.set()
        raise RuntimeError("runner")

    scheduler = BenchScheduler(SimpleNamespace(), failing_runner)
    assert scheduler.tick_once(NOW) == [card.id]
    _wait_until(finished.is_set)
    _wait_until(lambda: scheduler.running_card_ids == set())


# ---------------------------------------------------------------------------
# DDL portable
# ---------------------------------------------------------------------------


def test_create_table_covers_the_board_columns_and_defaults() -> None:
    sql = ddl.CREATE_TABLE_SQL
    assert "CREATE TABLE IF NOT EXISTS scheduled_experiments" in sql
    for fragment in (
        "id UUID PRIMARY KEY",
        "manifest_path TEXT UNIQUE",
        "status TEXT DEFAULT 'backlog'",
        "datasets TEXT[] DEFAULT '{}'",
        "board TEXT DEFAULT 'bench'",
        "metadata_overrides JSONB",
        "scheduled_start_at TIMESTAMPTZ",
        "execution_state TEXT",
        "deploy_started_at TIMESTAMPTZ",
        "bench_started_at TIMESTAMPTZ",
        "finished_at TIMESTAMPTZ",
        "error_note TEXT",
        "progress JSONB",
        "blocked BOOLEAN",
        "cancel_requested BOOLEAN",
        "garage_after_bench BOOLEAN DEFAULT true",
        "claimed_by TEXT",
        "claim_expires_at TIMESTAMPTZ",
        "created_at TIMESTAMPTZ",
        "updated_at TIMESTAMPTZ",
    ):
        assert fragment in sql


def test_additive_columns_are_idempotent() -> None:
    for statement in ddl.ADDITIVE_COLUMN_SQL:
        assert "ALTER TABLE scheduled_experiments" in statement
        assert "ADD COLUMN IF NOT EXISTS" in statement
    joined = "\n".join(ddl.ADDITIVE_COLUMN_SQL)
    assert "metadata_overrides" in joined
    assert "datasets" in joined
    assert "garage_after_bench" in joined
    assert "claimed_by" in joined
    for name in ("grid_row INT", "grid_col INT", "gpu_footprint INT", "early_stop_settings JSONB"):
        assert f"ADD COLUMN IF NOT EXISTS {name}" in joined
    assert "claim_expires_at" in joined
    assert "campaign_profile" in joined
    assert "campaign_source" in joined
    assert "campaign_snapshot" in joined


def test_index_is_on_status_and_position() -> None:
    assert "CREATE INDEX IF NOT EXISTS" in ddl.CREATE_INDEX_SQL
    assert "ON scheduled_experiments (status, position)" in ddl.CREATE_INDEX_SQL


class _FakeCursor:
    def fetchone(self) -> None:
        return None

    def __init__(self, statements: list[str]) -> None:
        self._statements = statements

    def __enter__(self) -> _FakeCursor:
        return self

    def __exit__(self, *args: Any) -> None:
        return None

    def execute(self, statement: str) -> None:
        self._statements.append(statement)


class _FakeConnection:
    def __init__(self) -> None:
        self.statements: list[str] = []
        self.commits = 0

    def cursor(self) -> _FakeCursor:
        return _FakeCursor(self.statements)

    def commit(self) -> None:
        self.commits += 1

    def __enter__(self) -> _FakeConnection:
        return self

    def __exit__(self, *args: Any) -> None:
        return None


def test_create_scheduled_table_executes_all_statements_and_commits() -> None:
    connection = _FakeConnection()
    ddl.create_scheduled_experiments_table(connection)
    assert connection.statements[1:] == list(ddl.DDL_STATEMENTS)
    assert connection.commits == 1


def test_create_scheduled_table_accepts_a_settings_object(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connection = _FakeConnection()
    monkeypatch.setattr(ddl, "get_postgres_connection", lambda settings: connection)
    ddl.create_scheduled_experiments_table(SimpleNamespace(postgres_dsn="", postgres_schema=""))
    assert connection.statements[1:] == list(ddl.DDL_STATEMENTS)


def test_dry_run_prints_statements_without_connecting(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def forbidden(settings: Any) -> Any:
        raise AssertionError("aucune connexion ne doit être ouverte en dry-run")

    monkeypatch.setattr(ddl, "get_postgres_connection", forbidden)
    assert ddl.main([]) == 0
    assert ddl.main(["--dry-run"]) == 0
    output = capsys.readouterr().out
    assert "CREATE TABLE IF NOT EXISTS scheduled_experiments" in output
    assert "CREATE INDEX IF NOT EXISTS" in output


def test_scheduler_upgrade_preserves_existing_card() -> None:
    import os

    import psycopg

    dsn = os.environ.get("BENCH_BACKFILL_TEST_TARGET_DSN")
    if not dsn:
        pytest.skip("base PostgreSQL de test requise")
    with psycopg.connect(dsn) as conn, conn.transaction(force_rollback=True), conn.cursor() as cur:
        # Temporary relations shadow permanent ones for this connection only.
        cur.execute(ddl.CREATE_TABLE_SQL.replace("CREATE TABLE", "CREATE TEMP TABLE", 1))
        cur.execute("INSERT INTO scheduled_experiments (slug, position) VALUES ('existing', 2)")
        cur.execute(
            "ALTER TABLE scheduled_experiments DROP grid_row, DROP grid_col,"
            " DROP gpu_footprint, DROP early_stop_settings"
        )
        ddl.apply_ddl(cur)
        cur.execute(
            "SELECT position, grid_row, grid_col, gpu_footprint, early_stop_settings"
            " FROM scheduled_experiments WHERE slug = 'existing'"
        )
        assert cur.fetchone() == (2, None, None, None, None)
        cur.execute(
            "UPDATE scheduled_experiments SET grid_row=0, grid_col=1, gpu_footprint=2,"
            " early_stop_settings='{}' WHERE slug='existing'"
        )
        ddl.apply_ddl(cur)
        cur.execute(
            "SELECT grid_row, grid_col, gpu_footprint, early_stop_settings"
            " FROM scheduled_experiments WHERE slug='existing'"
        )
        assert cur.fetchall() == [(0, 1, 2, {})]


def test_shutdown_during_claim_releases_lease_without_starting_pipeline(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    released = []
    calls = []
    scheduler = BenchScheduler(SimpleNamespace(), lambda *args: calls.append(args))
    scheduler._stop_event = threading.Event()

    def claim(card_id: Any) -> bool:
        scheduler.stop()
        return True

    monkeypatch.setattr(scheduler, "_claim_card", claim)
    monkeypatch.setattr(scheduler, "_release_card", released.append)
    assert not scheduler._start_card("one")
    assert not scheduler._start_card("two")
    assert released == ["one"]
    assert not calls and not scheduler._running
