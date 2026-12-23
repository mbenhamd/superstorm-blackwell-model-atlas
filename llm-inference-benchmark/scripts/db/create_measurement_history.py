#!/usr/bin/env python3
"""Create an append-only history of inserted benchmark measurements.

The history table is deliberately independent of the ``experiments`` and
``metrics`` foreign keys.  It therefore remains available after either source
row is deleted.  Only a whitelist of scalar experiment fields and typed metric
columns is copied.  In particular, ``raw_results`` and arbitrary configuration
JSON are never archived.

This is an additive operation for the dedicated engine database's ``public``
schema.  It is dry-run by default; ``--apply`` is required to connect and
commit.  The runner role needs ``SELECT`` on ``experiments`` and ``metrics``
and ``INSERT`` on ``measurement_history``.  Grant those privileges directly
to the role.  This script creates no ``SECURITY DEFINER`` function.
"""

from __future__ import annotations

import argparse
import sys
from typing import Any, cast

from apps.engine.infra.postgres import get_postgres_connection
from apps.engine.settings import ProjectSettings

TABLE_NAME = "measurement_history"

CREATE_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS public.measurement_history (
    history_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source_metric_id BIGINT NOT NULL UNIQUE,
    source_experiment_id UUID NOT NULL,
    captured_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    experiment_snapshot JSONB NOT NULL CHECK (jsonb_typeof(experiment_snapshot) = 'object'),
    metric_snapshot JSONB NOT NULL CHECK (jsonb_typeof(metric_snapshot) = 'object')
)
""".strip()

CREATE_INDEX_SQL = """
CREATE INDEX IF NOT EXISTS measurement_history_experiment_captured_idx
ON public.measurement_history (source_experiment_id, captured_at DESC)
""".strip()

EXPERIMENT_SNAPSHOT_FUNCTION_SQL = """
CREATE OR REPLACE FUNCTION public.measurement_experiment_snapshot(e public.experiments)
RETURNS JSONB
LANGUAGE SQL
STABLE
AS $$
SELECT jsonb_build_object(
    'id', e.id,
    'model_name', e.model_name,
    'gpu_type', e.gpu_type,
    'num_gpus', e.num_gpus,
    'max_system_replicas', e.max_system_replicas,
    'runtime_version', e.runtime_version,
    'dataset', e.dataset,
    'benchmark_tool', e.benchmark_tool,
    'run_date', e.run_date,
    'manifest_sha256', e.system_config ->> 'manifest_sha256',
    'campaign_recipe_sha256', e.runtime_config ->> 'campaign_recipe_sha256',
    'runtime_config_sha256', encode(sha256(convert_to(e.runtime_config::text, 'UTF8')), 'hex')
)
$$
""".strip()

METRIC_SNAPSHOT_FUNCTION_SQL = """
CREATE OR REPLACE FUNCTION public.measurement_metric_snapshot(m public.metrics)
RETURNS JSONB
LANGUAGE SQL
STABLE
AS $$
SELECT jsonb_build_object(
    'id', m.id,
    'experiment_id', m.experiment_id,
    'concurrency', m.concurrency,
    'ttft_ms', m.ttft_ms,
    'itl_ms', m.itl_ms,
    'request_latency_ms', m.request_latency_ms,
    'goodput', m.goodput,
    'requests_per_second', m.requests_per_second,
    'input_tokens_per_sec', m.input_tokens_per_sec,
    'output_tokens_per_sec', m.output_tokens_per_sec,
    'total_tokens_per_sec', m.total_tokens_per_sec,
    'successful_requests', m.successful_requests,
    'errored_requests', m.errored_requests,
    'incomplete_requests', m.incomplete_requests,
    'duration_s', m.duration_s,
    'warmup_duration_s', m.warmup_duration_s,
    'cooldown_duration_s', m.cooldown_duration_s,
    'prompt_tokens_mean', m.prompt_tokens_mean,
    'prefill_tok_s_p50', m.prefill_tok_s_p50,
    'prefill_tok_s_p95', m.prefill_tok_s_p95,
    'output_tok_s_p50', m.output_tok_s_p50,
    'output_tok_s_p95', m.output_tok_s_p95,
    'total_tok_s_p50', m.total_tok_s_p50,
    'total_tok_s_p95', m.total_tok_s_p95,
    'output_tok_s_per_user_p50', m.output_tok_s_per_user_p50,
    'output_tok_s_per_user_p95', m.output_tok_s_per_user_p95
)
$$
""".strip()

TRIGGER_FUNCTION_SQL = """
CREATE OR REPLACE FUNCTION public.archive_metric_insert() RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    -- The unique key must reject a reused metric ID, even after a restore.
    INSERT INTO public.measurement_history (
        source_metric_id,
        source_experiment_id,
        captured_at,
        experiment_snapshot,
        metric_snapshot
    )
    SELECT
        NEW.id,
        NEW.experiment_id,
        clock_timestamp(),
        public.measurement_experiment_snapshot(e),
        public.measurement_metric_snapshot(NEW)
    FROM public.experiments AS e
    WHERE e.id = NEW.experiment_id;
    RETURN NEW;
