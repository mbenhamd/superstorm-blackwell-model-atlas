"""Page de comparaison : panier de déploiements et séries de métriques.

Ce module ne lit que le catalogue de 035. Les identités de run viennent de
003 (nom de base et libellé de configuration), les profils de jetons de 009
et les seuils SLO de 008. Aucune écriture, aucun accès direct à PostgreSQL.
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Mapping, Sequence
from datetime import date
from typing import Any

from pydantic import AliasChoices, BaseModel, ConfigDict, Field, model_validator

from apps.engine.models.benchmark_catalog import (
    BenchmarkCatalog,
    ExperimentSummary,
    MetricRow,
)
from apps.engine.models.benchmark_comparison import (
    BasketCard,
    ComparisonPoint,
    ComparisonSeries,
    DatasetOption,
    dataset_token_profile,
)
from apps.engine.models.run_identity import (
    base_model_of,
    runtime_config_key,
    runtime_config_label,
)
from apps.engine.models.sustainable_throughput import (
    CLASSIC_EXPECTATION,
    EXPECTATIONS_BY_NAME,
    LatencyPerformanceExpectation,
    SloPreset,
    build_slo_presets,
)

__all__ = [
    "BasketCard",
    "ComparePageData",
    "ComparisonCard",
    "ComparisonCardQuery",
    "ComparisonPoint",
    "ComparisonSeries",
    "ComparisonSeriesQuery",
    "ComparisonSeriesResponse",
    "DEFAULT_BASKET_SIZE",
    "DEFAULT_SLO_PRESET",
    "DatasetOption",
    "build_compare_page_data",
    "build_comparison_series_response",
    "get_comparison_series",
    "get_dataset_options",
    "get_distinct_deployments",
    "_custom_expectation",
    "_deployment_label_identity",
    "_deployments_by_config_key",
    "_resolve_card_deployment",
    "_runs_of_deployment",
    "_select_basket_deployments",
]

DEFAULT_SLO_PRESET = CLASSIC_EXPECTATION.name
DEFAULT_BASKET_SIZE = 4


class ComparisonCardQuery(BaseModel):
    """Sélection d'un déploiement pour une carte du panier."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    deployment_key: str = Field(
        default="",
        validation_alias=AliasChoices("deployment_key", "deployment", "key"),
    )
    dataset: str = Field(default="", validation_alias=AliasChoices("dataset", "workload"))
    label: str = ""
    config_key: str = Field(
        default="", validation_alias=AliasChoices("config_key", "configuration")
    )


class ComparisonSeriesQuery(BaseModel):
    """Sélection d'un ensemble de déploiements et du dataset comparé."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    deployment_keys: list[str] = Field(
        default_factory=list,
        validation_alias=AliasChoices("deployment_keys", "deployments", "keys"),
    )
    dataset: str = Field(default="", validation_alias=AliasChoices("dataset", "workload"))
    slo_preset: str = Field(
        default=DEFAULT_SLO_PRESET,
        validation_alias=AliasChoices("slo_preset", "preset", "performance_mode"),
    )
    max_itl_ms: float | None = Field(
        default=None, validation_alias=AliasChoices("max_itl_ms", "custom_max_itl_ms")
    )
    min_prefill_speed_tok_s: float | None = Field(
        default=None,
        validation_alias=AliasChoices("min_prefill_speed_tok_s", "custom_min_prefill_speed_tok_s"),
    )
    cards: list[BasketCard] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def _accept_aliases(cls, value: Any) -> Any:
        if not isinstance(value, Mapping):
            return value
        payload = dict(value)
        for target, aliases in {
            "deployment_keys": ("deployments", "keys"),
            "dataset": ("workload",),
            "slo_preset": ("preset", "performance_mode"),
            "max_itl_ms": ("custom_max_itl_ms",),
            "min_prefill_speed_tok_s": ("custom_min_prefill_speed_tok_s",),
        }.items():
            if target not in payload:
                for alias in aliases:
                    if alias in payload:
                        payload[target] = payload[alias]
                        break
        return payload


class ComparisonCard(BaseModel):
    """Déploiement distinct proposé au sélecteur de comparaison."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    deployment_key: str = ""
    model: str = ""
    engine: str = ""
    runtime_version: str = ""
    gpu_type: str = ""
    num_gpus: int = 0
    max_system_replicas: int = 1
    label: str = ""
    config_key: str = ""
    datasets: list[str] = Field(default_factory=list)
    run_date: date | None = None
    latest_run_date: date | None = None
    benchmark_count: int = 0

    @property
    def total_gpus(self) -> int:
        """GPU engagés, réplicas comprises."""
        return max(self.num_gpus, 0) * max(self.max_system_replicas, 1)


