#!/usr/bin/env python3
"""Backfill portable des résultats : export, plan et import entre deux bases.

Le bundle est un répertoire autonome (JSON Lines + manifeste) qui ne contient
ni UUID source, ni DSN, ni chemin local, ni configuration sensible. L'import
est idempotent : il ajoute les niveaux absents, ignore les niveaux identiques et
refuse tout le lot si un niveau diverge ou si une identité est ambiguë.

Commandes (DSN via l'environnement, jamais dans les arguments affichés) :

    uv run python -m scripts.backfill_results export --bundle ./lot-001
    uv run python -m scripts.backfill_results plan --bundle ./lot-001
    uv run python -m scripts.backfill_results import --bundle ./lot-001 --apply
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import shlex
import struct
import sys
import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any

import psycopg
import yaml
from psycopg.rows import dict_row

from apps.engine.constants import (
    GENERATION_CAPABILITY,
    GENERATION_METRIC_COLUMNS,
    GENERATION_OPTIONAL_FIELDS,
    NON_GENERATION_PAYLOAD_COLUMNS,
)
from apps.engine.domains.benchmarks.database import dataset_shape_of
from apps.engine.infra.postgres import UnsupportedMetricsSchema, require_generation_payload_check
from apps.engine.models.goodput import LevelGoodput
from apps.engine.models.run_identity import residual_identity_of
from apps.engine.models.sweep_stop import SweepStopRecord
from scripts.db.audit_name_knobs import NameKnobError, canonicalize_runtime_config

FORMAT_VERSION = 1
NORMALIZATION_VERSION = "2"
SCHEMA_VERSION = "authoritative-v1"
GENERATION_SCHEMA = "generation-v7"
MANIFEST_NAME = "manifest.json"
EXPERIMENTS_NAME = "experiments.jsonl"
METRICS_NAME = "metrics.jsonl"
SOURCE_ENV = "BENCH_BACKFILL_SOURCE_DSN"
TARGET_ENV = "BENCH_BACKFILL_TARGET_DSN"

IDENTITY_COLUMNS: tuple[str, ...] = (
    "model_name",
    "gpu_type",
    "num_gpus",
    "max_system_replicas",
    "runtime_version",
    "dataset",
    "runtime_config",
)

EXPERIMENT_FIELDS: tuple[str, ...] = (
    "identity_hash",
    *IDENTITY_COLUMNS,
    "benchmark_tool",
    "run_date",
    "system_config",
    "dataset_config",
)

METRIC_VALUE_FIELDS: tuple[str, ...] = (
    "concurrency",
    "ttft_ms",
    "itl_ms",
    "request_latency_ms",
    "goodput",
    "requests_per_second",
    "input_tokens_per_sec",
    "output_tokens_per_sec",
    "total_tokens_per_sec",
    "successful_requests",
    "errored_requests",
    "incomplete_requests",
    "duration_s",
    "warmup_duration_s",
    "cooldown_duration_s",
    "prompt_tokens_mean",
    "prefill_tok_s_p50",
    "prefill_tok_s_p95",
    "output_tok_s_p50",
    "output_tok_s_p95",
    "total_tok_s_p50",
    "total_tok_s_p95",
    "output_tok_s_per_user_p50",
    "output_tok_s_per_user_p95",
)

# Optional JSONB fields introduced after the first portable v7 bundles.
# Absent fields stay absent, including when re-exporting older bundles.
GENERATION_EXTRAS = frozenset(GENERATION_OPTIONAL_FIELDS) - {"goodput"}
METRIC_FIELDS: tuple[str, ...] = ("identity_hash", *METRIC_VALUE_FIELDS)
GENERATION_COMMON = tuple(
    name for name in METRIC_VALUE_FIELDS if name not in {*GENERATION_METRIC_COLUMNS, "goodput"}
)
COMMON_RATES = frozenset(
    {
        "requests_per_second",
        "input_tokens_per_sec",
        "duration_s",
        "warmup_duration_s",
        "cooldown_duration_s",
    }
)


#: Types déclarés du format portable, indépendants du SGBD source.
COLUMN_TYPES: dict[str, dict[str, str]] = {
    "experiments": {
        "identity_hash": "text",
        "model_name": "text",
        "gpu_type": "text",
        "num_gpus": "integer",
        "max_system_replicas": "integer",
        "runtime_version": "text",
        "dataset": "text",
        "runtime_config": "jsonb",
        "benchmark_tool": "text",
        "run_date": "date",
        "system_config": "jsonb",
        "dataset_config": "jsonb",
    },
    "metrics": {
        "identity_hash": "text",
        "concurrency": "integer",
        "ttft_ms": "jsonb",
        "itl_ms": "jsonb",
        "request_latency_ms": "jsonb",
        "goodput": "double precision",
        "requests_per_second": "double precision",
        "input_tokens_per_sec": "double precision",
        "output_tokens_per_sec": "double precision",
        "total_tokens_per_sec": "double precision",
        "successful_requests": "integer",
        "errored_requests": "integer",
        "incomplete_requests": "integer",
        "duration_s": "double precision",
        "warmup_duration_s": "double precision",
        "cooldown_duration_s": "double precision",
        "prompt_tokens_mean": "double precision",
        "prefill_tok_s_p50": "double precision",
        "prefill_tok_s_p95": "double precision",
        "output_tok_s_p50": "double precision",
        "output_tok_s_p95": "double precision",
        "total_tok_s_p50": "double precision",
        "total_tok_s_p95": "double precision",
        "output_tok_s_per_user_p50": "double precision",
        "output_tok_s_per_user_p95": "double precision",
    },
}

REQUIRED_EXPERIMENT_COLUMNS: frozenset[str] = frozenset(
    {"id", *IDENTITY_COLUMNS, "benchmark_tool", "run_date", "system_config", "dataset_config"}
)
REQUIRED_METRIC_COLUMNS: frozenset[str] = frozenset({"id", "experiment_id", *METRIC_VALUE_FIELDS})

#: Liste positive des clés de configuration exportables. Toute clé inconnue
#: bloque l'export : le bundle ne doit pas devenir un sac de métadonnées.
ALLOWED_RUNTIME_KEYS: frozenset[str] = frozenset(
    {
        "args",
        "attention_backend",
        "base_model",
        "block_size",
        "campaign_engine",
        "campaign_image",
        "campaign_profile",
        "campaign_recipe_sha256",
        "campaign_revision",
        "chat_template",
        "code_revision",
        "context_length",
        "data_parallel_size",
        "disable_log_requests",
        "draft_model",
        "dtype",
        "enable_async_output",
        "enable_auto_tool_choice",
        "enable_chunked_prefill",
        "enable_hierarchical_cache",
        "enable_prefix_caching",
        "enable_ssm",
        "engine",
        "engine_version",
        "enforce_eager",
        "extra_args",
        "gpu_memory_utilization",
        "kv_cache_dtype",
        "limit_mm_only",
        "limit_mm_per_prompt",
        "lora_modules",
        "max_model_len",
        "max_num_batched_tokens",
        "max_num_partial_prefills",
        "max_num_reqs",
        "max_num_seqs",
        "model",
        "model_name",
        "pipeline_parallel_size",
        "quantization",
        "radix_attention",
        "request_body_amendments",
        "revision",
        "runtime",
        "schedule_conservativeness",
        "schedule_policy",
        "scheduler_round_robin",
        "served_model_name",
        "skip_tokenizer_init",
        "sliding_window",
        "speculative_attention",
        "speculative_depth",
        "speculative_method",
        "speculative_model",
        "tensor_parallel_size",
        "tokenizer",
        "tokenizer_revision",
        "tp_size",
        "trust_remote_code",
        "version",
        "weights_quantization",
    }
)
ALLOWED_SYSTEM_KEYS: frozenset[str] = frozenset(
    {
        "attention_backend",
        "block_size",
        "campaign_engine",
        "campaign_image",
        "campaign_profile",
        "campaign_recipe_sha256",
        "campaign_yaml_sha256",
        "measurement_convention",
        "campaign_revision",
        "clock_mhz",
        "container",
        "context_length",
        "container_image",
        "cpu",
        "cpu_arch",
        "cpu_cores",
        "cpu_count",
        "cpu_model",
        "cpu_type",
        "cuda_version",
        "data_parallel_size",
        "driver_version",
        "dtype",
        "enable_async_output",
        "enable_chunked_prefill",
        "enable_expert_parallel",
        "enable_prefix_caching",
        "enforce_eager",
        "engine",
        "engine_version",
        "extra_args",
        "gpu_arch",
        "gpu_count",
        "gpu_memory_gb",
        "gpu_memory_utilization",
        "gpu_model",
        "gpu_type",
        "guidellm_tokenizer",
        "manifest_sha256",
        "image",
        "interconnect",
        "kernel",
        "kv_cache_dtype",
        "max_model_len",
        "max_num_batched_tokens",
        "max_num_seqs",
        "max_system_replicas",
        "memory_bandwidth_gbps",
        "memory_gb",
        "node_count",
        "num_gpus",
        "os",
        "overwrite_served_model_name",
        "pipeline_parallel_size",
        "platform",
        "power_limit_w",
        "quantization",
        "ram_gb",
        "recipes_version",
        "request_body_amendments",
        "rocm_version",
        "runtime_version",
        "seed",
        "served_model_name",
        "speculative_attention",
        "speculative_depth",
        "speculative_method",
        "swap_space",
        "sweep_stop",
        "system_max_cpu",
        "system_max_memory",
        "tensor_parallel_size",
        "tp_size",
        "trust_remote_code",
    }
)
ALLOWED_SWEEP_STOP_ROOT_KEYS: frozenset[str] = frozenset(
    {
        "expectation",
        "levels",
        "max_itl_ms",
        "min_prefill_speed_tok_s",
        "reason",
        "skipped_levels",
        "stopped",
        "stopped_after",
    }
)
ALLOWED_SWEEP_STOP_LEVEL_KEYS: frozenset[str] = frozenset(
    {
        "concurrency",
        "itl_p95_ms",
        "passed",
        "prefill_tokens_per_second",
        "ttft_p95_ms",
    }
)
ALLOWED_SWEEP_STOP_KEYS: frozenset[str] = (
    ALLOWED_SWEEP_STOP_ROOT_KEYS | ALLOWED_SWEEP_STOP_LEVEL_KEYS
)
ALLOWED_DATASET_KEYS: frozenset[str] = frozenset(
    {
        "concurrency",
        "dataset",
        "dataset_config",
        "dataset_id",
        "dataset_name",
        "dataset_split",
        "conversations",
        "cooldown",
        "duration_s",
        "extras",
        "file_dataset",
        "file_format",
        "graded",
        "guidellm_overrides",
        "id",
        "ignore_eos",
        "is_run_by_default",
        "kind",
        "max_seconds",
        "max_tokens",
        "min_tokens",
        "name",
        "num_prompts",
        "output_tokens",
        "prefix_buckets",
        "prefix_count",
        "prefix_tokens",
        "prompt_tokens",
        "request_count",
        "request_format",
        "expected_sha256",
        "bucket_weight",
        "requests_per_concurrency",
        "concurrencies",
        "revision",
        "sample_requests",
        "seed",
        "shuffle",
        "source",
        "split",
        "turns",
        "unique_prompt_prefix",
        "unique_prompts",
        "warmup",
    }
)
GENERIC_KEYS: frozenset[str] = frozenset(
    {"enabled", "mean", "name", "p50", "p95", "p99", "size", "type", "unit", "value", "version"}
)
VERSION_KEYS: frozenset[str] = frozenset(
    {
        "cuda_version",
        "driver_version",
        "engine_version",
        "kernel_version",
        "rocm_version",
        "runtime_version",
        "version",
    }
)
FORBIDDEN_KEYS: frozenset[str] = frozenset(
    {
        "access_key",
        "address",
        "allocation",
        "api_key",
        "apikey",
        "auth",
        "authorization",
        "base_url",
        "bearer",
        "connection",
        "conversation",
        "conversations",
        "cookie",
        "cookies",
        "credential",
        "customer",
        "deployment",
        "dsn",
        "email",
        "endpoint",
        "file",
        "headers",
        "host",
        "hostname",
        "ip",
        "kubeconfig",
        "namespace",
        "node",
        "node_name",
        "operator",
        "password",
        "path",
        "private_key",
        "prompt",
        "prompts",
        "raw_results",
        "response",
        "responses",
        "scheduled",
        "secret",
        "session",
        "session_token",
        "target",
        "token",
        "url",
        "uri",
        "user",
        "username",
    }
)
SENSITIVE_FRAGMENTS: tuple[str, ...] = (
    "password",
    "secret",
    "credential",
    "api_key",
    "apikey",
    "private_key",
    "access_key",
    "bearer",
    "dsn",
)
_URL_SCHEME = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*://")
_IPV4 = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")
_HEX64 = re.compile(r"^[0-9a-f]{64}$")
_CREDENTIAL_FLAGS: frozenset[str] = frozenset(
    {
        "api-key",
        "apikey",
        "auth-token",
        "access-token",
        "hf-token",
        "token",
        "password",
        "passwd",
        "secret",
        "authorization",
        "access-key",
        "secret-key",
        "private-key",
        "client-secret",
        "credentials",
    }
)
_CREDENTIAL_FLAG_SUFFIXES: tuple[str, ...] = (
    "-api-key",
    "-token",
    "-password",
    "-passwd",
    "-secret",
    "-access-key",
    "-private-key",
)


class BackfillError(ValueError):
    """Erreur de bundle, de schéma ou de configuration, sans DSN dans le message."""


class SensitiveValueError(BackfillError):
    """Une valeur interdite par la politique de publication est présente."""


class UnsupportedConfigError(BackfillError):
    """Une clé de configuration n'appartient pas à la liste positive."""


