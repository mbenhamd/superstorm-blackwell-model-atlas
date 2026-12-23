from __future__ import annotations

from typing import Any

import pytest

from scripts.db.create_measurement_history import (
    BACKFILL_SQL,
    DDL_STATEMENTS,
    GRANT_ADVICE,
    TRIGGER_FUNCTION_SQL,
    create_measurement_history,
    main,
)


class _Cursor:
    def __init__(self, connection: _Connection) -> None:
        self.connection = connection

    def execute(self, sql: str, params: tuple[Any, ...] | None = None) -> None:
        self.connection.sql.append(sql)

    def fetchone(self) -> tuple[str]:
        return (self.connection.current_schema,)

    def __enter__(self) -> _Cursor:
        return self

    def __exit__(self, *_: object) -> None:
        return None


class _Connection:
    def __init__(self, current_schema: str = "public") -> None:
        self.current_schema = current_schema
        self.sql: list[str] = []
        self.committed = False
        self.closed = False

    def cursor(self) -> _Cursor:
        return _Cursor(self)

    def commit(self) -> None:
        self.committed = True

    def rollback(self) -> None:
        self.sql.append("ROLLBACK")

    def close(self) -> None:
        self.closed = True


class _Settings:
    postgres_dsn = "dsn"
    postgres_schema = ""


def test_install_is_atomic_and_public_only() -> None:
    connection = _Connection()
    create_measurement_history(connection)
    assert connection.committed
    assert len(connection.sql) == len(DDL_STATEMENTS) + 1
    assert BACKFILL_SQL in connection.sql
    assert connection.closed is False


def test_install_can_rollback_without_commit() -> None:
    connection = _Connection()
    create_measurement_history(connection, commit=False)
    assert not connection.committed
    assert connection.sql[-1] == BACKFILL_SQL


def test_custom_schema_is_rejected_before_connection_use() -> None:
    settings = _Settings()
    settings.postgres_schema = "bench"
    with pytest.raises(ValueError, match="does not support POSTGRES_SCHEMA"):
        create_measurement_history(settings)


def test_non_public_connection_is_rejected() -> None:
    with pytest.raises(ValueError, match="public schema"):
        create_measurement_history(_Connection("bench"))


def test_dry_run_does_not_connect(capsys: pytest.CaptureFixture[str]) -> None:
    assert main([]) == 0
    output = capsys.readouterr().out
    assert "CREATE TABLE IF NOT EXISTS public.measurement_history" in output
    assert "WHERE NOT EXISTS" in output
    assert "measurement_experiment_snapshot" in output
    assert "manifest_sha256" in output
    assert "backfill collision detected" in output
    assert "raw_results" not in output
    assert "runtime_config_sha256" in output
    assert GRANT_ADVICE in output


def test_trigger_reused_metric_id_fails_loudly() -> None:
    assert "source_metric_id BIGINT NOT NULL UNIQUE" in DDL_STATEMENTS[0]
    assert "ON CONFLICT (source_metric_id) DO NOTHING" not in TRIGGER_FUNCTION_SQL


def test_backfill_is_idempotent_but_detects_snapshot_collisions() -> None:
    assert "CREATE TEMP TABLE pg_temp.measurement_history_backfill" in BACKFILL_SQL
    assert "IS DISTINCT FROM" in BACKFILL_SQL
    assert "RAISE EXCEPTION 'measurement history backfill collision detected'" in BACKFILL_SQL
    assert "WHERE NOT EXISTS" in BACKFILL_SQL
    assert "ELSE b.experiment_snapshot - 'manifest_sha256'" in BACKFILL_SQL
