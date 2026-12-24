"""Tests de l'identité d'exécution et de la configuration canonique.

Les exemples synthétiques figent séparément les clés Atlas et les clés du
format de référence. La configuration historique du contrat 003 reste une
reconstruction locale.
"""

from __future__ import annotations

import json
import re
from dataclasses import FrozenInstanceError
from types import SimpleNamespace
from typing import Any

import pytest
from pydantic import ValidationError

from apps.engine.constants import SERVED_MODEL_NAME_PATTERN
from apps.engine.models.reference_identity import (
    REFERENCE_RESIDUAL_IDENTITY_FIELDS,
    ReferenceRuntimeConfig,
    differing_reference_residual_fields,
    reference_engine_family_of,
    reference_parse_runtime,
    reference_residual_identity_fields,
    reference_residual_identity_of,
    reference_runtime_config_key,
    reference_runtime_config_label,
    reference_runtime_config_of,
)
from apps.engine.models.run_identity import (
    RUNTIME_CONFIG_FIELD_NAMES,
    RUNTIME_VERSION_PATTERN,
    ParsedRuntime,
    RuntimeConfig,
    base_model_of,
    canonical_model_name,
    engine_family_of,
    invalid_name_reasons,
    normalize_model_token,
    parse_runtime,
    quant_name_reasons,
    quant_name_token,
    recorded_model_name,
    residual_identity_fields,
    residual_identity_key,
    residual_identity_of,
    runtime_config_key,
    runtime_config_label,
    runtime_config_of,
    weights_family_of,
    weights_path_of,
    weights_precision_of,
)

EXPECTED_RUNTIME_CONFIG_FIELDS = (
    "weights_quantization",
    "kv_cache_dtype",
    "speculative_method",
    "speculative_depth",
    "speculative_attention",
    "enable_prefix_caching",
    "attention_backend",
    "max_num_batched_tokens",
    "enable_chunked_prefill",
    "max_num_seqs",
    "max_num_reqs",
    "max_num_partial_prefills",
    "data_parallel_size",
    "max_model_len",
    "gpu_memory_utilization",
    "limit_mm_per_prompt",
    "limit_mm_only",
    "enforce_eager",
    "enable_async_output",
    "enable_hierarchical_cache",
    "schedule_policy",
    "schedule_conservativeness",
    "sliding_window",
    "scheduler_round_robin",
    "enable_ssm",
    "radix_attention",
    "request_body_amendments",
    "campaign_recipe_sha256",
)

SYSTEM_CONFIG: dict[str, Any] = {
    "model": "/weights/nvidia/Qwen3.8-27B-FP8",
    "model_source": "nvidia/Qwen3.8-27B-FP8",
    "gpu_type": "B300",
    "num_gpus": 2,
    "max_system_replicas": 4,
    "runtime_version": "vllm-openai-v0.8.1",
    "dataset": "swe-bench",
    "benchmark_tool": "vllm-benchmark",
    "run_date": "2026-02-23",
    "dataset_config": {"subset": "verified"},
    "served_model_name": "Qwen/Qwen3.8-27B",
    "overwrite_served_model_name": "qwen3-8-27b",
    "extra_args": {
        "max_model_len": 131072,
        "max_num_seqs": 256,
        "max_num_batched_tokens": 8192,
        "max_num_reqs": 256,
        "max_num_partial_prefills": 2,
        "data_parallel_size": 2,
        "gpu_memory_utilization": 0.9,
        "kv_cache_dtype": "fp8",
        "enable_prefix_caching": True,
        "attention_config": {"backend": "fa4"},
        "speculative_config": {
            "method": "nextn",
            "num_speculative_tokens": 3,
            "attention": "flashmla",
        },
        "enable_chunked_prefill": True,
        "limit_mm_per_prompt": {"image": 2},
        "enforce_eager": False,
        "enable_async_output": True,
        "hicache": True,
        "schedule_policy": "fcfs",
        "schedule_conservativeness": "high",
        "sliding_window": 4096,
        "sri": True,
        "ssm": True,
        "radix": True,
        "request_body_amendments": {"max_tokens": 4096, "temperature": 0},
        "tensor_parallel_size": 2,
        "swap_space": 4,
    },
    "tensor_parallel_size": 2,
    "pipeline_parallel_size": 1,
    "recipes_version": "abc123",
    "metadata_vintage": "2026-01",
}


def _golden_config() -> RuntimeConfig:
    """Configuration riche utilisée pour figer la clé de reconstruction."""
    return RuntimeConfig(
        weights_quantization="fp8",
        kv_cache_dtype="fp8",
        speculative_method="mtp",
        speculative_depth=3,
        speculative_attention="flashmla",
        enable_prefix_caching=True,
        attention_backend="fa4",
        max_num_batched_tokens=8192,
        enable_chunked_prefill=True,
        max_num_seqs=256,
        max_num_reqs=256,
        max_num_partial_prefills=2,
        data_parallel_size=2,
        max_model_len=131072,
        gpu_memory_utilization=0.9,
        limit_mm_per_prompt='{"image":2}',
        limit_mm_only=True,
        enforce_eager=False,
        enable_async_output=True,
        enable_hierarchical_cache=True,
        schedule_policy="fcfs",
        schedule_conservativeness="high",
        sliding_window=4096,
        scheduler_round_robin=True,
        enable_ssm=True,
        radix_attention=True,
        request_body_amendments=("max_tokens=4096", "temperature=0"),
    )


# Reconstruction locale, volontairement différente de la golden de référence.
GOLDEN_RUNTIME_CONFIG_KEY = "698d1f3428cffd4d"