class BundleIntegrityError(BackfillError):
    """Le manifeste ou un fichier du bundle ne correspond plus."""


class CollisionError(BackfillError):
    """Le lot entre en collision avec l'état de la destination."""


@dataclass(frozen=True)
class StorageLayout:
    generation: bool = False
    real: frozenset[str] = frozenset()
    required_phases: frozenset[str] = frozenset()


@dataclass(frozen=True)
class DestinationState:
    """Vue minimale de la destination, sans DSN ni identité de client."""

    layout: StorageLayout = field(default_factory=StorageLayout)
    other_capabilities: frozenset[str] = frozenset()
    experiments: Mapping[str, str] = field(default_factory=dict)
    metrics: Mapping[tuple[str, int], Mapping[str, Any]] = field(default_factory=dict)
    dataset_shapes: Mapping[str, str] = field(default_factory=dict)
    system_residuals: Mapping[str, Mapping[str, Any]] = field(default_factory=dict)
    guidellm_tokenizers: Mapping[str, str] = field(default_factory=dict)
    sweep_stop_skipped: Mapping[str, frozenset[int]] = field(default_factory=dict)
    duplicate_identities: tuple[str, ...] = ()
    metric_rows: int = 0
    unmatchable_experiments: int = 0
    run_provenance: Mapping[str, Mapping[str, str]] = field(default_factory=dict)


@dataclass(frozen=True)
class Bundle:
    """Bundle vérifié et chargé en mémoire."""

    path: Path
    manifest: Mapping[str, Any]
    experiments: tuple[Mapping[str, Any], ...]
    metrics: tuple[Mapping[str, Any], ...]

    @property
    def content_sha256(self) -> str:
        value = self.manifest.get("content_sha256")
        if not isinstance(value, str) or not _HEX64.match(value):
            raise BundleIntegrityError("content_sha256 absent ou invalide")
        return value


def _decimal_json(value: Decimal) -> str:
    """Rend un Decimal comme nombre JSON exact, sans passer par un float.

    ``Decimal.normalize()`` arrondit selon le contexte global (28 chiffres par
    défaut) : on retire donc seulement les zéros de queue via ``as_tuple``.
    """
    if not value.is_finite():
        raise BackfillError("nombre non fini dans le bundle")
    sign, digits, exponent = value.as_tuple()
    if not isinstance(exponent, int):
        raise BackfillError("exposant décimal invalide dans le bundle")
    significant = list(digits)
    while len(significant) > 1 and significant[-1] == 0:
        significant.pop()
        exponent += 1
    if not any(significant):
        return "0"
    text = "".join(str(digit) for digit in significant)
    if exponent >= 0:
        text += "0" * exponent
    else:
        point = len(text) + exponent
        if point > 0:
            text = text[:point] + "." + text[point:]
        else:
            text = "0." + "0" * (-point) + text
    return ("-" if sign else "") + text


def _canonical_json_value(value: Any) -> str:
    if isinstance(value, Mapping):
        return (
            "{"
            + ",".join(
                f"{json.dumps(str(key), ensure_ascii=False)}:{_canonical_json_value(item)}"
                for key, item in sorted(value.items(), key=lambda pair: str(pair[0]))
            )
            + "}"
        )
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(_canonical_json_value(item) for item in value) + "]"
    if isinstance(value, Decimal):
        return _decimal_json(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            raise BackfillError("nombre non fini dans le bundle")
        return json.dumps(value, ensure_ascii=False, allow_nan=False)
    if isinstance(value, (str, int, bool)) or value is None:
        return json.dumps(value, ensure_ascii=False)
    raise BackfillError(f"valeur non sérialisable dans le bundle : {type(value).__name__}")


def canonical_json(value: Any) -> str:
    """Sérialisation canonique, indépendante de l'ordre des clés.

    Les Decimal sont écrits comme nombres JSON exacts : un ``numeric``
    PostgreSQL ne doit pas perdre de chiffres en traversant le bundle. Les
    floats restent sérialisés par ``json`` pour conserver les identités
    historiques (normalisation binaire documentée).
    """
    return _canonical_json_value(value)


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _jsonl_bytes(rows: Iterable[Mapping[str, Any]]) -> bytes:
    lines = [canonical_json(dict(row)) for row in rows]
    return ("\n".join(lines) + ("\n" if lines else "")).encode("utf-8")


def _require_text(row: Mapping[str, Any], key: str) -> str:
    value = row.get(key)
    if not isinstance(value, str) or not value.strip():
        raise BackfillError(f"champ texte requis manquant : {key}")
    return value


def _require_identity_text(row: Mapping[str, Any], key: str, *, publication: bool = True) -> str:
    """Un axe d'identité exporté ne peut pas porter une cible ou un secret.

    La lecture destination reste permissive : un corpus existant peut contenir
    un nom qui n'aurait jamais dû être publié, et cette valeur ne doit pas
    empêcher de planifier un lot sans rapport. L'export et la validation d'un
    bundle gardent la règle stricte.
    """
    value = _require_text(row, key)
    if publication and ("@" in value or _sensitive_string(value, key=key)):
        raise SensitiveValueError(f"identité interdite dans {key}")
    return value


def _require_int(row: Mapping[str, Any], key: str, *, minimum: int = 1) -> int:
    value = row.get(key)
    if isinstance(value, bool) or not isinstance(value, int):
        raise BackfillError(f"champ entier requis : {key}")
    if value < minimum:
        raise BackfillError(f"champ entier hors borne : {key}")
    return value


def _mapping(row: Mapping[str, Any], key: str) -> dict[str, Any]:
    value = row.get(key)
    if not isinstance(value, Mapping):
        raise BackfillError(f"champ objet requis : {key}")
    return dict(value)


def _decode_jsonb_text(value: Any, key: str) -> dict[str, Any]:
    """Décode un JSONB lu en texte pour conserver les ``numeric`` exacts."""
    if not isinstance(value, str):
        raise BackfillError(f"{key} JSONB non textuel")
    try:
        parsed = json.loads(value, parse_float=Decimal)
    except json.JSONDecodeError as error:
        raise BackfillError(f"{key} JSONB invalide") from error
    if not isinstance(parsed, Mapping):
        raise BackfillError(f"champ objet requis : {key}")
    return dict(parsed)


def _hydrate_jsonb_text(row: dict[str, Any]) -> dict[str, Any]:
    """Remplace les colonnes JSONB textuelles par leur objet exact."""
    for key in ("runtime_config", "system_config", "dataset_config"):
        raw_key = f"{key}_raw"
        if raw_key in row:
            row[key] = _decode_jsonb_text(row.pop(raw_key), key)
    return row


def _hydrate_metric_jsonb(row: dict[str, Any]) -> dict[str, Any]:
    """Conserve les décimales exactes des distributions JSONB de métriques."""
    for key in ("ttft_ms", "itl_ms", "request_latency_ms"):
        raw_key = f"{key}_raw"
        if raw_key in row:
            row[key] = _decode_jsonb_text(row.pop(raw_key), key)
    return row


def _date_text(value: Any) -> str:
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, str):
        try:
            return date.fromisoformat(value).isoformat()
        except ValueError as error:
            raise BackfillError("run_date doit être une date ISO") from error
    raise BackfillError("run_date doit être une date ISO")


PUBLIC_IMAGE_PREFIXES: tuple[str, ...] = (
    "docker.io/",
    "index.docker.io/",
    "ghcr.io/",
    "mcr.microsoft.com/",
    "nvcr.io/",
    "public.ecr.aws/",
    "quay.io/",
    "registry.k8s.io/",
    "vllm/",
    "lmsysorg/",
    "rocm/",
)


def _public_image_reference(value: str) -> bool:
    """N'accepte qu'un registre public connu, jamais un hôte interne."""
    text = value.strip().lower()
    return bool(text) and any(text.startswith(prefix) for prefix in PUBLIC_IMAGE_PREFIXES)


def _portable_digest_image_reference(value: str, *, key: str) -> bool:
    """Accept a local content digest without accepting a local image path."""
    return key.strip().lower().replace("_", "-") == "campaign-image" and bool(
        re.fullmatch(r"sha256:[0-9a-f]{64}", value.strip(), re.IGNORECASE)
    )


_IMAGE_FLAGS: frozenset[str] = frozenset({"--container-image", "--docker-image", "--image"})


def _image_flag(token: str) -> bool:
    """Reconnaît un drapeau d'image, éventuellement sous forme inline."""
    return token.split("=", 1)[0].strip().lower().replace("_", "-") in _IMAGE_FLAGS


def _image_key(key: object) -> bool:
    """Reconnaît une clé de configuration qui porte une image de conteneur."""
    normalized = str(key).strip().lower().replace("_", "-")
    return normalized in {
        "campaign-image",
        "container-image",
        "docker-image",
        "image",
    } or _image_flag(normalized)


def _scrub_argument_list(values: Sequence[Any]) -> list[Any]:
    """Retire les images non publiques d'une liste d'arguments.

    Les deux formes ``--image X`` et ``--image=X`` sont traitées. Les autres
    arguments restent dans l'ordre, y compris lorsqu'ils ressemblent à un nom
    de modèle.
    """
    result: list[Any] = []
    index = 0
    while index < len(values):
        token = values[index]
        if isinstance(token, str) and _image_flag(token):
            flag, separator, inline = token.partition("=")
            if separator:
                if _public_image_reference(inline):
                    result.append(token)
                index += 1
                continue
            following = values[index + 1] if index + 1 < len(values) else None
            if isinstance(following, str) and _public_image_reference(following):
                result.extend([token, following])
            index += 2
            continue
        result.append(_scrub_private_images(token))
        index += 1
    return result


def _scrub_private_images(value: Any) -> Any:
    """Retire récursivement les références d'image non publiques.

    Couvre les clés dédiées, les listes d'arguments et les chaînes de
    commande, afin qu'un registre interne ne fuie pas par ``args`` ou
    ``extra_args``.
    """
    if isinstance(value, Mapping):
        result: dict[str, Any] = {}
        for key, item in value.items():
            if _image_key(key):
                if isinstance(item, str) and not (
                    _public_image_reference(item)
                    or _portable_digest_image_reference(item, key=str(key))
                ):
                    continue
                if isinstance(item, list):
                    public_items = [
                        entry
                        for entry in item
                        if not isinstance(entry, str) or _public_image_reference(entry)
                    ]
                    if public_items:
                        result[str(key)] = [_scrub_private_images(entry) for entry in public_items]
                    continue
            result[str(key)] = _scrub_private_images(item)
        return result
    if isinstance(value, list):
        return _scrub_argument_list(value)
    if isinstance(value, str):
        try:
            tokens = shlex.split(value)
        except ValueError:
            # Une chaîne mal formée ne doit pas échapper au contrôle : le
            # découpage sur les espaces reste assez fidèle pour retirer un
            # drapeau d'image et sa valeur.
            tokens = value.split()
        if not any(_image_flag(token) for token in tokens):
            return value
        scrubbed = _scrub_argument_list(tokens)
        # Une chaîne réduite à une image privée devient vide : la clé subsiste,
        # mais aucune référence de registre ne peut être réintroduite par le
        # repli sur la valeur d'origine.
        return shlex.join(scrubbed) if scrubbed else ""
    return value


@lru_cache(maxsize=1)
def _public_dataset_names() -> frozenset[str]:
    """Noms de workloads du registre public, seuls exportables tels quels."""
    try:
        document = yaml.safe_load(
            (Path(__file__).resolve().parents[1] / "config" / "datasets.yml").read_text(
                encoding="utf-8"
            )
        )
    except (OSError, yaml.YAMLError):
        return frozenset()
    datasets = document.get("datasets") if isinstance(document, Mapping) else None
    if not isinstance(datasets, Mapping):
        return frozenset()
    return frozenset(str(name) for name in datasets)


def _sensitive_key(key: str) -> bool:
    lowered = key.strip().lower()
    return lowered in FORBIDDEN_KEYS or any(fragment in lowered for fragment in SENSITIVE_FRAGMENTS)


