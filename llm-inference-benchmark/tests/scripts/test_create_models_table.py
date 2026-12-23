from __future__ import annotations

from typing import Any

import pytest

from scripts.db.create_models_table import (
    REQUIRED_COLUMNS,
    ModelsSchemaError,
    create_models_table,
    validate_models_schema,
)


class _Cursor:
    def __init__(self, connection: _Connection) -> None:
        self.connection = connection
        self.rows: list[tuple[Any, ...]] = []
        self.sql = ""

    def execute(self, sql: str, params: tuple[Any, ...] | None = None) -> None:
        self.sql = sql
        if "information_schema.columns" in sql:
            self.rows = self.connection.columns
        elif "pg_index" in sql:
            self.rows = self.connection.indexes
        else:
            self.connection.writes.append(sql)

    def fetchall(self) -> list[tuple[Any, ...]]:
        return self.rows

    def __enter__(self) -> _Cursor:
        return self

    def __exit__(self, *_: object) -> None:
        return None


class _Connection:
    def __init__(self) -> None:
        self.columns = [
            (name, "NO" if name == "key" else "YES", data_type)
            for name, data_type in REQUIRED_COLUMNS.items()
        ]
        self.indexes: list[tuple[Any, ...]] = [
            (["key"], True, True, True, True, False, False, 1, 1)
        ]
        self.writes: list[str] = []
        self.committed = False

    def cursor(self) -> _Cursor:
        return _Cursor(self)

    def commit(self) -> None:
        self.committed = True


def test_validate_models_schema_accepts_primary_key_without_committing() -> None:
    connection = _Connection()
    validate_models_schema(connection)
    assert not connection.committed


def test_create_models_table_commits_only_when_requested() -> None:
    connection = _Connection()
    create_models_table(connection)
    assert connection.committed
    assert len(connection.writes) == len(create_models_table.__globals__["DDL_STATEMENTS"])


def test_create_models_table_can_leave_the_transaction_open() -> None:
    connection = _Connection()
    create_models_table(connection, commit=False)
    assert not connection.committed


def test_validate_models_schema_requires_key_column() -> None:
    connection = _Connection()
    connection.columns = [("name", "YES", "text")]
    with pytest.raises(ModelsSchemaError, match="key absente"):
        validate_models_schema(connection)


@pytest.mark.parametrize(
    "column",
    [("key", "YES", "text"), ("key", "NO", "integer")],
)
def test_validate_models_schema_requires_text_not_null_key(
    column: tuple[str, str, str],
) -> None:
    connection = _Connection()
    connection.columns = [column]
    with pytest.raises(ModelsSchemaError, match="key"):
        validate_models_schema(connection)


def test_validate_models_schema_requires_every_loader_column_type() -> None:
    connection = _Connection()
    connection.columns = [
        (name, nullable, "integer" if name == "name" else data_type)
        for name, nullable, data_type in connection.columns
    ]
    with pytest.raises(ModelsSchemaError, match="name doit être text"):
        validate_models_schema(connection)


@pytest.mark.parametrize(
    "index",
    [
        (["key"], False, True, True, True, False, False, 1, 1),
        (["key"], True, False, True, True, False, False, 1, 1),
        (["key"], True, True, False, True, False, False, 1, 1),
        (["key"], True, True, True, False, False, False, 1, 1),
        (["key"], True, True, True, True, True, False, 1, 1),
        (["key"], True, True, True, True, False, True, 1, 1),
        (["key"], True, True, True, True, False, False, 1, 2),
        (["name"], True, True, True, True, False, False, 1, 1),
    ],
)
def test_validate_models_schema_requires_usable_unique_key_index(
    index: tuple[Any, ...],
) -> None:
    connection = _Connection()
    connection.indexes = [index]
    with pytest.raises(ModelsSchemaError, match="index UNIQUE"):
        validate_models_schema(connection)
