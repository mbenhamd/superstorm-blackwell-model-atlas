"""Tests de la porte d'arrêt précoce du sweep (étape 023)."""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from apps.engine.domains.benchmarks.early_stop import (
    EarlyStopGate,
    _level_metrics_of,
)
from apps.engine.models.benchmark_sustainability import (
    LevelMetrics,
    assess_level,
    find_max_sustainable_concurrency,
)
from apps.engine.models.sustainable_throughput import (
    CLASSIC_EXPECTATION,
    ConcurrencyPointAssessment,
)


def _distribution(
    *,
    mean: float = 0.0,
    p50: float = 0.0,
    p95: float = 0.0,
    count: int = 3,
) -> dict[str, Any]:
    return {
        "successful": {
            "count": count,
            "mean": mean,
            "percentiles": {"p50": p50, "p95": p95},
        }
    }


def _benchmark(
    concurrency: int = 1,
    *,
    prompt_tokens: float = 1300.0,
    ttft_p50: float = 10.0,
    ttft_p95: float = 20.0,
    itl_p50: float = 5.0,
    itl_p95: float = 10.0,
    prefill_tokens_per_second: float = 1500.0,
    output_tokens_per_second: float = 100.0,
    total_tokens_per_second: float = 1600.0,
    successful: int = 3,
) -> dict[str, Any]:
    return {
        "config": {
            "strategy": {
                "type_": "concurrent",
                "streams": concurrency,
                "max_concurrency": concurrency,
            }
        },
        "metrics": {
            "request_totals": {
                "successful": successful,
                "errored": 0,
                "incomplete": 0,
                "total": successful,
            },
            "prompt_token_count": _distribution(mean=prompt_tokens),
            "time_to_first_token_ms": _distribution(mean=ttft_p50, p50=ttft_p50, p95=ttft_p95),
            "inter_token_latency_ms": _distribution(mean=itl_p50, p50=itl_p50, p95=itl_p95),
            "prompt_tokens_per_second": _distribution(mean=prefill_tokens_per_second),
            "output_tokens_per_second": _distribution(mean=output_tokens_per_second),
            "tokens_per_second": _distribution(mean=total_tokens_per_second),
        },
    }


def _passing(concurrency: int) -> dict[str, Any]:
    return _benchmark(concurrency)


def _failing(concurrency: int) -> dict[str, Any]:
    return _benchmark(concurrency, ttft_p95=5000.0)


def _namespace(value: Any) -> Any:
    if isinstance(value, dict):
        return SimpleNamespace(**{key: _namespace(item) for key, item in value.items()})
    if isinstance(value, list):
        return [_namespace(item) for item in value]
    return value


def _assessment(concurrency: int, passed: bool) -> ConcurrencyPointAssessment:
    return ConcurrencyPointAssessment(
        concurrency=concurrency,
        passed=passed,
        ttft_p50_ms=0.0,
        ttft_p95_ms=0.0,
        itl_p50_ms=0.0,
        itl_p95_ms=0.0,
        prefill_tokens_per_second=0.0,
        total_tokens_per_second=0.0,
        output_tokens_per_second=0.0,
    )


def test_level_metrics_reads_the_exact_report_paths() -> None:
    level = _level_metrics_of(
        _benchmark(
            8,
            prompt_tokens=1300.7,
            ttft_p50=11.0,
            ttft_p95=22.0,
            itl_p50=3.0,
            itl_p95=4.0,
            prefill_tokens_per_second=555.0,
            output_tokens_per_second=66.0,
            total_tokens_per_second=777.0,
        )
    )

    assert level == LevelMetrics(
        concurrency=8,
        success_rate=1.0,
        prompt_tokens=1301,
        ttft_p50_ms=11.0,
        ttft_p95_ms=22.0,
        itl_p50_ms=3.0,
        itl_p95_ms=4.0,
        prefill_tokens_per_second=555.0,
        output_tokens_per_second=66.0,
        total_tokens_per_second=777.0,
        success=True,
    )


def test_level_metrics_accepts_a_mapping_and_a_pydantic_like_object() -> None:
    benchmark = _benchmark(4, prompt_tokens=900.0, ttft_p95=123.0)
    from_mapping = _level_metrics_of(benchmark)
    from_object = _level_metrics_of(_namespace(benchmark))

    assert from_mapping == from_object
    assert from_object.concurrency == 4
    assert from_object.ttft_p95_ms == 123.0


def test_level_metrics_prefers_tokens_per_second_over_legacy_total() -> None:
    benchmark = _benchmark(2, total_tokens_per_second=111.0)
    benchmark["metrics"]["total_tokens_per_second"] = _distribution(mean=999.0)

    assert _level_metrics_of(benchmark).total_tokens_per_second == 111.0


