"""Read-only comparison of a declared engine configuration with live metadata.

This probe is evidence-limited: an absent field is ``unknown`` and never a
match.  It only reads standard model metadata and SGLang's documented server
information endpoints; response bodies are reduced to typed scalar checks and
are never returned or logged.
"""

from __future__ import annotations

import argparse
import json
from collections.abc import Mapping
from dataclasses import asdict, dataclass
from typing import Any, Literal

import requests

from apps.engine.infra import endpoint_probe

__all__ = [
    "EffectiveConfigCheck",
    "EffectiveConfigReport",
    "ExpectedEffectiveConfig",
    "compare_effective_config",
    "probe_effective_config",
]

CheckStatus = Literal["match", "mismatch", "unknown"]


@dataclass(frozen=True)
class ExpectedEffectiveConfig:
    """Explicit values to compare; omitted values remain out of scope."""

    model: str | None = None
    max_model_len: int | None = None
    kv_cache_dtype: str | None = None
    tensor_parallel_size: int | None = None
    speculative_method: str | None = None
    speculative_depth: int | None = None
    speculative_attention: str | None = None


@dataclass(frozen=True)
class EffectiveConfigCheck:
    expected: Any
    observed: Any
    status: CheckStatus
    source: str | None = None


@dataclass(frozen=True)
class EffectiveConfigReport:
    available: bool
    checks: dict[str, EffectiveConfigCheck]
    sources: tuple[str, ...]


_TIMEOUT_SECONDS = 5
_ENDPOINTS = ("/v1/models", "/server_info", "/get_server_info")


def compare_effective_config(
    target: str, expected: ExpectedEffectiveConfig
) -> EffectiveConfigReport:
    """Compare explicit expected values against bounded live metadata reads."""
    documents: dict[str, Mapping[str, Any]] = {}
    for path in _ENDPOINTS:
        document = _get_json(target, path)
        if document is not None:
            documents[path] = document

    checks: dict[str, EffectiveConfigCheck] = {}
    model_scope_valid = _model_scope_valid(documents.get("/v1/models"), expected.model)
    for field in asdict(expected):
        if field == "model":
            continue
        wanted = getattr(expected, field)
        if wanted is None:
            continue
        scoped_documents = (
            documents
            if model_scope_valid
            else {path: doc for path, doc in documents.items() if path == "/v1/models"}
        )
        observed, source = _find_field(field, scoped_documents, expected.model)
        checks[field] = EffectiveConfigCheck(
            expected=wanted,
            observed=observed,
            status=(
                "unknown"
                if observed is None
                else "match"
                if _same(wanted, observed)
                else "mismatch"
            ),
            source=source,
        )
    return EffectiveConfigReport(
        available=bool(documents),
        checks=checks,
        sources=tuple(documents),
    )


def probe_effective_config(target: str, expected: ExpectedEffectiveConfig) -> EffectiveConfigReport:
    """Typed operator-facing name for :func:`compare_effective_config`."""
    return compare_effective_config(target, expected)


def _get_json(target: str, path: str) -> Mapping[str, Any] | None:
    try:
        request_kwargs = endpoint_probe._request_kwargs(target)
        request_kwargs.setdefault("allow_redirects", False)
        response = requests.get(
            f"{target.rstrip('/')}{path}",
            timeout=_TIMEOUT_SECONDS,
            **request_kwargs,
        )
    except (requests.RequestException, endpoint_probe.EndpointProbeError):
        return None
    if response.status_code != 200:
        return None
    try:
        payload = response.json()
    except ValueError:
        return None
    return payload if isinstance(payload, Mapping) else None


