"""Tests de la géométrie GPU du tableau de banc (030)."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest

from apps.engine.constants import GPU_GRID_ROWS
from apps.engine.domains.exceptions import CardRuleViolation, GpuParallelismConfigError
from apps.engine.domains.scheduling import grid
from apps.engine.models.bench_card import BenchCardStatus, ExecutionState


def _card(
    identity: str,
    row: int | None,
    col: int | None,
    footprint: int = 1,
    *,
    state: ExecutionState | None = ExecutionState.PENDING,
    status: BenchCardStatus = BenchCardStatus.SCHEDULED,
    blocked: bool = False,
    board: str = "bench",
) -> SimpleNamespace:
    return SimpleNamespace(
        id=identity,
        grid_row=row,
        grid_col=col,
        gpu_footprint=footprint,
        execution_state=state,
        status=status,
        blocked=blocked,
        board=board,
    )


def test_gpu_footprint_multiplies_replicas_and_checks_the_node() -> None:
    assert grid.gpu_footprint_of_metadata(SimpleNamespace(num_gpus=8, max_system_replicas=1)) == 8
    assert grid.gpu_footprint_of_metadata(SimpleNamespace(num_gpus=2, max_system_replicas=2)) == 4
    assert (
        grid.gpu_footprint_of_metadata(
            SimpleNamespace(num_gpus=1, max_system_replicas=1), grid_rows=4
        )
        == 1
    )


def test_gpu_footprint_rejects_more_than_the_grid() -> None:
    with pytest.raises(GpuParallelismConfigError, match="dépasse"):
        grid.gpu_footprint_of_metadata(SimpleNamespace(num_gpus=8, max_system_replicas=2))
    with pytest.raises(GpuParallelismConfigError, match="puissance de deux"):
        grid.gpu_footprint_of_metadata(SimpleNamespace(num_gpus=3, max_system_replicas=1))


def test_gpu_footprint_requires_num_gpus_and_defaults_replicas() -> None:
    with pytest.raises(GpuParallelismConfigError, match="num_gpus"):
        grid.gpu_footprint_of_metadata(SimpleNamespace(max_system_replicas=1))
    assert grid.gpu_footprint_of_metadata(SimpleNamespace(num_gpus=4)) == 4


def test_validate_cell_bounds_accepts_a_block_that_fits() -> None:
    grid.validate_cell_bounds(4, 4, 0)
    grid.validate_cell_bounds(GPU_GRID_ROWS, 0, 12)


@pytest.mark.parametrize(
    ("footprint", "row", "col"),
    [(9, 0, 0), (4, 5, 0), (1, -1, 0), (1, 0, -1), (0, 0, 0)],
)
def test_validate_cell_bounds_rejects_out_of_bounds(footprint: int, row: int, col: int) -> None:
    with pytest.raises(CardRuleViolation):
        grid.validate_cell_bounds(footprint, row, col)


def test_validate_cell_bounds_uses_the_configured_allocation() -> None:
    grid.validate_cell_bounds(4, 0, 0, grid_rows=4)
    with pytest.raises(CardRuleViolation, match="dépasse"):
        grid.validate_cell_bounds(8, 0, 0, grid_rows=4)


def test_overlapping_blocks_only_returns_the_same_column_and_live_cards() -> None:
    target = _card("target", 0, 1, 2)
    same_cell = _card("same", 0, 1, 2)
    next_column = _card("next", 0, 2, 2)
    terminal = _card("terminal", 0, 1, 2, state=ExecutionState.FAILED)
    backlog = _card("backlog", None, None, 2)

    assert grid.overlapping_blocks([same_cell, next_column, terminal, backlog], 2, 0, 1) == [
        same_cell
    ]
    assert target.id == "target"


def test_insertion_shifts_moves_queued_blocks_and_cascades() -> None:
    target = _card("target", 0, 0, 4)
    first = _card("first", 0, 0, 4)
    second = _card("second", 0, 1, 4)

    shifted = grid.insertion_shifts([first, second], target, 0, 0)

    assert [(card.id, card.grid_col) for card in shifted] == [("first", 1), ("second", 2)]
    assert first.grid_col == 0
    assert second.grid_col == 1


def test_insertion_shifts_keeps_blocked_blocks_blocked_and_rows_fixed() -> None:
    target = _card("target", 0, 0, 2)
    blocked = _card("blocked", 1, 0, 2, blocked=True)

    shifted = grid.insertion_shifts([blocked], target, 0, 0)

    assert len(shifted) == 1
    assert shifted[0].grid_row == 1
    assert shifted[0].grid_col == 1
    assert shifted[0].blocked is True


def test_insertion_shifts_refuses_an_in_flight_block() -> None:
    target = _card("target", 0, 0, 2)
    running = _card("running", 0, 0, 2, state=ExecutionState.BENCHING)

    with pytest.raises(CardRuleViolation, match="en vol"):
        grid.insertion_shifts([running], target, 0, 0)


def test_insertion_shifts_ignores_terminal_cards() -> None:
    target = _card("target", 0, 0, 2)
    done = _card("done", 0, 0, 2, state=None, status=BenchCardStatus.DONE)

    assert grid.insertion_shifts([done], target, 0, 0) == []


def test_insertion_shifts_does_not_shift_a_disjoint_row_block() -> None:
    target = _card("target", 0, 0, 2)
    disjoint = _card("disjoint", 2, 0, 2)

    assert grid.insertion_shifts([disjoint], target, 0, 0) == []


def test_validate_placement_accepts_a_queued_overlap_that_will_shift() -> None:
    target = _card("target", 0, 0, 2)
    queued = _card("queued", 0, 0, 2)

    assert grid.validate_placement([queued], target, 0, 0) is None


def test_validate_placement_refuses_an_in_flight_overlap() -> None:
    target = _card("target", 0, 0, 2)
    running = _card("running", 0, 0, 2, state=ExecutionState.DEPLOYING)

    with pytest.raises(CardRuleViolation, match="en vol"):
        grid.validate_placement([running], target, 0, 0)


def test_validate_placement_checks_bounds_before_overlap() -> None:
    target = _card("target", 0, 0, 2)
    with pytest.raises(CardRuleViolation):
        grid.validate_placement([], target, 7, 0)


def test_placed_cards_excludes_backlog_and_terminal_cards() -> None:
    live = _card("live", 0, 0)
    done = _card("done", 1, 0, state=None, status=BenchCardStatus.DONE)
    failed = _card("failed", 2, 0, state=ExecutionState.FAILED)
    backlog = _card("backlog", None, None)

    assert grid.placed_cards([live, done, failed, backlog]) == [live]


def test_predecessors_finished_requires_earlier_overlapping_rows_to_leave() -> None:
    earlier = _card("earlier", 0, 0, 2)
    target = _card("target", 1, 1, 2)

    assert grid.predecessors_finished(target, [earlier, target]) is False

    earlier.execution_state = ExecutionState.FAILED
    assert grid.predecessors_finished(target, [earlier, target]) is True


def test_predecessors_finished_allows_disjoint_rows_to_run_in_parallel() -> None:
    earlier = _card("earlier", 0, 0, 2)
    target = _card("target", 2, 1, 2)

    assert grid.predecessors_finished(target, [earlier, target]) is True


def test_predecessors_finished_ignores_later_columns_and_other_boards() -> None:
    later = _card("later", 0, 5, 2)
    other_board = _card("other", 0, 0, 2, board="testing")
    target = _card("target", 0, 1, 2, board="bench")

    assert grid.predecessors_finished(target, [later, other_board, target]) is True


def test_predecessors_finished_refuses_an_unplaced_card() -> None:
    target = _card("target", None, None)

    assert grid.predecessors_finished(target, [target]) is False


def test_cards_can_be_mappings_and_are_copied_not_mutated() -> None:
    target = {"id": "target", "grid_row": 0, "grid_col": 0, "gpu_footprint": 2}
    queued = {
        "id": "queued",
        "grid_row": 0,
        "grid_col": 0,
        "gpu_footprint": 2,
        "execution_state": ExecutionState.PENDING,
    }

    shifted = grid.insertion_shifts([queued], target, 0, 0)

    assert shifted[0]["grid_col"] == 1
    assert queued["grid_col"] == 0


def test_placement_arguments_accept_keywords() -> None:
    target = _card("target", 0, 0, 2)
    queued = _card("queued", 0, 0, 2)

    grid.validate_placement(cards=[queued], card=target, grid_row=0, grid_col=0)


def test_terminal_states_are_the_contract_set() -> None:
    assert grid.TERMINAL_PIPELINE_STATES == {
        ExecutionState.FAILED,
        ExecutionState.CANCELLED,
        None,
    }
    assert GPU_GRID_ROWS == 8


def test_card_helpers_accept_any_object_with_fields() -> None:
    card: Any = SimpleNamespace(
        id="x",
        grid_row=0,
        grid_col=0,
        gpu_footprint=1,
        execution_state=ExecutionState.PENDING,
    )
    assert grid.predecessors_finished(card, [card]) is True


def test_capacity_is_resolved_at_call_and_capped_at_eight(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(grid, "GPU_GRID_ROWS", 4)

    with pytest.raises(grid.CardRuleViolation):
        grid.validate_cell_bounds(8, 0, 0)
    with pytest.raises(grid.GpuParallelismConfigError):
        grid.gpu_footprint_of_metadata(SimpleNamespace(num_gpus=16), grid_rows=16)


def test_explicit_forms_work_without_a_card() -> None:
    assert grid.insertion_shifts([], footprint=2, grid_row=0, grid_col=0) == []
    grid.validate_placement([], footprint=2, grid_row=0, grid_col=0)


def test_card_first_insertion_shift_form_is_accepted() -> None:
    target = _card("target", 0, 0, 1)
    queued = _card("queued", 0, 0, 1, state=ExecutionState.PENDING)

    shifted = grid.insertion_shifts(target, [queued], 0, 0)

    assert [(item.grid_row, item.grid_col) for item in shifted] == [(0, 1)]


def test_validate_placement_refuses_an_in_flight_target() -> None:
    running = _card("running", 0, 0, 1, state=ExecutionState.DEPLOYING)

    with pytest.raises(grid.CardRuleViolation):
        grid.validate_placement([running], running, 1, 0)


def test_validate_placement_detects_a_cascade_into_an_in_flight_block() -> None:
    target = _card("target", 0, 0, 1)
    queued = _card("queued", 0, 0, 1, state=ExecutionState.PENDING)
    running = _card("running", 0, 1, 1, state=ExecutionState.BENCHING)

    with pytest.raises(grid.CardRuleViolation):
        grid.validate_placement([queued, running], target, 0, 0)
