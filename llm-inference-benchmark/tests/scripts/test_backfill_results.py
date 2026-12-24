from __future__ import annotations

import json
import os
import uuid
from datetime import date
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast

import pytest
import yaml

from scripts.backfill_results import (
    ALLOWED_DATASET_KEYS,
    ALLOWED_RUNTIME_KEYS,
    ALLOWED_SYSTEM_KEYS,
    METRIC_VALUE_FIELDS,
    BackfillError,
    Bundle,
    BundleIntegrityError,
    CollisionError,
    DestinationState,
    SensitiveValueError,
    UnsupportedConfigError,
    _checkpoint_path,
    _credential_flag,
    _decode_jsonb_text,
    _filter_sql,
    _metric_field_equal,
    _metric_value_equal,
    _scrub_private_images,
    _type_compatible,
    _write_checkpoint,
    assert_schema,
    bundle_from_rows,
    canonical_json,
    checkpoint_matches,
    dataset_shape_of,
    identity_digest,
    identity_of,
    load_bundle,
    normalize_experiment,
    normalize_metric,
    plan_import,
    read_destination_state,
    residual_identity_of,
    sanitize_config,
    validate_experiment_row,
)

SOURCE_DSN = os.environ.get("BENCH_BACKFILL_TEST_SOURCE_DSN", "")
TARGET_DSN = os.environ.get("BENCH_BACKFILL_TEST_TARGET_DSN", "")


def _experiment(
    *,
    source_id: str | None = None,
    model_name: str = "Kimi-K3",
    dataset: str = "unique-prompts",
) -> dict[str, Any]:
    return {
        "id": source_id or str(uuid.uuid4()),
        "model_name": model_name,
        "gpu_type": "MI355X",
        "num_gpus": 8,
        "max_system_replicas": 1,
        "runtime_version": "vllm-0.11",
        "dataset": dataset,
        "runtime_config": {
            "tensor_parallel_size": 8,
            "trust_remote_code": True,
            "served_model_name": "kimi",
        },
        "benchmark_tool": "guidellm",
        "run_date": date(2026, 1, 2),
        "system_config": {"gpu_type": "MI355X", "num_gpus": 8},
        "dataset_config": {"dataset": dataset, "num_prompts": 16},
    }


def _metric(identity_hash: str, *, concurrency: int = 1, rps: float = 10.0) -> dict[str, Any]:
    return {
        "identity_hash": identity_hash,
        "concurrency": concurrency,
        "ttft_ms": {"p50": 12.5, "p95": 20.0},
        "itl_ms": {"p50": 3.5, "p95": 5.0},
        "request_latency_ms": {"p50": 100.0, "p95": 150.0},
        "goodput": 9.0,
        "requests_per_second": rps,
        "input_tokens_per_sec": 100.0,
        "output_tokens_per_sec": 200.0,
        "total_tokens_per_sec": 300.0,
        "successful_requests": 100,
        "errored_requests": 0,
        "incomplete_requests": 0,
        "duration_s": 30.0,
        "warmup_duration_s": 2.0,
        "cooldown_duration_s": 1.0,
        "prompt_tokens_mean": 10.0,
        "prefill_tok_s_p50": 500.0,
        "prefill_tok_s_p95": 450.0,
        "output_tok_s_p50": 200.0,
        "output_tok_s_p95": 180.0,
        "total_tok_s_p50": 700.0,
        "total_tok_s_p95": 650.0,
        "output_tok_s_per_user_p50": 25.0,
        "output_tok_s_per_user_p95": 22.0,
        "raw_results": {"conversations": ["must not be exported"]},
    }


def _bundle(tmp_path: Path) -> tuple[Any, str, dict[str, Any], dict[str, Any]]:
    experiment = _experiment(source_id="11111111-1111-1111-1111-111111111111")
    normalized = normalize_experiment(experiment)
    metric = _metric(normalized["identity_hash"])
    output = tmp_path / "bundle"
    bundle_from_rows([experiment], [metric], output, filters={"model_name": "Kimi-K3"})
    loaded = load_bundle(output)
    return loaded, normalized["identity_hash"], normalized, metric


def test_bundle_round_trip_and_hash_verification(tmp_path: Path) -> None:
    loaded, identity_hash, normalized, _ = _bundle(tmp_path)
    assert len(loaded.experiments) == 1
    assert len(loaded.metrics) == 1
    assert loaded.experiments[0]["identity_hash"] == identity_hash
    assert loaded.experiments[0]["runtime_config"] == {
        "tensor_parallel_size": 8,
        "served_model_name": "kimi",
    }
    assert loaded.manifest["schema"] == "authoritative-v1"
    assert loaded.manifest["files"]["experiments.jsonl"]["sha256"]
    assert loaded.manifest["counts"] == {"experiments": 1, "metrics": 1}
    assert loaded.manifest["filters"] == {"model_name": "Kimi-K3"}
    assert loaded.manifest["types"]["metrics"]["requests_per_second"] == "double precision"
    assert loaded.manifest["columns"]["experiments"][0] == "identity_hash"


def test_bundle_does_not_export_source_uuid_or_raw_results(tmp_path: Path) -> None:
    loaded, _, _, _ = _bundle(tmp_path)
    experiments_bytes = (loaded.path / "experiments.jsonl").read_bytes()
    metrics_bytes = (loaded.path / "metrics.jsonl").read_bytes()
    assert b"11111111-1111-1111-1111-111111111111" not in experiments_bytes
    assert b"raw_results" not in metrics_bytes
    assert b"must not be exported" not in metrics_bytes


def test_tampered_bundle_is_refused(tmp_path: Path) -> None:
    loaded, _, _, _ = _bundle(tmp_path)
    metrics_path = loaded.path / "metrics.jsonl"
    metrics_path.write_bytes(metrics_path.read_bytes() + b" ")
    with pytest.raises(BundleIntegrityError):
        load_bundle(loaded.path)


def test_value_free_marker_is_dropped_from_bundle_identity() -> None:
    experiment = _experiment()
    experiment["runtime_config"]["disable_log_requests"] = True
    normalized = normalize_experiment(experiment)
    assert "disable_log_requests" not in normalized["runtime_config"]
    assert "trust_remote_code" not in normalized["runtime_config"]
    assert "served_model_name" in normalized["runtime_config"]


def test_all_runtime_config_fields_are_exportable() -> None:
    from apps.engine.models.run_identity import RuntimeConfig

    assert set(RuntimeConfig.model_fields) <= ALLOWED_RUNTIME_KEYS


def test_system_config_scrubs_model_uri_and_duplicate_amendments() -> None:
    experiment = _experiment()
    experiment["system_config"] = {
        "gpu_type": "MI355X",
        "model": "s3://models/kimi",
        "request_body_amendments": {"model": "kimi", "stream": True},
    }
    normalized = normalize_experiment(experiment)
    assert normalized["system_config"] == {"gpu_type": "MI355X"}


def test_normalize_experiment_accepts_all_registered_datasets() -> None:
    registry = yaml.safe_load(Path("config/datasets.yml").read_text(encoding="utf-8"))["datasets"]
    assert len(registry) == 13
    for name, definition in registry.items():
        experiment = _experiment(dataset=name)
        experiment["dataset_config"] = dataset_shape_of({"dataset": name, **definition})
        normalized = normalize_experiment(experiment)
        assert normalized["dataset"] == name


def test_normalize_experiment_accepts_scraped_system_metadata() -> None:
    experiment = _experiment()
    experiment["system_config"] = {
        **experiment["system_config"],
        "dtype": "bfloat16",
        "quantization": "fp8",
        "seed": 7,
        "max_num_batched_tokens": 8192,
        "gpu_memory_utilization": 0.9,
        "kv_cache_dtype": "fp8",
    }

    normalized = normalize_experiment(experiment)

    assert normalized["system_config"]["quantization"] == "fp8"
    assert normalized["system_config"]["dtype"] == "bfloat16"


