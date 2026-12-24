from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import pytest

from apps.engine.domains.dashboard.catalog import CatalogExperiment, DashboardCatalog
from apps.engine.domains.dashboard.intelligence_vs_throughput import (
    AaModelScores,
    benchmark_key_of,
    build_intelligence_view,
    read_aa_scores,
    read_production_keys,
    read_reference_models,
    scores_updated_at,
)
from apps.engine.models.benchmark_catalog import LatencySummary, MetricRow


def _experiment(**overrides: object) -> CatalogExperiment:
    payload: dict[str, object] = {
        "model": "qwen3-8-27b",
        "runtime_version": "vllm-v0.10.0",
        "gpu_type": "B300",
        "num_gpus": 2,
        "max_system_replicas": 1,
        "dataset": "single-turn-8k",
        "run_date": date(2026, 1, 2),
        "runtime_config": '{"max_num_seqs": 16}',
        "system_config": {},
        "dataset_config": {"dataset_config": {"prompt_tokens": 8000, "output_tokens": 500}},
    }
    payload.update(overrides)
    return CatalogExperiment.model_validate(payload)


def _metric(concurrency: int, *, passed: bool = True) -> MetricRow:
    return MetricRow(
        success_rate=1.0,
        concurrency=concurrency,
        prompt_tokens=8000,
        ttft=LatencySummary(p50=100.0, p95=200.0),
        itl=LatencySummary(p50=10.0, p95=20.0),
        prefill_tokens_per_second=1300.0 if passed else 10.0,
        output_tokens_per_second=500.0,
        total_tokens_per_second=8500.0,
        success=passed,
    )


def _catalog(
    experiments: list[CatalogExperiment], metrics: dict[str, list[MetricRow]] | None = None
) -> DashboardCatalog:
    return DashboardCatalog(experiments=experiments, metrics=metrics or {})


def test_benchmark_key_is_canonical() -> None:
    assert benchmark_key_of("Kimi K3.1 Pro") == "kimi-k3-1-pro"
    assert benchmark_key_of("qwen3.8-27b") == "qwen3-8-27b"
    assert benchmark_key_of("deepseek-v4-1-flash-1017") == "deepseek-v4-1-flash-1017"
    assert benchmark_key_of("") == ""


def test_read_aa_scores_merges_verbosity_and_editor_links(tmp_path: Path) -> None:
    leaderboard = tmp_path / "leaderboard.csv"
    leaderboard.write_text(
        "model,slug,intelligence_index,verbosity,editor_url\n"
        "Kimi K3.1 Pro,kimi-k3-1-pro,46.5,,https://example.test/kimi\n"
        "Qwen 3.8 27B,qwen3-8-27b,20.1,,https://example.test/qwen\n",
        encoding="utf-8",
    )
    verbosity = tmp_path / "verbosity.csv"
    verbosity.write_text(
        "model,verbosity\nKimi K3.1 Pro,1.08\nQwen 3.8 27B,0.94\n",
        encoding="utf-8",
    )

    scores = read_aa_scores(leaderboard, verbosity_path=verbosity)

    assert scores["kimi-k3-1-pro"].intelligence_index == pytest.approx(46.5)
    assert scores["kimi-k3-1-pro"].verbosity == pytest.approx(1.08)
    assert scores["kimi-k3-1-pro"].editor_url == "https://example.test/kimi"
    assert scores["qwen3-8-27b"].verbosity == pytest.approx(0.94)


def test_read_reference_models_and_production_template(tmp_path: Path) -> None:
    reference = tmp_path / "reference.csv"
    reference.write_text(
        "model,slug,intelligence_index\nClaude Opus 5.5,claude-opus-5-5,58.2\n",
        encoding="utf-8",
    )
    production = tmp_path / "production.csv"
    production.write_text("model_key,deployment_key,notes\n", encoding="utf-8")

    references = read_reference_models(reference)
    assert len(references) == 1
    assert references[0].key == "claude-opus-5-5"
    assert references[0].intelligence_index == pytest.approx(58.2)
    assert references["claude-opus-5-5"].model == "Claude Opus 5.5"
    assert read_production_keys(production) == set()


def test_scores_updated_at_reads_as_of(tmp_path: Path) -> None:
    target = tmp_path / "as_of.json"
    target.write_text(json.dumps({"as_of": "2026-11-06"}), encoding="utf-8")
    assert scores_updated_at(target) == "2026-11-06"
    assert scores_updated_at(tmp_path / "missing.json") == ""


