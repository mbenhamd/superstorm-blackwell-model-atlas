"""Tests de la page de débit durable (036)."""

from __future__ import annotations

from datetime import date

from apps.engine.domains.dashboard.catalog import CatalogExperiment, DashboardCatalog
from apps.engine.domains.dashboard.sustainable_throughput import (
    DEFAULT_SLO_PRESET,
    assess_deployment,
    build_sustainable_assessment,
    build_sustainable_throughput_page_data,
    select_balanced_experiment,
)
from apps.engine.models.benchmark_catalog import ExperimentSummary, LatencySummary, MetricRow
from apps.engine.models.sustainable_throughput import CLASSIC_EXPECTATION
from tests.utils import metric_row


def _experiment(
    *,
    dataset: str,
    prompt_tokens: int,
    output_tokens: int,
    run_date: date = date(2026, 12, 2),
    model: str = "kimi-k3-nvfp4",
) -> CatalogExperiment:
    return CatalogExperiment(
        model=model,
        runtime_version="vllm-v0.33.0",
        gpu_type="B300",
        num_gpus=2,
        max_system_replicas=1,
        dataset=dataset,
        dataset_config={"prompt_tokens": prompt_tokens, "output_tokens": output_tokens},
        run_date=run_date,
    )


def _balanced() -> CatalogExperiment:
    return _experiment(dataset="unique-prompts", prompt_tokens=8000, output_tokens=500)


def _prefill() -> CatalogExperiment:
    return _experiment(
        dataset="prefill-intensive-32k-for-slo-threshold",
        prompt_tokens=32768,
        output_tokens=256,
    )


def _metrics(experiment: ExperimentSummary) -> list:
    return [
        metric_row(1, prompt_tokens=8000, ttft_p95=20.0, itl_p95=10.0),
        metric_row(2, prompt_tokens=8000, ttft_p95=20.0, itl_p95=10.0),
        metric_row(4, prompt_tokens=8000, ttft_p95=9000.0, itl_p95=10.0),
        metric_row(8, prompt_tokens=8000, ttft_p95=9000.0, itl_p95=10.0),
    ]


def test_page_exposes_presets_and_one_balanced_row_per_deployment() -> None:
    balanced = _balanced()
    prefill = _prefill()
    catalog = DashboardCatalog(
        experiments=[prefill, balanced],
        metrics={balanced.deployment_key: _metrics(balanced)},
    )
    page = build_sustainable_throughput_page_data(catalog)
    assert [preset.name for preset in page.slo_presets] == [
        "classic",
        "low_latency",
        "frontier",
    ]
    assert page.default_slo_preset == DEFAULT_SLO_PRESET
    assert len(page.deployments) == 1
    row = page.deployments[0]
    assert row.dataset == "unique-prompts"
    assert row.workload_family == "balanced"
    assert row.max_sustainable_concurrency == 2
    assert row.saturated is True
    assert row.metric_count == 4
    assert len(page.experiments) == 2


def test_balanced_selection_prefers_balanced_family_then_latest_run() -> None:
    older = _balanced()
    newer = _balanced()
    newer.dataset = "unique-prompts-smoke"
    newer.run_date = date(2026, 12, 3)
    selected = select_balanced_experiment([_prefill(), older, newer])
    assert selected is newer


def test_balanced_selection_uses_dataset_shape_without_dataset_config() -> None:
    balanced = ExperimentSummary(
        model="m",
        runtime_version="vllm-v1",
        gpu_type="B300",
        num_gpus=2,
        max_system_replicas=1,
        dataset="unique-prompts",
    )
    prefill = balanced.model_copy(update={"dataset": "prefill-intensive-32k-for-slo-threshold"})
    assert select_balanced_experiment([prefill, balanced]) is balanced