def test_dataset_config_keeps_audited_counts_and_overrides() -> None:
    experiment = _experiment()
    experiment["dataset_config"] = {
        "kind": "synthetic_text",
        "graded": False,
        "dataset_config": {"turns": 1, "conversations": 200, "prompt_tokens": 1024},
        "guidellm_overrides": {"max_seconds": 60.0, "extras": {"ignore_eos": True}},
        "request_format": "chat",
        "unique_prompt_prefix": True,
    }
    normalized = normalize_experiment(experiment)
    assert normalized["dataset_config"]["dataset_config"]["conversations"] == 200
    assert normalized["dataset_config"]["guidellm_overrides"]["extras"]["ignore_eos"] is True
    with pytest.raises(SensitiveValueError):
        sanitize_config(
            {"conversations": [{"prompt": "raw"}]}, allowed=frozenset({"conversations"})
        )


def test_sensitive_config_is_refused() -> None:
    experiment = _experiment()
    experiment["system_config"] = {"api_key": "secret"}
    with pytest.raises(SensitiveValueError):
        normalize_experiment(experiment)
    experiment = _experiment()
    experiment["system_config"] = {"os": "postgresql://user:pass@host/db"}
    with pytest.raises(SensitiveValueError):
        normalize_experiment(experiment)
    experiment = _experiment()
    experiment["runtime_config"] = {"api_key": "secret"}
    with pytest.raises(SensitiveValueError):
        normalize_experiment(experiment)


def test_identity_text_cannot_carry_a_connection_target() -> None:
    for field, value in (
        ("model_name", "postgresql://user:pass@host/db"),
        ("gpu_type", "user@host"),
        ("runtime_version", "host=db.internal"),
        ("dataset", "user@host"),
    ):
        experiment = _experiment()
        experiment[field] = value
        with pytest.raises(SensitiveValueError, match=field):
            normalize_experiment(experiment)


def test_credential_bearing_arguments_are_refused() -> None:
    for args in (
        ["--api-key", "secret"],
        ["--api-key=secret"],
        ["--max-tokens", "10", "--hf-token", "secret"],
        ["--max-tokens 10 --api-key secret"],
    ):
        experiment = _experiment()
        experiment["runtime_config"]["args"] = args
        with pytest.raises(SensitiveValueError):
            normalize_experiment(experiment)
    experiment = _experiment()
    experiment = _experiment()
    experiment["runtime_config"]["args"] = ["--authorization=Bearer secret"]
    with pytest.raises(SensitiveValueError):
        normalize_experiment(experiment)
    experiment = _experiment()
    experiment["runtime_config"]["args"] = ["--max-model-len", "8192"]
    assert normalize_experiment(experiment)["runtime_config"]["args"] == [
        "--max-model-len",
        "8192",
    ]


def test_duplicate_normalized_config_keys_are_refused() -> None:
    experiment = _experiment()
    experiment["system_config"]["container_image"] = "registry/image:tag"
    experiment["system_config"][" container_image "] = "registry/image:tag"
    with pytest.raises(UnsupportedConfigError, match="dupliquée"):
        normalize_experiment(experiment)


def test_duplicate_normalized_runtime_keys_are_refused() -> None:
    experiment = _experiment()
    experiment["runtime_config"]["servedModelName"] = experiment["runtime_config"][
        "served_model_name"
    ]
    with pytest.raises(BackfillError, match="défini deux fois"):
        normalize_experiment(experiment)


def test_ordinary_hyphenated_values_are_not_credential_flags() -> None:
    assert _credential_flag("my-token") is False
    assert _credential_flag("tokenizer.model") is False
    assert _credential_flag("--api-key") is True
    assert _credential_flag("--served-model-name") is False


def test_identity_hash_canonicalizes_integral_numbers_without_merging_bools() -> None:
    integer = _experiment()
    decimal = _experiment()
    decimal["runtime_config"]["tensor_parallel_size"] = 8.0
    assert (
        normalize_experiment(integer)["identity_hash"]
        == normalize_experiment(decimal)["identity_hash"]
    )
    boolean = _experiment()
    numeric = _experiment()
    boolean["runtime_config"]["tensor_parallel_size"] = True
    numeric["runtime_config"]["tensor_parallel_size"] = 1
    assert (
        normalize_experiment(boolean)["identity_hash"]
        != normalize_experiment(numeric)["identity_hash"]
    )


def test_exact_decimal_identity_is_not_collapsed_through_float() -> None:
    precise = _experiment()
    precise["runtime_config"]["gpu_memory_utilization"] = Decimal("0.90000000000000000001")
    rounded = _experiment()
    rounded["runtime_config"]["gpu_memory_utilization"] = Decimal("0.9")
    precise_identity = identity_of(normalize_experiment(precise))
    rounded_identity = identity_of(normalize_experiment(rounded))
    assert identity_digest(precise_identity) != identity_digest(rounded_identity)
    assert identity_digest(precise_identity, legacy_floats=True) == identity_digest(
        rounded_identity, legacy_floats=True
    )


def test_jsonb_text_decoding_keeps_decimal_digits() -> None:
    parsed = _decode_jsonb_text('{"ratio": 0.123456789012345678901234567890}', "runtime")
    assert parsed["ratio"] == Decimal("0.123456789012345678901234567890")


def test_metric_comparison_converts_scalars_but_keeps_jsonb_exact() -> None:
    stored = float(Decimal("0.1234567890123456789"))
    assert _metric_field_equal(
        "requests_per_second",
        Decimal("0.1234567890123456789"),
        stored,
        "double precision",
    )
    assert not _metric_field_equal(
        "ttft_ms",
        {"p50": Decimal("0.1234567890123456789")},
        {"p50": stored},
        "jsonb",
    )


def test_metric_comparison_uses_exact_text_and_strict_booleans() -> None:
    assert _metric_value_equal(Decimal("0.1"), 0.1)
    assert _metric_value_equal({"a": Decimal("1.0")}, {"a": 1})
    assert not _metric_value_equal(True, 1)
    assert not _metric_value_equal(Decimal("0.1"), 0.10000000000000002)


def test_non_finite_numbers_are_refused() -> None:
    with pytest.raises(BackfillError, match="non finie"):
        sanitize_config({"note": float("nan")}, allowed=frozenset({"note"}))
    with pytest.raises(BackfillError, match="non fini"):
        normalize_metric(
            {
                **_metric("0" * 64),
                "requests_per_second": float("inf"),
            }
        )


def test_destination_identity_read_is_permissive() -> None:
    experiment = _experiment()
    experiment["model_name"] = "s3://models/private"
    with pytest.raises(SensitiveValueError):
        normalize_experiment(experiment)
    identity = identity_of(experiment, publication=False)
    assert identity["model_name"] == "s3://models/private"


def test_private_dataset_filter_is_used_but_not_published(tmp_path: Path) -> None:
    experiment = _experiment(dataset="customer-private")
    metric = _metric(normalize_experiment(experiment)["identity_hash"])
    output = tmp_path / "private-filter"
    bundle_from_rows([experiment], [metric], output, filters={"dataset": "customer-private"})
    loaded = load_bundle(output)
    assert loaded.manifest["filters"]["dataset"] is None


def test_private_container_image_is_omitted() -> None:
    experiment = _experiment()
    experiment["system_config"]["container_image"] = "registry.internal/team/image:1.0"
    normalized = normalize_experiment(experiment)
    assert "container_image" not in normalized["system_config"]
    public = _experiment()
    public["system_config"]["container_image"] = "vllm/vllm-openai:v1.2.3.4"
    assert (
        normalize_experiment(public)["system_config"]["container_image"]
        == "vllm/vllm-openai:v1.2.3.4"
    )


