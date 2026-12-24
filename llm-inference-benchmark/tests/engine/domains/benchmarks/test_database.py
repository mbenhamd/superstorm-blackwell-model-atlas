"""Tests de la première moitié de 027 : repliement, extraction et privacy."""

from __future__ import annotations

import dataclasses
import json
import math
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
import yaml

from apps.engine.domains.benchmarks import database
from apps.engine.domains.benchmarks.database import (
    BENCHMARK_TOOL,
    DELETE_METRICS_SQL,
    FIND_EXISTING_METRIC_CONCURRENCIES_SQL,
    FIND_EXISTING_SYSTEM_CONFIG_SQL,
    GUIDELLM_TOKENIZER_KEY,
    INSERT_METRIC_SQL,
    SWEEP_STOP_KEY,
    UPSERT_EXPERIMENT_SQL,
    CellConflictError,
    DatasetShapeConflictError,
    EngineSettingConflictError,
    ExperimentRecord,
    MetricCoverageConflictError,
    MetricRecord,
    SelectedRun,
    _canonical_json_of,
    _CellWriteKey,
    _fold_legacy_override,
    _fold_max_seconds,
    _fold_request_budgets,
    _fold_samples_into_conversations,
    _fold_top_level_entry,
    _goodput_of,
    _is_vintage_wrapper_key,
    _request_rate,
    _request_span_seconds,
    _shape_without_vintage_wrappers,
    _slim_graded_raw_results,
    _stringify_mapping_keys,
    _strip_harness_phase_overrides,
    assert_database_readable,
    build_experiment_record,
    build_experiment_record_from_run_folder,
    build_metric_records,
    dataset_shape_of,
    get_table_row_counts,
    parse_benchmarks_report,
    parse_run_folder_date,
    select_run_nodes,
    write_records,
    write_results_to_database,
)
from apps.engine.infra.file_loader import (
    DEFAULT_GUIDELLM_TOKENIZER_PATH,
    GUIDELLM_SETTINGS_FILE_NAME,
)
from apps.engine.infra.postgres import (
    METRICS_LAYOUT_SQL,
    METRICS_SELECT_SQL,
    UnsupportedMetricsSchema,
)
from apps.engine.models.dataset import Dataset
from apps.engine.models.metadata import SystemMetadata
from apps.engine.models.sweep_stop import SWEEP_STOP_SIDECAR_FILENAME, SweepStopRecord
from apps.engine.settings import ProjectSettings

FIXTURE = Path("tests/fixtures/guidellm_061_benchmarks.json")


def _typed_settings(**overrides: Any) -> ProjectSettings:
    return ProjectSettings(postgres_metrics_layout="typed", **overrides)


def _metadata(**overrides: object) -> SystemMetadata:
    values: dict[str, object] = {
        "gpu_type": "B300",
        "num_gpus": 2,
        "max_system_replicas": 1,
        "runtime_version": "vllm-openai-v0.8.1",
        "served_model_name": "qwen3-8-fp8",
        "model": "Qwen/Qwen3-8B",
        "target": "http://127.0.0.1:8000",
    }
    values.update(overrides)
    return SystemMetadata.model_validate(values)


def _dataset() -> Dataset:
    return Dataset.model_validate(
        {
            "graded": False,
            "is_run_by_default": True,
            "dataset_config": {
                "conversations": 2,
                "turns": 1,
                "prompt_tokens": 8,
                "output_tokens": 4,
            },
        }
    )


def _distribution(
    mean: float,
    p50: float,
    p95: float,
    p99: float,
    *,
    count: int = 3,
) -> dict[str, Any]:
    return {
        "successful": {
            "mean": mean,
            "count": count,
            "percentiles": {"p50": p50, "p95": p95, "p99": p99},
        }
    }


def _benchmark(
    concurrency: int = 4,
    *,
    duration: float = 30.0,
    successful: int = 3,
    requests: list[dict[str, Any]] | None = None,
    goodput: float | None = None,
) -> dict[str, Any]:
    metrics: dict[str, Any] = {
        "request_totals": {"successful": successful, "errored": 0, "incomplete": 0},
        "time_to_first_token_ms": _distribution(10.0, 9.0, 12.0, 15.0),
        "inter_token_latency_ms": _distribution(2.0, 1.8, 2.5, 3.0),
        "request_latency": _distribution(0.5, 0.4, 0.6, 0.7),
        "requests_per_second": _distribution(0.1, 0.1, 0.1, 0.1),
        "prompt_tokens_per_second": _distribution(100.0, 90.0, 120.0, 130.0),
        "output_tokens_per_second": _distribution(20.0, 18.0, 24.0, 26.0),
        "tokens_per_second": _distribution(120.0, 100.0, 140.0, 150.0),
        "prompt_token_count": _distribution(128.0, 128.0, 128.0, 128.0),
    }
    if goodput is not None:
        metrics["request_goodput"] = _distribution(goodput, goodput, goodput, goodput)
    return {
        "config": {
            "strategy": {"max_concurrency": concurrency, "streams": concurrency},
            "backend": {"target": "http://127.0.0.1:8000", "model": "mock"},
        },
        "metrics": metrics,
        "duration": duration,
        "warmup_duration": 1.0,
        "cooldown_duration": 0.5,
        "scheduler_metrics": {"start_time": 0.0, "measure_end_time": duration},
        "requests": {"successful": requests or []},
    }


def _write_run_folder(tmp_path: Path) -> Path:
    root = tmp_path / "runs"
    folder = root / "qwen3-8-fp8" / "2xB300" / "vllm-openai-v0.8.1" / "perf" / "2026_02_23_12_53"
    folder.mkdir(parents=True)
    (folder / database.DATASETS_FILE_NAME).write_text(
        yaml.safe_dump(
            {
                "datasets": {
                    "perf": {
                        "graded": False,
                        "is_run_by_default": True,
                        "dataset_config": {
                            "conversations": 2,
                            "turns": 1,
                            "prompt_tokens": 8,
                            "output_tokens": 4,
                        },
                    }
                }
            },
            sort_keys=False,
        ),
        encoding="utf-8",
    )
    (folder / GUIDELLM_SETTINGS_FILE_NAME).write_text("spec:\n  seed: 42\n", encoding="utf-8")
    (folder / database.SYSTEM_METADATA_FILE_NAME).write_text(
        yaml.safe_dump(
            _metadata().model_dump(mode="json", exclude_none=True),
            sort_keys=False,
            allow_unicode=True,
        ),
        encoding="utf-8",
    )
    (folder / database.BENCHMARKS_FILE_NAME).write_text(
        json.dumps({"benchmarks": [_benchmark()]}),
        encoding="utf-8",
    )
    return folder


def test_metric_record_has_exactly_24_fields() -> None:
    assert len(dataclasses.fields(MetricRecord)) == 24


def test_parse_run_folder_date_accepts_storage_leaf_and_sequence() -> None:
    assert parse_run_folder_date("2026_02_23_12_53") == date(2026, 2, 23)
    assert parse_run_folder_date("2026_02_23_12_53_45_123456") == date(2026, 2, 23)
    assert parse_run_folder_date("2026_02_23_12_53_45_123456_0001") == date(2026, 2, 23)
    assert parse_run_folder_date("2026_02_23_12_53_cache-off") == date(2026, 2, 23)
    assert parse_run_folder_date("2026_02_23_12_53_45_spec-3") == date(2026, 2, 23)


def test_parse_run_folder_date_rejects_invalid_names() -> None:
    for name in (
        "2026_02_23",
        "2026_13_23_12_53",
        "2026_02_23_25_00",
        "2026_02_23_12_53_60_spec",
        "2026_02_23_12_53_spec_3",
        "2026_02_23_12_53_45_-spec",
        "run",
    ):
        with pytest.raises(ValueError, match="dossier de run invalide"):
            parse_run_folder_date(name)


def test_stringify_mapping_keys_is_recursive_and_non_mutating() -> None:
    source: dict[Any, Any] = {2: {"b": 1, 1: [{"3": 4}]}}
    result = _stringify_mapping_keys(source)
    assert result == {"2": {"b": 1, "1": [{"3": 4}]}}
    assert list(source) == [2]


def test_canonical_json_sorts_keys_and_stringifies_them() -> None:
    result = _canonical_json_of({2: {"b": 1, "a": 2}, 1: [3]})
    assert list(result) == ["1", "2"]
    assert result["2"] == {"a": 2, "b": 1}
    assert json.dumps(result, sort_keys=True) == '{"1": [3], "2": {"a": 2, "b": 1}}'


