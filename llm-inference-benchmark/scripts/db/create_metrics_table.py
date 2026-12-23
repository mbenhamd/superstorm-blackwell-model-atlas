#!/usr/bin/env python3
"""Crée la table ``metrics`` (un niveau par expérience et concurrence).

Les colonnes suivent le contrat PostgreSQL du benchmark. Le script est
idempotent, n'écrit rien sans ``--apply`` et n'effectue aucune migration
destructive.
"""

from __future__ import annotations

import argparse
import re
import sys
from typing import Any

from psycopg.sql import SQL, Identifier

from apps.engine.infra.postgres import (
    UnsupportedMetricsSchema,
    get_postgres_connection,
    require_typed_metrics,
    require_v7_metrics,
)
from apps.engine.settings import ProjectSettings

TABLE_NAME = "metrics"
EXPERIMENTS_TABLE = "experiments"


class MetricsSchemaError(ValueError):
    """La table existante ne peut pas être rendue conforme sans migration."""


CREATE_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS metrics (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    experiment_id UUID NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
    concurrency INTEGER NOT NULL CHECK (concurrency > 0),
    ttft_ms JSONB NOT NULL,
    itl_ms JSONB NOT NULL,
    request_latency_ms JSONB NOT NULL,
    goodput DOUBLE PRECISION CHECK (goodput >= 0),
    requests_per_second DOUBLE PRECISION NOT NULL CHECK (requests_per_second >= 0),
    input_tokens_per_sec DOUBLE PRECISION NOT NULL CHECK (input_tokens_per_sec >= 0),
    output_tokens_per_sec DOUBLE PRECISION NOT NULL CHECK (output_tokens_per_sec >= 0),
    total_tokens_per_sec DOUBLE PRECISION NOT NULL CHECK (total_tokens_per_sec >= 0),
    successful_requests INTEGER NOT NULL CHECK (successful_requests >= 0),
    errored_requests INTEGER NOT NULL CHECK (errored_requests >= 0),
    incomplete_requests INTEGER NOT NULL CHECK (incomplete_requests >= 0),
    duration_s DOUBLE PRECISION NOT NULL CHECK (duration_s > 0),
    warmup_duration_s DOUBLE PRECISION CHECK (warmup_duration_s >= 0),
    cooldown_duration_s DOUBLE PRECISION CHECK (cooldown_duration_s >= 0),
    raw_results JSONB,
    prompt_tokens_mean DOUBLE PRECISION,
    prefill_tok_s_p50 DOUBLE PRECISION,
    prefill_tok_s_p95 DOUBLE PRECISION,
    output_tok_s_p50 DOUBLE PRECISION,
    output_tok_s_p95 DOUBLE PRECISION,
    total_tok_s_p50 DOUBLE PRECISION,
    total_tok_s_p95 DOUBLE PRECISION,
    output_tok_s_per_user_p50 DOUBLE PRECISION,
    output_tok_s_per_user_p95 DOUBLE PRECISION
)
""".strip()

ADDITIVE_COLUMN_SQL: tuple[str, ...] = (
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS experiment_id UUID",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS concurrency INTEGER",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS ttft_ms JSONB",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS itl_ms JSONB",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS request_latency_ms JSONB",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS goodput DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS requests_per_second DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS input_tokens_per_sec DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS output_tokens_per_sec DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS total_tokens_per_sec DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS successful_requests INTEGER",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS errored_requests INTEGER",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS incomplete_requests INTEGER",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS duration_s DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS warmup_duration_s DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS cooldown_duration_s DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS raw_results JSONB",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS prompt_tokens_mean DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS prefill_tok_s_p50 DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS prefill_tok_s_p95 DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS output_tok_s_p50 DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS output_tok_s_p95 DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS total_tok_s_p50 DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS total_tok_s_p95 DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS output_tok_s_per_user_p50 DOUBLE PRECISION",
    "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS output_tok_s_per_user_p95 DOUBLE PRECISION",
)

CREATE_UNIQUE_INDEX_SQL = """
CREATE UNIQUE INDEX IF NOT EXISTS metrics_experiment_concurrency_key
ON metrics (experiment_id, concurrency)
""".strip()

DDL_STATEMENTS: tuple[str, ...] = (
    CREATE_TABLE_SQL,
    *ADDITIVE_COLUMN_SQL,
    CREATE_UNIQUE_INDEX_SQL,
)

STATEMENTS = DDL_STATEMENTS

V7_CREATE_TABLE_PREFIX = """
CREATE TABLE IF NOT EXISTS metrics (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    experiment_id UUID NOT NULL REFERENCES experiments(id),
    concurrency INTEGER NOT NULL,
    request_latency_ms JSONB NOT NULL,
    requests_per_second REAL NOT NULL,
    input_tokens_per_sec REAL NOT NULL,
    successful_requests INTEGER NOT NULL,
    errored_requests INTEGER NOT NULL,
    incomplete_requests INTEGER NOT NULL,
    duration_s REAL NOT NULL,
    warmup_duration_s REAL NOT NULL,
    cooldown_duration_s REAL NOT NULL,
    raw_results JSONB,
    generation_metrics JSONB,
    UNIQUE (experiment_id, concurrency),
""".strip()


def v7_create_table_sql() -> Any:
    """Build v7 DDL with the canonical engine payload check."""
    from apps.engine.constants import GENERATION_METRICS_PRESENT_CONSTRAINT
    from apps.engine.infra.postgres import generation_payload_check_expression

    return SQL("{} CONSTRAINT {} CHECK ({})\n)\n").format(
        SQL(V7_CREATE_TABLE_PREFIX),
        Identifier(GENERATION_METRICS_PRESENT_CONSTRAINT),
        generation_payload_check_expression(),
    )


def v7_ddl_statements() -> tuple[Any, ...]:
    return (
        v7_create_table_sql(),
        "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS generation_metrics JSONB",
    )


def _display_statement(statement: Any) -> str:
    as_string = getattr(statement, "as_string", None)
    return as_string(None) if callable(as_string) else str(statement)


REQUIRED_COLUMNS: dict[str, str] = {
    "id": "bigint",
    "experiment_id": "uuid",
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
    "raw_results": "jsonb",
    "prompt_tokens_mean": "double precision",
    "prefill_tok_s_p50": "double precision",
    "prefill_tok_s_p95": "double precision",
    "output_tok_s_p50": "double precision",
    "output_tok_s_p95": "double precision",
    "total_tok_s_p50": "double precision",
    "total_tok_s_p95": "double precision",
    "output_tok_s_per_user_p50": "double precision",
    "output_tok_s_per_user_p95": "double precision",
}

NULLABLE_COLUMNS = frozenset(
    {
        "goodput",
        "warmup_duration_s",
        "cooldown_duration_s",
        "raw_results",
        "prompt_tokens_mean",
        "prefill_tok_s_p50",
        "prefill_tok_s_p95",
        "output_tok_s_p50",
        "output_tok_s_p95",
        "total_tok_s_p50",
        "total_tok_s_p95",
        "output_tok_s_per_user_p50",
        "output_tok_s_per_user_p95",
    }
)
REQUIRED_NOT_NULL = tuple(name for name in REQUIRED_COLUMNS if name not in NULLABLE_COLUMNS)
REQUIRED_CHECKS: tuple[tuple[str, str], ...] = (
    ("concurrency", "concurrency > 0"),
    ("goodput", "goodput >= 0"),
    ("requests_per_second", "requests_per_second >= 0"),
    ("input_tokens_per_sec", "input_tokens_per_sec >= 0"),
    ("output_tokens_per_sec", "output_tokens_per_sec >= 0"),
    ("total_tokens_per_sec", "total_tokens_per_sec >= 0"),
    ("successful_requests", "successful_requests >= 0"),
    ("errored_requests", "errored_requests >= 0"),
    ("incomplete_requests", "incomplete_requests >= 0"),
    ("duration_s", "duration_s > 0"),
    ("warmup_duration_s", "warmup_duration_s >= 0"),
    ("cooldown_duration_s", "cooldown_duration_s >= 0"),
)


def ddl_statements() -> tuple[str, ...]:
    return DDL_STATEMENTS


def _looks_like_settings(target: Any) -> bool:
    return hasattr(target, "postgres_dsn") or hasattr(target, "postgres_schema")


def _execute_statements(
    target: Any,
    statements: tuple[Any, ...],
    *,
    commit: bool = True,
    enforce_typed: bool = True,
    enforce_v7: bool = False,
) -> None:
    cursor_factory = getattr(target, "cursor", None)
    if callable(cursor_factory):
        with cursor_factory() as cursor:
            if enforce_typed:
                require_typed_metrics(cursor)
            if enforce_v7:
                require_v7_metrics(cursor)
            for statement in statements:
                cursor.execute(statement)
        if commit:
            commit_method = getattr(target, "commit", None)
            if callable(commit_method):
                commit_method()
        return
    if enforce_typed:
        require_typed_metrics(target)
    if enforce_v7:
        require_v7_metrics(target)
    for statement in statements:
        target.execute(statement)


def _normalize_check(definition: str) -> str:
    text = definition.strip()
    if text.upper().startswith("CHECK"):
        text = text[5:].strip()
    while text.startswith("(") and text.endswith(")"):
        text = text[1:-1].strip()
    text = re.sub(
        r"::(?:double precision|integer|bigint|numeric|real|smallint|text|"
        r"character varying|bpchar)",
        "",
        text,
    )
    return " ".join(text.split())


def _declared_checks(cursor: Any) -> set[str]:
    cursor.execute(
        """
        SELECT pg_get_constraintdef(oid, true)
        FROM pg_constraint
        WHERE conrelid = %s::regclass AND contype = 'c'
        """,
        (TABLE_NAME,),
    )
    return {_normalize_check(str(row[0])) for row in cursor.fetchall() or []}


def _columns(cursor: Any) -> dict[str, tuple[bool, str]]:
    cursor.execute(
        """
        SELECT column_name, is_nullable, data_type
        FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = %s
        """,
        (TABLE_NAME,),
    )
    return {str(row[0]): (str(row[1]) == "YES", str(row[2])) for row in cursor.fetchall() or []}


def _unique_indexes(
    cursor: Any,
) -> list[tuple[tuple[str, ...], bool, bool, bool, bool, bool, int, int]]:
    cursor.execute(
        """
        SELECT ARRAY(
                   SELECT a.attname
                   FROM unnest(i.indkey) WITH ORDINALITY AS key(attnum, ord)
                   JOIN pg_attribute a
                     ON a.attrelid = i.indrelid AND a.attnum = key.attnum
                   WHERE key.ord <= i.indnkeyatts
                   ORDER BY key.ord
               ) AS columns,
               i.indisunique AS is_unique,
               i.indisvalid AS is_valid,
               i.indisready AS is_ready,
               i.indpred IS NOT NULL AS is_partial,
               i.indexprs IS NOT NULL AS has_expressions,
               i.indnkeyatts AS key_columns,
               i.indnatts AS total_columns
        FROM pg_index i
        WHERE i.indrelid = %s::regclass
        """,
        (TABLE_NAME,),
    )
    return [
        (
            tuple(str(column) for column in row[0] or ()),
            bool(row[1]),
            bool(row[2]),
            bool(row[3]),
            bool(row[4]),
            bool(row[5]),
            int(row[6]),
            int(row[7]),
        )
        for row in cursor.fetchall() or []
    ]


def _foreign_keys(cursor: Any) -> list[tuple[tuple[str, ...], tuple[str, ...], str, bool]]:
    """Décrit les FK par colonnes et action, sans dépendre d'un texte qualifié."""
    cursor.execute(
        """
        SELECT ARRAY(
                   SELECT a.attname
                   FROM unnest(con.conkey) WITH ORDINALITY AS key(attnum, ord)
                   JOIN pg_attribute a
                     ON a.attrelid = con.conrelid AND a.attnum = key.attnum
                   ORDER BY key.ord
               ) AS local_columns,
               ARRAY(
                   SELECT a.attname
                   FROM unnest(con.confkey) WITH ORDINALITY AS key(attnum, ord)
                   JOIN pg_attribute a
                     ON a.attrelid = con.confrelid AND a.attnum = key.attnum
                   ORDER BY key.ord
               ) AS remote_columns,
               con.confdeltype::text AS delete_action,
               con.confrelid = to_regclass(%s) AS references_expected
        FROM pg_constraint con
        WHERE con.conrelid = %s::regclass AND con.contype = 'f'
        """,
        (EXPERIMENTS_TABLE, TABLE_NAME),
    )
    return [
        (
            tuple(str(column) for column in row[0] or ()),
            tuple(str(column) for column in row[1] or ()),
            str(row[2]),
            bool(row[3]),
        )
        for row in cursor.fetchall() or []
    ]


def validate_metrics_schema(connection: Any) -> None:
    """Refuse une table sans FK vers experiments ni avec orphelins.

    La validation est strictement en lecture : elle ne commit ni ne libère la
    transaction de l'appelant. Le propriétaire de la transaction décide du
    commit, y compris quand ``create_metrics_table(commit=False)`` est utilisé.
    """
    cursor = connection.cursor()
    problems: list[str] = []
    columns = _columns(cursor)
    missing = sorted(set(REQUIRED_COLUMNS) - set(columns))
    if missing:
        problems.append(f"colonnes absentes : {', '.join(missing)}")
    for name, expected_type in REQUIRED_COLUMNS.items():
        if name in columns and columns[name][1] != expected_type:
            problems.append(f"{name} doit être {expected_type}, trouvé {columns[name][1]}")
    nullable_required = [name for name in REQUIRED_NOT_NULL if name in columns and columns[name][0]]
    if nullable_required:
        problems.append(
            "colonnes obligatoires nullables à migrer (SET NOT NULL) : "
            + ", ".join(nullable_required)
        )
    usable_unique = any(
        index_columns == ("experiment_id", "concurrency")
        and is_unique
        and is_valid
        and is_ready
        and not is_partial
        and not has_expressions
        and key_columns == 2
        and total_columns == 2
        for (
            index_columns,
            is_unique,
            is_valid,
            is_ready,
            is_partial,
            has_expressions,
            key_columns,
            total_columns,
        ) in _unique_indexes(cursor)
    )
    if not usable_unique:
        problems.append("index UNIQUE valide et prêt sur (experiment_id, concurrency) absent")
    declared_checks = _declared_checks(cursor)
    for name, expression in REQUIRED_CHECKS:
        if name not in columns:
            continue
        if _normalize_check(f"CHECK ({expression})") not in declared_checks:
            problems.append(f"contrainte de domaine absente : {expression}")
    expected = (
        ("experiment_id",),
        ("id",),
        "c",
        True,
    )
    if expected not in _foreign_keys(cursor):
        problems.append("clé étrangère experiment_id -> experiments(id) ON DELETE CASCADE absente")
    cursor.execute(
        """
        SELECT count(*)
        FROM metrics m
        LEFT JOIN experiments e ON e.id = m.experiment_id
        WHERE e.id IS NULL
        """
    )
    orphans = int(cursor.fetchone()[0])
    if orphans:
        problems.append(f"{orphans} métrique(s) orpheline(s) à migrer")
    if problems:
        raise MetricsSchemaError("; ".join(problems))


def create_metrics_table(target: Any, *, commit: bool = True) -> None:
    if _looks_like_settings(target):
        connection = get_postgres_connection(target)
        try:
            _execute_statements(connection, DDL_STATEMENTS, commit=False)
            validate_metrics_schema(connection)
            if commit:
                connection.commit()
            else:
                connection.rollback()
        finally:
            connection.close()
        return
    _execute_statements(target, DDL_STATEMENTS, commit=False)
    validate_metrics_schema(target)
    if commit:
        commit_method = getattr(target, "commit", None)
        if callable(commit_method):
            commit_method()


def create_metrics_table_v7(target: Any, *, commit: bool = True) -> None:
    """Apply v7 DDL without typed-layout detection.

    Raw connections remain open and uncommitted when ``commit=False``;
    settings targets are committed or rolled back before being closed.
    """
    statements = v7_ddl_statements()
    if _looks_like_settings(target):
        connection = get_postgres_connection(target)
        try:
            _execute_statements(
                connection, statements, commit=False, enforce_typed=False, enforce_v7=True
            )
            if commit:
                connection.commit()
            else:
                connection.rollback()
        finally:
            connection.close()
        return
    _execute_statements(target, statements, commit=False, enforce_typed=False, enforce_v7=True)
    if commit:
        commit_method = getattr(target, "commit", None)
        if callable(commit_method):
            commit_method()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="affiche le DDL sans connexion")
    mode.add_argument("--apply", action="store_true", help="exécute réellement le DDL")
    layout = parser.add_mutually_exclusive_group()
    layout.add_argument(
        "--v7", action="store_true", help="compatibilité : utilise le schéma capability-based v7"
    )
    layout.add_argument(
        "--typed", action="store_true", help="utilise explicitement l'ancien schéma typé"
    )
    args = parser.parse_args(argv)
    use_typed = args.typed
    use_v7 = args.v7 or not use_typed
    statements = DDL_STATEMENTS if use_typed else v7_ddl_statements()
    if not args.apply:
        for statement in statements:
            print(_display_statement(statement))
            print()
        return 0
    try:
        settings = ProjectSettings()
        if use_v7:
            create_metrics_table_v7(settings)
            print("For existing tables, check scripts.db.migrate_metrics_capability before use.")
        else:
            create_metrics_table(settings)
    except (MetricsSchemaError, UnsupportedMetricsSchema) as error:
        print(f"metrics: {error}", file=sys.stderr)
        return 1
    print(f"table {TABLE_NAME} prête")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
