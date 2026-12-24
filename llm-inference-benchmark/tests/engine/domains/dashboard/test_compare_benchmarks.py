"""Tests de la page de comparaison (037)."""

from __future__ import annotations

from datetime import date

import pytest

from apps.engine.domains.dashboard.catalog import CatalogExperiment, DashboardCatalog
from apps.engine.domains.dashboard.compare_benchmarks import (
    ComparisonCardQuery,
    ComparisonSeriesQuery,
    _custom_expectation,
    _deployment_label_identity,
    _deployments_by_config_key,
    _resolve_card_deployment,
    _select_basket_deployments,
    build_compare_page_data,
    build_comparison_series_response,
    get_comparison_series,
    get_dataset_options,
    get_distinct_deployments,
)
from apps.engine.models.benchmark_catalog import LatencySummary, MetricRow
from apps.engine.models.benchmark_comparison import BasketCard


def _row(concurrency: int, *, ttft: float = 100.0, itl: float = 10.0) -> MetricRow:
    return MetricRow(
        success_rate=1.0,
        concurrency=concurrency,
        ttft=LatencySummary(p50=ttft, p95=ttft * 1.2),
        itl=LatencySummary(p50=itl, p95=itl * 1.2),
        prefill_tokens_per_second=1000.0,
        output_tokens_per_second=200.0,
        total_tokens_per_second=1200.0,
    )


def _experiment(
    model: str = "qwen3-8",
    *,
    runtime: str = "vllm-v0.10.0",
    gpus: int = 2,
    replicas: int = 1,
    dataset: str = "unique-prompts",
    run_date: date | None = date(2025, 1, 2),
    runtime_config: str = "{}",
    dataset_config: dict[str, object] | None = None,
    _unset: object = None,
) -> CatalogExperiment:
    return CatalogExperiment(
        model=model,
        runtime_version=runtime,
        gpu_type="B300",
        num_gpus=gpus,
        max_system_replicas=replicas,
        dataset=dataset,
        run_date=run_date,
        runtime_config=runtime_config,
        dataset_config=(
            {"dataset_config": {"prompt_tokens": 8000, "output_tokens": 500}}
            if dataset_config is None
            else dataset_config
        ),
    )


def _catalog(
    experiments: list[CatalogExperiment],
    metrics: dict[str, list[MetricRow]] | None = None,
) -> DashboardCatalog:
    return DashboardCatalog(experiments=list(experiments), metrics=metrics or {})


def test_distinct_deployments_collapse_configs_and_merge_datasets() -> None:
    catalog = _catalog(
        [
            _experiment(dataset="alpha", run_date=date(2025, 1, 1)),
            _experiment(dataset="beta", run_date=date(2025, 1, 3)),
            _experiment(model="qwen3-8-fp8"),
        ]
    )

    deployments = get_distinct_deployments(catalog)

    assert [item.deployment_key for item in deployments] == [
        "qwen3-8-fp8_1x2xB300_vllm-v0.10.0",
        "qwen3-8_1x2xB300_vllm-v0.10.0",
    ]
    first = deployments[1]
    assert first.datasets == ["alpha", "beta"]
    assert first.latest_run_date == date(2025, 1, 3)
    assert first.benchmark_count == 2
    assert first.label.startswith("qwen3-8")


def test_series_uses_only_the_selected_experiment_metrics() -> None:
    alpha = _experiment(dataset="alpha", run_date=date(2025, 1, 1))
    alpha.id = "exp-alpha"
    beta = _experiment(dataset="beta", run_date=date(2025, 1, 2))
    beta.id = "exp-beta"
    catalog = _catalog(
        [alpha, beta],
        metrics={alpha.deployment_key: [_row(1), _row(2), _row(4)]},
    )
    catalog._by_id = {
        "exp-alpha": [_row(1), _row(2), _row(4)],
        "exp-beta": [_row(8)],
    }

    series = get_comparison_series(catalog, [alpha.deployment_key], "beta")

    assert [point.concurrency for point in series[0].points] == [8]


