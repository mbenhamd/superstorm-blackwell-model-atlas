from __future__ import annotations

from typing import Any

import pytest

import scripts.db.migrate_runtime_config_key as migration
from scripts.db.migrate_runtime_config_key import (
    BACKUP_TABLE,
    MigrationError,
    _create_backup,
    canonical_rows,
    jsonb_identity_key,
    migrate,
)


class _Cursor:
    def __init__(self, relation: Any = None) -> None:
        self.relation = relation
        self.statements: list[str] = []

    def execute(self, sql: str, params: tuple[Any, ...] | None = None) -> _Cursor:
        self.statements.append(sql)
        return self

    def fetchone(self) -> dict[str, Any] | None:
        return {"relation": self.relation}


def test_backup_is_not_created_without_changes() -> None:
    cursor = _Cursor()
    assert _create_backup(cursor, []) is False
    assert cursor.statements == []


def test_existing_backup_is_refused() -> None:
    cursor = _Cursor(BACKUP_TABLE)
    with pytest.raises(MigrationError, match="sauvegarde déjà présente"):
        _create_backup(cursor, [{"id": "row"}])


def test_existing_index_does_not_skip_pending_config_updates(monkeypatch: Any) -> None:
    class _Connection:
        def __init__(self) -> None:
            self.statements: list[str] = []
            self.committed = False
            self.cursor_instance: _UpdatingCursor | None = None

        def cursor(self, **_kwargs: Any) -> _UpdatingCursor:
            self.cursor_instance = _UpdatingCursor(self)
            return self.cursor_instance

        def commit(self) -> None:
            self.committed = True

    class _UpdatingCursor(_Cursor):
        def execute(self, sql: str, params: tuple[Any, ...] | None = None) -> _Cursor:
            self.statements.append(sql)
            return self

        def fetchone(self) -> None:
            return None

    row = {"id": "row-1", "runtime_config": {"a": 1}, "runtime_config_json": '{"a": 2}'}
    report = {
        "already_migrated": True,
        "rows": 1,
        "changed": 1,
        "collisions": [],
        "backup_table": BACKUP_TABLE,
        "index": "experiments_seven_axis_key",
    }
    monkeypatch.setattr(migration, "plan", lambda _connection: dict(report))
    monkeypatch.setattr(migration, "canonical_rows", lambda _connection: ([row], []))
    monkeypatch.setattr(
        migration,
        "read_unique_indexes",
        lambda _connection: [
            {
                "index_name": migration.NEW_INDEX,
                "is_unique": True,
                "is_valid": True,
                "is_ready": True,
                "is_partial": False,
                "has_expressions": False,
                "columns": list(migration.IDENTITY_COLUMNS),
            }
        ],
    )
    connection = _Connection()
    result = migrate(connection, apply=True)
    assert result["backup_created"] is True
    assert connection.cursor_instance is not None
    statements = connection.cursor_instance.statements
    assert any("LOCK TABLE experiments" in statement for statement in statements)
    assert any("UPDATE experiments" in statement for statement in statements)


def test_noop_after_lock_rechecks_and_does_not_commit(monkeypatch: Any) -> None:
    class _Connection:
        def __init__(self) -> None:
            self.cursor_instance: _Cursor | None = None
            self.committed = False

        def cursor(self, **_kwargs: Any) -> _Cursor:
            self.cursor_instance = _Cursor()
            return self.cursor_instance

        def commit(self) -> None:
            self.committed = True

    report = {
        "already_migrated": True,
        "rows": 0,
        "changed": 0,
        "collisions": [],
        "backup_table": BACKUP_TABLE,
        "index": migration.NEW_INDEX,
    }
    monkeypatch.setattr(migration, "plan", lambda _connection: dict(report))
    connection = _Connection()
    result = migrate(connection, apply=True)
    assert result["changed"] == 0
    assert connection.cursor_instance is not None
    statements = connection.cursor_instance.statements
    assert any("pg_advisory_xact_lock" in statement for statement in statements)
    assert any("LOCK TABLE experiments" in statement for statement in statements)
    assert not connection.committed


def test_invalid_identity_index_is_refused_after_creation(monkeypatch: Any) -> None:
    class _Connection:
        def cursor(self, **_kwargs: Any) -> _Cursor:
            return _Cursor()

        def commit(self) -> None:
            raise AssertionError("must not commit an invalid index")

    row = {"id": "row-1", "runtime_config": {"a": 1}, "runtime_config_json": '{"a": 2}'}
    report = {
        "already_migrated": False,
        "rows": 1,
        "changed": 1,
        "collisions": [],
        "backup_table": BACKUP_TABLE,
        "index": migration.NEW_INDEX,
    }
    monkeypatch.setattr(migration, "plan", lambda _connection: dict(report))
    monkeypatch.setattr(migration, "canonical_rows", lambda _connection: ([row], []))
    monkeypatch.setattr(migration, "_create_backup", lambda _cursor, _rows: False)
    monkeypatch.setattr(
        migration,
        "read_unique_indexes",
        lambda _connection: [
            {
                "index_name": migration.NEW_INDEX,
                "is_unique": True,
                "is_valid": False,
                "is_ready": True,
                "is_partial": False,
                "has_expressions": False,
                "columns": list(migration.IDENTITY_COLUMNS),
            }
        ],
    )
    with pytest.raises(MigrationError, match="invalide"):
        migrate(_Connection(), apply=True)


