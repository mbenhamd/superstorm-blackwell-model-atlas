#!/usr/bin/env python3
"""Crée la table ``experiments`` du corpus de benchmark, de façon idempotente.

Le DDL est volontairement portable : aucune base, aucun schéma ni aucun rôle
n'est supposé. Le script refuse toute connexion sans ``POSTGRES_DSN`` explicite
et n'écrit rien par défaut ; ``--apply`` est requis pour exécuter le DDL.
"""

from __future__ import annotations

import argparse
import re
import sys
from typing import Any

from apps.engine.constants import GENERATION_CAPABILITY
from apps.engine.infra.postgres import (
    UnsupportedMetricsSchema,
    get_postgres_connection,
    require_typed_metrics,
    require_v7_metrics,
)
from apps.engine.settings import ProjectSettings

TABLE_NAME = "experiments"

ADD_CAPABILITY_COLUMN_SQL = (
    "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS capability TEXT NOT NULL DEFAULT "
    f"'{GENERATION_CAPABILITY}'"
)

REQUIRED_NOT_NULL: tuple[str, ...] = (
    "id",
    "model_name",
    "gpu_type",
    "num_gpus",
    "max_system_replicas",
    "runtime_version",
    "dataset",
    "runtime_config",
    "benchmark_tool",
    "run_date",
    "system_config",
    "dataset_config",
    "created_at",
    "updated_at",
)

REQUIRED_TYPES: dict[str, str] = {
    "id": "uuid",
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
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone",
}

REQUIRED_CHECKS: tuple[tuple[str, str], ...] = (
    ("num_gpus", "num_gpus > 0"),
    ("max_system_replicas", "max_system_replicas > 0"),
    ("runtime_config", "jsonb_typeof(runtime_config) = 'object'"),
    ("system_config", "jsonb_typeof(system_config) = 'object'"),
    ("dataset_config", "jsonb_typeof(dataset_config) = 'object'"),
)

IDENTITY_COLUMNS: tuple[str, ...] = (
    "model_name",
    "gpu_type",
    "num_gpus",
    "max_system_replicas",
    "runtime_version",
    "dataset",
    "runtime_config",
)


class ExperimentsSchemaError(ValueError):
    """La table existante ne peut pas être rendue conforme sans migration."""


CREATE_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS experiments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    model_name TEXT NOT NULL,
    gpu_type TEXT NOT NULL,
    num_gpus INTEGER NOT NULL CHECK (num_gpus > 0),
    max_system_replicas INTEGER NOT NULL CHECK (max_system_replicas > 0),
    runtime_version TEXT NOT NULL,
    dataset TEXT NOT NULL,
    runtime_config JSONB NOT NULL CHECK (jsonb_typeof(runtime_config) = 'object'),
    benchmark_tool TEXT NOT NULL,
    run_date DATE NOT NULL,
    system_config JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(system_config) = 'object'),
    dataset_config JSONB NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(dataset_config) = 'object'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)