def test_dataset_options_expose_token_profile_and_skip_missing() -> None:
    catalog = _catalog(
        [
            _experiment(
                dataset="balanced", dataset_config={"prompt_tokens": 8000, "output_tokens": 500}
            ),
            _experiment(dataset="unknown", dataset_config={}),
        ]
    )

    options = get_dataset_options(catalog)

    assert [option.name for option in options] == ["balanced", "unknown"]
    assert options[0].tokens is not None
    assert options[0].tokens.prompt_tokens == 8000
    assert options[1].tokens is None


def test_deployments_by_config_key_scopes_same_deployment() -> None:
    catalog = _catalog(
        [
            _experiment(runtime_config='{"max_num_seqs": 16}'),
            _experiment(runtime_config='{"max_num_seqs": 32}'),
            _experiment(model="other", runtime_config='{"max_num_seqs": 16}'),
        ]
    )

    grouped = _deployments_by_config_key(catalog)

    assert len(grouped) == 2
    assert sorted(len(group) for group in grouped.values()) == [1, 2]


def test_basket_preselection_takes_one_per_config_then_fills() -> None:
    catalog = _catalog(
        [
            _experiment(
                model=f"model-{index}",
                runtime_config=f'{{"max_num_seqs": {16 + (index % 2) * 16}}}',
            )
            for index in range(6)
        ]
    )
    deployments = get_distinct_deployments(catalog)

    selected = _select_basket_deployments(deployments, limit=4)

    assert len(selected) == 4
    assert len({item.config_key for item in selected}) >= 2
    assert len({item.deployment_key for item in selected}) == 4


def test_resolve_card_deployment_prefers_dataset() -> None:
    catalog = _catalog(
        [
            _experiment(dataset="alpha"),
            _experiment(dataset="beta", run_date=date(2025, 2, 1)),
        ]
    )
    card = BasketCard(
        deployment_key="qwen3-8_1x2xB300_vllm-v0.10.0",
        dataset="alpha",
        label="qwen3-8",
    )

    resolved = _resolve_card_deployment(catalog, card)

    assert resolved is not None
    assert resolved.dataset == "alpha"


def test_page_has_basket_queries_deployments_and_dataset_options() -> None:
    catalog = _catalog(
        [
            _experiment(dataset="unique-prompts", run_date=date(2025, 1, 1)),
            _experiment(model="qwen3-8-fp8", dataset="agentic-code", run_date=date(2025, 1, 2)),
        ]
    )

    page = build_compare_page_data(catalog)

    assert [card.deployment_key for card in page.basket] == [
        "qwen3-8-fp8_1x2xB300_vllm-v0.10.0",
        "qwen3-8_1x2xB300_vllm-v0.10.0",
    ]
    assert page.default_dataset == "unique-prompts"
    assert page.datasets == ["agentic-code", "unique-prompts"]
    assert len(page.queries) == 2
    assert page.queries[0].deployment_key == page.basket[0].deployment_key
    assert page.series_query is not None
    assert page.series_query.deployment_keys == [card.deployment_key for card in page.basket]
    assert len(page.slo_presets) == 3


def test_series_are_joined_on_the_union_of_concurrencies() -> None:
    first = _experiment(dataset="alpha")
    second = _experiment(model="qwen3-8-fp8", dataset="alpha")
    catalog = _catalog(
        [first, second],
        {
            first.deployment_key: [_row(1), _row(2)],
            second.deployment_key: [_row(2), _row(4)],
        },
    )

    series = get_comparison_series(
        catalog,
        [first.deployment_key, second.deployment_key],
        "alpha",
    )

    assert [item.deployment_key for item in series] == [
        first.deployment_key,
        second.deployment_key,
    ]
    assert [[point.concurrency for point in item.points] for item in series] == [
        [1, 2, 4],
        [1, 2, 4],
    ]
    assert series[0].points[2].ttft_p50_ms is None
    assert series[1].points[0].ttft_p50_ms is None
    assert series[0].points[1].ttft_p50_ms == 100.0


