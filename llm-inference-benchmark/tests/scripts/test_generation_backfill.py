"""PostgreSQL integration coverage for generation-v7 portable backfills."""

from __future__ import annotations

import json
import os
from collections.abc import Iterator
from decimal import Decimal
from pathlib import Path
from typing import Any
from uuid import uuid4

import psycopg
import pytest
from psycopg import sql
from pydantic import SecretStr

from apps.engine.domains.dashboard import catalog
from apps.engine.settings import ProjectSettings
from scripts.backfill_results import (
    BackfillError,
    CollisionError,
    bundle_from_rows,
    export_bundle,
    import_bundle,
    load_bundle,
    normalize_experiment,
)
from scripts.db import create_experiments_table as experiments
from scripts.db import create_metrics_table as metrics
from tests.scripts.test_backfill_results import _experiment, _metric


@pytest.fixture
def target() -> Iterator[tuple[ProjectSettings, str]]:
    dsn = os.getenv("BENCH_BACKFILL_TEST_TARGET_DSN")
    if not dsn:
        pytest.skip("BENCH_BACKFILL_TEST_TARGET_DSN is not configured")
    schema_name = "test_generation_backfill_" + uuid4().hex
    with psycopg.connect(dsn, autocommit=True) as admin:
        admin.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema_name)))
        try:
            settings = ProjectSettings(
                _env_file=None,
                postgres_dsn=SecretStr(dsn),
                postgres_schema=schema_name,
                postgres_metrics_layout="v7",
            )
            with psycopg.connect(dsn, options=f"-c search_path={schema_name}") as connection:
                experiments.create_experiments_table_v7(connection, commit=False)
                metrics.create_metrics_table_v7(connection, commit=False)
            yield settings, schema_name
        finally:
            admin.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema_name)))


def _dsn(settings: ProjectSettings) -> str:
    return str(settings.postgres_dsn.get_secret_value())


def _v7_metric(identity_hash: str, *, concurrency: int = 1) -> dict[str, Any]:
    value = _metric(identity_hash, concurrency=concurrency)
    value.update(
        {
            "ttft_ms": {},
            "itl_ms": {},
            "request_latency_ms": {"p50": None, "p95": Decimal("123.456789012345")},
            "goodput": None,
            "output_tokens_per_sec": None,
            "total_tokens_per_sec": None,
            "duration_s": 0,
        }
    )
    return value


def _bundle(
    tmp_path: Path,
    experiment: dict[str, Any],
    metric: dict[str, Any],
    *,
    source_schema: str = "generation-v7",
    name: str = "bundle",
) -> Path:
    output = tmp_path / name
    bundle_from_rows(
        [experiment],
        [metric],
        output,
        source_schema=source_schema,
    )
    return output


def _counts(settings: ProjectSettings) -> tuple[int, int]:
    with psycopg.connect(_dsn(settings), options=f"-c search_path={settings.postgres_schema}") as c:
        row = c.execute(
            "SELECT (SELECT count(*) FROM experiments), (SELECT count(*) FROM metrics)"
        ).fetchone()
    assert row is not None
    return int(row[0]), int(row[1])


def test_v7_plan_apply_and_replay(target: tuple[ProjectSettings, str], tmp_path: Path) -> None:
    settings, schema = target
    experiment = _experiment()
    identity_hash = normalize_experiment(experiment)["identity_hash"]
    bundle = _bundle(tmp_path, experiment, _v7_metric(identity_hash))
    kwargs: dict[str, Any] = {"schema": schema, "checkpoint_dir": tmp_path / "checkpoints"}

    planned = import_bundle(bundle, _dsn(settings), **kwargs)
    assert planned["applied"] is False
    assert planned["summary"]["new_experiments"] == 1
    assert planned["summary"]["metric_adds"] == 1
    applied = import_bundle(bundle, _dsn(settings), apply=True, **kwargs)
    assert applied["verified"] is True
    replay = import_bundle(bundle, _dsn(settings), apply=True, **kwargs)
    assert replay["summary"]["metric_adds"] == 0
    assert replay["summary"]["metric_identical"] == 1
    assert _counts(settings) == (1, 1)


