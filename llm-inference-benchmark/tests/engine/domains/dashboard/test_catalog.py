"""Tests de la couche de lecture du tableau de bord (étape 035)."""

from __future__ import annotations

import json
import logging
from typing import Any

import pytest

from apps.engine.domains.dashboard import catalog as catalog_module
from apps.engine.domains.dashboard.catalog import (
    get_benchmark_catalog,
    get_experiment_metrics,
    reset_catalog_cache,
)
from apps.engine.domains.dashboard.deployment_config import (
    DeploymentConfigQuery,
    build_deployment_config,
    build_serve_command,
)


class _Settings:
    postgres_dsn = "postgresql://example/db"
    postgres_schema = "public"


def _experiment_row(**overrides: Any) -> tuple[Any, ...]:
    values: dict[str, Any] = {
        "id": "00000000-0000-0000-0000-000000000001",
        "model": "qwen3-8-fp8",
        "gpu_type": "B300",
        "num_gpus": 2,
        "max_system_replicas": 1,
        "runtime_version": "vllm-openai-v0.8.1",
        "dataset": "chat-short",
        "runtime_config": "tp2-fp8",
        "benchmark_tool": "guidellm",
        "run_date": "2026-01-02",
        "system_config": {
            "model": "Qwen/Qwen3-8",
            "runtime_version": "vllm-openai-v0.8.1",
            "tensor_parallel_size": 2,
            "max_model_len": 8192,
            "gpu_memory_utilization": 0.9,
            "quantization": "fp8",
        },
        "dataset_config": {"prompt_tokens": 512},
    }
    values.update(overrides)
    return tuple(values.values())


def _latency(p50: float, p95: float, p99: float = 0.0) -> dict[str, float]:
    return {"mean": p50, "p50": p50, "p95": p95, "p99": p99}


def _metric_row(
    experiment_id: str = "00000000-0000-0000-0000-000000000001",
    concurrency: int = 1,
    **overrides: Any,
) -> tuple[Any, ...]:
    values: dict[str, Any] = {
        "experiment_id": experiment_id,
        "concurrency": concurrency,
        "ttft_ms": _latency(10.0, 20.0),
        "itl_ms": _latency(2.0, 4.0),
        "request_latency_ms": _latency(100.0, 200.0),
        "goodput": 1.0,
        "requests_per_second": 2.0,
        "input_tokens_per_sec": 100.0,
        "output_tokens_per_sec": 50.0,
        "total_tokens_per_sec": 150.0,
        "successful_requests": 10,
        "errored_requests": 0,
        "incomplete_requests": 0,
        "duration_s": 10.0,
        "warmup_duration_s": 1.0,
        "cooldown_duration_s": 1.0,
        "raw_results": {},
        "prompt_tokens_mean": 512,
        "prefill_tok_s_p50": 1000.0,
        "prefill_tok_s_p95": 900.0,
        "output_tok_s_p50": 100.0,
        "output_tok_s_p95": 90.0,
        "total_tok_s_p50": 1100.0,
        "total_tok_s_p95": 990.0,
        "output_tok_s_per_user_p50": 50.0,
        "output_tok_s_per_user_p95": 45.0,
    }
    values.update(overrides)
    return tuple(values.values())


@pytest.fixture(autouse=True)
def _reset() -> None:
    reset_catalog_cache()
    catalog_module._LOGGED_BAD_ROWS.clear()


