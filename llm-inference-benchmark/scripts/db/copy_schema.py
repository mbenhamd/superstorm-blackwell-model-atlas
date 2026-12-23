#!/usr/bin/env python3
"""Copie la structure des tables de résultats vers une autre base.

La copie est strictement structurelle : colonnes, types, valeurs par défaut,
clés primaires et contraintes d'unicité. Aucune ligne, aucun index métier et
aucune donnée privée ne sont copiés. Le script est en lecture seule sur la
source, en dry-run par défaut sur la destination et n'ouvre aucune connexion
sans DSN explicite.
"""

from __future__ import annotations

import argparse
import os
import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import psycopg
from psycopg import sql
from psycopg.rows import dict_row

TABLES: tuple[str, ...] = ("experiments", "models", "metrics")


class SchemaCopyError(ValueError):
    """La structure source est absente ou incompatible."""


@dataclass(frozen=True)
class ColumnDefinition:
    name: str
    data_type: str
    udt_name: str = ""
    nullable: bool = True
    default: str | None = None
    character_maximum_length: int | None = None
    numeric_precision: int | None = None
    numeric_scale: int | None = None
    is_identity: bool = False
    identity_generation: str | None = None


@dataclass(frozen=True)
class ConstraintDefinition:
    name: str
    primary: bool
    columns: tuple[str, ...]
    nulls_not_distinct: bool = False


def sql_type(column: ColumnDefinition) -> str:
    """Traduit une ligne ``information_schema.columns`` en type SQL portable."""
    data_type = column.data_type.lower()
    if data_type == "array":
        return f"{column.udt_name.lstrip('_')}[]"
    if data_type == "character varying":
        length = column.character_maximum_length
        return f"varchar({length})" if length else "varchar"
    if data_type == "numeric" and column.numeric_precision is not None:
        scale = column.numeric_scale or 0
        return f"numeric({column.numeric_precision},{scale})"
    mapping = {
        "bigint": "bigint",
        "boolean": "boolean",
        "date": "date",
        "double precision": "double precision",
        "integer": "integer",
        "json": "json",
        "jsonb": "jsonb",
        "real": "real",
        "smallint": "smallint",
        "text": "text",
        "timestamp with time zone": "timestamptz",
        "timestamp without time zone": "timestamp",
        "uuid": "uuid",
    }
    return mapping.get(data_type, column.udt_name or data_type)


def _identifier(name: str) -> str:
    """Citation SQL d'un identifiant issu du catalogue source."""
    return sql.Identifier(name).as_string(None)


def render_create_table(
    table: str,
    columns: Sequence[ColumnDefinition],
    constraints: Sequence[ConstraintDefinition] = (),
) -> str:
    """Construit un ``CREATE TABLE IF NOT EXISTS`` à partir du catalogue source."""
    if not columns:
        raise SchemaCopyError(f"table source absente ou vide : {table}")
    for column in columns:
        if column.default and re.search(r"\bnextval\s*\(", column.default, re.IGNORECASE):
            raise SchemaCopyError(
                f"défaut de séquence non copiable pour {table}.{column.name} ; "
                "migrer la colonne en identité ou recréer la séquence sur la cible"
            )
    lines = [
        f"    {_identifier(column.name)} {sql_type(column)}"
        + (
            f" GENERATED {column.identity_generation or 'BY DEFAULT'} AS IDENTITY"
            if column.is_identity
            else ""
        )
        + (" NOT NULL" if not column.nullable and not column.is_identity else "")
        + (f" DEFAULT {column.default}" if column.default and not column.is_identity else "")
        for column in columns
    ]
    for constraint in constraints:
        if constraint.primary:
            kind = "PRIMARY KEY"
        elif constraint.nulls_not_distinct:
            kind = "UNIQUE NULLS NOT DISTINCT"
        else:
            kind = "UNIQUE"
        lines.append(
            f"    {kind} ({', '.join(_identifier(column) for column in constraint.columns)})"
        )
    return f"CREATE TABLE IF NOT EXISTS {_identifier(table)} (\n" + ",\n".join(lines) + "\n)"


def _columns_from_rows(rows: Iterable[Mapping[str, Any]]) -> list[ColumnDefinition]:
    columns: list[ColumnDefinition] = []
    for row in rows:
        columns.append(
            ColumnDefinition(
                name=str(row["column_name"]),
                data_type=str(row["data_type"]),
                udt_name=str(row.get("udt_name") or ""),
                nullable=str(row.get("is_nullable", "YES")) == "YES",
                default=row.get("column_default"),
                character_maximum_length=row.get("character_maximum_length"),
                numeric_precision=row.get("numeric_precision"),
                numeric_scale=row.get("numeric_scale"),
                is_identity=str(row.get("is_identity", "NO")).upper() == "YES",
                identity_generation=row.get("identity_generation"),
            )
        )
    return columns


def _constraints_from_rows(rows: Iterable[Mapping[str, Any]]) -> list[ConstraintDefinition]:
    grouped: dict[str, tuple[bool, bool, list[str]]] = {}
    for row in rows:
        name = str(row["index_name"])
        if row.get("partial") or row.get("expression"):
            raise SchemaCopyError(f"index unique partiel ou expression non copiable : {name}")
        primary, nulls_not_distinct, columns = grouped.setdefault(
            name,
            (
                bool(row["primary"]),
                bool(row.get("nulls_not_distinct", False)),
                [],
            ),
        )
        columns.append(str(row["column_name"]))
        grouped[name] = (primary, nulls_not_distinct, columns)
    return [
        ConstraintDefinition(
            name=name,
            primary=primary,
            columns=tuple(columns),
            nulls_not_distinct=nulls_not_distinct,
        )
        for name, (primary, nulls_not_distinct, columns) in grouped.items()
    ]


