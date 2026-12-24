"""Transformations pures entre un dossier de run et les lignes PostgreSQL.

Cette moitié du module ne parle pas à la base : elle replie les anciennes
formes JSONB vers une forme canonique, lit ``benchmarks.json`` et extrait un
:class:`MetricRecord` par palier de concurrence. L'étape 028 ajoute au-dessus
l'écriture transactionnelle (upsert, garde-fou de cellule, remplacement des
métriques).

La confidentialité est appliquée ici, avant toute persistance : les prompts,
les réponses, les en-têtes et les cibles de déploiement sont retirés des JSON
imbriqués. Les agrégats numériques et les identifiants de requête restent,
car ils constituent la preuve de notation et la parité avec la porte d'arrêt
anticipé (023).
"""

from __future__ import annotations

import hashlib
import json
import math
import re
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import asdict, dataclass, field, replace
from datetime import date
from pathlib import Path
from typing import Any, Literal, cast

from loguru import logger
from psycopg.errors import UndefinedColumn, UndefinedTable

from apps.engine.constants import (
    GENERATION_CAPABILITY,
    GOODPUT_SIDECAR_FILENAME,
    GPU_TYPE_LEGACY_RENAMES,
    MS_PER_SECOND,
)
from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml
from apps.engine.domains.benchmarks.early_stop import async_level_rate
from apps.engine.domains.benchmarks.eval_grader import (
    EVAL_SCORES_FILE_NAME,
    load_eval_scores,
)
from apps.engine.infra.endpoint_telemetry import (
    SERVER_TELEMETRY_SIDECAR_FILENAME,
    LevelServerTelemetry,
    ServerTelemetrySidecar,
)
from apps.engine.infra.file_loader import (
    GUIDELLM_SETTINGS_FILE_NAME,
    load_system_metadata_from_yml,
    portable_guidellm_tokenizer,
)
from apps.engine.infra.postgres import (
    METRICS_SELECT_SQL,
    UnsupportedMetricsSchema,
    get_postgres_connection,
    require_generation_metrics,
    require_typed_metrics,
)
from apps.engine.models.dataset import Dataset
from apps.engine.models.goodput import GoodputSidecar, LevelGoodput
from apps.engine.models.metadata import SystemMetadata
from apps.engine.models.run_identity import RuntimeConfig, residual_identity_of, runtime_config_of
from apps.engine.models.sweep_stop import (
    SWEEP_STOP_SIDECAR_FILENAME,
    SweepStopRecord,
    load_sweep_stop_record,
)
from apps.engine.settings import ProjectSettings

__all__ = [
    "BENCHMARK_TOOL",
    "DELETE_METRICS_SQL",
    "FIND_EXISTING_DATASET_CONFIG_SQL",
    "FIND_EXISTING_METRIC_CONCURRENCIES_SQL",
    "FIND_EXISTING_SYSTEM_CONFIG_SQL",
    "GUIDELLM_TOKENIZER_KEY",
    "INSERT_METRIC_SQL",
    "SWEEP_STOP_KEY",
    "UPSERT_EXPERIMENT_SQL",
    "CellConflictError",
    "DatabaseWriteError",
    "DatasetShapeConflictError",
    "EngineSettingConflictError",
    "ExperimentRecord",
    "MetricCoverageConflictError",
    "MetricRecord",
    "GenerationMetricsPayload",
    "GenerationMetricRecord",
    "LevelServerTelemetry",
    "SelectedRun",
    "assert_database_readable",
    "build_experiment_record",
    "build_experiment_record_from_run_folder",
    "build_generation_metric",
    "build_generation_records",
    "build_metric_records",
    "dataset_shape_of",
    "get_table_row_counts",
    "parse_benchmarks_report",
    "parse_run_folder_date",
    "select_run_nodes",
    "write_records",
    "write_results_to_database",
]

BENCHMARK_TOOL = "guidellm"
BENCHMARKS_FILE_NAME = "benchmarks.json"
DATASETS_FILE_NAME = "datasets.yml"
SYSTEM_METADATA_FILE_NAME = "system_metadata.yml"
EVAL_SCORES_KEY = "eval_scores"
GUIDELLM_TOKENIZER_KEY = "guidellm_tokenizer"
SWEEP_STOP_KEY = "sweep_stop"
TERMINATION_KEY = "termination"
_CONSTRAINT_NAME_RE = re.compile(r"^[a-z][a-z0-9_-]{0,63}$")


class DatabaseWriteError(RuntimeError):
    """L'écriture PostgreSQL a échoué sans exposer le DSN."""


class EngineSettingConflictError(ValueError):
    """Le scraper a consigné un conflit de réglages moteur non résolu."""


class CellConflictError(ValueError):
    """La cellule à sept axes existe déjà avec un résidu différent."""


class DatasetShapeConflictError(CellConflictError):
    """La cellule existe déjà avec une autre forme de dataset."""


class MetricCoverageConflictError(CellConflictError):
    """La réécriture supprimerait des paliers de concurrence déjà mesurés."""


FIND_EXISTING_SYSTEM_CONFIG_SQL = """
SELECT system_config
FROM experiments
WHERE model_name = %s
  AND gpu_type = %s
  AND num_gpus = %s
  AND max_system_replicas = %s
  AND runtime_version = %s
  AND dataset = %s
  AND runtime_config = %s::jsonb
LIMIT 1
""".strip()

FIND_EXISTING_DATASET_CONFIG_SQL = """
SELECT dataset_config
FROM experiments
WHERE model_name = %s
  AND gpu_type = %s
  AND num_gpus = %s
  AND max_system_replicas = %s
  AND runtime_version = %s
  AND dataset = %s
  AND runtime_config = %s::jsonb
LIMIT 1
""".strip()

FIND_EXISTING_METRIC_CONCURRENCIES_SQL = """
SELECT COALESCE(
    ARRAY_AGG(DISTINCT m.concurrency ORDER BY m.concurrency),
    ARRAY[]::integer[]
) AS concurrencies
FROM experiments e
JOIN metrics m ON m.experiment_id = e.id
WHERE e.model_name = %s
  AND e.gpu_type = %s
  AND e.num_gpus = %s
  AND e.max_system_replicas = %s
  AND e.runtime_version = %s
  AND e.dataset = %s
  AND e.runtime_config = %s::jsonb
""".strip()

UPSERT_EXPERIMENT_SQL = """
INSERT INTO experiments (
    model_name,
    gpu_type,
    num_gpus,
    max_system_replicas,
    runtime_version,
    dataset,
    runtime_config,
    benchmark_tool,
    run_date,
    system_config,
    dataset_config
) VALUES (
    %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
)
ON CONFLICT (
    model_name,
    gpu_type,
    num_gpus,
    max_system_replicas,
    runtime_version,
    dataset,
    runtime_config
)
DO UPDATE SET
    benchmark_tool = EXCLUDED.benchmark_tool,
    run_date = EXCLUDED.run_date,
    system_config = EXCLUDED.system_config,
    dataset_config = EXCLUDED.dataset_config,
    updated_at = NOW()
RETURNING id
""".strip()

FIND_GENERATION_CELL_SQL = """
SELECT system_config, dataset_config, capability FROM experiments
WHERE model_name = %s AND gpu_type = %s AND num_gpus = %s
  AND max_system_replicas = %s AND runtime_version = %s
  AND dataset = %s AND runtime_config = %s::jsonb
""".strip()

UPSERT_GENERATION_EXPERIMENT_SQL = """
INSERT INTO experiments (
    model_name, gpu_type, num_gpus, max_system_replicas,
    runtime_version, dataset, capability, runtime_config, benchmark_tool,
    run_date, system_config, dataset_config
) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
ON CONFLICT (model_name, gpu_type, num_gpus, max_system_replicas,
             runtime_version, dataset, runtime_config)
DO UPDATE SET
    benchmark_tool = EXCLUDED.benchmark_tool,
    run_date = EXCLUDED.run_date,
    system_config = EXCLUDED.system_config,
    dataset_config = EXCLUDED.dataset_config
WHERE experiments.capability = EXCLUDED.capability
RETURNING id
""".strip()

INSERT_GENERATION_METRIC_SQL = """
INSERT INTO metrics (
    experiment_id, concurrency, request_latency_ms,
    requests_per_second, input_tokens_per_sec,
    successful_requests, errored_requests, incomplete_requests,
    duration_s, warmup_duration_s, cooldown_duration_s,
    raw_results, generation_metrics
) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
""".strip()

ACQUIRE_CELL_LOCK_SQL = "SELECT pg_advisory_xact_lock(%s)"
ACQUIRE_GENERATION_LOCK_SQL = "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))"
_TYPED_EXPERIMENT_WRITE_PROBE_SQL = """
SELECT id, model_name, gpu_type, num_gpus, max_system_replicas, runtime_version,
       dataset, runtime_config, benchmark_tool, run_date, system_config, dataset_config, updated_at
FROM experiments LIMIT 0
""".strip()
# ON CONFLICT infers all matching unique indexes, regardless of key order or
# INCLUDE columns. Any matching deferrable arbiter makes the insert fail.
_EXPERIMENT_ARBITER_PROBE_SQL = """
SELECT 1
FROM pg_catalog.pg_index AS i
WHERE i.indrelid = 'experiments'::regclass
  AND i.indisunique AND i.indisvalid AND i.indisready AND i.indislive
  AND NOT i.indisexclusion AND i.indpred IS NULL AND i.indexprs IS NULL
  AND i.indnkeyatts = 7
  AND (
      SELECT count(DISTINCT a.attnum)
      FROM unnest(i.indkey) WITH ORDINALITY AS k(attnum, position)
      JOIN pg_catalog.pg_attribute AS a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
      WHERE k.position <= i.indnkeyatts AND NOT a.attisdropped
        AND a.attname IN ('model_name', 'gpu_type', 'num_gpus', 'max_system_replicas',
                          'runtime_version', 'dataset', 'runtime_config')
  ) = i.indnkeyatts
HAVING bool_and(i.indimmediate)
""".strip()
DELETE_METRICS_SQL = "DELETE FROM metrics WHERE experiment_id = %s"

INSERT_METRIC_SQL = """
INSERT INTO metrics (
    experiment_id,
    concurrency,
    ttft_ms,
    itl_ms,
    request_latency_ms,
    goodput,
    requests_per_second,
    input_tokens_per_sec,
    output_tokens_per_sec,
    total_tokens_per_sec,
    successful_requests,
    errored_requests,
    incomplete_requests,
    duration_s,
    warmup_duration_s,
    cooldown_duration_s,
    prompt_tokens_mean,
    raw_results,
    prefill_tok_s_p50,
    prefill_tok_s_p95,
    output_tok_s_p50,
    output_tok_s_p95,
    total_tok_s_p50,
    total_tok_s_p95,
    output_tok_s_per_user_p50,
    output_tok_s_per_user_p95
) VALUES (
    %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
    %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
)
""".strip()

#: Clés dont la valeur n'est jamais persistée, même imbriquée dans un JSONB.
_SENSITIVE_KEYS: frozenset[str] = frozenset(
    {
        "access_key",
        "access_token",
        "answer",
        "answers",
        "api_key",
        "api_token",
        "authorization",
        "base_url",
        "bearer_token",
        "body",
        "chat",
        "choices",
        "client_secret",
        "completion",
        "completions",
        "content",
        "conversation",
        "conversations",
        "cookie",
        "cookies",
        "headers",
        "environment",
        "error",
        "traceback",
        "deployment",
        "namespace",
        "history",
        "hf_token",
        "input",
        "input_text",
        "inputs",
        "message",
        "messages",
        "output",
        "output_text",
        "outputs",
        "password",
        "path",
        "private_key",
        "prompt",
        "prompt_text",
        "prompts",
        "question",
        "questions",
        "reasoning_output",
        "reasoning_text",
        "refresh_token",
        "request_args",
        "request_body",
        "response",
        "response_text",
        "responses",
        "secret",
        "secret_key",
        "session_token",
        "set_cookie",
        "system_prompt",
        "target",
        "text",
        "token",
        "tool_call",
        "tool_calls",
        "url",
        "user_prompt",
        "x_api_key",
    }
)

#: Clés de forme historiques qui enveloppaient le vrai contenu.
_VINTAGE_WRAPPER_KEYS: frozenset[str] = frozenset(
    {
        "data",
        "data_args",
        "request",
        "request_data",
        "requests",
        "workload",
        "workload_args",
    }
)

_SYNTHETIC_SHAPE_KEYS: frozenset[str] = frozenset(
    {
        "conversations",
        "data_samples",
        "num_samples",
        "output_tokens",
        "output_tokens_max",
        "output_tokens_min",
        "output_tokens_stdev",
        "prefix_buckets",
        "prompt_tokens",
        "prompt_tokens_max",
        "prompt_tokens_min",
        "prompt_tokens_stdev",
        "samples",
        "turns",
    }
)

