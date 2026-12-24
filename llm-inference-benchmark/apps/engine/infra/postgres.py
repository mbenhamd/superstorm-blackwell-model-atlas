"""Accès PostgreSQL en lecture seule pour les tableaux de bord et le catalogue.

Le DSN n'est jamais journalisé ni exporté : il vient de l'environnement et
reste un :class:`~pydantic.SecretStr`. Les connexions sont synchrones et
bornées par ``connect_timeout=10`` ; le schéma, quand il est configuré, est
posé via l'option ``search_path`` de la session.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any, cast

import psycopg
from psycopg import sql

from apps.engine.constants import (
    GENERATION_CAPABILITY,
    GENERATION_DISTRIBUTION_COLUMNS,
    GENERATION_METRIC_COLUMNS,
    GENERATION_METRICS_PRESENT_CONSTRAINT,
    GENERATION_NUMERIC_METRIC_COLUMNS,
    NON_GENERATION_PAYLOAD_COLUMNS,
)
from apps.engine.settings import ProjectSettings

__all__ = [
    "EXPERIMENTS_SELECT_SQL",
    "METRICS_SELECT_SQL",
    "MODELS_SELECT_SQL",
    "fetch_experiments_rows",
    "fetch_metrics_rows",
    "fetch_model_rows",
    "get_postgres_connection",
    "generation_payload_expression",
    "generation_payload_check_expression",
    "require_generation_payload_check",
    "require_generation_metrics",
    "require_v7_metrics",
]

CONNECT_TIMEOUT_SECONDS = 10

MODELS_SELECT_SQL = """
SELECT
    key,
    company,
    name,
    hf_id,
    revision,
    license,
    layout,
    context_tokens,
    total_b,
    active_b,
    family_total_b,
    family_active_b,
    baseline_tp,
    headline,
    recommended,
    evidence_status,
    parameter_count_note,
    config_projection,
    variants,
    engine_reviews,
    readme_md,
    additional_readmes,
    raw,
    as_of,
    schema_version,
    atlas_commit
FROM models
ORDER BY key
""".strip()

EXPERIMENTS_SELECT_SQL = """
SELECT
    id,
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
FROM experiments
ORDER BY run_date DESC, id
""".strip()

METRICS_SELECT_SQL = """
SELECT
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
    raw_results,
    CASE
        WHEN prompt_tokens_mean IS NULL
        THEN (raw_results ->> 'prompt_tokens_mean')::double precision
        ELSE prompt_tokens_mean
    END AS prompt_tokens_mean,
    prefill_tok_s_p50,
    prefill_tok_s_p95,
    output_tok_s_p50,
    output_tok_s_p95,
    total_tok_s_p50,
    total_tok_s_p95,
    output_tok_s_per_user_p50,
    output_tok_s_per_user_p95
FROM metrics
ORDER BY experiment_id, concurrency
""".strip()


def generation_payload_expression(legacy_columns: Sequence[str]) -> sql.Composed:
    """Rebuild the generation document from measured legacy columns, preserving zeros."""
    if not legacy_columns or not set(legacy_columns) <= set(GENERATION_METRIC_COLUMNS):
        raise ValueError("Expected legacy generation columns")
    # jsonb_strip_nulls recurses into distributions and would erase missing quantiles.
    # Exclude only absent top-level measurements.
    return sql.SQL(" || ").join(
        sql.SQL(
            "CASE WHEN {column} IS NULL THEN '{{}}'::jsonb "
            "ELSE jsonb_build_object({key}, {column}) END"
        ).format(key=sql.Literal(name), column=sql.Identifier(name))
        for name in legacy_columns
    )


def generation_payload_check_expression() -> sql.Composed:
    """Keep the text casts explicit to match pg_get_expr(..., true) on write preflight."""
    distribution_checks = [
        sql.SQL(
            "(NOT generation_metrics ? {key}::text OR "
            "jsonb_typeof(generation_metrics -> {key}::text) = 'object'::text)"
        ).format(key=sql.Literal(column))
        for column in GENERATION_DISTRIBUTION_COLUMNS
    ]
    numeric_checks = [
        sql.SQL(
            "(NOT generation_metrics ? {key}::text OR "
            "jsonb_typeof(generation_metrics -> {key}::text) = 'number'::text)"
        ).format(key=sql.Literal(column))
        for column in GENERATION_NUMERIC_METRIC_COLUMNS
    ]
    return sql.SQL(" AND ").join(
        [
            sql.SQL("generation_metrics IS NOT NULL"),
            sql.SQL("jsonb_typeof(generation_metrics) = 'object'::text"),
            *distribution_checks,
            *numeric_checks,
        ]
    )


def _numeric_generation_metric(column: str) -> sql.Composed:
    return sql.SQL(
        "CASE WHEN jsonb_typeof(generation_metrics -> {key}) = 'number' "
        "THEN (generation_metrics ->> {key})::float ELSE NULL END AS {column}"
    ).format(key=sql.Literal(column), column=sql.Identifier(column))


def _prompt_tokens_mean_projection() -> sql.Composed:
    numeric_payload = sql.SQL(
        "CASE WHEN jsonb_typeof(generation_metrics -> 'prompt_tokens_mean') "
        "= 'number' THEN (generation_metrics ->> 'prompt_tokens_mean')::float "
        "ELSE NULL END"
    )
    return sql.SQL("""
        CASE WHEN generation_metrics ->> 'prompt_tokens_mean' IS NULL AND
            jsonb_typeof(raw_results -> 'metrics'
                -> 'prompt_token_count' -> 'successful' -> 'mean') = 'number'
        THEN (raw_results -> 'metrics' -> 'prompt_token_count'
                -> 'successful' ->> 'mean')::float
        WHEN generation_metrics ->> 'prompt_tokens_mean' IS NULL AND
            jsonb_typeof(raw_results -> 'prompt_tokens_mean') = 'number'
        THEN (raw_results ->> 'prompt_tokens_mean')::float
        ELSE {numeric_payload} END AS prompt_tokens_mean
    """).format(numeric_payload=numeric_payload)


GENERATION_EXPERIMENTS_SELECT_SQL = sql.SQL("""
    SELECT id, model_name, gpu_type, num_gpus, max_system_replicas,
           runtime_version, dataset, runtime_config, benchmark_tool, run_date,
           system_config, dataset_config
    FROM experiments
    WHERE capability = {capability}
    ORDER BY model_name, dataset, id