def test_private_image_in_runtime_arguments_is_omitted() -> None:
    for args in (
        ["--image", "registry.internal/team/image:1.0", "--max-model-len", "8192"],
        ["--image=registry.internal/team/image:1.0", "--max-model-len", "8192"],
        "--image registry.internal/team/image:1.0 --max-model-len 8192",
        "--image=registry.internal/team/image:1.0 --max-model-len 8192",
    ):
        experiment = _experiment()
        experiment["runtime_config"]["args"] = args
        normalized = normalize_experiment(experiment)
        text = json.dumps(normalized["runtime_config"])
        assert "registry.internal" not in text
        assert "max-model-len" in text
        assert "8192" in text


@pytest.mark.parametrize(
    "args",
    (
        "--image registry.internal/team/image:1.0",
        "--image=registry.internal/team/image:1.0",
    ),
)
def test_private_image_only_argument_string_becomes_empty(
    args: str,
    tmp_path: Path,
) -> None:
    assert _scrub_private_images(args) == ""

    experiment = _experiment()
    experiment["runtime_config"]["args"] = args
    normalized = normalize_experiment(experiment)
    assert normalized["runtime_config"]["args"] == ""
    assert "registry.internal" not in json.dumps(normalized["runtime_config"])

    output = tmp_path / "bundle-image-only"
    bundle_from_rows(
        [experiment],
        [_metric(normalized["identity_hash"])],
        output,
    )
    exported = (output / "experiments.jsonl").read_text(encoding="utf-8")
    assert "registry.internal" not in exported
    assert load_bundle(output).experiments[0]["runtime_config"]["args"] == ""


@pytest.mark.parametrize(
    "args",
    (
        "--image 'registry.internal/team/image:1.0",
        '--image "registry.internal/team/image:1.0',
    ),
)
def test_unparseable_private_image_argument_is_removed(args: str) -> None:
    scrubbed = _scrub_private_images(args)
    assert scrubbed == ""

    experiment = _experiment()
    experiment["runtime_config"]["args"] = args
    normalized = normalize_experiment(experiment)
    assert normalized["runtime_config"]["args"] == ""
    assert "registry.internal" not in json.dumps(normalized["runtime_config"])


def test_private_image_in_mapping_arguments_is_omitted() -> None:
    for key in ("--image", "container-image", "docker_image", "image"):
        scrubbed = _scrub_private_images(
            {key: "registry.internal/team/image:1.0", "--max-model-len": "8192"}
        )
        text = json.dumps(scrubbed)
        assert "registry.internal" not in text, key
        assert "8192" in text


def test_private_image_is_absent_from_exported_bundle(tmp_path: Path) -> None:
    experiment = _experiment()
    experiment["runtime_config"]["args"] = [
        "--image",
        "registry.internal/team/image:1.0",
        "--max-model-len",
        "8192",
    ]
    metric = _metric(normalize_experiment(experiment)["identity_hash"])
    output = tmp_path / "bundle-image"

    bundle_from_rows([experiment], [metric], output)

    exported = (output / "experiments.jsonl").read_text(encoding="utf-8")
    assert "registry.internal" not in exported
    loaded = load_bundle(output)
    assert loaded.experiments[0]["runtime_config"]["args"] == [
        "--max-model-len",
        "8192",
    ]


def test_public_image_in_runtime_arguments_is_kept() -> None:
    experiment = _experiment()
    experiment["runtime_config"]["args"] = [
        "--image",
        "vllm/vllm-openai:v1.2.3.4",
        "--max-model-len",
        "8192",
    ]

    normalized = normalize_experiment(experiment)

    assert normalized["runtime_config"]["args"] == [
        "--image",
        "vllm/vllm-openai:v1.2.3.4",
        "--max-model-len",
        "8192",
    ]


def test_private_image_in_system_extra_args_is_omitted() -> None:
    experiment = _experiment()
    experiment["system_config"]["extra_args"] = (
        "--image registry.internal/team/image:1.0 --max-model-len 8192"
    )

    normalized = normalize_experiment(experiment)

    text = json.dumps(normalized["system_config"])
    assert "registry.internal" not in text
    assert "max-model-len" in text


def test_campaign_provenance_keys_are_exportable() -> None:
    experiment = _experiment()
    experiment["system_config"]["extra_args"] = {
        "campaign_profile": "FIX-DS-VLLM",
        "campaign_revision": "ff62230e1c990bdf05bbf6efa1c73fefe094ebf4",
        "campaign_engine": "vllm",
        "campaign_image": "vllm/vllm-openai-rocm@sha256:" + "a" * 64,
    }

    normalized = normalize_experiment(experiment)

    extra_args = normalized["system_config"]["extra_args"]
    assert extra_args["campaign_profile"] == "FIX-DS-VLLM"
    assert extra_args["campaign_engine"] == "vllm"
    assert extra_args["campaign_image"].startswith("vllm/vllm-openai-rocm@")


def test_rocm_launch_knobs_are_exportable_only_in_the_scoped_shape() -> None:
    experiment = _experiment()
    experiment["system_config"]["extra_args"] = {
        "monokernel": True,
        "moe_backend": "aiter",
        "attention_config": {
            "indexer_kv_dtype": "mxfp4",
            "indexer_sparse_logits": True,
        },
        "speculative_config": {
            "method": "dspark",
            "num_speculative_tokens": 5,
            "draft_sample_method": "probabilistic",
            "rejection_sample_method": "block",
            "enable_adaptive_verification": False,
        },
        "engram_config": {"cpu_offload": False},
        "campaign_image": "sha256:" + "a" * 64,
    }
    extra_args = normalize_experiment(experiment)["system_config"]["extra_args"]
    assert extra_args["monokernel"] is True
    assert extra_args["speculative_config"]["num_speculative_tokens"] == 5
    assert extra_args["campaign_image"] == "sha256:" + "a" * 64

    for bad in (
        {"monokernel": 1},
        {"monokernel": True, " monokernel": False},
        {"moe_backend": "triton"},
        {"attention_config": {"indexer_kv_dtype": "mxfp4"}},
        {"speculative_config": {"method": "dspark", "num_speculative_tokens": 4}},
        {"engram_config": {"cpu_offload": True}},
        {"monokernel": True, "unknown_knob": False},
    ):
        experiment["system_config"]["extra_args"] = bad
        with pytest.raises(UnsupportedConfigError):
            normalize_experiment(experiment)


def test_private_campaign_image_is_omitted() -> None:
    experiment = _experiment()
    experiment["system_config"]["extra_args"] = {
        "campaign_profile": "FIX-DS-VLLM",
        "campaign_image": "registry.internal/team/image@sha256:" + "b" * 64,
    }

    normalized = normalize_experiment(experiment)

    assert "registry.internal" not in json.dumps(normalized["system_config"])
    assert normalized["system_config"]["extra_args"]["campaign_profile"] == "FIX-DS-VLLM"


def test_rate_plan_numeric_keys_are_exportable() -> None:
    sanitized = sanitize_config(
        {"guidellm_overrides": {"requests_per_concurrency": {"1": 4, "2": 4}}},
        allowed=ALLOWED_DATASET_KEYS,
    )

    assert sanitized["guidellm_overrides"]["requests_per_concurrency"] == {"1": 4, "2": 4}


def test_unknown_config_key_is_refused() -> None:
    with pytest.raises(UnsupportedConfigError):
        sanitize_config({"unknown_knob": 1}, allowed=ALLOWED_SYSTEM_KEYS)


def test_nested_sensitive_config_is_refused() -> None:
    with pytest.raises(SensitiveValueError):
        sanitize_config(
            {"engine": {"version": "0.11", "url": "https://private.invalid"}},
            allowed=ALLOWED_SYSTEM_KEYS,
        )