END;
$$
""".strip()

CREATE_TRIGGER_SQL = """
DROP TRIGGER IF EXISTS archive_metric_insert ON public.metrics;
CREATE TRIGGER archive_metric_insert
AFTER INSERT ON public.metrics
FOR EACH ROW EXECUTE FUNCTION public.archive_metric_insert()
""".strip()

BACKFILL_SQL = """
DO $$
BEGIN
    CREATE TEMP TABLE pg_temp.measurement_history_backfill ON COMMIT DROP AS
    SELECT
        m.id AS source_metric_id,
        m.experiment_id AS source_experiment_id,
        clock_timestamp() AS captured_at,
        public.measurement_experiment_snapshot(e) AS experiment_snapshot,
        public.measurement_metric_snapshot(m) AS metric_snapshot
    FROM public.metrics AS m
    JOIN public.experiments AS e ON e.id = m.experiment_id;

    IF EXISTS (
        SELECT 1
        FROM public.measurement_history AS h
        JOIN pg_temp.measurement_history_backfill AS b
          ON b.source_metric_id = h.source_metric_id
        WHERE h.source_experiment_id IS DISTINCT FROM b.source_experiment_id
           -- A legacy snapshot never captured a manifest, even on a pinned run.
           OR h.experiment_snapshot IS DISTINCT FROM CASE
                WHEN h.experiment_snapshot ? 'manifest_sha256' THEN b.experiment_snapshot
                ELSE b.experiment_snapshot - 'manifest_sha256'
              END
           OR h.metric_snapshot IS DISTINCT FROM b.metric_snapshot
    ) THEN
        RAISE EXCEPTION 'measurement history backfill collision detected'
            USING ERRCODE = '23505';
    END IF;

    INSERT INTO public.measurement_history (
        source_metric_id,
        source_experiment_id,
        captured_at,
        experiment_snapshot,
        metric_snapshot
    )
    SELECT
        source_metric_id,
        source_experiment_id,
        captured_at,
        experiment_snapshot,
        metric_snapshot
    FROM pg_temp.measurement_history_backfill AS b
    WHERE NOT EXISTS (
        SELECT 1 FROM public.measurement_history AS h
        WHERE h.source_metric_id = b.source_metric_id
    );
    DROP TABLE pg_temp.measurement_history_backfill;
END
$$
""".strip()

CHECK_PUBLIC_SQL = """
SELECT current_schema()
""".strip()

DDL_STATEMENTS: tuple[str, ...] = (
    CREATE_TABLE_SQL,
    CREATE_INDEX_SQL,
    EXPERIMENT_SNAPSHOT_FUNCTION_SQL,
    METRIC_SNAPSHOT_FUNCTION_SQL,
    TRIGGER_FUNCTION_SQL,
    CREATE_TRIGGER_SQL,
    BACKFILL_SQL,
)

GRANT_ADVICE = (
    "GRANT USAGE ON SCHEMA public TO <bench-runner>; "
    "GRANT SELECT ON public.experiments, public.metrics TO <bench-runner>; "
    "GRANT INSERT ON public.measurement_history TO <bench-runner>; "
    "GRANT USAGE, SELECT ON SEQUENCE public.measurement_history_history_id_seq "
    "TO <bench-runner>; "
    "GRANT EXECUTE ON FUNCTION public.archive_metric_insert(), "
    "public.measurement_experiment_snapshot(public.experiments), "
    "public.measurement_metric_snapshot(public.metrics) TO <bench-runner>;"
)


def _ensure_public(connection: Any) -> None:
    with connection.cursor() as cursor:
        cursor.execute(CHECK_PUBLIC_SQL)
        row = cursor.fetchone()
    current = row[0] if row else None
    if isinstance(current, bytes):
        current = current.decode("utf-8", "replace")
    if current != "public":
        raise ValueError(
            "measurement history requires the dedicated PostgreSQL public schema "
            f"(current schema: {current!r})"
        )


def create_measurement_history(target: Any, *, commit: bool = True) -> None:
    """Install the history table, trigger and one-time idempotent backfill."""
    if hasattr(target, "postgres_schema") and str(getattr(target, "postgres_schema", "")).strip():
        raise ValueError("measurement history does not support POSTGRES_SCHEMA")
    if hasattr(target, "postgres_dsn") or hasattr(target, "postgres_schema"):
        connection = get_postgres_connection(target)
        try:
            _ensure_public(connection)
            with connection.cursor() as cursor:
                for statement in DDL_STATEMENTS:
                    cast(Any, cursor).execute(statement)
            if commit:
                connection.commit()
            else:
                connection.rollback()
        finally:
            connection.close()
        return
    _ensure_public(target)
    with target.cursor() as cursor:
        for statement in DDL_STATEMENTS:
            cursor.execute(statement)
    if commit:
        commit_method = getattr(target, "commit", None)
        if callable(commit_method):
            commit_method()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="affiche le DDL sans connexion")
    mode.add_argument("--apply", action="store_true", help="exécute réellement le DDL")
    args = parser.parse_args(argv)
    if not args.apply:
        for statement in DDL_STATEMENTS:
            print(statement)
            print()
        print(GRANT_ADVICE)
        return 0
    try:
        create_measurement_history(ProjectSettings())
    except (ValueError, RuntimeError) as error:
        print(f"{TABLE_NAME}: {error}", file=sys.stderr)
        return 1
    print(f"table {TABLE_NAME} prête")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