class TestRuntimeSplit:
    @pytest.mark.parametrize(
        ("value", "engine", "version", "flavor"),
        [
            ("vllm-openai-v0.8.1", "vllm", "0.8.1", "openai"),
            ("vllm-v0.8.1", "vllm", "0.8.1", ""),
            ("sglang-v0.4.6", "sglang", "0.4.6", ""),
            ("vllm-v0.8.1-openai", "vllm", "0.8.1", "openai"),
            ("VLLM-OpenAI-V0.8.1", "vllm", "0.8.1", "openai"),
            ("vllm-openai-v0.35.0+rocm101", "vllm", "0.35.0", "openai-rocm101"),
            ("vllm-openai-v0.8.1-cu128", "vllm", "0.8.1", "openai-cu128"),
            ("vllm-v0.8.1-openai-cu128", "vllm", "0.8.1", "openai-cu128"),
            (" vllm-v0.8.1 ", "vllm", "0.8.1", ""),
        ],
    )
    def test_parse_runtime_splits_engine_version_and_flavor(
        self, value: str, engine: str, version: str, flavor: str
    ) -> None:
        parsed = parse_runtime(value)
        assert parsed == ParsedRuntime(engine=engine, version=version, flavor=flavor)

    @pytest.mark.parametrize(
        "value",
        [
            "",
            "nope",
            "vllm-v0.8",
            "vllm-v0.8.1.2",
            "vllm-v0.8.1+",
            "vllm-v0.8.1-",
            "vllm0.8.1",
            None,
            3,
        ],
    )
    def test_parse_runtime_returns_none_on_no_match(self, value: object) -> None:
        assert parse_runtime(value) is None

    def test_engine_family_never_raises(self) -> None:
        assert engine_family_of("vllm-openai-v0.8.1") == "vllm"
        assert engine_family_of("sglang-v0.4.6") == "sglang"
        assert engine_family_of("nope") == ""
        assert engine_family_of(None) == ""

    def test_parsed_runtime_is_frozen(self) -> None:
        parsed = ParsedRuntime(engine="vllm", version="0.8.1")
        with pytest.raises(FrozenInstanceError):
            parsed.__setattr__("engine", "sglang")

    def test_runtime_pattern_is_case_insensitive_and_accepts_both_flavors(self) -> None:
        assert RUNTIME_VERSION_PATTERN.fullmatch("VLLM-OPENAI-V0.8.1") is not None
        assert RUNTIME_VERSION_PATTERN.fullmatch("vllm-v0.8.1") is not None
        assert RUNTIME_VERSION_PATTERN.fullmatch("vllm-openai-v0.8.1") is not None


class TestNameStandard:
    @pytest.mark.parametrize(
        ("raw", "expected"),
        [
            ("Qwen3.8-27B", "qwen3-8-27b"),
            ("Qwen3.8_27B", "qwen3-8-27b"),
            ("Qwen/Qwen3.8-27B", "qwen-qwen3-8-27b"),
            ("  A--B  ", "a-b"),
            ("...", ""),
            ("", ""),
            (None, ""),
        ],
    )
    def test_normalize_model_token(self, raw: object, expected: str) -> None:
        assert normalize_model_token(raw) == expected

    @pytest.mark.parametrize(
        ("name", "weights_path", "expected"),
        [
            ("Qwen/Qwen3.8-27B", None, "qwen3-8-27b"),
            ("nvidia/DeepSeek-V4.1-Flash-1017-NVFP4", None, "deepseek-v4-1-flash-1017-nvfp4"),
            (
                "Qwen3.8-27B",
                "/weights/nvidia/Qwen3.8-27B-NVFP4",
                "qwen3-8-27b-nvfp4",
            ),
            (
                "qwen3-8-27b-fp8",
                "/weights/nvidia/Qwen3.8-27B-NVFP4",
                "qwen3-8-27b-nvfp4",
            ),
            ("qwen3-8-27b-vllm-v0300-tp2-h100", None, "qwen3-8-27b"),
            ("qwen3-8-27b-mtp3-nopc-kvfp8", None, "qwen3-8-27b"),
            ("Qwen3.8-27B", None, "qwen3-8-27b"),
        ],
    )
    def test_canonical_model_name(self, name: str, weights_path: str | None, expected: str) -> None:
        assert canonical_model_name(name, weights_path=weights_path) == expected
        assert re.fullmatch(SERVED_MODEL_NAME_PATTERN, expected) is not None

    def test_canonical_name_strips_org_repetition_and_keeps_versions(self) -> None:
        assert canonical_model_name("deepseek-ai/deepseek-v4") == "deepseek-v4"
        assert (
            canonical_model_name(
                "nvidia-nvidia-qwen3-8", weights_path="/weights/nvidia/Qwen3.8-27B"
            )
            == "qwen3-8"
        )
        assert canonical_model_name("deepseek-v4-1") == "deepseek-v4-1"
        assert canonical_model_name("deepseek-v100") == "deepseek"

    def test_canonical_name_uses_quantization_argument(self) -> None:
        metadata = {
            "served_model_name": "Qwen/Qwen3.8-27B",
            "overwrite_served_model_name": "qwen3-8-27b",
            "model": "/weights/nvidia/Qwen3.8-27B",
            "extra_args": {"quantization": "nvfp4"},
        }
        assert canonical_model_name(metadata) == "qwen3-8-27b-nvfp4"
        assert canonical_model_name(served_model_name="Qwen/Qwen3.8-27B") == "qwen3-8-27b"

    def test_recorded_model_name_prefers_overwrite(self) -> None:
        metadata = {
            "served_model_name": "Qwen/Qwen3.8-27B",
            "overwrite_served_model_name": "qwen3-8-27b",
        }
        assert recorded_model_name(metadata) == "qwen3-8-27b"
        assert recorded_model_name({"served_model_name": "Qwen/Qwen3.8-27B"}) == "Qwen/Qwen3.8-27B"
        assert recorded_model_name({"model_identity": "qwen3-8-27b"}) == "qwen3-8-27b"
        assert recorded_model_name() == ""
        assert (
            recorded_model_name(served_model_name="served", overwrite_served_model_name="overwrite")
            == "overwrite"
        )

    def test_weights_path_of(self) -> None:
        assert weights_path_of({"model": "/weights/a"}) == "/weights/a"
        assert weights_path_of({"extra_args": {"model_source": "org/model"}}) == "org/model"
        assert weights_path_of(SimpleNamespace(model="/weights/b")) == "/weights/b"
        assert weights_path_of(" /weights/c ") == "/weights/c"
        assert weights_path_of({}) == ""

    def test_invalid_name_reasons_clean_name(self) -> None:
        assert invalid_name_reasons("qwen3-8-27b") == []
        assert invalid_name_reasons("deepseek-v4-1-flash-1017-nvfp4") == []

    def test_invalid_name_reasons_rejects_knobs_engines_hardware_and_markers(self) -> None:
        reasons = invalid_name_reasons("qwen3-8-vllm-v0300-tp2-h100")
        assert len(reasons) == 4
        joined = " | ".join(reasons)
        assert "vllm" in joined
        assert "v0300" in joined
        assert "tp2" in joined
        assert "h100" in joined
        assert any("default" in reason for reason in invalid_name_reasons("qwen3-8-default"))
        assert any("mtp3" in reason for reason in invalid_name_reasons("qwen3-8-mtp3"))
        assert any("nopc" in reason for reason in invalid_name_reasons("qwen3-8-nopc"))
        assert any("kvfp8" in reason for reason in invalid_name_reasons("qwen3-8-kvfp8"))
        assert invalid_name_reasons("") == ["nom vide"]

    def test_invalid_name_reasons_accepts_mapping_with_overwrite(self) -> None:
        assert invalid_name_reasons({"overwrite_served_model_name": "qwen3-8-vllm"})
        assert invalid_name_reasons({"overwrite_served_model_name": "qwen3-8-27b"}) == []

    def test_canonical_name_uses_source_quantization_when_path_is_local(self) -> None:
        assert (
            canonical_model_name(
                {
                    "model": "/models/demo",
                    "extra_args": {"model_source": "org/demo-fp8"},
                    "served_model_name": "demo",
                }
            )
            == "demo-fp8"
        )


