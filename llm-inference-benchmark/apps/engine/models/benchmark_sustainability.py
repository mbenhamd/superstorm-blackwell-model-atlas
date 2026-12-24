"""Règles pures d'évaluation de la durabilité d'un sweep de concurrence."""

from dataclasses import dataclass
from itertools import pairwise

from apps.engine.models.benchmark_catalog import MetricRow
from apps.engine.models.sustainable_throughput import (
    ConcurrencyPointAssessment,
    LatencyPerformanceExpectation,
)


def request_success_rate(successful: object, errored: object, incomplete: object) -> float | None:
    """Calculate the measured fraction only when all three counters are usable."""
    total = 0
    for count in (successful, errored, incomplete):
        if isinstance(count, bool) or not isinstance(count, int) or count < 0:
            return None
        total += count
    return successful / total if isinstance(successful, int) and total else None


@dataclass(frozen=True)
class LevelMetrics:
    """Mesures agrégées d'un niveau de concurrence."""

    concurrency: int
    prompt_tokens: int
    ttft_p50_ms: float | None
    ttft_p95_ms: float | None
    itl_p50_ms: float | None
    itl_p95_ms: float | None
    prefill_tokens_per_second: float
    output_tokens_per_second: float
    total_tokens_per_second: float
    success: bool = True
    success_rate: float | None = None

    @classmethod
    def of_metric_row(cls, row: MetricRow) -> "LevelMetrics":
        """Convertit une ligne de mesure en niveau évaluable."""
        return cls(
            concurrency=row.concurrency,
            prompt_tokens=row.prompt_tokens,
            ttft_p50_ms=row.ttft.p50,
            ttft_p95_ms=row.ttft.p95,
            itl_p50_ms=row.itl.p50,
            itl_p95_ms=row.itl.p95,
            prefill_tokens_per_second=row.prefill_tokens_per_second,
            output_tokens_per_second=row.output_tokens_per_second,
            total_tokens_per_second=row.total_tokens_per_second,
            success=row.success,
            success_rate=row.success_rate,
        )


def assess_level(level: LevelMetrics, expectation: LatencyPerformanceExpectation) -> bool:
    """Le taux de réussite et les deux latences p95 doivent respecter le SLO."""
    if not level.success or level.prompt_tokens <= 0:
        return False
    if level.success_rate is None or not expectation.min_success_rate <= level.success_rate <= 1:
        return False
    if level.ttft_p95_ms is None or level.itl_p95_ms is None:
        return False
    ttft_limit_ms = expectation.ttft_threshold_ms(level.prompt_tokens)
    return (
        0 <= level.ttft_p95_ms <= ttft_limit_ms and 0 <= level.itl_p95_ms <= expectation.max_itl_ms
    )


def assess_concurrency_points(
    metrics: list[MetricRow],
    expectation: LatencyPerformanceExpectation,
) -> list[ConcurrencyPointAssessment]:
    """Évalue chaque point de concurrence sans dépendre d'un motif de charge."""
    assessments: list[ConcurrencyPointAssessment] = []
    for row in sorted(metrics, key=lambda item: item.concurrency):
        level = LevelMetrics.of_metric_row(row)
        assessments.append(
            ConcurrencyPointAssessment(
                concurrency=level.concurrency,
                passed=assess_level(level, expectation),
                ttft_p50_ms=level.ttft_p50_ms,
                ttft_p95_ms=level.ttft_p95_ms,
                itl_p50_ms=level.itl_p50_ms,
                itl_p95_ms=level.itl_p95_ms,
                prefill_tokens_per_second=level.prefill_tokens_per_second,
                total_tokens_per_second=level.total_tokens_per_second,
                output_tokens_per_second=level.output_tokens_per_second,
            )
        )
    return assessments


def find_max_sustainable_concurrency(
    assessments: list[ConcurrencyPointAssessment],
) -> int | None:
    """Dernier niveau passant avant deux échecs consécutifs.

    Un échec final isolé est traité comme du bruit : on conserve la concurrence
    du niveau précédent. Sans aucun échec, le dernier niveau est retenu. Un
    unique niveau en échec renvoie ``None``.
    """
    last_passing: int | None = None
    consecutive_failures = 0
    for assessment in sorted(assessments, key=lambda item: item.concurrency):
        if assessment.passed:
            last_passing = assessment.concurrency
            consecutive_failures = 0
        else:
            consecutive_failures += 1
            if consecutive_failures >= 2:
                return last_passing
    return last_passing


def sweep_is_saturated(assessments: list[ConcurrencyPointAssessment]) -> bool:
    """Indique si le sweep a rencontré deux échecs consécutifs.

    Un échec isolé est du bruit : la saturation n'est acquise qu'après une
    paire d'échecs adjacents, comme la frontière C_max.
    """
    ordered = sorted(assessments, key=lambda item: item.concurrency)
    return any(
        not previous.passed and not current.passed for previous, current in pairwise(ordered)
    )


@dataclass(frozen=True)
class BalancedSustainabilityResult:
    """Résultat consolidé d'un sweep de durabilité."""

    max_sustainable_concurrency: int | None
    saturated: bool
    assessments: list[ConcurrencyPointAssessment]


def meets_slo_at_min_concurrency(
    assessments: list[ConcurrencyPointAssessment],
    expectation: LatencyPerformanceExpectation,
) -> bool:
    """Vérifie que le premier niveau du sweep respecte l'attente SLO."""
    del expectation
    return bool(assessments) and min(assessments, key=lambda item: item.concurrency).passed
