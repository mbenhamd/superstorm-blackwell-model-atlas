"""Champions par jeu de données pour le tableau de bord.

Un champion est la configuration qui tient la plus grande concurrence sous
le SLO demandé pour un jeu donné. Le calcul réutilise les fonctions de
durabilité de 008 ; aucune métrique n'est recalculée ici.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from apps.engine.models.benchmark_catalog import BenchmarkCatalog, ExperimentSummary, MetricRow
from apps.engine.models.benchmark_sustainability import (
    assess_concurrency_points,
    find_max_sustainable_concurrency,
    sweep_is_saturated,
)
from apps.engine.models.sustainable_throughput import (
    CLASSIC_EXPECTATION,
    EXPECTATIONS_BY_NAME,
    LatencyPerformanceExpectation,
    SloPreset,
    build_slo_presets,
)

__all__ = [
    "ChampionRow",
    "DatasetChampionsPageData",
    "build_dataset_champions",
    "build_dataset_champions_page_data",
    "get_dataset_champions",
]


class ChampionRow(BaseModel):
    """Une cellule « champion » du tableau par jeu de données."""

    model_config = ConfigDict(extra="allow")

    dataset: str = ""
    deployment_key: str = ""
    model: str = ""
    label: str = ""
    engine: str = ""
    runtime_version: str = ""
    gpu_type: str = ""
    num_gpus: int = 0
    max_system_replicas: int = 1
    max_sustainable_concurrency: int | None = None
    output_tokens_per_second: float | None = None
    total_tokens_per_second: float | None = None
    saturated: bool = False
    slo_preset: str = "classic"
    run_date: Any = None
    experiment_count: int = 1

    @property
    def total_gpus(self) -> int:
        return self.num_gpus * max(self.max_system_replicas, 1)


class DatasetChampionsPageData(BaseModel):
    """Charge utile de ``/api/dataset-champions``."""

    model_config = ConfigDict(extra="allow")

    champions: list[ChampionRow] = Field(default_factory=list)
    datasets: list[str] = Field(default_factory=list)
    slo_presets: list[SloPreset] = Field(default_factory=build_slo_presets)
    default_slo_preset: str = "classic"

    @property
    def rows(self) -> list[ChampionRow]:
        return self.champions


def get_dataset_champions(
    catalog: BenchmarkCatalog,
    *,
    datasets: Sequence[str] | None = None,
    slo_preset: str | None = None,
    expectation: LatencyPerformanceExpectation | None = None,
) -> list[ChampionRow]:
    """Meilleure configuration mesurée pour chaque jeu demandé."""
    experiments = _experiments(catalog)
    metrics = _metrics(catalog)
    expectation = expectation or _expectation(slo_preset)
    names = list(datasets) if datasets is not None else _dataset_names(experiments, metrics)
    rows: list[ChampionRow] = []
    for dataset in names:
        candidates = _candidates(experiments, metrics, dataset, expectation)
        if not candidates:
            continue
        candidates.sort(key=_champion_sort_key, reverse=True)
        rows.append(candidates[0])
    return rows


def build_dataset_champions(
    catalog: BenchmarkCatalog,
    *,
    datasets: Sequence[str] | None = None,
    slo_preset: str | None = None,
) -> list[ChampionRow]:
    return get_dataset_champions(catalog, datasets=datasets, slo_preset=slo_preset)


def build_dataset_champions_page_data(
    catalog: BenchmarkCatalog,
    *,
    datasets: Sequence[str] | None = None,
    slo_preset: str | None = None,
) -> DatasetChampionsPageData:
    rows = get_dataset_champions(catalog, datasets=datasets, slo_preset=slo_preset)
    names = [row.dataset for row in rows]
    if datasets is not None:
        names = list(dict.fromkeys([*names, *datasets]))
    else:
        names = list(
            dict.fromkeys([*names, *_dataset_names(_experiments(catalog), _metrics(catalog))])
        )
    return DatasetChampionsPageData(
        champions=rows,
        datasets=names,
        slo_presets=build_slo_presets(),
        default_slo_preset=_expectation(slo_preset).name,
    )


def _candidates(
    experiments: Sequence[ExperimentSummary],
    metrics: Mapping[str, Sequence[MetricRow]],
    dataset: str,
    expectation: LatencyPerformanceExpectation,
) -> list[ChampionRow]:
    by_key = {experiment.deployment_key: experiment for experiment in experiments}
    rows: list[ChampionRow] = []
    for key, points in metrics.items():
        experiment = by_key.get(key)
        if experiment is None:
            continue
        if getattr(experiment, "dataset", "") != dataset:
            continue
        levels = sorted(points, key=lambda point: point.concurrency)
        assessments = assess_concurrency_points(levels, expectation)
        concurrency = find_max_sustainable_concurrency(assessments)
        if concurrency is None:
            continue
        passing = [point for point in levels if point.concurrency == concurrency]
        best = passing[0] if passing else levels[-1]
        rows.append(
            ChampionRow(
                dataset=dataset,
                deployment_key=key,
                model=getattr(experiment, "model", ""),
                label=_label(experiment),
                engine=getattr(experiment, "engine", ""),
                runtime_version=getattr(experiment, "runtime_version", ""),
                gpu_type=getattr(experiment, "gpu_type", ""),
                num_gpus=getattr(experiment, "num_gpus", 0) or 0,
                max_system_replicas=getattr(experiment, "max_system_replicas", 1) or 1,
                max_sustainable_concurrency=concurrency,
                output_tokens_per_second=best.output_tokens_per_second,
                total_tokens_per_second=best.total_tokens_per_second,
                saturated=sweep_is_saturated(assessments),
                slo_preset=expectation.name,
                run_date=getattr(experiment, "run_date", None),
                experiment_count=1,
            )
        )
    return rows


def _champion_sort_key(row: ChampionRow) -> tuple[int, float, float, str]:
    return (
        int(row.max_sustainable_concurrency or 0),
        float(row.total_tokens_per_second or 0.0),
        float(row.output_tokens_per_second or 0.0),
        row.deployment_key,
    )


def _label(experiment: ExperimentSummary) -> str:
    from apps.engine.models.run_identity import base_model_of, runtime_config_label

    model = base_model_of(getattr(experiment, "model", "")) or getattr(experiment, "model", "")
    config = runtime_config_label(getattr(experiment, "runtime_config", None))
    return f"{model} · {config}" if config and config != "default" else model


def _expectation(name: str | None) -> LatencyPerformanceExpectation:
    if name:
        return EXPECTATIONS_BY_NAME.get(name, CLASSIC_EXPECTATION)
    return CLASSIC_EXPECTATION


def _dataset_names(
    experiments: Sequence[ExperimentSummary], metrics: Mapping[str, Sequence[MetricRow]]
) -> list[str]:
    names: list[str] = []
    for experiment in experiments:
        name = getattr(experiment, "dataset", "")
        if name and name not in names:
            names.append(name)
    for points in metrics.values():
        for point in points:
            name = getattr(point, "dataset", "")
            if name and name not in names:
                names.append(name)
    return names


def _experiments(catalog: Any) -> list[ExperimentSummary]:
    return list(getattr(catalog, "experiments", []) or [])


def _metrics(catalog: Any) -> dict[str, list[MetricRow]]:
    metrics = getattr(catalog, "metrics", None)
    if isinstance(metrics, Mapping):
        return {str(key): list(value) for key, value in metrics.items()}
    return {}