class TestWeightsFamilyAndPrecision:
    @pytest.mark.parametrize(
        ("weights", "family", "precision"),
        [
            ("/weights/nvidia/Qwen3.8-27B-NVFP4", "qwen3-8-27b", "nvfp4"),
            ("/weights/nvidia/Qwen3.8-27B-FP8_BLOCK", "qwen3-8-27b", "fp8-block"),
            ("/weights/nvidia/Qwen3.8-27B-FP8_E4M3", "qwen3-8-27b", "fp8_e4m3"),
            ("/weights/nvidia/Qwen3.8-27B-FP8", "qwen3-8-27b", "fp8"),
            ("nvidia--Qwen3.8-27B-NVFP4", "qwen3-8-27b", "nvfp4"),
            ("/weights/nvidia/Qwen3.8-27B", "qwen3-8-27b", ""),
        ],
    )
    def test_weights_family_and_precision(self, weights: str, family: str, precision: str) -> None:
        assert weights_family_of(weights) == family
        assert weights_precision_of(weights) == precision

    def test_weights_helpers_accept_metadata(self) -> None:
        metadata = {
            "model": "/weights/nvidia/Qwen3.8-27B-NVFP4",
            "extra_args": {"quantization": "nvfp4"},
        }
        assert weights_family_of(metadata) == "qwen3-8-27b"
        assert weights_precision_of(metadata) == "nvfp4"

    @pytest.mark.parametrize(
        ("value", "expected"),
        [
            ("NVFP4", "nvfp4"),
            ("FP8", "fp8"),
            ("FP8_DYNAMIC", "fp8-dynamic"),
            ("FP8_E4M3", "fp8-e4m3"),
            ("FP8-BLOCK", "fp8-block"),
            ("", ""),
            (None, ""),
        ],
    )
    def test_quant_name_token(self, value: object, expected: str) -> None:
        assert quant_name_token(value) == expected

    @pytest.mark.parametrize(
        ("name", "path", "expected_count"),
        [
            ("qwen3-8-27b-nvfp4", "/weights/Qwen3.8-27B-NVFP4", 0),
            ("qwen3-8-27b", "/weights/Qwen3.8-27B-NVFP4", 1),
            ("qwen3-8-27b-fp8", "/weights/Qwen3.8-27B-NVFP4", 1),
            ("qwen3-8-27b-nvfp4", "", 0),
        ],
    )
    def test_quant_name_reasons(self, name: str, path: str, expected_count: int) -> None:
        reasons = quant_name_reasons(name, weights_path=path)
        assert len(reasons) == expected_count

    def test_quant_name_reasons_accepts_metadata(self) -> None:
        metadata = {
            "served_model_name": "qwen3-8-27b-nvfp4",
            "model": "/weights/Qwen3.8-27B-NVFP4",
            "extra_args": {"quantization": "nvfp4"},
        }
        assert quant_name_reasons(metadata) == []

    def test_base_model_of(self) -> None:
        assert base_model_of("qwen3-8-27b-nvfp4") == "qwen3-8-27b"
        assert base_model_of("qwen3-8-27b-fp8-block") == "qwen3-8-27b"
        assert base_model_of("/weights/nvidia--Qwen3.8-27B-NVFP4") == "qwen3-8-27b"
        assert base_model_of("qwen3-8-27b-vllm-tp2") == "qwen3-8-27b"


