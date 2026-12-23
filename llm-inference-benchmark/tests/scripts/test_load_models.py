from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from scripts.db.load_models import ModelsLoadError, load_models, model_rows

MODELS_FILE = Path(__file__).resolve().parents[2] / "data" / "models" / "models.json"


class _Cursor:
    def __init__(self, connection: _Connection) -> None:
        self.connection = connection

    def __enter__(self) -> _Cursor:
        return self

    def __exit__(self, *args: object) -> None:
        return None

    def execute(self, sql: str, params: tuple[Any, ...]) -> None:
        self.connection.calls.append((sql, params))


class _Connection:
    def __init__(self) -> None:
        self.calls: list[tuple[str, tuple[Any, ...]]] = []
        self.committed = False

    def cursor(self) -> _Cursor:
        return _Cursor(self)

    def commit(self) -> None:
        self.committed = True


def _document() -> dict[str, Any]:
    return json.loads(MODELS_FILE.read_text(encoding="utf-8"))


def test_real_catalog_has_expected_models() -> None:
    rows = model_rows(_document())
    assert len(rows) == 12
    assert rows[0]["key"] == "kimi-k3"
    assert rows[0]["raw"]["key"] == "kimi-k3"


def test_dry_run_does_not_touch_connection() -> None:
    connection = _Connection()
    rows = load_models(connection, _document(), apply=False)
    assert len(rows) == 12
    assert connection.calls == []


def test_apply_upserts_every_model() -> None:
    connection = _Connection()
    load_models(connection, _document(), apply=True)
    assert len(connection.calls) == 12
    assert connection.committed
    sql, params = connection.calls[0]
    assert "ON CONFLICT (key) DO UPDATE" in sql
    assert params[0] == "kimi-k3"
    assert json.loads(params[-4])["key"] == "kimi-k3"


def test_unknown_schema_version_is_refused() -> None:
    document = _document()
    document["schema_version"] = 99
    with pytest.raises(ModelsLoadError, match="version de catalogue"):
        model_rows(document)


def test_duplicate_keys_are_refused() -> None:
    document = _document()
    document["models"] = [document["models"][0], document["models"][0]]
    with pytest.raises(ModelsLoadError, match="dupliquées"):
        model_rows(document)
