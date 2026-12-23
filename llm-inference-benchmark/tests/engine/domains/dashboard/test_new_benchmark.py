from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from pydantic import ValidationError

from apps.engine.domains.dashboard.new_benchmark import (
    BenchCardFlagsRequest,
    BenchCardPayload,
    CreateBenchCardRequest,
    MoveBenchCardRequest,
    build_bench_card_payload,
    build_new_benchmark_page_data,
    card_display_windows,
)
from apps.engine.models.bench_card import BenchBoardName, BenchCard, BenchCardStatus, ExecutionState
from apps.engine.models.early_stop_settings import EarlyStopMode, EarlyStopSettings

NOW = datetime(2026, 1, 2, 10, 0, tzinfo=UTC)


def _card(**overrides: object) -> BenchCard:
    payload: dict[str, object] = {
        "id": UUID("00000000-0000-0000-0000-000000000001"),
        "slug": "qwen3-8-27b_1x2xB300_vllm",
        "manifest_path": "/drop-zone/bench/qwen3-8-27b/manifest.yaml",
        "status": BenchCardStatus.SCHEDULED,
        "position": 3,
        "board": BenchBoardName.BENCH,
        "datasets": ["single-turn-8k"],
        "gpu_footprint": 2,
        "grid_row": 0,
        "grid_col": 0,
        "execution_state": ExecutionState.BENCHING,
        "scheduled_start_at": NOW,
        "deploy_started_at": NOW + timedelta(minutes=1),
        "bench_started_at": NOW + timedelta(minutes=3),
        "created_at": NOW,
        "updated_at": NOW + timedelta(minutes=3),
    }
    payload.update(overrides)
    return BenchCard.model_validate(payload)


def test_payload_copies_card_and_computes_display_windows() -> None:
    card = _card(finished_at=NOW + timedelta(minutes=20))

    payload = build_bench_card_payload(card)

    assert isinstance(payload, BenchCardPayload)
    assert payload.slug == card.slug
    assert payload.status is BenchCardStatus.SCHEDULED
    assert payload.datasets == ["single-turn-8k"]
    assert payload.display_windows["deploy"].start == NOW.isoformat()
    assert payload.display_windows["deploy"].end == (NOW + timedelta(minutes=1)).isoformat()
    assert payload.display_windows["bench"].start == (NOW + timedelta(minutes=3)).isoformat()
    assert payload.display_windows["bench"].end == (NOW + timedelta(minutes=20)).isoformat()
    assert payload.display_windows["total"].end == (NOW + timedelta(minutes=20)).isoformat()
    assert payload.display_windows["bench"].duration_seconds == pytest.approx(17 * 60)


def test_payload_without_timestamps_has_empty_windows() -> None:
    card = _card(
        scheduled_start_at=None,
        deploy_started_at=None,
        bench_started_at=None,
        finished_at=None,
        execution_state=ExecutionState.PENDING,
    )

    payload = build_bench_card_payload(card)

    assert payload.display_windows["total"].start == NOW.isoformat()
    assert payload.display_windows["total"].end is None
    assert card_display_windows(card)["bench"].start is None
    assert payload.is_terminal is False


def test_payload_is_terminal_for_done_or_failed() -> None:
    assert build_bench_card_payload(_card(status=BenchCardStatus.DONE)).is_terminal is True
    assert (
        build_bench_card_payload(_card(execution_state=ExecutionState.FAILED)).is_terminal is True
    )


def test_move_request_accepts_both_axes_or_neither() -> None:
    placed = MoveBenchCardRequest(grid_row=1, grid_col=2)
    backlog = MoveBenchCardRequest()
    assert placed.cell_is_both_axes_or_neither is True
    assert backlog.cell_is_both_axes_or_neither is True
    assert backlog.grid_row is None


def test_move_request_refuses_a_single_axis() -> None:
    with pytest.raises(ValidationError):
        MoveBenchCardRequest(grid_row=1)
    with pytest.raises(ValidationError):
        MoveBenchCardRequest(grid_col=1)


def test_create_request_refuses_identity_override_keys() -> None:
    with pytest.raises(ValidationError):
        CreateBenchCardRequest(
            manifest_path="/drop-zone/bench/x/manifest.yaml",
            datasets=["single-turn-8k"],
            metadata_overrides={"target": "http://localhost:8000"},
        )
    with pytest.raises(ValidationError):
        CreateBenchCardRequest(
            manifest_path="/drop-zone/bench/x/manifest.yaml",
            datasets=["single-turn-8k"],
            metadata_overrides={"served_model_name": "other"},
        )


def test_create_request_deduplicates_datasets_and_keeps_early_stop() -> None:
    request = CreateBenchCardRequest(
        manifest_path="/drop-zone/bench/x/manifest.yaml",
        datasets=["single-turn-8k", "single-turn-8k", "agentic-code"],
        metadata_overrides={"max_num_seqs": 16},
        early_stop_settings=EarlyStopSettings(
            mode=EarlyStopMode.CUSTOM, custom_max_itl_ms=40, custom_min_prefill_tok_s=900
        ),
        garage_after_bench=False,
    )

    assert request.datasets == ["single-turn-8k", "agentic-code"]
    assert request.early_stop_settings.mode is EarlyStopMode.CUSTOM
    assert request.garage_after_bench is False


def test_new_benchmark_page_uses_defaults_and_cards() -> None:
    page = build_new_benchmark_page_data(
        [_card()],
        [
            {"name": "single-turn-8k", "label": "Single turn 8k"},
            {"name": "agentic-code", "label": "Agentic code"},
        ],
        ["agentic-code"],
    )

    assert page.cards[0].slug == "qwen3-8-27b_1x2xB300_vllm"
    assert page.default_datasets == ["agentic-code"]
    assert page.datasets == ["single-turn-8k", "agentic-code"]
    assert page.default_early_stop_mode == "recommended"


def test_new_benchmark_page_accepts_dataset_cards() -> None:
    from apps.engine.domains.dashboard.datasets import DatasetCard

    card = DatasetCard(
        name="single-turn-8k",
        label="Single turn 8k",
        description="",
        prompt_tokens=8000,
        output_tokens=500,
        turns=1,
        conversations=100,
        prefix_buckets=[],
        graded=False,
        is_run_by_default=True,
        request_format="",
        unique_prompt_prefix=0,
        source="registry",
    )

    page = build_new_benchmark_page_data([], [card], ["single-turn-8k"])

    assert page.available_datasets[0]["name"] == "single-turn-8k"
    assert page.default_datasets == ["single-turn-8k"]


def test_flags_request_accepts_garage_toggle() -> None:
    flags = BenchCardFlagsRequest(blocked=True, garage_after_bench=False)
    assert flags.blocked is True
    assert flags.garage_after_bench is False
