"""Fumée GuideLLM 0.8.1 : formes réelles, extraction et absence de réseau."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from apps.engine.constants import DATASETS_SETTINGS_PATH
from apps.engine.domains.benchmarks.bench import run_guidellm_benchmark
from apps.engine.domains.benchmarks.database import (
    build_metric_records,
    dataset_shape_of,
    parse_benchmarks_report,
)
from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml


def _distribution(mean: float, p50: float, p95: float, p99: float) -> dict[str, object]:
    return {
        "successful": {
            "mean": mean,
            "count": 2,
            "percentiles": {"p50": p50, "p95": p95, "p99": p99},
        }
    }


def _report_081() -> dict[str, object]:
    return {
        "metadata": {
            "version": 2,
            "guidellm_version": "0.8.1",
            "python_version": "3.13.14",
            "platform": "Linux",
        },
        "config": {"strategy": {"max_concurrency": 8, "streams": 8}},
        "benchmarks": [
            {
                "config": {
                    "strategy": {"max_concurrency": 8, "streams": 8},
                    "backend": {"target": "http://127.0.0.1:8000", "model": "mock"},
                },
                "metrics": {
                    "request_totals": {"successful": 2, "errored": 0, "incomplete": 0},
                    "time_to_first_token_ms": _distribution(5.0, 4.0, 6.0, 7.0),
                    "inter_token_latency_ms": _distribution(1.0, 0.9, 1.1, 1.2),
                    "request_latency": _distribution(1.5, 1.4, 1.6, 1.7),
                    "requests_per_second": _distribution(0.2, 0.2, 0.2, 0.2),
                    "prompt_tokens_per_second": _distribution(200.0, 180.0, 220.0, 230.0),
                    "output_tokens_per_second": _distribution(40.0, 35.0, 45.0, 50.0),
                    "tokens_per_second": _distribution(240.0, 220.0, 260.0, 270.0),
                    "prompt_token_count": _distribution(1024.0, 1024.0, 1024.0, 1024.0),
                    "request_goodput": _distribution(0.15, 0.14, 0.16, 0.17),
                },
                "duration": 10.0,
                "warmup_duration": 2.0,
                "cooldown_duration": 1.0,
                "requests": {
                    "successful": [
                        {
                            "request_id": "r1",
                            "request_start_time": 0.0,
                            "request_end_time": 2.0,
                            "output_tokens": 80,
                            "info": {"conversation_id": "c1", "turn_index": 0},
                        },
                        {
                            "request_id": "r2",
                            "request_start_time": 0.0,
                            "request_end_time": 4.0,
                            "output_tokens": 80,
                            "info": {"conversation_id": "c2", "turn_index": 0},
                        },
                    ],
                    "errored": [],
                    "incomplete": [],
                },
            }
        ],
    }


def test_run_guidellm_benchmark_021_is_importable_offline() -> None:
    assert callable(run_guidellm_benchmark)


def test_081_report_extracts_documented_metric_columns(tmp_path: Path) -> None:
    path = tmp_path / "benchmarks.json"
    path.write_text(json.dumps(_report_081()), encoding="utf-8")
    benchmarks = parse_benchmarks_report(path)
    assert len(benchmarks) == 1
    record = build_metric_records(benchmarks)[0]
    assert record.concurrency == 8
    assert set(record.ttft_ms) == {"mean", "p50", "p95", "p99"}
    assert record.ttft_ms == {"mean": 5.0, "p50": 4.0, "p95": 6.0, "p99": 7.0}
    assert record.itl_ms == {"mean": 1.0, "p50": 0.9, "p95": 1.1, "p99": 1.2}
    assert record.request_latency_ms == {
        "mean": 1500.0,
        "p50": 1400.0,
        "p95": 1600.0,
        "p99": 1700.0,
    }
    assert record.requests_per_second == 0.2
    assert record.input_tokens_per_sec == 200.0
    assert record.output_tokens_per_sec == 40.0
    assert record.total_tokens_per_sec == 240.0
    assert record.successful_requests == 2
    assert record.duration_s == 10.0
    assert record.warmup_duration_s == 2.0
    assert record.cooldown_duration_s == 1.0
    assert record.prompt_tokens_mean == 1024.0
    assert record.prefill_tok_s_p50 == 180.0
    assert record.output_tok_s_p50 == 35.0
    assert record.total_tok_s_p50 == 220.0
    assert record.output_tok_s_per_user_p50 == 35.0
    assert record.output_tok_s_per_user_p95 == 45.0
    assert "prompt_tokens_mean" not in record.raw_results
    assert "goodput" not in record.raw_results
    assert "request_args" not in json.dumps(record.raw_results)


def test_all_declared_datasets_fold_to_one_shape_section() -> None:
    for name, dataset in load_datasets_from_yml(DATASETS_SETTINGS_PATH).items():
        shape = dataset_shape_of(dataset)
        sections = [key for key in ("dataset_config", "file_dataset") if key in shape]
        assert len(sections) == 1, name
        assert shape["request_format"] == "chat"
        assert shape["kind"] in {"synthetic_text", "json_file"}


def test_v7_extraction_accepts_only_matching_joint_observations(tmp_path: Path) -> None:
    from apps.engine.domains.benchmarks.database import build_generation_records
    from apps.engine.models.goodput import LevelGoodput
    from scripts.extract_run_metrics import extract_records

    report = json.loads(json.dumps(_report_081()))
    benchmark = report["benchmarks"][0]
    benchmark["scheduler_metrics"] = {"request_start_time": 10, "request_end_time": 15}
    path = tmp_path / "benchmarks.json"
    path.write_text(json.dumps(report))
    goodput = {
        "total_requests": 2,
        "evaluated_successful_requests": 2,
        "presets": {
            "classic": {"passing_requests": 1, "attainment_rate": 0.5, "goodput_rps": 0.25}
        },
    }
    sidecar = tmp_path / "goodput.json"
    sidecar.write_text(json.dumps({"levels": {"8": goodput}}))
    (row,) = extract_records(path)
    assert row["generation_metrics"]["goodput"] == goodput
    assert row["requests_per_second"] == 0.4
    assert "raw_results" not in row
    partial = dict(goodput, evaluated_successful_requests=1)
    # An explicit mapping replaces the entire sidecar, including when empty.
    direct = build_generation_records(
        path, goodput_by_level={8: LevelGoodput.model_validate(partial)}
    )
    assert direct[0].generation_metrics.goodput == partial
    assert build_generation_records(path, goodput_by_level={})[0].generation_metrics.goodput is None
    sidecar.write_text(json.dumps({"levels": {"8": partial}}))
    assert extract_records(path)[0]["generation_metrics"]["goodput"] == partial
    for invalid in [dict(goodput, evaluated_successful_requests=3), dict(goodput, unknown="value")]:
        sidecar.write_text(json.dumps({"levels": {"8": invalid}}))
        assert "goodput" not in extract_records(path)[0]["generation_metrics"]


def test_extractor_accepts_only_the_supported_capability(tmp_path: Path, capsys) -> None:
    from scripts.extract_run_metrics import ExtractionError, extract_records, main

    report = json.loads(json.dumps(_report_081()))
    report["benchmarks"][0]["scheduler_metrics"] = {
        "request_start_time": 10,
        "request_end_time": 15,
    }
    path = tmp_path / "benchmarks.json"
    path.write_text(json.dumps(report))
    assert main([str(path), "--capability", "generation"]) == 0
    assert json.loads(capsys.readouterr().out) == extract_records(path)[0]
    for unsupported in ("embedding", "rerank", "decision"):
        with pytest.raises(ExtractionError, match="generation"):
            extract_records(path, capability=unsupported)
        with pytest.raises(SystemExit) as exc:
            main([str(path), "--capability", unsupported])
        assert exc.value.code == 2
