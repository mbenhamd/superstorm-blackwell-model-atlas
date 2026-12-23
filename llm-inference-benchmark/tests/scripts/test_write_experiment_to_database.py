from __future__ import annotations

from typing import Any

import pytest

from apps.engine.domains.benchmarks.database import MetricRecord
from scripts.db.write_experiment_to_database import WriteError, record_from_document


def _document(*, metric_overrides: dict[str, Any] | None = None) -> dict[str, Any]:
    metric: dict[str, Any] = {
        "concurrency": 1,
        "requests_per_second": 0.0,
        "input_tokens_per_sec": 0.0,
        "output_tokens_per_sec": 0.0,
        "total_tokens_per_sec": 0.0,
        "successful_requests": 0,
        "errored_requests": 0,
        "incomplete_requests": 0,
        "duration_s": 1.0,
    }
    metric.update(metric_overrides or {})
    return {
        "experiment": {
            "model_name": "muse-glimmer-30b",
            "gpu_type": "B300",
            "num_gpus": 1,
            "max_system_replicas": 1,
            "runtime_version": "vllm-openai-v0.33.0",
            "dataset": "unique-prompts-smoke",
            "run_date": "2026-12-11",
        },
        "metrics": [metric],
    }


def test_absent_nullable_metric_values_stay_null() -> None:
    record = record_from_document(_document())
    metric = record.metrics[0]
    assert metric.warmup_duration_s is None
    assert metric.cooldown_duration_s is None
    assert metric.prompt_tokens_mean is None


def test_missing_required_metric_value_is_refused() -> None:
    document = _document()
    del document["metrics"][0]["requests_per_second"]
    with pytest.raises(WriteError, match="requests_per_second"):
        record_from_document(document)


def test_boolean_and_fractional_counts_are_refused() -> None:
    with pytest.raises(WriteError, match="successful_requests"):
        record_from_document(_document(metric_overrides={"successful_requests": True}))
    with pytest.raises(WriteError, match="concurrency"):
        record_from_document(_document(metric_overrides={"concurrency": 1.5}))


def test_counts_use_strict_integer_validation() -> None:
    for field in ("num_gpus", "max_system_replicas"):
        document = _document()
        document["experiment"][field] = "1"
        with pytest.raises(WriteError, match=field):
            record_from_document(document)
        document = _document()
        document["experiment"][field] = 1.5
        with pytest.raises(WriteError, match=field):
            record_from_document(document)


def test_percentiles_use_strict_optional_float_validation() -> None:
    with pytest.raises(WriteError, match="prefill_tok_s_p50"):
        record_from_document(_document(metric_overrides={"prefill_tok_s_p50": "500"}))
    record = record_from_document(_document(metric_overrides={"prefill_tok_s_p50": 500}))
    metric = record.metrics[0]
    assert isinstance(metric, MetricRecord)
    assert metric.prefill_tok_s_p50 == 500.0


def test_missing_or_empty_metrics_is_refused() -> None:
    document = _document()
    del document["metrics"]
    with pytest.raises(WriteError, match="metrics"):
        record_from_document(document)
    document = _document()
    document["metrics"] = []
    with pytest.raises(WriteError, match="liste vide"):
        record_from_document(document)


def test_non_finite_numbers_are_refused_before_database() -> None:
    for value in (float("nan"), float("inf"), float("-inf")):
        with pytest.raises(WriteError, match="non fini"):
            record_from_document(_document(metric_overrides={"duration_s": value}))


def test_negative_counts_and_rates_are_refused_before_database() -> None:
    with pytest.raises(WriteError, match="successful_requests"):
        record_from_document(_document(metric_overrides={"successful_requests": -1}))
    with pytest.raises(WriteError, match="requests_per_second"):
        record_from_document(_document(metric_overrides={"requests_per_second": -0.1}))
    with pytest.raises(WriteError, match="duration_s"):
        record_from_document(_document(metric_overrides={"duration_s": 0.0}))


def test_non_positive_gpu_counts_are_refused() -> None:
    for field in ("num_gpus", "max_system_replicas"):
        document = _document()
        document["experiment"][field] = 0
        with pytest.raises(WriteError, match=field):
            record_from_document(document)


def test_main_refuses_dry_run_and_apply_together() -> None:
    import pytest

    from scripts.db.write_experiment_to_database import main

    with pytest.raises(SystemExit) as error:
        main(["--dry-run", "--apply", "inutile.json"])
    assert error.value.code == 2
