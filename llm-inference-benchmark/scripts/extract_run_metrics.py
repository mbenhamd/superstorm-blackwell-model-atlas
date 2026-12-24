#!/usr/bin/env python3
"""Extrait les métriques par palier d'un rapport GuideLLM.

Le moteur produit les lignes JSON de backfill, sans ``raw_results`` par défaut.
Le format comparison lit directement les statistiques de GuideLLM et produit
un tableau JSON compact pour comparer des runs.
"""

from __future__ import annotations

import argparse
import json
import math
from dataclasses import asdict
from pathlib import Path
from typing import Any, Literal

from apps.engine.constants import GENERATION_CAPABILITY
from apps.engine.domains.benchmarks.database import (
    build_generation_records,
    build_metric_records,
    parse_benchmarks_report,
)


class ExtractionError(ValueError):
    """Le rapport ne contient pas de métriques exploitables."""


def extract_level(entry: dict[str, Any]) -> dict[str, Any]:
    """Project successful distributions without deriving rates or replacing missing values."""
    metrics = entry["metrics"]

    def stat(name: str, key: str) -> float | None:
        distribution = metrics[name]["successful"]
        value = distribution["percentiles"][key] if key.startswith("p") else distribution[key]
        if value is not None and (
            isinstance(value, bool)
            or not isinstance(value, int | float)
            or not math.isfinite(value)
        ):
            raise ExtractionError(f"Invalid {name}.{key}")
        return value

    def latencies(name: str) -> dict[str, float | None]:
        return {"p50": stat(name, "median"), "p95": stat(name, "p95")}

    ttft = latencies("time_to_first_token_ms")
    itl = latencies("inter_token_latency_ms")
    totals = metrics["request_totals"]
    return {
        "concurrency": entry["config"]["strategy"]["max_concurrency"],
        "zero_latency_suspect": ttft["p50"] == 0 and itl["p50"] == 0,
        "tokens_per_second_mean": stat("tokens_per_second", "mean"),
        "output_tokens_per_second_mean": stat("output_tokens_per_second", "mean"),
        "request_concurrency_mean": stat("request_concurrency", "mean"),
        "request_latency_seconds": {
            "mean": stat("request_latency", "mean"),
            **latencies("request_latency"),
            "p99": stat("request_latency", "p99"),
        },
        "time_to_first_token_ms": ttft,
        "inter_token_latency_ms": itl,
        "request_totals": {
            key: totals[key] for key in ("successful", "errored", "incomplete", "total")
        },
    }


def extract_benchmarks_file(benchmarks_path: Path) -> list[dict[str, Any]]:
    """Return one comparison record per reported level, in source order."""
    rows = []
    for index, entry in enumerate(parse_benchmarks_report(benchmarks_path)):
        try:
            rows.append(extract_level(entry))
        except (KeyError, TypeError, ExtractionError) as error:
            raise ExtractionError(f"Invalid comparison level {index}: {error}") from error
    return rows


def extract_records(
    report: str | Path,
    *,
    include_raw: bool = False,
    capability: str = GENERATION_CAPABILITY,
    layout: Literal["v7", "typed"] = "v7",
) -> list[dict[str, Any]]:
    """Lit un rapport et renvoie une ligne JSON par concurrence."""
    if capability != GENERATION_CAPABILITY:
        raise ExtractionError("Only generation reports are supported")
    try:
        records = (
            build_generation_records(report) if layout == "v7" else build_metric_records(report)
        )
    except (TypeError, ValueError) as error:
        raise ExtractionError(str(error)) from error
    rows: list[dict[str, Any]] = []
    for record in records:
        row = asdict(record)
        if layout == "v7":
            row["generation_metrics"] = {
                k: v for k, v in row["generation_metrics"].items() if v is not None
            }
        if not include_raw:
            row.pop("raw_results", None)
        rows.append(row)
    return rows


def write_jsonl(rows: list[dict[str, Any]], destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    with destination.open("w", encoding="utf-8", newline="\n") as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=False, sort_keys=True, separators=(",", ":")))
            handle.write("\n")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path, help="benchmarks.json ou dossier de run")
    parser.add_argument("--output", type=Path, help="fichier de sortie (défaut : stdout)")
    parser.add_argument("--include-raw", action="store_true", help="conserve raw_results")
    parser.add_argument(
        "--capability",
        choices=(GENERATION_CAPABILITY,),
        default=GENERATION_CAPABILITY,
        help="seuls les rapports de génération sont pris en charge",
    )
    parser.add_argument("--layout", choices=("v7", "typed", "comparison"), default="v7")
    args = parser.parse_args(argv)
    if args.layout == "comparison":
        if args.include_raw:
            parser.error("--include-raw is incompatible with --layout comparison")
        try:
            result = extract_benchmarks_file(args.report)
            payload = json.dumps(result, indent=2, allow_nan=False)
        except (OSError, ValueError, TypeError) as error:
            parser.error(str(error))
        if args.output:
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(payload + "\n", encoding="utf-8")
        else:
            print(payload)
        return 0
    rows = extract_records(
        args.report, include_raw=args.include_raw, capability=args.capability, layout=args.layout
    )
    if args.output:
        write_jsonl(rows, args.output)
        print(f"{len(rows)} paliers écrits")
    else:
        for row in rows:
            print(json.dumps(row, ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