def test_level_metrics_falls_back_to_total_tokens_per_second() -> None:
    benchmark = _benchmark(2)
    benchmark["metrics"]["total_tokens_per_second"] = benchmark["metrics"].pop("tokens_per_second")
    benchmark["metrics"]["total_tokens_per_second"]["successful"]["mean"] = 444.0

    assert _level_metrics_of(benchmark).total_tokens_per_second == 444.0


def test_level_metrics_without_successful_request_fails_and_saturates() -> None:
    benchmark = _benchmark(
        16,
        successful=0,
        prompt_tokens=5000.0,
        ttft_p95=5000.0,
        itl_p95=500.0,
    )

    level = _level_metrics_of(benchmark)

    assert level == LevelMetrics(
        concurrency=16,
        prompt_tokens=0,
        ttft_p50_ms=None,
        ttft_p95_ms=None,
        itl_p50_ms=None,
        itl_p95_ms=None,
        prefill_tokens_per_second=0.0,
        output_tokens_per_second=0.0,
        total_tokens_per_second=0.0,
        success=False,
    )
    assert assess_level(level, CLASSIC_EXPECTATION) is False

    gate = EarlyStopGate(CLASSIC_EXPECTATION)
    assert gate.record(benchmark).passed is False
    assert gate.should_stop() is False
    assert gate.record(benchmark).passed is False
    assert gate.should_stop() is True
    assert find_max_sustainable_concurrency(gate.assessments) is None


@pytest.mark.parametrize(
    "strategy",
    [
        {"type_": "concurrent", "streams": 8},
        {"type_": "concurrent", "streams": 8, "max_concurrency": None},
        {"type_": "concurrent", "streams": 8, "max_concurrency": 0},
        {"type_": "concurrent", "streams": 8, "max_concurrency": "8"},
    ],
)
def test_level_metrics_requires_a_positive_max_concurrency(
    strategy: dict[str, Any],
) -> None:
    benchmark = _benchmark(8)
    benchmark["config"]["strategy"] = strategy

    with pytest.raises(ValueError, match="max_concurrency"):
        _level_metrics_of(benchmark)

    gate = EarlyStopGate(CLASSIC_EXPECTATION)
    with pytest.raises(ValueError, match="max_concurrency"):
        gate.record(benchmark)
    assert gate.assessments == []


def test_level_metrics_rejects_a_non_finite_measurement() -> None:
    benchmark = _benchmark(1, ttft_p95=float("nan"))

    with pytest.raises(ValueError, match="time_to_first_token_ms"):
        _level_metrics_of(benchmark)


def test_level_metrics_rejects_a_missing_percentile_when_requests_succeeded() -> None:
    benchmark = _benchmark(1)
    del benchmark["metrics"]["time_to_first_token_ms"]["successful"]["percentiles"]["p95"]

    with pytest.raises(ValueError, match=r"time_to_first_token_ms\.successful\.percentiles\.p95"):
        _level_metrics_of(benchmark)


def test_level_metrics_rejects_a_missing_throughput_when_requests_succeeded() -> None:
    benchmark = _benchmark(1)
    del benchmark["metrics"]["output_tokens_per_second"]

    with pytest.raises(ValueError, match="output_tokens_per_second"):
        _level_metrics_of(benchmark)


def test_level_metrics_accepts_a_single_benchmark_report() -> None:
    benchmark = _benchmark(3)

    assert _level_metrics_of({"benchmarks": [benchmark]}) == _level_metrics_of(benchmark)


def test_level_metrics_rejects_an_ambiguous_merged_report() -> None:
    with pytest.raises(ValueError, match="exactement un benchmark"):
        _level_metrics_of({"benchmarks": [_benchmark(1), _benchmark(2)]})


def test_061_fixture_without_max_concurrency_is_refused() -> None:
    fixture = Path(__file__).resolve().parents[3] / "fixtures" / "guidellm_061_benchmarks.json"
    payload = json.loads(fixture.read_text(encoding="utf-8"))

    with pytest.raises(ValueError, match="max_concurrency"):
        _level_metrics_of(payload["benchmarks"][0])


def test_gate_records_and_stops_after_two_consecutive_failures() -> None:
    gate = EarlyStopGate(CLASSIC_EXPECTATION)

    first = gate.record(_passing(1))
    second = gate.record(_failing(2))
    third = gate.record(_failing(4))

    assert first.passed is True
    assert second.passed is False
    assert third.passed is False
    assert gate.assessments == [first, second, third]
    assert gate.should_stop() is True


