"""Tests de la page des modèles (036)."""

from __future__ import annotations

from datetime import date
from types import SimpleNamespace

import pytest

from apps.engine.domains.dashboard import models as dashboard_models
from apps.engine.domains.dashboard.catalog import CatalogExperiment, DashboardCatalog
from apps.engine.domains.dashboard.models import (
    MODEL_CACHE_TTL_SECONDS,
    ModelCardSummary,
    _outranks,
    build_model_card_detail,
    build_models_page,
    get_model_cards,
    reset_model_cache,
)
from apps.engine.models.benchmark_catalog import BenchmarkCatalog, ExperimentSummary
from apps.engine.models.model_catalog import ModelCard, ModelVariant
from tests.utils import metric_row


def _card(
    key: str = "kimi-k3",
    *,
    variants: list[ModelVariant] | None = None,
    readme_md: str | None = "# Kimi",
) -> ModelCard:
    return ModelCard(
        key=key,
        company="Moonshot",
        name=key.replace("-", " ").title(),
        hf_id=f"moonshotai/{key}",
        revision="0123456789abcdef",
        license="MIT",
        layout="moe",
        total_b=1000.0,
        active_b=32.0,
        family_total_b=1000.0,
        family_active_b=32.0,
        context_tokens=131072,
        parameter_count_note=None,
        evidence_status="verified",
        variants=variants
        or [
            ModelVariant(
                key="native",
                hf_id=f"moonshotai/{key}",
                precision="MXFP4",
                status="verified",
            ),
            ModelVariant(
                key="nvfp4",
                hf_id=f"nvidia/{key}-NVFP4",
                precision="NVFP4",
                status="verified",
            ),
        ],
        readme_md=readme_md,
        baseline_tp=2,
        headline="headline",
        recommended="recommended",
        config_projection={"num_hidden_layers": 1},
        engine_reviews={"latest_stable_review": {}},
        additional_readmes=[
            {"name": "nvfp4", "hf_id": "nvidia/x", "path": "x.md", "content": "# x"}
        ],
        raw={"key": key},
        as_of=date(2026, 12, 1),
        schema_version=1,
        atlas_commit="d03c703",
    )


def _experiment(
    model: str,
    *,
    dataset: str = "unique-prompts",
    dataset_config: dict[str, object] | None = None,
    runtime_config: str = '{"tp": 2}',
    run_date: date | None = date(2026, 12, 2),
) -> CatalogExperiment:
    return CatalogExperiment(
        model=model,
        runtime_version="vllm-v0.33.0",
        gpu_type="B300",
        num_gpus=2,
        max_system_replicas=1,
        dataset=dataset,
        runtime_config=runtime_config,
        dataset_config=dataset_config
        if dataset_config is not None
        else {"prompt_tokens": 8000, "output_tokens": 500},
        run_date=run_date,
        benchmark_tool="guidellm",
    )


def _settings() -> SimpleNamespace:
    return SimpleNamespace(postgres_dsn="postgresql://example/db", postgres_schema="public")