def test_dataset_shape_of_current_dataset_is_nested_and_deterministic() -> None:
    shape = dataset_shape_of(_dataset())
    assert shape["kind"] == "synthetic_text"
    assert shape["dataset_config"] == {
        "conversations": 2,
        "output_tokens": 4,
        "prompt_tokens": 8,
        "turns": 1,
    }
    assert shape["graded"] is False
    assert shape["is_run_by_default"] is True
    assert shape["request_format"] == "chat"
    assert shape["unique_prompt_prefix"] is False


def test_dataset_shape_of_folds_vintage_wrapper() -> None:
    shape = dataset_shape_of(
        {
            "requests": {
                "kind": "synthetic_text",
                "prompt_tokens": 128,
                "output_tokens": 32,
                "turns": 2,
                "samples": 9,
            }
        }
    )
    assert "requests" not in shape
    assert shape["kind"] == "synthetic_text"
    assert shape["dataset_config"] == {
        "conversations": 5,
        "output_tokens": 32,
        "prompt_tokens": 128,
        "turns": 2,
    }


def test_dataset_shape_of_folds_file_dataset() -> None:
    shape = dataset_shape_of(
        {
            "kind": "json_file",
            "conversations": 300,
            "turns": 3,
            "expected_sha256": "a" * 64,
            "prompt_tokens": 380000,
            "output_tokens": 64,
        }
    )
    assert shape["kind"] == "json_file"
    assert shape["file_dataset"]["conversations"] == 300
    assert shape["file_dataset"]["expected_sha256"] == "a" * 64
    assert "dataset_config" not in shape


def test_dataset_shape_of_normalizes_legacy_kinds_and_drops_paths() -> None:
    for legacy_kind in ("file", "json", "JSON_FILE"):
        shape = dataset_shape_of(
            {
                "kind": legacy_kind,
                "path": "/private/secret.jsonl",
                "conversations": 3,
                "turns": 1,
                "expected_sha256": "b" * 64,
                "prompt_tokens": 100,
                "output_tokens": 10,
            }
        )
        assert shape["kind"] == "json_file"
        assert "path" not in shape

    synthetic = dataset_shape_of(
        {
            "kind": "synthetic",
            "dataset_config": {
                "conversations": 2,
                "turns": 1,
                "prompt_tokens": 8,
                "output_tokens": 4,
                "prefix_buckets": None,
            },
        }
    )
    assert synthetic["kind"] == "synthetic_text"
    assert "prefix_buckets" not in synthetic["dataset_config"]


def test_dataset_shape_of_makes_kind_match_the_retained_section() -> None:
    shape = dataset_shape_of(
        {
            "kind": "synthetic_text",
            "dataset_config": {
                "conversations": 2,
                "turns": 1,
                "prompt_tokens": 8,
                "output_tokens": 4,
            },
            "file_dataset": {
                "conversations": 3,
                "turns": 1,
                "expected_sha256": "a" * 64,
                "prompt_tokens": 100,
                "output_tokens": 10,
            },
        }
    )
    assert shape["kind"] == "json_file"
    assert "dataset_config" not in shape


def test_canonical_json_rejects_non_finite_numbers() -> None:
    with pytest.raises(ValueError):
        _canonical_json_of({"value": math.nan})
    with pytest.raises(ValueError):
        _canonical_json_of({"value": math.inf})


def test_cell_write_key_canonicalizes_a_json_string() -> None:
    record = ExperimentRecord(
        model_name="m",
        gpu_type="B300",
        num_gpus=2,
        max_system_replicas=1,
        runtime_version="vllm-openai-v0.8.1",
        dataset="perf",
        benchmark_tool=BENCHMARK_TOOL,
        run_date=date(2026, 2, 23),
        system_config={},
        dataset_config={},
        metrics=(),
        engine_setting_conflicts={},
    )
    first = _CellWriteKey.of(record, '{"b": 2, "a": 1}')
    second = _CellWriteKey.of(record, '{"a": 1, "b": 2}')
    assert first.runtime_config == second.runtime_config
    assert first.lock_key == second.lock_key


def test_fold_samples_into_conversations_rounds_up() -> None:
    shape = {"dataset_config": {"turns": 3, "samples": 10, "prompt_tokens": 8}}
    folded = _fold_samples_into_conversations(shape)
    assert folded["dataset_config"]["conversations"] == 4
    assert "samples" not in folded["dataset_config"]


def test_fold_request_budgets_merges_and_sorts_levels() -> None:
    shape = {
        "max_requests": {"4": 7, "2": 5},
        "requests_per_concurrency": {"8": 9},
    }
    folded = _fold_request_budgets(shape)
    assert folded["guidellm_overrides"]["requests_per_concurrency"] == {
        "2": 5,
        "4": 7,
        "8": 9,
    }
    assert "max_requests" not in folded


def test_fold_request_budgets_accepts_scalar_and_list() -> None:
    scalar = _fold_request_budgets({"max_requests": 6})
    assert scalar["guidellm_overrides"]["requests_per_concurrency"] == {"1": 6}
    listed = _fold_request_budgets({"request_budgets": [{"concurrency": 2, "requests": 5}]})
    assert listed["guidellm_overrides"]["requests_per_concurrency"] == {"2": 5}


def test_fold_max_seconds_accepts_mapping_and_scalar() -> None:
    mapping = _fold_max_seconds({"max_duration": {"seconds": 120}})
    assert mapping["guidellm_overrides"]["max_seconds"] == 120.0
    scalar = _fold_max_seconds({"max_seconds": 360})
    assert scalar["guidellm_overrides"]["max_seconds"] == 360.0


def test_fold_legacy_override_merges_old_table() -> None:
    shape = _fold_legacy_override({"overrides": {"max_tokens": 64, "seed": 7}})
    assert shape["guidellm_overrides"] == {"max_tokens": 64, "seed": 7}
    assert "overrides" not in shape


def test_fold_legacy_override_keeps_current_values() -> None:
    shape = _fold_legacy_override(
        {
            "guidellm_overrides": {"max_tokens": 8},
            "overrides": {"max_tokens": 64, "seed": 7},
        }
    )

    assert shape["guidellm_overrides"] == {"max_tokens": 8, "seed": 7}


def test_legacy_fold_runs_before_duration_normalization() -> None:
    shape = _fold_legacy_override(
        {
            "max_duration": {"seconds": 120},
            "overrides": {"max_seconds": 360},
        }
    )
    shape = _fold_max_seconds(shape)

    assert shape["guidellm_overrides"]["max_seconds"] == 120.0


def test_strip_harness_phase_overrides_keeps_shape_budgets() -> None:
    shape = {
        "guidellm_overrides": {
            "warmup": 0.1,
            "cooldown": 0.2,
            "sample_requests": 900,
            "max_seconds": 360.0,
            "max_tokens": 64,
        }
    }
    stripped = _strip_harness_phase_overrides(shape)
    assert stripped["guidellm_overrides"] == {"max_seconds": 360.0, "max_tokens": 64}


def test_shape_helpers_are_exported_and_old_wrapper_keys_recognized() -> None:
    assert _is_vintage_wrapper_key("Data")
    assert _is_vintage_wrapper_key("requests")
    assert not _is_vintage_wrapper_key("dataset_config")
    merged = _shape_without_vintage_wrappers(
        {"data": {"kind": "synthetic_text"}, "requests": {"prompt_tokens": 8}}
    )
    assert merged == {"kind": "synthetic_text", "prompt_tokens": 8}
    folded = _fold_top_level_entry({"kind": "synthetic_text", "prompt_tokens": 8})
    assert folded["dataset_config"] == {"prompt_tokens": 8}


def test_parse_benchmarks_report_accepts_fixture_path_and_folder(tmp_path: Path) -> None:
    from_path = parse_benchmarks_report(FIXTURE)
    assert len(from_path) == 2
    folder = tmp_path / "run"
    folder.mkdir()
    (folder / database.BENCHMARKS_FILE_NAME).write_text(
        FIXTURE.read_text(encoding="utf-8"), encoding="utf-8"
    )
    assert len(parse_benchmarks_report(folder)) == 2
    assert parse_benchmarks_report(SimpleNamespace(benchmarks=from_path)) == from_path


def test_parse_benchmarks_report_accepts_single_benchmark_mapping() -> None:
    benchmark = _benchmark()
    assert parse_benchmarks_report(benchmark) == [benchmark]