_VERSION_LITERAL = re.compile(r"^v?\d+(?:\.\d+){1,3}(?:[-+][0-9A-Za-z.-]+)?$")


def _version_literal(value: str, key: str) -> bool:
    """Un identifiant de version peut ressembler à une IPv4 sans en être une."""
    if key in VERSION_KEYS:
        return bool(_VERSION_LITERAL.fullmatch(value))
    if key == "container_image":
        repository, separator, tag = value.rpartition(":")
        return bool(separator and repository and not _IPV4.search(repository)) and bool(
            _VERSION_LITERAL.fullmatch(tag)
        )
    return False


def _credential_flag(token: str) -> bool:
    """Reconnaît un drapeau dont la valeur associée est un secret."""
    stripped = token.strip()
    # Un drapeau commence par un tiret. Sans cette condition, une valeur
    # ordinaire comme « my-token » serait classée comme porteuse de secret.
    if not stripped.startswith("-"):
        return False
    lowered = stripped.lower().replace("_", "-").lstrip("-")
    return lowered in _CREDENTIAL_FLAGS or lowered.endswith(_CREDENTIAL_FLAG_SUFFIXES)


def _sensitive_string(value: str, *, key: str = "") -> bool:
    stripped = value.strip()
    if not stripped:
        return False
    if _URL_SCHEME.match(stripped) or stripped.startswith(("/", "~", "file:")):
        return True
    if re.match(r"^[A-Za-z]:[\\/]", stripped):
        return True
    if "-----BEGIN " in stripped:
        return True
    lowered = stripped.lower()
    if any(
        marker in lowered
        for marker in (
            "password=",
            "passwd=",
            "api_key=",
            "api-key=",
            "apikey=",
            "token=",
            "auth_token=",
            "auth-token=",
            "access_token=",
            "access-token=",
            "hf_token=",
            "hf-token=",
            "secret=",
            "dsn=",
            "host=",
            "port=",
            "dbname=",
            "sslmode=",
            "sslrootcert=",
            "sslcert=",
            "sslkey=",
        )
    ):
        return True
    return bool(_IPV4.search(stripped)) and not _version_literal(stripped, key)


def _sanitize_value(
    value: Any,
    *,
    allowed: frozenset[str],
    path: str,
    key: str = "",
    previous: str | None = None,
) -> Any:
    if value is None or isinstance(value, bool):
        return value
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            raise BackfillError(f"valeur non finie dans {path}")
        return value
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise BackfillError(f"valeur non finie dans {path}")
        return value
    if isinstance(value, str):
        if previous is not None and _credential_flag(previous):
            raise SensitiveValueError(f"valeur de drapeau sensible dans {path}")
        # Forme inline « --authorization=... » : le nom du drapeau est la
        # partie avant le premier signe égal. Une chaîne d'arguments peut aussi
        # contenir un drapeau séparé par un espace (« --api-key secret ») ;
        # on inspecte chaque jeton, sans confondre une valeur ordinaire comme
        # « my-token » avec un drapeau.
        for token in value.split():
            flag = token.split("=", 1)[0] if "=" in token else token
            if _credential_flag(flag):
                raise SensitiveValueError(f"valeur de drapeau sensible dans {path}")
        if _sensitive_string(value, key=key):
            raise SensitiveValueError(f"valeur interdite dans {path}")
        return value
    if isinstance(value, Mapping):
        return sanitize_config(value, allowed=allowed, path=path)
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes, bytearray)):
        result: list[Any] = []
        previous_item: str | None = None
        for index, item in enumerate(value):
            result.append(
                _sanitize_value(
                    item,
                    allowed=allowed,
                    path=f"{path}[{index}]",
                    key=key,
                    previous=previous_item,
                )
            )
            previous_item = item if isinstance(item, str) else None
        return result
    raise UnsupportedConfigError(f"type non exportable dans {path}")


def _sanitize_sweep_stop_level(item: Any, *, path: str) -> dict[str, Any]:
    if not isinstance(item, Mapping):
        raise UnsupportedConfigError(f"niveau sweep_stop non objet dans {path}")
    level: dict[str, Any] = {}
    for key, value in item.items():
        if not isinstance(key, str) or not key.strip():
            raise UnsupportedConfigError(f"clé invalide dans {path}")
        normalized = key.strip()
        if _sensitive_key(key):
            raise SensitiveValueError(f"clé interdite dans {path} : {key}")
        if normalized not in ALLOWED_SWEEP_STOP_LEVEL_KEYS:
            raise UnsupportedConfigError(f"clé non exportable dans {path} : {key}")
        if normalized in level:
            raise UnsupportedConfigError(f"clé dupliquée après normalisation dans {path} : {key}")
        level[normalized] = _sanitize_value(
            value,
            allowed=ALLOWED_SWEEP_STOP_LEVEL_KEYS,
            path=f"{path}.{normalized}",
            key=normalized,
        )
    return level


def _sanitize_sweep_stop(value: Any, *, path: str) -> dict[str, Any] | None:
    """Valide et assainit ``system_config.sweep_stop`` sans accepter ``GENERIC_KEYS``."""
    if value is None:
        return None
    if not isinstance(value, Mapping):
        raise UnsupportedConfigError(f"sweep_stop doit être un objet JSON dans {path}")
    sanitized: dict[str, Any] = {}
    for key, item in value.items():
        if not isinstance(key, str) or not key.strip():
            raise UnsupportedConfigError(f"clé invalide dans {path}")
        normalized = key.strip()
        if _sensitive_key(key):
            raise SensitiveValueError(f"clé interdite dans {path} : {key}")
        if normalized not in ALLOWED_SWEEP_STOP_ROOT_KEYS:
            raise UnsupportedConfigError(f"clé non exportable dans {path} : {key}")
        if normalized in sanitized:
            raise UnsupportedConfigError(f"clé dupliquée après normalisation dans {path} : {key}")
        if normalized == "levels":
            if not isinstance(item, Sequence) or isinstance(item, (str, bytes, bytearray)):
                raise UnsupportedConfigError(f"levels doit être une liste dans {path}.levels")
            sanitized["levels"] = [
                _sanitize_sweep_stop_level(entry, path=f"{path}.levels[{idx}]")
                for idx, entry in enumerate(item)
            ]
            continue
        sanitized[normalized] = _sanitize_value(
            item,
            allowed=ALLOWED_SWEEP_STOP_ROOT_KEYS,
            path=f"{path}.{normalized}",
            key=normalized,
        )
    try:
        SweepStopRecord.model_validate(sanitized)
    except Exception as error:
        raise UnsupportedConfigError(f"sweep_stop invalide dans {path} : {error}") from error
    return sanitized


_ROCM_EXTRA_ARGS_SCALARS: dict[str, tuple[type, frozenset[Any] | None]] = {
    "monokernel": (bool, None),
    "moe_backend": (str, frozenset({"aiter"})),
}
_ROCM_EXTRA_ARGS_NESTED: dict[str, dict[str, tuple[type, frozenset[Any] | None]]] = {
    "attention_config": {
        "indexer_kv_dtype": (str, frozenset({"mxfp4"})),
        "indexer_sparse_logits": (bool, None),
    },
    "speculative_config": {
        "method": (str, frozenset({"dspark"})),
        "num_speculative_tokens": (int, frozenset({5})),
        "draft_sample_method": (str, frozenset({"probabilistic"})),
        "rejection_sample_method": (str, frozenset({"block"})),
        "enable_adaptive_verification": (bool, frozenset({False})),
    },
    "engram_config": {"cpu_offload": (bool, frozenset({False}))},
}


def _sanitize_rocm_extra_args(value: Any, *, path: str) -> Any:
    """Keep the portable AMD launch knobs without opening the generic key set."""
    if not isinstance(value, Mapping):
        return _sanitize_value(value, allowed=ALLOWED_SYSTEM_KEYS, path=path, key="extra_args")
    result: dict[str, Any] = {}
    for raw_key, item in value.items():
        if not isinstance(raw_key, str) or not raw_key.strip():
            raise UnsupportedConfigError(f"clé invalide dans {path}")
        key = raw_key.strip()
        if key in result:
            raise UnsupportedConfigError(f"clé dupliquée après normalisation dans {path} : {key}")
        if key in _ROCM_EXTRA_ARGS_SCALARS:
            expected, choices = _ROCM_EXTRA_ARGS_SCALARS[key]
            if type(item) is not expected or (choices is not None and item not in choices):
                raise UnsupportedConfigError(f"valeur non exportable dans {path}.{key}")
            result[key] = item
            continue
        if key in _ROCM_EXTRA_ARGS_NESTED:
            if not isinstance(item, Mapping) or set(item) != set(_ROCM_EXTRA_ARGS_NESTED[key]):
                raise UnsupportedConfigError(f"configuration exacte requise dans {path}.{key}")
            nested: dict[str, Any] = {}
            for nested_key, nested_value in item.items():
                expected, choices = _ROCM_EXTRA_ARGS_NESTED[key][nested_key]
                if type(nested_value) is not expected or (
                    choices is not None and nested_value not in choices
                ):
                    raise UnsupportedConfigError(
                        f"valeur non exportable dans {path}.{key}.{nested_key}"
                    )
                nested[nested_key] = nested_value
            result[key] = nested
            continue
        # Apply the ordinary sensitive-key and provenance checks unchanged.
        result.update(sanitize_config({raw_key: item}, allowed=ALLOWED_SYSTEM_KEYS, path=path))
    return result


def sanitize_config(
    value: Mapping[str, Any],
    *,
    allowed: frozenset[str],
    path: str = "config",
) -> dict[str, Any]:
    """Applique la liste positive et refuse clés, chemins, URLs et secrets."""
    result: dict[str, Any] = {}
    for key, item in value.items():
        if not isinstance(key, str) or not key.strip():
            raise UnsupportedConfigError(f"clé invalide dans {path}")
        normalized = key.strip()
        # Un compte de conversations est un agrégat exportable ; une liste de
        # conversations brutes reste interdite par la liste positive.
        counted_conversations = (
            normalized == "conversations"
            and isinstance(item, int)
            and not isinstance(item, bool)
            and item >= 0
        )
        if _sensitive_key(key) and not counted_conversations:
            raise SensitiveValueError(f"clé interdite dans {path} : {key}")
        # Le plan de charge GuideLLM indexe ses niveaux par débit : les clés
        # « 1 », « 2 », … sont des valeurs, pas des noms de configuration.
        rate_key = path.endswith("requests_per_concurrency") and normalized.isdigit()
        if normalized not in allowed and normalized not in GENERIC_KEYS and not rate_key:
            raise UnsupportedConfigError(f"clé non exportable dans {path} : {key}")
        if normalized in result:
            raise UnsupportedConfigError(f"clé dupliquée après normalisation dans {path} : {key}")
        if normalized == "measurement_convention" and (
            path != "system_config" or item != "guidellm-v7-phase-span"
        ):
            raise UnsupportedConfigError("convention de mesure non exportable")
        if normalized in {"manifest_sha256", "campaign_recipe_sha256", "campaign_yaml_sha256"}:
            valid_roots = (
                {"system_config"}
                if normalized != "campaign_recipe_sha256"
                else {"system_config", "runtime_config"}
            )
            if (
                path not in valid_roots
                or not isinstance(item, str)
                or not re.fullmatch(r"[0-9a-f]{64}", item)
            ):
                raise UnsupportedConfigError(f"empreinte non exportable dans {path}.{normalized}")
        if normalized in {"sweep_stop", "guidellm_tokenizer"} and path != "system_config":
            raise UnsupportedConfigError(f"clé réservée à la racine system_config : {path}.{key}")
        if path == "system_config" and normalized == "sweep_stop":
            result[normalized] = _sanitize_sweep_stop(item, path=f"{path}.{normalized}")
            continue
        if path == "system_config" and normalized == "guidellm_tokenizer":
            if item is not None and not isinstance(item, str):
                raise UnsupportedConfigError(
                    f"guidellm_tokenizer doit être une chaîne dans {path}.{normalized}"
                )
        if path == "system_config" and normalized == "extra_args":
            result[normalized] = _sanitize_rocm_extra_args(item, path=f"{path}.{normalized}")
            continue
        result[normalized] = _sanitize_value(
            item,
            allowed=allowed | GENERIC_KEYS,
            path=f"{path}.{normalized}",
            key=normalized,
        )
    return result


