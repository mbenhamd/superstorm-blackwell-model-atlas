"""Jointure Artificial Analysis × durabilité mesurée.

Le catalogue de banc ne contient pas les scores AA : ils sont copiés dans
``data/`` et lus ici. Une configuration sans score AA n'est jamais retirée
silencieusement ; elle apparaît dans ``unscored_deployments``. Les modèles
AA absents du catalogue sont exposés comme références.
"""

from __future__ import annotations

import csv
import json
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from apps.engine.constants import PROJECT_ROOT
from apps.engine.domains.dashboard.compare_benchmarks import get_distinct_deployments
from apps.engine.models.benchmark_catalog import BenchmarkCatalog, ExperimentSummary, MetricRow
from apps.engine.models.benchmark_sustainability import (
    assess_concurrency_points,
    find_max_sustainable_concurrency,
)
from apps.engine.models.run_identity import (
    base_model_of,
    normalize_model_token,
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
    "AaModelScores",
    "ReferenceModels",
    "DEFAULT_AA_AS_OF_PATH",
    "DEFAULT_AA_LEADERBOARD_PATH",
    "DEFAULT_AA_REFERENCE_PATH",
    "DEFAULT_AA_VERBOSITY_PATH",
    "DEFAULT_PRODUCTION_PATH",
    "IntelligencePageData",
    "IntelligencePoint",
    "benchmark_key_of",
    "build_intelligence_view",
    "read_aa_scores",
    "read_production_keys",
    "read_reference_models",
    "scores_updated_at",
]

DEFAULT_AA_AS_OF_PATH = PROJECT_ROOT / "data" / "artificial_analysis_as_of.json"
DEFAULT_AA_LEADERBOARD_PATH = (
    PROJECT_ROOT / "data" / "artificial_analysis_intelligence_leaderboard.csv"
)
DEFAULT_AA_REFERENCE_PATH = PROJECT_ROOT / "data" / "artificial_analysis_reference_models.csv"
DEFAULT_AA_VERBOSITY_PATH = PROJECT_ROOT / "data" / "artificial_analysis_token_verbosity.csv"
DEFAULT_PRODUCTION_PATH = PROJECT_ROOT / "data" / "production_deployments.csv"

_MODEL_COLUMNS = ("model", "name", "model_name", "short_name", "aa_model")
_SLUG_COLUMNS = ("slug", "model_slug", "aa_slug", "key")
_SCORE_COLUMNS = (
    "intelligence_index",
    "intelligence",
    "aa_intelligence_index",
    "index",
    "composite",
)
_VERBOSITY_COLUMNS = ("verbosity", "token_verbosity", "tokens_verbosity", "verbosity_index")
_LINK_COLUMNS = ("editor_url", "url", "link", "model_url", "page_url")


@dataclass(frozen=True)
class AaModelScores:
    """Scores AA d'un modèle, à l'échelle du modèle (pas du déploiement)."""

    key: str
    model: str = ""
    slug: str = ""
    intelligence_index: float | None = None
    verbosity: float | None = None
    editor_url: str = ""
    components: Mapping[str, float] = field(default_factory=dict)
    excluded: bool = False
    reason: str = ""

    @property
    def intelligence(self) -> float | None:
        return self.intelligence_index

    @property
    def link(self) -> str:
        return self.editor_url

    @property
    def aa_key(self) -> str:
        return self.key


class ReferenceModels(list[AaModelScores]):
    """Liste de modèles de référence, interrogeable aussi par clé.

    Le chargeur renvoie une séquence (l'ordre du CSV est celui du graphe),
    mais les appelants historiques peuvent indexer par clé comme un mapping.
    """

    def __getitem__(self, key: Any) -> Any:
        if isinstance(key, (int, slice)):
            return super().__getitem__(key)
        for row in self:
            if row.key == key or row.slug == key:
                return row
        raise KeyError(key)

    def get(self, key: str, default: Any = None) -> Any:
        try:
            return self[key]
        except KeyError:
            return default

    def keys(self) -> list[str]:
        return [row.key for row in self]

    def values(self) -> list[AaModelScores]:
        return list(self)

    def items(self) -> list[tuple[str, AaModelScores]]:
        return [(row.key, row) for row in self]

    def __contains__(self, item: object) -> bool:
        if isinstance(item, str):
            return any(row.key == item or row.slug == item for row in self)
        return super().__contains__(item)

    def __eq__(self, other: object) -> bool:
        if isinstance(other, Mapping):
            return {row.key: row for row in self} == dict(other)
        return super().__eq__(other)


