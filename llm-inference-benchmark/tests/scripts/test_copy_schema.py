from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest

from scripts.db.copy_schema import (
    ColumnDefinition,
    ConstraintDefinition,
    SchemaCopyError,
    copy_schema,
    render_create_table,
    sql_type,
    validate_copy,
)


class _Cursor:
    def __init__(self, connection: _Connection, sql: str = "") -> None:
        self.connection = connection
        self.sql = sql
        self.rows: list[dict[str, Any]] = []

    def execute(self, sql: str, params: tuple[Any, ...] | None = None) -> None:
        self.sql = sql
        if "information_schema.columns" in sql:
            self.rows = self.connection.columns.get(str((params or ("",))[0]), [])
        elif "pg_index" in sql:
            self.rows = self.connection.constraints.get(str((params or ("",))[0]), [])
        else:
            self.connection.writes.append((sql, params))

    def fetchall(self) -> list[dict[str, Any]]:
        return self.rows

    def __enter__(self) -> _Cursor:
        return self

    def __exit__(self, *args: object) -> None:
        return None


class _Connection:
    def __init__(self) -> None:
        self.columns: dict[str, list[dict[str, Any]]] = {}
        self.constraints: dict[str, list[dict[str, Any]]] = {}
        self.writes: list[tuple[str, tuple[Any, ...] | None]] = []
        self.committed = False
        self.info = SimpleNamespace(server_version=180000)

    def cursor(self, row_factory: object = None) -> _Cursor:
        return _Cursor(self)

    def commit(self) -> None:
        self.committed = True


def _columns() -> list[dict[str, Any]]:
    return [
        {
            "column_name": "id",
            "data_type": "uuid",
            "udt_name": "uuid",
            "is_nullable": "NO",
            "column_default": "gen_random_uuid()",
        },
        {
            "column_name": "model_name",
            "data_type": "text",
            "udt_name": "text",
            "is_nullable": "NO",
            "column_default": None,
        },
        {
            "column_name": "tags",
            "data_type": "ARRAY",
            "udt_name": "_text",
            "is_nullable": "YES",
            "column_default": None,
        },
    ]


def _constraints() -> list[dict[str, Any]]:
    return [
        {"index_name": "experiments_pkey", "primary": True, "column_name": "id"},
        {"index_name": "experiments_model_key", "primary": False, "column_name": "model_name"},
    ]


def test_sql_type_handles_arrays_and_varchar() -> None:
    assert sql_type(ColumnDefinition("tags", "ARRAY", "_text")) == "text[]"
    assert (
        sql_type(ColumnDefinition("name", "character varying", character_maximum_length=40))
        == "varchar(40)"
    )
    assert (
        sql_type(ColumnDefinition("ratio", "numeric", numeric_precision=8, numeric_scale=3))
        == "numeric(8,3)"
    )


def test_render_create_table_contains_columns_and_constraints() -> None:
    sql = render_create_table(
        "experiments",
        [
            ColumnDefinition("id", "uuid", nullable=False, default="gen_random_uuid()"),
            ColumnDefinition("model_name", "text", nullable=False),
        ],
        [ConstraintDefinition("experiments_pkey", True, ("id",))],
    )
    assert 'CREATE TABLE IF NOT EXISTS "experiments"' in sql
    assert '"id" uuid NOT NULL DEFAULT gen_random_uuid()' in sql
    assert 'PRIMARY KEY ("id")' in sql


def test_render_create_table_quotes_catalog_identifiers() -> None:
    sql = render_create_table(
        'legacy"table',
        [
            ColumnDefinition('bad"name', "text", nullable=False),
            ColumnDefinition("MixedCase", "integer", nullable=True),
        ],
        [ConstraintDefinition("pk", True, ('bad"name',))],
    )
    assert 'CREATE TABLE IF NOT EXISTS "legacy""table"' in sql
    assert '"bad""name" text NOT NULL' in sql
    assert '"MixedCase" integer' in sql
    assert 'PRIMARY KEY ("bad""name")' in sql


def test_render_create_table_preserves_nulls_not_distinct() -> None:
    sql = render_create_table(
        "experiments",
        [ColumnDefinition("model_name", "text", nullable=True)],
        [ConstraintDefinition("uq", False, ("model_name",), nulls_not_distinct=True)],
    )
    assert 'UNIQUE NULLS NOT DISTINCT ("model_name")' in sql


def test_render_create_table_preserves_identity_generation() -> None:
    sql = render_create_table(
        "metrics",
        [
            ColumnDefinition(
                "id",
                "bigint",
                nullable=False,
                is_identity=True,
                identity_generation="ALWAYS",
            ),
            ColumnDefinition("value", "double precision", nullable=True),
        ],
    )
    assert '"id" bigint GENERATED ALWAYS AS IDENTITY' in sql
    assert '"id" bigint NOT NULL' not in sql


