"""Read-only codec for the string-valued reference experiment identity.

Use the original system metadata, before conversion to the typed Atlas
RuntimeConfig. That conversion loses distinctions such as absent and explicit
false. The native database, joins and campaign digests keep using run_identity.
"""

from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Mapping
from typing import Any

from pydantic import BaseModel, ConfigDict

from apps.engine.constants import (
    RECIPES_ENGINE_ARGS_ENV_NAME,
    RECIPES_VERSION_ENV_NAME,
    SYSTEM_METADATA_DEFAULT_VALUES,
    VLLM_OPTION_UNSPECIFIED_VALUE,
)
from apps.engine.models.reference_weights import (
    reference_canonical_model_name,
    reference_extra_args_of,
    reference_quantization_arg_token,
    reference_weights_quantization_of,
)
from apps.engine.models.run_identity import ParsedRuntime

_DEFAULT = VLLM_OPTION_UNSPECIFIED_VALUE
REFERENCE_RUNTIME_VERSION_PATTERN = re.compile(r"^(.+?)-?v(\d+(?:\.\d+)+(?:rc\d+)?)(?:[-+](.+))?$")


def reference_parse_runtime(runtime_version: str) -> ParsedRuntime | None:
    """Split at a dotted version, preserving case and the entire engine prefix."""
    match = REFERENCE_RUNTIME_VERSION_PATTERN.match(runtime_version)
    if not match:
        return None
    return ParsedRuntime(match[1], match[2], match[3] or "")


def reference_engine_family_of(runtime_version: str) -> str:
    parsed = reference_parse_runtime(runtime_version)
    return parsed.engine if parsed else ""