_FILE_SHAPE_KEYS: frozenset[str] = frozenset(
    {
        "conversations",
        "expected_sha256",
        "output_tokens",
        "prompt_tokens",
        "turns",
    }
)

_REQUEST_STATS_KEYS: frozenset[str] = frozenset(
    {
        "info",
        "input_metrics",
        "inter_token_latency_ms",
        "output_metrics",
        "output_tokens",
        "output_tokens_per_second",
        "prompt_tokens",
        "reasoning_output",
        "request_end_time",
        "request_id",
        "request_latency",
        "request_start_time",
        "response_id",
        "response_metrics",
        "time_per_output_token_ms",
        "time_to_first_token_ms",
        "tokens_per_second",
        "total_tokens",
        "type_",
    }
)


@dataclass(frozen=True, slots=True)
class SelectedRun:
    """Un dossier de run repéré sous la racine des résultats.

    ``model``, ``hardware`` et ``runtime`` sont les segments du chemin
    historique ; ``dataset`` et ``run_date`` viennent aussi du dossier. Le
    dossier est conservé en :class:`pathlib.Path` local et n'est jamais
    sérialisé dans un manifeste.
    """

    model: str
    hardware: str
    runtime: str
    dataset: str
    run_date: date
    folder: Path

    @property
    def model_name(self) -> str:
        """Alias de lecture du segment modèle."""
        return self.model

    @property
    def gpu_type(self) -> str:
        """Alias de lecture du segment matériel."""
        return self.hardware

    @property
    def runtime_version(self) -> str:
        """Alias de lecture du segment runtime."""
        return self.runtime

    @property
    def benchmarks_path(self) -> Path:
        """Chemin du rapport GuideLLM dans le dossier de run."""
        return self.folder / BENCHMARKS_FILE_NAME


@dataclass(frozen=True, slots=True)
class MetricRecord:
    """Une ligne ``metrics``, sans identifiant attribué par la base."""

    concurrency: int
    ttft_ms: dict[str, float | None] = field(default_factory=dict)
    itl_ms: dict[str, float | None] = field(default_factory=dict)
    request_latency_ms: dict[str, float | None] = field(default_factory=dict)
    requests_per_second: float = 0.0
    input_tokens_per_sec: float = 0.0
    output_tokens_per_sec: float = 0.0
    total_tokens_per_sec: float = 0.0
    successful_requests: int = 0
    errored_requests: int = 0
    incomplete_requests: int = 0
    duration_s: float = 0.0
    warmup_duration_s: float | None = None
    cooldown_duration_s: float | None = None
    prompt_tokens_mean: float | None = None
    raw_results: dict[str, Any] = field(default_factory=dict)
    prefill_tok_s_p50: float | None = None
    prefill_tok_s_p95: float | None = None
    output_tok_s_p50: float | None = None
    output_tok_s_p95: float | None = None
    total_tok_s_p50: float | None = None
    total_tok_s_p95: float | None = None
    output_tok_s_per_user_p50: float | None = None
    output_tok_s_per_user_p95: float | None = None


@dataclass(frozen=True, slots=True)
class GenerationMetricsPayload:
    ttft_ms: dict[str, float]
    itl_ms: dict[str, float]
    output_tokens_per_sec: float
    total_tokens_per_sec: float
    prompt_tokens_mean: float | None
    prefill_tok_s_p50: float | None
    prefill_tok_s_p95: float | None
    output_tok_s_p50: float | None
    output_tok_s_p95: float | None
    total_tok_s_p50: float | None
    total_tok_s_p95: float | None
    output_tok_s_per_user_p50: float | None
    output_tok_s_per_user_p95: float | None
    goodput: dict[str, Any] | None = None
    tpot_ms: dict[str, float] | None = None
    output_tokens_per_iteration_mean: float | None = None
    spec_decode_mean_acceptance_length: float | None = None
    prefix_cache_hit_rate: float | None = None


@dataclass(frozen=True, slots=True)
class GenerationMetricRecord:
    concurrency: int
    request_latency_ms: dict[str, float]
    requests_per_second: float
    input_tokens_per_sec: float
    successful_requests: int
    errored_requests: int
    incomplete_requests: int
    duration_s: float
    warmup_duration_s: float
    cooldown_duration_s: float
    raw_results: dict[str, Any]
    generation_metrics: GenerationMetricsPayload


def _generation_metrics_document(payload: GenerationMetricsPayload) -> dict[str, Any]:
    """Absent measurements must not become JSON nulls."""
    return {key: value for key, value in asdict(payload).items() if value is not None}


@dataclass(frozen=True, slots=True)
class ExperimentRecord:
    """Une ligne ``experiments`` avec ses métriques, sans ``runtime_config``.

    ``runtime_config`` est calculé par l'étape 028 au moment de l'écriture :
    il dépend des arguments du moteur et des amendements de requête, pas du
    seul rapport GuideLLM.
    """

    model_name: str
    gpu_type: str
    num_gpus: int
    max_system_replicas: int
    runtime_version: str
    dataset: str
    benchmark_tool: str
    run_date: date
    system_config: dict[str, Any]
    dataset_config: dict[str, Any]
    metrics: tuple[MetricRecord | GenerationMetricRecord, ...] = ()
    engine_setting_conflicts: dict[str, Any] = field(default_factory=dict)

    @property
    def metric_records(self) -> tuple[MetricRecord | GenerationMetricRecord, ...]:
        """Alias de lecture du nom ``metrics``."""
        return self.metrics


@dataclass(frozen=True, slots=True)
class _CellWriteKey:
    """Identité à sept axes d'une cellule d'écriture.

    Le ``runtime_config`` est conservé sous forme JSON canonique pour rester
    hachable et comparable indépendamment de l'ordre des clés.
    """

    model_name: str
    gpu_type: str
    num_gpus: int
    max_system_replicas: int
    runtime_version: str
    dataset: str
    runtime_config: str

    def __post_init__(self) -> None:
        """Accepte aussi un mapping et le fige en JSON canonique."""
        if not isinstance(self.runtime_config, str):
            try:
                config_mapping = _as_mapping(self.runtime_config)
            except TypeError:
                config_mapping = {"runtime_config": str(self.runtime_config)}
            object.__setattr__(self, "runtime_config", _canonical_json_text(config_mapping))

    @classmethod
    def of(
        cls,
        record: ExperimentRecord,
        runtime_config: object | None = None,
    ) -> _CellWriteKey:
        """Construit la clé depuis un enregistrement et son runtime calculé."""
        if runtime_config is None:
            runtime_config = runtime_config_of(record.system_config)
        if isinstance(runtime_config, RuntimeConfig):
            runtime_config = runtime_config.model_dump(mode="json", exclude_none=True)
        if isinstance(runtime_config, str):
            try:
                parsed_config = json.loads(runtime_config)
            except (TypeError, ValueError):
                parsed_config = {"runtime_config": runtime_config}
            if not isinstance(parsed_config, Mapping):
                parsed_config = {"runtime_config": parsed_config}
            config_text = _canonical_json_text(parsed_config)
        else:
            try:
                config_mapping = _as_mapping(runtime_config)
            except TypeError:
                config_mapping = {"runtime_config": str(runtime_config)}
            config_text = _canonical_json_text(config_mapping)
        return cls(
            model_name=record.model_name,
            gpu_type=record.gpu_type,
            num_gpus=record.num_gpus,
            max_system_replicas=record.max_system_replicas,
            runtime_version=record.runtime_version,
            dataset=record.dataset,
            runtime_config=config_text,
        )

    @property
    def runtime_config_mapping(self) -> dict[str, Any]:
        """Relit le runtime canonique sous forme de table."""
        parsed = json.loads(self.runtime_config)
        return dict(parsed) if isinstance(parsed, Mapping) else {}

    @property
    def lock_key(self) -> int:
        """Clé 64 bits signée pour ``pg_advisory_xact_lock``."""
        digest = hashlib.sha256(_canonical_json_text(self.as_params()).encode("utf-8")).digest()
        return int.from_bytes(digest[:8], "big", signed=True)

    @property
    def generation_lock_key(self) -> str:
        """Preserve the exact text that v7 writers pass to hashtextextended."""
        return "\x1f".join(
            [
                *(str(v) for v in self.as_params()[:6]),
                json.dumps(self.runtime_config_mapping, sort_keys=True),
            ]
        )

    def as_params(self) -> tuple[Any, ...]:
        """Paramètres SQL dans l'ordre des sept colonnes d'identité."""
        return (
            self.model_name,
            self.gpu_type,
            self.num_gpus,
            self.max_system_replicas,
            self.runtime_version,
            self.dataset,
            self.runtime_config,
        )

    def label(self) -> str:
        """Résumé lisible pour les messages de conflit."""
        return (
            f"{self.model_name} / {self.gpu_type} x{self.num_gpus} "
            f"x{self.max_system_replicas} / {self.runtime_version} / {self.dataset}"
        )


def _as_mapping(value: object) -> dict[str, Any]:
    """Vue table d'un mapping, d'un modèle pydantic ou d'un objet simple."""
    if isinstance(value, Mapping):
        return {str(key): item for key, item in value.items()}
    model_dump = getattr(value, "model_dump", None)
    if callable(model_dump):
        try:
            dumped = model_dump(mode="json")
        except TypeError:
            dumped = model_dump()
        if isinstance(dumped, Mapping):
            return {str(key): item for key, item in dumped.items()}
    attributes = getattr(value, "__dict__", None)
    if isinstance(attributes, Mapping):
        return {str(key): item for key, item in attributes.items()}
    raise TypeError(f"valeur non convertible en table : {type(value).__name__}")


def _field(value: object, name: str, default: Any = None) -> Any:
    """Lit un champ dans un mapping ou un objet, avec valeur par défaut."""
    if isinstance(value, Mapping):
        return value.get(name, default)
    return getattr(value, name, default)


def _number(value: object) -> float | None:
    """Convertit un nombre fini, en refusant les booléens et les NaN."""
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(cast(Any, value))
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number):
        return None
    return number


def _integer(value: object) -> int | None:
    """Convertit un entier fini, en refusant les booléens."""
    number = _number(value)
    if number is None or not number.is_integer():
        return None
    return int(number)


def _positive_integer(value: object) -> int | None:
    """Entier strictement positif, sinon ``None``."""
    number = _integer(value)
    return number if number is not None and number > 0 else None


