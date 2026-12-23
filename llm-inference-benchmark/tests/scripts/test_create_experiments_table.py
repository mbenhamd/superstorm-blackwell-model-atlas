from __future__ import annotations

from typing import Any

import pytest

from scripts.db.create_experiments_table import (
    ADDITIVE_COLUMN_SQL,
    IDENTITY_COLUMNS,
    REQUIRED_CHECKS,
    REQUIRED_NOT_NULL,
    REQUIRED_TYPES,
    ExperimentsSchemaError,
    validate_experiments_schema,
)


class _Cursor:
    def __init__(self, connection: _Connection) -> None:
        self.connection = connection
        self.rows: list[tuple[Any, ...]] = []
        self.row: tuple[Any, ...] | None = None

    def execute(self, sql: str, params: tuple[Any, ...] | None = None) -> None:
        if "information_schema.columns" in sql:
            self.rows = self.connection.columns
        elif "array_agg" in sql:
            self.rows = self.connection.unique
        elif "pg_constraint" in sql:
            self.rows = self.connection.checks
        elif "count(*)" in sql:
            if "IS NULL" in sql:
                column = sql.split('"')[1]
                self.row = (self.connection.nulls.get(column, 0),)
            else:
                self.row = (0,)
        else:
            self.connection.writes.append(sql)

    def fetchall(self) -> list[tuple[Any, ...]]:
        return self.rows

    def fetchone(self) -> tuple[Any, ...] | None:
        return self.row


class _Connection:
    def __init__(self) -> None:
        self.columns = [
            (
                name,
                "NO",
                "gen_random_uuid()" if name == "id" else None,
                REQUIRED_TYPES[name],
            )
            for name in REQUIRED_NOT_NULL
        ]
        self.nulls: dict[str, int] = {}
        self.unique: list[tuple[Any, ...]] = [(list(IDENTITY_COLUMNS),), (["id"],)]
        self.checks: list[tuple[Any, ...]] = [
            (f"CHECK (({expression}))",) for _name, expression in REQUIRED_CHECKS
        ]
        self.writes: list[str] = []
        self.committed = False

    def cursor(self) -> _Cursor:
        return _Cursor(self)

    def commit(self) -> None:
        self.committed = True


def test_validate_experiments_schema_accepts_conforming_table() -> None:
    connection = _Connection()
    validate_experiments_schema(connection)
    assert connection.committed
    assert connection.writes == []


def test_validate_experiments_schema_reports_null_values() -> None:
    connection = _Connection()
    connection.columns = [
        (name, "YES" if name == "model_name" else "NO", None, REQUIRED_TYPES[name])
        for name in REQUIRED_NOT_NULL
    ]
    connection.nulls["model_name"] = 2
    with pytest.raises(ExperimentsSchemaError, match="model_name"):
        validate_experiments_schema(connection)
    assert not connection.committed


def test_validate_experiments_schema_reports_missing_identity_index() -> None:
    connection = _Connection()
    connection.unique = []
    with pytest.raises(ExperimentsSchemaError, match="index UNIQUE"):
        validate_experiments_schema(connection)
    assert not connection.committed


def test_validate_experiments_schema_reports_missing_column() -> None:
    connection = _Connection()
    connection.columns = [
        (name, "NO", None, REQUIRED_TYPES[name]) for name in REQUIRED_NOT_NULL if name != "dataset"
    ]
    with pytest.raises(ExperimentsSchemaError, match="colonnes absentes"):
        validate_experiments_schema(connection)


def test_validate_experiments_schema_requires_id_uniqueness() -> None:
    connection = _Connection()
    connection.unique = [(list(IDENTITY_COLUMNS),)]
    with pytest.raises(ExperimentsSchemaError, match="id"):
        validate_experiments_schema(connection)
    assert not connection.committed


def test_validate_experiments_schema_requires_id_uuid_default() -> None:
    connection = _Connection()
    connection.columns = [
        (name, nullable, None, data_type)
        for name, nullable, _default, data_type in connection.columns
    ]
    with pytest.raises(ExperimentsSchemaError, match="gen_random_uuid"):
        validate_experiments_schema(connection)
    assert not connection.committed


@pytest.mark.parametrize(
    "default",
    [
        "COALESCE(gen_random_uuid(), '00000000-0000-0000-0000-000000000000'::uuid)",
        "public.gen_random_uuid() || 'x'",
    ],
)
def test_validate_experiments_schema_rejects_non_exact_uuid_default(default: str) -> None:
    connection = _Connection()
    connection.columns = [
        (name, nullable, default if name == "id" else current, data_type)
        for name, nullable, current, data_type in connection.columns
    ]
    with pytest.raises(ExperimentsSchemaError, match="gen_random_uuid"):
        validate_experiments_schema(connection)


def test_validate_experiments_schema_requires_declared_domain_checks() -> None:
    connection = _Connection()
    connection.checks = connection.checks[:-1]
    with pytest.raises(ExperimentsSchemaError, match="contrainte de domaine absente"):
        validate_experiments_schema(connection)
    assert not connection.committed


def test_validate_experiments_schema_rejects_wrong_column_type() -> None:
    connection = _Connection()
    connection.columns = [
        (name, nullable, default, "integer" if name == "runtime_version" else data_type)
        for name, nullable, default, data_type in connection.columns
    ]
    with pytest.raises(ExperimentsSchemaError, match="runtime_version doit être text"):
        validate_experiments_schema(connection)


def test_validate_experiments_schema_rejects_null_runtime_config() -> None:
    connection = _Connection()
    connection.columns = [
        (name, "YES" if name == "runtime_config" else nullable, default, data_type)
        for name, nullable, default, data_type in connection.columns
    ]
    connection.nulls["runtime_config"] = 1
    with pytest.raises(ExperimentsSchemaError, match="runtime_config"):
        validate_experiments_schema(connection)


def test_additive_runtime_config_has_no_fabricated_default() -> None:
    statement = next(
        statement for statement in ADDITIVE_COLUMN_SQL if "runtime_config" in statement
    )
    assert "DEFAULT" not in statement.upper()


def test_dry_run_and_apply_are_mutually_exclusive() -> None:
    from scripts.db.create_experiments_table import main

    with pytest.raises(SystemExit) as error:
        main(["--dry-run", "--apply"])
    assert error.value.code == 2