def test_v7_stale_check_blocks_plan_and_import_but_preserves_export(
    target: tuple[ProjectSettings, str], tmp_path: Path
) -> None:
    settings, schema = target
    experiment = _experiment()
    key = normalize_experiment(experiment)["identity_hash"]
    first = _bundle(tmp_path, experiment, _v7_metric(key))
    import_bundle(first, _dsn(settings), apply=True, schema=schema, checkpoint_dir=tmp_path / "cp")
    with psycopg.connect(_dsn(settings), options=f"-c search_path={schema}") as c:
        c.execute("ALTER TABLE metrics DROP CONSTRAINT metrics_generation_metrics_present")
        c.execute(
            "ALTER TABLE metrics ADD CONSTRAINT metrics_generation_metrics_present CHECK (true)"
        )
    export_bundle(_dsn(settings), tmp_path / "export", schema=schema)
    assert len(load_bundle(tmp_path / "export").metrics) == 1
    more = _bundle(tmp_path, experiment, _v7_metric(key, concurrency=2), name="more")
    for apply in (False, True):
        with pytest.raises(BackfillError, match="Stale generation payload CHECK"):
            import_bundle(
                more, _dsn(settings), apply=apply, schema=schema, checkpoint_dir=tmp_path / "cp2"
            )
    assert _counts(settings) == (1, 1)


def test_v7_exact_jsonb_conflict_refuses_whole_lot(
    target: tuple[ProjectSettings, str], tmp_path: Path
) -> None:
    settings, schema = target
    experiment = _experiment()
    identity_hash = normalize_experiment(experiment)["identity_hash"]
    first = _bundle(tmp_path, experiment, _v7_metric(identity_hash), name="first")
    import_bundle(first, _dsn(settings), apply=True, schema=schema, checkpoint_dir=tmp_path / "cp")
    with psycopg.connect(_dsn(settings), options=f"-c search_path={schema}") as c:
        c.execute(
            "UPDATE metrics SET request_latency_ms = %s::jsonb",
            ('{"p50": null, "p95": 123.45678901234500000001}',),
        )
    second_experiment = _experiment(model_name="another-model")
    second_hash = normalize_experiment(second_experiment)["identity_hash"]
    conflicting = tmp_path / "conflicting"
    bundle_from_rows(
        [experiment, second_experiment],
        [
            _v7_metric(identity_hash)
            | {"request_latency_ms": {"p50": None, "p95": Decimal("123.456789012345")}},
            _v7_metric(second_hash, concurrency=2),
        ],
        conflicting,
        source_schema="generation-v7",
    )
    with pytest.raises(CollisionError):
        import_bundle(
            conflicting,
            _dsn(settings),
            apply=True,
            schema=schema,
            checkpoint_dir=tmp_path / "cp2",
        )
    assert _counts(settings) == (1, 1)
    assert second_hash != identity_hash


def test_v7_rejects_unknown_payload_keys(
    target: tuple[ProjectSettings, str], tmp_path: Path
) -> None:
    experiment = _experiment()
    identity_hash = normalize_experiment(experiment)["identity_hash"]
    with pytest.raises(BackfillError, match="clé non exportable|unknown"):
        _bundle(
            tmp_path,
            experiment,
            _v7_metric(identity_hash) | {"request_latency_ms": {"p95": 1, "future": 2}},
            name="unknown",
        )


def test_v7_embedding_capability_is_a_conflict(
    target: tuple[ProjectSettings, str], tmp_path: Path
) -> None:
    settings, schema = target
    experiment = _experiment()
    identity_hash = normalize_experiment(experiment)["identity_hash"]
    bundle = _bundle(tmp_path, experiment, _v7_metric(identity_hash))
    with psycopg.connect(_dsn(settings), options=f"-c search_path={schema}") as c:
        c.execute(
            "INSERT INTO experiments (model_name, gpu_type, num_gpus, max_system_replicas, "
            "runtime_version, dataset, runtime_config, benchmark_tool, run_date, "
            "system_config, dataset_config, capability) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s::jsonb,%s,%s,%s::jsonb,%s::jsonb,'embedding')",
            (
                experiment["model_name"],
                experiment["gpu_type"],
                experiment["num_gpus"],
                experiment["max_system_replicas"],
                experiment["runtime_version"],
                experiment["dataset"],
                json.dumps(experiment["runtime_config"]),
                experiment["benchmark_tool"],
                experiment["run_date"],
                json.dumps(experiment["system_config"]),
                json.dumps(experiment["dataset_config"]),
            ),
        )
    report = import_bundle(bundle, _dsn(settings), schema=schema, checkpoint_dir=tmp_path / "cp")
    assert report["experiment_conflicts"] == [
        {"identity_hash": identity_hash, "field": "capability"}
    ]
    with pytest.raises(CollisionError):
        import_bundle(
            bundle, _dsn(settings), schema=schema, apply=True, checkpoint_dir=tmp_path / "cp"
        )
    assert _counts(settings) == (1, 0)


