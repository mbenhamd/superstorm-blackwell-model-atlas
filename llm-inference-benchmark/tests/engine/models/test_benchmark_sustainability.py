"""Tests des règles de durabilité et de la frontière C_max."""

from apps.engine.models.benchmark_sustainability import (
    BalancedSustainabilityResult,
    LevelMetrics,
    assess_concurrency_points,
    assess_level,
    find_max_sustainable_concurrency,
    meets_slo_at_min_concurrency,
    sweep_is_saturated,
)
from apps.engine.models.sustainable_throughput import (
    CLASSIC_EXPECTATION,
    ConcurrencyPointAssessment,
)
from tests.utils import metric_row


def _assessment(concurrency: int, passed: bool) -> ConcurrencyPointAssessment:
    return ConcurrencyPointAssessment(
        concurrency=concurrency,
        passed=passed,
        ttft_p50_ms=1.0,
        ttft_p95_ms=2.0,
        itl_p50_ms=1.0,
        itl_p95_ms=2.0,
        prefill_tokens_per_second=1000.0,
        total_tokens_per_second=1100.0,
        output_tokens_per_second=100.0,
    )


def test_level_metrics_from_metric_row() -> None:
    level = LevelMetrics.of_metric_row(metric_row(4, prompt_tokens=1300))

    assert level.concurrency == 4
    assert level.prompt_tokens == 1300
    assert level.ttft_p95_ms == 20.0


def test_assess_level_respects_ttft_and_itl_thresholds() -> None:
    passing = LevelMetrics(
        success_rate=1.0,
        concurrency=1,
        prompt_tokens=1300,
        ttft_p50_ms=500.0,
        ttft_p95_ms=900.0,
        itl_p50_ms=10.0,
        itl_p95_ms=20.0,
        prefill_tokens_per_second=1000.0,
        output_tokens_per_second=100.0,
        total_tokens_per_second=1100.0,
    )
    failing_ttft = LevelMetrics(
        success_rate=1.0,
        concurrency=2,
        prompt_tokens=1300,
        ttft_p50_ms=500.0,
        ttft_p95_ms=1001.0,
        itl_p50_ms=10.0,
        itl_p95_ms=20.0,
        prefill_tokens_per_second=1000.0,
        output_tokens_per_second=100.0,
        total_tokens_per_second=1100.0,
    )
    failing_itl = LevelMetrics(
        success_rate=1.0,
        concurrency=3,
        prompt_tokens=1300,
        ttft_p50_ms=500.0,
        ttft_p95_ms=900.0,
        itl_p50_ms=10.0,
        itl_p95_ms=27.0,
        prefill_tokens_per_second=1000.0,
        output_tokens_per_second=100.0,
        total_tokens_per_second=1100.0,
    )

    assert assess_level(passing, CLASSIC_EXPECTATION) is True
    assert assess_level(failing_ttft, CLASSIC_EXPECTATION) is False
    assert assess_level(failing_itl, CLASSIC_EXPECTATION) is False


def test_assess_concurrency_points_takes_two_arguments() -> None:
    metrics = [
        metric_row(1, prompt_tokens=1300),
        metric_row(2, prompt_tokens=1300),
    ]

    assessments = assess_concurrency_points(metrics, CLASSIC_EXPECTATION)

    assert [assessment.concurrency for assessment in assessments] == [1, 2]
    assert all(assessment.passed for assessment in assessments)


def test_no_failure_returns_last_level() -> None:
    assessments = [_assessment(1, True), _assessment(2, True), _assessment(4, True)]

    assert find_max_sustainable_concurrency(assessments) == 4
    assert sweep_is_saturated(assessments) is False


def test_two_consecutive_failures_return_last_passing_level() -> None:
    assessments = [
        _assessment(1, True),
        _assessment(2, True),
        _assessment(4, False),
        _assessment(8, False),
        _assessment(16, True),
    ]

    assert find_max_sustainable_concurrency(assessments) == 2


def test_single_final_failure_is_noise_and_keeps_previous_level() -> None:
    assessments = [_assessment(1, True), _assessment(2, True), _assessment(4, False)]

    assert find_max_sustainable_concurrency(assessments) == 2


def test_single_failure_as_only_level_returns_none() -> None:
    assessments = [_assessment(1, False)]

    assert find_max_sustainable_concurrency(assessments) is None


def test_failure_after_recovery_keeps_recovered_level() -> None:
    assessments = [
        _assessment(1, True),
        _assessment(2, False),
        _assessment(4, True),
        _assessment(8, False),
    ]

    assert find_max_sustainable_concurrency(assessments) == 4


def test_balanced_result_and_min_concurrency_slo() -> None:
    assessments = [
        _assessment(1, True),
        _assessment(2, False),
        _assessment(4, False),
    ]
    result = BalancedSustainabilityResult(
        max_sustainable_concurrency=find_max_sustainable_concurrency(assessments),
        saturated=sweep_is_saturated(assessments),
        assessments=assessments,
    )

    assert result.max_sustainable_concurrency == 1
    assert result.saturated is True
    assert meets_slo_at_min_concurrency(assessments, CLASSIC_EXPECTATION) is True
    assert meets_slo_at_min_concurrency([], CLASSIC_EXPECTATION) is False


def test_sweep_is_saturated_requires_two_consecutive_failures() -> None:
    assert sweep_is_saturated([]) is False
    assert sweep_is_saturated([_assessment(1, False)]) is False
    assert sweep_is_saturated([_assessment(1, True), _assessment(2, False)]) is False
    assert sweep_is_saturated([_assessment(1, False), _assessment(2, True)]) is False
    assert sweep_is_saturated([_assessment(1, False), _assessment(2, False)]) is True
    assert (
        sweep_is_saturated(
            [
                _assessment(1, True),
                _assessment(2, False),
                _assessment(4, False),
            ]
        )
        is True
    )
    assert (
        sweep_is_saturated(
            [
                _assessment(1, False),
                _assessment(2, True),
                _assessment(4, False),
            ]
        )
        is False
    )


def test_failed_level_never_passes_even_with_good_latencies() -> None:
    level = LevelMetrics.of_metric_row(metric_row(4, success=False))

    assert assess_level(level, CLASSIC_EXPECTATION) is False


def test_offline_verdict_uses_concurrency_order_without_mutating_input() -> None:
    levels = [_assessment(n, ok) for n, ok in [(2, False), (1, True), (4, False), (8, True)]]
    assert find_max_sustainable_concurrency(levels) == 1
    assert sweep_is_saturated(levels)
    assert meets_slo_at_min_concurrency(levels, CLASSIC_EXPECTATION)
    assert [level.concurrency for level in levels] == [2, 1, 4, 8]
    rows = [metric_row(n) for n in (4, 2, 1)]
    points = assess_concurrency_points(rows, CLASSIC_EXPECTATION)
    assert [level.concurrency for level in points] == [1, 2, 4]
