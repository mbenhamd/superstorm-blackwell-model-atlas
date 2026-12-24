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
