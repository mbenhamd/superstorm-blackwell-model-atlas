"""Tests du catalogue d'expériences."""

import pytest
from pydantic import ValidationError

from apps.engine.models.benchmark_catalog import (
    BenchmarkCatalog,
    ExperimentSummary,
    MetricRow,
)


def _experiment(**overrides: object) -> ExperimentSummary:
    values: dict[str, object] = {
        "model": "qwen3-8-fp8",
        "runtime_version": "vllm-openai-v0.8.1",
        "gpu_type": "B300",
        "num_gpus": 2,
        "max_system_replicas": 1,
    }
    values.update(overrides)
    return ExperimentSummary.model_validate(values)


def test_experiment_summary_derives_display_axes() -> None:
    experiment = _experiment()

    assert experiment.base_model == "qwen3-8"
    assert experiment.engine == "vllm-openai"
    assert experiment.engine_version == "v0.8.1"
    assert experiment.runtime_flavor == ""
    assert experiment.hardware == "2xB300"
    assert experiment.deployment_key == "qwen3-8-fp8_1x2xB300_vllm-openai-v0.8.1"

    flavored = _experiment(runtime_version="vllm-v0.8.1-fp8")
    assert flavored.engine == "vllm"
    assert flavored.engine_version == "v0.8.1"
    assert flavored.runtime_flavor == "fp8"


@pytest.mark.parametrize(
    ("model", "expected"),
    [
        ("qwen3-8-fp8", "qwen3-8"),
        ("qwen3-8-fp8-dynamic", "qwen3-8"),
        ("qwen3-8-fp8-block", "qwen3-8"),
        ("qwen3-8-fp8_e4m3", "qwen3-8"),
        ("qwen3-8-nvfp4", "qwen3-8"),
        ("qwen3-8", "qwen3-8"),
    ],
)
def test_base_model_strips_complete_quantization_suffix(model: str, expected: str) -> None:
    assert _experiment(model=model).base_model == expected


def test_experiment_summary_rejects_unknown_fields() -> None:
    values = {
        "model": "qwen3-8-fp8",
        "runtime_version": "vllm-openai-v0.8.1",
        "gpu_type": "B300",
        "num_gpus": 2,
        "max_system_replicas": 1,
        "inconnu": "valeur",
    }
    with pytest.raises(ValidationError):
        ExperimentSummary.model_validate(values)


def test_metric_row_rejects_unknown_fields() -> None:
    values = {
        "concurrency": 1,
        "ttft": {"p50": 1.0, "p95": 2.0},
        "itl": {"p50": 1.0, "p95": 2.0},
        "prefill_tokens_per_second": 1.0,
        "output_tokens_per_second": 1.0,
        "total_tokens_per_second": 2.0,
        "inconnu": True,
    }
    with pytest.raises(ValidationError):
        MetricRow.model_validate(values)


def test_catalog_defaults_to_empty_and_rejects_unknown_fields() -> None:
    assert BenchmarkCatalog().experiments == []

    with pytest.raises(ValidationError):
        BenchmarkCatalog.model_validate({"inconnu": []})
