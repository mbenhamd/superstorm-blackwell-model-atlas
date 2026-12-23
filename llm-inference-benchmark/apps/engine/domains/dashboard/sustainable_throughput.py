"""Page de débit durable et évaluation d'un déploiement.

Le calcul de la concurrence durable reste celui de 008 ; ce module ne fait
que choisir les lignes de métriques du catalogue 035, classer la charge avec
009 et exposer les presets SLO. Une ligne de page représente un couple
``(deployment_key, dataset)`` : changer de dataset change le profil de jetons,
donc le seuil de TTFT.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import date
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from apps.engine.domains.benchmarks.datasets_v3.perf_workloads import PERF_WORKLOAD_SHAPES
from apps.engine.models.benchmark_catalog import BenchmarkCatalog, ExperimentSummary, MetricRow
from apps.engine.models.benchmark_comparison import (
    DatasetTokens,
    dataset_token_profile,
    workload_profile_family,
)
from apps.engine.models.benchmark_sustainability import (
    assess_concurrency_points,
    find_max_sustainable_concurrency,
    meets_slo_at_min_concurrency,
    sweep_is_saturated,
)
from apps.engine.models.sustainable_throughput import (
    CLASSIC_EXPECTATION,
    EXPECTATIONS_BY_NAME,
    ConcurrencyPointAssessment,
    LatencyPerformanceExpectation,
    SloPreset,
    build_slo_presets,
)

__all__ = [
    "DeploymentAssessment",
    "ExperimentOption",
    "SloAssessmentRequest",
    "SustainableAssessmentRequest",
    "SustainableAssessmentResponse",
    "SustainableDeploymentAssessment",
    "SustainablePageData",
    "SustainableThroughputPageData",
    "assess_deployment",
    "build_slo_assessment",
    "build_sustainable_assessment",
    "build_sustainable_page",
    "build_sustainable_page_data",
    "build_sustainable_throughput_page",
    "build_sustainable_throughput_page_data",
    "select_balanced_deployment",
    "select_balanced_experiment",
]

DEFAULT_SLO_PRESET = CLASSIC_EXPECTATION.name


class ExperimentOption(BaseModel):
    """Option du sélecteur d'expérience de la page durable."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    deployment_key: str
    model: str = ""
    runtime_version: str = ""
    gpu_type: str = ""
    num_gpus: int = 0
    max_system_replicas: int = 1
    dataset: str = ""
    prompt_tokens: int | None = None
    output_tokens: int | None = None
    total_tokens: int | None = None
    workload_family: str = ""
    run_date: date | None = None

    @property
    def label(self) -> str:
        """Libellé lisible de l'option."""
        parts = [self.model, self.dataset]
        return " · ".join(part for part in parts if part)

    @property
    def tokens(self) -> DatasetTokens | None:
        """Profil de jetons, quand les deux bornes sont connues."""
        if self.prompt_tokens is None or self.output_tokens is None:
            return None
        return DatasetTokens(prompt_tokens=self.prompt_tokens, output_tokens=self.output_tokens)


class SustainableDeploymentAssessment(BaseModel):
    """Résultat durable d'un couple déploiement × dataset."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    deployment_key: str
    model: str = ""
    runtime_version: str = ""
    gpu_type: str = ""
    num_gpus: int = 0
    max_system_replicas: int = 1
    dataset: str = ""
    prompt_tokens: int | None = None
    output_tokens: int | None = None
    total_tokens: int | None = None
    workload_family: str = ""
    slo_preset: str = DEFAULT_SLO_PRESET
    max_sustainable_concurrency: int | None = None
    saturated: bool = False
    meets_slo_at_min_concurrency: bool = False
    metric_count: int = 0
    metrics: list[MetricRow] = Field(default_factory=list)
    assessments: list[ConcurrencyPointAssessment] = Field(default_factory=list)

    @property
    def sustainable_concurrency(self) -> int | None:
        """Alias de ``max_sustainable_concurrency``."""
        return self.max_sustainable_concurrency

    @property
    def passed(self) -> bool:
        """Indique qu'au moins un niveau respecte le SLO."""
        return self.max_sustainable_concurrency is not None

    @property
    def metric_rows(self) -> list[MetricRow]:
        """Alias de ``metrics``."""
        return self.metrics

    @property
    def label(self) -> str:
        """Libellé compact du couple déploiement × dataset."""
        return f"{self.model} · {self.dataset}".strip(" ·")


