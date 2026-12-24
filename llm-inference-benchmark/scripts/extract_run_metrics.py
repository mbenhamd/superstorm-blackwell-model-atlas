#!/usr/bin/env python3
"""Extrait les métriques par palier d'un rapport GuideLLM.

Le parseur du moteur reste la source unique : ce script ne réimplémente ni les
centiles ni les débits. Il produit du JSON Lines portable, sans ``raw_results``
par défaut, pour préparer un bundle de backfill.
"""

from __future__ import annotations

import argparse
import json
from dataclasses import asdict
from pathlib import Path
from typing import Any, Literal

from apps.engine.domains.benchmarks.database import build_generation_records, build_metric_records


class ExtractionError(ValueError):
    """Le rapport ne contient pas de métriques exploitables."""


def extract_records(
    report: str | Path, *, include_raw: bool = False, layout: Literal["v7", "typed"] = "v7"
) -> list[dict[str, Any]]:
    """Lit un rapport et renvoie une ligne JSON par concurrence."""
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
    parser.add_argument("--output", type=Path, help="fichier JSON Lines (défaut : stdout)")
    parser.add_argument("--include-raw", action="store_true", help="conserve raw_results")
    parser.add_argument("--layout", choices=("v7", "typed"), default="v7")
    args = parser.parse_args(argv)
    rows = extract_records(args.report, include_raw=args.include_raw, layout=args.layout)
    if args.output:
        write_jsonl(rows, args.output)
        print(f"{len(rows)} paliers écrits")
    else:
        for row in rows:
            print(json.dumps(row, ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