def identity_of(experiment: Mapping[str, Any], *, publication: bool = True) -> dict[str, Any]:
    """Sept axes canoniques, runtime_config inclus et canonicalisé."""
    runtime_config = experiment.get("runtime_config")
    if not isinstance(runtime_config, Mapping):
        raise BackfillError("runtime_config doit être un objet JSON")
    try:
        canonical_runtime = canonicalize_runtime_config(runtime_config)
    except NameKnobError as error:
        raise BackfillError(f"runtime_config ambigu : {error}") from error
    identity = {
        "model_name": _require_identity_text(experiment, "model_name", publication=publication),
        "gpu_type": _require_identity_text(experiment, "gpu_type", publication=publication),
        "num_gpus": _require_int(experiment, "num_gpus"),
        "max_system_replicas": _require_int(experiment, "max_system_replicas"),
        "runtime_version": _require_identity_text(
            experiment, "runtime_version", publication=publication
        ),
        "dataset": _require_identity_text(experiment, "dataset", publication=publication),
        "runtime_config": canonical_runtime,
    }
    return identity


def _canonical_identity_value(value: Any, *, legacy_floats: bool = False) -> Any:
    """Canonise les nombres de l'identité sans confondre booléens et entiers.

    Les ``Decimal`` non entiers restent exacts : deux décimales distinctes ne
    doivent pas fusionner par un passage binaire. ``legacy_floats`` reproduit
    l'ancien condensé pour les bundles déjà exportés, sans l'utiliser pour de
    nouvelles identités.
    """
    if isinstance(value, Mapping):
        return {
            str(key): _canonical_identity_value(item, legacy_floats=legacy_floats)
            for key, item in value.items()
        }
    if isinstance(value, (list, tuple)):
        return [_canonical_identity_value(item, legacy_floats=legacy_floats) for item in value]
    if isinstance(value, bool) or isinstance(value, str) or value is None:
        return value
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            raise BackfillError("nombre non fini dans l'identité")
        return int(value) if value.is_integer() else value
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise BackfillError("nombre non fini dans l'identité")
        if value == value.to_integral_value():
            return int(value)
        return float(value) if legacy_floats else value
    return value


def identity_digest(
    identity: Mapping[str, Any],
    *,
    normalize_numbers: bool = True,
    legacy_floats: bool = False,
) -> str:
    payload = (
        _canonical_identity_value(dict(identity), legacy_floats=legacy_floats)
        if normalize_numbers
        else dict(identity)
    )
    return _sha256(canonical_json(payload).encode("utf-8"))


def normalize_experiment(row: Mapping[str, Any]) -> dict[str, Any]:
    """Construit une ligne de bundle depuis une ligne source."""
    # Canoniser avant la liste positive : un alias de knob (servedModelName,
    # --served-model-name) doit être résolu avant d'être accepté ou refusé.
    # La canonicalisation retire aussi les marqueurs sans valeur, comme le fait
    # déjà identity_of ; le bundle ne conserve donc que la forme canonique.
    try:
        canonical_runtime = canonicalize_runtime_config(_mapping(row, "runtime_config"))
    except NameKnobError as error:
        raise BackfillError(f"runtime_config ambigu : {error}") from error
    runtime_config = _scrub_private_images(
        sanitize_config(
            canonical_runtime,
            allowed=ALLOWED_RUNTIME_KEYS,
            path="runtime_config",
        )
    )
    identity = identity_of({**row, "runtime_config": runtime_config})
    raw_system_config = dict(_mapping(row, "system_config"))
    # Le chemin de poids n'appartient pas au bundle : l'identité métier porte
    # déjà le nom du modèle, et un URI de stockage peut révéler une cible.
    raw_system_config.pop("model", None)
    # Les amendments de requête sont déjà portés par runtime_config ; le
    # doublon de system_config contient des clés de corps HTTP arbitraires.
    raw_system_config.pop("request_body_amendments", None)
    system_config = _scrub_private_images(
        sanitize_config(raw_system_config, allowed=ALLOWED_SYSTEM_KEYS, path="system_config")
    )
    if system_config.get("campaign_recipe_sha256") != runtime_config.get("campaign_recipe_sha256"):
        raise UnsupportedConfigError("campaign_recipe_sha256 incohérent entre système et runtime")
    dataset_config = sanitize_config(
        _mapping(row, "dataset_config"), allowed=ALLOWED_DATASET_KEYS, path="dataset_config"
    )
    return {
        "identity_hash": identity_digest(identity),
        **identity,
        "benchmark_tool": _require_text(row, "benchmark_tool"),
        "run_date": _date_text(row.get("run_date")),
        "system_config": system_config,
        "dataset_config": dataset_config,
    }


def _require_number(value: Any, key: str, *, nullable: bool = False) -> Any:
    if value is None and nullable:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        raise BackfillError(f"champ numérique requis : {key}")
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise BackfillError(f"champ numérique non fini : {key}")
        return value
    if isinstance(value, float) and not math.isfinite(value):
        raise BackfillError(f"champ numérique non fini : {key}")
    return value


def _metric_mapping(row: Mapping[str, Any], key: str) -> dict[str, Any]:
    value = row.get(key)
    if not isinstance(value, Mapping):
        raise BackfillError(f"champ objet requis : {key}")
    return sanitize_config(value, allowed=GENERIC_KEYS, path=key)


def normalize_metric(row: Mapping[str, Any], *, generation: bool = False) -> dict[str, Any]:
    """Construit une ligne de métrique sans ``raw_results`` ni identifiant source."""
    identity_hash = row.get("identity_hash")
    if not isinstance(identity_hash, str) or not _HEX64.match(identity_hash):
        raise BackfillError("identity_hash de métrique invalide")
    result: dict[str, Any] = {
        "identity_hash": identity_hash,
        "concurrency": _require_int(row, "concurrency"),
        "request_latency_ms": _metric_mapping(row, "request_latency_ms"),
    }
    for key in ("ttft_ms", "itl_ms"):
        result[key] = None if generation and row.get(key) is None else _metric_mapping(row, key)
    required_numbers = (
        "requests_per_second",
        "input_tokens_per_sec",
        "output_tokens_per_sec",
        "total_tokens_per_sec",
        "duration_s",
    )
    for key in required_numbers:
        value = _require_number(
            row.get(key), key, nullable=generation and key in GENERATION_METRIC_COLUMNS
        )
        if key == "duration_s" and (value < 0 or (not generation and value == 0)):
            raise BackfillError("duration_s doit être positif")
        result[key] = value
    for key in ("successful_requests", "errored_requests", "incomplete_requests"):
        result[key] = _require_int(row, key, minimum=0)
    for key in (
        "warmup_duration_s",
        "cooldown_duration_s",
        "prompt_tokens_mean",
        "prefill_tok_s_p50",
        "prefill_tok_s_p95",
        "output_tok_s_p50",
        "output_tok_s_p95",
        "total_tok_s_p50",
        "total_tok_s_p95",
        "output_tok_s_per_user_p50",
        "output_tok_s_per_user_p95",
    ):
        result[key] = _require_number(row.get(key), key, nullable=True)
    goodput = row.get("goodput")
    if generation:
        if goodput is not None:
            try:
                level = LevelGoodput.model_validate(goodput)
            except ValueError:
                raise BackfillError("Invalid v7 joint goodput") from None
            if level.evaluated_successful_requests > result[
                "successful_requests"
            ] or level.total_requests != sum(
                result[k]
                for k in ("successful_requests", "errored_requests", "incomplete_requests")
            ):
                raise BackfillError("Mismatched v7 joint goodput counts")
        # Preserve the decoded JSONB decimals exactly after validation.
        result["goodput"] = goodput
        if "tpot_ms" in row:
            tpot = _mapping(row, "tpot_ms")
            if not tpot or set(tpot) - {"mean", "p50", "p95", "p99"}:
                raise BackfillError("Invalid TPOT summary")
            result["tpot_ms"] = {k: _require_number(v, k) for k, v in tpot.items()}
        for key in (
            "output_tokens_per_iteration_mean",
            "spec_decode_mean_acceptance_length",
            "prefix_cache_hit_rate",
        ):
            if key in row:
                value = _require_number(row[key], key)
                if value < 0 or (key == "prefix_cache_hit_rate" and value > 1):
                    raise BackfillError(f"Invalid generation measurement: {key}")
                result[key] = value
    else:
        result["goodput"] = _require_number(goodput, "goodput", nullable=True)
    return result


def validate_experiment_row(row: Mapping[str, Any]) -> dict[str, Any]:
    if set(row) != set(EXPERIMENT_FIELDS):
        raise BundleIntegrityError("colonnes d'expérience inattendues")
    identity = identity_of(row)
    expected = identity_digest(identity)
    legacy = identity_digest(identity, normalize_numbers=False)
    legacy_float = identity_digest(identity, legacy_floats=True)
    if row.get("identity_hash") not in {expected, legacy, legacy_float}:
        raise BundleIntegrityError("identity_hash d'expérience incohérent")
    normalized = normalize_experiment(row)
    if normalized["identity_hash"] != expected:
        raise BundleIntegrityError("expérience non reproductible")
    return normalized


def validate_metric_row(row: Mapping[str, Any], *, generation: bool = False) -> dict[str, Any]:
    if set(row) - (GENERATION_EXTRAS if generation else set()) != set(METRIC_FIELDS):
        raise BundleIntegrityError("colonnes de métrique inattendues")
    return normalize_metric(row, generation=generation)


FILTER_KEYS = frozenset(
    {"since", "until", "model_name", "dataset", "gpu_type", "runtime_version", "batch_size"}
)
_FILTER_SECRET_RE = re.compile(
    r"(?:password|passwd|secret|token|api[_-]?key|authorization|bearer|"
    r"postgres(?:ql)?://|mysql://|redis://|s3://|host=|dbname=|user=|dsn)",
    re.IGNORECASE,
)


def _validated_filters(filters: Mapping[str, Any]) -> dict[str, Any]:
    """Refuse les métadonnées de filtre non publiables avant toute écriture.

    Les filtres proviennent d'arguments CLI et finissent dans le manifeste. Un
    DSN ou un identifiant collé à ``--dataset`` ne doit jamais être sérialisé,
    même quand le filtre ne sélectionne aucune ligne.
    """
    unexpected = sorted(set(filters) - FILTER_KEYS)
    if unexpected:
        raise BackfillError(f"filtres de manifeste inattendus : {', '.join(unexpected)}")
    clean: dict[str, Any] = {}
    for key, value in filters.items():
        if value is None:
            clean[key] = None
            continue
        if key == "batch_size":
            if isinstance(value, bool) or not isinstance(value, int):
                raise BackfillError("filtre batch_size invalide")
            clean[key] = value
            continue
        if not isinstance(value, str):
            raise BackfillError(f"filtre {key} invalide")
        text = value.strip()
        if (
            not text
            or text != value
            or len(text) > 512
            or any(ord(character) < 32 or ord(character) == 127 for character in text)
            or "@" in text
            or _FILTER_SECRET_RE.search(text)
        ):
            raise BackfillError(f"filtre {key} non publiable ; valeur retirée du manifeste")
        if key == "dataset" and text not in _public_dataset_names():
            # La valeur reste utilisée pour la requête source, mais un nom
            # libre peut révéler un client : le manifeste ne la publie pas.
            clean[key] = None
            continue
        clean[key] = text
    return clean


def _manifest_payload(
    experiments: Sequence[Mapping[str, Any]],
    metrics: Sequence[Mapping[str, Any]],
    *,
    filters: Mapping[str, Any],
    source_schema: str,
    export_id: str,
    created_at: str,
) -> dict[str, Any]:
    experiments_bytes = _jsonl_bytes(experiments)
    metrics_bytes = _jsonl_bytes(metrics)
    content_sha = _sha256(experiments_bytes + b"\x00" + metrics_bytes)
    return {
        "format_version": FORMAT_VERSION,
        "normalization_version": NORMALIZATION_VERSION,
        "schema": source_schema,
        "export_id": export_id,
        "created_at": created_at,
        "filters": _validated_filters(filters),
        "columns": {
            "experiments": list(EXPERIMENT_FIELDS),
            "metrics": list(METRIC_FIELDS),
        },
        "types": COLUMN_TYPES,
        "counts": {"experiments": len(experiments), "metrics": len(metrics)},
        "files": {
            EXPERIMENTS_NAME: {
                "bytes": len(experiments_bytes),
                "sha256": _sha256(experiments_bytes),
            },
            METRICS_NAME: {
                "bytes": len(metrics_bytes),
                "sha256": _sha256(metrics_bytes),
            },
        },
        "content_sha256": content_sha,
    }