def test_duplicate_metric_level_is_refused(tmp_path: Path) -> None:
    experiment = _experiment()
    identity_hash = normalize_experiment(experiment)["identity_hash"]
    with pytest.raises(BackfillError, match="même identité et concurrence"):
        bundle_from_rows(
            [experiment],
            [_metric(identity_hash), _metric(identity_hash)],
            tmp_path / "duplicate",
        )


def test_orphan_metric_is_refused(tmp_path: Path) -> None:
    with pytest.raises(BackfillError, match="sans expérience"):
        bundle_from_rows([], [_metric("a" * 64)], tmp_path / "orphan")


def test_plan_adds_missing_metric_and_ignores_identical(tmp_path: Path) -> None:
    loaded, identity_hash, _, metric = _bundle(tmp_path)
    identical = normalize_metric(metric)
    state = DestinationState(
        experiments={identity_hash: "dest-1"},
        metrics={("dest-1", 1): identical, ("dest-1", 2): identical | {"concurrency": 2}},
    )
    report = plan_import(loaded, state)
    assert report["summary"]["new_experiments"] == 0
    assert report["summary"]["metric_adds"] == 0
    assert report["summary"]["metric_identical"] == 1
    assert report["summary"]["metric_conflicts"] == 0
    assert report["missing_levels"] == {identity_hash: [2]}


def test_plan_adds_new_experiment_and_level(tmp_path: Path) -> None:
    loaded, _, _, _ = _bundle(tmp_path)
    report = plan_import(loaded, DestinationState())
    assert report["summary"]["new_experiments"] == 1
    assert report["summary"]["metric_adds"] == 1
    assert report["conflicts"] == []


def test_plan_ignores_derived_prompt_mean_when_bundle_has_null(tmp_path: Path) -> None:
    experiment = _experiment()
    identity_hash = normalize_experiment(experiment)["identity_hash"]
    metric = _metric(identity_hash) | {"prompt_tokens_mean": None}
    output = tmp_path / "null-prompt-mean"
    bundle_from_rows([experiment], [metric], output)
    loaded = load_bundle(output)
    derived = normalize_metric(metric) | {"prompt_tokens_mean": 42.0}
    state = DestinationState(
        experiments={identity_hash: "dest-1"},
        metrics={("dest-1", 1): derived},
    )
    report = plan_import(loaded, state)
    assert report["summary"]["metric_conflicts"] == 0
    assert report["summary"]["metric_identical"] == 1


def test_plan_still_compares_explicit_prompt_mean(tmp_path: Path) -> None:
    loaded, identity_hash, _, metric = _bundle(tmp_path)
    divergent = normalize_metric(metric) | {"prompt_tokens_mean": 99.0}
    state = DestinationState(
        experiments={identity_hash: "dest-1"},
        metrics={("dest-1", 1): divergent},
    )
    report = plan_import(loaded, state)
    assert report["summary"]["metric_conflicts"] == 1
    assert report["conflicts"][0]["fields"] == ["prompt_tokens_mean"]


def test_plan_detects_divergent_metric(tmp_path: Path) -> None:
    loaded, identity_hash, _, metric = _bundle(tmp_path)
    divergent = normalize_metric(metric) | {"requests_per_second": 99.0}
    state = DestinationState(
        experiments={identity_hash: "dest-1"},
        metrics={("dest-1", 1): divergent},
    )
    report = plan_import(loaded, state)
    assert report["summary"]["metric_conflicts"] == 1
    assert report["conflicts"][0]["fields"] == ["requests_per_second"]


def test_plan_detects_divergent_dataset_provenance(tmp_path: Path) -> None:
    loaded, identity_hash, _, _ = _bundle(tmp_path)
    state = DestinationState(
        experiments={identity_hash: "dest-1"},
        dataset_shapes={
            identity_hash: canonical_json(dataset_shape_of({"dataset": "another-shape"}))
        },
    )

    report = plan_import(loaded, state)

    assert report["summary"]["experiment_conflicts"] == 1
    assert report["experiment_conflicts"] == [
        {"identity_hash": identity_hash, "field": "dataset_shape"}
    ]


def test_plan_detects_divergent_system_provenance(tmp_path: Path) -> None:
    experiment = _experiment()
    experiment["system_config"] = {
        **experiment["system_config"],
        "trust_remote_code": True,
    }
    identity_hash = normalize_experiment(experiment)["identity_hash"]
    output = tmp_path / "system-provenance"
    bundle_from_rows([experiment], [_metric(identity_hash)], output)
    loaded = load_bundle(output)
    residual = residual_identity_of(loaded.experiments[0]["system_config"])
    state = DestinationState(
        experiments={identity_hash: "dest-1"},
        system_residuals={identity_hash: {**residual, "trust_remote_code": False}},
    )

    report = plan_import(loaded, state)

    assert report["summary"]["experiment_conflicts"] == 1
    assert report["experiment_conflicts"] == [
        {
            "identity_hash": identity_hash,
            "field": "system_config",
            "fields": ["trust_remote_code"],
        }
    ]


def test_plan_detects_a_residual_field_only_present_in_the_destination(
    tmp_path: Path,
) -> None:
    loaded, identity_hash, _, _ = _bundle(tmp_path)
    residual = residual_identity_of(loaded.experiments[0]["system_config"])
    state = DestinationState(
        experiments={identity_hash: "dest-1"},
        system_residuals={identity_hash: {**residual, "trust_remote_code": True}},
    )

    report = plan_import(loaded, state)

    assert report["summary"]["experiment_conflicts"] == 1
    assert report["experiment_conflicts"] == [
        {
            "identity_hash": identity_hash,
            "field": "system_config",
            "fields": ["trust_remote_code"],
        }
    ]


def test_plan_detects_ambiguous_destination(tmp_path: Path) -> None:
    loaded, identity_hash, _, _ = _bundle(tmp_path)
    state = DestinationState(
        experiments={identity_hash: "dest-1"},
        duplicate_identities=(identity_hash,),
    )
    report = plan_import(loaded, state)
    assert report["ambiguous"] == [identity_hash]


def test_checkpoint_round_trip_and_destination_binding(tmp_path: Path) -> None:
    loaded, _, _, _ = _bundle(tmp_path)
    checkpoint_dir = tmp_path / "checkpoints"
    checkpoint = _checkpoint_path(checkpoint_dir, loaded, "postgresql://example/db", "tenant_a")
    _write_checkpoint(
        checkpoint,
        loaded,
        "postgresql://example/db",
        {"summary": {"metric_adds": 1}},
        "tenant_a",
    )
    assert checkpoint_matches(checkpoint, loaded, "postgresql://example/db", "tenant_a")
    assert not checkpoint_matches(checkpoint, loaded, "postgresql://other/db", "tenant_a")
    assert not checkpoint_matches(checkpoint, loaded, "postgresql://example/db", "tenant_b")
    other_schema = _checkpoint_path(checkpoint_dir, loaded, "postgresql://example/db", "tenant_b")
    assert other_schema != checkpoint
    payload = json.loads(checkpoint.read_text(encoding="utf-8"))
    assert "postgresql://" not in checkpoint.read_text(encoding="utf-8")
    assert "tenant_a" not in checkpoint.read_text(encoding="utf-8")
    assert payload["summary"] == {"metric_adds": 1}


class _EmptySchemaCursor:
    def execute(self, sql: str, params: Any = None) -> None:
        return None

    def fetchall(self) -> list[dict[str, Any]]:
        return []


class _EmptySchemaConnection:
    def cursor(self, row_factory: Any = None) -> _EmptySchemaCursor:
        return _EmptySchemaCursor()