#: Alias de lecture employé par les routes et les vues.
DeploymentAssessment = SustainableDeploymentAssessment


class SustainableThroughputPageData(BaseModel):
    """Charge utile de ``GET /api/sustainable-page``."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    slo_presets: list[SloPreset] = Field(default_factory=list)
    deployments: list[SustainableDeploymentAssessment] = Field(default_factory=list)
    experiments: list[ExperimentOption] = Field(default_factory=list)
    default_slo_preset: str = DEFAULT_SLO_PRESET

    @property
    def presets(self) -> list[SloPreset]:
        """Alias de ``slo_presets``."""
        return self.slo_presets

    @property
    def rows(self) -> list[SustainableDeploymentAssessment]:
        """Alias de ``deployments``."""
        return self.deployments

    @property
    def experiment_options(self) -> list[ExperimentOption]:
        """Alias de ``experiments``."""
        return self.experiments


#: Alias de lecture employé par les routes et les vues.
SustainablePageData = SustainableThroughputPageData


class SustainableAssessmentRequest(BaseModel):
    """Sélection d'un déploiement pour l'évaluation durable."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    deployment_key: str | None = None
    model: str | None = None
    runtime_version: str | None = None
    gpu_type: str | None = None
    num_gpus: int | None = None
    max_system_replicas: int | None = None
    dataset: str | None = None
    slo_preset: str = DEFAULT_SLO_PRESET
    performance_mode: str | None = None
    max_itl_ms: float | None = None
    min_prefill_speed_tok_s: float | None = None
    custom_max_itl_ms: float | None = None
    custom_min_prefill_speed_tok_s: float | None = None


#: Alias de lecture employé par les routes et les vues.
SloAssessmentRequest = SustainableAssessmentRequest


