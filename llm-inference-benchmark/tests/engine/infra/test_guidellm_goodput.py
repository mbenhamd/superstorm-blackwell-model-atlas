"""Timing and joint SLO observations on GuideLLM 0.8.1."""

from types import SimpleNamespace as NS

import pytest
from guidellm.benchmark.schemas.accumulator import (
    GenerativeBenchmarkTimings,
    GenerativeRequestsAccumulator,
)

from apps.engine.infra.guidellm_goodput import GoodputCollector, collect_per_request_goodput
from apps.engine.infra.guidellm_measurement_window import bounded_measurement_window
from apps.engine.infra.guidellm_multiturn_memory import bounded_multiturn_retention


def test_window_clamps_known_ends_and_restores_property_on_error() -> None:
    original = GenerativeBenchmarkTimings.finalized_measure_end
    with pytest.raises(RuntimeError), bounded_measurement_window():
        for planned, observed, end in [(9, 8, 8), (8, 9, 8), (8, None, 8), (None, None, -1)]:
            timing = GenerativeBenchmarkTimings(measure_end=planned, request_end=observed)
            assert timing.finalized_measure_end == end
        raise RuntimeError
    assert GenerativeBenchmarkTimings.finalized_measure_end is original


def test_joint_observations_require_both_thresholds_on_the_same_request() -> None:
    collector = GoodputCollector()
    for start, ttft, itl in [(1, 25, 1), (9, 1000, 26), (10, 1001, 24), (15, 5, 27), (21, 1, 1)]:
        collector.record_stats(
            NS(
                request_start_time=start,
                request_end_time=start + 1,
                prompt_tokens=1300,
                output_tokens=16,
                time_to_first_token_ms=ttft,
                inter_token_latency_ms=itl,
            ),
            NS(status="completed"),
        )
    totals = NS(successful=3, errored=1, incomplete=1)
    window = NS(measure_start_time=10, measure_end_time=20)
    benchmark = NS(metrics=NS(request_totals=totals), scheduler_metrics=window)
    summary = collector.summarize(benchmark)
    assert summary is not None
    assert summary.total_requests == 5
    assert summary.presets["classic"].model_dump() == {
        "passing_requests": 1,
        "attainment_rate": 0.2,
        "goodput_rps": 0.1,
    }
    assert summary.presets["frontier"].passing_requests == 3
    assert summary.presets["low_latency"].passing_requests == 0
    totals.successful = 4
    partial = collector.summarize(benchmark)
    assert partial and partial.evaluated_successful_requests == 3
    assert partial.presets["classic"].attainment_rate == 1 / 6
    totals.successful = 2
    assert collector.summarize(benchmark) is None
    totals.successful = 3
    window.measure_end_time = 10
    assert collector.summarize(benchmark) is None


def test_hooks_can_be_nested_without_leaking_on_error() -> None:
    before = GenerativeRequestsAccumulator.update_estimate
    with pytest.raises(RuntimeError), bounded_multiturn_retention(), collect_per_request_goodput():
        assert GenerativeRequestsAccumulator.update_estimate is not before
        raise RuntimeError
    assert GenerativeRequestsAccumulator.update_estimate is before


def test_no_observations_leave_joint_goodput_unknown() -> None:
    totals = NS(successful=0, errored=2, incomplete=1)
    benchmark = NS(
        metrics=NS(request_totals=totals),
        scheduler_metrics=NS(measure_start_time=10, measure_end_time=20),
    )
    collector = GoodputCollector()
    with collect_per_request_goodput(collector) as active:
        assert active is collector
    assert collector.summarize(benchmark) is None
    totals.successful = 1
    assert collector.summarize(benchmark) is None


def _completed(**overrides: float | None) -> GoodputCollector:
    fields = dict(
        request_start_time=5,
        request_end_time=7,
        prompt_tokens=1300,
        output_tokens=1,
        time_to_first_token_ms=1000,
        inter_token_latency_ms=None,
    )
    collector = GoodputCollector()
    collector.record_stats(NS(**(fields | overrides)), NS(status="completed"))
    return collector


def _report(start: float | None, end: float | None, duration: float | None = 8) -> NS:
    return NS(
        metrics=NS(request_totals=NS(successful=1, errored=2, incomplete=1)),
        scheduler_metrics=NS(measure_start_time=start, measure_end_time=end),
        duration=duration,
    )


@pytest.mark.parametrize(
    ("output", "itl", "passed"),
    [
        (1, None, 1),
        (2, None, 0),
        (0, None, 0),
        (None, None, 0),
        (None, 26, 1),
        (1, 26.1, 0),
        (2, 26, 1),
        (1, -1, 0),
    ],
)
def test_joint_slo_single_token_and_observed_itl(
    output: int | None, itl: float | None, passed: int
) -> None:
    result = _completed(output_tokens=output, inter_token_latency_ms=itl).summarize(_report(5, 7))
    assert result and result.evaluated_successful_requests == 1
    preset = result.presets["classic"]
    assert preset.passing_requests == passed
    assert preset.attainment_rate == passed / 4
    assert preset.goodput_rps == passed / 2


@pytest.mark.parametrize(
    "overrides",
    [
        {"prompt_tokens": 0},
        {"prompt_tokens": None},
        {"time_to_first_token_ms": None},
        {"time_to_first_token_ms": 1000.1},
        {"time_to_first_token_ms": -1},
    ],
)
def test_one_token_still_requires_prompt_and_passing_ttft(
    overrides: dict[str, float | None],
) -> None:
    result = _completed(**overrides).summarize(_report(5, 7))
    assert result and result.presets["classic"].passing_requests == 0


@pytest.mark.parametrize(
    ("lower", "upper", "start", "end", "evaluated", "rps"),
    [
        (None, None, None, None, 1, 1 / 8),
        (None, 5, 5, 7, 1, 1 / 8),
        (None, 5, None, 7, 0, 0),
        (7, None, 5, 7, 1, 1 / 8),
        (8, None, 5, 7, 0, 0),
        (5, 7, 5, None, 0, 0),
        (5, 7, None, 7, 1, 1 / 2),
        (6, 6, 5, 7, 1, 1 / 8),
        (7, 5, 5, 7, 1, 1 / 8),
        (6, 10, 5, 7, 1, 1 / 4),
    ],
)
def test_partial_window_and_fallback_duration(
    lower: float | None,
    upper: float | None,
    start: float | None,
    end: float | None,
    evaluated: int,
    rps: float,
) -> None:
    result = _completed(request_start_time=start, request_end_time=end).summarize(
        _report(lower, upper)
    )
    assert result and result.evaluated_successful_requests == evaluated
    assert result.presets["classic"].goodput_rps == rps


@pytest.mark.parametrize("duration", [0, -4])
def test_nonpositive_report_duration_preserves_attainment(duration: int) -> None:
    result = _completed().summarize(_report(None, None, duration))
    assert result and result.presets["classic"].goodput_rps == 0
    assert result.presets["classic"].attainment_rate == 0.25
    assert _completed().summarize(_report(None, None, None)) is None


@pytest.mark.parametrize(("ttft", "passing"), [(10000, 1), (10001, 0), (15000, 0)])
def test_long_prompt_joint_goodput_caps_ttft(ttft: int, passing: int) -> None:
    result = _completed(
        prompt_tokens=66000,
        output_tokens=10,
        time_to_first_token_ms=ttft,
        inter_token_latency_ms=20,
    ).summarize(_report(5, 7))
    assert result is not None
    assert result.presets["classic"].passing_requests == passing
    assert result.presets["frontier"].passing_requests == passing
    assert result.presets["low_latency"].passing_requests == 0