def test_build_metric_records_extracts_061_fixture_exactly() -> None:
    records = build_metric_records(parse_benchmarks_report(FIXTURE))
    assert [record.concurrency for record in records] == [1, 2]
    first = records[0]
    assert first.ttft_ms == {
        "mean": pytest.approx(49.999999999954525),
        "p50": pytest.approx(49.999999999954525),
        "p95": pytest.approx(49.999999999954525),
        "p99": pytest.approx(49.999999999954525),
    }
    assert first.itl_ms["mean"] == pytest.approx(12.903225806454547)
    assert first.request_latency_ms == {
        "mean": 500.0,
        "p50": 500.0,
        "p95": 500.0,
        "p99": 500.0,
    }
    assert first.requests_per_second == pytest.approx(0.09375)
    assert first.input_tokens_per_sec == 0.0
    assert first.output_tokens_per_sec == pytest.approx(4.800000000000001)
    assert first.total_tokens_per_sec == pytest.approx(4.705882352941156)
    assert first.successful_requests == 3
    assert first.errored_requests == 0
    assert first.incomplete_requests == 0
    assert first.duration_s == 32.0
    assert first.prefill_tok_s_p50 == 0.0
    assert first.prefill_tok_s_p95 == 0.0
    assert first.output_tok_s_p50 == pytest.approx(3.2)
    assert first.output_tok_s_p95 == pytest.approx(6.4)
    assert first.total_tok_s_p50 == 0.0
    assert first.total_tok_s_p95 == pytest.approx(6.4)
    assert first.output_tok_s_per_user_p50 == pytest.approx(3.2)
    assert first.output_tok_s_per_user_p95 == pytest.approx(6.4)
    assert first.prompt_tokens_mean == 0.0


def test_build_metric_records_keeps_zeroes_and_legacy_total_fallback() -> None:
    benchmark = _benchmark()
    benchmark["metrics"]["tokens_per_second"] = _distribution(0.0, 0.0, 0.0, 0.0)
    benchmark["metrics"]["total_tokens_per_second"] = _distribution(7.0, 6.0, 8.0, 9.0)
    record = build_metric_records([benchmark])[0]
    assert record.total_tokens_per_sec == 0.0
    assert record.total_tok_s_p50 == 0.0


def test_build_metric_records_uses_legacy_total_percentiles() -> None:
    benchmark = _benchmark()
    benchmark["metrics"].pop("tokens_per_second")
    benchmark["metrics"]["total_tokens_per_second"] = _distribution(7.0, 6.0, 8.0, 9.0)
    record = build_metric_records([benchmark])[0]
    assert record.total_tokens_per_sec == 7.0
    assert record.total_tok_s_p50 == 6.0
    assert record.total_tok_s_p95 == 8.0


def test_build_metric_records_rejects_duplicate_concurrency() -> None:
    with pytest.raises(ValueError, match="concurrence dupliquée"):
        build_metric_records([_benchmark(4), _benchmark(4)])


def test_build_metric_records_requires_metrics() -> None:
    with pytest.raises(ValueError, match="ne porte pas de métriques"):
        build_metric_records([{"config": {"strategy": {"max_concurrency": 1}}}])


def test_concurrency_falls_back_to_streams_and_profile() -> None:
    assert database._concurrency_of({"strategy": {"streams": 2}}) == 2
    assert database._concurrency_of({"strategy": {"streams": [4]}}) == 4
    assert database._concurrency_of({"profile": {"streams": [8]}}) == 8
    with pytest.raises(ValueError, match="concurrence"):
        database._concurrency_of({})


def test_counts_fall_back_to_distribution_count() -> None:
    assert database._counts_of({"time_to_first_token_ms": {"successful": {"count": 7}}}) == (
        7,
        0,
        0,
    )


def test_duration_fallback_uses_the_measured_window() -> None:
    scheduler_only = {
        "scheduler_metrics": {
            "start_time": 0.0,
            "measure_start_time": 10.0,
            "measure_end_time": 30.0,
        }
    }
    assert database._duration_of(scheduler_only) == 20.0
    measured = {"scheduler_metrics": {"measure_start_time": 10.0, "measure_end_time": 30.0}}
    assert database._duration_of(measured) == 20.0


def test_request_span_and_rate_use_top_level_timings() -> None:
    stats = {"request_start_time": 1000.5, "request_end_time": 1001.0, "output_tokens": 32}
    assert _request_span_seconds(stats) == 0.5
    assert _request_rate(stats) == 64.0


def test_request_span_falls_back_to_latency_and_nested_timings() -> None:
    assert _request_span_seconds({"request_latency": 0.25}) == 0.25
    nested = {
        "info": {
            "timings": {"request_start": 2.0, "request_end": 3.0},
            "started_at": 2.0,
            "completed_at": 3.0,
        }
    }
    assert _request_span_seconds(nested) == 1.0
    assert _request_rate({"request_start_time": 1.0, "request_end_time": 1.0}) is None


def test_request_rate_uses_output_metrics_fallback() -> None:
    stats = {
        "request_start_time": 1.0,
        "request_end_time": 3.0,
        "output_metrics": {"total_tokens": 10},
    }
    assert _request_rate(stats) == 5.0


def test_per_user_percentiles_prefer_the_aggregate_distribution() -> None:
    sampled = [{"request_start_time": 0.0, "request_end_time": 1.0, "output_tokens": 10}]
    benchmark = _benchmark(requests=sampled)

    p50, p95 = database._per_user_percentiles(benchmark)

    assert p50 == 18.0
    assert p95 == 24.0


def test_per_user_percentiles_ignore_a_too_small_trace_sample() -> None:
    requests = [
        {"request_start_time": 0.0, "request_end_time": 1.0, "output_tokens": 10},
        {"request_start_time": 0.0, "request_end_time": 1.0, "output_tokens": 20},
        {"request_start_time": 0.0, "request_end_time": 1.0, "output_tokens": 30},
    ]

    assert database._per_user_percentiles({"requests": {"successful": requests}}) == (None, None)


def test_per_user_percentiles_fall_back_when_traces_are_sufficient() -> None:
    requests = [
        {"request_start_time": 0.0, "request_end_time": 1.0, "output_tokens": index}
        for index in range(1, 21)
    ]

    p50, p95 = database._per_user_percentiles({"requests": {"successful": requests}})

    assert p50 == 10.0
    assert p95 == 19.0


def test_slim_graded_raw_results_drops_content_and_keeps_evidence() -> None:
    benchmark = _benchmark(
        requests=[
            {
                "request_id": "r1",
                "output_tokens": 32,
                "request_args": '{"body": {"messages": [{"role": "user", "content": "SENTINEL"}]}}',
                "output": "SENTINEL ANSWER",
                "reasoning_output": "SENTINEL REASONING",
                "tool_calls": [{"function": {"name": "f", "arguments": "SENTINEL TOOL"}}],
                "info": {"conversation_id": "c1", "turn_index": 0, "status": "completed"},
            }
        ]
    )
    benchmark["config"]["environment"] = {"metadata": {"SENTINEL": "env"}}
    full = json.dumps(benchmark)
    slim = _slim_graded_raw_results(benchmark)
    text = json.dumps(slim)
    assert len(text) < len(full)
    assert "request_args" not in text
    assert "SENTINEL ANSWER" not in text
    assert "SENTINEL" not in text
    assert slim["requests"]["successful"][0]["request_id"] == "r1"
    assert slim["requests"]["successful"][0]["info"]["turn_index"] == 0
    assert slim["prompt_tokens_mean"] == 128.0
    assert "config" not in slim


def test_build_experiment_record_scrubs_private_nested_payloads() -> None:
    sentinel = "SENTINEL-PRIVATE"
    metadata = _metadata(
        target=f"http://{sentinel}:8000",
        request_body_amendments={"headers": {"Authorization": f"Bearer {sentinel}"}},
        extra_args={"max-model-len": 8192, "api-key": sentinel},
    )
    benchmark = _benchmark(
        requests=[
            {
                "request_id": "r1",
                "request_args": json.dumps({"body": {"messages": [{"content": sentinel}]}}),
                "output": sentinel,
                "reasoning_output": sentinel,
                "tool_calls": [{"function": {"name": "f", "arguments": sentinel}}],
                "info": {"error": sentinel},
                "request_start_time": 0.0,
                "request_end_time": 1.0,
                "output_tokens": 4,
            }
        ]
    )
    benchmark["config"]["backend"]["target"] = f"http://{sentinel}:8000"
    benchmark["config"]["environment"] = {"metadata": {"note": sentinel}}
    selected = SelectedRun(
        model="qwen3-8-fp8",
        hardware="2xB300",
        runtime="vllm-openai-v0.8.1",
        dataset="perf",
        run_date=date(2026, 2, 23),
        folder=Path("/private/run"),
    )
    record = build_experiment_record(
        selected, metadata, _dataset(), [benchmark], postgres_metrics_layout="typed"
    )
    assert sentinel not in json.dumps(record.metrics[0].raw_results)
    assert sentinel not in json.dumps(record.system_config)
    assert record.system_config["extra_args"]["max-model-len"] == 8192
    assert "api-key" not in record.system_config["extra_args"]
    assert "Authorization" not in record.system_config.get("request_body_amendments", {}).get(
        "headers", {}
    )