class TestRuntimeConfig:
    def test_fields_in_contract_order(self) -> None:
        assert len(EXPECTED_RUNTIME_CONFIG_FIELDS) == 28
        assert RUNTIME_CONFIG_FIELD_NAMES == EXPECTED_RUNTIME_CONFIG_FIELDS
        assert tuple(RuntimeConfig.model_fields) == EXPECTED_RUNTIME_CONFIG_FIELDS

    def test_weights_quantization_is_required(self) -> None:
        assert RuntimeConfig.model_fields["weights_quantization"].is_required()
        with pytest.raises(ValidationError):
            RuntimeConfig.model_validate({})

    def test_extra_field_is_forbidden_and_model_is_frozen(self) -> None:
        with pytest.raises(ValidationError):
            RuntimeConfig.model_validate({"weights_quantization": "fp8", "unknown": "x"})
        config = RuntimeConfig(weights_quantization="fp8")
        with pytest.raises(ValidationError):
            config.__setattr__("kv_cache_dtype", "fp8")

    def test_defaults_are_neutral(self) -> None:
        config = RuntimeConfig(weights_quantization="fp8")
        assert config.kv_cache_dtype == "default"
        assert config.speculative_method == "default"
        assert config.speculative_depth is None
        assert config.max_num_seqs is None
        assert config.enable_prefix_caching is False
        assert config.limit_mm_per_prompt == "default"
        assert config.request_body_amendments == ()

    def test_validators_normalize_quantization_and_aliases(self) -> None:
        config = RuntimeConfig(
            weights_quantization="NVFP4",
            speculative_method="nextn",
            attention_backend="triton_attn",
            limit_mm_per_prompt='{"image": 2}',
            request_body_amendments={"max_tokens": 4096, "temperature": 0},
        )
        assert config.weights_quantization == "nvfp4"
        assert config.speculative_method == "mtp"
        assert config.attention_backend == "triton"
        assert config.limit_mm_per_prompt == '{"image":2}'
        assert config.request_body_amendments == ("max_tokens=4096", "temperature=0")
        assert (
            RuntimeConfig(
                weights_quantization="fp8", attention_backend="FLASHMLA_SPARSE"
            ).attention_backend
            == "flashmla"
        )
        assert (
            RuntimeConfig(weights_quantization="fp8", attention_backend="fa4").attention_backend
            == "fa4"
        )

    def test_runtime_config_of_rich_system_config(self) -> None:
        config = runtime_config_of(SYSTEM_CONFIG)
        assert config.weights_quantization == "fp8"
        assert config.kv_cache_dtype == "fp8"
        assert config.speculative_method == "mtp"
        assert config.speculative_depth == 3
        assert config.speculative_attention == "flashmla"
        assert config.enable_prefix_caching is True
        assert config.attention_backend == "fa4"
        assert config.max_num_batched_tokens == 8192
        assert config.enable_chunked_prefill is True
        assert config.max_num_seqs == 256
        assert config.max_num_reqs == 256
        assert config.max_num_partial_prefills == 2
        assert config.data_parallel_size == 2
        assert config.max_model_len == 131072
        assert config.gpu_memory_utilization == pytest.approx(0.9)
        assert config.limit_mm_per_prompt == '{"image":2}'
        assert config.limit_mm_only is True
        assert config.enforce_eager is False
        assert config.enable_async_output is True
        assert config.enable_hierarchical_cache is True
        assert config.schedule_policy == "fcfs"
        assert config.schedule_conservativeness == "high"
        assert config.sliding_window == 4096
        assert config.scheduler_round_robin is True
        assert config.enable_ssm is True
        assert config.radix_attention is True
        assert config.request_body_amendments == (
            "max_tokens=4096",
            "temperature=0",
        )

    def test_runtime_config_of_is_idempotent(self) -> None:
        config = runtime_config_of(SYSTEM_CONFIG)
        assert runtime_config_of(config) is config

    def test_top_level_value_wins_over_nested_extra_args(self) -> None:
        config = runtime_config_of(
            {"max_num_seqs": 1, "extra_args": {"max_num_seqs": 2, "swap_space": 4}}
        )
        assert config.max_num_seqs == 1

    def test_extra_args_can_be_a_list_of_cli_arguments(self) -> None:
        config = runtime_config_of(
            {
                "extra_args": [
                    "--max-num-seqs",
                    "32",
                    "--enable-prefix-caching",
                    "--kv-cache-dtype=fp8",
                ]
            }
        )
        assert config.max_num_seqs == 32
        assert config.enable_prefix_caching is True
        assert config.kv_cache_dtype == "fp8"

    def test_runtime_config_of_aliases_and_negations(self) -> None:
        config = runtime_config_of(
            {
                "mnbt": 4096,
                "seqs": 64,
                "reqs": 128,
                "lpt": 2,
                "dp": 2,
                "ctx": 32768,
                "mem": 0.8,
                "kv": "fp8",
                "prefix": True,
                "attn": "fa4",
                "chunked": True,
                "lmonly": True,
                "async": True,
                "hicache": True,
                "sched": "fcfs",
                "swa": 2048,
                "sri": True,
                "ssm": True,
                "radix": True,
            }
        )
        assert config.max_num_batched_tokens == 4096
        assert config.max_num_seqs == 64
        assert config.max_num_reqs == 128
        assert config.max_num_partial_prefills == 2
        assert config.data_parallel_size == 2
        assert config.max_model_len == 32768
        assert config.gpu_memory_utilization == pytest.approx(0.8)
        assert config.kv_cache_dtype == "fp8"
        assert config.enable_prefix_caching is True
        assert config.attention_backend == "fa4"
        assert config.enable_chunked_prefill is True
        assert config.limit_mm_only is True
        assert config.enable_async_output is True
        assert config.enable_hierarchical_cache is True
        assert config.schedule_policy == "fcfs"
        assert config.sliding_window == 2048
        assert config.scheduler_round_robin is True
        assert config.enable_ssm is True
        assert config.radix_attention is True
        assert runtime_config_of({"nopc": True}).enable_prefix_caching is False
        assert runtime_config_of({"no_chunked_prefill": True}).enable_chunked_prefill is False

    def test_empty_system_config_is_all_defaults(self) -> None:
        config = runtime_config_of({})
        assert config.weights_quantization == "default"
        assert config.model_dump(exclude={"weights_quantization"}) == {
            field: RuntimeConfig.model_fields[field].default
            for field in EXPECTED_RUNTIME_CONFIG_FIELDS
            if field not in {"weights_quantization", "campaign_recipe_sha256"}
        }


