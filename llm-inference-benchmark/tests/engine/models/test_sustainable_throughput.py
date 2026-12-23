"""Tests des motifs de charge, attentes SLO et presets."""

from apps.engine.models.sustainable_throughput import (
    BALANCED,
    CLASSIC_EXPECTATION,
    DECODE_INTENSIVE,
    EXPECTATIONS_BY_NAME,
    FRONTIER_EXPECTATION,
    LOW_LATENCY_EXPECTATION,
    PREFILL_INTENSIVE,
    PRESET_LABELS,
    WORKLOAD_PATTERNS,
    build_slo_presets,
)


def test_expectations_are_keyed_by_slo_name() -> None:
    assert sorted(EXPECTATIONS_BY_NAME) == ["classic", "frontier", "low_latency"]
    assert EXPECTATIONS_BY_NAME["classic"] is CLASSIC_EXPECTATION
    assert EXPECTATIONS_BY_NAME["frontier"] is FRONTIER_EXPECTATION
    assert EXPECTATIONS_BY_NAME["low_latency"] is LOW_LATENCY_EXPECTATION


def test_ttft_threshold_scales_with_prompt_tokens() -> None:
    assert CLASSIC_EXPECTATION.ttft_threshold_ms(1300) == 1000.0
    assert LOW_LATENCY_EXPECTATION.ttft_threshold_ms(2600) == 1000.0
    assert FRONTIER_EXPECTATION.ttft_threshold_ms(1000) == 1000.0


def test_workload_patterns_are_exposed() -> None:
    assert WORKLOAD_PATTERNS == {
        "balanced": BALANCED,
        "prefill_intensive": PREFILL_INTENSIVE,
        "decode_intensive": DECODE_INTENSIVE,
    }
    assert (BALANCED.prompt_tokens, BALANCED.output_tokens) == (8000, 500)
    assert (PREFILL_INTENSIVE.prompt_tokens, PREFILL_INTENSIVE.output_tokens) == (8000, 100)
    assert (DECODE_INTENSIVE.prompt_tokens, DECODE_INTENSIVE.output_tokens) == (500, 2500)


def test_slo_presets_follow_display_order() -> None:
    presets = build_slo_presets()

    assert [preset.name for preset in presets] == ["classic", "low_latency", "frontier"]
    assert [preset.label for preset in presets] == [
        "Classic",
        "Low-latency",
        "Frontier",
    ]
    assert PRESET_LABELS["classic"] == "Classic"
