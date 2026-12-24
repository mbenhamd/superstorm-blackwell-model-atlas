#!/usr/bin/env python3
"""Review and backfill the latest local run-tree records into PostgreSQL.

The input is a local snapshot of the prepared run tree. The shared benchmark
database module handles the source files and PostgreSQL writes. No Domino API
is required.
"""

from __future__ import annotations

import argparse
from collections.abc import Iterable
from pathlib import Path

from apps.engine.constants import (
    V2_BACKFILL_MODEL_DATASETS,
    V2_BACKFILL_MODEL_RUNTIMES,
    V2_BACKFILL_NEW_RUNS_FROM_DATE,
)
from apps.engine.domains.benchmarks import database
from apps.engine.domains.benchmarks.database import ExperimentRecord, SelectedRun
from apps.engine.settings import ProjectSettings


def _dated_runs(root: Path) -> Iterable[SelectedRun]:
    """Keep distinct hardware directories, including GPU counts, before loading metadata."""
    if not root.is_dir():
        raise NotADirectoryError(root)
    for folder in sorted(root.glob("*/*/*/*/*")):
        if not folder.is_dir():
            continue
        model, hardware, runtime, dataset, name = folder.relative_to(root).parts
        try:
            run_date = database.parse_run_folder_date(name)
        except ValueError:
            continue
        yield SelectedRun(
            model=model,
            hardware=hardware,
            runtime=runtime,
            dataset=dataset,
            run_date=run_date,
            folder=folder,
        )


def _run_order(run: SelectedRun) -> tuple[tuple[int, ...], str]:
    """Compare validated timestamps, then use the path to break ties."""
    stamp = tuple(int(part) for part in run.folder.name.split("_") if part.isdigit())
    # Missing seconds, microseconds and sequence numbers all start at zero.
    return stamp + (0,) * (8 - len(stamp)), str(run.folder)


def select_latest_runs(root: Path) -> list[SelectedRun]:
    """Return the latest dated in-scope run for each local path identity."""
    selected: dict[tuple[str, str, str, str], SelectedRun] = {}
    for run in _dated_runs(root):
        allowed_datasets = V2_BACKFILL_MODEL_DATASETS.get(run.model)
        if allowed_datasets is not None and run.dataset not in allowed_datasets:
            continue
        allowed_runtimes = V2_BACKFILL_MODEL_RUNTIMES.get(run.model)
        if allowed_runtimes is not None and run.runtime not in allowed_runtimes:
            continue
        if allowed_datasets is None and run.run_date < V2_BACKFILL_NEW_RUNS_FROM_DATE:
            continue
        key = (run.model, run.hardware, run.runtime, run.dataset)
        previous = selected.get(key)
        if previous is None or _run_order(run) > _run_order(previous):
            selected[key] = run
    return sorted(selected.values(), key=_run_order)


def build_records(
    selected_runs: Iterable[SelectedRun],
) -> list[ExperimentRecord]:
    """Build v7 records and apply the file-backed raw-result projection."""
    records: list[ExperimentRecord] = []
    for run in selected_runs:
        record = database.build_experiment_record_from_run_folder(
            run.benchmarks_path,
            postgres_metrics_layout="v7",
        )
        records.append(database._prepare_record_for_write(record, run.folder))
    return records


def _ttft_p95(metric: object) -> float | None:
    if not isinstance(metric, database.GenerationMetricRecord):
        raise ValueError("Expected a v7 generation record")
    generation = metric.generation_metrics
    if generation is None:
        return None
    value = generation.ttft_ms.get("p95")
    return float(value) if value is not None else None


def print_review(records: list[ExperimentRecord]) -> None:
    """Print the human review summary before writing."""
    print("\n=== Review - records ready to write ===")
    for record in records:
        values = [
            value for value in (_ttft_p95(metric) for metric in record.metrics) if value is not None
        ]
        p95_range = f"{min(values):.0f}-{max(values):.0f} ms" if values else "unknown"
        print(
            f"{record.model_name} | {record.max_system_replicas}x{record.num_gpus} "
            f"{record.gpu_type} | {record.runtime_version} | {record.dataset} | "
            f"{record.benchmark_tool} | {len(record.metrics)} concurrency rows "
            f"(ttft p95 {p95_range})"
        )
    total_metric_rows = sum(len(record.metrics) for record in records)
    print(f"\nTotal: {len(records)} experiments, {total_metric_rows} metric rows")


def ask_confirmation() -> bool:
    """Require an explicit ``y`` and refuse noninteractive EOF."""
    try:
        answer = input("\nWrite these records to the database? [y/N] ")
    except EOFError:
        print("No interactive terminal - rerun with --yes to confirm the write.")
        return False
    return answer.strip().lower() == "y"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--root",
        required=True,
        type=Path,
        help="local prepared run-tree snapshot (required; no Domino API is used)",
    )
    parser.add_argument(
        "--yes",
        action="store_true",
        help="skip the interactive confirmation (non-interactive runs)",
    )
    args = parser.parse_args(argv)
    settings = ProjectSettings(postgres_metrics_layout="v7")
    selected_runs = select_latest_runs(args.root)
    print(f"Selected {len(selected_runs)} runs (latest per experiment cell)")
    records = build_records(selected_runs)
    print_review(records)
    if not args.yes and not ask_confirmation():
        print("Aborted - nothing was written.")
        return 0
    database.assert_database_readable(settings)
    database.write_records(records, settings)
    counts = database.get_table_row_counts(settings)
    print(
        f"Database now holds {counts['experiments']} experiments, {counts['metrics']} metric rows."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