@dataclass(frozen=True)
class IntelligencePoint:
    """Un déploiement confronté au score AA de son modèle."""

    deployment_key: str
    model: str = ""
    label: str = ""
    aa_key: str = ""
    intelligence_index: float | None = None
    verbosity: float | None = None
    output_tokens_per_second: float | None = None
    total_tokens_per_second: float | None = None
    sustainable_concurrency: int | None = None
    sustainable_tokens_per_minute: float | None = None
    sustainable_tokens_per_minute_per_gpu: float | None = None
    gpu_type: str = ""
    num_gpus: int = 0
    max_system_replicas: int = 1
    dataset: str = ""
    run_date: Any = None
    editor_url: str = ""
    measured: bool = False
    unscored: bool = False
    excluded: bool = False
    reason: str = ""

    @property
    def intelligence(self) -> float | None:
        return self.intelligence_index

    @property
    def throughput(self) -> float | None:
        return self.sustainable_tokens_per_minute_per_gpu

    @property
    def total_gpus(self) -> int:
        return self.num_gpus * max(self.max_system_replicas, 1)


class IntelligencePageData(BaseModel):
    """Charge utile de ``/api/intelligence-page``."""

    model_config = ConfigDict(extra="allow")

    points: list[IntelligencePoint] = Field(default_factory=list)
    excluded_models: list[AaModelScores] = Field(default_factory=list)
    unscored_deployments: list[IntelligencePoint] = Field(default_factory=list)
    reference_models: list[AaModelScores] = Field(default_factory=list)
    production_keys: list[str] = Field(default_factory=list)
    as_of: str = ""
    aa_version: str = ""
    datasets: list[str] = Field(default_factory=list)
    slo_presets: list[SloPreset] = Field(default_factory=build_slo_presets)
    default_slo_preset: str = "classic"
    catalog_size: int = 0

    @property
    def models(self) -> list[IntelligencePoint]:
        return self.points

    @property
    def excluded(self) -> list[AaModelScores]:
        return self.excluded_models

    @property
    def unscored(self) -> list[IntelligencePoint]:
        return self.unscored_deployments

    @property
    def measured_points(self) -> list[IntelligencePoint]:
        return [point for point in self.points if point.measured]


def benchmark_key_of(value: object) -> str:
    """Clé canonique d'un nom de modèle ou d'un slug AA."""
    text = _text(value)
    if not text:
        return ""
    base = base_model_of(text) or normalize_model_token(text)
    key = normalize_model_token(base) or normalize_model_token(text)
    # ``Qwen 3.8`` se normalise en ``qwen-3-8`` alors que la clé de catalogue
    # est ``qwen3-8`` : on recolle le préfixe de famille au numéro de version.
    if key.startswith("qwen-"):
        key = "qwen" + key[len("qwen-") :]
    return key


def read_aa_scores(
    path: str | Path | None = None,
    *,
    verbosity_path: str | Path | None = None,
) -> dict[str, AaModelScores]:
    """Lit le classement AA et indexe les scores par clé canonique."""
    rows = _read_rows(path or DEFAULT_AA_LEADERBOARD_PATH)
    verbosity = read_token_verbosity(verbosity_path)
    scores: dict[str, AaModelScores] = {}
    for row in rows:
        name = _first(row, _MODEL_COLUMNS)
        slug = _first(row, _SLUG_COLUMNS)
        if not name and slug:
            name = slug.replace("-", " ")
        key = benchmark_key_of(name or slug)
        if not key:
            continue
        components: dict[str, float] = {}
        ignored = {
            *_MODEL_COLUMNS,
            *_SLUG_COLUMNS,
            *_SCORE_COLUMNS,
            *_VERBOSITY_COLUMNS,
            *_LINK_COLUMNS,
        }
        for column, raw in row.items():
            if not column or column.lower() in ignored:
                continue
            number = _float(raw)
            if number is not None:
                components[str(column)] = number
        editor = _first(row, _LINK_COLUMNS)
        if not editor and slug:
            editor = f"https://artificialanalysis.ai/models/{slug}"
        score = AaModelScores(
            key=key,
            model=name or key,
            slug=slug,
            intelligence_index=_float(_first(row, _SCORE_COLUMNS)),
            verbosity=_float(_first(row, _VERBOSITY_COLUMNS)) or verbosity.get(key),
            editor_url=editor,
            components=components,
        )
        scores[key] = score
    for key, value in verbosity.items():
        if key not in scores:
            scores[key] = AaModelScores(key=key, model=key, verbosity=value)
    return scores