def _stringify_mapping_keys(value: object) -> Any:
    """Stringifie récursivement les clés de mapping sans muter l'entrée."""
    if isinstance(value, Mapping):
        return {str(key): _stringify_mapping_keys(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_stringify_mapping_keys(item) for item in value]
    return value


def _canonical_json_of(value: object) -> Any:
    """Forme JSON canonique : clés triées et converties en chaînes."""
    normalized = _stringify_mapping_keys(value)
    text = json.dumps(
        normalized,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
        allow_nan=False,
        default=str,
    )
    return json.loads(text)


def _canonical_json_text(value: object) -> str:
    """Sérialisation JSON triée et compacte, comme l'identité de runtime."""
    return json.dumps(
        _canonical_json_of(value),
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
        allow_nan=False,
        default=str,
    )


def _is_vintage_wrapper_key(key: object) -> bool:
    """Vrai pour une clé d'enveloppe historique de forme de dataset."""
    return str(key).strip().lower() in _VINTAGE_WRAPPER_KEYS


def _shape_without_vintage_wrappers(value: object) -> Any:
    """Déballe récursivement les enveloppes ``data``/``requests`` historiques."""
    if isinstance(value, Mapping):
        result: dict[str, Any] = {}
        for key, item in value.items():
            key_text = str(key)
            if _is_vintage_wrapper_key(key_text) and isinstance(item, Mapping):
                nested = _shape_without_vintage_wrappers(item)
                if isinstance(nested, Mapping):
                    result.update(nested)
                continue
            result[key_text] = _shape_without_vintage_wrappers(item)
        return result
    if isinstance(value, (list, tuple)):
        return [_shape_without_vintage_wrappers(item) for item in value]
    return value


def _nested_shape(shape: dict[str, Any], key: str) -> dict[str, Any] | None:
    """Sous-table de forme, si présente."""
    nested = shape.get(key)
    if isinstance(nested, Mapping):
        return dict(nested)
    return None


def _kind_of(shape: Mapping[str, Any]) -> str:
    """Déduit le genre canonique d'une forme historique ou courante."""
    kind = shape.get("kind")
    if isinstance(kind, str) and kind.strip():
        normalized = kind.strip().lower()
        if normalized in {"file", "json", "json_file"}:
            return "json_file"
        if normalized in {"synthetic", "synthetic_text", "text"}:
            return "synthetic_text"
        return kind.strip()
    if shape.get("file_dataset") is not None or "expected_sha256" in shape:
        return "json_file"
    return "synthetic_text"


def _fold_top_level_entry(
    entry: Mapping[str, Any] | dict[str, Any],
    key: str | None = None,
    value: Any = None,
) -> dict[str, Any]:
    """Replie les champs de forme à la racine vers ``dataset_config``/``file_dataset``."""
    shape = dict(entry)
    if key is not None:
        shape[key] = value

    shape = cast(dict[str, Any], _shape_without_vintage_wrappers(shape))
    kind = _kind_of(shape)

    existing_synthetic = _nested_shape(shape, "dataset_config")
    existing_file = _nested_shape(shape, "file_dataset")

    synthetic: dict[str, Any] = dict(existing_synthetic or {})
    file_shape: dict[str, Any] = dict(existing_file or {})

    file_kind = kind in {"json_file", "file", "json"} or bool(file_shape)
    use_file_shape = file_kind and not (existing_synthetic and not existing_file)
    for name in list(shape):
        if name in {"dataset_config", "file_dataset", "kind"}:
            continue
        if use_file_shape and name in _FILE_SHAPE_KEYS:
            file_shape[name] = shape.pop(name)
        elif not use_file_shape and name in _SYNTHETIC_SHAPE_KEYS:
            synthetic[name] = shape.pop(name)
        elif name in _FILE_SHAPE_KEYS:
            file_shape[name] = shape.pop(name)

    if use_file_shape:
        if synthetic and not file_shape:
            # Une forme synthétique explicite gagne sur un genre historique ambigu.
            shape["dataset_config"] = _canonical_json_of(synthetic)
            shape.pop("file_dataset", None)
        else:
            shape["file_dataset"] = _canonical_json_of(file_shape)
            shape.pop("dataset_config", None)
    else:
        shape["dataset_config"] = _canonical_json_of(synthetic)
        shape.pop("file_dataset", None)

    shape.pop("path", None)
    shape.pop("dataset_path", None)
    shape.pop("file_path", None)
    shape["kind"] = "json_file" if "file_dataset" in shape else "synthetic_text"
    return shape


def _shape_section(shape: dict[str, Any]) -> dict[str, Any]:
    """Section de forme qui porte les champs de tokens."""
    nested = _nested_shape(shape, "dataset_config")
    if nested is not None:
        return nested
    nested = _nested_shape(shape, "file_dataset")
    if nested is not None:
        return nested
    return shape


def _write_shape_section(shape: dict[str, Any], section: dict[str, Any]) -> None:
    """Réécrit la section de forme au bon endroit."""
    if _nested_shape(shape, "dataset_config") is not None:
        shape["dataset_config"] = _canonical_json_of(section)
    elif _nested_shape(shape, "file_dataset") is not None:
        shape["file_dataset"] = _canonical_json_of(section)
    else:
        shape.update(_canonical_json_of(section))


def _fold_samples_into_conversations(shape: dict[str, Any]) -> dict[str, Any]:
    """Convertit ``samples``/``data_samples`` en nombre de conversations.

    GuideLLM compte des requêtes, tandis que la forme persistée compte des
    conversations. Le nombre de tours divise le budget ; une division non
    entière est arrondie au supérieur pour ne jamais perdre de requête.
    """
    section = _shape_section(shape)
    samples = None
    for name in ("samples", "data_samples", "num_samples"):
        candidate = _positive_integer(section.get(name))
        if candidate is not None:
            samples = candidate
            section.pop(name, None)
    if samples is None:
        _write_shape_section(shape, section)
        return shape

    turns = _positive_integer(section.get("turns")) or 1
    conversations = _positive_integer(section.get("conversations"))
    if conversations is None:
        section["conversations"] = max(1, (samples + turns - 1) // turns)
    section.setdefault("turns", turns)
    _write_shape_section(shape, section)
    return shape


def _normalize_budget_mapping(value: object) -> dict[str, int]:
    """Normalise un budget de requêtes par concurrence en clés chaînes."""
    result: dict[str, int] = {}
    if isinstance(value, Mapping):
        for key, item in value.items():
            concurrency = _positive_integer(key)
            requests = _positive_integer(item)
            if concurrency is not None and requests is not None:
                result[str(concurrency)] = requests
        return result
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes)):
        for item in value:
            if not isinstance(item, Mapping):
                continue
            concurrency = _positive_integer(
                item.get("concurrency", item.get("level", item.get("streams")))
            )
            requests = _positive_integer(
                item.get("requests", item.get("max_requests", item.get("budget")))
            )
            if concurrency is not None and requests is not None:
                result[str(concurrency)] = requests
        return result
    scalar = _positive_integer(value)
    if scalar is not None:
        return {"1": scalar}
    return result


def _fold_request_budgets(shape: dict[str, Any]) -> dict[str, Any]:
    """Replie ``max_requests``/``request_budgets`` vers les overrides GuideLLM."""
    section = _shape_section(shape)
    overrides = _nested_shape(shape, "guidellm_overrides") or {}
    budgets: dict[str, int] = {}

    existing = overrides.get("requests_per_concurrency")
    budgets.update(_normalize_budget_mapping(existing))

    for name in ("max_requests", "request_budgets", "budgets"):
        candidate = section.pop(name, None)
        if candidate is None:
            candidate = shape.pop(name, None)
        budgets.update(_normalize_budget_mapping(candidate))

    top_level = shape.pop("requests_per_concurrency", None)
    budgets.update(_normalize_budget_mapping(top_level))

    if budgets:
        overrides["requests_per_concurrency"] = {
            key: budgets[key] for key in sorted(budgets, key=int)
        }
    if overrides:
        shape["guidellm_overrides"] = _canonical_json_of(overrides)
    _write_shape_section(shape, section)
    return shape


def _fold_max_seconds(shape: dict[str, Any]) -> dict[str, Any]:
    """Replie ``max_seconds``/``max_duration`` vers les overrides GuideLLM."""
    section = _shape_section(shape)
    overrides = _nested_shape(shape, "guidellm_overrides") or {}
    seconds = _number(overrides.get("max_seconds"))
    if seconds is not None and seconds <= 0:
        seconds = None

    for name in ("max_seconds", "max_duration_seconds"):
        candidate = section.pop(name, None)
        if candidate is None:
            candidate = shape.pop(name, None)
        number = _number(candidate)
        if number is not None and number > 0:
            seconds = number

    max_duration = section.pop("max_duration", None)
    if max_duration is None:
        max_duration = shape.pop("max_duration", None)
    if isinstance(max_duration, Mapping):
        number = _number(max_duration.get("seconds"))
        if number is not None and number > 0:
            seconds = number
    else:
        number = _number(max_duration)
        if number is not None and number > 0:
            seconds = number

    if seconds is not None:
        overrides["max_seconds"] = seconds
    if overrides:
        shape["guidellm_overrides"] = _canonical_json_of(overrides)
    _write_shape_section(shape, section)
    return shape


def _fold_legacy_override(shape: dict[str, Any]) -> dict[str, Any]:
    """Fusionne les anciennes tables ``overrides``/``guidellm``."""
    overrides = _nested_shape(shape, "guidellm_overrides") or {}
    for name in ("overrides", "guidellm", "guidellm_overrides_legacy"):
        legacy = shape.pop(name, None)
        if isinstance(legacy, Mapping):
            for key, value in _canonical_json_of(legacy).items():
                # La forme courante gagne : les tables historiques ne
                # remplacent que les réglages absents.
                overrides.setdefault(key, value)
    if overrides:
        shape["guidellm_overrides"] = _canonical_json_of(overrides)
    return shape


def _strip_harness_phase_overrides(shape: dict[str, Any]) -> dict[str, Any]:
    """Retire les réglages de phase qui ne définissent pas la forme du dataset."""
    for name in ("warmup", "cooldown", "sample_requests"):
        shape.pop(name, None)
    overrides = _nested_shape(shape, "guidellm_overrides")
    if overrides is None:
        return shape
    for name in ("warmup", "cooldown", "sample_requests"):
        overrides.pop(name, None)
    if overrides.get("requests_per_concurrency") == {}:
        overrides.pop("requests_per_concurrency", None)
    if overrides:
        shape["guidellm_overrides"] = _canonical_json_of(overrides)
    else:
        shape.pop("guidellm_overrides", None)
    return shape


def dataset_shape_of(value: object) -> dict[str, Any]:
    """Forme canonique d'un dataset, ancienne ou courante.

    Accepte un :class:`~apps.engine.models.dataset.Dataset`, une forme
    synthétique ou fichier, ou une table JSONB historique. Le résultat est
    trié, à clés chaînes, et ne contient aucun réglage de phase du harnais.
    """
    if isinstance(value, Dataset):
        payload = value.model_dump(mode="json", exclude_none=True)
    elif isinstance(value, str):
        try:
            decoded = json.loads(value)
        except (TypeError, ValueError) as exc:
            raise TypeError("forme de dataset illisible") from exc
        payload = _as_mapping(decoded)
    else:
        payload = _as_mapping(value)

    shape = cast(dict[str, Any], _shape_without_vintage_wrappers(payload))

    if "datasets" in shape and isinstance(shape["datasets"], Mapping):
        table = shape["datasets"]
        if len(table) == 1:
            only = next(iter(table.values()))
            shape = cast(dict[str, Any], _shape_without_vintage_wrappers(only))

    shape = _fold_top_level_entry(shape)
    shape = _fold_samples_into_conversations(shape)
    shape = _fold_legacy_override(shape)
    shape = _fold_request_budgets(shape)
    shape = _fold_max_seconds(shape)
    shape = _strip_harness_phase_overrides(shape)

    shape.setdefault("graded", False)
    shape.setdefault("is_run_by_default", False)
    shape.setdefault("request_format", "chat")
    shape.setdefault("unique_prompt_prefix", False)

    section = _nested_shape(shape, "dataset_config")
    if section is not None:
        section.setdefault("turns", 1)
        if not section.get("prefix_buckets"):
            section.pop("prefix_buckets", None)
        shape["dataset_config"] = _canonical_json_of(section)
    file_section = _nested_shape(shape, "file_dataset")
    if file_section is not None:
        file_section.setdefault("turns", 1)
        shape["file_dataset"] = _canonical_json_of(file_section)

    return cast(dict[str, Any], _canonical_json_of(shape))


def _scrub_payload(value: object) -> Any:
    """Retire récursivement les clés sensibles d'un JSON destiné à la base."""
    if isinstance(value, Mapping):
        result: dict[str, Any] = {}
        for key, item in value.items():
            key_text = str(key)
            normalized = key_text.strip().lower().replace("-", "_")
            if normalized in _SENSITIVE_KEYS:
                continue
            result[key_text] = _scrub_payload(item)
        return result
    if isinstance(value, (list, tuple)):
        return [_scrub_payload(item) for item in value]
    return value


_DROP = object()

_REQUEST_IDENTIFIER_KEYS: frozenset[str] = frozenset({"request_id", "response_id", "type_"})
_REQUEST_INFO_KEYS: frozenset[str] = frozenset(
    {
        "conversation_id",
        "example_id",
        "request_index",
        "sample_id",
        "status",
        "turn_index",
    }
)
_EVAL_SCORE_KEYS: frozenset[str] = frozenset(
    {
        "accuracy",
        "correct",
        "request_regime",
        "total",
        "wilson_high",
        "wilson_low",
    }
)
_EVAL_BUCKET_KEYS: frozenset[str] = _EVAL_SCORE_KEYS | {"bucket"}


def _project_scalar(value: object) -> object:
    """Ne garde que les scalaires sûrs, sans convertir une absence en zéro."""
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, str):
        return value
    return _DROP


def _project_aggregate(value: object) -> object:
    """Garde un agrégat numérique, en normalisant une chaîne numérique.

    ``duration`` ou ``goodput`` ne doivent jamais devenir un objet ou un texte
    libre dans ``metrics.raw_results``. Une chaîne qui représente un nombre est
    convertie pour rester exploitable par la colonne SQL ; une chaîne non
    numérique est retirée. ``0`` et ``0.0`` restent des mesures présentes.
    """
    if value is None:
        return None
    if isinstance(value, bool):
        return _DROP
    if isinstance(value, (int, float)):
        return value if math.isfinite(value) else _DROP
    number = _number(value)
    return number if number is not None else _DROP


def _project_numeric_tree(value: object) -> object:
    """Garde les agrégats numériques et retire tout texte libre."""
    if isinstance(value, Mapping):
        projected: dict[str, Any] = {}
        for key, item in value.items():
            key_text = str(key)
            normalized = key_text.strip().lower().replace("-", "_")
            if normalized in _SENSITIVE_KEYS:
                continue
            projected_item = _project_numeric_tree(item)
            if projected_item is not _DROP:
                projected[key_text] = projected_item
        return projected
    if isinstance(value, (list, tuple)):
        return [
            item for raw_item in value if (item := _project_numeric_tree(raw_item)) is not _DROP
        ]
    if value is None:
        return None
    if isinstance(value, bool):
        return _DROP
    if isinstance(value, (int, float)):
        return value if math.isfinite(value) else _DROP
    number = _number(value)
    return number if number is not None else _DROP


