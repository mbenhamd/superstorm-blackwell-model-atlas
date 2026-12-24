"""Round-trip tests against an isolated schema on an explicit PostgreSQL test DSN."""

from __future__ import annotations

import json
import os
from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path
from typing import Any
from uuid import uuid4

import psycopg
import pytest
from psycopg import sql
from psycopg.conninfo import make_conninfo
from psycopg.types.json import Jsonb
from pydantic import SecretStr

from apps.engine.domains.benchmarks import database as db
from apps.engine.domains.dashboard import catalog
from apps.engine.infra import postgres as pg
from apps.engine.settings import ProjectSettings
from scripts.db import create_experiments_table as experiments
from scripts.db import create_metrics_table as metrics
from scripts.db import migrate_metrics_capability as migration
from tests.engine.domains.benchmarks.test_database import _write_run_folder
from tests.engine.domains.benchmarks.test_generation_metrics import generation_level


@pytest.fixture
def settings() -> Iterator[ProjectSettings]:
    dsn = os.getenv("BENCH_BACKFILL_TEST_TARGET_DSN")
    if not dsn:
        pytest.skip("BENCH_BACKFILL_TEST_TARGET_DSN is not configured")
    name = "test_generation_" + uuid4().hex
    schema = sql.Identifier(name)
    with psycopg.connect(dsn, autocommit=True) as admin:
        admin.execute(sql.SQL("CREATE SCHEMA {}").format(schema))
        try:
            yield ProjectSettings(
                postgres_dsn=SecretStr(dsn), postgres_schema=name, postgres_metrics_layout="v7"
            )
        finally:
            admin.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(schema))
            catalog.reset_catalog_cache()


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    path = _write_run_folder(tmp_path)
    (path / db.BENCHMARKS_FILE_NAME).write_text(json.dumps({"benchmarks": [generation_level()]}))
    return path


def _typed(settings: ProjectSettings) -> ProjectSettings:
    return settings.model_copy(update={"postgres_metrics_layout": "typed"})


def _create(settings: ProjectSettings, folder: Path) -> None:
    with pg.get_postgres_connection(settings) as connection:
        if settings.postgres_metrics_layout == "typed":
            experiments.create_experiments_table(connection, commit=False)
            metrics.create_metrics_table(connection, commit=False)
        else:
            experiments.create_experiments_table_v7(connection, commit=False)
            metrics.create_metrics_table_v7(connection, commit=False)
    db.write_results_to_database(folder, settings)


def _metric(settings: ProjectSettings) -> dict[str, Any]:
    rows = pg.fetch_metrics_rows(settings)
    assert len(rows) == 1 and isinstance(rows[0], dict)
    return rows[0]


def test_fresh_generation_database(settings: ProjectSettings, folder: Path) -> None:
    _create(settings, folder)
    db.assert_database_readable(settings)
    db.write_results_to_database(folder, settings)
    projected = pg.fetch_experiments_rows(settings)[0]
    assert isinstance(projected, dict) and len(projected) == 12
    assert "model_name" in projected and isinstance(projected["runtime_config"], dict)
    row = _metric(settings)
    assert row["requests_per_second"] == pytest.approx(1.2)
    assert row["output_tok_s_per_user_p95"] == 500
    assert row["ttft_ms"]["p95"] == 12
    assert row["prompt_tokens_mean"] == 128
    result = catalog.get_benchmark_catalog(settings)
    assert len(result.experiments) == 1
    experiment = result.experiments[0]
    assert isinstance(experiment, catalog.CatalogExperiment)
    assert experiment.model and experiment.runtime_config
    assert result.metrics[experiment.deployment_key][0].concurrency == 8
    with pytest.raises(pg.UnsupportedMetricsSchema):
        pg.fetch_metrics_rows(_typed(settings))
    with pg.get_postgres_connection(settings) as connection:
        connection.execute("UPDATE experiments SET capability='embedding'")
    assert pg.fetch_experiments_rows(settings) == pg.fetch_metrics_rows(settings) == []
    with pytest.raises(db.CellConflictError, match="capability"):
        db.write_results_to_database(folder, settings)
    with pytest.raises(RuntimeError, match="capabilities"):
        migration.run_migration(settings, rollback=True)


