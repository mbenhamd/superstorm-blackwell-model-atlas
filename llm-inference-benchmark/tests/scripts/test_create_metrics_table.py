from __future__ import annotations

from typing import Any

import pytest

from scripts.db.create_metrics_table import (
    NULLABLE_COLUMNS,
    REQUIRED_CHECKS,
    REQUIRED_COLUMNS,
    MetricsSchemaError,
    create_metrics_table,
    validate_metrics_schema,
)


class _Cursor:
    def __init__(self, connection: _Connection) -> None:
        self.connection = connection
        self.rows: list[tuple[Any, ...]] = []
        self.row: tuple[Any, ...] | None = None

    def execute(self, sql: str, params: tuple[Any, ...] | None = None) -> None:
        if "information_schema.columns" in sql:
            self.rows = self.connection.columns
        elif "pg_index" in sql:
            self.rows = self.connection.indexes
        elif "pg_get_constraintdef" in sql:
            self.rows = self.connection.checks
        elif "pg_constraint" in sql:
            self.rows = self.connection.foreign_keys
        elif "count(*)" in sql:
            self.row = (self.connection.orphans,)

    def fetchall(self) -> list[tuple[Any, ...]]:
        return self.rows

    def fetchone(self) -> tuple[Any, ...] | None:
        return self.row

    def __enter__(self) -> _Cursor:
        return self

    def __exit__(self, *_: object) -> None:
        return None


class _Connection:
    def __init__(self) -> None:
        self.columns = [
            (name, "YES" if name in NULLABLE_COLUMNS else "NO", data_type)
            for name, data_type in REQUIRED_COLUMNS.items()
        ]
        self.indexes: list[tuple[Any, ...]] = [
            (["experiment_id", "concurrency"], True, True, True, False, False, 2, 2)
        ]
        self.checks = [(f"CHECK ({expression})",) for _, expression in REQUIRED_CHECKS]
        self.foreign_keys: list[tuple[tuple[str, ...], tuple[str, ...], str, bool]] = [
            (("experiment_id",), ("id",), "c", True)
        ]
        self.orphans = 0
        self.committed = False

    def cursor(self) -> _Cursor:
        return _Cursor(self)

    def commit(self) -> None:
        self.committed = True


def test_validate_metrics_schema_accepts_conforming_table_without_committing() -> None:
    connection = _Connection()
    validate_metrics_schema(connection)
    assert not connection.committed


def test_create_metrics_table_commits_only_when_requested() -> None:
    connection = _Connection()
    create_metrics_table(connection)
    assert connection.committed


def test_create_metrics_table_can_leave_the_transaction_open() -> None:
    connection = _Connection()
    create_metrics_table(connection, commit=False)
    assert not connection.committed


def test_validate_metrics_schema_requires_declared_domain_checks() -> None:
    connection = _Connection()
    connection.checks = connection.checks[:-1]
    with pytest.raises(MetricsSchemaError, match="contrainte de domaine absente"):
        validate_metrics_schema(connection)
    assert not connection.committed


def test_validate_metrics_schema_requires_cascading_foreign_key() -> None:
    connection = _Connection()
    connection.foreign_keys = []
    with pytest.raises(MetricsSchemaError, match="clé étrangère"):
        validate_metrics_schema(connection)
    assert not connection.committed


@pytest.mark.parametrize(
    "foreign_key",
    [
        (("experiment_id",), ("id",), "a", True),
        (("experiment_id",), ("id",), "c", False),
        (("experiment_id",), ("other_id",), "c", True),
    ],
)
def test_validate_metrics_schema_requires_exact_reference_and_cascade(
    foreign_key: tuple[tuple[str, ...], tuple[str, ...], str, bool],
) -> None:
    connection = _Connection()
    connection.foreign_keys = [foreign_key]
    with pytest.raises(MetricsSchemaError, match="clé étrangère"):
        validate_metrics_schema(connection)
    assert not connection.committed


def test_validate_metrics_schema_reports_orphans() -> None:
    connection = _Connection()
    connection.orphans = 2
    with pytest.raises(MetricsSchemaError, match="orpheline"):
        validate_metrics_schema(connection)
    assert not connection.committed


def test_validate_metrics_schema_rejects_missing_column() -> None:
    connection = _Connection()
    connection.columns = [row for row in connection.columns if row[0] != "duration_s"]
    with pytest.raises(MetricsSchemaError, match="colonnes absentes"):
        validate_metrics_schema(connection)


def test_validate_metrics_schema_rejects_wrong_column_type() -> None:
    connection = _Connection()
    connection.columns = [
        (name, nullable, "text" if name == "concurrency" else data_type)
        for name, nullable, data_type in connection.columns
    ]
    with pytest.raises(MetricsSchemaError, match="concurrency doit être integer"):
        validate_metrics_schema(connection)


def test_validate_metrics_schema_rejects_nullable_required_column() -> None:
    connection = _Connection()
    connection.columns = [
        (name, "YES" if name == "concurrency" else nullable, data_type)
        for name, nullable, data_type in connection.columns
    ]
    with pytest.raises(MetricsSchemaError, match="obligatoires nullables"):
        validate_metrics_schema(connection)


@pytest.mark.parametrize(
    "index",
    [
        (["experiment_id", "concurrency"], False, True, True, False, False, 2, 2),
        (["experiment_id", "concurrency"], True, False, True, False, False, 2, 2),
        (["experiment_id", "concurrency"], True, True, False, False, False, 2, 2),
        (["experiment_id", "concurrency"], True, True, True, True, False, 2, 2),
        (["experiment_id", "concurrency"], True, True, True, False, True, 2, 2),
        (["experiment_id", "concurrency"], True, True, True, False, False, 2, 3),
        (["concurrency", "experiment_id"], True, True, True, False, False, 2, 2),
    ],
)
def test_validate_metrics_schema_requires_exact_usable_unique_index(
    index: tuple[Any, ...],
) -> None:
    connection = _Connection()
    connection.indexes = [index]
    with pytest.raises(MetricsSchemaError, match="index UNIQUE"):
        validate_metrics_schema(connection)