def _project_info(value: object) -> dict[str, Any]:
    """Ne garde des informations de requête que des champs connus et scalaires."""
    if not isinstance(value, Mapping):
        return {}
    projected: dict[str, Any] = {}
    for key, item in value.items():
        key_text = str(key)
        if key_text not in _REQUEST_INFO_KEYS:
            continue
        scalar = _project_scalar(item)
        if scalar is not _DROP:
            projected[key_text] = scalar
    return projected


def _project_eval_scores(value: object) -> dict[str, Any]:
    """Projette le résumé d'évaluation sur son schéma public connu."""
    if not isinstance(value, Mapping):
        return {}
    projected: dict[str, Any] = {}
    for key, item in value.items():
        key_text = str(key)
        if key_text == "buckets" and isinstance(item, list):
            projected[key_text] = [
                {
                    str(bucket_key): scalar
                    for bucket_key, bucket_value in bucket.items()
                    if str(bucket_key) in _EVAL_BUCKET_KEYS
                    and (scalar := _project_scalar(bucket_value)) is not _DROP
                }
                for bucket in item
                if isinstance(bucket, Mapping)
            ]
            continue
        if key_text not in _EVAL_SCORE_KEYS:
            continue
        scalar = _project_scalar(item)
        if scalar is not _DROP:
            projected[key_text] = scalar
    return projected


def _raw_results_of(benchmark: object) -> dict[str, Any]:
    """Copie assainie d'un benchmark, sans contenu de requête ni cible."""
    payload = _as_mapping(benchmark)
    scrubbed = _scrub_payload(payload)
    if not isinstance(scrubbed, Mapping):
        return {}
    return cast(dict[str, Any], _canonical_json_of(scrubbed))


_RAW_RESULT_SCALAR_KEYS: frozenset[str] = frozenset(
    {
        "duration",
        "duration_seconds",
        "goodput",
        "prompt_tokens_mean",
        "warmup_duration",
        "cooldown_duration",
    }
)


def _project_requests(value: object) -> dict[str, Any]:
    """Ne garde des requêtes que les identifiants et compteurs connus."""
    if not isinstance(value, Mapping):
        return {}
    projected: dict[str, Any] = {}
    for status, entries in value.items():
        if not isinstance(entries, list):
            continue
        rows: list[dict[str, Any]] = []
        for entry in entries:
            if not isinstance(entry, Mapping):
                continue
            row: dict[str, Any] = {}
            for key, item in entry.items():
                key_text = str(key)
                if key_text not in _REQUEST_STATS_KEYS:
                    continue
                if key_text == "info":
                    row[key_text] = _project_info(item)
                elif key_text in _REQUEST_IDENTIFIER_KEYS:
                    scalar = _project_scalar(item)
                    if scalar is not _DROP:
                        row[key_text] = scalar
                else:
                    numeric = _project_numeric_tree(item)
                    if numeric is not _DROP:
                        row[key_text] = numeric
            rows.append(row)
        projected[str(status)] = rows
    return projected


def _safe_constraint_names(value: object) -> list[str]:
    """Extrait les noms de contraintes sûrs d'un mapping ou d'une séquence."""
    candidates: Iterable[object]
    if isinstance(value, Mapping):
        candidates = value.keys()
    elif isinstance(value, Sequence) and not isinstance(value, (str, bytes)):
        candidates = value
    else:
        return []
    names: list[str] = []
    for item in candidates:
        if not isinstance(item, str):
            continue
        normalized = item.strip().lower()
        if normalized and _CONSTRAINT_NAME_RE.fullmatch(normalized) and normalized not in names:
            names.append(normalized)
    return sorted(names)


def _configured_constraints_of(value: object) -> dict[str, Any]:
    """Projette les contraintes configurées d'un niveau sur leurs bornes numériques."""
    configured: dict[str, Any] = {}
    if isinstance(value, Mapping):
        for name, params in value.items():
            if not isinstance(name, str):
                continue
            normalized = name.strip().lower()
            if not _CONSTRAINT_NAME_RE.fullmatch(normalized):
                continue
            projected = _project_numeric_tree(params)
            if isinstance(projected, Mapping):
                configured[normalized] = projected
            elif isinstance(projected, (int, float)) and not isinstance(projected, bool):
                configured[normalized] = {"value": projected}
            else:
                configured[normalized] = {}
        return configured
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes)):
        for entry in value:
            if not isinstance(entry, Mapping):
                continue
            raw_kind = entry.get("kind") or entry.get("type_")
            if not isinstance(raw_kind, str):
                continue
            normalized = raw_kind.strip().lower()
            if not _CONSTRAINT_NAME_RE.fullmatch(normalized):
                continue
            projected = _project_numeric_tree(entry)
            configured[normalized] = projected if isinstance(projected, Mapping) else {}
    return configured


def _primary_termination_reason(
    end_processing: Sequence[str],
    end_queuing: Sequence[str],
    configured: Mapping[str, Any],
) -> str | None:
    """Identifie le motif principal d'arrêt d'un palier de concurrence."""
    for group in (end_processing, end_queuing):
        if not group:
            continue
        for preferred in (
            "max_duration",
            "max_seconds",
            "max_requests",
            "max_number",
            "requests_exhausted",
        ):
            if preferred in group:
                return preferred
        return group[0]
    if configured:
        return "unknown"
    return None


def _extract_termination(benchmark: object) -> dict[str, Any] | None:
    """Résume comment un palier GuideLLM s'est terminé (durée, budget ou épuisement)."""
    scheduler_state = _field(benchmark, "scheduler_state")
    end_processing = _safe_constraint_names(_field(scheduler_state, "end_processing_constraints"))
    end_queuing = _safe_constraint_names(_field(scheduler_state, "end_queuing_constraints"))
    config = _field(benchmark, "config")
    configured = _configured_constraints_of(_field(config, "constraints"))
    reason = _primary_termination_reason(end_processing, end_queuing, configured)
    if reason is None:
        return None
    return {
        "configured_constraints": configured,
        "end_processing": end_processing,
        "end_queuing": end_queuing,
        "reason": reason,
    }


def _project_termination(value: object) -> dict[str, Any] | None:
    """Projette un résumé de terminaison sur son schéma sûr sans texte libre."""
    if not isinstance(value, Mapping):
        return None
    end_processing = _safe_constraint_names(value.get("end_processing"))
    end_queuing = _safe_constraint_names(value.get("end_queuing"))
    configured = _configured_constraints_of(value.get("configured_constraints"))
    triggered = set(end_processing) | set(end_queuing)
    raw_reason = value.get("reason")
    reason: str | None = None
    if isinstance(raw_reason, str):
        candidate = raw_reason.strip().lower()
        if candidate and _CONSTRAINT_NAME_RE.fullmatch(candidate):
            if candidate in triggered or (candidate == "unknown" and configured):
                reason = candidate
    if reason is None:
        reason = _primary_termination_reason(end_processing, end_queuing, configured)
    if reason is None:
        return None
    return {
        "configured_constraints": configured,
        "end_processing": end_processing,
        "end_queuing": end_queuing,
        "reason": reason,
    }


def _slim_graded_raw_results(raw_results: object) -> dict[str, Any]:
    """Projette un dump de benchmark sur les seules preuves autorisées.

    Le blob stocké ne garde que les agrégats, les identifiants, les compteurs
    connus et la cause d'arrêt du palier. Les textes, conversations, arguments,
    cibles et clés inconnues sont retirés, y compris pour un import JSON direct.
    """
    payload = _raw_results_of(raw_results)
    projected: dict[str, Any] = {}
    for name in _RAW_RESULT_SCALAR_KEYS:
        if name in payload:
            value = _project_aggregate(payload[name])
            if value is not _DROP:
                projected[name] = value
    # Ces deux agrégats peuvent n'exister qu'imbriqués dans ``metrics`` et sous
    # forme de chaîne numérique. Les calculer sur le payload d'origine évite
    # qu'ils disparaissent avec la projection des textes.
    prompt_mean = _mean_of(payload.get("metrics"), "prompt_token_count")
    goodput = _goodput_of(payload)
    if "metrics" in payload:
        metrics = _project_numeric_tree(payload["metrics"])
        if metrics is not _DROP:
            projected["metrics"] = metrics
    if EVAL_SCORES_KEY in payload:
        projected[EVAL_SCORES_KEY] = _project_eval_scores(payload[EVAL_SCORES_KEY])
    if TERMINATION_KEY in payload:
        termination = _project_termination(payload[TERMINATION_KEY])
        if termination is not None:
            projected[TERMINATION_KEY] = termination
    if "requests" in payload:
        projected["requests"] = _project_requests(payload["requests"])
    if prompt_mean is not None and projected.get("prompt_tokens_mean") is None:
        projected["prompt_tokens_mean"] = prompt_mean
    if goodput is not None and projected.get("goodput") is None:
        projected["goodput"] = goodput

    return cast(dict[str, Any], _canonical_json_of(projected))


def parse_run_folder_date(folder: str | Path) -> date:
    """Accept native timestamp/sequence names and minute or second stamps with a slug."""
    name = Path(folder).name
    parts = name.split("_")
    if not parts[-1].isdigit() and re.fullmatch(
        r"[0-9]{4}(?:_[0-9]{2}){4,5}_[a-z0-9][a-z0-9-]*", name
    ):
        parts.pop()
    if not 5 <= len(parts) <= 8 or any(not part.isdigit() for part in parts):
        raise ValueError(f"nom de dossier de run invalide : {name!r}")
    try:
        year, month, day, hour, minute = (int(part) for part in parts[:5])
        parsed = date(year, month, day)
        if not (0 <= hour <= 23 and 0 <= minute <= 59):
            raise ValueError
        if len(parts) >= 6 and not 0 <= int(parts[5]) <= 59:
            raise ValueError
    except (TypeError, ValueError) as exc:
        raise ValueError(f"nom de dossier de run invalide : {name!r}") from exc
    return parsed


def _required_run_file(folder: Path, name: str) -> Path:
    """Chemin d'un fichier obligatoire du dossier de run."""
    path = folder / name
    if not path.is_file():
        raise FileNotFoundError(f"fichier obligatoire absent du run : {path}")
    return path


def _folder_parts(folder: Path, root: Path | None = None) -> list[str]:
    """Segments utiles du chemin d'un dossier de run."""
    if root is not None:
        try:
            return list(folder.relative_to(root).parts)
        except ValueError:
            pass
    return list(folder.parts)


def _selected_run_from_folder(
    folder: Path, root: Path | None = None, *, metadata: SystemMetadata | None = None
) -> SelectedRun:
    """Construit la sélection depuis le chemin, avec repli sur les métadonnées."""
    folder = folder.resolve()
    parts = _folder_parts(folder, root)
    dataset = parts[-2] if len(parts) >= 2 else folder.parent.name
    model = parts[-5] if len(parts) >= 5 else ""
    hardware = parts[-4] if len(parts) >= 4 else ""
    runtime = parts[-3] if len(parts) >= 3 else ""

    metadata_path = folder / SYSTEM_METADATA_FILE_NAME
    if metadata is None and metadata_path.is_file():
        metadata = load_system_metadata_from_yml(metadata_path)
    if metadata is not None:
        model = metadata.model_identity or model
        hardware = metadata.gpu_type or hardware
        runtime = metadata.runtime_version or runtime

    return SelectedRun(
        model=model,
        hardware=hardware,
        runtime=runtime,
        dataset=dataset,
        run_date=parse_run_folder_date(folder),
        folder=folder,
    )


def select_run_nodes(root: Path) -> list[SelectedRun]:
    """Repère les dossiers de run complets sous ``root``.

    Un dossier de run contient ``benchmarks.json`` et les trois fichiers de
    configuration préparés par l'étape 025. Les sous-dossiers de palier
    (``concurrency-N``) et ``guidellm_output`` sont ignorés.
    """
    root = Path(root)
    if not root.exists():
        raise FileNotFoundError(f"racine des runs introuvable : {root}")
    if not root.is_dir():
        raise NotADirectoryError(f"la racine des runs n'est pas un dossier : {root}")

    candidates: list[Path] = []
    if _is_run_folder(root):
        candidates.append(root)
    else:
        for child in sorted(root.rglob("*")):
            if not child.is_dir():
                continue
            if child.name == "guidellm_output" or child.name.startswith("concurrency-"):
                continue
            if _is_run_folder(child):
                candidates.append(child)

    selected = [_selected_run_from_folder(folder, root) for folder in candidates]
    selected.sort(key=lambda run: (run.run_date, str(run.folder)))
    return selected