class TestRuntimeConfigKeyAndLabel:
    def test_key_is_16_hex_and_deterministic(self) -> None:
        config = _golden_config()
        key = runtime_config_key(config)
        assert len(key) == 16
        assert re.fullmatch(r"[0-9a-f]{16}", key) is not None
        assert key == runtime_config_key(config)
        assert key == runtime_config_key(config.model_dump())
        assert runtime_config_key(config) != runtime_config_key(
            config.model_copy(update={"weights_quantization": "nvfp4"})
        )

    def test_golden_key_is_a_local_reconstruction(self) -> None:
        # La golden de référence n'est pas recopiée : le corpus privé ne
        # fournit pas la configuration qui l'a produite.
        assert runtime_config_key(_golden_config()) == GOLDEN_RUNTIME_CONFIG_KEY

    def test_label_hides_weights_quantization(self) -> None:
        config = _golden_config()
        label = runtime_config_label(config)
        assert "weights_quantization" not in label
        assert "quant" not in label
        assert "spec=mtp" in label
        assert "attn=fa4" in label
        assert "ctx=131072" in label
        assert runtime_config_label({"weights_quantization": "fp8"}) == "default"
        assert runtime_config_label({}) == "default"

    def test_boolean_and_homograph_string_amendments_are_distinct(self) -> None:
        boolean = runtime_config_key({"request_body_amendments": {"x": True}})
        text = runtime_config_key({"request_body_amendments": {"x": "true"}})
        assert boolean != text

    def test_negated_prefix_caching_aliases_share_runtime_identity(self) -> None:
        positive = runtime_config_key({"enable_prefix_caching": True})
        assert positive == runtime_config_key({"no_prefix_caching": False})
        assert positive == runtime_config_key({"disable_prefix_caching": False})

    def test_overflowing_text_is_ignored(self) -> None:
        config = runtime_config_of({"max_num_seqs": "1e999"})
        assert config.max_num_seqs is None