def test_build_experiment_record_uses_recorded_name_and_metadata_hardware() -> None:
    selected = SelectedRun(
        model="path-model",
        hardware="8xH100",
        runtime="path-runtime",
        dataset="perf",
        run_date=date(2026, 2, 23),
        folder=Path("/private/run"),
    )
    record = build_experiment_record(
        selected,
        _metadata(),
        _dataset(),
        [_benchmark(8, goodput=1.5)],
        postgres_metrics_layout="typed",
    )
    assert record.model_name == "qwen3-8-fp8"
    assert record.gpu_type == "B300"
    assert record.num_gpus == 2
    assert record.max_system_replicas == 1
    assert record.runtime_version == "vllm-openai-v0.8.1"
    assert record.dataset == "perf"
    assert record.benchmark_tool == BENCHMARK_TOOL == "guidellm"
    assert record.run_date == date(2026, 2, 23)
    assert len(record.metrics) == 1
    assert "goodput" not in record.metrics[0].raw_results
    assert "prompt_tokens_mean" not in record.metrics[0].raw_results


def test_build_experiment_record_slims_graded_raw_results() -> None:
    graded = Dataset.model_validate(
        {
            "graded": True,
            "is_run_by_default": True,
            "file_dataset": {
                "conversations": 1,
                "turns": 3,
                "expected_sha256": "a" * 64,
                "prompt_tokens": 1000,
                "output_tokens": 64,
            },
        }
    )
    benchmark = _benchmark(
        requests=[
            {
                "request_id": "r1",
                "request_args": "SENTINEL ARGS",
                "output": "SENTINEL OUTPUT",
                "info": {"turn_index": 0},
                "output_tokens": 1,
            }
        ]
    )
    record = build_experiment_record(
        SelectedRun("m", "h", "r", "eval", date(2026, 2, 23), Path("/run")),
        _metadata(),
        graded,
        [benchmark],
        postgres_metrics_layout="typed",
    )
    assert "SENTINEL" not in json.dumps(record.metrics[0].raw_results)
    assert record.metrics[0].raw_results["requests"]["successful"][0]["request_id"] == "r1"


def test_build_experiment_record_from_run_folder_selects_dataset_by_segment(
    tmp_path: Path,
) -> None:
    folder = _write_run_folder(tmp_path)
    record = build_experiment_record_from_run_folder(folder, postgres_metrics_layout="typed")
    assert record.dataset == "perf"
    assert record.model_name == "qwen3-8-fp8"
    assert record.gpu_type == "B300"
    assert record.run_date == date(2026, 2, 23)
    assert record.dataset_config["dataset_config"]["prompt_tokens"] == 8
    assert len(record.metrics) == 1


def test_build_experiment_record_from_benchmarks_path(tmp_path: Path) -> None:
    folder = _write_run_folder(tmp_path)
    record = build_experiment_record_from_run_folder(
        folder / database.BENCHMARKS_FILE_NAME, postgres_metrics_layout="typed"
    )
    assert record.dataset == "perf"


@pytest.mark.parametrize(
    "changed",
    [
        {"overwrite_served_model_name": "other-model"},
        {"runtime_version": "other-runtime"},
        {"num_gpus": 4},
        {"max_system_replicas": 2},
        {"gpu_type": "B200"},
    ],
)
def test_folder_rejects_mismatched_run_metadata(tmp_path: Path, changed: dict[str, object]) -> None:
    folder = _write_run_folder(tmp_path)
    (folder / database.SYSTEM_METADATA_FILE_NAME).write_text(
        yaml.safe_dump(_metadata(**changed).model_dump(mode="json"))
    )
    with pytest.raises(ValueError, match="disagrees with system metadata"):
        build_experiment_record_from_run_folder(folder, postgres_metrics_layout="typed")


def _generation_run(tmp_path: Path) -> Path:
    folder = _write_run_folder(tmp_path)
    levels = [_benchmark(4), _benchmark(8)]
    for level in levels:
        level["scheduler_metrics"] = {"request_start_time": 10, "request_end_time": 20}
    report = {"metadata": {"guidellm_version": "0.8.1"}, "benchmarks": levels}
    (folder / database.BENCHMARKS_FILE_NAME).write_text(json.dumps(report))
    return folder


def test_folder_checks_native_ancestry_before_legacy_gpu_rename(tmp_path: Path) -> None:
    folder = _generation_run(tmp_path)
    metadata = _metadata(gpu_type="BLACKWELL", max_system_replicas=3)
    (folder / database.SYSTEM_METADATA_FILE_NAME).write_text(
        yaml.safe_dump(metadata.model_dump(mode="json"))
    )
    hardware = folder.parents[2].rename(folder.parents[2].with_name("3x2BLACKWELL"))
    run = hardware / metadata.runtime_version / "perf" / folder.name
    run = run.rename(run.with_name("2026_02_23_12_53_45_spec-3"))
    record = build_experiment_record_from_run_folder(run)
    assert record.gpu_type == record.system_config["gpu_type"] == "B300"
    assert (record.num_gpus, record.max_system_replicas) == (2, 3)
    assert record.benchmark_tool == "guidellm-0.8.1"


def test_folder_and_extractor_load_only_matching_telemetry(tmp_path: Path) -> None:
    folder = _generation_run(tmp_path)
    path = folder / database.BENCHMARKS_FILE_NAME
    (folder / database.SERVER_TELEMETRY_SIDECAR_FILENAME).write_text(
        '{"4":{"spec_decode_mean_acceptance_length":2.5,"prefix_cache_hit_rate":0}}'
    )
    record = build_experiment_record_from_run_folder(path)
    levels = database.build_generation_records(path)
    assert tuple(levels) == record.metrics
    first, second = [database._generation_metrics_document(m.generation_metrics) for m in levels]
    assert first["spec_decode_mean_acceptance_length"] == 2.5
    assert first["prefix_cache_hit_rate"] == 0
    assert "spec_decode_mean_acceptance_length" not in second
    assert "prefix_cache_hit_rate" not in second
    empty = database.build_generation_records(folder, server_telemetry={})
    assert empty[0].generation_metrics.prefix_cache_hit_rate is None
    supplied = {8: database.LevelServerTelemetry(prefix_cache_hit_rate=0.75)}
    explicit = database.build_generation_records(folder, server_telemetry=supplied)
    assert explicit[0].generation_metrics.prefix_cache_hit_rate is None
    assert explicit[1].generation_metrics.prefix_cache_hit_rate == 0.75
    with pytest.raises(ValueError, match="requires the generation v7"):
        build_experiment_record_from_run_folder(folder, postgres_metrics_layout="typed")


@pytest.mark.parametrize(
    "raw",
    [
        "{broken",
        '{"4":{"unexpected":"SENTINEL"}}',
        '{"4":{"prefix_cache_hit_rate":1.1}}',
        '{"4":{"prefix_cache_hit_rate":true}}',
        '{"0":{}}',
        '{"04":{}}',
        '{"4":{}, "4":{}}',
        '{"4":{"prefix_cache_hit_rate":1, "prefix_cache_hit_rate":0}}',
    ],
)
def test_invalid_telemetry_rejected_without_exposing_sidecar(tmp_path: Path, raw: str) -> None:
    folder = _generation_run(tmp_path)
    (folder / database.SERVER_TELEMETRY_SIDECAR_FILENAME).write_text(raw)
    with pytest.raises(ValueError, match="Invalid server telemetry sidecar") as exc:
        build_experiment_record_from_run_folder(folder)
    assert "SENTINEL" not in str(exc.value)
    assert exc.value.__suppress_context__