def _is_run_folder(folder: Path) -> bool:
    """Vrai si le dossier porte les quatre fichiers d'un run complet."""
    return all(
        (folder / name).is_file()
        for name in (
            BENCHMARKS_FILE_NAME,
            DATASETS_FILE_NAME,
            GUIDELLM_SETTINGS_FILE_NAME,
            SYSTEM_METADATA_FILE_NAME,
        )
    )


def parse_benchmarks_report(source: object) -> list[dict[str, Any]]:
    """Lit un rapport GuideLLM et renvoie ses benchmarks sous forme de tables.

    Accepte un objet rapport, un mapping, une liste de benchmarks, un chemin
    de fichier ou un dossier de run. Aucun accès réseau n'est effectué.
    """
    payload: object = source
    if isinstance(source, (str, Path)):
        path = Path(source)
        if path.is_dir():
            path = path / BENCHMARKS_FILE_NAME
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise ValueError(f"rapport GuideLLM illisible : {path}") from exc

    if isinstance(payload, Mapping):
        benchmarks = payload.get("benchmarks")
        if isinstance(benchmarks, list):
            return [_as_mapping(item) for item in benchmarks]
        if "metrics" in payload and "config" in payload:
            return [_as_mapping(payload)]
        raise ValueError("le rapport ne contient pas de liste 'benchmarks'")

    benchmarks = getattr(payload, "benchmarks", None)
    if isinstance(benchmarks, Iterable) and not isinstance(benchmarks, (str, bytes, Mapping)):
        return [_as_mapping(item) for item in benchmarks]

    if isinstance(payload, Sequence) and not isinstance(payload, (str, bytes)):
        return [_as_mapping(item) for item in payload]

    if hasattr(payload, "metrics") and hasattr(payload, "config"):
        return [_as_mapping(payload)]

    raise TypeError(f"rapport GuideLLM non reconnu : {type(source).__name__}")


def _concurrency_of(config: object) -> int:
    """Concurrence d'un palier, depuis la stratégie ou son profil."""
    strategy = _field(config, "strategy", {})
    if (rate := async_level_rate(strategy)) is not None:
        return rate
    for candidate in (
        _field(strategy, "max_concurrency"),
        _field(strategy, "streams"),
    ):
        number = _positive_integer(candidate)
        if number is not None:
            return number
        if isinstance(candidate, Sequence) and not isinstance(candidate, (str, bytes)):
            values = [value for value in (_positive_integer(item) for item in candidate) if value]
            if len(values) == 1:
                return values[0]

    profile = _field(config, "profile", {})
    streams = _field(profile, "streams")
    if isinstance(streams, Sequence) and not isinstance(streams, (str, bytes)):
        values = [value for value in (_positive_integer(item) for item in streams) if value]
        if len(values) == 1:
            return values[0]
    number = _positive_integer(streams)
    if number is not None:
        return number

    raise ValueError("la concurrence du benchmark est introuvable")


def _counts_of(metrics: object) -> tuple[int, int, int]:
    """Comptes de requêtes, avec repli sur les distributions disponibles."""
    totals = _field(metrics, "request_totals", {})
    successful = _integer(_field(totals, "successful"))
    errored = _integer(_field(totals, "errored"))
    incomplete = _integer(_field(totals, "incomplete"))
    if successful is None:
        for name in ("time_to_first_token_ms", "prompt_token_count", "output_token_count"):
            distribution = _field(metrics, name, {})
            successful_branch = _field(distribution, "successful", {})
            count = _integer(_field(successful_branch, "count", _field(distribution, "count")))
            if count is not None:
                successful = count
                break
    return (
        max(0, successful or 0),
        max(0, errored or 0),
        max(0, incomplete or 0),
    )


def _latency_stats(metrics: object, name: str, *, seconds_to_ms: bool = False) -> dict[str, Any]:
    """Distribution de latence réduite aux quatre clés attendues par le schéma."""
    distribution = _field(metrics, name)
    already_ms = False
    if distribution is None and name == "request_latency":
        distribution = _field(metrics, "request_latency_ms")
        already_ms = True
    successful = _field(distribution, "successful", distribution)
    percentiles = _field(successful, "percentiles", {})

    def scaled(value: object) -> float | None:
        number = _number(value)
        if number is None:
            return None
        return number * 1000.0 if seconds_to_ms and not already_ms else number

    return {
        "mean": scaled(_field(successful, "mean")),
        "p50": scaled(_field(percentiles, "p50", _field(distribution, "p50"))),
        "p95": scaled(_field(percentiles, "p95", _field(distribution, "p95"))),
        "p99": scaled(_field(percentiles, "p99", _field(distribution, "p99"))),
    }


def _mean_of(metrics: object, name: str) -> float | None:
    """Moyenne d'une distribution ``successful``, avec repli à la racine."""
    distribution = _field(metrics, name)
    if distribution is None:
        return None
    successful = _field(distribution, "successful", distribution)
    return _number(_field(successful, "mean", _field(distribution, "mean")))


def _percentile_of(
    metrics: object,
    name: str,
    percentile: str,
    *fallback_names: str,
) -> float | None:
    """Centile d'une distribution de débit, avec replis historiques."""
    for candidate_name in (name, *fallback_names):
        distribution = _field(metrics, candidate_name)
        if distribution is None:
            continue
        successful = _field(distribution, "successful", distribution)
        percentiles = _field(successful, "percentiles", _field(distribution, "percentiles", {}))
        value = _field(percentiles, percentile)
        if value is None:
            value = _field(distribution, percentile)
        number = _number(value)
        if number is not None:
            return number
    return None


def _duration_of(benchmark: object) -> float:
    """Durée mesurée du palier, en secondes."""
    for candidate in (
        _field(benchmark, "duration"),
        _field(_field(benchmark, "scheduler_metrics", {}), "duration"),
    ):
        number = _number(candidate)
        if number is not None and number > 0:
            return number

    scheduler = _field(benchmark, "scheduler_metrics", {})
    start = _number(_field(scheduler, "measure_start_time", _field(scheduler, "start_time")))
    end = _number(_field(scheduler, "measure_end_time", _field(scheduler, "end_time")))
    if start is not None and end is not None and end > start:
        return end - start

    start = _number(_field(benchmark, "start_time"))
    end = _number(_field(benchmark, "end_time"))
    if start is not None and end is not None and end > start:
        return end - start
    return 0.0


def _phase_duration_of(benchmark: object, name: str) -> float:
    """Durée d'une phase de chauffe ou de refroidissement."""
    number = _number(_field(benchmark, name))
    return number if number is not None and number >= 0 else 0.0


def _request_span_seconds(stats: object) -> float | None:
    """Durée d'une requête, des champs de haut niveau aux timings imbriqués."""
    start = _number(_field(stats, "request_start_time"))
    end = _number(_field(stats, "request_end_time"))
    if start is not None and end is not None and end > start:
        return end - start

    latency = _number(_field(stats, "request_latency"))
    if latency is not None and latency > 0:
        return latency

    info = _field(stats, "info", {})
    timings = _field(info, "timings", {})
    start = _number(_field(timings, "request_start"))
    end = _number(_field(timings, "request_end"))
    if start is not None and end is not None and end > start:
        return end - start

    start = _number(_field(info, "started_at"))
    end = _number(_field(info, "completed_at"))
    if start is not None and end is not None and end > start:
        return end - start
    return None


def _output_tokens_of(stats: object) -> float | None:
    """Nombre de jetons de sortie d'une requête."""
    for value in (
        _field(stats, "output_tokens"),
        _field(_field(stats, "output_metrics", {}), "total_tokens"),
        _field(_field(stats, "output_metrics", {}), "text_tokens"),
    ):
        number = _number(value)
        if number is not None and number >= 0:
            return number

    total = _number(_field(stats, "total_tokens"))
    prompt = _number(_field(stats, "prompt_tokens"))
    if total is not None and prompt is not None and total >= prompt:
        return total - prompt
    return None


def _request_rate(stats: object) -> float | None:
    """Débit de sortie d'une requête, en jetons par seconde."""
    span = _request_span_seconds(stats)
    tokens = _output_tokens_of(stats)
    if span is None or span <= 0 or tokens is None:
        return None
    return tokens / span


def _percentile_of_values(values: Sequence[float], percentile: float) -> float | None:
    """Centile par rang le plus proche, sans dépendance externe."""
    if not values:
        return None
    ordered = sorted(values)
    rank = max(1, math.ceil(percentile * len(ordered)))
    return ordered[min(rank, len(ordered)) - 1]


_MIN_PER_USER_TRACES = 20


def _per_user_percentiles(benchmark: object) -> tuple[float | None, float | None]:
    """Centiles p50/p95 du débit de sortie par requête réussie.

    GuideLLM calcule ces centiles sur toutes les requêtes dans
    ``metrics.output_tokens_per_second``. La liste ``requests.successful``
    peut être échantillonnée (``metrics.sample_size``) : un unique échantillon
    donnerait un p50 et un p95 identiques, présentés à tort comme une
    distribution. On ne retombe donc sur les traces que si elles sont assez
    nombreuses.
    """
    metrics = _field(benchmark, "metrics", {})
    distribution = _field(metrics, "output_tokens_per_second")
    if distribution is not None:
        successful_distribution = _field(distribution, "successful", distribution)
        percentiles = _field(successful_distribution, "percentiles", {})
        aggregate_p50 = _number(_field(percentiles, "p50"))
        aggregate_p95 = _number(_field(percentiles, "p95"))
        if aggregate_p50 is not None and aggregate_p95 is not None:
            return aggregate_p50, aggregate_p95

    requests = _field(benchmark, "requests", {})
    successful = _field(requests, "successful", requests)
    if isinstance(successful, Mapping) or not isinstance(successful, Sequence):
        return None, None
    rates = [rate for rate in (_request_rate(item) for item in successful) if rate is not None]
    if len(rates) < _MIN_PER_USER_TRACES:
        return None, None
    return _percentile_of_values(rates, 0.50), _percentile_of_values(rates, 0.95)


def _metric_record_of(benchmark: object) -> MetricRecord:
    """Extrait une ligne ``metrics`` d'un benchmark GuideLLM."""
    config = _field(benchmark, "config", {})
    metrics = _field(benchmark, "metrics")
    if metrics is None:
        raise ValueError("le benchmark ne porte pas de métriques")

    concurrency = _concurrency_of(config)
    successful, errored, incomplete = _counts_of(metrics)
    scheduler = _field(benchmark, "scheduler_metrics")
    # Only genuinely older reports without scheduler timestamps need duration.
    duration = (
        _generation_request_span_seconds(benchmark)
        if _field(scheduler, "request_start_time") is not None
        or _field(scheduler, "request_end_time") is not None
        else _duration_of(benchmark)
    )
    prompt_tokens_mean = _mean_of(metrics, "prompt_token_count")
    total_tokens_per_second = _mean_of(metrics, "tokens_per_second")
    if total_tokens_per_second is None:
        total_tokens_per_second = _mean_of(metrics, "total_tokens_per_second")

    requests_per_second = successful / duration if duration > 0 else 0.0
    user_p50, user_p95 = _per_user_percentiles(benchmark)
    raw_results = _raw_results_of(benchmark)
    termination = _extract_termination(benchmark)
    if termination is not None:
        raw_results[TERMINATION_KEY] = termination

    return MetricRecord(
        concurrency=concurrency,
        ttft_ms=_latency_stats(metrics, "time_to_first_token_ms"),
        itl_ms=_latency_stats(metrics, "inter_token_latency_ms"),
        request_latency_ms=_latency_stats(metrics, "request_latency", seconds_to_ms=True),
        requests_per_second=requests_per_second,
        input_tokens_per_sec=_mean_of(metrics, "prompt_tokens_per_second") or 0.0,
        output_tokens_per_sec=_mean_of(metrics, "output_tokens_per_second") or 0.0,
        total_tokens_per_sec=total_tokens_per_second or 0.0,
        successful_requests=successful,
        errored_requests=errored,
        incomplete_requests=incomplete,
        duration_s=duration,
        warmup_duration_s=_phase_duration_of(benchmark, "warmup_duration"),
        cooldown_duration_s=_phase_duration_of(benchmark, "cooldown_duration"),
        prompt_tokens_mean=prompt_tokens_mean,
        raw_results=raw_results,
        prefill_tok_s_p50=_percentile_of(metrics, "prompt_tokens_per_second", "p50"),
        prefill_tok_s_p95=_percentile_of(metrics, "prompt_tokens_per_second", "p95"),
        output_tok_s_p50=_percentile_of(metrics, "output_tokens_per_second", "p50"),
        output_tok_s_p95=_percentile_of(metrics, "output_tokens_per_second", "p95"),
        total_tok_s_p50=_percentile_of(
            metrics, "tokens_per_second", "p50", "total_tokens_per_second"
        ),
        total_tok_s_p95=_percentile_of(
            metrics, "tokens_per_second", "p95", "total_tokens_per_second"
        ),
        output_tok_s_per_user_p50=user_p50,
        output_tok_s_per_user_p95=user_p95,
    )