def test_backup_is_created_without_if_not_exists() -> None:
    cursor = _Cursor()
    assert _create_backup(cursor, [{"id": "row"}]) is True
    create = [statement for statement in cursor.statements if "CREATE TABLE" in statement]
    assert create == [f"CREATE TABLE {BACKUP_TABLE} AS TABLE experiments"]


def test_jsonb_identity_key_treats_numerically_equal_configs_as_equal() -> None:
    assert jsonb_identity_key({"a": 1}) == jsonb_identity_key({"a": 1.0})
    assert jsonb_identity_key({"a": 1, "b": 2}) == jsonb_identity_key({"b": 2, "a": 1})
    assert jsonb_identity_key({"a": 1}) != jsonb_identity_key({"a": True})


class _RowsCursor:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self.rows = rows

    def execute(self, sql: str, params: tuple[Any, ...] | None = None) -> None:
        return None

    def fetchall(self) -> list[dict[str, Any]]:
        return self.rows


class _RowsConnection:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self.rows = rows

    def cursor(self, **_kwargs: Any) -> _RowsCursor:
        return _RowsCursor(self.rows)


def test_canonical_rows_detects_jsonb_equivalent_collision() -> None:
    base = {
        "model_name": "m",
        "gpu_type": "MI355X",
        "num_gpus": 8,
        "max_system_replicas": 1,
        "runtime_version": "vllm-0.11",
        "dataset": "unique-prompts",
    }
    rows = [
        {
            **base,
            "id": "row-1",
            "runtime_config": {"a": 1},
            "runtime_config_text": '{"a": 1}',
        },
        {
            **base,
            "id": "row-2",
            "runtime_config": {"a": 1.0},
            "runtime_config_text": '{"a": 1.0}',
        },
    ]
    canonical, collisions = canonical_rows(_RowsConnection(rows))
    assert len(canonical) == 2
    assert collisions == [("row-1", "row-2")]


def test_canonical_json_preserves_decimal_digits() -> None:
    from decimal import Decimal

    assert migration.canonical_json({"a": Decimal("0.12345678901234567890123456789")}) == (
        '{"a":0.12345678901234567890123456789}'
    )
    assert migration.canonical_json({"a": Decimal("1.10")}) == '{"a":1.1}'
    assert migration.canonical_json({"a": Decimal("1E+3")}) == '{"a":1000}'


def test_jsonb_key_is_exact_and_numeric_equality_is_stable() -> None:
    from decimal import Decimal

    assert jsonb_identity_key(Decimal("1.0")) == jsonb_identity_key(1)
    assert jsonb_identity_key(Decimal("1E+3")) == jsonb_identity_key(1000)
    assert jsonb_identity_key(Decimal("0.123456789012345678901")) != jsonb_identity_key(
        Decimal("0.123456789012345678902")
    )


def test_main_rolls_back_when_migration_is_refused(monkeypatch: Any) -> None:
    class _Context:
        def __init__(self) -> None:
            self.committed = False
            self.rolled_back = False

        def __enter__(self) -> _Context:
            return self

        def __exit__(self, exc_type: Any, exc: Any, traceback: Any) -> bool:
            if exc_type is None:
                self.committed = True
            else:
                self.rolled_back = True
            return False

    context = _Context()
    monkeypatch.setattr(
        migration,
        "get_postgres_connection",
        lambda _settings: context,
    )

    def _refuse(_connection: Any, *, apply: bool = False) -> dict[str, Any]:
        raise MigrationError("index invalide")

    monkeypatch.setattr(migration, "migrate", _refuse)

    assert migration.main(["--apply"]) == 1
    assert context.committed is False
    assert context.rolled_back is True


def test_main_commits_when_migration_succeeds(monkeypatch: Any) -> None:
    class _Context:
        def __init__(self) -> None:
            self.committed = False

        def __enter__(self) -> _Context:
            return self

        def __exit__(self, exc_type: Any, exc: Any, traceback: Any) -> bool:
            self.committed = exc_type is None
            return False

    context = _Context()
    monkeypatch.setattr(
        migration,
        "get_postgres_connection",
        lambda _settings: context,
    )
    monkeypatch.setattr(
        migration,
        "migrate",
        lambda _connection, *, apply=False: {"already_migrated": True},
    )

    assert migration.main(["--apply"]) == 0
    assert context.committed is True


def test_canonical_rows_detect_legacy_pairs_colliding_with_flags() -> None:
    base = dict(
        model_name="demo",
        gpu_type="demo",
        num_gpus=1,
        max_system_replicas=1,
        runtime_version="demo",
        dataset="demo",
    )
    rows = [
        dict(
            base,
            id=1,
            runtime_config={
                "request_body_amendments": [["x", "0"], ["flag", ""]],
                "max_model_len": None,
            },
        ),
        dict(base, id=2, runtime_config={"request_body_amendments": ["flag", "x=0"]}),
    ]
    canonical, collisions = canonical_rows(_RowsConnection(rows))
    assert canonical[0]["runtime_config_canonical"] == rows[1]["runtime_config"]
    assert collisions == [(1, 2)]