def test_read_columns_carries_identity_metadata() -> None:
    source = _Connection()
    source.columns["metrics"] = [
        {
            "column_name": "id",
            "data_type": "bigint",
            "udt_name": "int8",
            "is_nullable": "NO",
            "column_default": None,
            "is_identity": "YES",
            "identity_generation": "ALWAYS",
        }
    ]
    source.constraints["metrics"] = []
    statement = copy_schema(source, _Connection(), tables=("metrics",))[0]
    assert "GENERATED ALWAYS AS IDENTITY" in statement


def test_copy_schema_dry_run_reads_but_does_not_write() -> None:
    source = _Connection()
    source.columns["experiments"] = _columns()
    source.constraints["experiments"] = _constraints()
    target = _Connection()
    statements = copy_schema(source, target, tables=("experiments",))
    assert len(statements) == 1
    assert target.writes == []
    assert not target.committed


def test_partial_unique_index_is_refused_before_apply() -> None:
    source = _Connection()
    source.columns["experiments"] = _columns()
    source.constraints["experiments"] = [
        *_constraints(),
        {
            "index_name": "experiments_active_model_key",
            "primary": False,
            "partial": True,
            "column_name": "model_name",
        },
    ]
    target = _Connection()
    with pytest.raises(SchemaCopyError, match="partiel"):
        copy_schema(source, target, tables=("experiments",), apply=True)
    assert target.writes == []


def test_copy_schema_apply_writes_in_one_commit() -> None:
    source = _Connection()
    source.columns["experiments"] = _columns()
    source.constraints["experiments"] = _constraints()
    target = _Connection()
    copy_schema(source, target, tables=("experiments",), apply=True)
    assert len(target.writes) == 1
    assert target.committed


def test_validate_copy_refuses_existing_table_with_missing_column() -> None:
    source = _Connection()
    source.columns["experiments"] = _columns()
    source.constraints["experiments"] = _constraints()
    target = _Connection()
    target.columns["experiments"] = _columns()[:-1]
    target.constraints["experiments"] = _constraints()
    with pytest.raises(SchemaCopyError, match="colonnes"):
        validate_copy(source, target, tables=("experiments",))


def test_validate_copy_refuses_different_unique_constraint() -> None:
    source = _Connection()
    source.columns["experiments"] = _columns()
    source.constraints["experiments"] = _constraints()
    target = _Connection()
    target.columns["experiments"] = _columns()
    target.constraints["experiments"] = _constraints()[:-1]
    with pytest.raises(SchemaCopyError, match="contraintes"):
        validate_copy(source, target, tables=("experiments",))


def test_missing_source_table_is_refused() -> None:
    with pytest.raises(SchemaCopyError, match="table source"):
        render_create_table("experiments", [])


def test_empty_dsn_is_refused_without_connecting() -> None:
    from scripts.db.copy_schema import _connect

    with pytest.raises(SchemaCopyError, match="DSN vide"):
        _connect("  ")


def test_expression_unique_index_is_refused_before_apply() -> None:
    source = _Connection()
    source.columns["experiments"] = _columns()
    source.constraints["experiments"] = [
        *_constraints(),
        {
            "index_name": "experiments_lower_model_key",
            "primary": False,
            "expression": True,
            "column_name": None,
        },
    ]
    target = _Connection()
    with pytest.raises(SchemaCopyError, match="expression"):
        copy_schema(source, target, tables=("experiments",), apply=True)
    assert target.writes == []


def test_nulls_not_distinct_is_refused_on_unsupported_target() -> None:
    source = _Connection()
    source.columns["experiments"] = _columns()
    source.constraints["experiments"] = [
        {
            "index_name": "experiments_model_key",
            "primary": False,
            "nulls_not_distinct": True,
            "column_name": "model_name",
        }
    ]
    target = _Connection()
    target.info = SimpleNamespace(server_version=140000)
    with pytest.raises(SchemaCopyError, match="NULLS NOT DISTINCT"):
        copy_schema(source, target, tables=("experiments",), apply=True)
    assert target.writes == []


def test_sequence_backed_default_is_refused() -> None:
    with pytest.raises(SchemaCopyError, match="séquence"):
        render_create_table(
            "legacy",
            [ColumnDefinition("id", "bigint", nullable=False, default="nextval('legacy_id_seq')")],
        )


def test_dry_run_and_apply_are_mutually_exclusive() -> None:
    import pytest

    from scripts.db.copy_schema import main

    with pytest.raises(SystemExit) as error:
        main(["--dry-run", "--apply"])
    assert error.value.code == 2