def read_columns(connection: Any, table: str) -> list[ColumnDefinition]:
    cursor = connection.cursor(row_factory=dict_row)
    cursor.execute(
        """
        SELECT column_name, data_type, udt_name, is_nullable, column_default,
               character_maximum_length, numeric_precision, numeric_scale,
               is_identity, identity_generation
        FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = %s
        ORDER BY ordinal_position
        """,
        (table,),
    )
    return _columns_from_rows(cursor.fetchall() or [])


def read_constraints(connection: Any, table: str) -> list[ConstraintDefinition]:
    cursor = connection.cursor(row_factory=dict_row)
    cursor.execute(
        """
        SELECT i.indexrelid::regclass::text AS index_name,
               i.indisprimary AS primary,
               i.indnullsnotdistinct AS nulls_not_distinct,
               i.indpred IS NOT NULL AS partial,
               i.indexprs IS NOT NULL AS expression,
               a.attname AS column_name
        FROM pg_index i
        JOIN pg_class t ON t.oid = i.indrelid
        JOIN LATERAL unnest(i.indkey::smallint[]) WITH ORDINALITY
             AS key(attnum, ord) ON TRUE
        LEFT JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = key.attnum
        WHERE t.relname = %s
          AND t.relnamespace = current_schema()::regnamespace
          AND (i.indisprimary OR i.indisunique)
          AND key.ord <= i.indnkeyatts
        ORDER BY i.indexrelid, key.ord
        """,
        (table,),
    )
    return _constraints_from_rows(cursor.fetchall() or [])


def _connect(dsn: str) -> psycopg.Connection[Any]:
    if not dsn.strip():
        raise SchemaCopyError("DSN vide : aucune connexion possible")
    return psycopg.connect(dsn, connect_timeout=10)


def copy_schema(
    source: Any,
    target: Any,
    *,
    tables: Sequence[str] = TABLES,
    apply: bool = False,
    commit: bool = True,
) -> list[str]:
    """Prépare (ou applique) la copie structurelle ; renvoie les statements."""
    statements: list[str] = []
    for table in tables:
        columns = read_columns(source, table)
        constraints = read_constraints(source, table)
        if apply and any(constraint.nulls_not_distinct for constraint in constraints):
            version = int(getattr(getattr(target, "info", None), "server_version", 0) or 0)
            if version < 150_000:
                raise SchemaCopyError(
                    f"cible sans support NULLS NOT DISTINCT pour {table} ; copie refusée"
                )
        statements.append(render_create_table(table, columns, constraints))
    if apply:
        with target.cursor() as cursor:
            for statement in statements:
                cursor.execute(statement)
        commit_method = getattr(target, "commit", None)
        if commit and callable(commit_method):
            commit_method()
    return statements


def _column_signature(column: ColumnDefinition) -> tuple[Any, ...]:
    return (
        column.name,
        sql_type(column),
        column.nullable,
        column.is_identity,
        column.identity_generation,
        column.default,
    )


def validate_copy(source: Any, target: Any, tables: Sequence[str] = TABLES) -> None:
    """Vérifie que la cible correspond au plan, y compris si elle existait déjà.

    ``CREATE TABLE IF NOT EXISTS`` est un no-op sur une table existante : sans
    cette comparaison, une table ancienne incomplète serait acceptée comme si
    elle avait été créée par la copie.
    """
    for table in tables:
        source_columns = [_column_signature(column) for column in read_columns(source, table)]
        target_columns = [_column_signature(column) for column in read_columns(target, table)]
        if source_columns != target_columns:
            raise SchemaCopyError(f"définition de colonnes différente pour {table}")
        source_constraints = {
            (constraint.primary, constraint.columns, constraint.nulls_not_distinct)
            for constraint in read_constraints(source, table)
        }
        target_constraints = {
            (constraint.primary, constraint.columns, constraint.nulls_not_distinct)
            for constraint in read_constraints(target, table)
        }
        if source_constraints != target_constraints:
            raise SchemaCopyError(f"contraintes d'unicité différentes pour {table}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dsn", default=os.environ.get("BENCH_BACKFILL_SOURCE_DSN", ""))
    parser.add_argument("--target-dsn", default=os.environ.get("BENCH_BACKFILL_TARGET_DSN", ""))
    parser.add_argument("--table", action="append", choices=TABLES, dest="tables")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="affiche le DDL (défaut)")
    mode.add_argument("--apply", action="store_true", help="crée les tables sur la cible")
    args = parser.parse_args(argv)
    if not args.source_dsn.strip():
        parser.error("--source-dsn ou BENCH_BACKFILL_SOURCE_DSN requis")
    if args.apply and not args.target_dsn.strip():
        parser.error("--target-dsn ou BENCH_BACKFILL_TARGET_DSN requis avec --apply")
    tables = tuple(args.tables or TABLES)
    with _connect(args.source_dsn) as source:
        if not args.apply:
            target: Any = _NullTarget()
            statements = copy_schema(source, target, tables=tables)
        else:
            with _connect(args.target_dsn) as target:
                statements = copy_schema(source, target, tables=tables, apply=True, commit=False)
                validate_copy(source, target, tables)
                target.commit()
    for statement in statements:
        print(statement)
        print()
    return 0


class _NullTarget:
    def cursor(self) -> Any:
        raise AssertionError("aucune écriture sans --apply")


if __name__ == "__main__":
    raise SystemExit(main())
