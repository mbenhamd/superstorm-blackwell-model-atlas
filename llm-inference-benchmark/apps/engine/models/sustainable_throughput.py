"""Motifs de charge, attentes SLO et presets du tableau de bord."""

from dataclasses import dataclass

from apps.engine.constants import (
    CLASSIC_SLO_RAW,
    FRONTIER_SLO_RAW,
    LOW_LATENCY_SLO_RAW,
    SLO_MAX_TTFT_MS,
    SLO_MIN_SUCCESS_RATE,
    WORKLOAD_PROFILE_RAW,
)


@dataclass(frozen=True)
class WorkloadPattern:
    """Motif de charge exprimé en nombre de jetons d'entrée et de sortie."""

    name: str
    prompt_tokens: int
    output_tokens: int
    description: str


@dataclass(frozen=True)
class LatencyPerformanceExpectation:
    """Seuils SLO d'un mode de performance."""

    name: str
    min_prefill_speed_tok_s: float
    max_itl_ms: float
    description: str
    max_ttft_ms: float = SLO_MAX_TTFT_MS
    min_success_rate: float = SLO_MIN_SUCCESS_RATE

    def ttft_threshold_ms(self, prompt_tokens: float) -> float:
        """Le plafond absolu limite le délai calculé à partir du débit de préremplissage."""
        return min(prompt_tokens / self.min_prefill_speed_tok_s * 1000.0, self.max_ttft_ms)


@dataclass(frozen=True)
class ConcurrencyPointAssessment:
    """Évaluation d'un point de concurrence contre une attente SLO."""

    concurrency: int
    passed: bool
    ttft_p50_ms: float | None
    ttft_p95_ms: float | None
    itl_p50_ms: float | None
    itl_p95_ms: float | None
    prefill_tokens_per_second: float
    total_tokens_per_second: float
    output_tokens_per_second: float
    ttft_p50_percentile_ms: float | None = None
    ttft_p95_percentile_ms: float | None = None
    itl_p50_percentile_ms: float | None = None
    itl_p95_percentile_ms: float | None = None


@dataclass(frozen=True)
class SloPreset:
    """Preset SLO exposé au tableau de bord."""

    name: str
    label: str
    min_prefill_speed_tok_s: float
    max_itl_ms: float
    description: str
    max_ttft_ms: float = SLO_MAX_TTFT_MS
    min_success_rate: float = SLO_MIN_SUCCESS_RATE


WORKLOAD_PATTERNS: dict[str, WorkloadPattern] = {
    key: WorkloadPattern(
        name=raw["name"],
        prompt_tokens=raw["prompt_tokens"],
        output_tokens=raw["output_tokens"],
        description=raw["description"],
    )
    for key, raw in WORKLOAD_PROFILE_RAW.items()
}

BALANCED = WORKLOAD_PATTERNS["balanced"]
PREFILL_INTENSIVE = WORKLOAD_PATTERNS["prefill_intensive"]
DECODE_INTENSIVE = WORKLOAD_PATTERNS["decode_intensive"]

CLASSIC_EXPECTATION = LatencyPerformanceExpectation(
    name=CLASSIC_SLO_RAW["name"],
    min_prefill_speed_tok_s=CLASSIC_SLO_RAW["min_prefill"],
    max_itl_ms=CLASSIC_SLO_RAW["max_itl"],
    description=CLASSIC_SLO_RAW["description"],
)
LOW_LATENCY_EXPECTATION = LatencyPerformanceExpectation(
    name=LOW_LATENCY_SLO_RAW["name"],
    min_prefill_speed_tok_s=LOW_LATENCY_SLO_RAW["min_prefill"],
    max_itl_ms=LOW_LATENCY_SLO_RAW["max_itl"],
    description=LOW_LATENCY_SLO_RAW["description"],
)
FRONTIER_EXPECTATION = LatencyPerformanceExpectation(
    name=FRONTIER_SLO_RAW["name"],
    min_prefill_speed_tok_s=FRONTIER_SLO_RAW["min_prefill"],
    max_itl_ms=FRONTIER_SLO_RAW["max_itl"],
    description=FRONTIER_SLO_RAW["description"],
)

EXPECTATIONS_BY_NAME: dict[str, LatencyPerformanceExpectation] = {
    expectation.name: expectation
    for expectation in (CLASSIC_EXPECTATION, LOW_LATENCY_EXPECTATION, FRONTIER_EXPECTATION)
}

PRESET_LABELS: dict[str, str] = {
    "classic": "Classic",
    "low_latency": "Low-latency",
    "frontier": "Frontier",
}


def build_slo_presets() -> list[SloPreset]:
    """Construit les presets SLO dans l'ordre d'affichage du tableau de bord."""
    return [
        SloPreset(
            name=expectation.name,
            label=PRESET_LABELS[expectation.name],
            min_prefill_speed_tok_s=expectation.min_prefill_speed_tok_s,
            max_itl_ms=expectation.max_itl_ms,
            description=expectation.description,
            max_ttft_ms=expectation.max_ttft_ms,
            min_success_rate=expectation.min_success_rate,
        )
        for expectation in EXPECTATIONS_BY_NAME.values()
    ]