def test_gate_passes_within_slo_indefinitely() -> None:
    gate = EarlyStopGate(CLASSIC_EXPECTATION)

    for concurrency in (1, 2, 4, 8, 16):
        gate.record(_passing(concurrency))
        assert gate.should_stop() is False

    assert all(assessment.passed for assessment in gate.assessments)
    assert gate.should_stop() is False


def test_gate_ignores_an_isolated_failure() -> None:
    gate = EarlyStopGate(CLASSIC_EXPECTATION)

    gate.record(_passing(1))
    gate.record(_failing(2))
    assert gate.should_stop() is False

    gate.record(_passing(4))
    assert gate.should_stop() is False

    gate.record(_failing(8))
    assert gate.should_stop() is False

    gate.record(_failing(16))
    assert gate.should_stop() is True


@pytest.mark.parametrize(
    ("passed", "expected"),
    [
        ([], False),
        ([False], False),
        ([True], False),
        ([True, True], False),
        ([True, False], False),
        ([False, True], False),
        ([False, False], True),
        ([True, False, False], True),
        ([False, True, False], False),
        ([False, False, True], True),
        ([True, False, False, True], True),
    ],
    ids=[
        "empty",
        "single-failure",
        "single-pass",
        "two-passes",
        "pass-then-failure",
        "failure-then-pass",
        "two-failures",
        "pass-then-two-failures",
        "isolated-failure",
        "two-failures-then-pass",
        "saturation-is-sticky",
    ],
)
def test_should_stop_uses_two_consecutive_failures(passed: list[bool], expected: bool) -> None:
    gate = EarlyStopGate(
        CLASSIC_EXPECTATION,
        [_assessment(index + 1, value) for index, value in enumerate(passed)],
    )

    assert gate.should_stop() is expected


def test_gate_parity_with_the_persisted_cmax_frontier() -> None:
    gate = EarlyStopGate(CLASSIC_EXPECTATION)
    for benchmark in (_passing(1), _failing(2), _failing(4)):
        gate.record(benchmark)

    assert gate.should_stop() is True
    assert find_max_sustainable_concurrency(gate.assessments) == 1


def test_gate_threshold_boundary_is_inclusive() -> None:
    gate = EarlyStopGate(CLASSIC_EXPECTATION)

    at_limit = gate.record(_benchmark(1, prompt_tokens=1300.0, ttft_p95=1000.0))
    over_limit = gate.record(_benchmark(2, prompt_tokens=1300.0, ttft_p95=1000.001))

    assert at_limit.passed is True
    assert over_limit.passed is False


def test_gate_instances_do_not_share_their_assessment_list() -> None:
    first = EarlyStopGate(CLASSIC_EXPECTATION)
    second = EarlyStopGate(CLASSIC_EXPECTATION)

    first.record(_passing(1))

    assert len(first.assessments) == 1
    assert second.assessments == []


def test_rate_and_observations_match_the_capped_latency_policy() -> None:
    from apps.engine.domains.benchmarks.database import build_metric_records
    from apps.engine.models.benchmark_sustainability import assess_level
    from apps.engine.models.sustainable_throughput import CLASSIC_EXPECTATION

    for kind in ("async_poisson", "constant"):
        report = _benchmark(128, prompt_tokens=26000, ttft_p95=20000, itl_p95=26, successful=1)
        report["config"]["strategy"].update(type_=kind, rate=4.2)
        report["metrics"]["request_totals"].update(errored=9, total=10)
        level = _level_metrics_of(report)
        assert level.concurrency == build_metric_records([report])[0].concurrency == 4
        assert level.success_rate == 0.1
        assert not assess_level(level, CLASSIC_EXPECTATION)
    assert not assess_level(_level_metrics_of(_benchmark(prompt_tokens=0)), CLASSIC_EXPECTATION)


@pytest.mark.parametrize("error", ["errored", "incomplete"])
def test_cap_and_success_floor_close_the_live_ladder(error: str) -> None:
    gate = EarlyStopGate(CLASSIC_EXPECTATION)
    for clients, successful, ttft, passed in [
        (1, 99, 10000, True),
        (2, 98, 10000, False),
        (4, 100, 10001, False),
    ]:
        report = _benchmark(clients, prompt_tokens=26000, successful=successful, ttft_p95=ttft)
        totals = report["metrics"]["request_totals"]
        totals[error] = 100 - successful
        totals["total"] = 100
        assert gate.record(report).passed is passed
    assert gate.should_stop()
    assert find_max_sustainable_concurrency(gate.assessments) == 1


@pytest.mark.parametrize("invalid", [None, -1, True, 1.5])
def test_unusable_counts_never_pass(invalid: object) -> None:
    report = _benchmark(successful=100)
    report["metrics"]["request_totals"]["incomplete"] = invalid
    assert not EarlyStopGate(CLASSIC_EXPECTATION).record(report).passed