def read_token_verbosity(path: str | Path | None = None) -> dict[str, float]:
    """Lit le CSV de verbosité AA (modèle → jetons par seconde)."""
    result: dict[str, float] = {}
    for row in _read_rows(path or DEFAULT_AA_VERBOSITY_PATH):
        name = _first(row, _MODEL_COLUMNS)
        slug = _first(row, _SLUG_COLUMNS)
        key = benchmark_key_of(name or slug)
        value = _float(_first(row, _VERBOSITY_COLUMNS))
        if key and value is not None:
            result[key] = value
    return result


def read_reference_models(path: str | Path | None = None) -> ReferenceModels:
    """Lit les modèles de référence AA affichés autour du catalogue."""
    result = ReferenceModels()
    for row in _read_rows(path or DEFAULT_AA_REFERENCE_PATH):
        name = _first(row, _MODEL_COLUMNS)
        slug = _first(row, _SLUG_COLUMNS)
        key = benchmark_key_of(name or slug)
        if not key:
            continue
        result.append(
            AaModelScores(
                key=key,
                model=name or key,
                slug=slug,
                intelligence_index=_float(_first(row, _SCORE_COLUMNS)),
                verbosity=_float(_first(row, _VERBOSITY_COLUMNS)),
                editor_url=_first(row, _LINK_COLUMNS)
                or (f"https://artificialanalysis.ai/models/{slug}" if slug else ""),
            )
        )
    return result


def read_production_keys(path: str | Path | None = None) -> set[str]:
    """Lit l'inventaire local des modèles déjà en production.

    Le fichier livré est un gabarit à en-tête seul : l'opérateur fournit son
    inventaire localement, jamais dans Git.
    """
    result: set[str] = set()
    for row in _read_rows(path or DEFAULT_PRODUCTION_PATH):
        value = _first(row, ("model_key", "key", "model", "name", "deployment_key"))
        key = benchmark_key_of(value)
        if key:
            result.add(key)
    return result


def scores_updated_at(path: str | Path | None = None) -> str:
    """Date de publication AA, au format ISO ``YYYY-MM-DD``."""
    target = Path(path or DEFAULT_AA_AS_OF_PATH)
    if not target.exists():
        return ""
    try:
        payload = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return ""
    if not isinstance(payload, Mapping):
        return ""
    value = payload.get("as_of") or payload.get("scores_updated_at") or payload.get("updated_at")
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return _text(value)


def build_intelligence_view(
    catalog: BenchmarkCatalog,
    aa_scores: Mapping[str, AaModelScores] | None = None,
    production_keys: Iterable[str] | None = None,
    reference_models: Sequence[AaModelScores] | Mapping[str, Any] | None = None,
    *,
    dataset: str | None = None,
    slo_preset: str | None = None,
    as_of: str | None = None,
    aa_version: str | None = None,
) -> IntelligencePageData:
    """Construit la page AA × débit durable sans perdre aucune configuration."""
    scores = dict(aa_scores) if aa_scores is not None else read_aa_scores()
    production = {
        benchmark_key_of(key)
        for key in (production_keys if production_keys is not None else read_production_keys())
    }
    reference_rows = _reference_rows(reference_models)
    aliases = _reference_aliases(reference_models)
    expectation = _expectation(slo_preset)
    deployments = get_distinct_deployments(catalog)
    experiments = list(getattr(catalog, "experiments", []) or [])
    metrics = _metrics(catalog)
    catalog_keys: set[str] = set()
    points: list[IntelligencePoint] = []
    unscored: list[IntelligencePoint] = []
    for deployment in deployments:
        model = getattr(deployment, "model", "") or ""
        key = benchmark_key_of(model)
        catalog_keys.add(key)
        candidates = [
            item
            for item in experiments
            if item.deployment_key == getattr(deployment, "deployment_key", "")
        ]
        experiment = _pick_experiment(candidates, dataset)
        point = _point_of(
            deployment,
            experiment,
            _metrics_for_experiment(
                catalog,
                experiment,
                getattr(deployment, "deployment_key", ""),
                metrics,
            ),
            scores,
            aliases,
            expectation,
            dataset=dataset,
        )
        points.append(point)
        if point.unscored:
            unscored.append(point)
    excluded = [
        score for key, score in scores.items() if key in production and key not in catalog_keys
    ]
    known = catalog_keys | production
    reference_rows = [score for key, score in sorted(scores.items()) if key not in known]
    names = _dataset_names(experiments)
    return IntelligencePageData(
        points=points,
        excluded_models=excluded,
        unscored_deployments=unscored,
        reference_models=list(reference_rows),
        production_keys=sorted(production),
        as_of=as_of if as_of is not None else scores_updated_at(),
        aa_version=aa_version or _aa_version(),
        datasets=names,
        slo_presets=build_slo_presets(),
        default_slo_preset=expectation.name,
        catalog_size=len(deployments),
    )