""").format(capability=sql.Literal(GENERATION_CAPABILITY))

GENERATION_METRICS_SELECT_SQL = sql.SQL("""
    SELECT metrics.experiment_id, metrics.concurrency,
           generation_metrics -> 'ttft_ms' AS ttft_ms,
           generation_metrics -> 'itl_ms' AS itl_ms,
           request_latency_ms,
           requests_per_second, input_tokens_per_sec,
           {numeric_metrics},
           successful_requests, errored_requests, incomplete_requests,
           {prompt_tokens_mean}
    FROM metrics
    JOIN experiments ON experiments.id = metrics.experiment_id
        AND experiments.capability = {capability}
    ORDER BY metrics.experiment_id, metrics.concurrency
""").format(
    numeric_metrics=sql.SQL(", ").join(
        _numeric_generation_metric(column)
        for column in GENERATION_NUMERIC_METRIC_COLUMNS
        if column != "prompt_tokens_mean"
    ),
    prompt_tokens_mean=_prompt_tokens_mean_projection(),
    capability=sql.Literal(GENERATION_CAPABILITY),
)

GENERATION_MODELS_SELECT_SQL = sql.SQL(MODELS_SELECT_SQL.replace("ORDER BY key", "ORDER BY name"))


class UnsupportedMetricsSchema(ValueError):
    """The selected database cannot preserve the engine's measurement contract."""


PAYLOAD_SCHEMA_MESSAGE = (
    "Unsupported capability-based metrics schema. Select the benchmark engine's "
    "typed PostgreSQL schema or convert these results with a verified capability mapping."
)

_NON_V7_COLUMNS = (
    *GENERATION_METRIC_COLUMNS,
    *NON_GENERATION_PAYLOAD_COLUMNS,
    "goodput",
    "input_tokens_per_second",
)

# Resolve the same relations as the unqualified SELECT/INSERT (including search_path).
METRICS_LAYOUT_SQL = """
SELECT a.attname
FROM pg_catalog.pg_attribute a
WHERE NOT a.attisdropped AND (
    (a.attrelid = to_regclass('metrics')
     AND a.attname IN ('generation_metrics', 'embedding_metrics', 'rerank_metrics',
                       'decision_metrics', 'input_tokens_per_second'))
    OR (a.attrelid = to_regclass('experiments') AND a.attname = 'capability')
)
ORDER BY (a.attname = 'input_tokens_per_second') DESC
LIMIT 1
""".strip()


def require_typed_metrics(cursor: Any) -> None:
    cursor.execute(METRICS_LAYOUT_SQL)
    marker = cursor.fetchone()
    if marker is not None:
        name = marker["attname"] if isinstance(marker, Mapping) else marker[0]
        if name == "input_tokens_per_second":
            raise UnsupportedMetricsSchema(
                "Select the engine database. This is the console POC schema."
            )
        raise UnsupportedMetricsSchema(PAYLOAD_SCHEMA_MESSAGE)


def require_v7_metrics(cursor: Any) -> None:
    """Reject an existing legacy metrics table before applying v7 DDL.

    The v7 create scripts are additive for an empty database, but applying
    them to the legacy table would leave both layouts mixed and unusable by
    either writer.  Callers may still select the named typed helpers when a
    legacy database is intentional.
    """
    cursor.execute(
        """
        SELECT 1 WHERE (
            to_regclass('experiments') IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('experiments')
                AND attname='capability' AND NOT attisdropped
            )
        ) OR (
            to_regclass('metrics') IS NOT NULL AND (
                NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('metrics')
                            AND attname='generation_metrics' AND NOT attisdropped)
                OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('metrics')
                           AND attname=ANY(%s) AND NOT attisdropped)
            )
        )
        """,
        (list(_NON_V7_COLUMNS),),
    )
    if cursor.fetchone() is not None:
        raise UnsupportedMetricsSchema(
            "Existing non-v7 tables. Select --typed for legacy tables or migrate before v7."
        )


