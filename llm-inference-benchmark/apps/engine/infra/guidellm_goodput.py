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
class _Observation:
    start: float | None
    end: float
    prompt: int | None
    output: int | None
    ttft: float | None
    itl: float | None

    def passes(self, policy: LatencyPerformanceExpectation) -> bool:
        return (
            self.prompt is not None
            and self.prompt > 0
            and self.output is not None
            and self.output > 1
            and self.ttft is not None
            and 0 <= self.ttft <= policy.ttft_threshold_ms(self.prompt)
            and self.itl is not None
            and 0 <= self.itl <= policy.max_itl_ms
        )


class GoodputCollector:
    def __init__(
        self, expectations: dict[str, LatencyPerformanceExpectation] | None = None
    ) -> None:
        self._expectations = EXPECTATIONS_BY_NAME if expectations is None else expectations
        self._observations: list[_Observation] = []

    def record_stats(self, stats: Any, info: Any) -> None:
        if info.status == "completed" and stats.request_end_time is not None:
            self._observations.append(
                _Observation(
                    stats.request_start_time,
                    stats.request_end_time,
                    stats.prompt_tokens,
                    stats.output_tokens,
                    stats.time_to_first_token_ms,
                    stats.inter_token_latency_ms,
                )
            )

    def summarize(self, benchmark: Any) -> LevelGoodput | None:
        totals = getattr(getattr(benchmark, "metrics", None), "request_totals", None)
        scheduler = getattr(benchmark, "scheduler_metrics", None)
        if not self._observations or totals is None or scheduler is None:
            return None
        count = totals.successful + totals.errored + totals.incomplete
        start = scheduler.measure_start_time
        end = scheduler.measure_end_time
        if (
            count <= 0
            or start is None
            or end is None
            or start < 0
            or not isfinite(end - start)
            or end <= start
        ):
            return None
        # Same inclusive overlap as GenerativeRequestsAccumulator.get_within_range.
        rows = [
            r
            for r in self._observations
            if r.end >= start and (r.start if r.start is not None else r.end) <= end
        ]
        if len(rows) != totals.successful:
            # Partial capture cannot establish the fraction for the full level.
            return None
        presets = {}
        for name, policy in self._expectations.items():
            passing = sum(r.passes(policy) for r in rows)
            presets[name] = PresetGoodput(
                passing_requests=passing,
                attainment_rate=passing / count,
                goodput_rps=passing / (end - start),
            )
        return LevelGoodput.model_validate(
            dict(total_requests=count, evaluated_successful_requests=len(rows), presets=presets)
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