class TestResidualIdentity:
    def test_residual_fields_exclude_axes_and_runtime_config(self) -> None:
        fields = residual_identity_fields(SYSTEM_CONFIG)
        for expected in (
            "extra_args",
            "metadata_vintage",
            "pipeline_parallel_size",
            "recipes_version",
            "tensor_parallel_size",
        ):
            assert expected in fields
        for excluded in (
            "dataset",
            "dataset_config",
            "gpu_type",
            "num_gpus",
            "runtime_version",
            "max_num_seqs",
            "kv_cache_dtype",
            "attention_config",
            "speculative_config",
            "hicache",
            "benchmark_tool",
            "run_date",
        ):
            assert excluded not in fields

    def test_residual_identity_filters_consumed_extra_args(self) -> None:
        identity = residual_identity_of(SYSTEM_CONFIG)
        assert identity["extra_args"] == {"swap_space": 4}
        assert identity["recipes_version"] == "abc123"
        assert identity["metadata_vintage"] == "2026-01"
        assert identity["tensor_parallel_size"] == 2
        assert identity["pipeline_parallel_size"] == 1
        assert "swap_space" not in identity
        assert "dataset" not in identity
        assert "max_num_seqs" not in identity

    def test_residual_identity_keeps_unconsumed_args_only(self) -> None:
        identity = residual_identity_of(
            {
                "extra_args": {
                    "swap_space": 4,
                    "seed": 42,
                    "max_num_seqs": 128,
                    "quantization": "fp8",
                }
            }
        )
        assert identity["extra_args"] == {"seed": 42, "swap_space": 4}

    def test_residual_identity_is_stable_across_key_order(self) -> None:
        first = residual_identity_key(
            {"recipes_version": "abc123", "extra_args": {"seed": 42, "swap_space": 4}}
        )
        second = residual_identity_key(
            {"extra_args": {"swap_space": 4, "seed": 42}, "recipes_version": "abc123"}
        )
        assert first == second
        assert first != residual_identity_key(
            {"recipes_version": "abc123", "extra_args": {"seed": 43, "swap_space": 4}}
        )

    def test_known_residual_fields_are_sorted_and_axis_free(self) -> None:
        fields = residual_identity_fields()
        assert fields == tuple(sorted(fields))
        for excluded in ("dataset", "runtime_version", "weights_quantization", "run_date"):
            assert excluded not in fields

    def test_speculative_settings_not_in_identity_stay_residual(self) -> None:
        block = {
            "speculative_config": {
                "method": "dspark",
                "num_speculative_tokens": 5,
                "rejection_sample_method": "block",
            }
        }
        synthetic = {
            "speculative_config": {
                "rejection_sample_method": "synthetic",
                "num_speculative_tokens": 5,
                "method": "dspark",
            }
        }

        assert runtime_config_key(block) == runtime_config_key(synthetic)
        assert residual_identity_key(block) != residual_identity_key(synthetic)
        assert residual_identity_key(block) == residual_identity_key(
            {
                "speculative_config": {
                    "rejection_sample_method": "block",
                    "method": "dspark",
                    "num_speculative_tokens": 5,
                }
            }
        )

    def test_negated_prefix_caching_aliases_share_residual_identity(self) -> None:
        assert residual_identity_key({"enable_prefix_caching": True}) == residual_identity_key(
            {"no_prefix_caching": False}
        )

    def test_null_root_field_does_not_move_nested_value(self) -> None:
        assert residual_identity_key(
            {"seed": None, "extra_args": {"seed": 42}}
        ) == residual_identity_key({"extra_args": {"seed": 42}})

    def test_residual_identity_excludes_sweep_stop_and_guidellm_tokenizer(self) -> None:
        base = {"recipes_version": "abc123", "tensor_parallel_size": 2}
        enriched = {
            **base,
            "guidellm_tokenizer": "tokenizers/cl100k_base",
            "sweep_stop": {
                "stopped": True,
                "expectation": "custom",
                "max_itl_ms": 33.5,
                "min_prefill_speed_tok_s": 1250.0,
                "stopped_after": 4,
                "skipped_levels": [8, 16],
                "levels": [],
            },
        }
        assert runtime_config_key(enriched) == runtime_config_key(base)
        assert residual_identity_of(enriched) == residual_identity_of(base)
        assert residual_identity_key(enriched) == residual_identity_key(base)
        assert "sweep_stop" not in residual_identity_fields(enriched)
        assert "guidellm_tokenizer" not in residual_identity_fields(enriched)

    def test_legacy_manifest_metadata_does_not_split_residual_identity(self) -> None:
        first = {"manifest_sha256": "a" * 64, "recipes_version": "legacy"}
        second = {"manifest_sha256": "b" * 64, "recipes_version": "legacy"}
        assert residual_identity_of(first) == residual_identity_of(second)
        assert residual_identity_key(first) == residual_identity_key(second)
        assert "manifest_sha256" not in residual_identity_fields(first)

    def test_campaign_manifest_metadata_remains_in_residual_identity(self) -> None:
        first = {
            "campaign_recipe_sha256": "c" * 64,
            "manifest_sha256": "a" * 64,
        }
        second = {**first, "manifest_sha256": "b" * 64}
        assert residual_identity_of(first)["manifest_sha256"] == "a" * 64
        assert residual_identity_of(second)["manifest_sha256"] == "b" * 64
        assert residual_identity_key(first) != residual_identity_key(second)


def test_amendment_flags_and_historical_pairs_share_a_key() -> None:
    canonical = ["flag", "max_tokens=4096", "temperature=0"]
    for raw in (
        [["temperature", "0"], ["max_tokens", "4096"], ["flag", ""]],
        {"max_tokens": 4096, "flag": "", "temperature": 0},
        list(reversed(canonical)),
    ):
        config = runtime_config_of({"request_body_amendments": raw})
        assert list(config.request_body_amendments) == canonical
        assert runtime_config_key(config) == runtime_config_key(
            {"request_body_amendments": canonical}
        )


