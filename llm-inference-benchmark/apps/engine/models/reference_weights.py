"""Model and weights rules for the reference identity format.

The model axis retains the quantization suffix. Family grouping is a display
operation and must never feed the experiment key.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from apps.engine.constants import VLLM_OPTION_UNSPECIFIED_VALUE, WEIGHTS_QUANTIZATION_TOKENS

_CONTAINERS = frozenset({"mnt", "models", "model", "main", "huggingface.co", "s3:", "modelhub"})
_QUANTIZATION_ALIASES = {"modelopt_fp4": "nvfp4"}


def reference_base_model_of(model_name: str) -> str:
    """Fold only case, dots and underscores in a recorded model name."""
    return model_name.lower().replace(".", "-").replace("_", "-")


# The order matters when one scheme contains another, e.g. fp8-block and fp8.
_QUANTIZATION_NAMES = tuple(
    (token, reference_base_model_of(token)) for token in WEIGHTS_QUANTIZATION_TOKENS
)


def reference_weights_family_of(model_name: str) -> str:
    """Group model variants by removing one recognized terminal suffix."""
    name = reference_base_model_of(model_name)
    for _, slug in _QUANTIZATION_NAMES:
        suffix = f"-{slug}"
        if name.endswith(suffix) and len(name) > len(suffix):
            return name.removesuffix(suffix)
    return name


def reference_weights_precision_of(model_name: str) -> str:
    """Return the display suffix, or an empty string for a name without one."""
    name = reference_base_model_of(model_name)
    family = reference_weights_family_of(name)
    return name[len(family) + 1 :]


def reference_extra_args_of(system_config: Mapping[str, Any]) -> dict[str, str]:
    """Normalize manifest extra argument keys and preserve value spelling."""
    extras = system_config.get("extra_args")
    if not isinstance(extras, dict):
        return {}
    return {str(key).lower().replace("-", "_"): str(value) for key, value in extras.items()}


def reference_weights_path_of(system_config: Mapping[str, Any]) -> str:
    """Select the manifest model or the raw SGLang model_path fallback."""
    model = system_config.get("model")
    if isinstance(model, str) and model != VLLM_OPTION_UNSPECIFIED_VALUE:
        return model
    extras = system_config.get("extra_args")
    if isinstance(extras, dict):
        path = extras.get("model_path")
        if isinstance(path, str):
            return path
    return ""


def _weights_sources(
    system_config: Mapping[str, Any], extras: Mapping[str, str]
) -> tuple[str, str]:
    return reference_weights_path_of(system_config), extras.get("model_source", "")


def _artifact_name(source: str) -> str:
    path = source.partition(" (")[0].strip()
    if path in {"", VLLM_OPTION_UNSPECIFIED_VALUE}:
        return ""
    for segment in reversed(path.split("/")):
        folded = segment.lower()
        if not segment or folded in _CONTAINERS or folded.startswith("modelhub-model-huggingface"):
            continue
        return segment.removeprefix("NVIDIA-").removeprefix("nvidia-")
    return ""


def reference_canonical_model_name(system_config: Mapping[str, Any]) -> str | None:
    """Identify the first usable weights artifact independently of its served alias."""
    for source in _weights_sources(system_config, reference_extra_args_of(system_config)):
        if artifact := _artifact_name(source):
            return reference_base_model_of(artifact)
    return None


def _quantization_in(text: str) -> str:
    folded = reference_base_model_of(text)
    return next((token for token, slug in _QUANTIZATION_NAMES if slug in folded), "")


def reference_quantization_arg_token(value: str) -> str:
    """Return an empty token for an unknown scheme so it remains in the residual."""
    return _QUANTIZATION_ALIASES.get(value.lower()) or _quantization_in(value)


def reference_weights_quantization_of(system_config: Mapping[str, Any]) -> str:
    """Check weight paths before the explicit argument. Ignore compute and KV dtypes."""
    extras = reference_extra_args_of(system_config)
    for source in _weights_sources(system_config, extras):
        if token := _quantization_in(source):
            return token
    token = reference_quantization_arg_token(extras.get("quantization", ""))
    return token or VLLM_OPTION_UNSPECIFIED_VALUE


def reference_quant_name_reasons(
    system_config: Mapping[str, Any], served_model_name: str
) -> list[str]:
    """Check a served slug against the quantization indicated by the manifest."""
    token = reference_weights_quantization_of(system_config)
    if token in WEIGHTS_QUANTIZATION_TOKENS:
        suffix = f"-{reference_base_model_of(token)}"
        if served_model_name.endswith(suffix):
            return []
        return [f"'{served_model_name}' must end with '{suffix}' for {token} weights"]
    for _, slug in _QUANTIZATION_NAMES:
        if served_model_name.endswith(f"-{slug}"):
            return [f"'{served_model_name}' claims -{slug} without a matching weight source"]
    return []