def _point_of(
    deployment: Any,
    experiment: ExperimentSummary | None,
    metrics: Sequence[MetricRow],
    scores: Mapping[str, AaModelScores],
    references: Mapping[str, str],
    expectation: LatencyPerformanceExpectation,
    *,
    dataset: str | None,
) -> IntelligencePoint:
    model = getattr(deployment, "model", "") or ""
    key = benchmark_key_of(model)
    aa_key = references.get(key, key)
    score = scores.get(aa_key) or scores.get(key)
    selected = list(metrics) if experiment is not None else []
    if dataset is not None and getattr(experiment, "dataset", "") != dataset:
        selected = []
    selected.sort(key=lambda point: point.concurrency)
    concurrency = find_max_sustainable_concurrency(assess_concurrency_points(selected, expectation))
    best = _best_metric(selected, concurrency)
    # The catalog records GPUs per measured deployment. A replica cap is a
    # scheduling limit, not an observed replica count, so it must not inflate
    # the denominator of a measured throughput point.
    measured_gpus = _measured_deployment_gpus(deployment, experiment)
    aggregate_throughput = None
    per_gpu_throughput = None
    if best is not None and concurrency is not None:
        aggregate_throughput = best.output_tokens_per_second * 60.0
        if measured_gpus:
            per_gpu_throughput = aggregate_throughput / measured_gpus
    throughput = per_gpu_throughput
    unscored = score is None or score.intelligence_index is None
    return IntelligencePoint(
        deployment_key=getattr(deployment, "deployment_key", ""),
        model=model,
        label=_label(experiment, deployment),
        aa_key=aa_key if score is not None else "",
        intelligence_index=score.intelligence_index if score is not None else None,
        verbosity=score.verbosity if score is not None else None,
        output_tokens_per_second=best.output_tokens_per_second if best else None,
        total_tokens_per_second=best.total_tokens_per_second if best else None,
        sustainable_concurrency=concurrency,
        sustainable_tokens_per_minute=aggregate_throughput,
        sustainable_tokens_per_minute_per_gpu=throughput,
        gpu_type=getattr(deployment, "gpu_type", "") or "",
        num_gpus=int(getattr(deployment, "num_gpus", 0) or 0),
        max_system_replicas=int(getattr(deployment, "max_system_replicas", 1) or 1),
        dataset=getattr(experiment, "dataset", "") if experiment is not None else "",
        run_date=getattr(experiment, "run_date", None) if experiment is not None else None,
        editor_url=score.editor_url if score is not None else "",
        measured=best is not None and concurrency is not None,
        unscored=unscored,
        reason="AA composite absent" if unscored else "",
    )


def _reference_rows(
    value: Sequence[AaModelScores] | Mapping[str, Any] | None,
) -> ReferenceModels:
    if value is None:
        return read_reference_models()
    if isinstance(value, Mapping):
        rows = ReferenceModels()
        for key, item in value.items():
            if isinstance(item, AaModelScores):
                rows.append(item)
            else:
                rows.append(AaModelScores(key=benchmark_key_of(key), model=str(key)))
        return rows
    return ReferenceModels(
        item
        if isinstance(item, AaModelScores)
        else AaModelScores(key=benchmark_key_of(item), model=str(item))
        for item in value
    )


def _reference_aliases(
    value: Sequence[AaModelScores] | Mapping[str, Any] | None,
) -> dict[str, str]:
    aliases: dict[str, str] = {}
    if isinstance(value, Mapping):
        for key, item in value.items():
            target = getattr(item, "key", None) or item
            aliases[benchmark_key_of(key)] = benchmark_key_of(target)
    elif value is not None:
        for row in value:
            if isinstance(row, AaModelScores):
                aliases.setdefault(row.key, row.key)
    return aliases