def test_schema_missing_columns_is_refused() -> None:
    with pytest.raises(BackfillError, match="colonnes manquantes"):
        assert_schema(_EmptySchemaConnection())


def test_schema_type_roles_distinguish_source_and_destination() -> None:
    assert _type_compatible("double precision", "real", destination=False)
    assert _type_compatible("double precision", "numeric", destination=False)
    assert not _type_compatible("double precision", "real", destination=True)
    assert not _type_compatible("double precision", "numeric", destination=True)


class _DestinationCursor:
    def __init__(self, connection: _DestinationConnection) -> None:
        self.connection = connection
        self.rows: list[dict[str, Any]] = []

    def execute(self, sql: str, params: tuple[Any, ...] | None = None) -> None:
        if "FROM experiments" in sql:
            self.rows = list(self.connection.experiments)
        elif "FROM metrics" in sql:
            self.rows = list(self.connection.metrics)
        else:
            raise AssertionError(f"requête inattendue : {sql}")

    def fetchall(self) -> list[dict[str, Any]]:
        return self.rows


class _DestinationConnection:
    def __init__(
        self,
        experiments: list[dict[str, Any]],
        metrics: list[dict[str, Any]],
    ) -> None:
        self.experiments = experiments
        self.metrics = metrics

    def cursor(self, **_kwargs: Any) -> _DestinationCursor:
        return _DestinationCursor(self)


@pytest.mark.parametrize(
    ("field", "other_value"),
    [("run_date", date(2026, 1, 1)), ("benchmark_tool", "other-tool")],
)
def test_added_levels_require_matching_run_provenance(
    tmp_path: Path, field: str, other_value: object
) -> None:
    loaded, identity_hash, _, metric = _bundle(tmp_path)
    destination = _experiment(source_id="dest-1")
    connection = _DestinationConnection(
        [destination], [_metric(identity_hash, concurrency=2) | {"experiment_id": "dest-1"}]
    )
    matching = plan_import(loaded, read_destination_state(connection, loaded))
    assert matching["summary"]["metric_adds"] == 1
    assert matching["experiment_conflicts"] == []

    destination[field] = other_value
    conflict = plan_import(loaded, read_destination_state(connection, loaded))
    assert conflict["experiment_conflicts"] == [{"identity_hash": identity_hash, "field": field}]

    connection.metrics.append(metric | {"experiment_id": "dest-1"})
    replay = plan_import(loaded, read_destination_state(connection, loaded))
    assert replay["summary"]["metric_adds"] == 0
    assert replay["summary"]["metric_identical"] == 1
    assert replay["experiment_conflicts"] == []


def test_recipe_hash_is_checked_after_system_key_normalization() -> None:
    row = normalize_experiment(_experiment())
    row["system_config"][" campaign_recipe_sha256 "] = "a" * 64
    with pytest.raises(UnsupportedConfigError, match="incohérent"):
        validate_experiment_row(row)
    row["runtime_config"]["campaign_recipe_sha256"] = "a" * 64
    normalized = normalize_experiment(row)
    assert normalized["system_config"]["campaign_recipe_sha256"] == "a" * 64


def test_destination_system_recipe_must_match_runtime(tmp_path: Path) -> None:
    destination = _experiment(source_id="dest-1")
    destination["runtime_config"]["campaign_recipe_sha256"] = "a" * 64
    destination["system_config"]["campaign_recipe_sha256"] = "a" * 64
    identity_hash = normalize_experiment(destination)["identity_hash"]
    output = tmp_path / "pinned"
    bundle_from_rows([destination], [_metric(identity_hash)], output)
    loaded = load_bundle(output)
    connection = _DestinationConnection([destination], [])
    matching = plan_import(loaded, read_destination_state(connection, loaded))
    assert matching["experiment_conflicts"] == []

    destination["system_config"]["campaign_recipe_sha256"] = "b" * 64
    report = plan_import(loaded, read_destination_state(connection, loaded))
    assert report["experiment_conflicts"] == [
        {
            "identity_hash": identity_hash,
            "field": "system_config",
            "fields": ["campaign_recipe_sha256"],
        }
    ]


def test_destination_state_ignores_malformed_metrics_outside_the_bundle() -> None:
    experiment = _experiment(source_id="11111111-1111-1111-1111-111111111111")
    normalized = normalize_experiment(experiment)
    identity_hash = normalized["identity_hash"]
    destination_experiment = {
        key: experiment[key]
        for key in (
            "model_name",
            "gpu_type",
            "num_gpus",
            "max_system_replicas",
            "runtime_version",
            "dataset",
            "runtime_config",
        )
    } | {"id": "destination-experiment"}
    valid_metric = {**_metric(identity_hash), "experiment_id": "destination-experiment"}
    malformed_unrelated = {
        "experiment_id": "another-experiment",
        "concurrency": "not-an-integer",
    }
    connection = _DestinationConnection(
        experiments=[
            destination_experiment,
            {**_experiment(model_name="Other-Model"), "id": "another-experiment"},
        ],
        metrics=[valid_metric, malformed_unrelated],
    )
    state = read_destination_state(
        connection,
        cast(Bundle, SimpleNamespace(experiments=[normalized])),
    )
    assert state.metric_rows == 2
    assert set(state.metrics) == {("destination-experiment", 1)}


def test_destination_state_ignores_unmatchable_unrelated_experiment() -> None:
    experiment = _experiment()
    normalized = normalize_experiment(experiment)
    destination_experiment = {
        key: experiment[key]
        for key in (
            "model_name",
            "gpu_type",
            "num_gpus",
            "max_system_replicas",
            "runtime_version",
            "dataset",
            "runtime_config",
        )
    } | {"id": "destination-experiment"}
    malformed = {"id": "malformed", "runtime_config": "not-an-object"}
    connection = _DestinationConnection(
        experiments=[destination_experiment, malformed],
        metrics=[],
    )
    state = read_destination_state(
        connection,
        cast(Bundle, SimpleNamespace(experiments=[normalized])),
    )
    assert state.unmatchable_experiments == 1
    assert set(state.experiments) == {normalized["identity_hash"]}


def test_destination_state_matches_identity_when_provenance_is_undecodable() -> None:
    experiment = _experiment()
    normalized = normalize_experiment(experiment)
    identity_hash = normalized["identity_hash"]
    destination_experiment = {
        key: experiment[key]
        for key in (
            "model_name",
            "gpu_type",
            "num_gpus",
            "max_system_replicas",
            "runtime_version",
            "dataset",
        )
    } | {
        "id": "destination-experiment",
        "runtime_config_raw": json.dumps(experiment["runtime_config"]),
        "dataset_config_raw": "{broken",
        "system_config_raw": "{broken",
    }
    connection = _DestinationConnection(experiments=[destination_experiment], metrics=[])
    state = read_destination_state(
        connection,
        cast(Bundle, SimpleNamespace(experiments=[normalized])),
    )
    assert set(state.experiments) == {identity_hash}
    assert state.dataset_shapes[identity_hash] == "<forme-illisible>"
    assert state.system_residuals[identity_hash] == {"<residu-illisible>": True}


def test_normalize_metric_accepts_decimal_columns() -> None:
    identity_hash = normalize_experiment(_experiment())["identity_hash"]
    row = _metric(identity_hash)
    for key in (
        "requests_per_second",
        "input_tokens_per_sec",
        "output_tokens_per_sec",
        "total_tokens_per_sec",
        "duration_s",
        "warmup_duration_s",
        "cooldown_duration_s",
        "prompt_tokens_mean",
    ):
        row[key] = Decimal(str(row[key]))
    normalized = normalize_metric(row)
    assert normalized["requests_per_second"] == 10.0
    assert normalized["warmup_duration_s"] == 2.0


