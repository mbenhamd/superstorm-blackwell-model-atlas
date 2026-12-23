#!/usr/bin/env python3
"""Migrate legacy generation metric columns to the v7 capability payload.

The default invocation is read-only.  ``--execute`` and ``--rollback`` each
run their complete operation in one transaction and refuse ambiguous shapes or
any parity loss before dropping data-bearing columns.
"""

from __future__ import annotations

import argparse
from collections.abc import Mapping
from enum import StrEnum
from typing import Final, Literal

import psycopg
from psycopg import sql

from apps.engine.constants import (
    GENERATION_CAPABILITY,
    GENERATION_METRIC_COLUMNS,
    GENERATION_METRICS_PRESENT_CONSTRAINT,
)
from apps.engine.infra.postgres import (
    generation_payload_check_expression,
    generation_payload_expression,
    get_postgres_connection,
)
from apps.engine.settings import ProjectSettings
from scripts.db import create_experiments_table

LEGACY_GENERATION_COLUMNS: Final[tuple[str, ...]] = GENERATION_METRIC_COLUMNS
DEAD_COLUMNS: Final[tuple[str, ...]] = ("goodput",)
V6DeclaredColumnType = Literal["jsonb", "real", "double precision"]
V6_GENERATION_COLUMN_TYPES: Final[dict[str, V6DeclaredColumnType]] = {
    "ttft_ms": "jsonb",
    "itl_ms": "jsonb",
    "output_tokens_per_sec": "real",
    "total_tokens_per_sec": "real",
    **{name: "double precision" for name in GENERATION_METRIC_COLUMNS[4:]},
}
V6_REQUIRED_KEYS: Final[tuple[str, ...]] = (
    "ttft_ms",
    "itl_ms",
    "output_tokens_per_sec",
    "total_tokens_per_sec",
)


def _legacy_types(types: Mapping[str, str]) -> dict[str, V6DeclaredColumnType]:
    """The retained request rate distinguishes the REAL and DOUBLE PRECISION layouts."""
    expected = V6_GENERATION_COLUMN_TYPES.copy()
    if types.get("requests_per_second") == "double precision":
        expected["total_tokens_per_sec"] = expected["output_tokens_per_sec"] = "double precision"
    elif types.get("requests_per_second") != "real":
        raise RuntimeError("Unknown request rate type")
    for name, declared in expected.items():
        if name in types and types[name] != declared:
            raise RuntimeError(f"Cannot restore the source precision for {name}")
    return expected


class MetricsShape(StrEnum):
    PRE_V7 = "pre-v7"
    FINISHED_V7 = "v7"
    UNKNOWN = "unknown"


def table_column_types(connection: psycopg.Connection, table: str) -> dict[str, str]:
    rows = connection.execute(
        """SELECT column_name, data_type FROM information_schema.columns
           WHERE table_schema = current_schema() AND table_name = %s""",
        (table,),
    ).fetchall()
    return dict(rows)


def presence_check_is_validated(connection: psycopg.Connection) -> bool:
    row = connection.execute(
        """SELECT convalidated FROM pg_constraint
           WHERE conrelid = to_regclass('metrics') AND conname = %s AND contype = 'c'""",
        (GENERATION_METRICS_PRESENT_CONSTRAINT,),
    ).fetchone()
    return bool(row and row[0])


def classify_metrics_shape(connection: psycopg.Connection) -> tuple[MetricsShape, list[str]]:
    column_types = table_column_types(connection, "metrics")
    legacy_present = [column for column in LEGACY_GENERATION_COLUMNS if column in column_types]
    validated = presence_check_is_validated(connection)
    if len(legacy_present) == len(LEGACY_GENERATION_COLUMNS) and not validated:
        return MetricsShape.PRE_V7, legacy_present
    if (
        not legacy_present
        and validated
        and column_types.get("generation_metrics") == "jsonb"
        and "goodput" not in column_types
        and table_column_types(connection, "experiments").get("capability") == "text"
    ):
        return MetricsShape.FINISHED_V7, legacy_present
    return MetricsShape.UNKNOWN, legacy_present


