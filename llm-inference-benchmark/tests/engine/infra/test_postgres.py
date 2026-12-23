"""Tests de la discipline de connexion PostgreSQL et des sélections."""

from __future__ import annotations

import re
from collections.abc import Iterator
from typing import Any

import pytest

from apps.engine.infra import postgres
from apps.engine.settings import ProjectSettings


class FakeCursor:
    """Curseur factice qui enregistre la requête exécutée."""

    def __init__(self, rows: list[tuple[Any, ...]]) -> None:
        self.rows = rows
        self.executed: list[str] = []
        self.closed = False

    def execute(self, sql: str, params: object = None) -> None:
        self.executed.append(sql)

    def fetchone(self) -> None:
        return None

    def fetchall(self) -> list[tuple[Any, ...]]:
        return self.rows

    def __enter__(self) -> FakeCursor:
        return self

    def __exit__(self, *exc_info: object) -> None:
        self.closed = True


class FakeConnection:
    """Connexion factice contextuelle."""

    def __init__(self, rows: list[tuple[Any, ...]]) -> None:
        self.cursor_instance = FakeCursor(rows)
        self.closed = False

    def cursor(self) -> FakeCursor:
        return self.cursor_instance

    def __enter__(self) -> FakeConnection:
        return self

    def __exit__(self, *exc_info: object) -> None:
        self.closed = True


@pytest.fixture
def captured_connect(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[tuple[str, dict[str, Any]]]]:
    """Capture les arguments passés à ``psycopg.connect``."""
    calls: list[tuple[str, dict[str, Any]]] = []

    def fake_connect(dsn: str, **kwargs: Any) -> FakeConnection:
        calls.append((dsn, kwargs))
        return FakeConnection([("ligne",)])

    monkeypatch.setattr(postgres.psycopg, "connect", fake_connect)
    yield calls


def test_connection_sets_timeout_and_no_options_without_schema(
    captured_connect: list[tuple[str, dict[str, Any]]],
) -> None:
    settings = ProjectSettings(postgres_dsn="postgresql://user:pass@localhost/bench")
    connection = postgres.get_postgres_connection(settings)

    assert isinstance(connection, FakeConnection)
    assert captured_connect == [
        (
            "postgresql://user:pass@localhost/bench",
            {"connect_timeout": 10},
        )
    ]


def test_connection_adds_search_path_only_when_schema_is_nonempty(
    captured_connect: list[tuple[str, dict[str, Any]]],
) -> None:
    settings = ProjectSettings(
        postgres_dsn="postgresql://user:pass@localhost/bench",
        postgres_schema="benchmark",
    )
    postgres.get_postgres_connection(settings)

    assert captured_connect[0][1] == {
        "connect_timeout": 10,
        "options": "-c search_path=benchmark",
    }


def test_connection_ignores_whitespace_schema(
    captured_connect: list[tuple[str, dict[str, Any]]],
) -> None:
    settings = ProjectSettings(
        postgres_dsn="postgresql://user:pass@localhost/bench",
        postgres_schema="   ",
    )
    postgres.get_postgres_connection(settings)

    assert "options" not in captured_connect[0][1]


def test_connection_rejects_empty_dsn(captured_connect: list[tuple[str, dict[str, Any]]]) -> None:
    settings = ProjectSettings(postgres_dsn="   ")

    with pytest.raises(ValueError, match="POSTGRES_DSN"):
        postgres.get_postgres_connection(settings)
    assert captured_connect == []


def _selected_columns(sql: str) -> list[str]:
    """Extrait les noms de colonnes sélectionnés d'une requête simple."""
    body = sql.split("SELECT", 1)[1].split("FROM", 1)[0]
    return [
        re.split(r"\s+AS\s+", part.strip(), flags=re.IGNORECASE)[-1].strip()
        for part in body.split(",")
    ]


def test_experiments_select_includes_join_id_and_configs() -> None:
    columns = _selected_columns(postgres.EXPERIMENTS_SELECT_SQL)

    assert columns[0] == "id"
    assert len(columns) == 12
    assert "system_config" in columns
    assert "dataset_config" in columns
    assert "runtime_config" in columns
    assert "FROM experiments" in postgres.EXPERIMENTS_SELECT_SQL


def test_metrics_select_prompt_fallback_and_plain_rate_percentiles() -> None:
    sql = postgres.METRICS_SELECT_SQL

    assert "raw_results" in sql
    assert "CASE" in sql
    assert "prompt_tokens_mean" in sql
    for percentile in (
        "prefill_tok_s_p50",
        "prefill_tok_s_p95",
        "output_tok_s_p50",
        "output_tok_s_p95",
        "total_tok_s_p50",
        "total_tok_s_p95",
        "output_tok_s_per_user_p50",
        "output_tok_s_per_user_p95",
    ):
        assert percentile in sql
    assert sql.count("CASE") == 1


def test_fetch_experiments_rows_executes_and_returns_rows(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connection = FakeConnection([("exp",)])
    monkeypatch.setattr(postgres.psycopg, "connect", lambda dsn, **kwargs: connection)

    rows = postgres.fetch_experiments_rows(
        ProjectSettings(
            postgres_dsn="postgresql://user:pass@localhost/bench",
            postgres_metrics_layout="typed",
        )
    )

    assert rows == [("exp",)]
    assert connection.cursor_instance.executed == [
        postgres.METRICS_LAYOUT_SQL,
        postgres.EXPERIMENTS_SELECT_SQL,
    ]
    assert connection.closed
    assert connection.cursor_instance.closed


def test_fetch_metrics_rows_and_models_rows_use_their_sql(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connections: list[FakeConnection] = []

    def fake_connect(dsn: str, **kwargs: Any) -> FakeConnection:
        connection = FakeConnection([("row",)])
        connections.append(connection)
        return connection

    monkeypatch.setattr(postgres.psycopg, "connect", fake_connect)
    settings = ProjectSettings(
        postgres_dsn="postgresql://user:pass@localhost/bench",
        postgres_metrics_layout="typed",
    )

    assert postgres.fetch_metrics_rows(settings) == [("row",)]
    assert postgres.fetch_model_rows(settings) == [("row",)]
    assert connections[0].cursor_instance.executed == [
        postgres.METRICS_LAYOUT_SQL,
        postgres.METRICS_SELECT_SQL,
    ]
    assert connections[1].cursor_instance.executed == [postgres.MODELS_SELECT_SQL]


def test_payload_layout_is_rejected_before_fetching_metrics(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    conn = FakeConnection([])
    monkeypatch.setattr(conn.cursor_instance, "fetchone", lambda: ("generation_metrics",))
    monkeypatch.setattr(postgres, "get_postgres_connection", lambda settings: conn)
    with pytest.raises(postgres.UnsupportedMetricsSchema, match="verified capability mapping"):
        postgres.fetch_metrics_rows(ProjectSettings(postgres_metrics_layout="typed"))
    assert conn.cursor_instance.executed == [postgres.METRICS_LAYOUT_SQL]