def _measurement(source: object, key: str) -> float:
    value = _number(_field(source, key))
    if value is None:
        raise ValueError(f"Missing numeric GuideLLM measurement {key}")
    return value


def _request_count(totals: object, status: str) -> int:
    count = _measurement(totals, status)
    if count < 0 or not count.is_integer():
        raise ValueError(f"Invalid GuideLLM request count {status}")
    return int(count)


def _generation_request_span_seconds(benchmark: object) -> float:
    scheduler = _field(benchmark, "scheduler_metrics")
    return max(
        0.0,
        _measurement(scheduler, "request_end_time") - _measurement(scheduler, "request_start_time"),
    )


def _generation_request_rate(metrics: object, benchmark: object) -> float:
    span = _generation_request_span_seconds(benchmark)
    if span <= 0:
        return 0.0
    return _request_count(_field(metrics, "request_totals"), "successful") / span


def _observed_cooldown_seconds(benchmark: object) -> float:
    return max(0.0, _measurement(benchmark, "cooldown_duration"))


def _rate_percentile(rate: object, percentile: str) -> float | None:
    percentiles = _field(_field(rate, "successful"), "percentiles")
    value = _number(_field(percentiles, percentile))
    return value if value is not None and value > 0 else None


def _per_user_decode_speed(metrics: object, percentile: str) -> float | None:
    """Invert an ITL quantile. The speed p95 corresponds to the latency p05."""
    value = _rate_percentile(_field(metrics, "inter_token_latency_ms"), percentile)
    return MS_PER_SECOND / value if value is not None else None


def _latency_summary(latency: object, scale: float = 1.0) -> dict[str, float]:
    successful = _field(latency, "successful")
    percentiles = _field(successful, "percentiles")
    return {
        "mean": _measurement(successful, "mean") * scale,
        **{q: _measurement(percentiles, q) * scale for q in ("p50", "p95", "p99")},
    }


def _optional_summary(distribution: object) -> dict[str, float] | None:
    successful = _field(distribution, "successful")
    values = {"mean": _field(successful, "mean")}
    values.update({q: _field(_field(successful, "percentiles"), q) for q in ("p50", "p95", "p99")})
    return {k: v for k, x in values.items() if (v := _number(x)) is not None} or None


def build_generation_metric(
    benchmark: object,
    *,
    goodput: LevelGoodput | None = None,
    server_telemetry: LevelServerTelemetry | None = None,
) -> GenerationMetricRecord:
    """Keep the request span separate from the scored-window token measurements."""

    metrics = _field(benchmark, "metrics")
    totals = _field(metrics, "request_totals")
    prompt = _field(metrics, "prompt_tokens_per_second")
    output = _field(metrics, "output_tokens_per_second")
    total = _field(metrics, "tokens_per_second")
    iteration_mean = _mean_of(metrics, "output_tokens_per_iteration")
    if goodput is not None:
        successful = _request_count(totals, "successful")
        count = (
            successful + _request_count(totals, "errored") + _request_count(totals, "incomplete")
        )
        if goodput.total_requests != count or goodput.evaluated_successful_requests > successful:
            logger.warning("Ignoring goodput with mismatched request counts")
            goodput = None
    raw = _raw_results_of(benchmark)
    termination = _extract_termination(benchmark)
    if termination is not None:
        raw[TERMINATION_KEY] = termination
    return GenerationMetricRecord(
        concurrency=_concurrency_of(_field(benchmark, "config")),
        request_latency_ms=_latency_summary(_field(metrics, "request_latency"), MS_PER_SECOND),
        requests_per_second=_generation_request_rate(metrics, benchmark),
        input_tokens_per_sec=_measurement(_field(prompt, "successful"), "mean"),
        successful_requests=_request_count(totals, "successful"),
        errored_requests=_request_count(totals, "errored"),
        incomplete_requests=_request_count(totals, "incomplete"),
        duration_s=_generation_request_span_seconds(benchmark),
        warmup_duration_s=_measurement(benchmark, "warmup_duration"),
        cooldown_duration_s=_observed_cooldown_seconds(benchmark),
        raw_results=raw,
        generation_metrics=GenerationMetricsPayload(
            ttft_ms=_latency_summary(_field(metrics, "time_to_first_token_ms")),
            itl_ms=_latency_summary(_field(metrics, "inter_token_latency_ms")),
            output_tokens_per_sec=_measurement(_field(output, "successful"), "mean"),
            total_tokens_per_sec=_measurement(_field(total, "successful"), "mean"),
            prompt_tokens_mean=_mean_of(metrics, "prompt_token_count"),
            goodput=goodput.model_dump() if goodput is not None else None,
            tpot_ms=_optional_summary(_field(metrics, "time_per_output_token_ms")),
            output_tokens_per_iteration_mean=(
                iteration_mean if iteration_mean is not None and iteration_mean > 0 else None
            ),
            spec_decode_mean_acceptance_length=(
                server_telemetry.spec_decode_mean_acceptance_length if server_telemetry else None
            ),
            prefix_cache_hit_rate=(
                server_telemetry.prefix_cache_hit_rate if server_telemetry else None
            ),
            prefill_tok_s_p50=_rate_percentile(prompt, "p50"),
            prefill_tok_s_p95=_rate_percentile(prompt, "p95"),
            output_tok_s_p50=_rate_percentile(output, "p50"),
            output_tok_s_p95=_rate_percentile(output, "p95"),
            total_tok_s_p50=_rate_percentile(total, "p50"),
            total_tok_s_p95=_rate_percentile(total, "p95"),
            output_tok_s_per_user_p50=_per_user_decode_speed(metrics, "p50"),
            output_tok_s_per_user_p95=_per_user_decode_speed(metrics, "p05"),
        ),
    )


def _load_goodput_sidecar(folder: Path) -> dict[int, LevelGoodput]:
    path = folder / GOODPUT_SIDECAR_FILENAME
    try:
        sidecar = GoodputSidecar.model_validate_json(path.read_bytes())
        return {
            int(k): value
            for k, value in sidecar.levels.items()
            if re.fullmatch(r"[1-9][0-9]{0,8}", k)
        }
    except FileNotFoundError:
        return {}
    except (OSError, ValueError):
        logger.warning("Ignoring unreadable goodput sidecar")
        return {}


def _load_server_telemetry_sidecar(folder: Path) -> dict[int, LevelServerTelemetry]:
    """Reject ambiguous level keys and never expose the sidecar in diagnostics."""

    def unique_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
        result = dict(pairs)
        if len(result) != len(pairs):
            raise ValueError("Duplicate measurement")
        return result

    try:
        raw = (folder / SERVER_TELEMETRY_SIDECAR_FILENAME).read_bytes()
        sidecar = ServerTelemetrySidecar.model_validate(
            json.loads(raw, object_pairs_hook=unique_keys)
        )
        if any(not re.fullmatch(r"[1-9][0-9]{0,8}", key) for key in sidecar.root):
            raise ValueError("Invalid concurrency")
        return {int(key): value for key, value in sidecar.root.items()}
    except FileNotFoundError:
        return {}
    except (OSError, ValueError):
        raise ValueError("Invalid server telemetry sidecar") from None


def _report_folder(source: object) -> Path | None:
    if isinstance(source, (str, Path)):
        path = Path(source)
        if path.is_dir():
            return path
        if path.name == BENCHMARKS_FILE_NAME:
            return path.parent
    return None


def build_generation_records(
    benchmarks: object,
    *,
    folder: Path | None = None,
    server_telemetry: Mapping[int, LevelServerTelemetry] | None = None,
    goodput_by_level: Mapping[int, LevelGoodput] | None = None,
) -> list[GenerationMetricRecord]:
    """Use supplied measurements or the run's sidecar, never a mix of both."""
    if folder is None:
        folder = _report_folder(benchmarks)
    summaries = goodput_by_level
    if summaries is None:
        summaries = _load_goodput_sidecar(folder) if folder is not None else {}
    telemetry = server_telemetry
    if telemetry is None:
        telemetry = _load_server_telemetry_sidecar(folder) if folder is not None else {}
    if any(
        type(level) is not int or level <= 0 or not isinstance(value, LevelServerTelemetry)
        for level, value in telemetry.items()
    ):
        raise ValueError("Invalid server telemetry by concurrency")

    def extract(benchmark: object) -> GenerationMetricRecord:
        concurrency = _concurrency_of(_field(benchmark, "config"))
        return build_generation_metric(
            benchmark,
            goodput=summaries.get(concurrency),
            server_telemetry=telemetry.get(concurrency),
        )

    records = _build_records(benchmarks, extract)
    if telemetry.keys() - {record.concurrency for record in records}:
        raise ValueError("Server telemetry includes a concurrency absent from the report")
    return records


def build_metric_records(benchmarks: object) -> list[MetricRecord]:
    return _build_records(benchmarks, _metric_record_of)


def _build_records[T: (MetricRecord, GenerationMetricRecord)](
    benchmarks: object, extract: Callable[[object], T]
) -> list[T]:
    """Construit une ligne par palier de concurrence, dans l'ordre du rapport.

    La passerelle d'arrêt anticipé (023) ne recopie que le sous-ensemble des
    moyennes : les centiles et les débits par requête restent ici la source
    unique. Un doublon de concurrence est refusé plutôt que fusionné
    silencieusement.
    """
    records: list[T] = []
    seen: set[int] = set()
    for benchmark in parse_benchmarks_report(benchmarks):
        record = extract(benchmark)
        if record.concurrency in seen:
            raise ValueError(f"concurrence dupliquée dans le rapport : {record.concurrency}")
        seen.add(record.concurrency)
        records.append(record)
    return records


def _system_config_of(metadata: SystemMetadata) -> dict[str, Any]:
    """Configuration système assainie, sans cible ni conflits internes."""
    payload = metadata.model_dump(mode="json", exclude_none=True)
    payload.pop("target", None)
    payload.pop("engine_setting_conflicts", None)
    scrubbed = _scrub_payload(payload)
    if not isinstance(scrubbed, Mapping):
        return {}
    return cast(dict[str, Any], _canonical_json_of(scrubbed))


def _metadata_hardware(metadata: SystemMetadata, selected: SelectedRun) -> tuple[str, int]:
    """Type et nombre de GPU, avec repli sur le segment matériel du chemin."""
    gpu_type = metadata.gpu_type or ""
    num_gpus = metadata.num_gpus if metadata.num_gpus is not None else 0
    if (not gpu_type or num_gpus <= 0) and selected.hardware:
        match = selected.hardware.split("x", 1)
        if len(match) == 2 and match[0].isdigit():
            num_gpus = num_gpus or int(match[0])
            gpu_type = gpu_type or match[1]
    return gpu_type, num_gpus


def _read_benchmarks_source(source: object) -> object:
    """Charge un fichier ou dossier de rapport GuideLLM sans perdre son en-tête."""
    if isinstance(source, (str, Path)):
        path = Path(source)
        if path.is_dir():
            path = path / BENCHMARKS_FILE_NAME
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise ValueError(f"rapport GuideLLM illisible : {path}") from exc
    return source


def _guidellm_tokenizer_of(source: object) -> str | None:
    """Extrait l'identifiant portable du tokenizer depuis un rapport GuideLLM."""
    return portable_guidellm_tokenizer(source)


def _benchmark_tool_of(source: object) -> str:
    """Only attach a release number recorded in the source report."""
    version = _field(_field(source, "metadata"), "guidellm_version")
    if isinstance(version, str) and re.fullmatch(r"[0-9]+(?:\.[0-9]+){1,2}", version):
        return f"{BENCHMARK_TOOL}-{version}"
    return BENCHMARK_TOOL


def _normalize_system_config_provenance(system_config: Mapping[str, Any]) -> dict[str, Any]:
    """Normalise le tokenizer et le sidecar d'arrêt présents dans ``system_config``."""
    updated = dict(system_config)
    if GUIDELLM_TOKENIZER_KEY in updated:
        raw_tokenizer = updated[GUIDELLM_TOKENIZER_KEY]
        if raw_tokenizer is None or (isinstance(raw_tokenizer, str) and not raw_tokenizer.strip()):
            updated.pop(GUIDELLM_TOKENIZER_KEY, None)
        elif not isinstance(raw_tokenizer, (str, Path)):
            raise ValueError(
                "system_config.guidellm_tokenizer doit être une chaîne, "
                f"reçu {type(raw_tokenizer).__name__}"
            )
        else:
            portable = portable_guidellm_tokenizer(raw_tokenizer)
            if portable:
                updated[GUIDELLM_TOKENIZER_KEY] = portable
            else:
                updated.pop(GUIDELLM_TOKENIZER_KEY, None)
    if SWEEP_STOP_KEY in updated:
        raw_stop = updated[SWEEP_STOP_KEY]
        if raw_stop is None:
            updated.pop(SWEEP_STOP_KEY, None)
        else:
            validated = (
                raw_stop
                if isinstance(raw_stop, SweepStopRecord)
                else SweepStopRecord.model_validate(raw_stop)
            )
            updated[SWEEP_STOP_KEY] = _canonical_json_of(validated.model_dump(mode="json"))
    return cast(dict[str, Any], _canonical_json_of(updated))