class TestReferenceRuntimeConfig:
    @pytest.mark.parametrize(
        ("runtime", "expected"),
        [
            ("vllm-openai-v0.35.0+Build-A", ParsedRuntime("vllm-openai", "0.35.0", "Build-A")),
            ("SGLangv1.2rc3", ParsedRuntime("SGLang", "1.2rc3")),
            ("other-v1.2.3.4-rc1", ParsedRuntime("other", "1.2.3.4", "rc1")),
            ("vllm-v2", None),
            ("sglang-latest", None),
        ],
    )
    def test_runtime_split(self, runtime: str, expected: ParsedRuntime | None) -> None:
        assert reference_parse_runtime(runtime) == expected
        assert reference_engine_family_of(runtime) == (expected.engine if expected else "")

    def test_default_wire_format_and_native_identity_are_distinct(self) -> None:
        config = reference_runtime_config_of({})
        fields = config.model_dump(mode="json", exclude_none=True)
        assert len(fields) == 27
        assert fields.pop("request_body_amendments") == []
        assert set(fields.values()) == {"default"}
        assert reference_runtime_config_label(config) == "default"
        assert reference_runtime_config_key(config) == "7830765182d77f09"
        assert runtime_config_key({}) == "364ba77e2b603ef4"
        with pytest.raises(ValidationError):
            config.__setattr__("max_num_seqs", "12")
        with pytest.raises(ValidationError):
            ReferenceRuntimeConfig.model_validate(runtime_config_of({}).model_dump())
        with pytest.raises(ValidationError):
            ReferenceRuntimeConfig.model_validate({**config.model_dump(), "new_option": "x"})
        native: Any = runtime_config_of({})
        with pytest.raises(TypeError, match="ReferenceRuntimeConfig"):
            reference_runtime_config_key(native)

    def test_synthetic_sglang_projection_keeps_unconsumed_extras(self) -> None:
        source = {
            "extra_args": {
                "speculative_algorithm": "NEXTN",
                "speculative_num_steps": 3,
                "chunked_prefill_size": 16384,
                "max_running_requests": 128,
                "mem_fraction_static": 0.88,
                "context_length": 131072,
                "kv-cache-dtype": "fp8_e4m3",
                "attention-backend": "aiter",
            }
        }
        config = reference_runtime_config_of(source)
        assert reference_runtime_config_key(config) == "d057cb5befbf7365"
        assert runtime_config_key(source) == "afef5de5d9642e56"
        assert reference_runtime_config_label(config) == (
            "mtp · specsteps 3 · chunk 16384 · seqs 128 · ctx 131072 · mem 0.88"
        )
        assert reference_residual_identity_fields(source) == {
            **reference_residual_identity_fields({}),
            "extra_args.kv_cache_dtype": "fp8_e4m3",
            "extra_args.attention_backend": "aiter",
        }

    def test_all_options_in_label_order_and_extension_roundtrip(self) -> None:
        source = {
            "model": "demo-nvfp4",
            "kv_cache_dtype": "FP8",
            "speculative_method": "EAGLE",
            "speculative_num_tokens": 2,
            "enable_prefix_caching": False,
            "attention_backend": "TRITON_ATTN",
            "max_num_batched_tokens": 8192,
            "max_num_seqs": 128,
            "max_num_reqs": 64,
            "long_prefill_token_threshold": 512,
            "data_parallel_size": 2,
            "max_model_len": 32768,
            "gpu_memory_utilization": "0.90",
            "limit_mm_per_prompt": '{"image": 2}',
            "async_scheduling": True,
            "request_body_amendments": ["z=1", "a=2", "z=1"],
            "extra_args": {
                "speculative-num-steps": 4,
                "speculative_attention_mode": "decode",
                "chunked_prefill_size": 1024,
                "language_model_only": True,
                "enforce_eager": "true",
                "enable_hierarchical_cache": "TRUE",
                "hicache_size": 8,
                "schedule_policy": "fcfs",
                "schedule_conservativeness": "0.8",
                "swa_full_tokens_ratio": "0.7",
                "scheduler_recv_interval": 2,
                "mamba_ssm_dtype": "f32",
                "mamba_radix_cache_strategy": "extra_buffer_lazy",
                "speculative_num_speculative_tokens_per_batch_size": "1:2",
                "speculative_enable_adaptive_verification": "TRUE",
                "engram_config": '{"use_thp": true}',
                "enable_flashinfer_autotune": "false",
                "kv_offloading_size": 16,
            },
            "serving_env": {"SGLANG_RUST_SERVER": " YeS "},
        }
        config = reference_runtime_config_of(source)
        fields = config.model_dump(mode="json", exclude_none=True)
        assert len(fields) == 33
        assert fields["weights_quantization"] == "nvfp4"
        assert fields["request_body_amendments"] == ["a=2", "z=1", "z=1"]
        assert fields["prefix_caching"] == "False"
        assert fields["async_scheduling"] == "True"
        assert fields["engram_use_thp"] == fields["rust_server"] == "true"
        assert reference_runtime_config_label(config) == (
            "kv FP8 · eagle ×2 · specsteps 4 · specattn decode · nopc · attn triton · "
            "mnbt 8192 · chunk 1024 · seqs 128 · reqs 64 · lpt 512 · dp 2 · ctx 32768 · "
            'mem 0.90 · mm {"image": 2} · lmonly · eager · async · hicache 8 · sched fcfs · '
            "cons 0.8 · swa 0.7 · sri 2 · ssm f32 · radix lazy · dynspec 1:2 · averif · "
            "thp · noautotune · kvoffload 16 · rust"
        )
        assert ReferenceRuntimeConfig.model_validate_json(json.dumps(fields)) == config
        assert reference_residual_identity_fields(source) == {
            **reference_residual_identity_fields({}),
            "weights_artifact": "demo-nvfp4",
            "serving_env.__recorded__": "present",
        }

    def test_hidden_and_optional_fields(self) -> None:
        empty = reference_runtime_config_of({})
        off = reference_runtime_config_of(
            {
                "extra_args": {
                    "speculative_enable_adaptive_verification": "1",
                    "engram_config": '{"use_thp": "true"}',
                    "enable_flashinfer_autotune": "default",
                    "kv_offloading_size": "default",
                    "hicache_size": 16,
                },
                "request_body_amendments": {"flag": True},
                "serving_env": {"SGLANG_RUST_SERVER": "false"},
            }
        )
        assert off == empty
        for source in (
            {"model": "demo-fp8"},
            {"request_body_amendments": ["flag"]},
            {"data_parallel_size": 1},
        ):
            config = reference_runtime_config_of(source)
            assert reference_runtime_config_label(config) == reference_runtime_config_label(empty)
            assert reference_runtime_config_key(config) != reference_runtime_config_key(empty)
        assert reference_runtime_config_of({"request_body_amendments": ["b", "a"]}) == (
            reference_runtime_config_of({"request_body_amendments": ["a", "b"]})
        )
        assert reference_runtime_config_of({"extra_args": ["--max-running-requests=3"]}) == empty

    def test_sglang_draft_count_and_display_flags(self) -> None:
        config = reference_runtime_config_of(
            {
                "enable_prefix_caching": "true",
                "async_scheduling": "false",
                "attention_backend": "FLASHMLA_SPARSE",
                "extra_args": {
                    "speculative-algorithm": "NEXTN",
                    "speculative-num-draft-tokens": 5,
                    "enable-hierarchical-cache": True,
                    "enable-flashinfer-autotune": "true",
                },
            }
        )
        assert reference_runtime_config_label(config) == (
            "mtp ×5 · prefix · attn flashmla · noasync · hicache · autotune"
        )