""".strip()

ADDITIVE_COLUMN_SQL: tuple[str, ...] = (
    "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS id UUID DEFAULT gen_random_uuid()",
    "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS model_name TEXT",
    "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS gpu_type TEXT",
    "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS num_gpus INTEGER",
    "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS max_system_replicas INTEGER",
    "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS runtime_version TEXT",
    "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS dataset TEXT",
    "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS runtime_config JSONB",
    "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS benchmark_tool TEXT",
    "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS run_date DATE",
    "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS system_config JSONB DEFAULT '{}'::jsonb",
    "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS dataset_config JSONB DEFAULT '{}'::jsonb",
    "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW()",
    "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()",
)

BUMP_FUNCTION_SQL = """
CREATE OR REPLACE FUNCTION bench_bump_updated_at() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$
""".strip()

TRIGGER_SQL = """
DROP TRIGGER IF EXISTS experiments_bump_updated_at ON experiments;
CREATE TRIGGER experiments_bump_updated_at
BEFORE UPDATE ON experiments
FOR EACH ROW EXECUTE FUNCTION bench_bump_updated_at()
""".strip()

CREATE_IDENTITY_INDEX_SQL = """
CREATE UNIQUE INDEX IF NOT EXISTS experiments_seven_axis_key
ON experiments (
    model_name,
    gpu_type,
    num_gpus,
    max_system_replicas,
    runtime_version,
    dataset,
    runtime_config
)
""".strip()

CREATE_LOOKUP_INDEX_SQL = """
CREATE INDEX IF NOT EXISTS experiments_model_dataset_date_idx
ON experiments (model_name, dataset, run_date DESC)
""".strip()

DDL_STATEMENTS: tuple[str, ...] = (
    CREATE_TABLE_SQL,
    *ADDITIVE_COLUMN_SQL,
    BUMP_FUNCTION_SQL,
    TRIGGER_SQL,
    CREATE_IDENTITY_INDEX_SQL,
    CREATE_LOOKUP_INDEX_SQL,
)

STATEMENTS = DDL_STATEMENTS

V7_CREATE_TABLE_SQL = f"""
CREATE TABLE IF NOT EXISTS experiments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    model_name TEXT NOT NULL,
    gpu_type TEXT NOT NULL,
    num_gpus INTEGER NOT NULL,
    max_system_replicas INTEGER NOT NULL,
    runtime_version TEXT NOT NULL,
    dataset TEXT NOT NULL,
    capability TEXT NOT NULL DEFAULT '{GENERATION_CAPABILITY}',
    runtime_config JSONB NOT NULL,
    benchmark_tool TEXT NOT NULL,
    run_date DATE NOT NULL,
    system_config JSONB NOT NULL,
    dataset_config JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (model_name, gpu_type, num_gpus, max_system_replicas,
            runtime_version, dataset, runtime_config)
)
""".strip()

V7_BUMP_FUNCTION_SQL = """
CREATE OR REPLACE FUNCTION bump_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$
""".strip()

V7_TRIGGER_SQL = """
DROP TRIGGER IF EXISTS experiments_bump_updated_at ON experiments;
CREATE TRIGGER experiments_bump_updated_at
    BEFORE UPDATE ON experiments
    FOR EACH ROW EXECUTE FUNCTION bump_updated_at()
""".strip()


def v7_ddl_statements() -> tuple[str, ...]:
    return (
        V7_CREATE_TABLE_SQL,
        "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS runtime_config JSONB",
        "ALTER TABLE experiments ADD COLUMN IF NOT EXISTS run_date DATE",
        ADD_CAPABILITY_COLUMN_SQL,
        V7_BUMP_FUNCTION_SQL,
        V7_TRIGGER_SQL,
    )


def ddl_statements() -> tuple[str, ...]:
    """Renvoie la suite ordonnée et idempotente des statements DDL."""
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


def create_experiments_table(target: Any, *, commit: bool = True) -> None:
    """Applique le DDL à une connexion, un curseur ou une configuration."""
    if _looks_like_settings(target):
        with get_postgres_connection(target) as connection:
            _execute_statements(connection, DDL_STATEMENTS, commit=commit)
        return
    _execute_statements(target, DDL_STATEMENTS, commit=commit)


def create_experiments_table_v7(target: Any, *, commit: bool = True) -> None:
    """Apply capability-based v7 DDL without the typed-layout guard.

    ``commit`` controls raw connection targets; settings targets are always
    closed by their connection context after the requested commit/rollback.
    """
    statements = v7_ddl_statements()
    if _looks_like_settings(target):
        with get_postgres_connection(target) as connection:
            _execute_statements(
                connection, statements, commit=False, enforce_typed=False, enforce_v7=True
            )
            if not commit:
                connection.rollback()
        return
    _execute_statements(target, statements, commit=commit, enforce_typed=False, enforce_v7=True)


def _unique_indexes(cursor: Any) -> set[tuple[str, ...]]:
    cursor.execute(
        """
        SELECT array_agg(a.attname ORDER BY key.ord) AS columns
        FROM pg_index i
        JOIN pg_class t ON t.oid = i.indrelid
        JOIN LATERAL unnest(i.indkey::smallint[]) WITH ORDINALITY
             AS key(attnum, ord) ON TRUE
        JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = key.attnum
        WHERE t.relname = %s
          AND t.relnamespace = current_schema()::regnamespace
          AND i.indisunique
          AND i.indisvalid
          AND i.indisready
          AND i.indpred IS NULL
          AND i.indexprs IS NULL
          AND key.ord <= i.indnkeyatts
        GROUP BY i.indexrelid
        """,
        (TABLE_NAME,),
    )
    return {tuple(str(name) for name in row[0]) for row in cursor.fetchall() or []}


def _strip_outer_parentheses(text: str) -> str:
    """Retire uniquement les parenthèses qui englobent toute l'expression."""
    while text.startswith("(") and text.endswith(")"):
        depth = 0
        enclosed = True
        for index, character in enumerate(text):
            if character == "(":
                depth += 1
            elif character == ")":
                depth -= 1
                if depth == 0 and index != len(text) - 1:
                    enclosed = False
                    break
        if not enclosed:
            break
        text = text[1:-1].strip()
    return text