def test_typed_v1_bundle_imports_into_real_v7_columns(
    target: tuple[ProjectSettings, str], tmp_path: Path
) -> None:
    settings, schema = target
    experiment = _experiment()

    identity_hash = normalize_experiment(experiment)["identity_hash"]
    metric: dict[str, Any] = _metric(identity_hash) | {
        "requests_per_second": Decimal("12.345678901234567890"),
        "input_tokens_per_sec": Decimal("98.765432109876543210"),
        "output_tokens_per_sec": Decimal("76.543210987654321"),
        "total_tokens_per_sec": Decimal("175.308643097530864210"),
        "goodput": None,
    }
    bundle = _bundle(tmp_path, experiment, metric, source_schema="authoritative-v1", name="typed")
    import_bundle(bundle, _dsn(settings), apply=True, schema=schema, checkpoint_dir=tmp_path / "cp")
    with psycopg.connect(_dsn(settings), options=f"-c search_path={schema}") as c:
        columns = dict(
            c.execute(
                "SELECT column_name, data_type FROM information_schema.columns "
                "WHERE table_name='metrics' AND table_schema=current_schema()"
            ).fetchall()
        )
        row = c.execute("SELECT requests_per_second, input_tokens_per_sec FROM metrics").fetchone()
    out = tmp_path / "reexport"
    export_bundle(_dsn(settings), out, schema=schema)
    transferred = load_bundle(out)
    assert transferred.manifest["schema"] == "generation-v7"
    for field in (
        "requests_per_second",
        "input_tokens_per_sec",
        "output_tokens_per_sec",
        "total_tokens_per_sec",
    ):
        assert transferred.metrics[0][field] == metric[field]
    assert columns["requests_per_second"] == "real"
    assert columns["input_tokens_per_sec"] == "real"
    assert row == (
        pytest.approx(float(metric["requests_per_second"]), rel=1e-6),
        pytest.approx(float(metric["input_tokens_per_sec"]), rel=1e-6),
    )


@pytest.mark.parametrize(
    "field,value",
    [("goodput", 0), ("warmup_duration_s", None), ("cooldown_duration_s", None)],
)
def test_v7_rejects_nonnull_goodput_or_null_phase(
    target: tuple[ProjectSettings, str], tmp_path: Path, field: str, value: Any
) -> None:
    settings, schema = target
    experiment = _experiment()

    identity_hash = normalize_experiment(experiment)["identity_hash"]
    # Keep the legacy typed payload representable; the destination-specific
    # v7 check must reject only the forbidden field under test.
    metric: dict[str, Any] = _metric(identity_hash) | {field: value}
    bundle = _bundle(
        tmp_path,
        experiment,
        metric,
        source_schema="authoritative-v1",
        name=f"bad-{field}",
    )
    with pytest.raises((BackfillError, CollisionError)):
        import_bundle(bundle, _dsn(settings), schema=schema, checkpoint_dir=tmp_path / "cp")
    with pytest.raises((BackfillError, CollisionError)):
        import_bundle(
            bundle,
            _dsn(settings),
            apply=True,
            schema=schema,
            checkpoint_dir=tmp_path / "cp2",
        )


def test_v7_payload_decimal_conflict_and_unrecognized_field(
    target: tuple[ProjectSettings, str], tmp_path: Path
) -> None:
    settings, schema = target
    experiment = _experiment()
    key = normalize_experiment(experiment)["identity_hash"]
    metric = _v7_metric(key) | {"output_tokens_per_sec": Decimal("1.00000000000000000001")}
    original = _bundle(tmp_path, experiment, metric)
    import_bundle(
        original, _dsn(settings), schema=schema, apply=True, checkpoint_dir=tmp_path / "cp"
    )
    changed = _bundle(
        tmp_path,
        experiment,
        metric | {"output_tokens_per_sec": Decimal("1.00000000000000000002")},
        name="changed",
    )
    plan = import_bundle(changed, _dsn(settings), schema=schema)
    assert plan["conflicts"][0]["fields"] == ["output_tokens_per_sec"]
    with psycopg.connect(_dsn(settings), options=f"-c search_path={schema}") as c:
        c.execute(
            """UPDATE metrics SET generation_metrics =
               generation_metrics || '{"future":42}'::jsonb"""
        )
    with pytest.raises(BackfillError, match="Unknown"):
        export_bundle(_dsn(settings), tmp_path / "bad", schema=schema)