class ReferenceRuntimeConfig(BaseModel):
    """Reference wire fields. Omit unset extensions when serializing for identity."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    weights_quantization: str
    kv_cache_dtype: str
    speculative: str
    prefix_caching: str
    attention_backend: str
    max_num_batched_tokens: str
    max_num_seqs: str
    gpu_memory_utilization: str
    limit_mm_per_prompt: str
    max_num_reqs: str = _DEFAULT
    long_prefill_token_threshold: str = _DEFAULT
    speculative_attention_mode: str = _DEFAULT
    speculative_num_steps: str = _DEFAULT
    chunked_prefill_size: str = _DEFAULT
    max_model_len: str = _DEFAULT
    language_model_only: str = _DEFAULT
    enforce_eager: str = _DEFAULT
    async_scheduling: str = _DEFAULT
    data_parallel_size: str = _DEFAULT
    hicache: str = _DEFAULT
    schedule_policy: str = _DEFAULT
    schedule_conservativeness: str = _DEFAULT
    swa_full_tokens_ratio: str = _DEFAULT
    scheduler_recv_interval: str = _DEFAULT
    mamba_ssm_dtype: str = _DEFAULT
    mamba_radix_cache_strategy: str = _DEFAULT
    request_body_amendments: tuple[str, ...] = ()
    speculative_batch_schedule: str | None = None
    speculative_adaptive_verification: str | None = None
    engram_use_thp: str | None = None
    flashinfer_autotune: str | None = None
    kv_offloading_size: str | None = None
    rust_server: str | None = None


# The queue ceiling max_num_reqs and the engine's max_num_seqs are independent.
_DIRECT_OPTIONS = (
    "kv_cache_dtype",
    "max_num_batched_tokens",
    "max_num_reqs",
    "long_prefill_token_threshold",
    "limit_mm_per_prompt",
    "async_scheduling",
    "data_parallel_size",
)
_EXTRA_FALLBACKS = {
    "max_running_requests": "max_num_seqs",
    "context_length": "max_model_len",
    "mem_fraction_static": "gpu_memory_utilization",
}
_DIRECT_EXTRAS = (
    "speculative_attention_mode",
    "speculative_num_steps",
    "chunked_prefill_size",
    "language_model_only",
    "enforce_eager",
    "schedule_policy",
    "schedule_conservativeness",
    "swa_full_tokens_ratio",
    "scheduler_recv_interval",
    "mamba_ssm_dtype",
    "mamba_radix_cache_strategy",
)
_BATCH_SCHEDULE = "speculative_num_speculative_tokens_per_batch_size"
_ADAPTIVE_VERIFICATION = "speculative_enable_adaptive_verification"
_RUST_SERVER = "SGLANG_RUST_SERVER"


def reference_formatted_option(system_config: Mapping[str, Any], option: str) -> str:
    """Keep scalar spelling, including the case of stringified Python booleans."""
    value = system_config.get(option)
    return _DEFAULT if value is None else str(value)


def _option_or_extra(
    system_config: Mapping[str, Any], extras: Mapping[str, str], option: str, alias: str
) -> str:
    value = reference_formatted_option(system_config, option)
    return extras.get(alias, _DEFAULT) if value == _DEFAULT else value


def _speculative(system_config: Mapping[str, Any], extras: Mapping[str, str]) -> str:
    method = _option_or_extra(system_config, extras, "speculative_method", "speculative_algorithm")
    count = _option_or_extra(
        system_config, extras, "speculative_num_tokens", "speculative_num_draft_tokens"
    )
    method = method.lower()
    if method == "nextn":
        method = "mtp"
    return method if _DEFAULT in (method, count) else f"{method} ×{count}"


def _json_or_text(raw: str) -> Any:
    if not raw:
        return raw
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return raw


def _flash_version(attention: Any) -> Any:
    if isinstance(attention, dict) and str(attention.get("backend", "")).upper() == "FLASH_ATTN":
        return attention.get("flash_attn_version")
    return None


def _attention_backend(system_config: Mapping[str, Any], extras: Mapping[str, str]) -> str:
    version = _flash_version(_json_or_text(extras.get("attention_config", "")))
    if version is not None:
        return f"fa{version}"
    backend = reference_formatted_option(system_config, "attention_backend").lower()
    return {"triton_attn": "triton", "flashmla_sparse": "flashmla"}.get(backend, backend)


def _rust_enabled(system_config: Mapping[str, Any]) -> bool:
    env = system_config.get("serving_env")
    return isinstance(env, dict) and str(env.get(_RUST_SERVER)).strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }


def reference_runtime_config_of(system_config: Mapping[str, Any]) -> ReferenceRuntimeConfig:
    """Project already unpacked manifest options and dictionary extra_args."""
    extras = reference_extra_args_of(system_config)
    fields: dict[str, Any] = {
        key: reference_formatted_option(system_config, key) for key in _DIRECT_OPTIONS
    }
    for alias, field in _EXTRA_FALLBACKS.items():
        fields[field] = _option_or_extra(system_config, extras, field, alias)
    fields.update({key: extras.get(key, _DEFAULT) for key in _DIRECT_EXTRAS})

    def optional(key: str) -> str | None:
        value = extras.get(key)
        return None if value == _DEFAULT else value

    amendments = system_config.get("request_body_amendments")
    engram = _json_or_text(extras.get("engram_config", ""))
    thp = isinstance(engram, dict) and engram.get("use_thp") is True
    adaptive = extras.get(_ADAPTIVE_VERIFICATION, "").lower() == "true"
    cache = extras.get("enable_hierarchical_cache", "").lower() == "true"
    return ReferenceRuntimeConfig(
        **fields,
        weights_quantization=reference_weights_quantization_of(system_config),
        speculative=_speculative(system_config, extras),
        prefix_caching=reference_formatted_option(system_config, "enable_prefix_caching"),
        attention_backend=_attention_backend(system_config, extras),
        hicache=extras.get("hicache_size", "true") if cache else _DEFAULT,
        request_body_amendments=(
            tuple(sorted(str(item) for item in amendments)) if isinstance(amendments, list) else ()
        ),
        speculative_batch_schedule=optional(_BATCH_SCHEDULE),
        speculative_adaptive_verification="true" if adaptive else None,
        engram_use_thp="true" if thp else None,
        flashinfer_autotune=optional("enable_flashinfer_autotune"),
        kv_offloading_size=optional("kv_offloading_size"),
        rust_server="true" if _rust_enabled(system_config) else None,
    )


def reference_runtime_config_key(config: ReferenceRuntimeConfig) -> str:
    """Hash sorted JSON with its original spaces and ASCII escaping."""
    if not isinstance(config, ReferenceRuntimeConfig):
        raise TypeError("Expected a ReferenceRuntimeConfig")
    payload = json.dumps(config.model_dump(mode="json", exclude_none=True), sort_keys=True)
    return hashlib.sha256(payload.encode()).hexdigest()[:16]


def _flag(value: str | None, enabled: str, disabled: str | None = None) -> str:
    if value is None:
        return _DEFAULT
    if value.lower() == "true":
        return enabled
    if disabled and value.lower() == "false":
        return disabled
    return value


def reference_runtime_config_label(config: ReferenceRuntimeConfig) -> str:
    """Display options in reference order, hiding weights and request amendments."""
    cache = config.hicache
    if cache != _DEFAULT:
        cache = "" if cache == "true" else f" {cache}"
    options = (
        ("kv ", config.kv_cache_dtype),
        ("", config.speculative),
        ("specsteps ", config.speculative_num_steps),
        ("specattn ", config.speculative_attention_mode),
        ("", _flag(config.prefix_caching, "prefix", "nopc")),
        ("attn ", config.attention_backend),
        ("mnbt ", config.max_num_batched_tokens),
        ("chunk ", config.chunked_prefill_size),
        ("seqs ", config.max_num_seqs),
        ("reqs ", config.max_num_reqs),
        ("lpt ", config.long_prefill_token_threshold),
        ("dp ", _DEFAULT if config.data_parallel_size == "1" else config.data_parallel_size),
        ("ctx ", config.max_model_len),
        ("mem ", config.gpu_memory_utilization),
        ("mm ", config.limit_mm_per_prompt),
        ("", _flag(config.language_model_only, "lmonly")),
        ("", _flag(config.enforce_eager, "eager")),
        ("", _flag(config.async_scheduling, "async", "noasync")),
        ("hicache", cache),
        ("sched ", config.schedule_policy),
        ("cons ", config.schedule_conservativeness),
        ("swa ", config.swa_full_tokens_ratio),
        ("sri ", config.scheduler_recv_interval),
        ("ssm ", config.mamba_ssm_dtype),
        ("radix ", config.mamba_radix_cache_strategy.removeprefix("extra_buffer_")),
        ("dynspec ", config.speculative_batch_schedule or _DEFAULT),
        ("", _flag(config.speculative_adaptive_verification or None, "averif")),
        ("", _flag(config.engram_use_thp or None, "thp")),
        ("", _flag(config.flashinfer_autotune or None, "autotune", "noautotune")),
        ("kvoffload ", config.kv_offloading_size or _DEFAULT),
        ("", _flag(config.rust_server or None, "rust")),
    )
    return " · ".join(prefix + value for prefix, value in options if value != _DEFAULT) or _DEFAULT


REFERENCE_RESIDUAL_IDENTITY_FIELDS = (
    "tensor_parallel_size",
    "pipeline_parallel_size",
    "enable_expert_parallel",
    "block_size",
    "tokenizer_mode",
    "generation_config",
    "dtype",
    "load_format",
    "trust_remote_code",
    "enable_auto_tool_choice",
    "tool_call_parser",
    "reasoning_parser",
    "enable_chunked_prefill",
    "chat_template",
    "speculative_draft_model",
)
_RESIDUAL_ALIASES = {
    "tensor_parallel_size": ("tensor_parallelism", "tp_size"),
    "pipeline_parallel_size": ("pipeline_parallelism", "pp_size"),
    "enable_expert_parallel": ("expert_parallelism",),
    "speculative_draft_model": ("speculative_draft_model_path",),
}
_PATH_FIELDS = {"chat_template", "speculative_draft_model", "generation_config"}

# Keep the three containers distinct. A spelling consumed at the top level need
# not be consumed in extra_args, and a legacy option can still carry information.
_HANDLED_TOP_LEVEL = frozenset(
    {
        *REFERENCE_RESIDUAL_IDENTITY_FIELDS,
        *(alias for names in _RESIDUAL_ALIASES.values() for alias in names),
        *_DIRECT_OPTIONS,
        *_EXTRA_FALLBACKS.values(),
        "speculative_method",
        "speculative_num_tokens",
        "enable_prefix_caching",
        "attention_backend",
        "request_body_amendments",
        "gpu_type",
        "num_gpus",
        "max_system_replicas",
        "runtime_version",
        "model",
        "overwrite_served_model_name",
        "target",
        "system_max_cpu",
        "system_max_memory",
        "system_short_id",
        "model_handle",
        "overwrite_model_handle",
        "cpu_type",
        "num_cpus",
        "gpu_memory",
        "cuda_version",
        "system_replicas",
        "model_memory_size",
        "extra_args",
        "vllm_options",
        "serving_env",
        "weights_quant",
        "effective_config_status",
        "effective_config",
        "effective_config_diff",
    }
)
_HANDLED_EXTRAS = frozenset(
    {
        *_DIRECT_EXTRAS,
        _BATCH_SCHEDULE,
        _ADAPTIVE_VERIFICATION,
        "enable_hierarchical_cache",
        "hicache_size",
        "speculative_algorithm",
        "speculative_num_draft_tokens",
        "enable_flashinfer_autotune",
        "kv_offloading_size",
        "enable_metrics",
        "per_request_spec_decode_metrics",
        "port",
        "host",
        "api_key",
        "model",
        "model_path",
        "model_source",
        "served_model_name",
    }
)
SERVING_ENV_TAIL_PREFIX = "serving_env."
# Recipe payloads and version aliases recognized by the local manifest parser.
# The parsed knobs and recipes_version carry their identity.
_RECIPE_ENV_NAMES = {RECIPES_ENGINE_ARGS_ENV_NAME, RECIPES_VERSION_ENV_NAME, "RECIPE_VERSION"}


def _residual_text(field: str, value: Any) -> str:
    if isinstance(value, bool):
        return str(value).lower()
    if isinstance(value, (int, float)) or field in _PATH_FIELDS:
        return str(value)
    return str(value).lower()


def _residual_field(field: str, *containers: Mapping[str, Any]) -> str:
    # Resolve canonical spellings in every container before trying an alias.
    for name in (field, *_RESIDUAL_ALIASES.get(field, ())):
        for container in containers:
            value = container.get(name)
            if value is not None and value != _DEFAULT:
                return _residual_text(field, value)
    # Only expert parallelism has an explicit reference fallback outside
    # Atlas's metadata defaults. Leave other unspecified settings at "default".
    if field == "enable_expert_parallel":
        return "false"
    return _residual_text(field, SYSTEM_METADATA_DEFAULT_VALUES.get(field, _DEFAULT))


def _string_keys(value: Any) -> Any:
    """Make YAML numeric keys comparable with their JSON object equivalents."""
    if isinstance(value, dict):
        return {str(k): _string_keys(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_string_keys(item) for item in value]
    return value


def _tail_text(value: Any) -> str:
    if isinstance(value, bool):
        return str(value).lower()
    if isinstance(value, (dict, list)):
        return json.dumps(
            _string_keys(value), sort_keys=isinstance(value, dict), separators=(",", ":")
        )
    return str(value)


def _json_tail(name: str, raw: str) -> str | None:
    parsed = _json_or_text(raw)
    if isinstance(parsed, dict):
        if name == "engram_config":
            parsed.pop("use_thp", None)
        elif _flash_version(parsed) is not None:
            del parsed["backend"], parsed["flash_attn_version"]
        if not parsed:
            return None
    return _tail_text(parsed) or None


def _extra_tail(
    system_config: Mapping[str, Any], config: ReferenceRuntimeConfig, extras: Mapping[str, str]
) -> dict[str, str]:
    tail: dict[str, str] = {}
    for name, value in extras.items():
        if name in _HANDLED_EXTRAS:
            continue
        if name in _EXTRA_FALLBACKS:
            canonical = reference_formatted_option(system_config, _EXTRA_FALLBACKS[name])
            if canonical in (_DEFAULT, value):
                continue
        if name == "quantization":
            token = reference_quantization_arg_token(value)
            if token and token == config.weights_quantization:
                continue
        if name in {"attention_config", "engram_config"}:
            rest = _json_tail(name, value)
            if rest is None:
                continue
            value = rest
        tail[f"extra_args.{name}"] = value
    return tail


def _environment_tail(system_config: Mapping[str, Any]) -> dict[str, str]:
    env = system_config.get("serving_env")
    if not isinstance(env, dict):
        return {}
    enabled = _rust_enabled(system_config)
    fields = {
        f"{SERVING_ENV_TAIL_PREFIX}{name}": _tail_text(value)
        for name, value in sorted(env.items())
        if name not in _RECIPE_ENV_NAMES and not (name == _RUST_SERVER and enabled)
    }
    fields[f"{SERVING_ENV_TAIL_PREFIX}__recorded__"] = "present"
    return fields


def reference_residual_identity_fields(system_config: Mapping[str, Any]) -> dict[str, str]:
    """Compare run settings outside the reference runtime key.

    The returned values can include paths, raw options and environment entries.
    Keep them local. Use differing_reference_residual_fields to report names.
    """
    extras = reference_extra_args_of(system_config)
    legacy = system_config.get("vllm_options")
    options = legacy if isinstance(legacy, dict) else {}
    fields = {
        key: _residual_field(key, system_config, options, extras)
        for key in REFERENCE_RESIDUAL_IDENTITY_FIELDS
    }
    for key, value in system_config.items():
        if key in _HANDLED_TOP_LEVEL:
            continue
        if key == "engine_setting_conflicts" and not value:
            continue
        if key == "recipes_version" and value is None:
            continue
        fields[f"system_config.{key}"] = _tail_text(value)
    fields.update(_environment_tail(system_config))
    for key, value in options.items():
        if key not in REFERENCE_RESIDUAL_IDENTITY_FIELDS:
            fields[f"vllm_options.{key}"] = _tail_text(value)
    fields.update(_extra_tail(system_config, reference_runtime_config_of(system_config), extras))
    if artifact := reference_canonical_model_name(system_config):
        fields["weights_artifact"] = artifact

    # A token count without a decoding method disappears from the speculative
    # label. Preserve both spellings in this case to detect a changed manifest.
    if (
        reference_formatted_option(system_config, "speculative_method") == _DEFAULT
        and extras.get("speculative_algorithm", _DEFAULT) == _DEFAULT
    ):
        if reference_formatted_option(system_config, "speculative_num_tokens") != _DEFAULT:
            fields["system_config.speculative_num_tokens"] = _tail_text(
                system_config["speculative_num_tokens"]
            )
        if extras.get("speculative_num_draft_tokens", _DEFAULT) != _DEFAULT:
            fields["extra_args.speculative_num_draft_tokens"] = extras[
                "speculative_num_draft_tokens"
            ]
    return fields


def reference_residual_identity_of(system_config: Mapping[str, Any]) -> str:
    """Serialize a reference residual map locally, retaining sorted JSON spacing."""
    return json.dumps(reference_residual_identity_fields(system_config), sort_keys=True)


def differing_reference_residual_fields(
    left: Mapping[str, str], right: Mapping[str, str]
) -> list[str]:
    """Compare two residual maps. Legacy rows may lack the entire environment."""
    compare_env = all(
        any(k.startswith(SERVING_ENV_TAIL_PREFIX) for k in row) for row in (left, right)
    )
    return sorted(
        key
        for key in left.keys() | right.keys()
        if left.get(key) != right.get(key)
        and (compare_env or not key.startswith(SERVING_ENV_TAIL_PREFIX))
    )