class SustainableAssessmentResponse(BaseModel):
    """Réponse de ``POST /api/sustainable-assessment``."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    deployment_key: str = ""
    dataset: str = ""
    slo_preset: str = DEFAULT_SLO_PRESET
    expectation: LatencyPerformanceExpectation | None = None
    assessment: SustainableDeploymentAssessment | None = None
    assessments: list[SustainableDeploymentAssessment] = Field(default_factory=list)

    @property
    def result(self) -> SustainableDeploymentAssessment | None:
        """Alias de ``assessment``."""
        return self.assessment


def build_sustainable_throughput_page_data(
    catalog: BenchmarkCatalog | None,
    *,
    slo_preset: str = DEFAULT_SLO_PRESET,
) -> SustainableThroughputPageData:
    """Construit la page durable à partir du seul catalogue 035."""
    expectation = _expectation_for(slo_preset)
    experiments = _experiments(catalog)
    metrics_by_deployment = _metrics_by_deployment(catalog)
    options = [_option_of(experiment) for experiment in experiments]
    rows: dict[str, SustainableDeploymentAssessment] = {}
    for experiment in experiments:
        selected = select_balanced_experiment(
            [
                candidate
                for candidate in experiments
                if candidate.deployment_key == experiment.deployment_key
            ]
        )
        if selected is None or selected is not experiment:
            continue
        rows[experiment.deployment_key] = assess_deployment(
            experiment,
            _metrics_for_experiment(catalog, experiment, metrics_by_deployment),
            expectation,
        )
    ordered = sorted(
        rows.values(),
        key=lambda row: (
            row.model,
            row.dataset,
            row.runtime_version,
            row.gpu_type,
            row.num_gpus,
            row.max_system_replicas,
        ),
    )
    return SustainableThroughputPageData(
        slo_presets=build_slo_presets(),
        deployments=ordered,
        experiments=options,
        default_slo_preset=expectation.name,
    )


def select_balanced_experiment(
    experiments: Sequence[ExperimentSummary],
) -> ExperimentSummary | None:
    """Choisit la mesure la plus proche de la charge équilibrée.

    La famille vient de 009 ; à famille égale, le run le plus récent gagne.
    Ce choix ne supprime aucune option du sélecteur : il ne fixe que la ligne
    par défaut d'un déploiement sur la page.
    """
    if not experiments:
        return None
    balanced = [
        experiment
        for experiment in experiments
        if _option_of(experiment).workload_family == "balanced"
    ]
    candidates = balanced or list(experiments)
    return max(candidates, key=_option_rank)


def select_balanced_deployment(
    experiments: Sequence[ExperimentSummary],
) -> ExperimentSummary | None:
    """Alias de ``select_balanced_experiment``."""
    return select_balanced_experiment(experiments)


def _option_rank(experiment: ExperimentSummary) -> tuple[int, int, str]:
    option = _option_of(experiment)
    family_rank = 1 if option.workload_family == "balanced" else 0
    date_rank = option.run_date.toordinal() if option.run_date else 0
    return (family_rank, date_rank, option.dataset)


def build_sustainable_page_data(
    catalog: BenchmarkCatalog | None,
    *,
    slo_preset: str = DEFAULT_SLO_PRESET,
) -> SustainableThroughputPageData:
    """Alias de ``build_sustainable_throughput_page_data``."""
    return build_sustainable_throughput_page_data(catalog, slo_preset=slo_preset)


def build_sustainable_page(
    catalog: BenchmarkCatalog | None,
    *,
    slo_preset: str = DEFAULT_SLO_PRESET,
) -> SustainableThroughputPageData:
    """Alias court de ``build_sustainable_throughput_page_data``."""
    return build_sustainable_throughput_page_data(catalog, slo_preset=slo_preset)


def build_sustainable_throughput_page(
    catalog: BenchmarkCatalog | None,
    *,
    slo_preset: str = DEFAULT_SLO_PRESET,
) -> SustainableThroughputPageData:
    """Alias de ``build_sustainable_throughput_page_data``."""
    return build_sustainable_throughput_page_data(catalog, slo_preset=slo_preset)


def build_sustainable_assessment(
    catalog: BenchmarkCatalog | None,
    request: SustainableAssessmentRequest | Mapping[str, Any] | str | None = None,
    *,
    deployment_key: str | None = None,
    dataset: str | None = None,
    slo_preset: str | None = None,
    max_itl_ms: float | None = None,
    min_prefill_speed_tok_s: float | None = None,
) -> SustainableAssessmentResponse:
    """Évalue un déploiement sélectionné, ou tous si aucun filtre n'est fourni.

    Les appels directs ``(catalogue, "clé")``, ``(catalogue, requête)`` et
    ``(catalogue, deployment_key=...)`` sont acceptés ; la route 040 transmet
    la requête validée par Pydantic.
    """
    if isinstance(request, str):
        deployment_key = request
        request = None
    if isinstance(request, Mapping):
        request = SustainableAssessmentRequest.model_validate(request)
    if request is None:
        request = SustainableAssessmentRequest()
    selection = request
    chosen_key = deployment_key if deployment_key is not None else selection.deployment_key
    chosen_dataset = dataset if dataset is not None else selection.dataset
    chosen_preset = (
        slo_preset if slo_preset is not None else selection.performance_mode or selection.slo_preset
    )
    custom_itl = (
        max_itl_ms
        if max_itl_ms is not None
        else selection.custom_max_itl_ms
        if selection.custom_max_itl_ms is not None
        else selection.max_itl_ms
    )
    custom_prefill = (
        min_prefill_speed_tok_s
        if min_prefill_speed_tok_s is not None
        else selection.custom_min_prefill_speed_tok_s
        if selection.custom_min_prefill_speed_tok_s is not None
        else selection.min_prefill_speed_tok_s
    )
    expectation = _custom_expectation(
        _expectation_for(chosen_preset),
        max_itl_ms=custom_itl,
        min_prefill_speed_tok_s=custom_prefill,
    )
    experiments = [
        experiment
        for experiment in _experiments(catalog)
        if _matches(
            experiment,
            deployment_key=chosen_key,
            model=selection.model,
            runtime_version=selection.runtime_version,
            gpu_type=selection.gpu_type,
            num_gpus=selection.num_gpus,
            max_system_replicas=selection.max_system_replicas,
            dataset=chosen_dataset,
        )
    ]
    metrics_by_deployment = _metrics_by_deployment(catalog)
    assessments: list[SustainableDeploymentAssessment] = []
    seen: set[tuple[str, str]] = set()
    for experiment in experiments:
        key = (experiment.deployment_key, experiment.dataset)
        if key in seen:
            continue
        seen.add(key)
        assessments.append(
            assess_deployment(
                experiment,
                _metrics_for_experiment(catalog, experiment, metrics_by_deployment),
                expectation,
            )
        )
    first = assessments[0] if assessments else None
    return SustainableAssessmentResponse(
        deployment_key=first.deployment_key if first else (chosen_key or ""),
        dataset=first.dataset if first else (chosen_dataset or ""),
        slo_preset=expectation.name,
        expectation=expectation,
        assessment=first,
        assessments=assessments,
    )


def build_slo_assessment(
    catalog: BenchmarkCatalog | None,
    request: SustainableAssessmentRequest | Mapping[str, Any] | str | None = None,
    **kwargs: Any,
) -> SustainableAssessmentResponse:
    """Alias de ``build_sustainable_assessment``."""
    return build_sustainable_assessment(catalog, request, **kwargs)


def assess_deployment(
    experiment: ExperimentSummary,
    metrics: Sequence[MetricRow],
    expectation: LatencyPerformanceExpectation,
) -> SustainableDeploymentAssessment:
    """Évalue un déploiement pour un dataset et une attente SLO."""
    option = _option_of(experiment)
    ordered = sorted(metrics, key=lambda row: row.concurrency)
    points = assess_concurrency_points(list(ordered), expectation)
    sustainable = find_max_sustainable_concurrency(points)
    return SustainableDeploymentAssessment(
        deployment_key=experiment.deployment_key,
        model=experiment.model,
        runtime_version=experiment.runtime_version,
        gpu_type=experiment.gpu_type,
        num_gpus=experiment.num_gpus,
        max_system_replicas=experiment.max_system_replicas,
        dataset=experiment.dataset,
        prompt_tokens=option.prompt_tokens,
        output_tokens=option.output_tokens,
        total_tokens=option.total_tokens,
        workload_family=option.workload_family,
        slo_preset=expectation.name,
        max_sustainable_concurrency=sustainable,
        saturated=sweep_is_saturated(points),
        meets_slo_at_min_concurrency=meets_slo_at_min_concurrency(points, expectation),
        metric_count=len(points),
        metrics=list(ordered),
        assessments=points,
    )


def _option_of(experiment: ExperimentSummary) -> ExperimentOption:
    config = getattr(experiment, "dataset_config", None)
    tokens = dataset_token_profile(config if isinstance(config, Mapping) else None)
    if tokens is None:
        tokens = _tokens_from_workload_shape(experiment.dataset)
    family = workload_profile_family(tokens) if tokens is not None else ""
    return ExperimentOption(
        deployment_key=experiment.deployment_key,
        model=experiment.model,
        runtime_version=experiment.runtime_version,
        gpu_type=experiment.gpu_type,
        num_gpus=experiment.num_gpus,
        max_system_replicas=experiment.max_system_replicas,
        dataset=experiment.dataset,
        prompt_tokens=tokens.prompt_tokens if tokens is not None else None,
        output_tokens=tokens.output_tokens if tokens is not None else None,
        total_tokens=tokens.total_tokens if tokens is not None else None,
        workload_family=family,
        run_date=_date_of(getattr(experiment, "run_date", None)),
    )


def _tokens_from_workload_shape(name: str) -> DatasetTokens | None:
    shape = PERF_WORKLOAD_SHAPES.get(name)
    if shape is None:
        return None
    return DatasetTokens(prompt_tokens=shape.prompt_tokens, output_tokens=shape.output_tokens)


def _experiments(catalog: BenchmarkCatalog | None) -> list[ExperimentSummary]:
    return list(getattr(catalog, "experiments", ()) or ())


def _metrics_by_deployment(catalog: BenchmarkCatalog | None) -> Mapping[str, Sequence[MetricRow]]:
    metrics = getattr(catalog, "metrics", None)
    if isinstance(metrics, Mapping):
        return metrics
    return {}


def _metrics_for_experiment(
    catalog: BenchmarkCatalog | None,
    experiment: ExperimentSummary,
    metrics_by_deployment: Mapping[str, Sequence[MetricRow]],
) -> list[MetricRow]:
    """Sélectionne les mesures de l'expérience, jamais celles du déploiement.

    Deux datasets ou deux configurations runtime peuvent partager une clé de
    déploiement ; fusionner leurs lignes ferait évaluer un SLO sur un autre
    workload. Le catalogue PostgreSQL expose l'index exact par identifiant.
    Les catalogues construits à la main sans index gardent le repli historique
    par déploiement.
    """
    by_id = getattr(catalog, "_by_id", None)
    experiment_id = getattr(experiment, "id", None)
    if isinstance(by_id, Mapping) and by_id:
        return list(by_id.get(str(experiment_id or ""), ()))
    return list(metrics_by_deployment.get(experiment.deployment_key, ()))


def _expectation_for(name: str | None) -> LatencyPerformanceExpectation:
    if not name:
        return CLASSIC_EXPECTATION
    return EXPECTATIONS_BY_NAME.get(name, CLASSIC_EXPECTATION)


def _custom_expectation(
    base: LatencyPerformanceExpectation,
    *,
    max_itl_ms: float | None,
    min_prefill_speed_tok_s: float | None,
) -> LatencyPerformanceExpectation:
    if max_itl_ms is None and min_prefill_speed_tok_s is None:
        return base
    return LatencyPerformanceExpectation(
        name="custom",
        min_prefill_speed_tok_s=(
            min_prefill_speed_tok_s
            if min_prefill_speed_tok_s is not None
            else base.min_prefill_speed_tok_s
        ),
        max_itl_ms=max_itl_ms if max_itl_ms is not None else base.max_itl_ms,
        description=f"Seuils personnalisés dérivés de {base.name}.",
    )


def _matches(
    experiment: ExperimentSummary,
    *,
    deployment_key: str | None,
    model: str | None,
    runtime_version: str | None,
    gpu_type: str | None,
    num_gpus: int | None,
    max_system_replicas: int | None,
    dataset: str | None,
) -> bool:
    if deployment_key and experiment.deployment_key != deployment_key:
        return False
    if model and experiment.model != model:
        return False
    if runtime_version and experiment.runtime_version != runtime_version:
        return False
    if gpu_type and experiment.gpu_type != gpu_type:
        return False
    if num_gpus is not None and experiment.num_gpus != num_gpus:
        return False
    if max_system_replicas is not None and experiment.max_system_replicas != max_system_replicas:
        return False
    if dataset and experiment.dataset != dataset:
        return False
    return True


def _outranks(candidate: SustainableDeploymentAssessment, incumbent: Any) -> bool:
    candidate_date = _date_of(getattr(candidate, "run_date", None))
    incumbent_date = _date_of(getattr(incumbent, "run_date", None))
    return candidate_date > incumbent_date


def _date_of(value: Any) -> date:
    if isinstance(value, date):
        return value
    return date.min
