from __future__ import annotations

from datetime import date
from pathlib import Path
from types import SimpleNamespace

import pytest

from scripts.db import backfill_experiments_from_domino as backfill
from tests.engine.domains.benchmarks.test_generation_metrics import generation_level


def _run(folder: str, *, model: str = "model") -> backfill.SelectedRun:
    return backfill.SelectedRun(
        model=model,
        hardware="MI355X",
        runtime="vllm-0.11",
        dataset="unique-prompts",
        run_date=date.fromisoformat(folder[:10].replace("_", "-")),
        folder=Path("/snapshot") / model / "MI355X" / "vllm-0.11" / "unique-prompts" / folder,
    )


def test_select_latest_runs_keeps_latest_run_per_cell(monkeypatch: pytest.MonkeyPatch) -> None:
    runs = [
        _run("2026_10_01_00_00"),
        _run("2026_10_03_00_00"),
        _run("2026_10_02_00_00", model="other"),
    ]
    monkeypatch.setattr(backfill, "_dated_runs", lambda _root: runs)

    selected = backfill.select_latest_runs(Path("/snapshot"))

    assert [(run.model, run.run_date) for run in selected] == [
        ("other", date(2026, 10, 2)),
        ("model", date(2026, 10, 3)),
    ]


@pytest.mark.parametrize(
    ("earlier", "latest"),
    [
        ("00_00_run-a", "00_00_59"),
        ("00_00_01_z", "00_00_01_900000"),
        ("00_00_01_900000_9", "00_00_01_900000_10"),
        ("00_00_59_999999_10", "00_01"),
        ("00_01_00_a", "00_01_z"),
    ],
)
def test_select_latest_runs_compares_timestamps_before_suffixes(
    tmp_path: Path, earlier: str, latest: str
) -> None:
    cell = tmp_path / "model" / "1xB300" / "runtime" / "unique-prompts"
    for suffix in (earlier, latest):
        (cell / f"2026_10_03_{suffix}").mkdir(parents=True)

    (selected,) = backfill.select_latest_runs(tmp_path)

    assert selected.folder == cell / f"2026_10_03_{latest}"


def test_select_latest_runs_applies_historical_dataset_runtime_and_date_scope(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    runs = [
        _run("2026_09_28_00_00", model="unknown"),
        _run("2026_09_29_00_00", model="unknown"),
        _run("2026_09_29_00_00", model="kimi-k3"),
        _run("2026_09_29_00_00", model="gemma-4-31b-no-spec"),
    ]
    runs[2] = runs[2].__class__(
        model=runs[2].model,
        hardware=runs[2].hardware,
        runtime=runs[2].runtime,
        dataset="chatbot-multiturn",
        run_date=runs[2].run_date,
        folder=runs[2].folder,
    )
    monkeypatch.setattr(backfill, "_dated_runs", lambda _root: runs)

    selected = backfill.select_latest_runs(Path("/snapshot"))

    assert [(run.model, run.dataset) for run in selected] == [
        ("gemma-4-31b-no-spec", "unique-prompts"),
        ("unknown", "unique-prompts"),
    ]


def test_ttft_review_reads_v7_generation_payload() -> None:
    metric = backfill.database.build_generation_metric(generation_level())

    assert backfill._ttft_p95(metric) == 12.0


def test_build_records_uses_v7_and_file_projection(monkeypatch: pytest.MonkeyPatch) -> None:
    run = _run("2026_01_01_00_00")
    record = object()
    calls: list[tuple[object, ...]] = []
    monkeypatch.setattr(
        backfill.database,
        "build_experiment_record_from_run_folder",
        lambda path, *, postgres_metrics_layout: (
            calls.append((path, postgres_metrics_layout)) or record
        ),
    )
    projected = object()
    monkeypatch.setattr(
        backfill.database,
        "_prepare_record_for_write",
        lambda value, folder: projected,
    )

    assert backfill.build_records([run]) == [projected]
    assert calls == [(run.benchmarks_path, "v7")]


def test_confirmation_refuses_eof(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def eof(_prompt: str) -> str:
        raise EOFError

    monkeypatch.setattr("builtins.input", eof)

    assert backfill.ask_confirmation() is False
    assert "--yes" in capsys.readouterr().out


def test_main_yes_writes_and_reports_counts(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    run = _run("2026_01_01_00_00")
    record = SimpleNamespace(
        model_name="model",
        max_system_replicas=1,
        num_gpus=8,
        gpu_type="MI355X",
        runtime_version="vllm-0.11",
        dataset="unique-prompts",
        benchmark_tool="guidellm",
        metrics=(),
    )
    writes: list[tuple[object, object]] = []
    monkeypatch.setattr(backfill, "ProjectSettings", lambda **kwargs: kwargs)
    monkeypatch.setattr(backfill, "select_latest_runs", lambda _root: [run])
    monkeypatch.setattr(backfill, "build_records", lambda _runs: [record])
    monkeypatch.setattr(backfill.database, "assert_database_readable", lambda _settings: None)
    monkeypatch.setattr(
        backfill.database,
        "write_records",
        lambda records, settings: writes.append((records, settings)),
    )
    monkeypatch.setattr(
        backfill.database,
        "get_table_row_counts",
        lambda _settings: {"experiments": 1, "metrics": 2},
    )

    assert backfill.main(["--root", "/snapshot", "--yes"]) == 0
    assert writes == [([record], {"postgres_metrics_layout": "v7"})]
    assert "1 experiments, 2 metric rows" in capsys.readouterr().out


def test_run_tree_keeps_distinct_counts_and_rejects_junk_and_other_runtimes(tmp_path: Path) -> None:
    for hardware in ("1xB300", "4xB300"):
        for runtime in ("vllm-openai-v0.29.0-ti-llt", "other"):
            base = tmp_path / "muse-glimmer-30b" / hardware / runtime / "unique-prompts"
            for name in ("2026_09_01_00_00", "2026_09_01_12_00", "2026_09_31_12_00", "junk"):
                (base / name).mkdir(parents=True)
    selected = backfill.select_latest_runs(tmp_path)
    assert [run.hardware for run in selected] == ["1xB300", "4xB300"]
    assert all(run.runtime == "vllm-openai-v0.29.0-ti-llt" for run in selected)
    assert all(run.folder.name == "2026_09_01_12_00" for run in selected)
