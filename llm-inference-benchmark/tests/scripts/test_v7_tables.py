from __future__ import annotations

from typing import Any

from scripts.db.create_experiments_table import (
    ADD_CAPABILITY_COLUMN_SQL,
    create_experiments_table_v7,
)
from scripts.db.create_experiments_table import v7_ddl_statements as experiments_v7_ddl
from scripts.db.create_metrics_table import create_metrics_table_v7
from scripts.db.create_metrics_table import v7_ddl_statements as metrics_v7_ddl


class _Cursor:
    def __init__(self, connection: _Connection) -> None:
        self.connection = connection

    def __enter__(self) -> _Cursor:
        return self

    def __exit__(self, *_: object) -> None:
        return None

    def execute(self, statement: Any, params: Any = None) -> None:
        self.connection.statements.append(statement)

    def fetchone(self) -> None:
        return None


class _Connection:
    def __init__(self) -> None:
        self.statements: list[Any] = []
        self.commits = 0
        self.rollbacks = 0

    def cursor(self) -> _Cursor:
        return _Cursor(self)

    def commit(self) -> None:
        self.commits += 1

    def rollback(self) -> None:
        self.rollbacks += 1


def test_experiments_v7_exports_migration_column() -> None:
    assert "capability TEXT NOT NULL DEFAULT 'generation'" in experiments_v7_ddl()[0]
    assert ADD_CAPABILITY_COLUMN_SQL.startswith("ALTER TABLE experiments ADD COLUMN IF NOT EXISTS")

    connection = _Connection()
    create_experiments_table_v7(connection)
    assert connection.commits == 1
    assert len(connection.statements) == len(experiments_v7_ddl()) + 1


def test_v7_paths_skip_typed_guard_and_honor_commit_false() -> None:
    connection = _Connection()
    create_experiments_table_v7(connection, commit=False)
    assert connection.commits == 0

    connection = _Connection()
    create_metrics_table_v7(connection, commit=False)
    assert connection.commits == 0
    assert connection.rollbacks == 0
    assert len(connection.statements) == len(metrics_v7_ddl()) + 1


def test_metrics_v7_contains_payload_constraint() -> None:
    statement = metrics_v7_ddl()[0]
    rendered = statement.as_string(None)
    assert "generation_metrics JSONB" in rendered
    assert "metrics_generation_metrics_present" in rendered
    assert "generation_metrics IS NOT NULL" in rendered