def bundle_from_rows(
    experiments: Sequence[Mapping[str, Any]],
    metrics: Sequence[Mapping[str, Any]],
    output_dir: str | Path,
    *,
    filters: Mapping[str, Any] | None = None,
    source_schema: str = SCHEMA_VERSION,
    export_id: str | None = None,
    created_at: str | None = None,
) -> dict[str, Any]:
    """Écrit un bundle validé et renvoie son manifeste (sans connexion)."""
    if source_schema not in {SCHEMA_VERSION, GENERATION_SCHEMA}:
        raise BackfillError("schéma de bundle inconnu")
    validated_filters = _validated_filters(filters or {})
    normalized_experiments = [normalize_experiment(row) for row in experiments]
    normalized_experiments.sort(key=lambda row: row["identity_hash"])
    hashes = [row["identity_hash"] for row in normalized_experiments]
    if len(hashes) != len(set(hashes)):
        raise BackfillError("deux expériences partagent la même identité à sept axes")
    normalized_metrics = [
        normalize_metric(row, generation=source_schema == GENERATION_SCHEMA) for row in metrics
    ]
    normalized_metrics.sort(key=lambda row: (row["identity_hash"], row["concurrency"]))
    keys = [(row["identity_hash"], row["concurrency"]) for row in normalized_metrics]
    if len(keys) != len(set(keys)):
        raise BackfillError("deux métriques partagent la même identité et concurrence")
    unknown = {row["identity_hash"] for row in normalized_metrics} - set(hashes)
    if unknown:
        raise BackfillError("métrique sans expérience correspondante dans le lot")

    destination = Path(output_dir)
    manifest_path = destination / MANIFEST_NAME
    if manifest_path.exists():
        raise BackfillError("un bundle existe déjà dans ce répertoire")
    destination.mkdir(parents=True, exist_ok=True)
    payload = _manifest_payload(
        normalized_experiments,
        normalized_metrics,
        filters=validated_filters,
        source_schema=source_schema,
        export_id=export_id or str(uuid.uuid4()),
        created_at=created_at or datetime.now(UTC).isoformat(),
    )
    experiments_bytes = _jsonl_bytes(normalized_experiments)
    metrics_bytes = _jsonl_bytes(normalized_metrics)
    temp_experiments = destination / f".{EXPERIMENTS_NAME}.tmp"
    temp_metrics = destination / f".{METRICS_NAME}.tmp"
    temp_manifest = destination / f".{MANIFEST_NAME}.tmp"
    try:
        temp_experiments.write_bytes(experiments_bytes)
        temp_metrics.write_bytes(metrics_bytes)
        temp_manifest.write_text(
            json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
            encoding="utf-8",
        )
        os.replace(temp_experiments, destination / EXPERIMENTS_NAME)
        os.replace(temp_metrics, destination / METRICS_NAME)
        os.replace(temp_manifest, manifest_path)
    finally:
        for path in (temp_experiments, temp_metrics, temp_manifest):
            path.unlink(missing_ok=True)
    return payload


def _read_regular_file(path: Path, root: Path) -> bytes:
    resolved = path.resolve()
    if not resolved.is_relative_to(root):
        raise BundleIntegrityError("fichier hors du bundle")
    if path.is_symlink() or not resolved.is_file():
        raise BundleIntegrityError("fichier de bundle invalide")
    return resolved.read_bytes()


def load_bundle(bundle_dir: str | Path) -> Bundle:
    """Charge et vérifie intégralement un bundle avant tout accès à une base."""
    root = Path(bundle_dir).resolve()
    manifest_path = root / MANIFEST_NAME
    if manifest_path.is_symlink() or not manifest_path.is_file():
        raise BundleIntegrityError("manifeste absent")
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"), parse_float=Decimal)
    except (OSError, json.JSONDecodeError) as error:
        raise BundleIntegrityError("manifeste illisible") from error
    if not isinstance(manifest, Mapping):
        raise BundleIntegrityError("manifeste non objet")
    if manifest.get("format_version") != FORMAT_VERSION:
        raise BundleIntegrityError("version de format de bundle inconnue")
    if manifest.get("normalization_version") not in {NORMALIZATION_VERSION, "1"}:
        raise BundleIntegrityError("version de normalisation inconnue")
    if manifest.get("schema") not in (SCHEMA_VERSION, GENERATION_SCHEMA):
        raise BundleIntegrityError("schéma source inconnu")
    if manifest.get("columns") != {
        "experiments": list(EXPERIMENT_FIELDS),
        "metrics": list(METRIC_FIELDS),
    }:
        raise BundleIntegrityError("liste de colonnes incohérente")
    if manifest.get("types") != COLUMN_TYPES:
        raise BundleIntegrityError("types de colonnes incohérents")
    files = manifest.get("files")
    counts = manifest.get("counts")
    if not isinstance(files, Mapping) or not isinstance(counts, Mapping):
        raise BundleIntegrityError("manifeste incomplet")
    payloads: dict[str, bytes] = {}
    for name in (EXPERIMENTS_NAME, METRICS_NAME):
        entry = files.get(name)
        if not isinstance(entry, Mapping):
            raise BundleIntegrityError(f"entrée de fichier absente : {name}")
        data = _read_regular_file(root / name, root)
        if entry.get("bytes") != len(data) or entry.get("sha256") != _sha256(data):
            raise BundleIntegrityError(f"intégrité rompue : {name}")
        payloads[name] = data
    if manifest.get("content_sha256") != _sha256(
        payloads[EXPERIMENTS_NAME] + b"\x00" + payloads[METRICS_NAME]
    ):
        raise BundleIntegrityError("somme de contenu incohérente")
    experiments = _parse_jsonl(payloads[EXPERIMENTS_NAME], EXPERIMENTS_NAME)
    metrics = _parse_jsonl(payloads[METRICS_NAME], METRICS_NAME)
    if counts.get("experiments") != len(experiments) or counts.get("metrics") != len(metrics):
        raise BundleIntegrityError("comptes du manifeste incohérents")
    validated_experiments_list: list[dict[str, Any]] = []
    identity_remap: dict[str, str] = {}
    for row in experiments:
        previous_hash = str(row.get("identity_hash", ""))
        validated = validate_experiment_row(row)
        validated_experiments_list.append(validated)
        if previous_hash != validated["identity_hash"]:
            identity_remap[previous_hash] = str(validated["identity_hash"])
    remapped_metrics = [
        (
            {**row, "identity_hash": identity_remap[str(row.get("identity_hash", ""))]}
            if str(row.get("identity_hash", "")) in identity_remap
            else row
        )
        for row in metrics
    ]
    validated_experiments = tuple(validated_experiments_list)
    validated_metrics = tuple(
        validate_metric_row(row, generation=manifest["schema"] == GENERATION_SCHEMA)
        for row in remapped_metrics
    )
    hashes = [row["identity_hash"] for row in validated_experiments]
    if len(hashes) != len(set(hashes)):
        raise BundleIntegrityError("identités dupliquées dans le bundle")
    metric_keys = [(row["identity_hash"], row["concurrency"]) for row in validated_metrics]
    if len(metric_keys) != len(set(metric_keys)):
        raise BundleIntegrityError("métriques dupliquées dans le bundle")
    if {row["identity_hash"] for row in validated_metrics} - set(hashes):
        raise BundleIntegrityError("métrique orpheline dans le bundle")
    return Bundle(
        path=root,
        manifest=manifest,
        experiments=validated_experiments,
        metrics=validated_metrics,
    )


def _parse_jsonl(data: bytes, name: str) -> list[Mapping[str, Any]]:
    rows: list[Mapping[str, Any]] = []
    for number, line in enumerate(data.decode("utf-8").splitlines(), start=1):
        if not line.strip():
            continue
        try:
            row = json.loads(line, parse_float=Decimal)
        except json.JSONDecodeError as error:
            raise BundleIntegrityError(f"{name}:{number} JSON invalide") from error
        if not isinstance(row, Mapping):
            raise BundleIntegrityError(f"{name}:{number} ligne non objet")
        rows.append(row)
    return rows


def _metric_field_equal(field: str, left: Any, right: Any, declared: str) -> bool:
    """Compare après conversion vers le type de colonne destination.

    Une colonne ``double precision`` arrondit légitimement une décimale du
    bundle : le rejeu doit comparer la valeur telle qu'elle sera stockée. Les
    JSONB restent comparés dans leur représentation exacte, sans float.
    """
    if declared in {"double precision", "real"}:
        if left is None or right is None:
            return left is None and right is None
        try:
            return float(left) == float(right)
        except (TypeError, ValueError, OverflowError):
            return False
    return _metric_value_equal(left, right)


def _metric_value_equal(left: Any, right: Any) -> bool:
    """Compare des valeurs stockées sans perdre les décimales exactes.

    Les colonnes ``double precision`` reviennent en ``float`` et les JSONB en
    ``float`` également : la comparaison passe par ``Decimal(str(...))``, qui
    conserve la valeur textuelle PostgreSQL et traite ``1`` et ``1.0`` comme
    égaux sans confondre un booléen avec un entier.
    """
    if isinstance(left, Mapping) and isinstance(right, Mapping):
        return set(left) == set(right) and all(
            _metric_value_equal(left[key], right[key]) for key in left
        )
    if isinstance(left, (list, tuple)) and isinstance(right, (list, tuple)):
        return len(left) == len(right) and all(
            _metric_value_equal(a, b) for a, b in zip(left, right, strict=True)
        )
    if isinstance(left, bool) or isinstance(right, bool):
        return left is right
    if isinstance(left, (int, float, Decimal)) and isinstance(right, (int, float, Decimal)):
        try:
            return Decimal(str(left)) == Decimal(str(right))
        except ArithmeticError:
            return False
    return left == right


def _system_provenance(system_config: Mapping[str, Any]) -> dict[str, object]:
    # L'empreinte runtime fait partie de la clé, mais sa copie système doit
    # également correspondre dans la destination avant de rattacher un niveau.
    provenance = residual_identity_of(system_config)
    for key, value in system_config.items():
        if key.strip() in {
            "campaign_recipe_sha256",
            "campaign_yaml_sha256",
            "measurement_convention",
        }:
            provenance[key] = value
    return provenance


def _real_value(value: Any) -> float:
    # SQL reads explicitly widen float4 to float8 to expose the stored binary value.
    try:
        rounded = struct.unpack("!f", struct.pack("!f", float(value)))[0]
    except (OverflowError, ValueError, struct.error) as error:
        raise BackfillError("Value outside PostgreSQL REAL range") from error
    if not math.isfinite(rounded) or (rounded == 0 and value != 0):
        raise BackfillError("Value outside PostgreSQL REAL range")
    return rounded


def _stored_rate(name: str, value: Any, layout: StorageLayout) -> float:
    if name in layout.real:
        return _real_value(value)
    try:
        rounded = float(value)
    except (OverflowError, ValueError) as error:
        raise BackfillError("Value outside PostgreSQL DOUBLE PRECISION range") from error
    if not math.isfinite(rounded) or (rounded == 0 and value != 0):
        raise BackfillError("Value outside PostgreSQL DOUBLE PRECISION range")
    return rounded


def _original_rates(row: Mapping[str, Any], layout: StorageLayout) -> dict[str, Any]:
    """Retain the decimal when a native or migrated v7 scalar loses precision."""
    return {
        name: row[name]
        for name in COMMON_RATES
        if row.get(name) is not None
        and not _metric_value_equal(row[name], _stored_rate(name, row[name], layout))
    }


def _require_representable(bundle: Bundle, layout: StorageLayout) -> None:
    if not layout.generation and bundle.manifest.get("schema") == GENERATION_SCHEMA:
        raise BackfillError("A generation-v7 bundle needs a v7 destination")
    if layout.generation:
        for metric in bundle.metrics:
            if (
                metric.get("goodput") is not None
                and bundle.manifest.get("schema") != GENERATION_SCHEMA
            ):
                raise BackfillError("Cannot discard measured goodput in v7")
            if any(metric.get(name) is None for name in layout.required_phases):
                raise BackfillError("Missing phase duration required by the destination")
            _original_rates(metric, layout)