def shape_refusal_message(shape: MetricsShape, legacy_present: list[str]) -> str:
    missing = [column for column in LEGACY_GENERATION_COLUMNS if column not in legacy_present]
    if legacy_present and missing:
        return (
            f"unrecognised state: {len(legacy_present)}/{len(LEGACY_GENERATION_COLUMNS)} "
            "legacy columns present (partial migration); restore an unmigrated copy"
        )
    if not legacy_present:
        return "no legacy columns and no validated CHECK; create the metrics table first"
    return "legacy columns present while the CHECK is installed; hybrid state refused"


def add_generation_metrics_column(connection: psycopg.Connection) -> None:
    connection.execute("ALTER TABLE metrics ADD COLUMN IF NOT EXISTS generation_metrics JSONB")


def backfill_generation_metrics(connection: psycopg.Connection, columns: list[str]) -> int:
    statement = sql.SQL(
        "UPDATE metrics SET generation_metrics = {payload} WHERE generation_metrics IS NULL"
    ).format(payload=generation_payload_expression(columns))
    cursor = connection.execute(statement)
    return int(getattr(cursor, "rowcount", 0) or 0)


def _mismatch_condition(column: str, data_type: str) -> sql.Composed:
    key, name = sql.Literal(column), sql.Identifier(column)
    if data_type == "jsonb":
        return sql.SQL("(generation_metrics -> {}) IS DISTINCT FROM {}").format(key, name)
    # Cast numeric JSON to the source column precision before comparing.
    casts = {"real": sql.SQL("real"), "double precision": sql.SQL("double precision")}
    if data_type not in casts:
        raise RuntimeError(f"Unknown generation column type {data_type}")
    return sql.SQL(
        "(CASE WHEN jsonb_typeof(generation_metrics -> {key}) = 'number' "
        "THEN (generation_metrics ->> {key})::{cast} IS DISTINCT FROM {name} "
        "WHEN (generation_metrics -> {key}) IS NULL THEN {name} IS NOT NULL "
        "ELSE true END)"
    ).format(key=key, name=name, cast=casts[data_type])


def count_payload_divergences(
    connection: psycopg.Connection, columns: list[str], column_types: Mapping[str, str]
) -> int:
    conditions = sql.SQL(" OR ").join(
        _mismatch_condition(column, column_types[column]) for column in columns
    )
    row = connection.execute(
        sql.SQL(
            "SELECT count(*) FROM metrics WHERE generation_metrics IS NOT NULL AND ({})"
        ).format(conditions)
    ).fetchone()
    assert row is not None
    return row[0]


def verify_payload_parity(
    connection: psycopg.Connection, columns: list[str], column_types: Mapping[str, str]
) -> None:
    mismatch = count_payload_divergences(connection, columns, column_types)
    if mismatch:
        raise RuntimeError(f"payload parity refused: {mismatch} row(s) differ from legacy columns")


def assert_payload_coverage(connection: psycopg.Connection) -> None:
    row = connection.execute(
        "SELECT count(*), count(*) FILTER (WHERE generation_metrics IS NULL) FROM metrics"
    ).fetchone()
    assert row is not None
    if row[1]:
        raise RuntimeError(f"Missing generation payloads in {row[1]} rows")
    print(f"Payload coverage {row[0]}/{row[0]}")


def _require_generation_only(connection: psycopg.Connection) -> None:
    if connection.execute(
        "SELECT 1 FROM experiments WHERE capability IS DISTINCT FROM %s LIMIT 1",
        (GENERATION_CAPABILITY,),
    ).fetchone():
        raise RuntimeError("Other capabilities require a separate migration")


def _require_unused_goodput(connection: psycopg.Connection, types: Mapping[str, str]) -> None:
    if (
        "goodput" in types
        and connection.execute("SELECT 1 FROM metrics WHERE goodput IS NOT NULL LIMIT 1").fetchone()
    ):
        raise RuntimeError("Measured goodput would be lost. Archive it before migration.")