def test_v7_yaml_provenance_roundtrip_and_conflict(
    target: tuple[ProjectSettings, str], tmp_path: Path
) -> None:
    settings, schema = target
    experiment = _experiment()
    system = experiment["system_config"]
    system.update(campaign_yaml_sha256="a" * 64, measurement_convention="guidellm-v7-phase-span")
    key = normalize_experiment(experiment)["identity_hash"]
    first = _bundle(tmp_path, experiment, _v7_metric(key))
    import_bundle(first, _dsn(settings), schema=schema, apply=True, checkpoint_dir=tmp_path / "cp")
    export_bundle(_dsn(settings), tmp_path / "exported", schema=schema)
    assert load_bundle(tmp_path / "exported").experiments[0]["system_config"] == system
    system["campaign_yaml_sha256"] = "b" * 64
    second = _bundle(tmp_path, experiment, _v7_metric(key, concurrency=2), name="different-yaml")
    with pytest.raises(CollisionError):
        import_bundle(
            second, _dsn(settings), schema=schema, apply=True, checkpoint_dir=tmp_path / "cp"
        )
    assert _counts(settings) == (1, 1)


@pytest.mark.parametrize(
    "metadata",
    [
        {"campaign_yaml_sha256": "a" * 63},
        {"measurement_convention": "unregistered"},
        {"extras": {"measurement_convention": "guidellm-v7-phase-span"}},
        {"extras": {"campaign_yaml_sha256": "b" * 64}},
    ],
)
def test_generation_provenance_is_closed_and_root_only(metadata: dict[str, Any]) -> None:
    experiment = _experiment()
    experiment["system_config"].update(metadata)
    with pytest.raises(BackfillError):
        normalize_experiment(experiment)


def test_imported_runtime_knobs_remain_distinct_in_catalog(
    target: tuple[ProjectSettings, str], tmp_path: Path
) -> None:
    settings, schema = target
    experiments_to_import = [_experiment(), _experiment()]
    rows = []
    for exp, context in zip(experiments_to_import, (4096, 8192), strict=True):
        exp["runtime_config"]["max_model_len"] = context
        key = normalize_experiment(exp)["identity_hash"]
        rows.append(_metric(key) | {"goodput": None, "prompt_tokens_mean": 100})
    bundle = tmp_path / "runtimes"
    bundle_from_rows(experiments_to_import, rows, bundle, source_schema="generation-v7")
    import_bundle(bundle, _dsn(settings), schema=schema, apply=True, checkpoint_dir=tmp_path / "cp")
    result = catalog.get_benchmark_catalog(settings)
    assert len({exp.deployment_key for exp in result.experiments}) == 2
    assert len(result.metrics) == 2


def test_native_to_double_generation_preserves_exact_common_rates(
    target: tuple[ProjectSettings, str], tmp_path: Path
) -> None:
    settings, schema = target
    experiment = _experiment()
    key = normalize_experiment(experiment)["identity_hash"]
    rate = Decimal("12.345678901234567890")
    first = _bundle(tmp_path, experiment, _v7_metric(key) | {"requests_per_second": rate})
    import_bundle(first, _dsn(settings), schema=schema, apply=True, checkpoint_dir=tmp_path / "cp")
    native = tmp_path / "native"
    export_bundle(_dsn(settings), native, schema=schema)
    with psycopg.connect(_dsn(settings), options=f"-c search_path={schema}") as c:
        c.execute("TRUNCATE metrics, experiments")
        c.execute("ALTER TABLE metrics ALTER COLUMN requests_per_second TYPE double precision")
    import_bundle(
        native, _dsn(settings), schema=schema, apply=True, checkpoint_dir=tmp_path / "cp2"
    )
    out = tmp_path / "double"
    export_bundle(_dsn(settings), out, schema=schema)
    assert load_bundle(out).metrics[0]["requests_per_second"] == rate
    conflict = _bundle(
        tmp_path,
        experiment,
        _v7_metric(key) | {"requests_per_second": Decimal("12.345678901234567891")},
        name="changed",
    )
    assert (
        import_bundle(conflict, _dsn(settings), schema=schema)["summary"]["metric_conflicts"] == 1
    )


