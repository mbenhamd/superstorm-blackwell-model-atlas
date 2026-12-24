#!/usr/bin/env python3
"""Génère le témoin de parité C_max entre le moteur Python (008) et le jumeau TypeScript.

Le témoin ne contient que des lignes synthétiques : aucune mesure, aucun DSN. Les valeurs
attendues sont calculées par les fonctions Python faisant autorité, puis le test Bun vérifie
que `findMaxSustainableConcurrency` / `sweepCapacity` produisent les mêmes verdicts.

Usage :
    uv run python scripts/generate_slo_parity_golden.py            # écrit le témoin
    uv run python scripts/generate_slo_parity_golden.py --check    # échoue si dérive
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from apps.engine.constants import SLO_MIN_SUCCESS_RATE, SUSTAINABLE_THROUGHPUT_SAFETY_MARGIN_FACTOR  # noqa: E402
from apps.engine.models.benchmark_catalog import LatencySummary, MetricRow  # noqa: E402
from apps.engine.models.benchmark_sustainability import (  # noqa: E402
    LevelMetrics,
    assess_concurrency_points,
    find_max_sustainable_concurrency,
    sweep_is_saturated,
)
from apps.engine.models.sustainable_throughput import EXPECTATIONS_BY_NAME  # noqa: E402

DEFAULT_OUT = PROJECT_ROOT / "apps" / "web" / "tests" / "fixtures" / "slo-parity-golden.json"
MARGIN = SUSTAINABLE_THROUGHPUT_SAFETY_MARGIN_FACTOR
GPUS = 1
PROMPT_TOKENS = {"balanced": 8192, "long": 32768}


def row(
    concurrency: int,
    *,
    prompt_tokens: int,
    ttft_p95: float,
    itl_p95: float,
    success: bool = True,
    successful: int = 100,
    requests_per_second: float = 0.125,
) -> MetricRow:
    """Une ligne dont les débits dérivent exactement le prompt attendu côté TypeScript."""
    input_tps = prompt_tokens * requests_per_second
    output_tps = 128.0 * concurrency
    return MetricRow(
        concurrency=concurrency,
        prompt_tokens=prompt_tokens,
        ttft=LatencySummary(p50=ttft_p95 * 0.6, p95=ttft_p95, p99=ttft_p95 * 1.2),
        itl=LatencySummary(p50=itl_p95 * 0.7, p95=itl_p95, p99=itl_p95 * 1.3),
        prefill_tokens_per_second=input_tps,
        output_tokens_per_second=output_tps,
        total_tokens_per_second=input_tps + output_tps,
        success=success,
        success_rate=successful / 100 if success else 0.0,
    )


def scenario(
    name: str, slo_name: str, prompt_kind: str, rows: list[MetricRow]
) -> dict[str, object]:
    expectation = EXPECTATIONS_BY_NAME[slo_name]
    assessments = assess_concurrency_points(rows, expectation)
    cmax = find_max_sustainable_concurrency(assessments)
    selected = next((row for row in rows if row.concurrency == cmax), None)
    capacity_tps_per_gpu = (
        selected.output_tokens_per_second * MARGIN / GPUS if selected is not None else None
    )
    sustainable_tpm_per_gpu = (
        selected.total_tokens_per_second * MARGIN * 60 / GPUS if selected is not None else None
    )
    return {
        "name": name,
        "slo": {
            "preset": slo_name,
            "prefillTps": expectation.min_prefill_speed_tok_s,
            "itlP95Ms": expectation.max_itl_ms,
            "minSuccessRate": SLO_MIN_SUCCESS_RATE,
            "maxTtftMs": expectation.max_ttft_ms,
            "margin": MARGIN,
        },
        "gpus": GPUS,
        "rows": [
            {
                "concurrency": item.concurrency,
                "promptTokens": item.prompt_tokens,
                "ttftP50Ms": item.ttft.p50,
                "ttftP95Ms": item.ttft.p95,
                "itlP50Ms": item.itl.p50,
                "itlP95Ms": item.itl.p95,
                "inputTps": item.prefill_tokens_per_second,
                "outputTps": item.output_tokens_per_second,
                "totalTps": item.total_tokens_per_second,
                "success": item.success,
                "successful": round(100 * (item.success_rate or 0)),
                "requestsPerSecond": item.prefill_tokens_per_second / item.prompt_tokens,
            }
            for item in rows
        ],
        "expected": {
            "cmax": cmax,
            "saturated": sweep_is_saturated(assessments),
            "passes": [item.passed for item in assessments],
            "capacityTpsPerGpu": capacity_tps_per_gpu,
            "sustainableTpmPerGpu": sustainable_tpm_per_gpu,
            "levels": [LevelMetrics.of_metric_row(item).concurrency for item in rows],
        },
    }


def build_document() -> dict[str, object]:
    balanced = PROMPT_TOKENS["balanced"]
    long_prompt = PROMPT_TOKENS["long"]
    scenarios = [
        scenario(
            "classic-balanced",
            "classic",
            "balanced",
            [
                row(1, prompt_tokens=balanced, ttft_p95=3000, itl_p95=20),
                row(2, prompt_tokens=balanced, ttft_p95=4000, itl_p95=21),
                row(4, prompt_tokens=balanced, ttft_p95=5000, itl_p95=22),
                row(8, prompt_tokens=balanced, ttft_p95=6500, itl_p95=23),
            ],
        ),
        scenario(
            "classic-isolated-final-failure",
            "classic",
            "balanced",
            [
                row(1, prompt_tokens=balanced, ttft_p95=3000, itl_p95=20),
                row(2, prompt_tokens=balanced, ttft_p95=4000, itl_p95=21),
                row(4, prompt_tokens=balanced, ttft_p95=7000, itl_p95=22),
            ],
        ),
        scenario(
            "classic-two-consecutive-failures",
            "classic",
            "balanced",
            [
                row(1, prompt_tokens=balanced, ttft_p95=3000, itl_p95=20),
                row(2, prompt_tokens=balanced, ttft_p95=7000, itl_p95=21),
                row(4, prompt_tokens=balanced, ttft_p95=8000, itl_p95=22),
                row(8, prompt_tokens=balanced, ttft_p95=3000, itl_p95=20),
            ],
        ),
        scenario(
            "classic-first-level-fails",
            "classic",
            "balanced",
            [
                row(1, prompt_tokens=balanced, ttft_p95=7000, itl_p95=20),
                row(2, prompt_tokens=balanced, ttft_p95=8000, itl_p95=21),
            ],
        ),
        scenario(
            "classic-all-pass",
            "classic",
            "balanced",
            [
                row(1, prompt_tokens=balanced, ttft_p95=3000, itl_p95=20),
                row(2, prompt_tokens=balanced, ttft_p95=4000, itl_p95=21),
                row(4, prompt_tokens=balanced, ttft_p95=5000, itl_p95=22),
            ],
        ),
        scenario(
            "classic-no-observations",
            "classic",
            "balanced",
            [
                row(1, prompt_tokens=balanced, ttft_p95=3000, itl_p95=20),
                row(2, prompt_tokens=balanced, ttft_p95=4000, itl_p95=21, success=False),
                row(4, prompt_tokens=balanced, ttft_p95=5000, itl_p95=22, success=False),
            ],
        ),
        scenario(
            "low-latency",
            "low_latency",
            "balanced",
            [
                row(1, prompt_tokens=balanced, ttft_p95=2000, itl_p95=15),
                row(2, prompt_tokens=balanced, ttft_p95=3200, itl_p95=16),
                row(4, prompt_tokens=balanced, ttft_p95=3400, itl_p95=17),
            ],
        ),
        scenario(
            "classic-cap-and-success",
            "classic",
            "long",
            [
                row(1, prompt_tokens=long_prompt, ttft_p95=10000, itl_p95=26, successful=99),
                row(2, prompt_tokens=long_prompt, ttft_p95=10001, itl_p95=26),
                row(4, prompt_tokens=long_prompt, ttft_p95=9000, itl_p95=26, successful=98),
                row(8, prompt_tokens=long_prompt, ttft_p95=9000, itl_p95=26),
            ],
        ),
        scenario(
            "frontier-long-prompt",
            "frontier",
            "long",
            [
                row(1, prompt_tokens=long_prompt, ttft_p95=30000, itl_p95=45),
                row(2, prompt_tokens=long_prompt, ttft_p95=32000, itl_p95=49),
                row(4, prompt_tokens=long_prompt, ttft_p95=33000, itl_p95=55),
            ],
        ),
    ]
    return {
        "schema": 1,
        "generatedBy": "scripts/generate_slo_parity_golden.py",
        "authority": "apps/engine/models/benchmark_sustainability.py",
        "note": "Synthetic rows only; regenerate with the Python engine, never edit by hand.",
        "scenarios": scenarios,
    }


def render(document: dict[str, object]) -> str:
    return json.dumps(document, indent=2, sort_keys=True, ensure_ascii=True) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--check", action="store_true", help="compare instead of writing")
    args = parser.parse_args(argv)
    rendered = render(build_document())
    if args.check:
        if not args.out.exists():
            print(f"missing golden: {args.out}", file=sys.stderr)
            return 1
        if args.out.read_text(encoding="utf-8") != rendered:
            print(f"golden drift: {args.out}", file=sys.stderr)
            return 1
        print(f"golden OK: {args.out}")
        return 0
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(rendered, encoding="utf-8")
    print(f"wrote {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