def install_presence_check(connection: psycopg.Connection) -> None:
    connection.execute(
        sql.SQL("ALTER TABLE metrics DROP CONSTRAINT IF EXISTS {name}").format(
            name=sql.Identifier(GENERATION_METRICS_PRESENT_CONSTRAINT)
        )
    )
    connection.execute(
        sql.SQL("ALTER TABLE metrics ADD CONSTRAINT {name} CHECK ({check})").format(
            name=sql.Identifier(GENERATION_METRICS_PRESENT_CONSTRAINT),
            check=generation_payload_check_expression(),
        )
    )


def drop_columns(connection: psycopg.Connection, table: str, columns: list[str]) -> None:
    for column in columns:
        connection.execute(
            sql.SQL("ALTER TABLE {table} DROP COLUMN IF EXISTS {column}").format(
                table=sql.Identifier(table), column=sql.Identifier(column)
            )
        )


def migrate_to_v7(
    connection: psycopg.Connection, shape: MetricsShape, legacy_present: list[str]
) -> None:
    if shape is MetricsShape.FINISHED_V7:
        install_presence_check(connection)
        return
    if shape is not MetricsShape.PRE_V7:
        raise RuntimeError(shape_refusal_message(shape, legacy_present))
    connection.execute(create_experiments_table.ADD_CAPABILITY_COLUMN_SQL)
    _require_generation_only(connection)
    add_generation_metrics_column(connection)
    column_types = table_column_types(connection, "metrics")
    _legacy_types(column_types)
    _require_unused_goodput(connection, column_types)
    filled = backfill_generation_metrics(connection, legacy_present)
    verify_payload_parity(connection, legacy_present, column_types)
    drop_columns(connection, "metrics", [*LEGACY_GENERATION_COLUMNS, *DEAD_COLUMNS])
    assert_payload_coverage(connection)
    install_presence_check(connection)
    print(f"Backfilled {filled} rows")


def refuse_payload_rows_missing_v6_required_keys(connection: psycopg.Connection) -> None:
    row = connection.execute(
        "SELECT count(*) FROM metrics WHERE NOT (generation_metrics ?& %s::text[])",
        (list(V6_REQUIRED_KEYS),),
    ).fetchone()
    missing = int(row[0]) if row else 0
    if missing:
        raise RuntimeError(
            f"rollback refused: {missing} row(s) lack required keys {V6_REQUIRED_KEYS}"
        )


def _backfill_legacy_column(
    connection: psycopg.Connection, column: str, declared_type: V6DeclaredColumnType
) -> None:
    if declared_type == "jsonb":
        connection.execute(
            sql.SQL("UPDATE metrics SET {column} = generation_metrics -> {key}").format(
                column=sql.Identifier(column), key=sql.Literal(column)
            )
        )
    else:
        connection.execute(
            sql.SQL("UPDATE metrics SET {column} = (generation_metrics ->> {key})::{cast}").format(
                column=sql.Identifier(column), key=sql.Literal(column), cast=sql.SQL(declared_type)
            )
        )


def restore_legacy_columns(
    connection: psycopg.Connection, types: Mapping[str, V6DeclaredColumnType]
) -> None:
    for column, declared_type in types.items():
        connection.execute(
            sql.SQL("ALTER TABLE metrics ADD COLUMN IF NOT EXISTS {column} {type}").format(
                column=sql.Identifier(column), type=sql.SQL(declared_type)
            )
        )
        _backfill_legacy_column(connection, column, declared_type)
    for column in V6_REQUIRED_KEYS:
        connection.execute(
            sql.SQL("ALTER TABLE metrics ALTER COLUMN {column} SET NOT NULL").format(
                column=sql.Identifier(column)
            )
        )
    if types["output_tokens_per_sec"] == "double precision":
        connection.execute(
            "ALTER TABLE metrics ADD COLUMN goodput DOUBLE PRECISION CHECK (goodput >= 0)"
        )
        connection.execute("ALTER TABLE metrics ADD CHECK (output_tokens_per_sec >= 0)")
        connection.execute("ALTER TABLE metrics ADD CHECK (total_tokens_per_sec >= 0)")
    else:
        connection.execute("ALTER TABLE metrics ADD COLUMN goodput REAL")