def plan_import(bundle: Bundle, state: DestinationState) -> dict[str, Any]:
    """Compare le bundle à l'état destination, sans écrire."""
    _require_representable(bundle, state.layout)
    if state.duplicate_identities:
        ambiguous = list(state.duplicate_identities)
    else:
        ambiguous = []
    new_experiments: list[str] = []
    experiment_conflicts: list[dict[str, Any]] = []
    adds: list[dict[str, Any]] = []
    identical: list[dict[str, Any]] = []
    conflicts: list[dict[str, Any]] = []
    for experiment in bundle.experiments:
        identity_hash = str(experiment["identity_hash"])
        if identity_hash in state.other_capabilities:
            experiment_conflicts.append({"identity_hash": identity_hash, "field": "capability"})
            continue
        if identity_hash not in state.experiments:
            new_experiments.append(identity_hash)
            continue
        existing_shape = state.dataset_shapes.get(identity_hash)
        if existing_shape is not None:
            incoming_shape = canonical_json(dataset_shape_of(experiment["dataset_config"]))
            if existing_shape != incoming_shape:
                experiment_conflicts.append(
                    {
                        "identity_hash": identity_hash,
                        "field": "dataset_shape",
                    }
                )
        existing_residual = state.system_residuals.get(identity_hash)
        if existing_residual is not None:
            incoming_residual = _system_provenance(experiment["system_config"])
            # Comparer l'union des clés : un champ résiduel présent seulement
            # dans la destination est aussi une divergence de provenance.
            differing = sorted(
                field
                for field in set(incoming_residual) | set(existing_residual)
                if existing_residual.get(field) != incoming_residual.get(field)
            )
            if differing:
                experiment_conflicts.append(
                    {
                        "identity_hash": identity_hash,
                        "field": "system_config",
                        "fields": differing,
                    }
                )
        existing_tokenizer = state.guidellm_tokenizers.get(identity_hash)
        incoming_tokenizer = experiment["system_config"].get("guidellm_tokenizer")
        if (
            existing_tokenizer
            and isinstance(incoming_tokenizer, str)
            and incoming_tokenizer.strip()
            and existing_tokenizer != incoming_tokenizer.strip()
        ):
            experiment_conflicts.append(
                {
                    "identity_hash": identity_hash,
                    "field": "system_config",
                    "fields": ["guidellm_tokenizer"],
                }
            )
    for metric in bundle.metrics:
        identity_hash = str(metric["identity_hash"])
        concurrency = int(metric["concurrency"])
        destination_id = state.experiments.get(identity_hash)
        if destination_id is None:
            adds.append({"identity_hash": identity_hash, "concurrency": concurrency})
            continue
        existing = state.metrics.get((destination_id, concurrency))
        if existing is None:
            adds.append({"identity_hash": identity_hash, "concurrency": concurrency})
            continue
        # prompt_tokens_mean est dérivable après coup par la migration 047 :
        # un NULL dans le bundle ne doit pas devenir un conflit au replay si la
        # destination porte la valeur dérivée. Une valeur explicite reste
        # comparée strictement.
        compared_fields = METRIC_VALUE_FIELDS + (
            tuple(sorted(GENERATION_EXTRAS)) if state.layout.generation else ()
        )
        if metric.get("prompt_tokens_mean") is None and not state.layout.generation:
            compared_fields = tuple(
                field for field in METRIC_VALUE_FIELDS if field != "prompt_tokens_mean"
            )
        metric_types = bundle.manifest.get("types", {}).get("metrics", {})
        differing = [
            field
            for field in compared_fields
            if not _metric_field_equal(
                field,
                existing.get(field),
                metric.get(field),
                "jsonb"
                if state.layout.generation
                and field
                in {*GENERATION_METRIC_COLUMNS, *GENERATION_EXTRAS, "goodput", *COMMON_RATES}
                else str(metric_types.get(field, "")),
            )
        ]
        if differing:
            conflicts.append(
                {
                    "identity_hash": identity_hash,
                    "concurrency": concurrency,
                    "fields": differing,
                }
            )
        else:
            identical.append({"identity_hash": identity_hash, "concurrency": concurrency})
    added_by_hash: dict[str, set[int]] = {}
    for entry in adds:
        added_by_hash.setdefault(str(entry["identity_hash"]), set()).add(int(entry["concurrency"]))
    # Un niveau ajouté hérite de la date et de l'outil de l'expérience en
    # destination, y compris dans l'historique. Un rejeu sans ajout reste neutre.
    for experiment in bundle.experiments:
        identity_hash = str(experiment["identity_hash"])
        if identity_hash not in added_by_hash:
            continue
        for name, existing_value in state.run_provenance.get(identity_hash, {}).items():
            if existing_value != experiment[name]:
                experiment_conflicts.append({"identity_hash": identity_hash, "field": name})
    for identity_hash, added_levels in added_by_hash.items():
        skipped = state.sweep_stop_skipped.get(identity_hash)
        if skipped:
            overlap = sorted(added_levels & skipped)
            if overlap:
                experiment_conflicts.append(
                    {
                        "identity_hash": identity_hash,
                        "field": "sweep_stop",
                        "levels": overlap,
                    }
                )
    missing_levels: dict[str, list[int]] = {}
    bundle_levels: dict[str, set[int]] = {}
    for metric in bundle.metrics:
        bundle_levels.setdefault(str(metric["identity_hash"]), set()).add(
            int(metric["concurrency"])
        )
    bundle_hashes = {str(experiment["identity_hash"]) for experiment in bundle.experiments}
    levels_by_experiment: dict[str, set[int]] = {}
    for row_id, concurrency in state.metrics:
        levels_by_experiment.setdefault(row_id, set()).add(concurrency)
    for identity_hash, destination_id in state.experiments.items():
        if identity_hash not in bundle_hashes:
            continue
        present = levels_by_experiment.get(destination_id, set())
        missing = sorted(present - bundle_levels.get(identity_hash, set()))
        if missing:
            missing_levels[identity_hash] = missing
    return {
        "destination_layout": "v7" if state.layout.generation else "typed",
        "unmatchable_destination_experiments": state.unmatchable_experiments,
        "bundle": {
            "export_id": bundle.manifest.get("export_id"),
            "content_sha256": bundle.content_sha256,
            "experiments": len(bundle.experiments),
            "metrics": len(bundle.metrics),
        },
        "new_experiments": new_experiments,
        "experiment_conflicts": experiment_conflicts,
        "adds": adds,
        "identical": identical,
        "conflicts": conflicts,
        "ambiguous": ambiguous,
        "missing_levels": missing_levels,
        "summary": {
            "new_experiments": len(new_experiments),
            "metric_adds": len(adds),
            "metric_identical": len(identical),
            "metric_conflicts": len(conflicts),
            "experiment_conflicts": len(experiment_conflicts),
            "ambiguous_identities": len(ambiguous),
            "existing_experiments_with_missing_levels": len(missing_levels),
        },
    }


def _connect(dsn: str, schema: str = "") -> psycopg.Connection[Any]:
    if not dsn.strip():
        raise BackfillError("DSN requis ; aucune connexion implicite n'est tentée")
    kwargs: dict[str, Any] = {"connect_timeout": 10, "row_factory": dict_row}
    if schema.strip():
        kwargs["options"] = f"-csearch_path={schema.strip()}"
    try:
        return psycopg.connect(dsn, **kwargs)
    except Exception as error:  # noqa: BLE001 - le DSN ne doit jamais apparaître
        raise BackfillError("connexion PostgreSQL impossible (DSN non affiché)") from error


def _column_rows(connection: Any, table: str) -> dict[str, dict[str, Any]]:
    cursor = connection.cursor(row_factory=dict_row)
    cursor.execute(
        """
        SELECT column_name, data_type, is_nullable
        FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = %s
        """,
        (table,),
    )
    return {str(row["column_name"]): dict(row) for row in cursor.fetchall() or []}


def _unique_constraints(connection: Any, table: str) -> list[tuple[bool, tuple[str, ...]]]:
    cursor = connection.cursor(row_factory=dict_row)
    cursor.execute(
        """
        SELECT i.indexrelid::regclass::text AS index_name,
               i.indisprimary AS primary,
               a.attname AS column_name
        FROM pg_index i
        JOIN pg_class t ON t.oid = i.indrelid
        JOIN LATERAL unnest(i.indkey::smallint[]) WITH ORDINALITY
             AS key(attnum, ord) ON TRUE
        JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = key.attnum
        WHERE t.relname = %s
          AND t.relnamespace = current_schema()::regnamespace
          AND (i.indisprimary OR i.indisunique)
          AND i.indisvalid
          AND i.indisready
          AND i.indpred IS NULL
          AND i.indexprs IS NULL
          AND key.ord <= i.indnkeyatts
        ORDER BY i.indexrelid, key.ord
        """,
        (table,),
    )
    grouped: dict[str, tuple[bool, list[str]]] = {}
    for row in cursor.fetchall() or []:
        name = str(row["index_name"])
        primary, columns = grouped.setdefault(name, (bool(row["primary"]), []))
        columns.append(str(row["column_name"]))
        grouped[name] = (primary, columns)
    return [(primary, tuple(columns)) for primary, columns in grouped.values()]


def assert_schema(connection: Any, *, destination: bool = True) -> StorageLayout:
    """Verify one complete physical layout without issuing DDL."""
    details: list[str] = []
    experiments = _column_rows(connection, "experiments")
    metrics = _column_rows(connection, "metrics")
    if "input_tokens_per_second" in metrics:
        raise BackfillError("Unsupported console metric column input_tokens_per_second")
    if set(metrics).intersection(NON_GENERATION_PAYLOAD_COLUMNS):
        raise BackfillError("Multi-capability metrics require a verified mapping for backfill.")
    generation = "capability" in experiments
    if generation != ("generation_metrics" in metrics):
        raise BackfillError(
            "Incomplete capability schema requires a verified mapping for backfill."
        )
    if generation:
        if set(metrics) & {*GENERATION_METRIC_COLUMNS, "goodput"}:
            raise BackfillError("Mixed generation and typed metric columns")
        try:
            with connection.cursor(row_factory=dict_row) as cursor:
                require_generation_payload_check(cursor, for_write=destination)
        except UnsupportedMetricsSchema as error:
            raise BackfillError(str(error)) from error
    for table, rows, required in (
        (
            "experiments",
            experiments,
            REQUIRED_EXPERIMENT_COLUMNS | ({"capability"} if generation else set()),
        ),
        (
            "metrics",
            metrics,
            {"id", "experiment_id", *GENERATION_COMMON, "generation_metrics", "raw_results"}
            if generation
            else REQUIRED_METRIC_COLUMNS,
        ),
    ):
        missing = required - set(rows)
        if missing:
            details.append(f"{table}: colonnes manquantes " + ", ".join(sorted(missing)))
            continue
        for name in required:
            row = rows[name]
            if str(row.get("is_nullable", "YES")) == "YES" and name in {
                *IDENTITY_COLUMNS,
                "capability",
                "benchmark_tool",
                "run_date",
                "system_config",
                "dataset_config",
                "experiment_id",
                "ttft_ms",
                "itl_ms",
                "request_latency_ms",
                "requests_per_second",
                "input_tokens_per_sec",
                "output_tokens_per_sec",
                "total_tokens_per_sec",
                "successful_requests",
                "errored_requests",
                "incomplete_requests",
                "duration_s",
            }:
                details.append(f"{table}.{name}: NOT NULL requis")
            declared = COLUMN_TYPES.get(table, {}).get(name)
            if generation:
                declared = {
                    "capability": "text",
                    "raw_results": "jsonb",
                    "generation_metrics": "jsonb",
                }.get(name, declared)
            actual = str(row.get("data_type", "")).lower()
            if generation and name in COMMON_RATES and actual == "real":
                continue
            if declared and not _type_compatible(declared, actual, destination=destination):
                details.append(f"{table}.{name}: type {actual!r}, attendu {declared!r}")
        expected_unique = (
            set(IDENTITY_COLUMNS) if table == "experiments" else {"experiment_id", "concurrency"}
        )
        constraints = _unique_constraints(connection, table)
        if not any(set(columns) == expected_unique for _, columns in constraints):
            expected = ", ".join(sorted(expected_unique))
            details.append(f"{table}: contrainte UNIQUE sur {expected} requise")
    if details:
        raise BackfillError("schéma destination/source incompatible (" + "; ".join(details) + ")")
    return StorageLayout(
        generation=generation,
        real=frozenset(name for name in COMMON_RATES if metrics[name]["data_type"] == "real")
        if generation
        else frozenset(),
        required_phases=frozenset(
            name
            for name in ("warmup_duration_s", "cooldown_duration_s")
            if metrics[name]["is_nullable"] == "NO"
        ),
    )


def _type_compatible(declared: str, actual: str, *, destination: bool) -> bool:
    if declared == "text":
        return actual in {"text", "character varying", "character"}
    if declared == "integer":
        return actual in {"smallint", "integer", "bigint"}
    if declared == "double precision":
        if destination:
            return actual == "double precision"
        return actual in {"real", "double precision", "numeric", "decimal"}
    if declared == "jsonb":
        return actual == "jsonb"
    if declared == "date":
        return actual == "date"
    return declared == actual