def test_payload_check_and_prompt_fallback(settings: ProjectSettings, folder: Path) -> None:
    _create(settings, folder)
    for invalid in (
        None,
        Jsonb(None),
        Jsonb([]),
        Jsonb({"ttft_ms": 4}),
        Jsonb({"output_tok_s_p50": "fast"}),
        Jsonb({"prompt_tokens_mean": None}),
    ):
        with (
            pytest.raises(psycopg.errors.CheckViolation),
            pg.get_postgres_connection(settings) as c,
        ):
            c.execute("UPDATE metrics SET generation_metrics = %s", (invalid,))
    for payload, expected in (({}, 91), ({"prompt_tokens_mean": 0}, 0)):
        with pg.get_postgres_connection(settings) as c:
            raw = {"metrics": {"prompt_token_count": {"successful": {"mean": 91}}}}
            c.execute(
                "UPDATE metrics SET generation_metrics = %s, raw_results = %s",
                (Jsonb(payload), Jsonb(raw)),
            )
        assert _metric(settings)["prompt_tokens_mean"] == expected
    with pytest.raises(RuntimeError, match="lack required keys"):
        migration.run_migration(settings, rollback=True)
    with pg.get_postgres_connection(settings) as c:
        c.execute("ALTER TABLE metrics DROP CONSTRAINT metrics_generation_metrics_present")
        c.execute(
            "UPDATE metrics SET generation_metrics = %s",
            (Jsonb({"prompt_tokens_mean": "wrong", "output_tokens_per_sec": []}),),
        )
        row = c.execute(pg.GENERATION_METRICS_SELECT_SQL).fetchone()
        assert row is not None and row[-1] is None and row[7] is None
    with pytest.raises(pg.UnsupportedMetricsSchema):
        pg.fetch_metrics_rows(settings)


def test_stale_check_blocks_preflight_and_writes_before_replacement(
    settings: ProjectSettings, folder: Path
) -> None:
    _create(settings, folder)
    with pg.get_postgres_connection(settings) as c:
        c.execute("ALTER TABLE metrics DROP CONSTRAINT metrics_generation_metrics_present")
        c.execute(
            "ALTER TABLE metrics ADD CONSTRAINT metrics_generation_metrics_present "
            "CHECK (generation_metrics IS NOT NULL)"
        )
        before = c.execute("SELECT id, generation_metrics FROM metrics").fetchall()
    with pytest.raises(pg.UnsupportedMetricsSchema, match="Stale"):
        db.assert_database_readable(settings)
    with pytest.raises(pg.UnsupportedMetricsSchema, match="Stale"):
        db.write_results_to_database(folder, settings)
    assert _metric(settings)["concurrency"] == 8
    with pg.get_postgres_connection(settings) as c:
        assert c.execute("SELECT id, generation_metrics FROM metrics").fetchall() == before
    migration.run_migration(settings, execute=True)
    db.assert_database_readable(settings)


def test_typed_preflight_checks_experiment_write_columns(
    settings: ProjectSettings, folder: Path
) -> None:
    typed = _typed(settings)
    _create(typed, folder)
    db.assert_database_readable(typed)
    with pg.get_postgres_connection(typed) as c:
        c.execute("ALTER TABLE experiments RENAME COLUMN updated_at TO legacy_timestamp")
    with pytest.raises(ValueError, match="experiments and metrics"):
        db.assert_database_readable(typed)