def _normalize_check(definition: str) -> str:
    text = definition.strip()
    if text.upper().startswith("CHECK"):
        text = text[5:].strip()
    text = _strip_outer_parentheses(text)
    text = re.sub(r"::(?:text|character varying|bpchar)", "", text)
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


def validate_experiments_schema(connection: Any) -> None:
    """Refuse une table existante qui n'a pas les garanties du corpus.

    Les colonnes nullables sans valeur sont signalées, jamais remplies
    d'office. Les colonnes nullables sans aucun NULL sont verrouillées, puis
    les contraintes de domaine et l'unicité à sept axes sont vérifiées.
    """
    cursor = connection.cursor()
    cursor.execute(
        """
        SELECT column_name, is_nullable, column_default, data_type
        FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = %s
        """,
        (TABLE_NAME,),
    )
    columns: dict[str, tuple[str, str, str]] = {}
    for row in cursor.fetchall() or []:
        default = "" if len(row) < 3 or row[2] is None else str(row[2])
        data_type = "" if len(row) < 4 or row[3] is None else str(row[3])
        columns[str(row[0])] = (str(row[1]), default, data_type)
    problems: list[str] = []
    missing = [name for name in REQUIRED_NOT_NULL if name not in columns]
    if missing:
        problems.append("colonnes absentes : " + ", ".join(missing))
    for name, expected_type in REQUIRED_TYPES.items():
        if name in columns and columns[name][2] != expected_type:
            problems.append(f"{name} doit être {expected_type}, trouvé {columns[name][2]}")
    id_default = columns.get("id", ("", "", ""))[1].strip().lower()
    if id_default.startswith("public."):
        id_default = id_default[len("public.") :].strip()
    if id_default != "gen_random_uuid()":
        problems.append("id sans défaut gen_random_uuid() exact ; migration explicite requise")
    nullable = [name for name in REQUIRED_NOT_NULL if columns.get(name, ("", "", ""))[0] == "YES"]
    for name in nullable:
        cursor.execute(f'SELECT count(*) FROM {TABLE_NAME} WHERE "{name}" IS NULL')
        null_count = int(cursor.fetchone()[0])
        if null_count:
            problems.append(f"{name} : {null_count} valeur(s) NULL à migrer")
        else:
            cursor.execute(f'ALTER TABLE {TABLE_NAME} ALTER COLUMN "{name}" SET NOT NULL')
    for name, expression in REQUIRED_CHECKS:
        if name not in columns:
            continue
        cursor.execute(f"SELECT count(*) FROM {TABLE_NAME} WHERE NOT ({expression})")
        invalid_count = int(cursor.fetchone()[0])
        if invalid_count:
            problems.append(f"{expression} : {invalid_count} ligne(s) invalide(s)")
    declared = _declared_checks(cursor)
    for _name, expression in REQUIRED_CHECKS:
        if _normalize_check(f"CHECK ({expression})") not in declared:
            problems.append(f"contrainte de domaine absente : {expression}")
    unique = _unique_indexes(cursor)
    if ("id",) not in unique:
        problems.append("clé primaire ou UNIQUE sur id absente")
    if IDENTITY_COLUMNS not in unique:
        problems.append("index UNIQUE à sept axes absent")
    if problems:
        raise ExperimentsSchemaError("; ".join(problems))
    commit = getattr(connection, "commit", None)
    if callable(commit):
        commit()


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
            print(statement)
            print()
        return 0
    settings = ProjectSettings()
    try:
        with get_postgres_connection(settings) as connection:
            if use_v7:
                create_experiments_table_v7(connection, commit=False)
            else:
                create_experiments_table(connection, commit=False)
                validate_experiments_schema(connection)
    except (ExperimentsSchemaError, UnsupportedMetricsSchema) as error:
        print(f"table {TABLE_NAME} non conforme : {error}", file=sys.stderr)
        return 1
    print(f"table {TABLE_NAME} prête")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