class ComparePageData(BaseModel):
    """Charge utile de la page de comparaison."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    basket: list[BasketCard] = Field(default_factory=list)
    deployments: list[ComparisonCard] = Field(default_factory=list)
    dataset_options: list[DatasetOption] = Field(default_factory=list)
    datasets: list[str] = Field(default_factory=list)
    queries: list[ComparisonCardQuery] = Field(default_factory=list)
    series_query: ComparisonSeriesQuery | None = None
    default_dataset: str = ""
    slo_presets: list[SloPreset] = Field(default_factory=list)

    @property
    def cards(self) -> list[BasketCard]:
        """Alias du panier."""
        return self.basket

    @property
    def default_basket(self) -> list[BasketCard]:
        """Alias explicite du panier préselectionné."""
        return self.basket

    @property
    def dataset_names(self) -> list[str]:
        """Alias des datasets mesurés."""
        return self.datasets


class ComparisonSeriesResponse(BaseModel):
    """Réponse du point d'accès de séries de comparaison."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    dataset: str = ""
    series: list[ComparisonSeries] = Field(default_factory=list)
    slo_preset: str = DEFAULT_SLO_PRESET
    expectation: LatencyPerformanceExpectation | None = None
    missing_deployment_keys: list[str] = Field(default_factory=list)
    query: ComparisonSeriesQuery | None = None

    @property
    def deployments(self) -> list[ComparisonSeries]:
        """Alias des séries, une par déploiement demandé."""
        return self.series

    @property
    def points(self) -> list[ComparisonPoint]:
        """Points de toutes les séries, aplatis."""
        return [point for item in self.series for point in item.points]


def build_compare_page_data(catalog: BenchmarkCatalog) -> ComparePageData:
    """Construit la page de comparaison à partir du catalogue de 035.

    Le panier par défaut retient un déploiement par configuration, dans
    l'ordre des clés, puis complète jusqu'à quatre déploiements distincts.
    Le dataset par défaut privilégie un workload équilibré du registre, sinon
    le premier dataset mesuré.
    """
    experiments = _experiments(catalog)
    deployments = get_distinct_deployments(catalog)
    options = get_dataset_options(catalog)
    dataset_names = [option.name for option in options]
    default_dataset = _default_dataset(dataset_names, experiments)
    selected = _select_basket_deployments(deployments)
    basket: list[BasketCard] = []
    queries: list[ComparisonCardQuery] = []
    for deployment in selected:
        experiment = _best_experiment_for_deployment(experiments, deployment, default_dataset)
        dataset = default_dataset or (experiment.dataset if experiment is not None else "")
        tokens = dataset_token_profile(
            getattr(experiment, "dataset_config", None) if experiment is not None else None
        )
        label = _deployment_label(experiment) if experiment is not None else deployment.label
        basket.append(
            BasketCard(
                deployment_key=deployment.deployment_key,
                dataset=dataset,
                label=label,
                tokens=tokens,
            )
        )
        queries.append(
            ComparisonCardQuery(
                deployment_key=deployment.deployment_key,
                dataset=dataset,
                label=label,
                config_key=deployment.config_key,
            )
        )
    series_query = ComparisonSeriesQuery(
        deployment_keys=[card.deployment_key for card in basket],
        dataset=default_dataset,
        slo_preset=DEFAULT_SLO_PRESET,
        cards=list(basket),
    )
    return ComparePageData(
        basket=basket,
        deployments=deployments,
        dataset_options=options,
        datasets=dataset_names,
        queries=queries,
        series_query=series_query,
        default_dataset=default_dataset,
        slo_presets=build_slo_presets(),
    )