@pytest.mark.parametrize("layout", ["v7", "typed"])
def test_preflight_requires_an_immediate_seven_axis_upsert_index(
    settings: ProjectSettings, folder: Path, layout: str
) -> None:
    if layout == "typed":
        settings = _typed(settings)
    _create(settings, folder)
    # Resolve experiments via the second schema and forbid writes during the probe.
    dsn = make_conninfo(
        settings.postgres_dsn.get_secret_value(),
        options=f"-c search_path=pg_catalog,{settings.postgres_schema} "
        "-c default_transaction_read_only=on",
    )
    readonly = settings.model_copy(update={"postgres_schema": "", "postgres_dsn": SecretStr(dsn)})
    db.assert_database_readable(readonly)
    with pg.get_postgres_connection(settings) as c:
        if layout == "typed":
            c.execute("DROP INDEX experiments_seven_axis_key")
        else:
            row = c.execute(
                "SELECT conname FROM pg_constraint WHERE conrelid='experiments'::regclass "
                "AND contype='u'"
            ).fetchone()
            assert row is not None
            c.execute(
                sql.SQL("ALTER TABLE experiments DROP CONSTRAINT {}").format(sql.Identifier(row[0]))
            )
    with pytest.raises(pg.UnsupportedMetricsSchema, match="seven identity columns"):
        db.assert_database_readable(readonly)

    with pg.get_postgres_connection(settings) as c:
        c.execute("""CREATE INDEX nonunique_identity ON experiments (
            model_name, gpu_type, num_gpus, max_system_replicas, runtime_version, dataset,
            runtime_config)""")
        c.execute("""CREATE UNIQUE INDEX partial_identity ON experiments (
            model_name, gpu_type, num_gpus, max_system_replicas, runtime_version, dataset,
            runtime_config) WHERE num_gpus > 0""")
        c.execute("""CREATE UNIQUE INDEX expression_identity ON experiments (
            lower(model_name), gpu_type, num_gpus, max_system_replicas, runtime_version, dataset,
            runtime_config)""")
        c.execute("""CREATE UNIQUE INDEX wrong_identity ON experiments (
            model_name, gpu_type, num_gpus, max_system_replicas, runtime_version, dataset,
            benchmark_tool) INCLUDE (runtime_config)""")
    with pytest.raises(pg.UnsupportedMetricsSchema, match="seven identity columns"):
        db.assert_database_readable(readonly)

    with pg.get_postgres_connection(settings) as c:
        c.execute("""ALTER TABLE experiments ADD CONSTRAINT delayed UNIQUE (
            model_name, gpu_type, num_gpus, max_system_replicas, runtime_version, dataset,
            runtime_config) DEFERRABLE INITIALLY DEFERRED""")
    with pytest.raises(pg.UnsupportedMetricsSchema, match="deferrable"):
        db.assert_database_readable(readonly)
    with pg.get_postgres_connection(settings) as c:
        c.execute("""CREATE UNIQUE INDEX reordered ON experiments (
            runtime_config, dataset, runtime_version, max_system_replicas, num_gpus, gpu_type,
            model_name) INCLUDE (benchmark_tool)""")
    # ON CONFLICT infers both indexes and cannot use the deferrable one.
    with pytest.raises(pg.UnsupportedMetricsSchema, match="deferrable"):
        db.assert_database_readable(readonly)
    with pg.get_postgres_connection(settings) as c:
        c.execute("ALTER TABLE experiments DROP CONSTRAINT delayed")
    db.assert_database_readable(readonly)
    db.write_results_to_database(folder, settings)


def test_typed_round_trip_preserves_values(settings: ProjectSettings, folder: Path) -> None:
    _create(_typed(settings), folder)
    with pg.get_postgres_connection(settings) as c:
        c.execute("""UPDATE metrics SET output_tokens_per_sec=17.0123456789,
                     ttft_ms=ttft_ms || '{"p99":null}'::jsonb, total_tok_s_p95=NULL,
                     prompt_tokens_mean=NULL, raw_results='{"prompt_tokens_mean":128}'::jsonb""")
        before = c.execute("SELECT to_jsonb(m) FROM metrics m").fetchone()
    migration.run_migration(settings)
    with pg.get_postgres_connection(settings) as c:
        assert "generation_metrics" not in migration.table_column_types(c, "metrics")
        assert "capability" not in migration.table_column_types(c, "experiments")
    for _ in range(2):
        migration.run_migration(settings, execute=True)
    assert _metric(settings)["output_tokens_per_sec"] == 17.0123456789
    assert _metric(settings)["ttft_ms"]["p99"] is None
    assert _metric(settings)["prompt_tokens_mean"] == 128
    for _ in range(2):
        migration.run_migration(settings, rollback=True)
    with pg.get_postgres_connection(settings) as c:
        assert c.execute("SELECT to_jsonb(m) FROM metrics m").fetchone() == before
        metrics.validate_metrics_schema(c)
        experiments.validate_experiments_schema(c)