def test_version_literals_are_not_mistaken_for_ip_addresses() -> None:
    assert sanitize_config(
        {"engine_version": "1.2.3.4", "container_image": "vllm/vllm-openai:v1.2.3.4"},
        allowed=ALLOWED_SYSTEM_KEYS,
    ) == {"engine_version": "1.2.3.4", "container_image": "vllm/vllm-openai:v1.2.3.4"}
    with pytest.raises(SensitiveValueError, match="valeur interdite"):
        sanitize_config({"custom": "1.2.3.4"}, allowed=frozenset({"custom"}))
    # Seuls les champs de version sont exemptés : un dtype ou une taille de
    # parallélisme en forme d'IPv4 reste refusé.
    for key in ("dtype", "data_parallel_size"):
        with pytest.raises(SensitiveValueError, match="valeur interdite"):
            sanitize_config({key: "10.0.0.1"}, allowed=ALLOWED_SYSTEM_KEYS)
    with pytest.raises(SensitiveValueError, match="valeur interdite"):
        sanitize_config(
            {"container_image": "10.0.0.1:5000/vllm:v1.2.3.4"},
            allowed=ALLOWED_SYSTEM_KEYS,
        )


def test_normalize_experiment_exports_tokenizer_and_sweep_stop_and_rejects_leaks() -> None:
    experiment = _experiment()
    experiment["system_config"] = {
        **experiment["system_config"],
        "guidellm_tokenizer": "tokenizers/cl100k_base",
        "sweep_stop": {
            "stopped": True,
            "reason": "deux niveaux consécutifs sous le SLO",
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
                }
            ],
        },
    }
    normalized = normalize_experiment(experiment)
    assert normalized["system_config"]["guidellm_tokenizer"] == "tokenizers/cl100k_base"
    assert normalized["system_config"]["sweep_stop"]["stopped_after"] == 2
    assert normalized["system_config"]["sweep_stop"]["skipped_levels"] == [4, 8]
    assert normalized["system_config"]["sweep_stop"]["max_itl_ms"] == 33.5
    assert normalized["system_config"]["sweep_stop"]["min_prefill_speed_tok_s"] == 1250.0

    with pytest.raises(SensitiveValueError, match="valeur interdite"):
        sanitize_config(
            {"guidellm_tokenizer": "/Users/operator/tokenizers/cl100k_base"},
            allowed=ALLOWED_SYSTEM_KEYS,
            path="system_config",
        )
    with pytest.raises(UnsupportedConfigError, match="clé non exportable"):
        sanitize_config(
            {"sweep_stop": {"stopped": True, "unexpected_key": 1}},
            allowed=ALLOWED_SYSTEM_KEYS,
            path="system_config",
        )
    with pytest.raises(UnsupportedConfigError, match="clé non exportable"):
        sanitize_config(
            {"reason": "should not be allowed at root"},
            allowed=ALLOWED_SYSTEM_KEYS,
            path="system_config",
        )
    # GENERIC_KEYS, clés de niveau à la racine sweep_stop et sweep_stop imbriqué sont refusés.
    with pytest.raises(UnsupportedConfigError, match="clé non exportable"):
        sanitize_config(
            {"sweep_stop": {"stopped": True, "name": "generic-key-leak"}},
            allowed=ALLOWED_SYSTEM_KEYS,
            path="system_config",
        )
    with pytest.raises(UnsupportedConfigError, match="clé non exportable"):
        sanitize_config(
            {"sweep_stop": {"stopped": True, "concurrency": 1}},
            allowed=ALLOWED_SYSTEM_KEYS,
            path="system_config",
        )
    with pytest.raises(UnsupportedConfigError, match="réservée à la racine"):
        sanitize_config(
            {"extra_args": {"sweep_stop": {"stopped": True}}},
            allowed=ALLOWED_SYSTEM_KEYS,
            path="system_config",
        )
    with pytest.raises(UnsupportedConfigError, match="guidellm_tokenizer"):
        sanitize_config(
            {"guidellm_tokenizer": 123},
            allowed=ALLOWED_SYSTEM_KEYS,
            path="system_config",
        )


def test_plan_import_rejects_tokenizer_mismatch_and_skipped_level_contradiction(
    tmp_path: Path,
) -> None:
    experiment = _experiment()
    experiment["system_config"] = {
        **experiment["system_config"],
        "guidellm_tokenizer": "tokenizers/cl100k_base",
    }
    identity_hash = normalize_experiment(experiment)["identity_hash"]
    output = tmp_path / "tok-conflict"
    bundle_from_rows([experiment], [_metric(identity_hash, concurrency=8)], output)
    loaded = load_bundle(output)

    tok_conflict = plan_import(
        loaded,
        DestinationState(
            experiments={identity_hash: "dest-1"},
            guidellm_tokenizers={identity_hash: "org/other-tokenizer"},
        ),
    )
    assert {
        "identity_hash": identity_hash,
        "field": "system_config",
        "fields": ["guidellm_tokenizer"],
    } in tok_conflict["experiment_conflicts"]

    stop_conflict = plan_import(
        loaded,
        DestinationState(
            experiments={identity_hash: "dest-1"},
            guidellm_tokenizers={identity_hash: "tokenizers/cl100k_base"},
            sweep_stop_skipped={identity_hash: frozenset({8, 16})},
        ),
    )
    assert {
        "identity_hash": identity_hash,
        "field": "sweep_stop",
        "levels": [8],
    } in stop_conflict["experiment_conflicts"]


def test_filter_sql_uses_identity_axes_and_parameters() -> None:
    where, params = _filter_sql(
        date(2026, 1, 1),
        date(2026, 1, 31),
        "Kimi-K3",
        "unique-prompts",
        "MI355X",
        "vllm-0.11",
    )
    assert "run_date >= %s" in where
    assert "model_name = %s" in where
    assert "gpu_type = %s" in where
    assert "runtime_version = %s" in where
    assert params == [
        date(2026, 1, 1),
        date(2026, 1, 31),
        "Kimi-K3",
        "unique-prompts",
        "MI355X",
        "vllm-0.11",
    ]


def test_batch_size_is_bounded() -> None:
    from scripts.backfill_results import read_source_rows

    with pytest.raises(BackfillError, match="batch_size"):
        read_source_rows(object(), batch_size=0)
    with pytest.raises(BackfillError, match="batch_size"):
        read_source_rows(object(), batch_size=10_001)


def test_manifest_duplicate_identity_is_refused(tmp_path: Path) -> None:
    experiment = _experiment()
    normalized = normalize_experiment(experiment)
    metric = _metric(normalized["identity_hash"])
    with pytest.raises(BackfillError, match="même identité"):
        bundle_from_rows([experiment, experiment], [metric], tmp_path / "dup")


def _prepare_database(dsn: str) -> None:
    import psycopg

    from scripts.db.create_experiments_table import DDL_STATEMENTS as EXPERIMENTS_DDL
    from scripts.db.create_metrics_table import DDL_STATEMENTS as METRICS_DDL

    connection: Any = psycopg.connect(dsn)
    try:
        for statement in (*EXPERIMENTS_DDL, *METRICS_DDL):
            connection.execute(statement)
        row = connection.execute("SELECT count(*) FROM experiments").fetchone()
        if row is None or row[0]:
            pytest.skip("la base de test n'est pas vide ; test destructif refusé")
        connection.commit()
    finally:
        connection.close()


def _clear_database(dsn: str) -> None:
    import psycopg

    connection: Any = psycopg.connect(dsn)
    try:
        connection.execute("DELETE FROM metrics")
        connection.execute("DELETE FROM experiments")
        connection.commit()
    finally:
        connection.close()


@pytest.fixture
def isolated_backfill_databases() -> Any:
    """Prépare deux bases vides et les nettoie après le test."""
    _prepare_database(SOURCE_DSN)
    _prepare_database(TARGET_DSN)
    try:
        yield
    finally:
        _clear_database(SOURCE_DSN)
        _clear_database(TARGET_DSN)