class TestReferenceResidualIdentity:
    def test_canonical_spelling_precedes_aliases_and_paths_keep_case(self) -> None:
        source = {
            "tensor_parallel_size": "default",
            "tp_size": 8,
            "expert_parallelism": True,
            "reasoning_parser": "PARSER",
            "chat_template": "CaseSensitive",
            "speculative_draft_model_path": "Draft-A",
            "vllm_options": {"tensor_parallel_size": 4, "pp_size": 2, "custom": True},
            "extra_args": {"tp-size": 1},
        }
        fields = reference_residual_identity_fields(source)
        assert tuple(fields)[:15] == REFERENCE_RESIDUAL_IDENTITY_FIELDS
        assert fields["tensor_parallel_size"] == "4"
        assert fields["pipeline_parallel_size"] == fields["vllm_options.pp_size"] == "2"
        assert fields["extra_args.tp_size"] == "1"
        assert fields["enable_expert_parallel"] == fields["vllm_options.custom"] == "true"
        assert fields["chat_template"] == "CaseSensitive"
        assert fields["speculative_draft_model"] == "Draft-A"
        assert fields["reasoning_parser"] == "parser"
        assert "system_config.tp_size" not in fields
        assert "vllm_options.tensor_parallel_size" not in fields
        assert reference_residual_identity_of(source) == json.dumps(fields, sort_keys=True)

    def test_diagnostics_and_location_are_excluded_but_unknowns_survive(self) -> None:
        baseline = reference_residual_identity_fields({})
        assert baseline["enable_expert_parallel"] == "false"
        fields = reference_residual_identity_fields(
            {
                "enable_expert_parallel": False,
                "effective_config_status": "available",
                "effective_config": {"setting": "x"},
                "effective_config_diff": ["x"],
                "weights_quant": "fp8",
                "engine_setting_conflicts": {},
                "recipes_version": None,
                "system_max_cpu": 8,
                "unknown": None,
                "nested": {3: {"x": [2, 1]}, "2": False},
                "ordered": [{"b": 1, "a": 2}],
                "extra_args": {
                    "api-key": "<redacted>",
                    "host": "<endpoint>",
                    "enable_metrics": True,
                    "per-request-spec-decode-metrics": True,
                    "served_model_name": "demo",
                    "seed": 0,
                },
            }
        )
        assert fields == {
            **baseline,
            "system_config.unknown": "None",
            "system_config.nested": '{"2":false,"3":{"x":[2,1]}}',
            "system_config.ordered": '[{"b":1,"a":2}]',
            "extra_args.seed": "0",
        }

    def test_top_level_wins_but_conflicts_and_unknown_quantization_remain(self) -> None:
        source = {
            "max_num_seqs": 64,
            "gpu_memory_utilization": "0.80",
            "max_model_len": "default",
            "extra_args": {
                "max_running_requests": 128,
                "mem_fraction_static": "0.80",
                "context_length": 4096,
                "quantization": "unrecognized",
            },
        }
        config = reference_runtime_config_of(source)
        assert (config.max_num_seqs, config.max_model_len) == ("64", "4096")
        baseline = reference_residual_identity_fields({})
        assert reference_residual_identity_fields(source) == {
            **baseline,
            "extra_args.max_running_requests": "128",
            "extra_args.quantization": "unrecognized",
        }
        matching = {"extra_args": {"quantization": "modelopt_fp4"}}
        assert reference_residual_identity_fields(matching) == baseline
        mismatch = reference_residual_identity_fields({**matching, "model": "demo-fp8"})
        assert mismatch["extra_args.quantization"] == "modelopt_fp4"

    def test_json_options_consume_only_the_modeled_keys(self) -> None:
        source = {
            "attention_backend": "FLASH_ATTN",
            "extra_args": {
                "attention_config": '{"flash_attn_version":4,"backend":"flash_attn","extra":3}',
                "engram_config": '{"use_thp":false,"other":true}',
            },
        }
        assert reference_runtime_config_of(source).attention_backend == "fa4"
        assert reference_residual_identity_fields(source) == {
            **reference_residual_identity_fields({}),
            "extra_args.attention_config": '{"extra":3}',
            "extra_args.engram_config": '{"other":true}',
        }
        for raw in ('{"backend":"FLASH_ATTN"}', '{"flash_attn_version":4}', "malformed"):
            source = {"extra_args": {"attention_config": raw}}
            assert reference_runtime_config_of(source).attention_backend == "default"
            assert reference_residual_identity_fields(source)["extra_args.attention_config"] == raw

    def test_counts_are_residual_only_without_a_method(self) -> None:
        source = {
            "speculative_num_tokens": 2,
            "extra_args": {"speculative_num_draft_tokens": 3},
        }
        assert reference_runtime_config_of(source).speculative == "default"
        assert reference_residual_identity_fields(source) == {
            **reference_residual_identity_fields({}),
            "system_config.speculative_num_tokens": "2",
            "extra_args.speculative_num_draft_tokens": "3",
        }
        with_method = {**source, "speculative_method": "NEXTN"}
        assert reference_runtime_config_of(with_method).speculative == "mtp ×2"
        assert reference_residual_identity_fields(
            with_method
        ) == reference_residual_identity_fields({})

    def test_environment_is_compared_only_when_recorded_on_both_sides(self) -> None:
        old = reference_residual_identity_fields({})
        empty = reference_residual_identity_fields({"serving_env": {}})
        env = reference_residual_identity_fields(
            {
                "serving_env": {
                    "RECIPE_EXTRA_ARGS": "{}",
                    "SGLANG_RUST_SERVER": "off",
                    "OPTION": 2,
                }
            }
        )
        assert old != empty
        assert differing_reference_residual_fields(old, env) == []
        assert differing_reference_residual_fields(env, old) == []
        assert differing_reference_residual_fields(empty, env) == [
            "serving_env.OPTION",
            "serving_env.SGLANG_RUST_SERVER",
        ]
        assert differing_reference_residual_fields(old, {**env, "dtype": "fp8"}) == ["dtype"]