def build_experiment_record(
    selected_run: SelectedRun | None = None,
    system_metadata: SystemMetadata | None = None,
    dataset: Dataset | Mapping[str, Any] | None = None,
    benchmarks: object = None,
    *,
    metadata: SystemMetadata | None = None,
    dataset_name: str | None = None,
    report: object = None,
    goodput_folder: Path | None = None,
    server_telemetry: Mapping[int, LevelServerTelemetry] | None = None,
    run_date: date | None = None,
    guidellm_tokenizer: str | None = None,
    sweep_stop: SweepStopRecord | Mapping[str, Any] | None = None,
    postgres_metrics_layout: Literal["typed", "v7"] = "v7",
) -> ExperimentRecord:
    """Assemble une ligne ``experiments`` depuis ses sources déjà chargées.

    ``model_name`` est le nom enregistré (servi ou surchargé), jamais le slug
    canonique des poids. Le matériel vient des métadonnées, avec repli
    uniquement si elles sont incomplètes.
    """
    metadata = metadata or system_metadata
    if metadata is None:
        raise ValueError("les métadonnées système sont obligatoires")
    if selected_run is None:
        if dataset_name is None or run_date is None:
            raise ValueError("selected_run ou dataset_name + run_date est obligatoire")
        selected_run = SelectedRun(
            model=metadata.model_identity,
            hardware=metadata.gpu_type or "",
            runtime=metadata.runtime_version,
            dataset=dataset_name,
            run_date=run_date,
            folder=Path("."),
        )

    source = report if report is not None else benchmarks
    if source is None:
        raise ValueError("le rapport de benchmarks est obligatoire")
    if goodput_folder is None:
        goodput_folder = _report_folder(source)
    if postgres_metrics_layout == "typed" and server_telemetry is None and goodput_folder:
        server_telemetry = _load_server_telemetry_sidecar(goodput_folder)
    if server_telemetry and postgres_metrics_layout != "v7":
        raise ValueError("Server telemetry requires the generation v7 layout")
    loaded_source = _read_benchmarks_source(source)
    metric_records: Sequence[MetricRecord | GenerationMetricRecord] = (
        build_generation_records(
            loaded_source, folder=goodput_folder, server_telemetry=server_telemetry
        )
        if postgres_metrics_layout == "v7"
        else build_metric_records(loaded_source)
    )

    dataset_payload = dataset_shape_of(dataset) if dataset is not None else {}
    graded = bool(dataset_payload.get("graded", False))
    if graded:
        metric_records = [
            replace(record, raw_results=_slim_graded_raw_results(record.raw_results))
            for record in metric_records
        ]

    system_config = _system_config_of(metadata)
    effective_tokenizer = (
        guidellm_tokenizer
        if guidellm_tokenizer is not None
        else _guidellm_tokenizer_of(loaded_source)
    )
    if effective_tokenizer is not None:
        system_config[GUIDELLM_TOKENIZER_KEY] = effective_tokenizer
    if sweep_stop is not None:
        system_config[SWEEP_STOP_KEY] = sweep_stop
    system_config = _normalize_system_config_provenance(system_config)

    gpu_type, num_gpus = _metadata_hardware(metadata, selected_run)
    if postgres_metrics_layout == "v7" and gpu_type in GPU_TYPE_LEGACY_RENAMES:
        gpu_type = GPU_TYPE_LEGACY_RENAMES[gpu_type]
        system_config["gpu_type"] = gpu_type
    return ExperimentRecord(
        model_name=metadata.model_identity,
        gpu_type=gpu_type,
        num_gpus=num_gpus,
        max_system_replicas=metadata.max_system_replicas,
        runtime_version=metadata.runtime_version or selected_run.runtime,
        dataset=dataset_name or selected_run.dataset,
        benchmark_tool=_benchmark_tool_of(loaded_source),
        run_date=run_date or selected_run.run_date,
        system_config=system_config,
        dataset_config=dataset_payload,
        metrics=tuple(metric_records),
        engine_setting_conflicts=dict(metadata.engine_setting_conflicts),
    )


def _load_dataset_for_run(folder: Path, selected: SelectedRun) -> Dataset:
    """Charge le dataset du registre désigné par le segment du dossier."""
    registry = load_datasets_from_yml(_required_run_file(folder, DATASETS_FILE_NAME))
    dataset = registry.get(selected.dataset)
    if dataset is None:
        raise ValueError(f"dataset {selected.dataset!r} absent du registre du run : {folder}")
    return dataset


def _validate_run_folder_ancestry(folder: Path, metadata: SystemMetadata) -> None:
    """Check the recorded axes before applying any historical GPU rename."""
    gpu = metadata.gpu_type
    count = metadata.num_gpus
    if not gpu or not count:
        raise ValueError("Run folder requires GPU type and count in system metadata")
    hardware = {f"{metadata.max_system_replicas}x{count}{gpu}"}
    if metadata.max_system_replicas == 1:
        # Older snapshots encode only the GPU count and product, or the product alone.
        hardware.update((f"{count}x{gpu}", gpu))
    if (
        len(folder.parents) < 4
        or folder.parents[3].name != metadata.model_identity
        or folder.parents[2].name not in hardware
        or folder.parents[1].name != metadata.runtime_version
    ):
        raise ValueError("Run folder model, hardware or runtime disagrees with system metadata")


def build_experiment_record_from_run_folder(
    run_folder: str | Path,
    *,
    server_telemetry: Mapping[int, LevelServerTelemetry] | None = None,
    postgres_metrics_layout: Literal["typed", "v7"] = "v7",
) -> ExperimentRecord:
    """Construit l'enregistrement complet d'un dossier de run préparé.

    Accepte le dossier lui-même ou le chemin de son ``benchmarks.json``.
    Les trois fichiers de configuration doivent être présents ; le dataset
    est choisi par le segment du chemin, jamais par le premier du registre.
    Un sidecar ``sweep_stop.json`` présent dans le dossier est validé et
    replié dans ``system_config["sweep_stop"]`` avant toute persistance.
    """
    folder = Path(run_folder)
    if folder.is_file():
        if folder.name != BENCHMARKS_FILE_NAME:
            raise ValueError(f"fichier de run inattendu : {folder}")
        folder = folder.parent
    if not folder.is_dir():
        raise FileNotFoundError(f"dossier de run introuvable : {folder}")

    folder = folder.resolve()
    metadata = load_system_metadata_from_yml(_required_run_file(folder, SYSTEM_METADATA_FILE_NAME))
    _validate_run_folder_ancestry(folder, metadata)
    selected = _selected_run_from_folder(folder, metadata=metadata)
    dataset = _load_dataset_for_run(folder, selected)
    raw_report = _read_benchmarks_source(_required_run_file(folder, BENCHMARKS_FILE_NAME))
    sweep_stop_path = folder / SWEEP_STOP_SIDECAR_FILENAME
    sweep_stop = load_sweep_stop_record(sweep_stop_path) if sweep_stop_path.is_file() else None
    return build_experiment_record(
        selected,
        metadata,
        dataset,
        raw_report,
        goodput_folder=folder,
        server_telemetry=server_telemetry,
        sweep_stop=sweep_stop,
        postgres_metrics_layout=postgres_metrics_layout,
    )


def assert_database_readable(settings: ProjectSettings) -> None:
    """Check the selected write columns and upsert index without changing the database."""
    try:
        with get_postgres_connection(settings) as connection:
            with connection.cursor() as cursor:
                if settings.postgres_metrics_layout == "v7":
                    require_generation_metrics(cursor)
                else:
                    require_typed_metrics(cursor)
                    cursor.execute(_TYPED_EXPERIMENT_WRITE_PROBE_SQL)
                    cursor.execute(METRICS_SELECT_SQL + " LIMIT 0")
                cursor.execute(_EXPERIMENT_ARBITER_PROBE_SQL)
                if cursor.fetchone() is None:
                    raise UnsupportedMetricsSchema(
                        "The experiments upsert requires an immediate, non-partial UNIQUE index "
                        "on the seven identity columns and no matching deferrable constraint."
                    )
    except (UndefinedColumn, UndefinedTable) as error:
        raise ValueError(
            "Initialize the engine experiments and metrics tables before benchmarking."
        ) from error
    except ValueError:
        raise
    except Exception as exc:  # noqa: BLE001 - le message d'origine peut contenir le DSN
        raise RuntimeError("base PostgreSQL illisible : vérifier POSTGRES_DSN") from exc


def _cursor_of(connection: object) -> Any:
    """Curseur d'une connexion ou curseur déjà ouvert."""
    factory = getattr(connection, "cursor", None)
    if callable(factory):
        return factory()
    return connection


def _existing_row_value(row: object, index: int, name: str) -> object | None:
    """Lit une colonne d'une ligne tuple ou d'un mapping de test."""
    if row is None:
        return None
    if isinstance(row, Mapping):
        if name in row:
            return row[name]
        return None
    try:
        return cast(Sequence[object], row)[index]
    except (IndexError, KeyError, TypeError):
        return None


def _system_config_source(value: object) -> object:
    """Vue ``system_config`` d'un enregistrement ou d'un mapping."""
    if isinstance(value, ExperimentRecord):
        return value.system_config
    return value


def _differing_residual_fields(
    existing_system_config: object,
    incoming_system_config: object,
) -> list[str]:
    """Champs résiduels dont la valeur canonique diffère entre deux cellules."""
    old_config = _system_config_source(existing_system_config)
    new_config = _system_config_source(incoming_system_config)
    existing = residual_identity_of(old_config)
    incoming = residual_identity_of(new_config)
    missing = object()
    fields: list[str] = []
    # Match portable backfill. Historical rows can lack a recorded tokenizer.
    if isinstance(old_config, Mapping) and isinstance(new_config, Mapping):
        first = old_config.get(GUIDELLM_TOKENIZER_KEY)
        second = new_config.get(GUIDELLM_TOKENIZER_KEY)
        if (
            isinstance(first, str)
            and isinstance(second, str)
            and first.strip()
            and second.strip()
            and first.strip() != second.strip()
        ):
            fields.append(GUIDELLM_TOKENIZER_KEY)
    for name in sorted(set(existing) | set(incoming)):
        old = existing.get(name, missing)
        new = incoming.get(name, missing)
        if old is not missing and new is not missing and old == new:
            continue
        if old is missing and new is missing:
            continue
        fields.append(name)
    return fields


def _conflict_field_names(fields: Iterable[object]) -> str:
    """Bound diagnostics and keep manifest values out of logs."""
    names = sorted(
        name if isinstance(name, str) and _CONSTRAINT_NAME_RE.fullmatch(name) else "?"
        for name in fields
    )
    visible = names[:5]
    if len(names) > 5:
        visible.append(f"+{len(names) - 5}")
    return ", ".join(visible)


def _raise_on_engine_setting_conflicts(record: ExperimentRecord) -> None:
    """Refuse un enregistrement dont le scraper a consigné un conflit moteur.

    Le conflit est déjà précalculé par l'étape 006 ; l'écrivain ne l'interprète
    jamais et ne tente pas de le résoudre.
    """
    conflicts = record.engine_setting_conflicts or record.system_config.get(
        "engine_setting_conflicts"
    )
    if not conflicts:
        return
    # Direct imports can carry a list of free-form diagnostics. Never echo values.
    fields = _conflict_field_names(conflicts) if isinstance(conflicts, Mapping) else ""
    raise EngineSettingConflictError(
        "conflits de réglages moteur non résolus pour "
        f"{record.model_name!r} / {record.dataset!r}" + (" : " + fields if fields else "")
    )


def _cell_identity_and_lock_key(
    record: ExperimentRecord,
    runtime_config: object | None = None,
) -> _CellWriteKey:
    """Clé à sept axes, également utilisée comme identité de verrouillage."""
    return _CellWriteKey.of(record, runtime_config)


def _existing_concurrencies_of(row: object) -> set[int]:
    """Extrait les paliers de concurrence déjà persistés pour une cellule."""
    if row is None:
        return set()
    if isinstance(row, Mapping):
        value = row.get("concurrencies")
        if value is None and len(row) == 1:
            value = next(iter(row.values()))
    else:
        value = _existing_row_value(row, 0, "concurrencies")
    if value is None:
        return set()
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes)):
        return {
            int(item)
            for item in value
            if isinstance(item, int) and not isinstance(item, bool) and item > 0
        }
    return set()