def rollback_to_v6(
    connection: psycopg.Connection, shape: MetricsShape, legacy_present: list[str]
) -> None:
    if shape is MetricsShape.PRE_V7:
        if "generation_metrics" in table_column_types(connection, "metrics"):
            raise RuntimeError("Rollback requires a finished v7 schema")
        return
    if shape is not MetricsShape.FINISHED_V7:
        raise RuntimeError(f"rollback refused: {shape_refusal_message(shape, legacy_present)}")
    _require_generation_only(connection)
    assert_payload_coverage(connection)
    refuse_payload_rows_missing_v6_required_keys(connection)
    if connection.execute(
        "SELECT 1 FROM metrics WHERE generation_metrics - %s::text[] <> '{}'::jsonb LIMIT 1",
        (list(LEGACY_GENERATION_COLUMNS),),
    ).fetchone():
        raise RuntimeError("Rollback would lose unknown generation keys")
    types = _legacy_types(table_column_types(connection, "metrics"))
    restore_legacy_columns(connection, types)
    verify_payload_parity(connection, list(LEGACY_GENERATION_COLUMNS), types)
    # A native v7 payload can contain more digits than a legacy REAL can hold.
    # Comparing both sides after a REAL cast alone would hide this loss.
    if connection.execute(
        sql.SQL(
            "SELECT 1 FROM metrics WHERE generation_metrics IS DISTINCT FROM ({}) LIMIT 1"
        ).format(generation_payload_expression(LEGACY_GENERATION_COLUMNS))
    ).fetchone():
        raise RuntimeError("Rollback would lose generation measurement precision")
    connection.execute(
        sql.SQL("ALTER TABLE metrics DROP CONSTRAINT IF EXISTS {name}").format(
            name=sql.Identifier(GENERATION_METRICS_PRESENT_CONSTRAINT)
        )
    )
    connection.execute("ALTER TABLE metrics DROP COLUMN generation_metrics")
    connection.execute("ALTER TABLE experiments DROP COLUMN IF EXISTS capability")


def describe_dry_run(
    connection: psycopg.Connection, shape: MetricsShape, legacy_present: list[str]
) -> None:
    if shape is MetricsShape.UNKNOWN:
        raise RuntimeError(shape_refusal_message(shape, legacy_present))
    if shape is MetricsShape.FINISHED_V7:
        assert_payload_coverage(connection)
        print("Already migrated. Execute reasserts the canonical CHECK.")
        return
    types = table_column_types(connection, "metrics")
    _legacy_types(types)
    _require_unused_goodput(connection, types)
    if "capability" in table_column_types(connection, "experiments"):
        _require_generation_only(connection)
    if "generation_metrics" in types:
        row = connection.execute(
            "SELECT count(*) FROM metrics WHERE generation_metrics IS NULL"
        ).fetchone()
        mismatch = count_payload_divergences(connection, legacy_present, types)
    else:
        row = connection.execute("SELECT count(*) FROM metrics").fetchone()
        mismatch = 0
    assert row is not None
    print(f"Dry run, {row[0]} rows to backfill, {mismatch} divergent payloads")
    if mismatch:
        raise RuntimeError("Divergent payloads must be reconciled before migration")


def run_migration(
    settings: ProjectSettings, *, execute: bool = False, rollback: bool = False
) -> None:
    if execute and rollback:
        raise ValueError("Choose either execute or rollback")
    with get_postgres_connection(settings) as connection:
        if not (execute or rollback):
            connection.execute("SET TRANSACTION READ ONLY")
        else:
            # Classify under the same lock as the DDL. Never wait behind a running job.
            connection.execute("LOCK TABLE experiments, metrics IN ACCESS EXCLUSIVE MODE NOWAIT")
        shape, legacy_present = classify_metrics_shape(connection)
        if execute:
            migrate_to_v7(connection, shape, legacy_present)
        elif rollback:
            rollback_to_v6(connection, shape, legacy_present)
        else:
            describe_dry_run(connection, shape, legacy_present)


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--execute", action="store_true", help="apply v6 to v7")
    group.add_argument("--rollback", action="store_true", help="restore pre-v7 columns")
    return parser.parse_args()


def main() -> None:
    args = _parse_args()
    run_migration(ProjectSettings(), execute=args.execute, rollback=args.rollback)


if __name__ == "__main__":
    main()
