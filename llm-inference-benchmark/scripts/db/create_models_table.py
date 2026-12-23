#!/usr/bin/env python3
"""Crée la table ``models``, miroir du catalogue ``data/models/models.json``."""

from __future__ import annotations

import argparse
import sys
from typing import Any

from apps.engine.infra.postgres import get_postgres_connection
from apps.engine.settings import ProjectSettings

TABLE_NAME = "models"


class ModelsSchemaError(ValueError):
    """La table existante ne protège pas la clé ``models.key``."""


CREATE_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS models (
    key TEXT PRIMARY KEY,
    company TEXT,
    name TEXT,
    hf_id TEXT,
    revision TEXT,
    license TEXT,
    layout TEXT,
    context_tokens BIGINT,
    total_b DOUBLE PRECISION,
    active_b DOUBLE PRECISION,
    family_total_b DOUBLE PRECISION,
    family_active_b DOUBLE PRECISION,
    baseline_tp INTEGER,
    headline JSONB,
    recommended JSONB,
    evidence_status TEXT,
    parameter_count_note TEXT,
    config_projection JSONB,
    variants JSONB,
    engine_reviews JSONB,
    readme_md TEXT,
    additional_readmes JSONB,
    raw JSONB,
    as_of DATE,
    schema_version INTEGER,
    atlas_commit TEXT
)
""".strip()

ADDITIVE_COLUMN_SQL: tuple[str, ...] = (
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS company TEXT",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS name TEXT",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS hf_id TEXT",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS revision TEXT",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS license TEXT",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS layout TEXT",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS context_tokens BIGINT",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS total_b DOUBLE PRECISION",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS active_b DOUBLE PRECISION",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS family_total_b DOUBLE PRECISION",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS family_active_b DOUBLE PRECISION",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS baseline_tp INTEGER",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS headline JSONB",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS recommended JSONB",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS evidence_status TEXT",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS parameter_count_note TEXT",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS config_projection JSONB",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS variants JSONB",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS engine_reviews JSONB",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS readme_md TEXT",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS additional_readmes JSONB",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS raw JSONB",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS as_of DATE",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS schema_version INTEGER",
    "ALTER TABLE models ADD COLUMN IF NOT EXISTS atlas_commit TEXT",
)

REQUIRED_COLUMNS: dict[str, str] = {
    "key": "text",
    "company": "text",
    "name": "text",
    "hf_id": "text",
    "revision": "text",
    "license": "text",
    "layout": "text",
    "context_tokens": "bigint",
    "total_b": "double precision",
    "active_b": "double precision",
    "family_total_b": "double precision",
    "family_active_b": "double precision",
    "baseline_tp": "integer",
    "headline": "jsonb",
    "recommended": "jsonb",
    "evidence_status": "text",
    "parameter_count_note": "text",
    "config_projection": "jsonb",
    "variants": "jsonb",
    "engine_reviews": "jsonb",
    "readme_md": "text",
    "additional_readmes": "jsonb",
    "raw": "jsonb",
    "as_of": "date",
    "schema_version": "integer",
    "atlas_commit": "text",
}

DDL_STATEMENTS: tuple[str, ...] = (CREATE_TABLE_SQL, *ADDITIVE_COLUMN_SQL)

STATEMENTS = DDL_STATEMENTS


def ddl_statements() -> tuple[str, ...]:
    return DDL_STATEMENTS


def _looks_like_settings(target: Any) -> bool:
    return hasattr(target, "postgres_dsn") or hasattr(target, "postgres_schema")


def _execute_statements(target: Any, statements: tuple[str, ...], *, commit: bool = True) -> None:
    cursor_factory = getattr(target, "cursor", None)
    if callable(cursor_factory):
        with cursor_factory() as cursor:
            for statement in statements:
                cursor.execute(statement)
        if commit:
            commit_method = getattr(target, "commit", None)
            if callable(commit_method):
                commit_method()
        return
    for statement in statements:
        target.execute(statement)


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


def _key_indexes(
    cursor: Any,
) -> list[tuple[tuple[str, ...], bool, bool, bool, bool, bool, bool, int, int]]:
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
               i.indimmediate AS is_immediate,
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
            bool(row[6]),
            int(row[7]),
            int(row[8]),
        )
        for row in cursor.fetchall() or []
    ]


def validate_models_schema(connection: Any) -> None:
    """Refuse une table sans clé ``key`` protégée par un index utilisable.

    La validation est strictement en lecture : elle ne commit ni ne libère la
    transaction de l'appelant.
    """
    cursor = connection.cursor()
    columns = _columns(cursor)
    problems: list[str] = []
    for name, expected_type in REQUIRED_COLUMNS.items():
        if name not in columns:
            problems.append(f"colonne {name} absente")
            continue
        nullable, data_type = columns[name]
        if data_type != expected_type:
            problems.append(f"{name} doit être {expected_type}, trouvé {data_type}")
        if name == "key" and nullable:
            problems.append("key doit être NOT NULL")
    usable_unique = any(
        index_columns == ("key",)
        and is_unique
        and is_valid
        and is_ready
        and is_immediate
        and not is_partial
        and not has_expressions
        and key_columns == 1
        and total_columns == 1
        for (
            index_columns,
            is_unique,
            is_valid,
            is_ready,
            is_immediate,
            is_partial,
            has_expressions,
            key_columns,
            total_columns,
        ) in _key_indexes(cursor)
    )
    if not usable_unique:
        problems.append("index UNIQUE valide et prêt sur (key) absent")
    if problems:
        raise ModelsSchemaError("; ".join(problems))


def create_models_table(target: Any, *, commit: bool = True) -> None:
    if _looks_like_settings(target):
        connection = get_postgres_connection(target)
        try:
            _execute_statements(connection, DDL_STATEMENTS, commit=False)
            validate_models_schema(connection)
            if commit:
                connection.commit()
            else:
                connection.rollback()
        finally:
            connection.close()
        return
    _execute_statements(target, DDL_STATEMENTS, commit=False)
    validate_models_schema(target)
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
        return 0
    try:
        create_models_table(ProjectSettings())
    except ModelsSchemaError as error:
        print(f"models: {error}", file=sys.stderr)
        return 1
    print(f"table {TABLE_NAME} prête")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