def get_distinct_deployments(catalog: BenchmarkCatalog) -> list[ComparisonCard]:
    """Liste les déploiements distincts du catalogue, une ligne par clé."""
    grouped: dict[str, ComparisonCard] = {}
    for experiment in _experiments(catalog):
        key = experiment.deployment_key
        if not key:
            continue
        card = grouped.get(key)
        if card is None:
            card = ComparisonCard(
                deployment_key=key,
                model=experiment.model,
                engine=experiment.engine,
                runtime_version=experiment.runtime_version,
                gpu_type=experiment.gpu_type,
                num_gpus=experiment.num_gpus,
                max_system_replicas=experiment.max_system_replicas,
                label=_deployment_label(experiment),
                config_key=_config_key(experiment),
                datasets=[],
                run_date=_date_of(getattr(experiment, "run_date", None)),
                latest_run_date=_date_of(getattr(experiment, "run_date", None)),
                benchmark_count=0,
            )
            grouped[key] = card
        card.benchmark_count += 1
        if experiment.dataset and experiment.dataset not in card.datasets:
            card.datasets.append(experiment.dataset)
        run_date = _date_of(getattr(experiment, "run_date", None))
        if run_date is not None and (
            card.latest_run_date is None or run_date > card.latest_run_date
        ):
            card.latest_run_date = run_date
    return sorted(grouped.values(), key=lambda item: item.deployment_key)


def get_dataset_options(catalog: BenchmarkCatalog) -> list[DatasetOption]:
    """Liste les datasets mesurés, avec leur profil de jetons 009."""
    options: dict[str, DatasetOption] = {}
    for experiment in _experiments(catalog):
        name = experiment.dataset
        if not name:
            continue
        tokens = dataset_token_profile(getattr(experiment, "dataset_config", None))
        incumbent = options.get(name)
        if incumbent is None or (incumbent.tokens is None and tokens is not None):
            options[name] = DatasetOption(name=name, tokens=tokens)
    return [options[name] for name in sorted(options)]


def get_comparison_series(
    catalog: BenchmarkCatalog,
    deployment_keys: Iterable[str] | None = None,
    dataset: str = "",
    *,
    query: ComparisonSeriesQuery | Mapping[str, Any] | None = None,
) -> list[ComparisonSeries]:
    """Construit les séries de métriques des déploiements demandés.

    Les points de toutes les séries sont alignés sur l'union des
    concurrences ; une mesure absente pour un niveau donné reste un point
    sans valeurs, jamais une ligne supprimée.
    """
    normalized = _query_of(query, deployment_keys=deployment_keys, dataset=dataset)
    selected = list(normalized.deployment_keys)
    if not selected:
        selected = [
            card.deployment_key
            for card in _select_basket_deployments(get_distinct_deployments(catalog))
        ]
    experiments = _experiments(catalog)
    metrics_by_deployment = _metrics_by_deployment(catalog)
    series: list[ComparisonSeries] = []
    for key in selected:
        candidates = [item for item in experiments if item.deployment_key == key]
        # Une série porte le dataset demandé : sans expérience sur ce dataset,
        # elle reste vide au lieu d'afficher les mesures d'un autre dataset.
        experiment = _pick_experiment(candidates, normalized.dataset, exact=True)
        metrics = (
            _metrics_for_experiment(catalog, experiment, key, metrics_by_deployment)
            if experiment is not None
            else []
        )
        points = [_point_of(row) for row in metrics if row.concurrency >= 1]
        points.sort(key=lambda point: point.concurrency)
        series.append(
            ComparisonSeries(
                deployment_key=key,
                label=_deployment_label(experiment) if experiment is not None else key,
                gpu_type=experiment.gpu_type if experiment is not None else "",
                num_gpus=experiment.num_gpus if experiment is not None else 0,
                max_system_replicas=(
                    experiment.max_system_replicas if experiment is not None else 1
                ),
                points=points,
            )
        )
    _join_on_concurrency(series)
    return series


