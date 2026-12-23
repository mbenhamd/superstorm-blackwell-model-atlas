from __future__ import annotations

from typing import Any

import pytest

from scripts.db.migrate_model_name_soup import (
    ModelNameMigrationError,
    _create_backup,
    build_alias_index,
    canonical_model_name,
    plan,
)


class _Cursor:
    def __init__(self, relation: str | None = None) -> None:
        self.relation = relation
        self.statements: list[tuple[str, tuple[Any, ...] | None]] = []

    def execute(self, sql: str, params: tuple[Any, ...] | None = None) -> _Cursor:
        self.statements.append((sql, params))
        return self

    def fetchone(self) -> dict[str, Any] | None:
        return {"relation": self.relation}


def test_ambiguous_short_alias_does_not_abort_exact_identifiers() -> None:
    document = {
        "models": [
            {"key": "alpha", "name": "Alpha", "hf_id": "org/shared-model"},
            {"key": "beta", "name": "Beta", "hf_id": "other/shared-model"},
        ]
    }
    index = build_alias_index(document)
    assert canonical_model_name("alpha", index) == "alpha"
    assert canonical_model_name("beta", index) == "beta"
    with pytest.raises(ModelNameMigrationError, match="ambigu"):
        canonical_model_name("shared-model", index)


def test_no_update_creates_no_backup() -> None:
    cursor = _Cursor()
    assert _create_backup(cursor, []) is False
    assert cursor.statements == []


def test_existing_backup_is_refused() -> None:
    with pytest.raises(ModelNameMigrationError, match="déjà présente"):
        _create_backup(_Cursor("experiments_backup_model_name_v1"), [{"id": 1}])


def test_backup_is_created_once_for_updates() -> None:
    cursor = _Cursor()
    assert _create_backup(cursor, [{"id": 1}]) is True
    assert len(cursor.statements) == 2
    assert cursor.statements[1][0].startswith("CREATE TABLE experiments_backup_model_name_v1")


class _PlanCursor:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self.rows = rows

    def execute(self, sql: str, params: tuple[Any, ...] | None = None) -> None:
        return None

    def fetchall(self) -> list[dict[str, Any]]:
        return self.rows


class _PlanConnection:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self.rows = rows

    def cursor(self, **_kwargs: Any) -> _PlanCursor:
        return _PlanCursor(self.rows)


def test_plan_detects_jsonb_equivalent_runtime_config_collision() -> None:
    base = {
        "model_name": "m",
        "gpu_type": "MI355X",
        "num_gpus": 8,
        "max_system_replicas": 1,
        "runtime_version": "vllm-0.11",
        "dataset": "unique-prompts",
    }
    rows = [
        {**base, "id": "row-1", "runtime_config": {"a": 1}},
        {**base, "id": "row-2", "runtime_config": {"a": 1.0}},
    ]
    report = plan(_PlanConnection(rows), {"m": "m"})
    assert report["collisions"] == [("row-1", "row-2")]