@pytest.mark.skipif(not SOURCE_DSN or not TARGET_DSN, reason="DSN de test non fournis")
def test_two_isolated_databases_export_import_resume_and_collision(
    tmp_path: Path, isolated_backfill_databases: Any
) -> None:
    import psycopg

    experiment = _experiment()
    metric = _metric(normalize_experiment(experiment)["identity_hash"])
    connection: Any = psycopg.connect(SOURCE_DSN)
    try:
        row = connection.execute(
            """
            INSERT INTO experiments (
                model_name, gpu_type, num_gpus, max_system_replicas, runtime_version,
                dataset, runtime_config, benchmark_tool, run_date, system_config, dataset_config
            ) VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s, %s::jsonb, %s::jsonb)
            RETURNING id
            """,
            (
                experiment["model_name"],
                experiment["gpu_type"],
                experiment["num_gpus"],
                experiment["max_system_replicas"],
                experiment["runtime_version"],
                experiment["dataset"],
                json.dumps(experiment["runtime_config"]),
                experiment["benchmark_tool"],
                experiment["run_date"],
                json.dumps(experiment["system_config"]),
                json.dumps(experiment["dataset_config"]),
            ),
        ).fetchone()
        if row is None:
            raise AssertionError("identifiant d'expérience source absent")
        experiment_id = row[0]
        columns = ("experiment_id", *METRIC_VALUE_FIELDS)
        placeholders = [
            "%s::jsonb" if column in {"ttft_ms", "itl_ms", "request_latency_ms"} else "%s"
            for column in columns
        ]
        values = [experiment_id]
        for column in METRIC_VALUE_FIELDS:
            value = metric[column]
            if column in {"ttft_ms", "itl_ms", "request_latency_ms"}:
                value = json.dumps(value)
            values.append(value)
        connection.execute(
            f"INSERT INTO metrics ({', '.join(columns)}) VALUES ({', '.join(placeholders)})",
            values,
        )
        connection.commit()
    finally:
        connection.close()
    bundle_dir = tmp_path / "bundle"
    from scripts.backfill_results import export_bundle, import_bundle

    export_bundle(SOURCE_DSN, bundle_dir)
    dry_run = import_bundle(bundle_dir, TARGET_DSN, checkpoint_dir=tmp_path / "cp")
    assert dry_run["applied"] is False
    assert dry_run["summary"]["new_experiments"] == 1
    assert dry_run["summary"]["metric_adds"] == 1
    assert not Path(dry_run["checkpoint"]).exists()
    target: Any = psycopg.connect(TARGET_DSN)
    try:
        empty_row = target.execute("SELECT count(*) FROM experiments").fetchone()
        assert empty_row is not None and empty_row[0] == 0
    finally:
        target.close()
    first = import_bundle(bundle_dir, TARGET_DSN, apply=True, checkpoint_dir=tmp_path / "cp")
    assert first["applied"] is True
    assert first["summary"]["new_experiments"] == 1
    assert first["summary"]["metric_adds"] == 1
    target: Any = psycopg.connect(TARGET_DSN)
    try:
        experiments_row = target.execute("SELECT count(*) FROM experiments").fetchone()
        metrics_row = target.execute("SELECT count(*) FROM metrics").fetchone()
        assert experiments_row is not None and experiments_row[0] == 1
        assert metrics_row is not None and metrics_row[0] == 1
    finally:
        target.close()
    second = import_bundle(bundle_dir, TARGET_DSN, apply=True, checkpoint_dir=tmp_path / "cp")
    assert second["summary"]["metric_adds"] == 0
    assert second["summary"]["metric_identical"] == 1
    resumed = import_bundle(
        bundle_dir,
        TARGET_DSN,
        apply=True,
        checkpoint_dir=tmp_path / "cp",
        resume=True,
    )
    assert resumed["already_applied"] is True
    for name, changed in (("run_date", date(2026, 1, 3)), ("benchmark_tool", "other-tool")):
        extra_level = tmp_path / f"changed-{name}"
        bundle_from_rows(
            [{**experiment, name: changed}], [{**metric, "concurrency": 2}], extra_level
        )
        with pytest.raises(CollisionError, match="provenance"):
            import_bundle(extra_level, TARGET_DSN, apply=True, checkpoint_dir=tmp_path / "cp")
    target = psycopg.connect(TARGET_DSN)
    try:
        target.execute("UPDATE metrics SET requests_per_second = requests_per_second + 1")
        target.commit()
    finally:
        target.close()
    with pytest.raises(CollisionError):
        import_bundle(bundle_dir, TARGET_DSN, apply=True, checkpoint_dir=tmp_path / "cp2")
    target = psycopg.connect(TARGET_DSN)
    try:
        experiments_row = target.execute("SELECT count(*) FROM experiments").fetchone()
        metrics_row = target.execute("SELECT count(*) FROM metrics").fetchone()
        assert experiments_row is not None and experiments_row[0] == 1
        assert metrics_row is not None and metrics_row[0] == 1
    finally:
        target.close()


def test_unpublishable_filter_is_refused_before_bundle_creation(tmp_path: Path) -> None:
    experiment = _experiment()
    identity_hash = normalize_experiment(experiment)["identity_hash"]
    output = tmp_path / "unsafe-filter"
    with pytest.raises(BackfillError, match="non publiable"):
        bundle_from_rows(
            [experiment],
            [_metric(identity_hash)],
            output,
            filters={"dataset": "postgresql://user:pass@host/db"},
        )
    assert not output.exists()


def test_unpublishable_filter_is_refused_before_export_connection(tmp_path: Path) -> None:
    from scripts.backfill_results import export_bundle

    with pytest.raises(BackfillError, match="non publiable"):
        export_bundle(
            "postgresql://unreachable.invalid/db",
            tmp_path / "unsafe-export",
            dataset="user@host",
        )


def test_decimal_metric_precision_survives_the_bundle(tmp_path: Path) -> None:
    from decimal import Decimal

    experiment = _experiment()
    identity_hash = normalize_experiment(experiment)["identity_hash"]
    precise = Decimal("0.123456789012345678901234567890")
    metric = _metric(identity_hash) | {"requests_per_second": precise}
    output = tmp_path / "decimal-precision"
    bundle_from_rows([experiment], [metric], output)
    raw = (output / "metrics.jsonl").read_text(encoding="utf-8")
    assert "0.12345678901234567890123456789" in raw
    loaded = load_bundle(output)
    assert loaded.metrics[0]["requests_per_second"] == precise


def test_decimal_json_is_canonical_and_exact() -> None:
    from decimal import Decimal

    assert canonical_json({"value": Decimal("1.10")}) == '{"value":1.1}'
    assert canonical_json({"value": Decimal("1E+3")}) == '{"value":1000}'
    assert canonical_json({"value": Decimal("-0.000")}) == '{"value":0}'


def test_unique_constraint_query_requires_valid_and_ready_indexes() -> None:
    from scripts.backfill_results import _unique_constraints

    class _Cursor:
        def __init__(self) -> None:
            self.sql = ""

        def execute(self, sql: str, params: tuple[Any, ...] | None = None) -> None:
            self.sql = sql

        def fetchall(self) -> list[dict[str, Any]]:
            return []

    class _Connection:
        def __init__(self) -> None:
            self.cursor_instance = _Cursor()

        def cursor(self, **_kwargs: Any) -> _Cursor:
            return self.cursor_instance

    connection = _Connection()
    assert _unique_constraints(connection, "metrics") == []
    assert "indisvalid" in connection.cursor_instance.sql
    assert "indisready" in connection.cursor_instance.sql