def build_comparison_series_response(
    catalog: BenchmarkCatalog,
    query: ComparisonSeriesQuery | Mapping[str, Any] | None = None,
    *,
    deployment_keys: Iterable[str] | None = None,
    dataset: str | None = None,
    slo_preset: str | None = None,
    max_itl_ms: float | None = None,
    min_prefill_speed_tok_s: float | None = None,
) -> ComparisonSeriesResponse:
    """Répond au point d'accès de séries de comparaison.

    L'attente SLO est calculée une fois pour tout le panier : un preset nommé
    ou, si des seuils personnalisés sont fournis, une seule attente ``custom``
    partagée par toutes les séries.
    """
    normalized = _query_of(
        query,
        deployment_keys=deployment_keys,
        dataset=dataset,
        slo_preset=slo_preset,
        max_itl_ms=max_itl_ms,
        min_prefill_speed_tok_s=min_prefill_speed_tok_s,
    )
    selected = list(normalized.deployment_keys)
    if not selected and normalized.cards:
        selected = [card.deployment_key for card in normalized.cards]
    if not selected:
        selected = [
            card.deployment_key
            for card in _select_basket_deployments(get_distinct_deployments(catalog))
        ]
    selected = list(dict.fromkeys(selected))
    normalized = normalized.model_copy(
        update={"deployment_keys": selected, "dataset": normalized.dataset}
    )
    series = get_comparison_series(catalog, selected, normalized.dataset, query=normalized)
    experiments = _experiments(catalog)
    metrics_by_key = _metrics_by_deployment(catalog)
    missing = []
    for key in selected:
        # Un même déploiement peut porter plusieurs jeux de données : le choix
        # doit suivre exactement la série, sinon un dataset sans mesures ferait
        # disparaître un déploiement pourtant mesuré sur le dataset demandé.
        candidates = [item for item in experiments if item.deployment_key == key]
        experiment = _pick_experiment(candidates, normalized.dataset, exact=True)
        if experiment is None or not _metrics_for_experiment(
            catalog, experiment, key, metrics_by_key
        ):
            missing.append(key)
    return ComparisonSeriesResponse(
        dataset=normalized.dataset,
        series=series,
        slo_preset=normalized.slo_preset,
        expectation=_expectation_of(normalized),
        missing_deployment_keys=missing,
        query=normalized,
    )


def _custom_expectation(
    max_itl_ms: float | None = None,
    min_prefill_speed_tok_s: float | None = None,
    *,
    preset: LatencyPerformanceExpectation | None = None,
) -> LatencyPerformanceExpectation:
    """Construit une attente SLO personnalisée, une seule par requête."""
    base = preset or CLASSIC_EXPECTATION
    return LatencyPerformanceExpectation(
        name="custom",
        min_prefill_speed_tok_s=(
            float(min_prefill_speed_tok_s)
            if min_prefill_speed_tok_s is not None
            else base.min_prefill_speed_tok_s
        ),
        max_itl_ms=(float(max_itl_ms) if max_itl_ms is not None else base.max_itl_ms),
        description="Seuils personnalisés du panier de comparaison.",
    )


def _select_basket_deployments(
    deployments: Iterable[Any] | Mapping[str, Any] | BenchmarkCatalog,
    *,
    limit: int = DEFAULT_BASKET_SIZE,
) -> list[Any]:
    """Préselectionne un déploiement par configuration, puis complète.

    Les entrées peuvent être des ``ComparisonCard``, des expériences ou le
    catalogue lui-même ; le résultat conserve le type d'entrée.
    """
    items = _deployment_items(deployments)
    if limit <= 0:
        return []
    ordered = sorted(items, key=_deployment_sort_key)
    selected: list[Any] = []
    seen_configs: set[str] = set()
    for item in ordered:
        config = _config_of_item(item)
        if config and config in seen_configs:
            continue
        selected.append(item)
        seen_configs.add(config)
        if len(selected) >= limit:
            return selected
    for item in ordered:
        if item in selected:
            continue
        selected.append(item)
        if len(selected) >= limit:
            break
    return selected


def _resolve_card_deployment(
    catalog: BenchmarkCatalog,
    card: BasketCard | ComparisonCardQuery | Mapping[str, Any] | str,
) -> ExperimentSummary | None:
    """Résout une carte de panier vers l'expérience qu'elle désigne."""
    key = _field(card, "deployment_key") or (card if isinstance(card, str) else "")
    dataset = str(_field(card, "dataset") or "")
    if not key:
        return None
    candidates = [item for item in _experiments(catalog) if item.deployment_key == key]
    return _pick_experiment(candidates, dataset)