def test_telemetry_rejects_stale_or_ambiguous_levels(tmp_path: Path) -> None:
    folder = _generation_run(tmp_path)
    (folder / database.SERVER_TELEMETRY_SIDECAR_FILENAME).write_text(
        '{"4":{"prefix_cache_hit_rate":0.1},"16":{"prefix_cache_hit_rate":0.6}}'
    )
    with pytest.raises(ValueError, match="absent from the report"):
        build_experiment_record_from_run_folder(folder)
    with pytest.raises(ValueError, match="Invalid server telemetry"):
        database.build_generation_records(
            folder, server_telemetry={True: database.LevelServerTelemetry(1.0)}
        )


def test_build_experiment_record_from_run_folder_rejects_unknown_dataset(
    tmp_path: Path,
) -> None:
    folder = _write_run_folder(tmp_path)
    (folder / database.DATASETS_FILE_NAME).write_text(
        "datasets:\n  other:\n    graded: false\n    is_run_by_default: false\n"
        "    dataset_config:\n"
        "      conversations: 1\n      turns: 1\n      prompt_tokens: 8\n"
        "      output_tokens: 4\n",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="absent du registre"):
        build_experiment_record_from_run_folder(folder)


def test_select_run_nodes_ignores_concurrency_directories(tmp_path: Path) -> None:
    folder = _write_run_folder(tmp_path)
    level = folder / "concurrency-4"
    level.mkdir()
    (level / database.BENCHMARKS_FILE_NAME).write_text("{}", encoding="utf-8")
    selected = select_run_nodes(tmp_path / "runs")
    assert [run.folder for run in selected] == [folder.resolve()]
    assert selected[0].dataset == "perf"
    assert selected[0].run_date == date(2026, 2, 23)