def test_series_response_reports_missing_deployments_and_custom_expectation() -> None:
    first = _experiment()
    catalog = _catalog([first], {first.deployment_key: [_row(1)]})
    query = ComparisonSeriesQuery.model_validate(
        {
            "deployments": [first.deployment_key, "absent"],
            "workload": "unique-prompts",
            "preset": "frontier",
            "custom_max_itl_ms": 12.0,
            "custom_min_prefill_speed_tok_s": 2500.0,
        }
    )

    response = build_comparison_series_response(catalog, query)

    assert response.dataset == "unique-prompts"
    assert response.slo_preset == "frontier"
    assert response.expectation is not None
    assert response.expectation.name == "custom"
    assert response.expectation.max_itl_ms == 12.0
    assert response.expectation.min_prefill_speed_tok_s == 2500.0
    assert response.missing_deployment_keys == ["absent"]
    assert len(response.series) == 2
    assert response.series[1].points[0].ttft_p50_ms is None


def test_series_response_checks_the_dataset_specific_experiment() -> None:
    alpha = _experiment(dataset="alpha", run_date=date(2025, 1, 1))
    alpha.id = "exp-alpha"
    beta = _experiment(dataset="beta", run_date=date(2025, 1, 2))
    beta.id = "exp-beta"
    catalog = _catalog([alpha, beta], metrics={})
    catalog._by_id = {"exp-alpha": [_row(1)]}
    query = ComparisonSeriesQuery.model_validate(
        {"deployments": [alpha.deployment_key], "workload": "alpha"}
    )

    response = build_comparison_series_response(catalog, query)

    # Le contrôle des mesures doit choisir le même run que la série : beta est
    # plus récent mais n'a aucune mesure et ne doit pas masquer alpha.
    assert response.missing_deployment_keys == []
    assert len(response.series[0].points) == 1


def test_series_for_a_dataset_never_run_is_empty_and_missing() -> None:
    alpha = _experiment(dataset="alpha", run_date=date(2025, 1, 1))
    alpha.id = "exp-alpha"
    catalog = _catalog([alpha], metrics={alpha.deployment_key: [_row(1)]})
    catalog._by_id = {"exp-alpha": [_row(1)]}
    query = ComparisonSeriesQuery.model_validate(
        {"deployments": [alpha.deployment_key], "workload": "gamma"}
    )

    response = build_comparison_series_response(catalog, query)

    # gamma n'a jamais été exécuté : les mesures d'alpha ne le représentent pas.
    assert response.missing_deployment_keys == [alpha.deployment_key]
    assert response.series[0].points == []
    assert get_comparison_series(catalog, [alpha.deployment_key], "gamma")[0].points == []


def test_series_query_accepts_mapping_and_empty_selection_uses_basket() -> None:
    first = _experiment()
    catalog = _catalog([first], {first.deployment_key: [_row(1)]})

    response = build_comparison_series_response(catalog, {"dataset": "unique-prompts"})

    assert [item.deployment_key for item in response.series] == [first.deployment_key]
    assert response.query is not None
    assert response.query.dataset == "unique-prompts"


def test_custom_expectation_defaults_to_classic_values() -> None:
    expectation = _custom_expectation()

    assert expectation.name == "custom"
    assert expectation.max_itl_ms > 0
    assert expectation.min_prefill_speed_tok_s > 0


def test_deployment_label_identity_uses_canonical_model_and_config() -> None:
    identity = _deployment_label_identity(_experiment(model="qwen3-8-nvfp4"))

    assert identity[0] == "qwen3-8"


def test_card_query_aliases_and_unknown_resolution() -> None:
    query = ComparisonCardQuery.model_validate({"deployment": "key", "workload": "alpha"})

    assert query.deployment_key == "key"
    assert query.dataset == "alpha"
    assert _resolve_card_deployment(_catalog([]), "absent") is None


@pytest.mark.parametrize("limit", [0, -1])
def test_basket_limit_zero_or_negative_is_empty(limit: int) -> None:
    assert _select_basket_deployments([_experiment()], limit=limit) == []