def _best_metric(
    metrics: Sequence[MetricRow], sustainable_concurrency: int | None = None
) -> MetricRow | None:
    """Return the measured row at Cmax, never a non-SLO peak row."""
    if sustainable_concurrency is None:
        return None
    return next(
        (metric for metric in metrics if metric.concurrency == sustainable_concurrency),
        None,
    )


def _pick_experiment(
    candidates: Sequence[ExperimentSummary], dataset: str | None
) -> ExperimentSummary | None:
    if not candidates:
        return None
    if dataset is not None:
        candidates = [item for item in candidates if item.dataset == dataset]
        if not candidates:
            return None
    return max(
        candidates,
        key=lambda item: getattr(item, "run_date", None) or date.min,
    )


def _metrics_for_experiment(
    catalog: BenchmarkCatalog,
    experiment: ExperimentSummary | None,
    deployment_key: str,
    by_deployment: Mapping[str, Sequence[MetricRow]],
) -> list[MetricRow]:
    """Read metrics by experiment id before falling back to legacy catalogs."""
    by_id = getattr(catalog, "_by_id", None)
    experiment_id = getattr(experiment, "id", None)
    if isinstance(by_id, Mapping) and by_id and experiment_id:
        return list(by_id.get(str(experiment_id), ()))
    return list(by_deployment.get(deployment_key, ()))


def _measured_deployment_gpus(
    deployment: Any, experiment: ExperimentSummary | None = None
) -> int | None:
    """Return an explicit observed GPU denominator, never a replica inference."""
    system_config = getattr(experiment, "system_config", None)
    if isinstance(system_config, Mapping):
        counts = [
            system_config[key]
            for key in ("measuredDeploymentGpus", "measured_deployment_gpus")
            if key in system_config
        ]
        if counts:
            if any(type(n) is not int or n <= 0 or n != counts[0] for n in counts):
                return None
            return counts[0]
    replicas = getattr(deployment, "max_system_replicas", 1)
    gpus = getattr(deployment, "num_gpus", None)
    return gpus if replicas == 1 and type(gpus) is int and gpus > 0 else None


def _label(experiment: ExperimentSummary | None, deployment: Any) -> str:
    model = getattr(deployment, "model", "") or ""
    base = base_model_of(model) or model
    config = runtime_config_label(
        getattr(experiment, "runtime_config", None) if experiment else None
    )
    return f"{base} · {config}" if config and config != "default" else base


def _expectation(name: str | None) -> LatencyPerformanceExpectation:
    return EXPECTATIONS_BY_NAME.get(name or "classic", CLASSIC_EXPECTATION)


def _aa_version() -> str:
    target = DEFAULT_AA_AS_OF_PATH
    if not target.exists():
        return ""
    try:
        payload = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return ""
    if isinstance(payload, Mapping):
        return _text(payload.get("version") or payload.get("aa_version") or payload.get("source"))
    return ""


def _dataset_names(experiments: Sequence[ExperimentSummary]) -> list[str]:
    names: list[str] = []
    for experiment in experiments:
        name = getattr(experiment, "dataset", "")
        if name and name not in names:
            names.append(name)
    return names


def _metrics(catalog: Any) -> dict[str, list[MetricRow]]:
    metrics = getattr(catalog, "metrics", None)
    if isinstance(metrics, Mapping):
        return {str(key): list(value) for key, value in metrics.items()}
    return {}


def _read_rows(path: str | Path) -> list[dict[str, str]]:
    target = Path(path)
    if not target.exists():
        return []
    try:
        with target.open(encoding="utf-8", newline="") as handle:
            return [
                {str(key or "").strip(): (value or "").strip() for key, value in row.items()}
                for row in csv.DictReader(handle)
            ]
    except (OSError, csv.Error):
        return []


def _first(row: Mapping[str, str], columns: Iterable[str]) -> str:
    for column in columns:
        value = row.get(column, "")
        if value:
            return value
    lowered = {key.lower(): value for key, value in row.items()}
    for column in columns:
        value = lowered.get(column.lower(), "")
        if value:
            return value
    return ""


def _text(value: object) -> str:
    if value is None:
        return ""
    return str(value).strip()


def _float(value: object) -> float | None:
    if value is None:
        return None
    text = str(value).strip().replace(",", "")
    if not text or text.lower() in {"n/a", "na", "none", "null", "-"}:
        return None
    try:
        return float(text)
    except (TypeError, ValueError):
        return None