def test_unknown_latency_never_passes_the_slo() -> None:
    experiment = _balanced()
    metrics = [
        MetricRow(
            success_rate=1.0,
            concurrency=1,
            ttft=LatencySummary(p50=None, p95=None),
            itl=LatencySummary(p50=None, p95=None),
            prefill_tokens_per_second=1000.0,
            output_tokens_per_second=100.0,
            total_tokens_per_second=1100.0,
            success=True,
        )
    ]

    assessment = assess_deployment(experiment, metrics, CLASSIC_EXPECTATION)

    assert assessment.assessments[0].passed is False
    assert assessment.max_sustainable_concurrency is None


def test_assessment_math_reuses_008_boundary_rule() -> None:
    experiment = _balanced()
    assessment = assess_deployment(experiment, _metrics(experiment), CLASSIC_EXPECTATION)
    assert assessment.max_sustainable_concurrency == 2
    assert assessment.meets_slo_at_min_concurrency is True
    assert [point.concurrency for point in assessment.assessments] == [1, 2, 4, 8]
    assert assessment.assessments[0].passed is True
    assert assessment.assessments[-1].passed is False


def test_single_final_failure_keeps_previous_level() -> None:
    experiment = _balanced()
    metrics = [
        metric_row(1, prompt_tokens=8000, ttft_p95=20.0, itl_p95=10.0),
        metric_row(2, prompt_tokens=8000, ttft_p95=20.0, itl_p95=10.0),
        metric_row(4, prompt_tokens=8000, ttft_p95=9000.0, itl_p95=10.0),
    ]
    assessment = assess_deployment(experiment, metrics, CLASSIC_EXPECTATION)
    assert assessment.max_sustainable_concurrency == 2
    assert assessment.saturated is False


def test_custom_itl_threshold_can_remove_all_levels() -> None:
    catalog = DashboardCatalog(
        experiments=[_balanced()],
        metrics={_balanced().deployment_key: _metrics(_balanced())},
    )
    response = build_sustainable_assessment(
        catalog,
        deployment_key=_balanced().deployment_key,
        dataset="unique-prompts",
        max_itl_ms=5.0,
    )
    assert response.slo_preset == "custom"
    assert response.assessment is not None
    assert response.assessment.max_sustainable_concurrency is None
    assert response.expectation is not None
    assert response.expectation.max_itl_ms == 5.0


def test_assessment_without_metrics_returns_none_sustainable() -> None:
    experiment = _balanced()
    catalog = DashboardCatalog(experiments=[experiment], metrics={})
    response = build_sustainable_assessment(catalog, deployment_key=experiment.deployment_key)
    assert response.assessment is not None
    assert response.assessment.metric_count == 0
    assert response.assessment.max_sustainable_concurrency is None


def test_assessment_uses_only_the_selected_experiment_metrics() -> None:
    balanced = _balanced()
    balanced.id = "exp-balanced"
    prefill = _prefill()
    prefill.id = "exp-prefill"
    catalog = DashboardCatalog(
        experiments=[balanced, prefill],
        metrics={balanced.deployment_key: _metrics(balanced) + _metrics(prefill)},
    )
    catalog._by_id = {
        "exp-balanced": _metrics(balanced),
        "exp-prefill": _metrics(prefill)[:2],
    }

    response = build_sustainable_assessment(
        catalog,
        dataset="prefill-intensive-32k-for-slo-threshold",
    )

    assert response.assessment is not None
    assert response.assessment.dataset == "prefill-intensive-32k-for-slo-threshold"
    assert response.assessment.metric_count == 2
    assert [point.concurrency for point in response.assessment.assessments] == [1, 2]


def test_assessment_accepts_experiment_summary_with_dataset_shape() -> None:
    experiment = ExperimentSummary(
        model="m",
        runtime_version="vllm-v1",
        gpu_type="B300",
        num_gpus=2,
        max_system_replicas=1,
        dataset="unique-prompts",
    )
    response = build_sustainable_assessment(
        DashboardCatalog(experiments=[experiment], metrics={}),
        deployment_key=experiment.deployment_key,
    )
    assert response.assessment is not None
    assert response.assessment.prompt_tokens == 8000
    assert response.assessment.workload_family == "balanced"