def _deployment_label_identity(experiment: ExperimentSummary) -> tuple[str, str]:
    """Identité canonique d'un déploiement : modèle de base et configuration."""
    model = base_model_of(experiment.model) or experiment.model
    config = runtime_config_label(_config_mapping(getattr(experiment, "runtime_config", None)))
    return (model, config)


def _deployments_by_config_key(
    catalog_or_experiments: BenchmarkCatalog | Iterable[ExperimentSummary] | Mapping[str, Any],
) -> dict[str, list[ExperimentSummary]]:
    """Groupe les expériences par clé canonique de configuration (003)."""
    grouped: dict[str, list[ExperimentSummary]] = {}
    for experiment in _experiments(catalog_or_experiments):
        grouped.setdefault(_config_key(experiment), []).append(experiment)
    return grouped


def _runs_of_deployment(
    catalog: BenchmarkCatalog,
    deployment_key: str,
) -> list[tuple[ExperimentSummary, list[MetricRow]]]:
    """Renvoie les runs d'un déploiement avec leurs mesures exactes (038)."""
    metrics = _metrics_by_deployment(catalog)
    return [
        (
            experiment,
            _metrics_for_experiment(catalog, experiment, deployment_key, metrics),
        )
        for experiment in _experiments(catalog)
        if experiment.deployment_key == deployment_key
    ]


def _query_of(
    query: ComparisonSeriesQuery | Mapping[str, Any] | None,
    *,
    deployment_keys: Iterable[str] | None = None,
    dataset: str | None = None,
    slo_preset: str | None = None,
    max_itl_ms: float | None = None,
    min_prefill_speed_tok_s: float | None = None,
) -> ComparisonSeriesQuery:
    if isinstance(query, ComparisonSeriesQuery):
        payload = query.model_dump()
    elif isinstance(query, Mapping):
        payload = dict(query)
    else:
        payload = {}
    if deployment_keys is not None:
        payload["deployment_keys"] = list(deployment_keys)
    if dataset is not None:
        payload["dataset"] = dataset
    if slo_preset is not None:
        payload["slo_preset"] = slo_preset
    if max_itl_ms is not None:
        payload["max_itl_ms"] = max_itl_ms
    if min_prefill_speed_tok_s is not None:
        payload["min_prefill_speed_tok_s"] = min_prefill_speed_tok_s
    return ComparisonSeriesQuery.model_validate(payload)


def _expectation_of(query: ComparisonSeriesQuery) -> LatencyPerformanceExpectation:
    if query.max_itl_ms is not None or query.min_prefill_speed_tok_s is not None:
        base = EXPECTATIONS_BY_NAME.get(query.slo_preset, CLASSIC_EXPECTATION)
        return _custom_expectation(
            query.max_itl_ms,
            query.min_prefill_speed_tok_s,
            preset=base,
        )
    return EXPECTATIONS_BY_NAME.get(query.slo_preset, CLASSIC_EXPECTATION)


def _join_on_concurrency(series: Sequence[ComparisonSeries]) -> None:
    levels = sorted({point.concurrency for item in series for point in item.points})
    if not levels:
        return
    for item in series:
        by_level = {point.concurrency: point for point in item.points}
        item.points = [
            by_level.get(level) or ComparisonPoint(concurrency=level) for level in levels
        ]


def _point_of(row: MetricRow) -> ComparisonPoint:
    return ComparisonPoint(
        concurrency=row.concurrency,
        ttft_p50_ms=row.ttft.p50,
        ttft_p95_ms=row.ttft.p95,
        itl_p50_ms=row.itl.p50,
        itl_p95_ms=row.itl.p95,
        output_tokens_per_second=row.output_tokens_per_second,
        total_tokens_per_second=row.total_tokens_per_second,
    )


def _best_experiment_for_deployment(
    experiments: Sequence[ExperimentSummary],
    deployment: ComparisonCard,
    dataset: str,
) -> ExperimentSummary | None:
    candidates = [
        experiment
        for experiment in experiments
        if experiment.deployment_key == deployment.deployment_key
    ]
    return _pick_experiment(candidates, dataset)