def test_get_model_cards_uses_postgres_and_cache_then_resets(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[object] = []
    row = (
        "kimi-k3",
        "Moonshot",
        "Kimi K3",
        "moonshotai/Kimi-K3",
        "0123456789abcdef",
        "MIT",
        "moe",
        131072,
        1000.0,
        32.0,
        1000.0,
        32.0,
        2,
        "headline",
        "recommended",
        "verified",
        None,
        {"num_hidden_layers": 1},
        [{"key": "native", "hf_id": "moonshotai/Kimi-K3", "precision": "MXFP4", "status": "ok"}],
        {},
        "# Kimi",
        [],
        {"key": "kimi-k3"},
        date(2026, 12, 1),
        1,
        "d03c703",
    )

    def fake_fetch(settings: object) -> list[tuple[object, ...]]:
        calls.append(settings)
        return [row]

    monkeypatch.setattr(dashboard_models, "fetch_model_rows", fake_fetch)
    reset_model_cache()
    first = get_model_cards(_settings())
    second = get_model_cards(_settings())
    assert len(calls) == 1
    assert first == second
    assert first[0].readme_md == "# Kimi"
    reset_model_cache()
    get_model_cards(_settings())
    assert len(calls) == 2


def test_get_model_cards_honours_zero_ttl(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[object] = []
    monkeypatch.setattr(
        dashboard_models,
        "fetch_model_rows",
        lambda settings: calls.append(settings) or [_row_for(_card())],
    )
    reset_model_cache()
    get_model_cards(_settings(), ttl_seconds=0)
    get_model_cards(_settings(), ttl_seconds=0)
    assert len(calls) == 2
    assert MODEL_CACHE_TTL_SECONDS > 0


def test_get_model_cards_falls_back_to_bundled_catalog(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        dashboard_models,
        "fetch_model_rows",
        lambda settings: (_ for _ in ()).throw(RuntimeError("db down")),
    )
    reset_model_cache()
    cards = get_model_cards(_settings())
    assert len(cards) == 12
    assert cards[0].readme_md


def test_models_page_matches_and_collapses_config_variants() -> None:
    short = _card("kimi-k3")
    long = _card("kimi-k3.1-pro")
    catalog = DashboardCatalog(
        experiments=[
            _experiment("kimi-k3-nvfp4", dataset="unique-prompts"),
            _experiment("kimi-k3-nvfp4", dataset="unique-prompts-smoke"),
            _experiment("kimi-k3.1-pro-nvfp4", dataset="unique-prompts"),
        ],
        metrics={},
    )
    page = build_models_page([short, long], catalog)
    assert page.total == 2
    by_key = {card.key: card for card in page.models}
    assert by_key["kimi-k3"].benchmark_count == 1
    assert by_key["kimi-k3.1-pro"].benchmark_count == 1
    deployment = by_key["kimi-k3"].deployments[0]
    assert deployment.variant_key == "nvfp4"
    assert deployment.experiment_count == 2
    assert deployment.datasets == ["unique-prompts", "unique-prompts-smoke"]


def test_models_page_collapses_config_variants_on_one_deployment() -> None:
    card = _card("kimi-k3")
    first = _experiment("kimi-k3-nvfp4", dataset="unique-prompts", runtime_config='{"tp": 2}')
    second = _experiment(
        "kimi-k3-nvfp4", dataset="unique-prompts-smoke", runtime_config='{"tp": 4}'
    )
    assert first.deployment_key == second.deployment_key
    catalog = DashboardCatalog(experiments=[first, second], metrics={})
    page = build_models_page([card], catalog)
    assert len(page.models[0].deployments) == 1
    deployment = page.models[0].deployments[0]
    assert deployment.experiment_count == 2
    assert deployment.datasets == ["unique-prompts", "unique-prompts-smoke"]


def test_models_page_marks_single_final_failure_as_not_saturated() -> None:
    card = _card("kimi-k3")
    experiment = _experiment("kimi-k3-nvfp4")
    metrics = [
        metric_row(1, prompt_tokens=8000, ttft_p95=20.0, itl_p95=10.0),
        metric_row(2, prompt_tokens=8000, ttft_p95=20.0, itl_p95=10.0),
        metric_row(4, prompt_tokens=8000, ttft_p95=9000.0, itl_p95=10.0),
    ]
    catalog = DashboardCatalog(
        experiments=[experiment], metrics={experiment.deployment_key: metrics}
    )
    page = build_models_page([card], catalog)
    assert page.models[0].deployments[0].max_sustainable_concurrency == 2
    assert page.models[0].deployments[0].saturated is False


def test_models_page_attaches_sustainability_under_classic() -> None:
    card = _card("kimi-k3")
    experiment = _experiment("kimi-k3-nvfp4")
    metrics = [
        metric_row(1, prompt_tokens=8000, ttft_p95=20.0, itl_p95=10.0),
        metric_row(2, prompt_tokens=8000, ttft_p95=20.0, itl_p95=10.0),
        metric_row(4, prompt_tokens=8000, ttft_p95=9000.0, itl_p95=10.0),
        metric_row(8, prompt_tokens=8000, ttft_p95=9000.0, itl_p95=10.0),
    ]
    catalog = DashboardCatalog(
        experiments=[experiment],
        metrics={experiment.deployment_key: metrics},
    )
    page = build_models_page([card], catalog)
    deployment = page.models[0].deployments[0]
    assert deployment.max_sustainable_concurrency == 2
    assert deployment.saturated is True
    assert deployment.slo_preset == "classic"


def test_build_model_card_detail_copies_readmes_and_reviews() -> None:
    card = _card()
    detail = build_model_card_detail(card, [card], BenchmarkCatalog(experiments=[]))
    assert detail is not None
    assert detail.key == "kimi-k3"
    assert detail.readme_md == "# Kimi"
    assert detail.additional_readmes[0]["content"] == "# x"
    assert detail.config_projection == {"num_hidden_layers": 1}
    assert detail.engine_reviews == {"latest_stable_review": {}}
    assert detail.raw == {"key": "kimi-k3"}


def test_build_model_card_detail_accepts_key_and_returns_none_for_unknown() -> None:
    card = _card()
    detail = build_model_card_detail("kimi-k3", [card], BenchmarkCatalog(experiments=[]))
    assert detail is not None and detail.key == "kimi-k3"
    assert build_model_card_detail("unknown", [card], BenchmarkCatalog(experiments=[])) is None


def test_build_model_card_detail_key_resolves_against_all_cards() -> None:
    short = _card("kimi-k3")
    long = _card("kimi-k3.1-pro")
    detail = build_model_card_detail(
        "kimi-k3.1-pro",
        [short, long],
        DashboardCatalog(
            experiments=[_experiment("kimi-k3.1-pro-nvfp4")],
            metrics={},
        ),
    )
    assert detail is not None
    assert detail.key == "kimi-k3.1-pro"
    assert detail.benchmark_count == 1


def test_outranks_uses_sustainability_then_representative_date() -> None:
    older = ModelCardSummary(
        key="a",
        company="c",
        name="A",
        hf_id="a",
        revision="r",
        license="l",
        layout="dense",
        as_of=date(2026, 1, 1),
    )
    newer = older.model_copy(update={"key": "b", "as_of": date(2026, 2, 1)})
    assert _outranks(newer, older) is True
    assert _outranks(older, newer) is False


def test_build_models_page_ignores_plain_summary_without_dataset_config() -> None:
    card = _card("kimi-k3")
    experiment = ExperimentSummary(
        model="kimi-k3-nvfp4",
        runtime_version="vllm-v0.33.0",
        gpu_type="B300",
        num_gpus=2,
        max_system_replicas=1,
        dataset="unique-prompts",
    )
    page = build_models_page([card], BenchmarkCatalog(experiments=[experiment]))
    assert page.models[0].benchmark_count == 1


def _row_for(card: ModelCard) -> tuple[object, ...]:
    return (
        card.key,
        card.company,
        card.name,
        card.hf_id,
        card.revision,
        card.license,
        card.layout,
        card.context_tokens,
        card.total_b,
        card.active_b,
        card.family_total_b,
        card.family_active_b,
        card.baseline_tp,
        card.headline,
        card.recommended,
        card.evidence_status,
        card.parameter_count_note,
        card.config_projection,
        [variant.model_dump() for variant in card.variants],
        card.engine_reviews,
        card.readme_md,
        card.additional_readmes,
        card.raw,
        card.as_of,
        card.schema_version,
        card.atlas_commit,
    )


def test_models_page_uses_exact_experiment_metrics_when_ids_are_indexed() -> None:
    card = _card("kimi-k3")
    first = _experiment("kimi-k3-nvfp4", dataset="unique-prompts")
    second = _experiment("kimi-k3-nvfp4", dataset="unique-prompts-smoke")
    first.id = "first"  # type: ignore[attr-defined]
    second.id = "second"  # type: ignore[attr-defined]
    catalog = DashboardCatalog(
        experiments=[first, second],
        metrics={first.deployment_key: [metric_row(1, ttft_p95=9000.0, itl_p95=5.0)]},
    )
    catalog._by_id = {
        "first": [metric_row(1, ttft_p95=9000.0, itl_p95=5.0)],
        "second": [metric_row(1, ttft_p95=10.0, itl_p95=5.0)],
    }

    page = build_models_page([card], catalog)

    deployment = page.models[0].deployments[0]
    assert deployment.experiment_count == 2
    assert deployment.max_sustainable_concurrency == 1