def test_view_lists_scored_unscored_and_reference_models(tmp_path: Path) -> None:
    experiment = _experiment()
    metrics = {
        experiment.deployment_key: [_metric(1), _metric(2), _metric(4)],
    }
    scores = {
        "qwen3-8-27b": AaModelScores(
            key="qwen3-8-27b",
            model="Qwen 3.8 27B",
            intelligence_index=20.1,
            verbosity=0.94,
        ),
        "other-model": AaModelScores(key="other-model", model="Other", intelligence_index=10.0),
    }

    page = build_intelligence_view(
        _catalog([experiment], metrics),
        aa_scores=scores,
        production_keys=set(),
        reference_models={},
        as_of="2026-11-06",
        aa_version="v5.0.1",
    )

    assert page.catalog_size == 1
    assert len(page.points) == 1
    point = page.points[0]
    assert point.intelligence_index == pytest.approx(20.1)
    assert point.sustainable_concurrency == 4
    assert point.unscored is False
    assert [row.key for row in page.reference_models] == ["other-model"]
    assert page.as_of == "2026-11-06"


def test_intelligence_uses_slo_cmax_row_and_recorded_aggregate_units() -> None:
    experiment = _experiment(id="experiment-1", max_system_replicas=1)
    metrics = {
        experiment.deployment_key: [
            _metric(1),
            _metric(2),
            _metric(4, passed=False),
            _metric(8, passed=False),
        ]
    }
    page = build_intelligence_view(
        _catalog([experiment], metrics),
        aa_scores={"qwen3-8-27b": AaModelScores(key="qwen3-8-27b", intelligence_index=20.1)},
        production_keys=set(),
        reference_models={},
    )

    point = page.points[0]
    assert point.sustainable_concurrency == 2
    assert point.output_tokens_per_second == 500.0
    # 500 aggregate tok/s × 60 / 2 measured GPUs; no C or replica-cap multiplier.
    assert point.sustainable_tokens_per_minute_per_gpu == pytest.approx(15_000.0)


def test_intelligence_does_not_mix_datasets_or_experiment_metrics() -> None:
    first = _experiment(id="experiment-1", dataset="single-turn-8k")
    second = _experiment(id="experiment-2", dataset="chatbot-multiturn")
    catalog = _catalog(
        [first, second],
        {
            first.deployment_key: [_metric(1)],
        },
    )
    catalog._by_id = {
        "experiment-1": [_metric(1)],
        "experiment-2": [_metric(8)],
    }
    scores = {"qwen3-8-27b": AaModelScores(key="qwen3-8-27b", intelligence_index=20.1)}

    page = build_intelligence_view(
        catalog,
        aa_scores=scores,
        production_keys=set(),
        reference_models={},
        dataset="chatbot-multiturn",
    )

    point = page.points[0]
    assert point.dataset == "chatbot-multiturn"
    assert point.sustainable_concurrency == 8


def test_intelligence_omits_per_gpu_when_replica_count_is_unobserved() -> None:
    experiment = _experiment(id="experiment-1", max_system_replicas=2)
    page = build_intelligence_view(
        _catalog([experiment], {experiment.deployment_key: [_metric(1)]}),
        aa_scores={"qwen3-8-27b": AaModelScores(key="qwen3-8-27b", intelligence_index=20.1)},
        production_keys=set(),
        reference_models={},
    )

    point = page.points[0]
    assert point.sustainable_tokens_per_minute == pytest.approx(30_000.0)
    assert point.sustainable_tokens_per_minute_per_gpu is None


def test_intelligence_uses_explicit_measured_deployment_gpu_count() -> None:
    experiment = _experiment(
        id="experiment-1",
        max_system_replicas=2,
        system_config={"measuredDeploymentGpus": 8},
    )
    catalog = _catalog([experiment], {experiment.deployment_key: [_metric(1)]})
    page = build_intelligence_view(
        catalog,
        aa_scores={"qwen3-8-27b": AaModelScores(key="qwen3-8-27b", intelligence_index=20.1)},
        production_keys=set(),
        reference_models={},
    )

    assert page.points[0].sustainable_tokens_per_minute_per_gpu == pytest.approx(3_750.0)


def test_unscored_deployment_is_kept_and_listed() -> None:
    experiment = _experiment(model="unknown-model")
    page = build_intelligence_view(
        _catalog([experiment]),
        aa_scores={},
        production_keys=set(),
        reference_models={},
    )

    assert len(page.points) == 1
    assert page.points[0].unscored is True
    assert page.unscored_deployments == page.points


def test_production_keys_are_excluded_from_references() -> None:
    experiment = _experiment()
    scores = {
        "qwen3-8-27b": AaModelScores(key="qwen3-8-27b", intelligence_index=20.1),
        "production-only": AaModelScores(key="production-only", intelligence_index=9.0),
    }

    page = build_intelligence_view(
        _catalog([experiment]),
        aa_scores=scores,
        production_keys={"production-only"},
        reference_models={},
    )

    assert [row.key for row in page.excluded_models] == ["production-only"]
    assert page.reference_models == []
    assert page.production_keys == ["production-only"]