def test_missing_percentiles_and_counters_stay_unknown(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    experiment = _experiment_row()
    metric = _metric_row(
        ttft_ms={"p99": 99.0},
        itl_ms={"mean": 2.0},
        successful_requests=None,
        errored_requests=None,
        incomplete_requests=None,
    )
    monkeypatch.setattr(catalog_module, "fetch_experiments_rows", lambda settings: [experiment])
    monkeypatch.setattr(catalog_module, "fetch_metrics_rows", lambda settings: [metric])

    catalog = get_benchmark_catalog(_Settings())

    row = catalog.metrics[catalog.experiments[0].deployment_key][0]
    assert row.ttft.p50 is None
    assert row.ttft.p95 is None
    assert row.ttft.p99 == 99.0
    assert row.itl.p50 is None
    assert row.itl.p95 is None
    assert row.success is False


def test_catalog_is_read_once_and_indexes_metrics(monkeypatch: pytest.MonkeyPatch) -> None:
    experiment = _experiment_row()
    metric = _metric_row()
    calls = {"experiments": 0, "metrics": 0}

    def fake_experiments(settings: Any) -> list[tuple[Any, ...]]:
        calls["experiments"] += 1
        return [experiment]

    def fake_metrics(settings: Any) -> list[tuple[Any, ...]]:
        calls["metrics"] += 1
        return [metric]

    monkeypatch.setattr(catalog_module, "fetch_experiments_rows", fake_experiments)
    monkeypatch.setattr(catalog_module, "fetch_metrics_rows", fake_metrics)

    first = get_benchmark_catalog(_Settings())
    second = get_benchmark_catalog(_Settings())

    assert first is second
    assert calls == {"experiments": 1, "metrics": 1}
    assert len(first.experiments) == 1
    summary = first.experiments[0]
    assert summary.model == "qwen3-8-fp8"
    assert summary.deployment_key == "qwen3-8-fp8_1x2xB300_vllm-openai-v0.8.1"
    assert first.metrics[summary.deployment_key][0].concurrency == 1
    assert first.metrics[summary.deployment_key][0].ttft.p50 == 10.0


def test_recorded_mean_aggregate_rates_win_over_percentile_backfills(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        catalog_module, "fetch_experiments_rows", lambda settings: [_experiment_row()]
    )
    monkeypatch.setattr(
        catalog_module,
        "fetch_metrics_rows",
        lambda settings: [
            _metric_row(
                output_tokens_per_sec=61.0,
                output_tok_s_p50=99.0,
                total_tokens_per_sec=161.0,
                total_tok_s_p50=199.0,
            )
        ],
    )

    row = get_benchmark_catalog(_Settings()).metrics[
        get_benchmark_catalog(_Settings()).experiments[0].deployment_key
    ][0]

    assert row.output_tokens_per_second == 61.0
    assert row.total_tokens_per_second == 161.0


def test_recorded_mean_zero_is_not_replaced_by_percentile_backfill(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        catalog_module, "fetch_experiments_rows", lambda settings: [_experiment_row()]
    )
    monkeypatch.setattr(
        catalog_module,
        "fetch_metrics_rows",
        lambda settings: [
            _metric_row(
                input_tokens_per_sec=0.0,
                prefill_tok_s_p50=123.0,
                output_tokens_per_sec=0.0,
                output_tok_s_p50=99.0,
                total_tokens_per_sec=0.0,
                total_tok_s_p50=199.0,
            )
        ],
    )

    catalog = get_benchmark_catalog(_Settings())
    row = catalog.metrics[catalog.experiments[0].deployment_key][0]

    assert row.prefill_tokens_per_second == 0.0
    assert row.output_tokens_per_second == 0.0
    assert row.total_tokens_per_second == 0.0


def test_bad_experiment_row_is_skipped_and_logged_once(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(
        catalog_module,
        "fetch_experiments_rows",
        lambda settings: [_experiment_row(), ("", "", 0, 0, "", "", "", "", None, {}, {})],
    )
    monkeypatch.setattr(catalog_module, "fetch_metrics_rows", lambda settings: [])
    caplog.set_level(logging.WARNING)

    catalog = get_benchmark_catalog(_Settings())

    assert len(catalog.experiments) == 1
    assert "ligne expérience ignorée" in caplog.text


def test_unreadable_database_yields_empty_catalog(monkeypatch: pytest.MonkeyPatch) -> None:
    def fail(settings: Any) -> list[tuple[Any, ...]]:
        raise RuntimeError("base indisponible")

    monkeypatch.setattr(catalog_module, "fetch_experiments_rows", fail)
    monkeypatch.setattr(catalog_module, "fetch_metrics_rows", fail)

    catalog = get_benchmark_catalog(_Settings())

    assert catalog.experiments == []
    assert catalog.metrics == {}


def test_get_experiment_metrics_accepts_summary_and_identifier(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    experiment = _experiment_row()
    metric = _metric_row()
    monkeypatch.setattr(catalog_module, "fetch_experiments_rows", lambda settings: [experiment])
    monkeypatch.setattr(catalog_module, "fetch_metrics_rows", lambda settings: [metric])
    catalog = get_benchmark_catalog(_Settings())

    summary = catalog.experiments[0]
    assert get_experiment_metrics(_Settings(), summary) == catalog.metrics[summary.deployment_key]
    assert get_experiment_metrics(_Settings(), summary.deployment_key)
    assert get_experiment_metrics(_Settings(), experiment_id="00000000-0000-0000-0000-000000000001")


def test_metric_row_failure_does_not_remove_experiment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        catalog_module, "fetch_experiments_rows", lambda settings: [_experiment_row()]
    )
    monkeypatch.setattr(
        catalog_module,
        "fetch_metrics_rows",
        lambda settings: [("00000000-0000-0000-0000-000000000001",)],
    )

    catalog = get_benchmark_catalog(_Settings())

    assert len(catalog.experiments) == 1
    assert catalog.metrics == {}


def test_vllm_serve_command_uses_exact_arguments() -> None:
    experiment = {
        "model": "Qwen/Qwen3-8",
        "runtime_version": "vllm-openai-v0.8.1",
        "system_config": {
            "model": "Qwen/Qwen3-8",
            "tensor_parallel_size": 2,
            "max_model_len": 8192,
            "gpu_memory_utilization": 0.9,
            "quantization": "fp8",
            "speculative_method": "eagle",
            "speculative_depth": 3,
        },
    }

    assert build_serve_command(experiment) == (
        "vllm serve Qwen/Qwen3-8 \\\n"
        "  --tensor-parallel-size 2 \\\n"
        "  --max-model-len 8192 \\\n"
        "  --gpu-memory-utilization 0.9 \\\n"
        '  --speculative-config \'{"method":"eagle","num_speculative_tokens":3}\' \\\n'
        "  --quantization fp8"
    )


def test_sglang_serve_command_starts_with_model_path() -> None:
    experiment = {
        "model": "Qwen/Qwen3-8",
        "runtime_version": "sglang-v0.5.23",
        "system_config": {
            "model": "Qwen/Qwen3-8",
            "tensor_parallel_size": 2,
            "max_model_len": 8192,
            "gpu_memory_utilization": 0.9,
            "quantization": "fp8",
            "extra_args": {"reasoning_parser": "qwen", "trust_remote_code": True},
        },
    }

    assert build_serve_command(experiment) == (
        "python -m sglang.launch_server \\\n"
        "  --model-path Qwen/Qwen3-8 \\\n"
        "  --tp-size 2 \\\n"
        "  --context-length 8192 \\\n"
        "  --mem-fraction-static 0.9 \\\n"
        "  --quantization fp8 \\\n"
        "  --reasoning-parser qwen \\\n"
        "  --trust-remote-code"
    )


def test_shell_quoting_handles_spaces_and_quotes() -> None:
    experiment = {
        "model": "org/model with space",
        "runtime_version": "vllm-v1",
        "system_config": {"extra_args": {"tokenizer": "a'b"}},
    }

    command = build_serve_command(experiment)

    assert "'org/model with space'" in command
    assert "--tokenizer 'a'\\''b'" in command


def test_build_deployment_config_groups_legacy_labels() -> None:
    catalog = {
        "experiments": [
            {
                "model": "m",
                "runtime_version": "vllm-v1",
                "gpu_type": "B300",
                "num_gpus": 2,
                "max_system_replicas": 1,
                "runtime_config": "tp2",
                "system_config": {"model": "org/m", "tensor_parallel_size": 2},
            },
            {
                "model": "m",
                "runtime_version": "vllm-v1",
                "gpu_type": "B300",
                "num_gpus": 2,
                "max_system_replicas": 1,
                "runtime_config": "legacy-tp2",
                "system_config": {"model": "org/m", "tensor_parallel_size": 2},
            },
        ]
    }

    result = build_deployment_config(
        DeploymentConfigQuery(model="m", runtime_version="vllm-v1"), catalog
    )

    assert result.deployment_key == "m_1x2xB300_vllm-v1"
    assert [config.runtime_config for config in result.configs] == ["legacy-tp2", "tp2"]
    assert result.configs[0].serve_command == "vllm serve org/m \\\n  --tensor-parallel-size 2"
    assert result.serve_command == result.configs[0].serve_command


def test_deployment_config_unknown_key_returns_no_configs() -> None:
    catalog = {
        "experiments": [
            {
                "model": "m",
                "runtime_version": "vllm-v1",
                "gpu_type": "B300",
                "num_gpus": 2,
                "max_system_replicas": 1,
                "runtime_config": "tp2",
                "system_config": {"model": "org/m", "tensor_parallel_size": 2},
            }
        ]
    }

    result = build_deployment_config(DeploymentConfigQuery(deployment_key="absent"), catalog)

    assert result.deployment_key == "absent"
    assert result.configs == []
    assert result.serve_command == ""


def test_deployment_config_query_accepts_camel_case() -> None:
    query = DeploymentConfigQuery.model_validate(
        {"runtimeVersion": "vllm-v1", "numGpus": 2, "maxSystemReplicas": 1}
    )

    assert query.runtime_version == "vllm-v1"
    assert query.num_gpus == 2
    assert query.max_system_replicas == 1


def test_extra_arguments_are_passed_through_without_secrets() -> None:
    experiment = {
        "model": "org/m",
        "runtime_version": "vllm-v1",
        "system_config": {
            "extra_args": {
                "enable-auto-tool-choice": True,
                "api_key": "do-not-render",
                "tool-call-parser": "hermes",
            }
        },
    }

    command = build_serve_command(experiment)

    assert "--enable-auto-tool-choice" in command
    assert "--tool-call-parser hermes" in command
    assert "do-not-render" not in command
    assert json.dumps({}) not in command


def test_metric_rows_join_by_uuid_and_keep_goodput(monkeypatch: pytest.MonkeyPatch) -> None:
    experiments = [_experiment_row(id="first"), _experiment_row(id="second", model="other")]
    metrics = [
        _metric_row("second", goodput=0),
        _metric_row("first", goodput=None),
        _metric_row("orphan", goodput=9),
    ]
    monkeypatch.setattr(catalog_module, "fetch_experiments_rows", lambda settings: experiments)
    monkeypatch.setattr(catalog_module, "fetch_metrics_rows", lambda settings: metrics)
    catalog = get_benchmark_catalog(_Settings())
    assert [catalog.metrics[e.deployment_key][0].goodput for e in catalog.experiments] == [None, 0]
    assert all(len(rows) == 1 for rows in catalog.metrics.values())


def test_retry_after_transient_metric_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = 0

    def flaky(settings: Any) -> list[tuple[Any, ...]]:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise OSError("test")
        return [_metric_row()]

    monkeypatch.setattr(
        catalog_module, "fetch_experiments_rows", lambda settings: [_experiment_row()]
    )
    monkeypatch.setattr(catalog_module, "fetch_metrics_rows", flaky)
    assert not get_benchmark_catalog(_Settings()).metrics
    assert get_benchmark_catalog(_Settings()).metrics


def test_null_prompt_tokens_mean_isolates_metric_row_instead_of_zero(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    monkeypatch.setattr(
        catalog_module, "fetch_experiments_rows", lambda settings: [_experiment_row()]
    )
    monkeypatch.setattr(
        catalog_module,
        "fetch_metrics_rows",
        lambda settings: [
            _metric_row(concurrency=1, prompt_tokens_mean=None),
            _metric_row(concurrency=2, prompt_tokens_mean=0.4),
            _metric_row(concurrency=4, prompt_tokens_mean=0.5),
            _metric_row(concurrency=8, prompt_tokens_mean=512),
            # Un palier totalement en échec (0 succès) reste conservé pour la saturation SLO.
            _metric_row(
                concurrency=16,
                prompt_tokens_mean=0.0,
                successful_requests=0,
                errored_requests=4,
            ),
        ],
    )
    caplog.set_level(logging.WARNING)

    catalog = get_benchmark_catalog(_Settings())

    deployment = catalog.experiments[0].deployment_key
    assert [row.concurrency for row in catalog.metrics[deployment]] == [8, 16]
    assert catalog.metrics[deployment][1].success is False
    assert "prompt_tokens_mean" in caplog.text


def test_explicit_zero_rate_percentile_is_preserved(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        catalog_module, "fetch_experiments_rows", lambda settings: [_experiment_row()]
    )
    monkeypatch.setattr(
        catalog_module,
        "fetch_metrics_rows",
        lambda settings: [
            _metric_row(prefill_tok_s_p50=0.0, input_tokens_per_sec=1234.0),
        ],
    )

    catalog = get_benchmark_catalog(_Settings())

    row = catalog.metrics[catalog.experiments[0].deployment_key][0]
    assert row.prefill_tokens_per_second == 1234.0


def test_stale_catalog_is_served_on_transient_refresh_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    now = [100.0]
    monkeypatch.setattr(catalog_module, "monotonic", lambda: now[0])
    calls = {"experiments": 0}

    def flaky_experiments(settings: Any) -> list[tuple[Any, ...]]:
        calls["experiments"] += 1
        if calls["experiments"] == 2:
            raise OSError("pg hiccup")
        return [_experiment_row(model=f"m-{calls['experiments']}")]

    monkeypatch.setattr(catalog_module, "fetch_experiments_rows", flaky_experiments)
    monkeypatch.setattr(catalog_module, "fetch_metrics_rows", lambda settings: [_metric_row()])

    first = get_benchmark_catalog(_Settings())
    assert first.experiments[0].model == "m-1"

    # Expiration du TTL : une panne transitoire renvoie le cache périmé sans
    # prolonger le TTL, et l'appel suivant réessaie dès que la base revient.
    now[0] = 1000.0
    degraded = get_benchmark_catalog(_Settings())
    assert degraded is first

    refreshed = get_benchmark_catalog(_Settings())
    assert refreshed.experiments[0].model == "m-3"
    assert calls["experiments"] == 3


def test_stale_catalog_respects_failure_backoff_and_isolates_sources(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class _BackoffSettings(_Settings):
        catalog_failure_backoff_seconds = 15.0

    class _OtherSettings:
        postgres_dsn = "postgresql://other/db"
        postgres_schema = "public"
        catalog_failure_backoff_seconds = 15.0

    now = [100.0]
    monkeypatch.setattr(catalog_module, "monotonic", lambda: now[0])
    calls = {"experiments": 0}

    def flaky_experiments(settings: Any) -> list[tuple[Any, ...]]:
        calls["experiments"] += 1
        if calls["experiments"] in (2, 3):
            raise OSError("pg down")
        return [_experiment_row(model=f"m-{calls['experiments']}")]

    monkeypatch.setattr(catalog_module, "fetch_experiments_rows", flaky_experiments)
    monkeypatch.setattr(catalog_module, "fetch_metrics_rows", lambda settings: [_metric_row()])

    first = get_benchmark_catalog(_BackoffSettings())
    assert first.experiments[0].model == "m-1"

    # TTL expiré + panne : backoff de 15 s évite de frapper PostgreSQL à chaque requête.
    now[0] = 1000.0
    assert get_benchmark_catalog(_BackoffSettings()) is first
    assert calls["experiments"] == 2
    now[0] = 1005.0
    assert get_benchmark_catalog(_BackoffSettings()) is first
    assert calls["experiments"] == 2

    # Une autre source ne reçoit jamais le cache périmé de la première.
    other = get_benchmark_catalog(_OtherSettings())
    assert other.experiments == []
    assert calls["experiments"] == 3


def test_compare_separates_pinned_recipes_with_identical_model_runtime_and_tp() -> None:
    from apps.engine.domains.dashboard.compare_benchmarks import (
        build_comparison_series_response,
        get_distinct_deployments,
    )

    experiments = []
    metrics = []
    for profile, digit, speed in (("MI-001", "a", 61.0), ("MI-003", "b", 73.0)):
        runtime = {"campaign_recipe_sha256": digit * 64, "weights_quantization": "default"}
        experiments.append(
            _experiment_row(
                id=profile,
                model="deepseek-v4-1-flash-1017",
                gpu_type="MI355X",
                num_gpus=8,
                runtime_config=runtime,
                system_config={**runtime, "extra_args": {"campaign_profile": profile}},
            )
        )
        metrics.append(_metric_row(experiment_id=profile, output_tokens_per_sec=speed))
    catalog = catalog_module._build_catalog(experiments, metrics)
    cards = get_distinct_deployments(catalog)
    assert len(cards) == len(catalog.metrics) == 2
    assert len({card.config_key for card in cards}) == 2
    for card in cards:
        response = build_comparison_series_response(
            catalog, deployment_keys=[card.deployment_key], dataset="chat-short"
        )
        series = response.series[0]
        profile = "MI-001" if card.deployment_key.endswith("a" * 64) else "MI-003"
        assert profile in card.label and profile in series.label
        assert series.points[0].output_tokens_per_second == (61 if profile == "MI-001" else 73)


def test_stored_levels_apply_the_same_success_floor_and_ttft_cap(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from apps.engine.models.benchmark_sustainability import assess_concurrency_points
    from apps.engine.models.sustainable_throughput import CLASSIC_EXPECTATION

    metrics = [
        _metric_row(successful_requests=99, errored_requests=1),
        _metric_row(concurrency=2, successful_requests=98, incomplete_requests=2),
        _metric_row(concurrency=4, prompt_tokens_mean=26000, ttft_ms=_latency(1, 10001)),
        _metric_row(concurrency=8, incomplete_requests=None),
    ]
    monkeypatch.setattr(
        catalog_module, "fetch_experiments_rows", lambda settings: [_experiment_row()]
    )
    monkeypatch.setattr(catalog_module, "fetch_metrics_rows", lambda settings: metrics)
    catalog = get_benchmark_catalog(_Settings())
    rows = catalog.metrics[catalog.experiments[0].deployment_key]
    assert [row.success_rate for row in rows] == [0.99, 0.98, 1, None]
    verdicts = assess_concurrency_points(rows, CLASSIC_EXPECTATION)
    assert [point.passed for point in verdicts] == [True, False, False, False]


def test_raw_mean_is_preferred_over_median_when_rate_column_missing() -> None:
    _, row = catalog_module._parse_metric_row(
        _metric_row(
            input_tokens_per_sec=None,
            output_tokens_per_sec=None,
            total_tokens_per_sec=None,
            prefill_tok_s_p50=20,
            output_tok_s_p50=40,
            total_tok_s_p50=60,
            raw_results={
                "prompt_tokens_per_second": {"mean": 2, "p50": 25},
                "output_tokens_per_second": {"mean": 0, "p50": 45},
                "tokens_per_second": {"mean": 2, "p50": 65},
            },
        )
    )
    assert row.prefill_tokens_per_second == row.total_tokens_per_second == 2
    assert row.output_tokens_per_second == 0