def require_generation_metrics(cursor: Any, *, for_write: bool = True) -> None:
    """Probe the exact write columns and reject unfinished v7 migrations."""
    cursor.execute(
        """
        SELECT id, model_name, gpu_type, num_gpus, max_system_replicas, runtime_version,
               dataset, capability, runtime_config, benchmark_tool, run_date,
               system_config, dataset_config
        FROM experiments LIMIT 0
        """
    )
    cursor.execute(
        """
        SELECT experiment_id, concurrency, request_latency_ms, requests_per_second,
               input_tokens_per_sec, successful_requests, errored_requests, incomplete_requests,
               duration_s, warmup_duration_s, cooldown_duration_s, raw_results, generation_metrics
        FROM metrics LIMIT 0
        """
    )
    cursor.execute(
        """
        SELECT attname FROM pg_attribute
        WHERE attrelid = 'metrics'::regclass AND NOT attisdropped AND attname = ANY(%s)
        """,
        (list(_NON_V7_COLUMNS),),
    )
    if cursor.fetchall():
        raise UnsupportedMetricsSchema(
            "Incompatible metric columns. Select a generation-only v7 database."
        )
    require_generation_payload_check(cursor, for_write=for_write)


def require_generation_payload_check(cursor: Any, *, for_write: bool) -> None:
    """Keep historical data readable, but require the canonical v7 CHECK for new writes."""
    cursor.execute(
        """
        SELECT pg_catalog.pg_get_expr(conbin, conrelid, true) AS expression FROM pg_constraint
        WHERE conrelid='metrics'::regclass AND conname=%s AND contype='c' AND convalidated
        """,
        (GENERATION_METRICS_PRESENT_CONSTRAINT,),
    )
    row = cursor.fetchone()
    if row is None:
        raise UnsupportedMetricsSchema("Missing or unvalidated generation payload CHECK.")
    expression = row["expression"] if isinstance(row, Mapping) else row[0]
    if for_write and expression != generation_payload_check_expression().as_string(None):
        raise UnsupportedMetricsSchema(
            "Stale generation payload CHECK. Review the v7 capability migration before writing."
        )


def get_postgres_connection(settings: ProjectSettings) -> psycopg.Connection[Any]:
    """Ouvre une connexion PostgreSQL bornée et bruyante sur DSN vide."""
    dsn = settings.postgres_dsn.get_secret_value().strip()
    if not dsn:
        raise ValueError("POSTGRES_DSN est vide : aucune connexion PostgreSQL possible")

    options: dict[str, Any] = {"connect_timeout": CONNECT_TIMEOUT_SECONDS}
    schema = settings.postgres_schema.strip()
    if schema:
        options["options"] = f"-c search_path={schema}"

    return psycopg.connect(dsn, **options)


type DatabaseRows = list[tuple[Any, ...]] | list[dict[str, Any]]


def _fetch_rows(select_sql: str, settings: ProjectSettings) -> DatabaseRows:
    """V7 uses column-keyed results. The legacy reader keeps its positional contract."""
    with get_postgres_connection(settings) as connection:
        if settings.postgres_metrics_layout == "v7":
            if select_sql in (EXPERIMENTS_SELECT_SQL, METRICS_SELECT_SQL):
                with connection.cursor() as cursor:
                    require_generation_metrics(cursor, for_write=False)
            statements: dict[str, sql.Composed | sql.SQL] = {
                EXPERIMENTS_SELECT_SQL: GENERATION_EXPERIMENTS_SELECT_SQL,
                METRICS_SELECT_SQL: GENERATION_METRICS_SELECT_SQL,
                MODELS_SELECT_SQL: GENERATION_MODELS_SELECT_SQL,
            }
            cursor = connection.execute(statements[select_sql])
            if cursor.description is None:
                raise RuntimeError("The SELECT query returned no column descriptions")
            names = [item.name for item in cursor.description]
            return [dict(zip(names, row, strict=True)) for row in cursor.fetchall()]
        with connection.cursor() as cursor:
            if select_sql in (EXPERIMENTS_SELECT_SQL, METRICS_SELECT_SQL):
                require_typed_metrics(cursor)
            cast(Any, cursor).execute(select_sql)
            return cursor.fetchall()


def fetch_experiments_rows(settings: ProjectSettings) -> DatabaseRows:
    return _fetch_rows(EXPERIMENTS_SELECT_SQL, settings)


def fetch_metrics_rows(settings: ProjectSettings) -> DatabaseRows:
    return _fetch_rows(METRICS_SELECT_SQL, settings)


def fetch_model_rows(settings: ProjectSettings) -> DatabaseRows:
    return _fetch_rows(MODELS_SELECT_SQL, settings)