@pytest.mark.skipif(not TARGET_DSN, reason="DSN de test non fourni")
def test_capability_schema_refused_before_any_transfer() -> None:
    import psycopg
    from psycopg import sql

    from scripts.backfill_results import assert_schema

    cases = (
        ("capability", "capability text", "id uuid"),
        ("generation_metrics", "", "generation_metrics jsonb"),
        *(
            (payload, "capability text", f"generation_metrics jsonb, {payload} jsonb")
            for payload in ("embedding_metrics", "rerank_metrics", "decision_metrics")
        ),
    )
    with psycopg.connect(TARGET_DSN) as conn:
        for name, extra_experiment, metrics_columns in cases:
            for destination in (False, True):
                with conn.transaction(force_rollback=True):
                    namespace = f"layout_{name}_{uuid.uuid4().hex}"
                    conn.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(namespace)))
                    conn.execute(
                        sql.SQL("SET LOCAL search_path TO {}").format(sql.Identifier(namespace))
                    )
                    experiments_sql = "CREATE TABLE experiments (id uuid"
                    if extra_experiment:
                        experiments_sql += f", {extra_experiment}"
                    conn.execute(experiments_sql + ")")
                    conn.execute(f"CREATE TABLE metrics ({metrics_columns})")
                    with pytest.raises(BackfillError, match="verified mapping"):
                        assert_schema(conn, destination=destination)


@pytest.mark.skipif(not SOURCE_DSN or not TARGET_DSN, reason="DSN de test non fournis")
def test_mi355x_launches_survive_writer_and_replayed_backfill(
    tmp_path: Path, isolated_backfill_databases: Any
) -> None:
    import psycopg
    from pydantic import SecretStr

    from apps.engine.constants import DATASETS_SETTINGS_PATH
    from apps.engine.domains.benchmarks.database import build_experiment_record, write_records
    from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml
    from apps.engine.domains.campaigns.profiles import (
        apply_campaign_profile,
        load_campaign_profiles,
    )
    from apps.engine.domains.scheduling.dropzone import validate_manifest
    from apps.engine.infra.file_loader import (
        load_system_metadata_from_yml,
        write_system_metadata_to_file,
    )
    from apps.engine.settings import ProjectSettings
    from scripts.backfill_results import export_bundle, import_bundle
    from scripts.mi355x import predictor_fragment
    from tests.engine.domains.benchmarks.test_database import _benchmark

    dataset_name = "unique-prompts-smoke"
    dataset = load_datasets_from_yml(DATASETS_SETTINGS_PATH)[dataset_name]
    records = []
    source = tmp_path / "manifest.yaml"
    saved = tmp_path / "system_metadata.yml"
    for profile in load_campaign_profiles():
        if not profile.ready:
            continue
        service = predictor_fragment(profile, f"{profile.engine_family}-v1.0.0")
        service["status"] = {"url": "https://service.invalid"}
        source.write_text(yaml.safe_dump({"kind": "InferenceService", **service}))
        metadata = apply_campaign_profile(validate_manifest(source), profile)
        write_system_metadata_to_file(metadata, saved)
        records.append(
            build_experiment_record(
                metadata=load_system_metadata_from_yml(saved),
                dataset=dataset,
                dataset_name=dataset_name,
                run_date=date(2026, 1, 1),
                benchmarks={"benchmarks": [_benchmark(1)]},
                postgres_metrics_layout="typed",
                guidellm_tokenizer="tokenizers/cl100k_base",
            )
        )
    settings = ProjectSettings(
        _env_file=None,
        postgres_dsn=SecretStr(SOURCE_DSN),
        postgres_schema="public",
        postgres_metrics_layout="typed",
    )
    from scripts.db.create_measurement_history import create_measurement_history

    write_records(records, settings)
    with psycopg.connect(SOURCE_DSN) as db:
        create_measurement_history(db, commit=False)
        create_measurement_history(db, commit=False)
        initial = db.execute(
            "SELECT count(*), count(experiment_snapshot->>'manifest_sha256') "
            "FROM measurement_history h JOIN experiments e ON h.source_experiment_id = e.id"
        ).fetchone()
        assert initial == (len(records), len(records))
        # Simulate the former snapshot schema for one pinned observation.
        db.execute(
            "UPDATE measurement_history SET experiment_snapshot = "
            "experiment_snapshot - 'manifest_sha256' WHERE source_metric_id = "
            "(SELECT min(id) FROM metrics)"
        )
        create_measurement_history(db)
        assert db.execute(
            "SELECT experiment_snapshot ? 'manifest_sha256' FROM measurement_history "
            "WHERE source_metric_id = (SELECT min(id) FROM metrics)"
        ).fetchone() == (False,)

    # A repeat replaces current metrics, while both observations survive.
    write_records(records, settings)
    with psycopg.connect(SOURCE_DSN) as db:
        count = db.execute(
            "SELECT count(*) FROM measurement_history h "
            "JOIN experiments e ON h.source_experiment_id = e.id"
        ).fetchone()
        assert count == (2 * len(records),)
        check = db.execute(
            "SELECT count(*) FROM measurement_history h JOIN experiments e "
            "ON h.source_experiment_id = e.id "
            "WHERE h.experiment_snapshot->>'manifest_sha256' = e.system_config->>'manifest_sha256'"
        ).fetchone()
        assert check == (2 * len(records) - 1,)
        with pytest.raises(psycopg.errors.UniqueViolation), db.transaction():
            db.execute("CREATE TEMP TABLE saved_metric AS SELECT * FROM metrics LIMIT 1")
            db.execute("DELETE FROM metrics WHERE id IN (SELECT id FROM saved_metric)")
            db.execute("INSERT INTO metrics OVERRIDING SYSTEM VALUE SELECT * FROM saved_metric")
        with pytest.raises(psycopg.errors.UniqueViolation), db.transaction():
            db.execute("UPDATE metrics SET successful_requests = successful_requests + 1")
            create_measurement_history(db, commit=False)
    bundle = tmp_path / "profiles"
    export_bundle(SOURCE_DSN, bundle)
    for apply, count in [(False, len(records)), (True, len(records)), (True, 0)]:
        result = import_bundle(bundle, TARGET_DSN, apply=apply, checkpoint_dir=tmp_path / "cp")
        assert result["summary"]["new_experiments"] == count
        assert result["summary"]["metric_adds"] == count
    query = """
        SELECT model_name, gpu_type, num_gpus, max_system_replicas, runtime_version, dataset,
               runtime_config, system_config->>'manifest_sha256', system_config->'extra_args',
               m.concurrency
        FROM experiments e JOIN metrics m ON e.id = m.experiment_id
        ORDER BY runtime_config->>'campaign_recipe_sha256'
    """
    with psycopg.connect(SOURCE_DSN) as src, psycopg.connect(TARGET_DSN) as dst:
        source_rows = src.execute(query).fetchall()
        assert len(source_rows) == len(records)
        assert dst.execute(query).fetchall() == source_rows


def test_backfill_rejects_malformed_or_conflicting_campaign_hashes() -> None:
    for bad in ("not-a-hash", "0" * 63, {"nested": "bad"}, None):
        row = _experiment()
        row["system_config"]["manifest_sha256"] = bad
        with pytest.raises(UnsupportedConfigError):
            normalize_experiment(row)
    row = _experiment()
    row["runtime_config"]["campaign_recipe_sha256"] = "a" * 64
    row["system_config"]["campaign_recipe_sha256"] = "b" * 64
    with pytest.raises(UnsupportedConfigError, match="incohérent"):
        normalize_experiment(row)
    row = _experiment()
    row["system_config"]["extra_args"] = {"manifest_sha256": "a" * 64}
    with pytest.raises(UnsupportedConfigError):
        normalize_experiment(row)
