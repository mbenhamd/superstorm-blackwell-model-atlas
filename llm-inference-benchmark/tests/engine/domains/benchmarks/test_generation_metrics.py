"""Contract tests for the generation-only payload."""

from dataclasses import fields
from typing import Any

import pytest

from apps.engine.constants import GENERATION_METRIC_COLUMNS, GENERATION_OPTIONAL_FIELDS
from apps.engine.domains.benchmarks import database as db
from apps.engine.infra.postgres import generation_payload_expression
from tests.engine.domains.benchmarks.test_database import _benchmark


def generation_level() -> dict[str, Any]:
    level = _benchmark(concurrency=8, duration=216, successful=432)
    level["scheduler_metrics"] = {"request_start_time": 10, "request_end_time": 370}
    level["metrics"]["inter_token_latency_ms"]["successful"]["percentiles"].update(
        p50=4, p05=2, p95=12
    )
    return level


def test_generation_formulas_and_field_contract() -> None:
    level = generation_level()
    record = db.build_generation_metric(level)
    payload = record.generation_metrics
    assert tuple(field.name for field in fields(payload)) == (
        *GENERATION_METRIC_COLUMNS,
        *GENERATION_OPTIONAL_FIELDS,
    )
    assert tuple(db._generation_metrics_document(payload)) == GENERATION_METRIC_COLUMNS
    assert record.concurrency == 8
    assert record.duration_s == 360
    assert record.requests_per_second == 1.2
    assert record.request_latency_ms["mean"] == 500
    assert payload.output_tok_s_per_user_p50 == 250
    assert payload.output_tok_s_per_user_p95 == 500
    assert payload.output_tok_s_p50 == 18
    assert payload.output_tok_s_p95 == 24
    assert len(db._metric_row_params("experiment", record)) == 13
    typed = db.build_metric_records([level])[0]
    assert (typed.duration_s, typed.requests_per_second) == (360, 1.2)


def test_absent_or_nonpositive_quantiles_and_zero_span() -> None:
    level = generation_level()
    level["scheduler_metrics"]["request_end_time"] = 9
    level["cooldown_duration"] = -3
    level["metrics"]["inter_token_latency_ms"]["successful"]["percentiles"].pop("p05")
    level["metrics"]["output_tokens_per_second"]["successful"]["percentiles"]["p50"] = 0
    level["metrics"]["prompt_token_count"]["successful"]["mean"] = 0
    record = db.build_generation_metric(level)
    doc = db._generation_metrics_document(record.generation_metrics)
    assert record.requests_per_second == record.duration_s == record.cooldown_duration_s == 0
    assert "output_tok_s_per_user_p95" not in doc
    assert "output_tok_s_p50" not in doc
    assert doc["prompt_tokens_mean"] == 0


def test_missing_required_measurement_and_unknown_sql_column() -> None:
    level = generation_level()
    del level["metrics"]["tokens_per_second"]
    with pytest.raises(ValueError, match="mean"):
        db.build_generation_metric(level)
    with pytest.raises(ValueError):
        generation_payload_expression(["goodput"])


def test_level_telemetry_is_scoped_and_unmeasured_fields_are_absent() -> None:
    first, second = generation_level(), generation_level()
    second["config"]["strategy"]["max_concurrency"] = 16
    first["metrics"]["output_tokens_per_iteration"] = {"successful": {"mean": 0}}
    second["metrics"]["output_tokens_per_iteration"] = {"successful": {"mean": 1.5}}
    records = db.build_generation_records(
        [first, second], server_telemetry={8: db.LevelServerTelemetry(2.5, 0.0)}
    )
    a, b = [db._generation_metrics_document(r.generation_metrics) for r in records]
    assert a["spec_decode_mean_acceptance_length"] == 2.5
    assert a["prefix_cache_hit_rate"] == 0
    assert "output_tokens_per_iteration_mean" not in a
    assert b["output_tokens_per_iteration_mean"] == 1.5
    assert "spec_decode_mean_acceptance_length" not in b
    assert "prefix_cache_hit_rate" not in b


@pytest.mark.parametrize("value", [-1.0, float("inf"), float("nan"), True])
def test_server_telemetry_validates_numeric_values(value: float) -> None:
    with pytest.raises(ValueError):
        db.LevelServerTelemetry(spec_decode_mean_acceptance_length=value)
    with pytest.raises(ValueError):
        db.LevelServerTelemetry(prefix_cache_hit_rate=value)
    with pytest.raises(ValueError, match="fraction"):
        db.LevelServerTelemetry(prefix_cache_hit_rate=1.5)