def test_migration_refuses_data_loss(settings: ProjectSettings, folder: Path) -> None:
    _create(_typed(settings), folder)
    with pg.get_postgres_connection(settings) as c:
        c.execute("UPDATE metrics SET goodput = 0")
    with pytest.raises(RuntimeError, match="goodput"):
        migration.run_migration(settings, execute=True)
    with pg.get_postgres_connection(settings) as c:
        assert "capability" not in migration.table_column_types(c, "experiments")
        c.execute("UPDATE metrics SET goodput = NULL")
        with pytest.raises(pg.UnsupportedMetricsSchema, match="non-v7"):
            metrics.create_metrics_table_v7(c, commit=False)
        with pytest.raises(pg.UnsupportedMetricsSchema, match="non-v7"):
            experiments.create_experiments_table_v7(c, commit=False)
        migration.add_generation_metrics_column(c)
        c.execute("UPDATE metrics SET generation_metrics = '{}'::jsonb")
    with pytest.raises(RuntimeError, match="parity"):
        migration.run_migration(settings, execute=True)
    with pg.get_postgres_connection(settings) as c:
        assert c.execute("SELECT generation_metrics FROM metrics").fetchone() == ({},)
        c.execute("ALTER TABLE metrics DROP COLUMN itl_ms")
    with pytest.raises(RuntimeError, match="partial"):
        migration.run_migration(settings, execute=True)


def test_native_real_rollback_and_unrecognized_keys(
    settings: ProjectSettings, folder: Path
) -> None:
    _create(settings, folder)
    with pg.get_postgres_connection(settings) as c:
        c.execute("""UPDATE metrics SET generation_metrics =
                     generation_metrics || '{"future":42}'::jsonb""")
    with pytest.raises(RuntimeError, match="unknown generation keys"):
        migration.run_migration(settings, rollback=True)
    with pg.get_postgres_connection(settings) as c:
        c.execute("UPDATE metrics SET generation_metrics = generation_metrics - 'future'")
    migration.run_migration(settings, rollback=True)
    with pg.get_postgres_connection(settings) as c:
        assert migration.table_column_types(c, "metrics")["output_tokens_per_sec"] == "real"
    migration.run_migration(settings, execute=True)
    assert _metric(settings)["output_tok_s_per_user_p95"] == 500


def test_native_rollback_refuses_rounding(settings: ProjectSettings, folder: Path) -> None:
    _create(settings, folder)
    with pg.get_postgres_connection(settings) as c:
        c.execute("""UPDATE metrics SET generation_metrics = generation_metrics ||
                 '{"output_tokens_per_sec":1.23456789012345}'::jsonb""")
    with pytest.raises(RuntimeError, match="precision"):
        migration.run_migration(settings, rollback=True)
    assert _metric(settings)["output_tokens_per_sec"] == 1.23456789012345


def test_configurations_remain_distinct(settings: ProjectSettings, folder: Path) -> None:
    _create(settings, folder)
    record = db.build_experiment_record_from_run_folder(folder, postgres_metrics_layout="v7")
    updated = replace(record, system_config={**record.system_config, "max_num_seqs": 987})
    db.write_records([updated], settings)
    result = catalog.get_benchmark_catalog(settings)
    assert len(result.experiments) == len(result.metrics) == 2
    assert all(len(rows) == 1 for rows in result.metrics.values())


def test_migration_will_not_wait_for_active_reader(settings: ProjectSettings, folder: Path) -> None:
    _create(_typed(settings), folder)
    with pg.get_postgres_connection(settings) as c:
        c.execute("SELECT id FROM experiments")
        with pytest.raises(psycopg.errors.LockNotAvailable):
            migration.run_migration(settings, execute=True)
    assert pg.fetch_metrics_rows(_typed(settings))