def _pick_experiment(
    candidates: Sequence[ExperimentSummary],
    dataset: str,
    *,
    exact: bool = False,
) -> ExperimentSummary | None:
    """Expérience du dataset demandé, sinon la plus récente.

    Avec ``exact``, un dataset demandé sans expérience ne retombe pas sur un
    autre dataset : les mesures d'une charge ne représentent jamais une autre.
    """
    if not candidates:
        return None
    if dataset:
        for experiment in candidates:
            if experiment.dataset == dataset:
                return experiment
        if exact:
            return None
    return max(
        candidates,
        key=lambda item: (
            _date_of(getattr(item, "run_date", None)) or date.min,
            item.dataset,
        ),
    )


def _deployment_label(experiment: ExperimentSummary | None) -> str:
    if experiment is None:
        return ""
    model, config = _deployment_label_identity(experiment)
    campaign = getattr(experiment, "campaign_label", "")
    return " · ".join(part for part in (model, campaign, config) if part)


def _config_key(experiment: ExperimentSummary) -> str:
    config = _config_mapping(getattr(experiment, "runtime_config", None))
    if not config:
        return "default"
    try:
        return runtime_config_key(config)
    except Exception:
        return json.dumps(config, sort_keys=True, separators=(",", ":"), default=str)


def _config_mapping(value: Any) -> dict[str, Any]:
    """Normalise la configuration runtime stockée en texte JSON par 019."""
    if isinstance(value, Mapping):
        return dict(value)
    if isinstance(value, str) and value.strip():
        try:
            parsed = json.loads(value)
        except (TypeError, ValueError):
            return {}
        if isinstance(parsed, Mapping):
            return dict(parsed)
    return {}


def _config_of_item(item: Any) -> str:
    config = _field(item, "config_key")
    if config:
        return str(config)
    runtime_config = _field(item, "runtime_config")
    if runtime_config:
        return _config_key(item) if isinstance(item, ExperimentSummary) else str(runtime_config)
    return ""


def _deployment_items(
    value: Iterable[Any] | Mapping[str, Any] | BenchmarkCatalog,
) -> list[Any]:
    if isinstance(value, BenchmarkCatalog):
        return list(get_distinct_deployments(value))
    if isinstance(value, Mapping):
        return list(value.values())
    return list(value)


def _deployment_sort_key(item: Any) -> tuple[str, str, int]:
    return (
        str(_field(item, "deployment_key") or ""),
        str(_field(item, "config_key") or ""),
        int(_field(item, "num_gpus") or 0),
    )


def _experiments(value: Any) -> list[ExperimentSummary]:
    if isinstance(value, BenchmarkCatalog):
        return list(value.experiments)
    experiments = getattr(value, "experiments", None)
    if experiments is not None:
        return list(experiments)
    if isinstance(value, Mapping):
        return [item for group in value.values() for item in group]
    return list(value)


def _metrics_by_deployment(catalog: BenchmarkCatalog) -> Mapping[str, Sequence[MetricRow]]:
    metrics = getattr(catalog, "metrics", None)
    if isinstance(metrics, Mapping):
        return metrics
    return {}


def _metrics_for_experiment(
    catalog: BenchmarkCatalog,
    experiment: ExperimentSummary | None,
    deployment_key: str,
    metrics_by_deployment: Mapping[str, Sequence[MetricRow]],
) -> list[MetricRow]:
    """Mesures de l'expérience sélectionnée, sans mélange de datasets."""
    by_id = getattr(catalog, "_by_id", None)
    experiment_id = getattr(experiment, "id", None)
    if isinstance(by_id, Mapping) and by_id:
        return list(by_id.get(str(experiment_id or ""), ()))
    return list(metrics_by_deployment.get(deployment_key, ()))


def _default_dataset(
    dataset_names: Sequence[str],
    experiments: Sequence[ExperimentSummary],
) -> str:
    for name in dataset_names:
        lowered = name.lower()
        if "balanced" in lowered or "unique-prompts" in lowered:
            return name
    if dataset_names:
        return dataset_names[0]
    for experiment in experiments:
        if experiment.dataset:
            return experiment.dataset
    return ""


def _date_of(value: Any) -> date | None:
    if isinstance(value, date):
        return value
    return None


def _field(value: Any, name: str) -> Any:
    if isinstance(value, Mapping):
        return value.get(name)
    return getattr(value, name, None)
