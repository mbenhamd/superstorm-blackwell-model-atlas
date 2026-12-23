from __future__ import annotations

from typing import Any

import pytest

from scripts.list_experiment_runs import ListError, _connect, list_runs


class _Cursor:
    def __init__(self, rows: list[dict[str, Any]], captured: dict[str, Any]) -> None:
        self.rows = rows
        self.captured = captured

    def execute(self, sql: str, params: dict[str, Any] | None = None) -> None:
        self.captured["sql"] = sql
        self.captured["params"] = params

    def fetchall(self) -> list[dict[str, Any]]:
        return self.rows


class _Connection:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self.rows = rows
        self.captured: dict[str, Any] = {}

    def cursor(self, row_factory: object = None) -> _Cursor:
        return _Cursor(self.rows, self.captured)


def test_list_runs_passes_filters_and_limit() -> None:
    connection = _Connection(
        [
            {
                "id": "abc",
                "model_name": "Kimi-K3",
                "gpu_type": "MI355X",
                "num_gpus": 8,
                "max_system_replicas": 1,
                "runtime_version": "vllm-0.11",
                "dataset": "unique-prompts",
                "benchmark_tool": "guidellm",
                "run_date": "2026-01-01",
                "metric_levels": 3,
                "min_concurrency": 1,
                "max_concurrency": 8,
            }
        ]
    )
    runs = list_runs(
        connection,
        model_name="Kimi-K3",
        dataset="unique-prompts",
        limit=10,
    )
    assert len(runs) == 1
    assert connection.captured["params"] == {
        "model_name": "Kimi-K3",
        "dataset": "unique-prompts",
        "limit": 10,
    }
    assert "DSN" not in connection.captured["sql"]


def test_limit_is_bounded() -> None:
    with pytest.raises(ListError, match="limit"):
        list_runs(_Connection([]), limit=0)


def test_empty_dsn_is_refused() -> None:
    with pytest.raises(ListError, match="DSN vide"):
        _connect("")