def _filter_sql(
    since: date | None,
    until: date | None,
    model_name: str | None,
    dataset: str | None,
    gpu_type: str | None,
    runtime_version: str | None,
) -> tuple[str, list[Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if since is not None:
        clauses.append("run_date >= %s")
        params.append(since)
    if until is not None:
        clauses.append("run_date <= %s")
        params.append(until)
    for column, value in (
        ("model_name", model_name),
        ("dataset", dataset),
        ("gpu_type", gpu_type),
        ("runtime_version", runtime_version),
    ):
        if value:
            clauses.append(f"{column} = %s")
            params.append(value)
    return (" WHERE " + " AND ".join(clauses) if clauses else ""), params


def _fetch_all(cursor: Any, batch_size: int) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    while True:
        chunk = cursor.fetchmany(batch_size)
        if not chunk:
            return rows
        rows.extend(dict(row) for row in chunk)


def _metric_projection(layout: StorageLayout) -> str:
    fields = ["experiment_id"]
    for name in GENERATION_COMMON if layout.generation else METRIC_VALUE_FIELDS:
        if name in ("request_latency_ms", "ttft_ms", "itl_ms"):
            fields.append(f"{name}::text AS {name}_raw")
        elif name in layout.real:
            fields.append(f"{name}::double precision AS {name}")
        else:
            fields.append(name)
    if layout.generation:
        fields.extend(
            [
                "generation_metrics::text AS generation_raw",
                "(raw_results -> 'portable_original_rates')::text AS originals_raw",
            ]
        )
    return ", ".join(fields)


def _read_metric(row: dict[str, Any], layout: StorageLayout) -> dict[str, Any]:
    row = _hydrate_metric_jsonb(row)
    if layout.generation:
        payload = _decode_jsonb_text(row.pop("generation_raw"), "generation_metrics")
        if set(payload) - {*GENERATION_METRIC_COLUMNS, *GENERATION_EXTRAS, "goodput"} or any(
            v is None for v in payload.values()
        ):
            raise BackfillError("Unknown or null generation payload keys")
        row.update(payload)
        original = row.pop("originals_raw")
        if original is not None:
            rates = _decode_jsonb_text(original, "portable_original_rates")
            if set(rates) - COMMON_RATES:
                raise BackfillError("Invalid portable rate metadata")
            for name, value in rates.items():
                _require_number(value, name)
                if _stored_rate(name, value, layout) != row[name]:
                    raise BackfillError("Stored rate differs from portable original")
                row[name] = value
    return row


def read_source_rows(
    connection: Any,
    *,
    layout: StorageLayout | None = None,
    since: date | None = None,
    until: date | None = None,
    model_name: str | None = None,
    dataset: str | None = None,
    gpu_type: str | None = None,
    runtime_version: str | None = None,
    batch_size: int = 500,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Lit une photographie stable ; la transaction appelante la borne."""
    if batch_size < 1 or batch_size > 10_000:
        raise BackfillError("batch_size doit être compris entre 1 et 10000")
    layout = layout or assert_schema(connection, destination=False)
    where, params = _filter_sql(since, until, model_name, dataset, gpu_type, runtime_version)
    if layout.generation:
        where += (" AND " if where else " WHERE ") + "capability = %s"
        params.append(GENERATION_CAPABILITY)
    cursor = connection.cursor(row_factory=dict_row)
    cursor.execute(
        f"""
        SELECT id, model_name, gpu_type, num_gpus, max_system_replicas,
               runtime_version, dataset, runtime_config::text AS runtime_config_raw,
               benchmark_tool, run_date, system_config::text AS system_config_raw,
               dataset_config::text AS dataset_config_raw
        FROM experiments
        {where}
        ORDER BY model_name, gpu_type, num_gpus, max_system_replicas,
                 runtime_version, dataset, id
        """,
        params,
    )
    experiments = [_hydrate_jsonb_text(row) for row in _fetch_all(cursor, batch_size)]
    if not experiments:
        return [], []
    ids = [row["id"] for row in experiments]
    cursor.execute(
        f"SELECT {_metric_projection(layout)} FROM metrics WHERE experiment_id = ANY(%s) "
        "ORDER BY experiment_id, concurrency",
        (ids,),
    )
    metrics = [_read_metric(row, layout) for row in _fetch_all(cursor, batch_size)]
    return experiments, metrics


def _rows_for_bundle(
    experiments: Sequence[Mapping[str, Any]],
    metrics: Sequence[Mapping[str, Any]],
    *,
    generation: bool = False,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    hashes: dict[Any, str] = {}
    normalized_experiments: list[dict[str, Any]] = []
    for experiment in experiments:
        normalized = normalize_experiment(experiment)
        hashes[experiment.get("id")] = normalized["identity_hash"]
        normalized_experiments.append(normalized)
    normalized_metrics: list[dict[str, Any]] = []
    for metric in metrics:
        source_id = metric.get("experiment_id")
        identity_hash = hashes.get(source_id)
        if identity_hash is None:
            raise BackfillError("métrique source sans expérience sélectionnée")
        normalized_metrics.append(
            normalize_metric({**metric, "identity_hash": identity_hash}, generation=generation)
        )
    return normalized_experiments, normalized_metrics


def export_bundle(
    source_dsn: str,
    output_dir: str | Path,
    *,
    since: date | None = None,
    until: date | None = None,
    model_name: str | None = None,
    dataset: str | None = None,
    gpu_type: str | None = None,
    runtime_version: str | None = None,
    batch_size: int = 500,
    schema: str = "",
) -> dict[str, Any]:
    """Exporte une photographie cohérente, en lecture seule sur la source."""
    if since is not None and until is not None and since > until:
        raise BackfillError("--since doit précéder --until")
    if batch_size < 1 or batch_size > 10_000:
        raise BackfillError("batch_size doit être compris entre 1 et 10000")
    filters = _validated_filters(
        {
            "since": since.isoformat() if since else None,
            "until": until.isoformat() if until else None,
            "model_name": model_name,
            "dataset": dataset,
            "gpu_type": gpu_type,
            "runtime_version": runtime_version,
            "batch_size": batch_size,
        }
    )
    with _connect(source_dsn, schema) as connection:
        connection.read_only = True
        with connection.transaction():
            connection.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            layout = assert_schema(connection, destination=False)
            experiments, metrics = read_source_rows(
                connection,
                layout=layout,
                since=since,
                until=until,
                model_name=model_name,
                dataset=dataset,
                gpu_type=gpu_type,
                runtime_version=runtime_version,
                batch_size=batch_size,
            )
    normalized_experiments, normalized_metrics = _rows_for_bundle(
        experiments, metrics, generation=layout.generation
    )
    return bundle_from_rows(
        normalized_experiments,
        normalized_metrics,
        output_dir,
        source_schema=GENERATION_SCHEMA if layout.generation else SCHEMA_VERSION,
        filters=filters,
    )


def read_destination_state(
    connection: Any, bundle: Bundle, layout: StorageLayout = StorageLayout()
) -> DestinationState:
    """Lit l'état destination nécessaire au plan, sans écrire."""
    cursor = connection.cursor(row_factory=dict_row)
    capability = ", capability" if layout.generation else ""
    other_capabilities: set[str] = set()
    cursor.execute(
        f"""
        SELECT id, model_name, gpu_type, num_gpus, max_system_replicas,
               runtime_version, dataset, runtime_config::text AS runtime_config_raw,
               benchmark_tool, run_date{capability},
               dataset_config::text AS dataset_config_raw,
               system_config::text AS system_config_raw
        FROM experiments
        """
    )
    experiments: dict[str, str] = {}
    duplicates: list[str] = []
    unmatchable = 0
    id_by_hash: dict[str, str] = {}
    dataset_shapes: dict[str, str] = {}
    system_residuals: dict[str, Mapping[str, Any]] = {}
    run_provenance: dict[str, dict[str, str]] = {}
    guidellm_tokenizers: dict[str, str] = {}
    sweep_stop_skipped: dict[str, frozenset[int]] = {}
    for row in cursor.fetchall() or []:
        hydrated = dict(row)
        try:
            # L'identité ne dépend que du runtime_config : décoder les
            # provenances séparément permet de reconnaître l'expérience même
            # si dataset_config ou system_config est illisible. Une provenance
            # illisible reste ensuite marquée divergente pour cette identité.
            hydrated["runtime_config"] = (
                _decode_jsonb_text(hydrated.pop("runtime_config_raw"), "runtime_config")
                if "runtime_config_raw" in hydrated
                else hydrated.get("runtime_config")
            )
            identity = identity_of(hydrated, publication=False)
        except BackfillError:
            # Une ligne historique non canonisable (configuration absente ou
            # ambiguë) ne doit pas empêcher de planifier un lot qui ne la
            # référence pas. Elle reste visible via le compteur du rapport.
            unmatchable += 1
            continue
        digest = identity_digest(identity)
        identifier = str(row["id"])
        if layout.generation and row.get("capability") != GENERATION_CAPABILITY:
            other_capabilities.add(digest)
        if digest in experiments:
            duplicates.append(digest)
        experiments[digest] = identifier
        run_provenance[digest] = {
            "run_date": _date_text(row["run_date"]) if row.get("run_date") else "",
            "benchmark_tool": row.get("benchmark_tool", ""),
        }
        if "dataset_config_raw" in hydrated or hydrated.get("dataset_config") is not None:
            try:
                dataset_config = (
                    _decode_jsonb_text(hydrated.pop("dataset_config_raw"), "dataset_config")
                    if "dataset_config_raw" in hydrated
                    else hydrated.get("dataset_config")
                )
                dataset_shapes[digest] = canonical_json(dataset_shape_of(dataset_config))
            except (BackfillError, TypeError, ValueError):
                # Une forme illisible ne peut pas être comparée : marquer la
                # cellule comme divergente plutôt que de rattacher des
                # métriques à une provenance inconnue.
                dataset_shapes[digest] = "<forme-illisible>"
        if "system_config_raw" in hydrated or hydrated.get("system_config") is not None:
            try:
                system_config = (
                    _decode_jsonb_text(hydrated.pop("system_config_raw"), "system_config")
                    if "system_config_raw" in hydrated
                    else hydrated.get("system_config")
                )
                if isinstance(system_config, Mapping):
                    system_residuals[digest] = _system_provenance(system_config)
                    raw_tokenizer = system_config.get("guidellm_tokenizer")
                    if isinstance(raw_tokenizer, str) and raw_tokenizer.strip():
                        guidellm_tokenizers[digest] = raw_tokenizer.strip()
                    raw_stop = system_config.get("sweep_stop")
                    if isinstance(raw_stop, Mapping) and raw_stop.get("stopped") is True:
                        raw_skipped = raw_stop.get("skipped_levels")
                        if isinstance(raw_skipped, Sequence) and not isinstance(
                            raw_skipped, (str, bytes)
                        ):
                            skipped_ints = frozenset(
                                int(level)
                                for level in raw_skipped
                                if isinstance(level, int)
                                and not isinstance(level, bool)
                                and level > 0
                            )
                            if skipped_ints:
                                sweep_stop_skipped[digest] = skipped_ints
            except (BackfillError, TypeError, ValueError):
                system_residuals[digest] = {"<residu-illisible>": True}
        id_by_hash[identifier] = digest
    metrics: dict[tuple[str, int], Mapping[str, Any]] = {}
    metric_rows = 0
    bundle_hashes = {str(experiment["identity_hash"]) for experiment in bundle.experiments}
    cursor.execute(f"SELECT {_metric_projection(layout)} FROM metrics")
    for row in cursor.fetchall() or []:
        identifier = str(row["experiment_id"])
        identity_hash = id_by_hash.get(identifier)
        if identity_hash is None:
            continue
        metric_rows += 1
        # Une ligne étrangère au lot ne doit pas bloquer le plan : le planner
        # ne compare que les expériences du bundle. Une ligne du lot reste
        # strictement validée, sinon une divergence pourrait passer inaperçue.
        if identity_hash not in bundle_hashes or identity_hash in other_capabilities:
            continue
        metric = normalize_metric(
            {**_read_metric(dict(row), layout), "identity_hash": identity_hash},
            generation=layout.generation,
        )
        metrics[(identifier, int(metric["concurrency"]))] = metric
    return DestinationState(
        layout=layout,
        other_capabilities=frozenset(other_capabilities),
        experiments=experiments,
        metrics=metrics,
        dataset_shapes=dataset_shapes,
        system_residuals=system_residuals,
        run_provenance=run_provenance,
        guidellm_tokenizers=guidellm_tokenizers,
        sweep_stop_skipped=sweep_stop_skipped,
        duplicate_identities=tuple(sorted(set(duplicates))),
        metric_rows=metric_rows,
        unmatchable_experiments=unmatchable,
    )


def plan_bundle(bundle: Bundle, connection: Any) -> dict[str, Any]:
    with connection.transaction():
        connection.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        layout = assert_schema(connection)
        state = read_destination_state(connection, bundle, layout)
        return plan_import(bundle, state)


def _checkpoint_path(
    checkpoint_dir: Path,
    bundle: Bundle,
    destination_dsn: str,
    destination_schema: str = "",
) -> Path:
    # Le schéma fait partie de la destination : le même DSN et le même lot
    # importés dans deux schémas ne doivent pas partager un checkpoint.
    destination_hash = _sha256(f"{destination_dsn}\0{destination_schema}".encode())
    return checkpoint_dir / f"{destination_hash[:16]}-{bundle.content_sha256[:16]}.json"


def checkpoint_matches(
    path: Path,
    bundle: Bundle,
    destination_dsn: str,
    destination_schema: str = "",
) -> bool:
    if not path.is_file():
        return False
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return False
    return (
        isinstance(payload, Mapping)
        and payload.get("format_version") == FORMAT_VERSION
        and payload.get("bundle_sha256") == bundle.content_sha256
        and payload.get("destination_sha256") == _sha256(destination_dsn.encode("utf-8"))
        and payload.get("destination_schema_sha256") == _sha256(destination_schema.encode("utf-8"))
    )


def _write_checkpoint(
    path: Path,
    bundle: Bundle,
    destination_dsn: str,
    report: Mapping[str, Any],
    destination_schema: str = "",
) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "format_version": FORMAT_VERSION,
        "bundle_sha256": bundle.content_sha256,
        "destination_sha256": _sha256(destination_dsn.encode("utf-8")),
        "destination_schema_sha256": _sha256(destination_schema.encode("utf-8")),
        "applied_at": datetime.now(UTC).isoformat(),
        "summary": report.get("summary", {}),
    }
    temporary = path.with_suffix(".tmp")
    temporary.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    os.replace(temporary, path)


def _experiment_insert_sql(layout: StorageLayout) -> str:
    columns = (*IDENTITY_COLUMNS, "benchmark_tool", "run_date", "system_config", "dataset_config")
    if layout.generation:
        columns += ("capability",)
    placeholders = []
    jsonb_columns = {"runtime_config", "system_config", "dataset_config"}
    for column in columns:
        placeholders.append("%s::jsonb" if column in jsonb_columns else "%s")
    return (
        f"INSERT INTO experiments ({', '.join(columns)}) "
        f"VALUES ({', '.join(placeholders)}) RETURNING id"
    )


def _metric_insert_sql(layout: StorageLayout) -> str:
    columns = ("experiment_id", *METRIC_VALUE_FIELDS)
    if layout.generation:
        columns = ("experiment_id", *GENERATION_COMMON, "generation_metrics", "raw_results")
    placeholders = []
    jsonb_columns = {"ttft_ms", "itl_ms", "request_latency_ms", "generation_metrics", "raw_results"}
    for column in columns:
        placeholders.append("%s::jsonb" if column in jsonb_columns else "%s")
    return f"INSERT INTO metrics ({', '.join(columns)}) VALUES ({', '.join(placeholders)})"


def _experiment_params(row: Mapping[str, Any], layout: StorageLayout) -> tuple[Any, ...]:
    values: list[Any] = []
    for column in (
        *IDENTITY_COLUMNS,
        "benchmark_tool",
        "run_date",
        "system_config",
        "dataset_config",
    ):
        value = row[column]
        if layout.generation and column == "system_config":
            # Keep request amendments available to serving command renderers.
            runtime = row["runtime_config"]
            if "request_body_amendments" in runtime:
                value = {**value, "request_body_amendments": runtime["request_body_amendments"]}
        if column in {"runtime_config", "system_config", "dataset_config"}:
            value = canonical_json(value)
        values.append(value)
    if layout.generation:
        values.append(GENERATION_CAPABILITY)
    return tuple(values)


def _metric_params(
    experiment_id: str, row: Mapping[str, Any], layout: StorageLayout
) -> tuple[Any, ...]:
    values: list[Any] = [experiment_id]
    for column in GENERATION_COMMON if layout.generation else METRIC_VALUE_FIELDS:
        value = row[column]
        if column in {"ttft_ms", "itl_ms", "request_latency_ms"}:
            value = canonical_json(value)
        if layout.generation and column in COMMON_RATES and value is not None:
            value = _stored_rate(column, value, layout)
        values.append(value)
    if layout.generation:
        payload = {
            name: row[name]
            for name in (*GENERATION_METRIC_COLUMNS, *GENERATION_EXTRAS, "goodput")
            if row.get(name) is not None
        }
        originals = _original_rates(row, layout)
        values.append(canonical_json(payload))
        values.append(canonical_json({"portable_original_rates": originals}) if originals else None)
    return tuple(values)


def apply_import(
    bundle: Bundle,
    connection: Any,
    *,
    destination_dsn: str,
    checkpoint_dir: Path,
    destination_schema: str = "",
) -> dict[str, Any]:
    """Applique le lot dans une transaction sérialisable, puis écrit le checkpoint."""
    connection.read_only = False
    # Un verrou de table pris dans la transaction sérialisable sérialise tous
    # les écrivains sans conserver d'état de session. C'est compatible avec un
    # endpoint direct, un pool de sessions et un pool transactionnel, alors
    # qu'un verrou consultatif de session pourrait être acquis puis relâché sur
    # deux backends différents par un pool transactionnel. Le verrou est posé
    # avant la première lecture afin que le snapshot sérialisable couvre l'état
    # verrouillé.
    with connection.transaction():
        connection.execute("SET TRANSACTION ISOLATION LEVEL SERIALIZABLE")
        try:
            connection.execute("LOCK TABLE experiments, metrics IN SHARE ROW EXCLUSIVE MODE")
        except Exception as error:  # noqa: BLE001 - message stable sans DSN
            if getattr(error, "sqlstate", None) == "42P01":
                raise BackfillError(
                    "tables experiments/metrics absentes ; exécuter les scripts de schéma"
                ) from error
            raise
        layout = assert_schema(connection)
        state = read_destination_state(connection, bundle, layout)
        report = plan_import(bundle, state)
        if report["ambiguous"]:
            raise CollisionError("identités ambiguës dans la destination ; lot refusé")
        if report["experiment_conflicts"]:
            raise CollisionError("provenance de configuration divergente ; lot refusé")
        if report["conflicts"]:
            raise CollisionError(
                f"{len(report['conflicts'])} métrique(s) divergente(s) ; lot refusé"
            )
        before_counts = connection.execute(
            "SELECT (SELECT count(*) FROM experiments) AS experiments, "
            "(SELECT count(*) FROM metrics) AS metrics"
        ).fetchone()
        if before_counts is None:
            raise BackfillError("comptages destination illisibles")
        baseline_experiments = int(before_counts["experiments"])
        baseline_metrics = int(before_counts["metrics"])
        cursor = connection.cursor(row_factory=dict_row)
        ids_by_hash = dict(state.experiments)
        for experiment in bundle.experiments:
            identity_hash = str(experiment["identity_hash"])
            if identity_hash in ids_by_hash:
                continue
            cursor.execute(_experiment_insert_sql(layout), _experiment_params(experiment, layout))
            row = cursor.fetchone()
            if row is None:
                raise BackfillError("insertion d'expérience sans identifiant")
            ids_by_hash[identity_hash] = str(row["id"])
        adds = {(item["identity_hash"], item["concurrency"]) for item in report["adds"]}
        insert_sql = _metric_insert_sql(layout)
        for metric in bundle.metrics:
            key = (str(metric["identity_hash"]), int(metric["concurrency"]))
            if key not in adds:
                continue
            experiment_id = ids_by_hash[key[0]]
            cursor.execute(insert_sql, _metric_params(experiment_id, metric, layout))
        post_state = read_destination_state(connection, bundle, layout)
        post_report = plan_import(bundle, post_state)
        if (
            post_report["new_experiments"]
            or post_report["adds"]
            or post_report["conflicts"]
            or post_report["experiment_conflicts"]
            or post_report["ambiguous"]
        ):
            raise BackfillError("vérification post-import échouée")
        expected_experiments = baseline_experiments + len(report["new_experiments"])
        expected_metrics = baseline_metrics + len(report["adds"])
        counts = connection.execute(
            "SELECT (SELECT count(*) FROM experiments) AS experiments, "
            "(SELECT count(*) FROM metrics) AS metrics"
        ).fetchone()
        if counts is None or (int(counts["experiments"]), int(counts["metrics"])) != (
            expected_experiments,
            expected_metrics,
        ):
            raise BackfillError("comptages destination incohérents après import")
        report["destination_counts"] = {
            "experiments": expected_experiments,
            "metrics": expected_metrics,
        }
        report["verified"] = True
        report["applied"] = True
        report["checkpoint"] = str(
            _checkpoint_path(checkpoint_dir, bundle, destination_dsn, destination_schema)
        )
    _write_checkpoint(
        _checkpoint_path(checkpoint_dir, bundle, destination_dsn, destination_schema),
        bundle,
        destination_dsn,
        report,
        destination_schema,
    )
    return report


def import_bundle(
    bundle_dir: str | Path,
    target_dsn: str,
    *,
    apply: bool = False,
    schema: str = "",
    checkpoint_dir: str | Path | None = None,
    resume: bool = False,
) -> dict[str, Any]:
    bundle = load_bundle(bundle_dir)
    checkpoints = Path(checkpoint_dir) if checkpoint_dir else bundle.path / ".checkpoints"
    checkpoint = _checkpoint_path(checkpoints, bundle, target_dsn, schema)
    if resume and checkpoint_matches(checkpoint, bundle, target_dsn, schema):
        # Le checkpoint atteste un import passé, pas l'état actuel : une
        # restauration ou une suppression manuelle doit être détectée avant de
        # répondre « déjà appliqué ».
        with _connect(target_dsn, schema) as connection:
            verification = plan_bundle(bundle, connection)
        if not (
            verification["new_experiments"]
            or verification["adds"]
            or verification["conflicts"]
            or verification["experiment_conflicts"]
            or verification["ambiguous"]
        ):
            return {
                "bundle": {"content_sha256": bundle.content_sha256},
                "already_applied": True,
                "checkpoint": str(checkpoint),
            }
    with _connect(target_dsn, schema) as connection:
        if not apply:
            report = plan_bundle(bundle, connection)
            report["applied"] = False
            report["checkpoint"] = str(checkpoint)
            return report
        return apply_import(
            bundle,
            connection,
            destination_dsn=target_dsn,
            checkpoint_dir=checkpoints,
            destination_schema=schema,
        )


def _dsn(explicit: str | None, env_name: str) -> str:
    value = (explicit or os.environ.get(env_name, "")).strip()
    if not value:
        raise BackfillError(f"{env_name} ou --dsn requis")
    return value


def _schema(explicit: str | None) -> str:
    return (explicit if explicit is not None else os.environ.get("POSTGRES_SCHEMA", "")).strip()


def _date_arg(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(value)
    except ValueError as error:
        raise BackfillError("date ISO attendue") from error


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    subparsers = parser.add_subparsers(dest="command", required=True)

    export_parser = subparsers.add_parser("export", help="exporte un bundle")
    export_parser.add_argument("--bundle", required=True, type=Path)
    export_parser.add_argument("--source-dsn")
    export_parser.add_argument("--schema")
    export_parser.add_argument("--since")
    export_parser.add_argument("--until")
    export_parser.add_argument("--model-name")
    export_parser.add_argument("--dataset")
    export_parser.add_argument("--gpu-type")
    export_parser.add_argument("--runtime-version")
    export_parser.add_argument("--batch-size", type=int, default=500)

    for name in ("plan", "import"):
        command = subparsers.add_parser(name, help=f"{name} un bundle")
        command.add_argument("--bundle", required=True, type=Path)
        command.add_argument("--target-dsn")
        command.add_argument("--schema")
        if name == "import":
            command.add_argument("--apply", action="store_true")
            command.add_argument("--resume", action="store_true")
            command.add_argument("--checkpoint-dir", type=Path)

    verify_parser = subparsers.add_parser("verify", help="vérifie l'intégrité d'un bundle")
    verify_parser.add_argument("--bundle", required=True, type=Path)

    args = parser.parse_args(argv)
    try:
        if args.command == "export":
            source_dsn = _dsn(args.source_dsn, SOURCE_ENV)
            manifest = export_bundle(
                source_dsn,
                args.bundle,
                since=_date_arg(args.since),
                until=_date_arg(args.until),
                model_name=args.model_name,
                dataset=args.dataset,
                gpu_type=args.gpu_type,
                runtime_version=args.runtime_version,
                batch_size=args.batch_size,
                schema=_schema(args.schema),
            )
            counts = manifest["counts"]
            print(
                f"bundle {manifest['export_id']} : {counts['experiments']} expériences, "
                f"{counts['metrics']} métriques"
            )
            return 0
        if args.command == "verify":
            bundle = load_bundle(args.bundle)
            print(
                f"bundle valide {bundle.manifest.get('export_id')} : "
                f"{len(bundle.experiments)} expériences, {len(bundle.metrics)} métriques"
            )
            return 0
        target_dsn = _dsn(args.target_dsn, TARGET_ENV)
        if args.command == "plan":
            report = import_bundle(args.bundle, target_dsn, schema=_schema(args.schema))
            print(json.dumps(report, ensure_ascii=False, indent=2, default=str))
            return 0
        report = import_bundle(
            args.bundle,
            target_dsn,
            apply=args.apply,
            schema=_schema(args.schema),
            checkpoint_dir=args.checkpoint_dir,
            resume=args.resume,
        )
        print(json.dumps(report, ensure_ascii=False, indent=2, default=str))
        return 0
    except BackfillError as error:
        print(f"backfill: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