def test_assert_database_readable_preflights_schema(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    executed: list[str] = []
    usable_index = True

    class _Cursor:
        def __enter__(self) -> _Cursor:
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def execute(self, sql: str) -> None:
            executed.append(sql)

        def fetchone(self) -> tuple[int] | None:
            if executed[-1] == database._EXPERIMENT_ARBITER_PROBE_SQL and usable_index:
                return (1,)
            return None

    class _Connection:
        def __enter__(self) -> _Connection:
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def cursor(self) -> _Cursor:
            return _Cursor()

    monkeypatch.setattr(database, "get_postgres_connection", lambda settings: _Connection())
    assert_database_readable(_typed_settings())
    assert executed == [
        METRICS_LAYOUT_SQL,
        database._TYPED_EXPERIMENT_WRITE_PROBE_SQL,
        METRICS_SELECT_SQL + " LIMIT 0",
        database._EXPERIMENT_ARBITER_PROBE_SQL,
    ]
    assert "updated_at" in executed[1]
    assert "runtime_config" in executed[1]
    assert all(query.startswith("SELECT") for query in executed)
    usable_index = False
    with pytest.raises(UnsupportedMetricsSchema, match="seven identity columns"):
        assert_database_readable(_typed_settings())


def test_assert_database_readable_hides_connection_secrets(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _fail(settings: ProjectSettings) -> object:
        raise RuntimeError("host=secret.internal password=secret")

    monkeypatch.setattr(database, "get_postgres_connection", _fail)
    with pytest.raises(RuntimeError) as excinfo:
        assert_database_readable(_typed_settings())
    assert "secret.internal" not in str(excinfo.value)


def test_assert_database_readable_keeps_empty_dsn_value_error() -> None:
    with pytest.raises(ValueError, match="POSTGRES_DSN"):
        assert_database_readable(ProjectSettings(postgres_dsn=""))


def test_cell_write_key_is_hashable_and_canonical() -> None:
    record = ExperimentRecord(
        model_name="qwen3-8-fp8",
        gpu_type="B300",
        num_gpus=2,
        max_system_replicas=1,
        runtime_version="vllm-openai-v0.8.1",
        dataset="perf",
        benchmark_tool="guidellm",
        run_date=date(2026, 2, 23),
        system_config={},
        dataset_config={},
        metrics=(),
    )
    key = _CellWriteKey.of(record, {"b": 1, "a": 2})
    assert key.runtime_config == '{"a":2,"b":1}'
    assert key.as_params()[-1] == '{"a":2,"b":1}'
    assert key.runtime_config_mapping == {"a": 2, "b": 1}
    assert "qwen3-8-fp8" in key.label()
    assert hash(key) == hash(_CellWriteKey.of(record, {"a": 2, "b": 1}))


def test_sql_constants_have_expected_placeholder_counts() -> None:
    assert INSERT_METRIC_SQL.count("%s") == 26
    assert DELETE_METRICS_SQL.count("%s") == 1
    assert FIND_EXISTING_SYSTEM_CONFIG_SQL.count("%s") == 7
    assert FIND_EXISTING_METRIC_CONCURRENCIES_SQL.count("%s") == 7
    assert UPSERT_EXPERIMENT_SQL.count("%s") == 11
    assert "ON CONFLICT" in UPSERT_EXPERIMENT_SQL


class _FakeCursor:
    """Curseur de test qui rejoue des réponses et capture les paramètres."""

    def __init__(self, responses: list[object | None]) -> None:
        self.responses = list(responses)
        self.executed: list[tuple[str, object]] = []
        self._last: object | None = None

    def execute(self, sql: str, params: object = None) -> None:
        self.executed.append((sql, params))
        if sql == METRICS_LAYOUT_SQL:
            self._last = None
        else:
            self._last = self.responses.pop(0) if self.responses else None

    def fetchone(self) -> object | None:
        return self._last


class _FakeConnection:
    """Connexion de test avec un seul curseur partagé."""

    def __init__(self, responses: list[object | None]) -> None:
        self.cursor_instance = _FakeCursor(responses)
        self.commits = 0
        self.rollbacks = 0
        self.closed = 0

    def cursor(self) -> _FakeCursor:
        return self.cursor_instance

    def commit(self) -> None:
        self.commits += 1

    def rollback(self) -> None:
        self.rollbacks += 1

    def close(self) -> None:
        self.closed += 1


def _write_folder_with_record(
    tmp_path: Path,
) -> tuple[Path, ExperimentRecord]:
    folder = _write_run_folder(tmp_path)
    return folder, build_experiment_record_from_run_folder(folder, postgres_metrics_layout="typed")


def test_write_results_to_database_upserts_and_replaces_metrics(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    folder, record = _write_folder_with_record(tmp_path)
    connection = _FakeConnection(
        [None, None, ("experiment-id",), None] + [None] * len(record.metrics)
    )
    monkeypatch.setattr(database, "get_postgres_connection", lambda settings: connection)

    write_results_to_database(folder, _typed_settings())

    statements = [sql for sql, _ in connection.cursor_instance.executed]
    assert statements.pop(0) == METRICS_LAYOUT_SQL
    assert statements[0] == database.ACQUIRE_CELL_LOCK_SQL
    assert statements[1] == FIND_EXISTING_SYSTEM_CONFIG_SQL
    assert statements[2] == UPSERT_EXPERIMENT_SQL
    assert statements[3] == DELETE_METRICS_SQL
    assert statements.count(INSERT_METRIC_SQL) == len(record.metrics)
    assert connection.commits == 1
    assert connection.closed == 1


def test_write_records_accepts_a_single_record(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, record = _write_folder_with_record(tmp_path)
    connection = _FakeConnection([None, None, ("experiment-id",), None])
    monkeypatch.setattr(database, "get_postgres_connection", lambda settings: connection)

    write_records(record, _typed_settings())

    assert connection.commits == 1
    assert connection.cursor_instance.executed[3][0] == UPSERT_EXPERIMENT_SQL


def test_write_records_refuses_empty_metrics_before_connecting(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, record = _write_folder_with_record(tmp_path)
    empty = dataclasses.replace(record, metrics=())

    def _unexpected(settings: ProjectSettings) -> object:
        raise AssertionError("la connexion ne doit pas être ouverte")

    monkeypatch.setattr(database, "get_postgres_connection", _unexpected)
    with pytest.raises(ValueError, match="sans métrique"):
        write_records(empty, _typed_settings())


def test_replace_metric_rows_refuses_empty_before_delete() -> None:
    connection = _FakeConnection([])

    with pytest.raises(ValueError, match="sans métrique"):
        database._replace_metric_rows(connection, "experiment-id", [])

    assert connection.cursor_instance.executed == []


def test_projection_keeps_numeric_aggregates_and_drops_other_shapes() -> None:
    projected = _slim_graded_raw_results(
        {
            "duration": {"secret": "SENTINEL"},
            "warmup_duration": "1.5",
            "cooldown_duration": True,
            "goodput": {"secret": "SENTINEL"},
            "metrics": {
                "request_goodput": {"successful": {"mean": "7.25"}},
                "prompt_token_count": {"successful": {"mean": "128"}},
            },
        }
    )

    assert "duration" not in projected
    assert "cooldown_duration" not in projected
    assert projected["goodput"] == 7.25
    assert _goodput_of(projected) == 7.25
    assert projected["warmup_duration"] == 1.5
    assert projected["prompt_tokens_mean"] == 128.0
    assert projected["metrics"] == {
        "request_goodput": {"successful": {"mean": 7.25}},
        "prompt_token_count": {"successful": {"mean": 128.0}},
    }
    assert "SENTINEL" not in json.dumps(projected)


def test_projection_replaces_null_aggregates_but_keeps_explicit_zero() -> None:
    replaced = _slim_graded_raw_results(
        {
            "goodput": None,
            "prompt_tokens_mean": None,
            "metrics": {
                "request_goodput": {"successful": {"mean": "7.25"}},
                "prompt_token_count": {"successful": {"mean": "128"}},
            },
        }
    )
    kept = _slim_graded_raw_results(
        {
            "goodput": 0.0,
            "prompt_tokens_mean": 0,
            "metrics": {
                "request_goodput": {"successful": {"mean": "7.25"}},
                "prompt_token_count": {"successful": {"mean": "128"}},
            },
        }
    )

    assert replaced["goodput"] == 7.25
    assert replaced["prompt_tokens_mean"] == 128.0
    assert kept["goodput"] == 0.0
    assert kept["prompt_tokens_mean"] == 0


def test_write_records_projects_raw_results_from_direct_imports(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, record = _write_folder_with_record(tmp_path)
    sentinel = "SENTINEL-CONVERSATION"
    raw_results = {
        "note": sentinel,
        "prompt_tokens_mean": 128.0,
        "metrics": {
            "ttft": {"mean": 12.5},
            "note": sentinel,
        },
        "requests": {
            "successful": [
                {
                    "request_id": "r1",
                    "output_tokens": 3,
                    "messages": [{"content": sentinel}],
                    "info": {
                        "conversation_id": "c1",
                        "turn_index": 0,
                        "status": "completed",
                        "transcript": sentinel,
                    },
                }
            ]
        },
    }
    record = dataclasses.replace(
        record,
        metrics=(dataclasses.replace(record.metrics[0], raw_results=raw_results),),
    )
    connection = _FakeConnection([None, None, ("experiment-id",), None])
    monkeypatch.setattr(database, "get_postgres_connection", lambda settings: connection)

    write_records(record, _typed_settings())

    insert_params: list[Any] = [
        params for sql, params in connection.cursor_instance.executed if sql == INSERT_METRIC_SQL
    ]
    raw_candidates = [
        json.loads(value)
        for value in insert_params[0]
        if isinstance(value, str) and value.startswith("{")
    ]
    projected = next(item for item in raw_candidates if "requests" in item)
    raw_text = json.dumps(projected)
    assert sentinel not in raw_text
    assert projected["prompt_tokens_mean"] == 128.0
    assert projected["metrics"] == {"ttft": {"mean": 12.5}}
    entry = projected["requests"]["successful"][0]
    assert entry["request_id"] == "r1"
    assert entry["output_tokens"] == 3
    assert entry["info"] == {
        "conversation_id": "c1",
        "turn_index": 0,
        "status": "completed",
    }
    assert "note" not in projected


def test_write_records_is_idempotent_for_identical_cell(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    folder, record = _write_folder_with_record(tmp_path)
    existing_system = record.system_config
    existing_dataset = record.dataset_config
    existing_concurrencies = [metric.concurrency for metric in record.metrics]
    insert_responses = [None] * len(record.metrics)
    responses = [
        None,
        (existing_system,),
        (existing_dataset,),
        (existing_concurrencies,),
        ("experiment-id",),
        None,
        *insert_responses,
        None,
        (existing_system,),
        (existing_dataset,),
        (existing_concurrencies,),
        ("experiment-id",),
        None,
        *insert_responses,
    ]
    connection = _FakeConnection(responses)
    monkeypatch.setattr(database, "get_postgres_connection", lambda settings: connection)

    write_results_to_database(folder, _typed_settings())
    write_results_to_database(folder, _typed_settings())

    upserts = [
        sql for sql, _ in connection.cursor_instance.executed if sql == UPSERT_EXPERIMENT_SQL
    ]
    assert len(upserts) == 2
    assert connection.commits == 2


def test_write_records_refuses_differing_residual_fields(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, record = _write_folder_with_record(tmp_path)
    existing_system = {**record.system_config, "recipes_version": "v0"}
    connection = _FakeConnection([None, (existing_system,)])
    monkeypatch.setattr(database, "get_postgres_connection", lambda settings: connection)

    with pytest.raises(CellConflictError, match="recipes_version"):
        write_records(record, _typed_settings())

    assert connection.commits == 0
    assert connection.rollbacks == 1


def test_write_records_refuses_differing_dataset_shape(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, record = _write_folder_with_record(tmp_path)
    existing_dataset = {
        "kind": "file",
        "file_dataset": {"conversations": 1, "turns": 1},
        "graded": False,
        "is_run_by_default": True,
        "request_format": "chat",
        "unique_prompt_prefix": False,
    }
    connection = _FakeConnection([None, (record.system_config,), (existing_dataset,)])
    monkeypatch.setattr(database, "get_postgres_connection", lambda settings: connection)

    with pytest.raises(DatasetShapeConflictError, match="forme de dataset"):
        write_records(record, _typed_settings())


def test_write_records_limits_residual_diagnostics_and_hides_values(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, record = _write_folder_with_record(tmp_path)
    existing = record.system_config | {f"flag{i}": "SENTINEL" for i in range(7)}
    connection = _FakeConnection([None, (existing,)])
    monkeypatch.setattr(database, "get_postgres_connection", lambda _: connection)
    with pytest.raises(CellConflictError) as error:
        write_records(record, _typed_settings())
    assert "flag0, flag1, flag2, flag3, flag4, +2" in str(error.value)
    assert "SENTINEL" not in str(error.value)
    assert connection.rollbacks == 1


@pytest.mark.parametrize("capability", ["embedding", "rerank", "decision", None])
def test_direct_import_refuses_non_generation_workloads(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capability: str | None
) -> None:
    record = build_experiment_record_from_run_folder(_generation_run(tmp_path))
    changed = dataclasses.replace(record, dataset_config={"capability": capability})
    monkeypatch.setattr(database, "get_postgres_connection", lambda _: pytest.fail("connected"))
    with pytest.raises(ValueError, match="Only generation workloads"):
        write_records(changed, ProjectSettings(postgres_metrics_layout="v7"))


def test_write_records_refuses_engine_setting_conflicts_before_connecting(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, record = _write_folder_with_record(tmp_path)
    conflicted = dataclasses.replace(
        record,
        engine_setting_conflicts={"tensor_parallel_size": {"args": 2, "recipe": 4}},
    )

    def _unexpected(settings: ProjectSettings) -> object:
        raise AssertionError("la connexion ne doit pas être ouverte")

    monkeypatch.setattr(database, "get_postgres_connection", _unexpected)
    with pytest.raises(EngineSettingConflictError, match="tensor_parallel_size"):
        write_records(conflicted, _typed_settings())


@pytest.mark.parametrize(
    "conflicts",
    [{"max_num_seqs": {"source": "SENTINEL"}}, ["SENTINEL"]],
)
def test_direct_import_refuses_nested_conflicts_before_connecting(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, conflicts: object
) -> None:
    _, record = _write_folder_with_record(tmp_path)
    conflicted = dataclasses.replace(record, system_config={"engine_setting_conflicts": conflicts})
    monkeypatch.setattr(database, "get_postgres_connection", lambda _: pytest.fail("connected"))
    with pytest.raises(EngineSettingConflictError) as error:
        write_records([record, conflicted], _typed_settings())
    assert "SENTINEL" not in str(error.value)


@pytest.mark.parametrize("generation", [False, True])
def test_batches_lock_cells_in_consistent_order(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, generation: bool
) -> None:
    if generation:
        record = build_experiment_record_from_run_folder(_generation_run(tmp_path))
        settings = ProjectSettings(postgres_metrics_layout="v7")
        monkeypatch.setattr(database, "require_generation_metrics", lambda _: None)
        statement = database.ACQUIRE_GENERATION_LOCK_SQL
    else:
        _, record = _write_folder_with_record(tmp_path)
        settings = _typed_settings()
        statement = database.ACQUIRE_CELL_LOCK_SQL
    records = [dataclasses.replace(record, model_name=name) for name in ("b", "c", "a")]
    keys = [_CellWriteKey.of(item) for item in records]
    expected = (
        sorted(key.generation_lock_key for key in keys)
        if generation
        else sorted(key.lock_key for key in keys)
    )
    for batch in (records, list(reversed(records))):
        responses = [None, None, ("experiment-id",), None] + [None] * len(record.metrics)
        connection = _FakeConnection(responses * len(records))
        monkeypatch.setattr(database, "get_postgres_connection", lambda _, c=connection: c)
        write_records(batch, settings)
        locks = [params for sql, params in connection.cursor_instance.executed if sql == statement]
        assert locks == [(key,) for key in expected]
        assert connection.commits == 1


def test_write_records_rolls_back_the_whole_batch(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, record = _write_folder_with_record(tmp_path)
    connection = _FakeConnection([None, None, ("experiment-id",), None])
    monkeypatch.setattr(database, "get_postgres_connection", lambda settings: connection)

    with pytest.raises(RuntimeError, match="échec simulé"):
        write_records(record, _typed_settings())
        raise RuntimeError("échec simulé")

    # L'appel ci-dessus a réussi ; un second lot avec une erreur de commit
    # vérifie le rollback sans dépendre du contenu du rapport.
    def _fail_commit() -> None:
        raise RuntimeError("échec simulé")

    connection.commit = _fail_commit  # type: ignore[method-assign]
    connection.cursor_instance.responses = [None, None, ("experiment-id",), None]
    with pytest.raises(RuntimeError, match="échec simulé"):
        write_records(record, _typed_settings())
    assert connection.rollbacks == 1


def test_metric_row_params_include_goodput_and_ordered_json() -> None:
    metric = MetricRecord(
        concurrency=4,
        ttft_ms={"mean": 10.0, "p50": 9.0, "p95": 12.0, "p99": 15.0},
        itl_ms={"mean": 2.0, "p50": 1.8, "p95": 2.5, "p99": 3.0},
        request_latency_ms={"mean": 500.0, "p50": 400.0, "p95": 600.0, "p99": 700.0},
        requests_per_second=0.1,
        input_tokens_per_sec=100.0,
        output_tokens_per_sec=20.0,
        total_tokens_per_sec=120.0,
        successful_requests=3,
        errored_requests=0,
        incomplete_requests=0,
        duration_s=30.0,
        warmup_duration_s=1.0,
        cooldown_duration_s=0.5,
        prompt_tokens_mean=128.0,
        raw_results={"metrics": {"request_goodput": _distribution(0.75, 0.7, 0.8, 0.9)}},
        prefill_tok_s_p50=90.0,
        prefill_tok_s_p95=120.0,
        output_tok_s_p50=18.0,
        output_tok_s_p95=24.0,
        total_tok_s_p50=100.0,
        total_tok_s_p95=140.0,
        output_tok_s_per_user_p50=64.0,
        output_tok_s_per_user_p95=80.0,
    )
    params = database._metric_row_params("experiment-id", metric)
    assert len(params) == 26
    assert params[0] == "experiment-id"
    assert params[1] == 4
    assert params[5] == 0.75
    assert json.loads(str(params[2])) == metric.ttft_ms
    assert params[-1] == 80.0


def test_get_table_row_counts_reads_both_tables() -> None:
    connection = _FakeConnection([(7,), (11,)])
    assert get_table_row_counts(connection) == {"experiments": 7, "metrics": 11}


def test_writer_rejects_payload_before_upsert_or_delete(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, record = _write_folder_with_record(tmp_path)
    conn = _FakeConnection([])
    monkeypatch.setattr(conn.cursor_instance, "fetchone", lambda: ("generation_metrics",))
    monkeypatch.setattr(database, "get_postgres_connection", lambda settings: conn)
    with pytest.raises(UnsupportedMetricsSchema):
        write_records(record, _typed_settings())
    assert conn.cursor_instance.executed == [(METRICS_LAYOUT_SQL, None)]
    assert conn.rollbacks == 1 and conn.commits == 0


def test_build_experiment_record_from_run_folder_folds_sweep_stop_and_tokenizer(
    tmp_path: Path,
) -> None:
    folder = _write_run_folder(tmp_path)
    report_payload = {
        "config": {
            "spec": {
                "tokenizer": {
                    "kind": "huggingface_auto",
                    "model": str(DEFAULT_GUIDELLM_TOKENIZER_PATH.resolve()),
                }
            }
        },
        "benchmarks": [_benchmark(concurrency=1), _benchmark(concurrency=2)],
    }
    (folder / database.BENCHMARKS_FILE_NAME).write_text(
        json.dumps(report_payload), encoding="utf-8"
    )
    stop_payload = {
        "stopped": True,
        "reason": "deux niveaux consécutifs sous le SLO ; arrêt après la concurrence 2",
        "expectation": "custom",
        "max_itl_ms": 33.5,
        "min_prefill_speed_tok_s": 1250.0,
        "stopped_after": 2,
        "skipped_levels": [4, 8],
        "levels": [
            {
                "concurrency": 1,
                "passed": False,
                "ttft_p95_ms": 12.0,
                "itl_p95_ms": 40.0,
                "prefill_tokens_per_second": 900.0,
            },
            {
                "concurrency": 2,
                "passed": False,
                "ttft_p95_ms": 18.0,
                "itl_p95_ms": 45.0,
                "prefill_tokens_per_second": 800.0,
            },
        ],
    }
    (folder / SWEEP_STOP_SIDECAR_FILENAME).write_text(json.dumps(stop_payload), encoding="utf-8")

    record = build_experiment_record_from_run_folder(folder, postgres_metrics_layout="typed")

    assert record.system_config[GUIDELLM_TOKENIZER_KEY] == "tokenizers/cl100k_base"
    assert not record.system_config[GUIDELLM_TOKENIZER_KEY].startswith("/")
    saved_stop = SweepStopRecord.model_validate(record.system_config[SWEEP_STOP_KEY])
    assert saved_stop.stopped is True
    assert saved_stop.expectation == "custom"
    assert saved_stop.max_itl_ms == 33.5
    assert saved_stop.min_prefill_speed_tok_s == 1250.0
    assert saved_stop.stopped_after == 2
    assert saved_stop.skipped_levels == [4, 8]
    assert [level.concurrency for level in saved_stop.levels] == [1, 2]


def test_build_experiment_record_from_run_folder_rejects_corrupt_sweep_stop(
    tmp_path: Path,
) -> None:
    folder = _write_run_folder(tmp_path)
    (folder / SWEEP_STOP_SIDECAR_FILENAME).write_text("{broken", encoding="utf-8")

    with pytest.raises(ValueError, match="sidecar d'arrêt"):
        build_experiment_record_from_run_folder(folder)


def test_write_records_persists_sweep_stop_and_portable_tokenizer_in_upsert(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    folder = _write_run_folder(tmp_path)
    (folder / database.BENCHMARKS_FILE_NAME).write_text(
        json.dumps(
            {
                "config": {"spec": {"tokenizer": {"model": "/opt/private/custom-tok"}}},
                "benchmarks": [_benchmark(concurrency=1)],
            }
        ),
        encoding="utf-8",
    )
    (folder / SWEEP_STOP_SIDECAR_FILENAME).write_text(
        json.dumps(
            {
                "stopped": True,
                "expectation": "custom",
                "max_itl_ms": 25.0,
                "min_prefill_speed_tok_s": 1500.0,
                "stopped_after": 1,
                "skipped_levels": [2, 4],
                "levels": [{"concurrency": 1, "passed": False}],
            }
        ),
        encoding="utf-8",
    )
    connection = _FakeConnection([None, None, ("experiment-id",), None, None])
    monkeypatch.setattr(database, "get_postgres_connection", lambda settings: connection)

    write_results_to_database(folder, _typed_settings())

    upsert_params = next(
        params
        for sql, params in connection.cursor_instance.executed
        if sql == UPSERT_EXPERIMENT_SQL
    )
    assert isinstance(upsert_params, tuple)
    persisted_system = json.loads(str(upsert_params[9]))
    assert persisted_system[GUIDELLM_TOKENIZER_KEY] == "local:custom-tok"
    assert persisted_system[SWEEP_STOP_KEY]["stopped_after"] == 1
    assert persisted_system[SWEEP_STOP_KEY]["skipped_levels"] == [2, 4]
    assert persisted_system[SWEEP_STOP_KEY]["max_itl_ms"] == 25.0
    assert persisted_system[SWEEP_STOP_KEY]["min_prefill_speed_tok_s"] == 1500.0


def test_write_records_refuses_shorter_sweep_over_fuller_curve(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, record = _write_folder_with_record(tmp_path)
    shorter = dataclasses.replace(
        record,
        metrics=(
            dataclasses.replace(record.metrics[0], concurrency=1),
            dataclasses.replace(record.metrics[0], concurrency=2),
        ),
    )
    connection = _FakeConnection(
        [
            None,
            (shorter.system_config,),
            (shorter.dataset_config,),
            ([1, 2, 4, 8],),
        ]
    )
    monkeypatch.setattr(database, "get_postgres_connection", lambda settings: connection)

    with pytest.raises(MetricCoverageConflictError, match="4, 8"):
        write_records(shorter, _typed_settings())

    executed_sql = [sql for sql, _ in connection.cursor_instance.executed]
    assert UPSERT_EXPERIMENT_SQL not in executed_sql
    assert DELETE_METRICS_SQL not in executed_sql
    assert connection.commits == 0
    assert connection.rollbacks == 1


def test_write_records_refuses_disjoint_concurrency_levels(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, record = _write_folder_with_record(tmp_path)
    disjoint = dataclasses.replace(
        record,
        metrics=(
            dataclasses.replace(record.metrics[0], concurrency=1),
            dataclasses.replace(record.metrics[0], concurrency=8),
        ),
    )
    connection = _FakeConnection(
        [
            None,
            (disjoint.system_config,),
            (disjoint.dataset_config,),
            ([1, 2, 4],),
        ]
    )
    monkeypatch.setattr(database, "get_postgres_connection", lambda settings: connection)

    with pytest.raises(MetricCoverageConflictError, match="2, 4"):
        write_records(disjoint, _typed_settings())
    assert connection.commits == 0
    assert connection.rollbacks == 1


def test_write_records_allows_fuller_curve_and_explicit_shrink_opt_in(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, record = _write_folder_with_record(tmp_path)
    fuller = dataclasses.replace(
        record,
        metrics=(
            dataclasses.replace(record.metrics[0], concurrency=1),
            dataclasses.replace(record.metrics[0], concurrency=2),
            dataclasses.replace(record.metrics[0], concurrency=4),
            dataclasses.replace(record.metrics[0], concurrency=8),
        ),
    )
    existing_with_stop = {
        **record.system_config,
        SWEEP_STOP_KEY: {
            "stopped": True,
            "expectation": "frontier",
            "stopped_after": 2,
            "skipped_levels": [4, 8],
            "levels": [],
        },
    }
    fuller_conn = _FakeConnection(
        [
            None,
            (existing_with_stop,),
            (fuller.dataset_config,),
            ([1, 2],),
            ("experiment-id",),
            None,
            None,
            None,
            None,
            None,
        ]
    )
    monkeypatch.setattr(database, "get_postgres_connection", lambda settings: fuller_conn)
    write_records(fuller, _typed_settings())
    assert fuller_conn.commits == 1

    shorter = dataclasses.replace(
        record,
        metrics=(dataclasses.replace(record.metrics[0], concurrency=1),),
    )
    shrink_conn = _FakeConnection(
        [
            None,
            (shorter.system_config,),
            (shorter.dataset_config,),
            ("experiment-id",),
            None,
            None,
        ]
    )
    monkeypatch.setattr(database, "get_postgres_connection", lambda settings: shrink_conn)
    write_records(shorter, _typed_settings(), allow_metric_shrink=True)
    assert shrink_conn.commits == 1
    assert FIND_EXISTING_METRIC_CONCURRENCIES_SQL not in [
        sql for sql, _ in shrink_conn.cursor_instance.executed
    ]


def test_metric_records_preserve_level_termination_cause_and_strip_secrets() -> None:
    duration_capped = {
        **_benchmark(concurrency=4),
        "config": {
            "strategy": {"max_concurrency": 4, "streams": 4},
            "constraints": {"max_duration": {"type_": "max_duration", "seconds": 360.0}},
        },
        "scheduler_state": {
            "end_queuing_constraints": {"max_duration": {"request_queuing": "stop"}},
            "end_processing_constraints": {"max_duration": {"request_processing": "stop_local"}},
        },
    }
    exhausted = {
        **_benchmark(concurrency=8),
        "config": {
            "strategy": {"max_concurrency": 8, "streams": 8},
            "constraints": {"max_duration": {"type_": "max_duration", "seconds": 360.0}},
        },
        "scheduler_state": {
            "end_queuing_constraints": {"requests_exhausted": {"request_queuing": "stop"}},
            "end_processing_constraints": {},
        },
    }
    records = build_metric_records([duration_capped, exhausted])
    slimmed_first = _slim_graded_raw_results(records[0].raw_results)
    slimmed_second = _slim_graded_raw_results(records[1].raw_results)

    assert slimmed_first["termination"] == {
        "configured_constraints": {"max_duration": {"seconds": 360.0}},
        "end_processing": ["max_duration"],
        "end_queuing": ["max_duration"],
        "reason": "max_duration",
    }
    assert slimmed_second["termination"] == {
        "configured_constraints": {"max_duration": {"seconds": 360.0}},
        "end_processing": [],
        "end_queuing": ["requests_exhausted"],
        "reason": "requests_exhausted",
    }

    injected = _slim_graded_raw_results(
        {
            "termination": {
                "reason": "http://secret.internal/leak",
                "end_processing": [
                    "max_requests",
                    "https://secret.internal",
                    "secret.internal",
                    "10.0.0.1",
                    True,
                    None,
                ],
                "configured_constraints": {
                    "max_requests": {"count": 4, "note": "SENTINEL-SECRET"},
                    "secret.internal": {"count": 1},
                    "max_seconds": 360.0,
                },
            }
        }
    )
    assert "SENTINEL-SECRET" not in json.dumps(injected)
    assert "secret.internal" not in json.dumps(injected)
    assert "10.0.0.1" not in json.dumps(injected)
    assert injected["termination"] == {
        "configured_constraints": {
            "max_requests": {"count": 4},
            "max_seconds": {"value": 360.0},
        },
        "end_processing": ["max_requests"],
        "end_queuing": [],
        "reason": "max_requests",
    }

    orphan = _slim_graded_raw_results({"termination": {"reason": "arbitrary_untriggered"}})
    assert "termination" not in orphan


def test_sweep_stop_record_rejects_booleans_and_accepts_legacy_minimal_sidecar(
    tmp_path: Path,
) -> None:
    from pydantic import ValidationError

    from apps.engine.models.sweep_stop import load_sweep_stop_record

    with pytest.raises(ValidationError):
        SweepStopRecord.model_validate(
            {"levels": [{"concurrency": 1, "passed": True, "ttft_p95_ms": True}]}
        )
    with pytest.raises(ValidationError):
        SweepStopRecord.model_validate({"skipped_levels": (True, 4)})

    legacy = tmp_path / SWEEP_STOP_SIDECAR_FILENAME
    legacy.write_text(
        '{"stopped": true, "expectation": "frontier", "extra_future": 1}\n',
        encoding="utf-8",
    )
    loaded = load_sweep_stop_record(legacy)
    assert loaded.stopped is True
    assert loaded.expectation == "frontier"
    assert loaded.max_itl_ms is None
    assert loaded.stopped_after is None
    assert loaded.skipped_levels == []


def test_write_rejects_conflicting_portable_tokenizers_before_replacement(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, record = _write_folder_with_record(tmp_path)
    old = record.system_config | {GUIDELLM_TOKENIZER_KEY: "org/first"}
    changed = dataclasses.replace(
        record, system_config=record.system_config | {GUIDELLM_TOKENIZER_KEY: "org/second"}
    )
    connection = _FakeConnection([None, (old,)])
    monkeypatch.setattr(database, "get_postgres_connection", lambda settings: connection)
    with pytest.raises(CellConflictError, match=GUIDELLM_TOKENIZER_KEY) as caught:
        write_records(changed, _typed_settings())
    assert "org/" not in str(caught.value)
    assert connection.commits == 0 and connection.rollbacks == 1
    assert all("DELETE" not in sql for sql, _ in connection.cursor_instance.executed)
    for historical in ({}, {GUIDELLM_TOKENIZER_KEY: ""}, {GUIDELLM_TOKENIZER_KEY: " org/first "}):
        assert (
            database._differing_residual_fields({GUIDELLM_TOKENIZER_KEY: "org/first"}, historical)
            == []
        )
