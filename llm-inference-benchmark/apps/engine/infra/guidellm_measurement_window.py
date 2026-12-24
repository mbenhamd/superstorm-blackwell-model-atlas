"""Limit GuideLLM's planned measurement window to the observed request span."""

from collections.abc import Generator
from contextlib import contextmanager
from unittest.mock import patch

from guidellm.benchmark.schemas.accumulator import GenerativeBenchmarkTimings


@contextmanager
def bounded_measurement_window() -> Generator[None]:
    """Preserve GuideLLM 0.8.1's unknown-time sentinel and restore its property."""
    original = GenerativeBenchmarkTimings.finalized_measure_end

    def observed_end(timings: GenerativeBenchmarkTimings) -> float:
        planned = original.__get__(timings)
        observed = timings.finalized_request_end
        if planned == -1.0 or observed == -1.0:
            return planned
        return min(planned, observed)

    with patch.object(GenerativeBenchmarkTimings, "finalized_measure_end", property(observed_end)):
        yield