@pytest.mark.parametrize("evaluated", [75, 100])
def test_joint_goodput_export_and_replay(
    target: tuple[ProjectSettings, str], tmp_path: Path, evaluated: int
) -> None:
    settings, schema = target
    experiment = _experiment()
    metric = _v7_metric(normalize_experiment(experiment)["identity_hash"])
    metric.update(
        {
            "goodput": {
                "total_requests": 100,
                "evaluated_successful_requests": evaluated,
                "presets": {
                    "classic": {"passing_requests": 50, "attainment_rate": 0.5, "goodput_rps": 2.5}
                },
            },
            "tpot_ms": {"p50": 5.5},
            "output_tokens_per_iteration_mean": 1.5,
            "spec_decode_mean_acceptance_length": 2.25,
            "prefix_cache_hit_rate": 0.0,
        }
    )
    bundle = _bundle(tmp_path, experiment, metric)
    kwargs: dict[str, Any] = {"schema": schema, "checkpoint_dir": tmp_path / "checkpoints"}
    assert import_bundle(bundle, _dsn(settings), apply=True, **kwargs)["verified"]
    export_bundle(_dsn(settings), tmp_path / "export", schema=schema)
    result = load_bundle(tmp_path / "export")
    for field in (
        "goodput",
        "tpot_ms",
        "output_tokens_per_iteration_mean",
        "spec_decode_mean_acceptance_length",
        "prefix_cache_hit_rate",
    ):
        assert result.metrics[0][field] == metric[field]
    replay = import_bundle(tmp_path / "export", _dsn(settings), apply=True, **kwargs)
    assert replay["summary"]["metric_identical"] == 1


@pytest.mark.parametrize(
    "bad",
    [
        1.5,
        {
            "total_requests": 2,
            "evaluated_successful_requests": 2,
            "presets": {
                "classic": {"passing_requests": 1, "attainment_rate": 0.5, "goodput_rps": 1}
            },
        },
    ],
)
def test_bad_joint_goodput_is_refused(tmp_path: Path, bad: object) -> None:
    experiment = _experiment()
    metric = _v7_metric(normalize_experiment(experiment)["identity_hash"])
    with pytest.raises(BackfillError, match="goodput"):
        _bundle(tmp_path, experiment, metric | {"goodput": bad})


@pytest.mark.parametrize(
    ("key", "value"),
    [
        ("spec_decode_mean_acceptance_length", -1),
        ("prefix_cache_hit_rate", 100),
        ("prefix_cache_hit_rate", False),
    ],
)
def test_invalid_telemetry_is_refused(tmp_path: Path, key: str, value: object) -> None:
    experiment = _experiment()
    metric = _v7_metric(normalize_experiment(experiment)["identity_hash"])
    with pytest.raises(BackfillError, match=key):
        _bundle(tmp_path, experiment, metric | {key: value})


@pytest.mark.parametrize("column", ["embedding_metrics", "rerank_metrics", "decision_metrics"])
def test_generation_writer_refuses_mixed_payloads(
    target: tuple[ProjectSettings, str], column: str
) -> None:
    from apps.engine.infra.postgres import (
        UnsupportedMetricsSchema,
        require_generation_metrics,
        require_v7_metrics,
    )

    settings, schema = target
    with psycopg.connect(_dsn(settings), options=f"-c search_path={schema}") as connection:
        connection.execute(
            sql.SQL("ALTER TABLE metrics ADD COLUMN {} jsonb").format(sql.Identifier(column))
        )
        with connection.cursor() as cursor:
            for check in (require_v7_metrics, require_generation_metrics):
                with pytest.raises(UnsupportedMetricsSchema):
                    check(cursor)


def test_backfill_rejects_mixed_console_schema_before_export_or_import(
    target: tuple[ProjectSettings, str], tmp_path: Path
) -> None:
    settings, schema = target
    experiment = _experiment()
    key = normalize_experiment(experiment)["identity_hash"]
    bundle = _bundle(tmp_path, experiment, _v7_metric(key))
    with psycopg.connect(_dsn(settings), options=f"-c search_path={schema}") as connection:
        connection.execute(
            "ALTER TABLE metrics ADD COLUMN input_tokens_per_second double precision"
        )
    with pytest.raises(BackfillError, match="input_tokens_per_second"):
        export_bundle(_dsn(settings), tmp_path / "export", schema=schema)
    for apply in (False, True):
        with pytest.raises(BackfillError, match="input_tokens_per_second"):
            import_bundle(
                bundle, _dsn(settings), apply=apply, schema=schema, checkpoint_dir=tmp_path / "cp"
            )
    assert _counts(settings) == (0, 0)
