"""Collect paired completion measurements before GuideLLM discards request data."""

from collections.abc import Generator
from contextlib import contextmanager
from dataclasses import dataclass
from math import isfinite
from typing import Any
from unittest.mock import patch

from guidellm.benchmark.schemas.accumulator import GenerativeRequestsAccumulator

from apps.engine.models.goodput import LevelGoodput, PresetGoodput
from apps.engine.models.sustainable_throughput import (
    EXPECTATIONS_BY_NAME,
    LatencyPerformanceExpectation,
)


@dataclass(frozen=True, slots=True)
class GoodputObservation:
    """Numeric fields of a completed request. No request or response content."""

    request_start_time: float | None
    request_end_time: float | None
    prompt_tokens: int | None
    output_tokens: int | None
    ttft_ms: float | None
    itl_ms: float | None


def _in_measurement_window(
    observation: GoodputObservation, window_start: float | None, window_end: float | None
) -> bool:
    """GuideLLM uses inclusive overlap and supports either bound independently."""
    if window_start is None and window_end is None:
        return True
    end = observation.request_end_time
    if end is None or (window_start is not None and end < window_start):
        return False
    start = observation.request_start_time
    return window_end is None or (start if start is not None else end) <= window_end


def _measurement_duration_seconds(benchmark: Any) -> float | None:
    scheduler = benchmark.scheduler_metrics
    start, end = scheduler.measure_start_time, scheduler.measure_end_time
    if start is not None and end is not None and end > start and isfinite(end - start):
        return end - start
    duration = getattr(benchmark, "duration", None)
    if duration is None or not isfinite(duration):
        return None
    return max(0.0, duration)


def _request_meets_joint_slo(
    observation: GoodputObservation, expectation: LatencyPerformanceExpectation
) -> bool:
    prompt = observation.prompt_tokens
    ttft = observation.ttft_ms
    if prompt is None or prompt <= 0 or ttft is None:
        return False
    if not 0 <= ttft <= expectation.ttft_threshold_ms(prompt):
        return False
    if observation.itl_ms is None:
        # A single generated token has no interval between successive tokens.
        return observation.output_tokens == 1
    return 0 <= observation.itl_ms <= expectation.max_itl_ms


def _summarize_preset(
    observations: list[GoodputObservation],
    expectation: LatencyPerformanceExpectation,
    total_requests: int,
    duration_seconds: float,
) -> PresetGoodput:
    passing = sum(_request_meets_joint_slo(row, expectation) for row in observations)
    return PresetGoodput(
        passing_requests=passing,
        attainment_rate=passing / total_requests if total_requests > 0 else 0.0,
        goodput_rps=passing / duration_seconds if duration_seconds > 0 else 0.0,
    )


class GoodputCollector:
    def __init__(
        self, expectations: dict[str, LatencyPerformanceExpectation] | None = None
    ) -> None:
        self._expectations = EXPECTATIONS_BY_NAME if expectations is None else expectations
        self._observations: list[GoodputObservation] = []

    def record_stats(self, stats: Any, info: Any) -> None:
        if info.status != "completed":
            return
        self._observations.append(
            GoodputObservation(
                request_start_time=stats.request_start_time,
                request_end_time=stats.request_end_time,
                prompt_tokens=stats.prompt_tokens,
                output_tokens=stats.output_tokens,
                ttft_ms=stats.time_to_first_token_ms,
                itl_ms=stats.inter_token_latency_ms,
            )
        )

    def summarize(self, benchmark: Any) -> LevelGoodput | None:
        totals = getattr(getattr(benchmark, "metrics", None), "request_totals", None)
        scheduler = getattr(benchmark, "scheduler_metrics", None)
        if not self._observations or totals is None or scheduler is None:
            return None
        count = totals.successful + totals.errored + totals.incomplete
        if count <= 0:
            return None
        duration = _measurement_duration_seconds(benchmark)
        if duration is None:
            return None
        start, end = scheduler.measure_start_time, scheduler.measure_end_time
        windowed = [r for r in self._observations if _in_measurement_window(r, start, end)]
        # Keep coverage distinct from the report's successful count. An overcount
        # would give a sidecar that cannot be reconciled with this report.
        if len(windowed) > totals.successful:
            return None
        presets = {
            name: _summarize_preset(windowed, policy, count, duration)
            for name, policy in self._expectations.items()
        }
        return LevelGoodput.model_validate(
            dict(total_requests=count, evaluated_successful_requests=len(windowed), presets=presets)
        )


@contextmanager
def collect_per_request_goodput(
    collector: GoodputCollector | None = None,
) -> Generator[GoodputCollector]:
    """Compose with the existing reservoir retention hook in either nesting order."""
    active = collector if collector is not None else GoodputCollector()
    previous = GenerativeRequestsAccumulator.update_estimate

    def record(
        self: GenerativeRequestsAccumulator,
        response: Any,
        request: Any,
        info: Any,
        prefer_response_metrics: bool,
    ) -> Any:
        stats = previous(self, response, request, info, prefer_response_metrics)
        active.record_stats(stats, info)
        return stats

    with patch.object(GenerativeRequestsAccumulator, "update_estimate", record):
        yield active