def _raise_on_cell_conflict(
    connection: object,
    key: _CellWriteKey,
    record: ExperimentRecord,
    *,
    allow_metric_shrink: bool = False,
    generation: bool = False,
) -> None:
    """Refuse une cellule existante divergente ou dont la couverture rétrécirait."""
    cursor = _cursor_of(connection)
    if generation:
        cursor.execute(ACQUIRE_GENERATION_LOCK_SQL, (key.generation_lock_key,))
        cursor.execute(FIND_GENERATION_CELL_SQL, key.as_params())
    else:
        cursor.execute(ACQUIRE_CELL_LOCK_SQL, (key.lock_key,))
        cursor.execute(FIND_EXISTING_SYSTEM_CONFIG_SQL, key.as_params())
    existing_row = cursor.fetchone()
    if existing_row is None:
        return

    if generation and _existing_row_value(existing_row, 2, "capability") != GENERATION_CAPABILITY:
        raise CellConflictError(f"Existing cell {key.label()} belongs to a different capability")

    existing_system_config: object | None
    if isinstance(existing_row, Mapping) and "system_config" not in existing_row:
        existing_system_config = existing_row
    else:
        existing_system_config = _existing_row_value(existing_row, 0, "system_config")

    if existing_system_config is not None:
        differing = _differing_residual_fields(existing_system_config, record)
        if differing:
            raise CellConflictError(
                "cellule PostgreSQL en conflit pour "
                f"{key.label()} ; champs résiduels divergents : {_conflict_field_names(differing)}"
            )

    if generation:
        dataset_row = (_existing_row_value(existing_row, 1, "dataset_config"),)
    else:
        cursor.execute(FIND_EXISTING_DATASET_CONFIG_SQL, key.as_params())
        dataset_row = cursor.fetchone()
    if dataset_row is not None:
        if isinstance(dataset_row, Mapping) and "dataset_config" not in dataset_row:
            existing_dataset_config: object | None = dataset_row
        else:
            existing_dataset_config = _existing_row_value(dataset_row, 0, "dataset_config")
        if existing_dataset_config is not None:
            try:
                existing_shape = _canonical_json_of(dataset_shape_of(existing_dataset_config))
            except (TypeError, ValueError) as exc:
                raise DatasetShapeConflictError(
                    f"forme de dataset illisible pour la cellule {key.label()}"
                ) from exc
            incoming_shape = _canonical_json_of(dataset_shape_of(record.dataset_config))
            if existing_shape != incoming_shape:
                raise DatasetShapeConflictError(
                    "forme de dataset divergente pour la cellule "
                    f"{key.label()} : un autre déploiement utilise déjà ce nom de dataset"
                )

    if not allow_metric_shrink:
        cursor.execute(FIND_EXISTING_METRIC_CONCURRENCIES_SQL, key.as_params())
        existing_concurrencies = _existing_concurrencies_of(cursor.fetchone())
        incoming_concurrencies = {metric.concurrency for metric in record.metrics}
        missing = sorted(existing_concurrencies - incoming_concurrencies)
        if missing:
            lost = ", ".join(str(level) for level in missing)
            raise MetricCoverageConflictError(
                "réécriture refusée pour la cellule "
                f"{key.label()} : des paliers de concurrence déjà mesurés "
                f"seraient supprimés ({lost}) ; passer --allow-metric-shrink pour "
                "remplacer explicitement la courbe"
            )


def _goodput_of(raw_results: object) -> float | None:
    """Débit utile persisté, lu sans recalculer les agrégats du rapport."""
    raw = _as_mapping(raw_results)
    direct = _number(raw.get("goodput"))
    if direct is not None:
        return direct
    return _mean_of(raw.get("metrics"), "request_goodput")


def _metric_row_params(
    experiment_id: object, metric: MetricRecord | GenerationMetricRecord
) -> tuple[Any, ...]:
    """Paramètres d'une ligne ``metrics`` dans l'ordre exact de l'INSERT."""
    if isinstance(metric, GenerationMetricRecord):
        return (
            experiment_id,
            metric.concurrency,
            _canonical_json_text(metric.request_latency_ms),
            metric.requests_per_second,
            metric.input_tokens_per_sec,
            metric.successful_requests,
            metric.errored_requests,
            metric.incomplete_requests,
            metric.duration_s,
            metric.warmup_duration_s,
            metric.cooldown_duration_s,
            _canonical_json_text(metric.raw_results),
            _canonical_json_text(_generation_metrics_document(metric.generation_metrics)),
        )
    return (
        experiment_id,
        metric.concurrency,
        _canonical_json_text(metric.ttft_ms),
        _canonical_json_text(metric.itl_ms),
        _canonical_json_text(metric.request_latency_ms),
        _goodput_of(metric.raw_results),
        metric.requests_per_second,
        metric.input_tokens_per_sec,
        metric.output_tokens_per_sec,
        metric.total_tokens_per_sec,
        metric.successful_requests,
        metric.errored_requests,
        metric.incomplete_requests,
        metric.duration_s,
        metric.warmup_duration_s,
        metric.cooldown_duration_s,
        metric.prompt_tokens_mean,
        _canonical_json_text(metric.raw_results),
        metric.prefill_tok_s_p50,
        metric.prefill_tok_s_p95,
        metric.output_tok_s_p50,
        metric.output_tok_s_p95,
        metric.total_tok_s_p50,
        metric.total_tok_s_p95,
        metric.output_tok_s_per_user_p50,
        metric.output_tok_s_per_user_p95,
    )


def _upsert_experiment_row(
    connection: object,
    key: _CellWriteKey,
    record: ExperimentRecord,
    *,
    generation: bool = False,
) -> object:
    """Insère ou rafraîchit la cellule et renvoie son identifiant."""
    cursor = _cursor_of(connection)
    params = key.as_params() + (
        record.benchmark_tool,
        record.run_date,
        _canonical_json_text(record.system_config),
        _canonical_json_text(record.dataset_config),
    )
    if generation:
        cursor.execute(
            UPSERT_GENERATION_EXPERIMENT_SQL, (*params[:6], GENERATION_CAPABILITY, *params[6:])
        )
    else:
        cursor.execute(UPSERT_EXPERIMENT_SQL, params)
    row = cursor.fetchone()
    if row is None:
        raise DatabaseWriteError("l'upsert PostgreSQL n'a renvoyé aucun identifiant")
    experiment_id = _existing_row_value(row, 0, "id")
    if experiment_id is None:
        raise DatabaseWriteError("l'upsert PostgreSQL n'a renvoyé aucun identifiant")
    return experiment_id


def _replace_metric_rows(
    connection: object,
    experiment_id: object,
    metrics: Iterable[MetricRecord | GenerationMetricRecord],
) -> None:
    """Remplace toutes les métriques d'une cellule, dans la même transaction.

    Un lot vide est refusé avant le ``DELETE`` : un rapport vide ne doit pas
    effacer des mesures déjà acquises.
    """
    rows = list(metrics)
    if not rows:
        raise ValueError("un enregistrement sans métrique ne peut pas remplacer une cellule")
    cursor = _cursor_of(connection)
    cursor.execute(DELETE_METRICS_SQL, (experiment_id,))
    for metric in rows:
        statement = (
            INSERT_GENERATION_METRIC_SQL
            if isinstance(metric, GenerationMetricRecord)
            else INSERT_METRIC_SQL
        )
        cursor.execute(statement, _metric_row_params(experiment_id, metric))


def _prepare_record_for_write(
    record: ExperimentRecord,
    folder: Path,
) -> ExperimentRecord:
    """Allège les runs construits sur fichier et joint le résumé d'évaluation."""
    shape = _as_mapping(record.dataset_config)
    file_built = isinstance(shape.get("file_dataset"), Mapping)
    if not file_built:
        return record

    metrics = [
        replace(metric, raw_results=_slim_graded_raw_results(metric.raw_results))
        for metric in record.metrics
    ]
    scores_path = folder / EVAL_SCORES_FILE_NAME
    if scores_path.is_file():
        summary = load_eval_scores(folder).compact_summary()
        metrics = [
            replace(
                metric,
                raw_results={**metric.raw_results, EVAL_SCORES_KEY: summary},
            )
            for metric in metrics
        ]
    return replace(record, metrics=tuple(metrics))


def write_records(
    records: Iterable[ExperimentRecord] | ExperimentRecord,
    settings: ProjectSettings,
    *,
    allow_metric_shrink: bool = False,
) -> None:
    """Écrit un lot d'enregistrements dans une seule transaction PostgreSQL.

    Chaque cellule est verrouillée par sa clé à sept axes : une cellule
    existante au résidu ou à la forme de dataset différents, ou portant déjà
    des paliers de concurrence absents du nouveau lot, est refusée avant toute
    écriture (sauf ``allow_metric_shrink=True`` explicite). Le lot entier est
    annulé si une seule cellule échoue.
    """
    batch = [records] if isinstance(records, ExperimentRecord) else list(records)
    generation = settings.postgres_metrics_layout == "v7"
    for record in batch:
        if not isinstance(record, ExperimentRecord):
            raise TypeError("write_records attend des ExperimentRecord")
        if record.dataset_config.get("capability", GENERATION_CAPABILITY) != GENERATION_CAPABILITY:
            raise ValueError("Only generation workloads can be written with this metrics layout")
        if not record.metrics:
            raise ValueError("un enregistrement sans métrique ne peut pas remplacer une cellule")
        if any(
            (isinstance(metric, GenerationMetricRecord)) != generation for metric in record.metrics
        ):
            raise ValueError("Build measurements with the configured PostgreSQL metrics layout")
        _raise_on_engine_setting_conflicts(record)
    if not batch:
        return
    # Point d'écriture commun : un import JSON direct ne doit pas contourner
    # la projection appliquée aux dossiers de run ni la normalisation du
    # tokenizer / sidecar d'arrêt.
    batch = [
        replace(
            record,
            system_config=_normalize_system_config_provenance(record.system_config),
            metrics=tuple(
                replace(metric, raw_results=_slim_graded_raw_results(metric.raw_results))
                for metric in record.metrics
            ),
        )
        for record in batch
    ]

    # Prepare the whole batch before opening the transaction. Consistent lock order
    # avoids a cycle when two callers submit overlapping batches in opposite order.
    prepared = [(_cell_identity_and_lock_key(record), record) for record in batch]
    if generation:
        prepared.sort(key=lambda pair: pair[0].generation_lock_key)
    else:
        prepared.sort(key=lambda pair: pair[0].lock_key)

    connection = get_postgres_connection(settings)
    try:
        cursor = _cursor_of(connection)
        if generation:
            require_generation_metrics(cursor)
        else:
            require_typed_metrics(cursor)
        for key, record in prepared:
            _raise_on_cell_conflict(
                cursor,
                key,
                record,
                allow_metric_shrink=allow_metric_shrink,
                generation=generation,
            )
            experiment_id = _upsert_experiment_row(cursor, key, record, generation=generation)
            _replace_metric_rows(cursor, experiment_id, record.metrics)
        connection.commit()
    except BaseException:
        rollback = getattr(connection, "rollback", None)
        if callable(rollback):
            rollback()
        raise
    finally:
        close = getattr(connection, "close", None)
        if callable(close):
            close()


def get_table_row_counts(source: object, settings: ProjectSettings | None = None) -> dict[str, int]:
    """Compte les lignes ``experiments`` et ``metrics`` après un import."""
    owns_connection = False
    if settings is None and not callable(getattr(source, "cursor", None)):
        settings = cast(ProjectSettings, source)
    if settings is not None:
        connection = get_postgres_connection(settings)
        owns_connection = True
    else:
        connection = source
    try:
        cursor = _cursor_of(connection)
        counts: dict[str, int] = {}
        for table in ("experiments", "metrics"):
            cursor.execute(f"SELECT COUNT(*) FROM {table}")
            row = cursor.fetchone()
            value = _existing_row_value(row, 0, "count")
            counts[table] = int(cast(Any, value)) if value is not None else 0
        return counts
    finally:
        if owns_connection:
            close = getattr(connection, "close", None)
            if callable(close):
                close()


def write_results_to_database(
    local_results_folder: str | Path,
    settings: ProjectSettings,
    *,
    allow_metric_shrink: bool = False,
) -> None:
    """Écrit un dossier de run dans PostgreSQL.

    Le dossier local n'est ni supprimé ni déplacé : cette décision appartient
    à l'orchestrateur (étape 029). Aucun précontrôle de base n'est exécuté ici.
    """
    folder = Path(local_results_folder)
    if folder.is_file():
        folder = folder.parent
    record = build_experiment_record_from_run_folder(
        folder / BENCHMARKS_FILE_NAME, postgres_metrics_layout=settings.postgres_metrics_layout
    )
    write_records(
        [_prepare_record_for_write(record, folder)],
        settings,
        allow_metric_shrink=allow_metric_shrink,
    )