def _find_field(
    field: str, documents: Mapping[str, Mapping[str, Any]], model_name: str | None
) -> tuple[Any, str | None]:
    aliases: dict[str, tuple[str, ...]] = {
        "max_model_len": ("max_model_len", "max_model_length", "context_length"),
        "kv_cache_dtype": ("kv_cache_dtype", "kv-cache-dtype"),
        "tensor_parallel_size": ("tensor_parallel_size", "tensor_parallel", "tp_size"),
        "speculative_method": ("speculative_method", "speculative_algorithm"),
        "speculative_depth": (
            "speculative_depth",
            "speculative_num_steps",
            "num_speculative_tokens",
        ),
        "speculative_attention": ("speculative_attention", "speculative_attention_backend"),
    }
    candidates: list[tuple[Any, str]] = []
    for path, document in documents.items():
        if path == "/v1/models":
            data = document.get("data")
            if not isinstance(data, list) or not data:
                continue
            models = [item for item in data if isinstance(item, Mapping)]
            if model_name is not None:
                models = [item for item in models if item.get("id") == model_name]
            elif len(models) != 1:
                continue
            if len(models) == 1:
                value = _safe_scalar(models[0], aliases[field])
                if value is not None:
                    candidates.append((value, f"{path}.data[0]"))
        elif path in {"/server_info", "/get_server_info"}:
            value = _safe_scalar(document, aliases[field])
            if value is not None:
                candidates.append((value, path))
    coerced = [(_coerce(field, value), source) for value, source in candidates]
    if any(value is None for value, _ in coerced):
        return None, None
    coerced = [(value, source) for value, source in coerced if value is not None]
    if coerced and len({repr(value) for value, _ in coerced}) == 1:
        return coerced[0]
    return None, None


def _model_scope_valid(document: Mapping[str, Any] | None, model_name: str | None) -> bool:
    """Allow server-info fields only when the served-model scope is unique."""
    if document is None or "data" not in document:
        return False
    data = document.get("data")
    if not isinstance(data, list) or len(data) != 1 or not isinstance(data[0], Mapping):
        return False
    return model_name is None or data[0].get("id") == model_name


def _safe_scalar(mapping: Mapping[str, Any], keys: tuple[str, ...]) -> Any:
    """Read only a named scalar; nested arbitrary response data is ignored."""
    values = [mapping[key] for key in keys if key in mapping]
    if (
        len(values) != 1
        or isinstance(values[0], bool)
        or not isinstance(values[0], (str, int, float))
    ):
        return None
    return values[0]


def _coerce(field: str, value: Any) -> Any:
    if field in {"max_model_len", "tensor_parallel_size", "speculative_depth"}:
        if isinstance(value, bool):
            return None
        try:
            converted = int(value)
            if isinstance(value, float) and value != converted:
                return None
            if isinstance(value, str) and str(converted) != value.strip():
                return None
            return converted
        except (TypeError, ValueError):
            return value
    return str(value).strip()


def _same(expected: Any, observed: Any) -> bool:
    if isinstance(expected, str):
        return expected.strip().lower() == str(observed).strip().lower()
    return expected == observed


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target")
    parser.add_argument("--model")
    for name, option in (
        ("max_model_len", "max-model-len"),
        ("tensor_parallel_size", "tensor-parallel-size"),
        ("speculative_depth", "speculative-depth"),
    ):
        parser.add_argument(f"--{option}", dest=name, type=int)
    for name, option in (
        ("kv_cache_dtype", "kv-dtype"),
        ("speculative_method", "speculative-method"),
        ("speculative_attention", "speculative-attention"),
    ):
        parser.add_argument(f"--{option}", dest=name)
    args = parser.parse_args(argv)
    expected = ExpectedEffectiveConfig(
        **{field: getattr(args, field) for field in asdict(ExpectedEffectiveConfig())}
    )
    report = compare_effective_config(args.target, expected)
    print(json.dumps(asdict(report), sort_keys=True, separators=(",", ":")))
    return (
        0
        if report.available
        and report.checks
        and all(item.status == "match" for item in report.checks.values())
        else 2
    )


if __name__ == "__main__":
    raise SystemExit(main())
