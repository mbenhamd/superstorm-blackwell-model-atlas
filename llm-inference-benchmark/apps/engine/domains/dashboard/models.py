"""Page des modèles : cartes épinglées et déploiements mesurés.

Les cartes viennent de la table ``models`` (chargée par 052) ou, hors base,
du document épinglé ``data/models/models.json`` livré par 035. Le catalogue
des mesures reste celui de 035 : ce module ne lit jamais ``experiments`` ou
``metrics`` directement et ne recompose pas les identités de run.
"""

from __future__ import annotations

import hashlib
import json
import re
import threading
import time
from collections.abc import Iterable, Mapping, Sequence
from datetime import date, datetime
from pathlib import Path
from typing import Any, cast

from pydantic import BaseModel, ConfigDict, Field

from apps.engine.constants import PROJECT_ROOT
from apps.engine.infra.postgres import fetch_model_rows
from apps.engine.models.benchmark_catalog import BenchmarkCatalog, ExperimentSummary
from apps.engine.models.model_catalog import (
    ModelCard,
    ModelVariant,
    model_for_benchmark_name,
    normalize_model_key,
)

__all__ = [
    "MODEL_CACHE_TTL_SECONDS",
    "MODEL_CATALOG_PATH",
    "ModelBenchmarkDeployment",
    "ModelCardDetail",
    "ModelCardSummary",
    "ModelCardVariant",
    "ModelsPageData",
    "build_model_card_detail",
    "build_models_page",
    "get_model_cards",
    "reset_model_cache",
]

#: Durée de vie du cache mémoire des cartes ; une lecture de base coûte un
#: aller-retour réseau et le catalogue ne change qu'à l'import 052.
MODEL_CACHE_TTL_SECONDS = 300.0
MODEL_CATALOG_PATH = PROJECT_ROOT / "data" / "models" / "models.json"

_CACHE_LOCK = threading.Lock()
_CACHE: list[ModelCard] | None = None
_CACHE_AT = 0.0
_CACHE_SOURCE = ""

#: Ordre des colonnes de ``MODELS_SELECT_SQL`` (019).
_MODEL_COLUMNS = (
    "key",
    "company",
    "name",
    "hf_id",
    "revision",
    "license",
    "layout",
    "context_tokens",
    "total_b",
    "active_b",
    "family_total_b",
    "family_active_b",
    "baseline_tp",
    "headline",
    "recommended",
    "evidence_status",
    "parameter_count_note",
    "config_projection",
    "variants",
    "engine_reviews",
    "readme_md",
    "additional_readmes",
    "raw",
    "as_of",
    "schema_version",
    "atlas_commit",
)
_JSON_COLUMNS = frozenset(
    {"config_projection", "variants", "engine_reviews", "additional_readmes", "raw"}
)


class ModelBenchmarkDeployment(BaseModel):
    """Un déploiement mesuré, replié sur sa configuration canonique.

    Les runs d'une même configuration (même version de moteur, même forme de
    GPU, même ``runtime_config``) sont regroupés : ``datasets`` liste toutes
    les charges mesurées et ``run_date`` retient la plus récente. La valeur
    durable est calculée sous le preset SLO de frontière.
    """

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    key: str = ""
    deployment_key: str = ""
    variant_key: str = ""
    measured_revision: str | None = None
    measured_hf_id: str | None = None
    resolved_hf_id: str | None = None
    model: str = ""
    engine: str = ""
    runtime_version: str = ""
    gpu_type: str = ""
    num_gpus: int = 0
    max_system_replicas: int = 1
    dataset: str = ""
    datasets: list[str] = Field(default_factory=list)
    run_date: date | None = None
    latest_run_date: date | None = None
    benchmark_tool: str = ""
    runtime_config: str = ""
    experiment_count: int = 1
    max_sustainable_concurrency: int | None = None
    saturated: bool = False
    slo_preset: str = "classic"

    @property
    def label(self) -> str:
        """Libellé compact de la configuration mesurée."""
        parts = [self.runtime_version or self.engine, self.gpu_type]
        if self.num_gpus:
            parts.append(f"x{self.num_gpus}")
        if self.max_system_replicas > 1:
            parts.append(f"x{self.max_system_replicas}")
        return " · ".join(part for part in parts if part)

    @property
    def total_gpus(self) -> int:
        """Nombre de GPU engagés par ce déploiement."""
        return max(self.num_gpus, 0) * max(self.max_system_replicas, 1)


class ModelCardVariant(BaseModel):
    """Variante de poids d'une carte, avec ses déploiements repliés."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    key: str = ""
    hf_id: str | None = None
    precision: str = ""
    revision: str | None = None
    status: str = ""
    deployments: list[ModelBenchmarkDeployment] = Field(default_factory=list)

    @property
    def benchmark_count(self) -> int:
        """Nombre de configurations mesurées pour cette variante."""
        return len(self.deployments)

    @property
    def best_deployment(self) -> ModelBenchmarkDeployment | None:
        """Déploiement le mieux classé de la variante."""
        return max(self.deployments, key=_deployment_rank, default=None)


class ModelCardSummary(BaseModel):
    """Résumé d'une famille de modèles, sans le README complet."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    key: str = ""
    company: str = ""
    name: str = ""
    hf_id: str = ""
    revision: str = ""
    license: str = ""
    layout: str = ""
    total_b: float | None = None
    active_b: float | None = None
    family_total_b: float | None = None
    family_active_b: float | None = None
    context_tokens: int = 0
    parameter_count_note: str | None = None
    family_parameter_scope: str | None = None
    aa_intelligence_index: dict[str, Any] | None = None
    reference_count: int = 0
    evidence_status: str = ""
    baseline_tp: int | None = None
    headline: str = ""
    recommended: str = ""
    as_of: date | None = None
    schema_version: int = 0
    atlas_commit: str = ""
    variants: list[ModelCardVariant] = Field(default_factory=list)

    @property
    def deployments(self) -> list[ModelBenchmarkDeployment]:
        """Tous les déploiements des variantes, aplatis."""
        return [deployment for variant in self.variants for deployment in variant.deployments]

    @property
    def benchmark_count(self) -> int:
        """Nombre total de configurations mesurées de la famille."""
        return sum(variant.benchmark_count for variant in self.variants)

    @property
    def best_deployment(self) -> ModelBenchmarkDeployment | None:
        """Meilleur déploiement de la famille."""
        return max(self.deployments, key=_deployment_rank, default=None)

    @property
    def parameter_count(self) -> float | None:
        """Alias de lecture du nombre total de paramètres (milliards)."""
        return self.total_b

    @property
    def architecture(self) -> str:
        """Architecture déduite de la mise en page du catalogue."""
        if "moe" in self.layout.lower():
            return "MoE"
        return (
            "MoE"
            if self.active_b is not None and self.total_b and self.active_b < self.total_b
            else "Dense"
        )


class ModelCardDetail(ModelCardSummary):
    """Carte complète, README et revues de moteurs compris."""

    readme_md: str | None = None
    additional_readmes: list[Any] = Field(default_factory=list)
    config_projection: dict[str, Any] = Field(default_factory=dict)
    engine_reviews: dict[str, Any] = Field(default_factory=dict)
    raw: dict[str, Any] = Field(default_factory=dict)
    latest_stable_review: dict[str, Any] | None = None
    parameter_accounting: dict[str, Any] | None = None
    variant_details: list[dict[str, Any]] = Field(default_factory=list)
    reference_configurations: list[dict[str, Any]] = Field(default_factory=list)
    checkpoints: list[dict[str, Any]] = Field(default_factory=list)


class ModelsPageData(BaseModel):
    """Charge utile de la page ``/models``."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    models: list[ModelCardSummary] = Field(default_factory=list)
    pinned: list[ModelCardSummary] = Field(default_factory=list)
    as_of: date | None = None

    @property
    def cards(self) -> list[ModelCardSummary]:
        """Alias historique de ``models``."""
        return self.models

    @property
    def total(self) -> int:
        """Nombre de cartes de la page."""
        return len(self.models)


def reset_model_cache() -> None:
    """Vide le cache des cartes ; utilisé par les tests et après 052."""
    global _CACHE, _CACHE_AT, _CACHE_SOURCE
    with _CACHE_LOCK:
        _CACHE = None
        _CACHE_AT = 0.0
        _CACHE_SOURCE = ""


def get_model_cards(
    settings: Any | None = None,
    *,
    ttl_seconds: float | None = None,
    force_refresh: bool = False,
) -> list[ModelCard]:
    """Lit les cartes depuis PostgreSQL, avec repli sur le document épinglé.

    Sans DSN (ou si la table ``models`` n'est pas encore alimentée), le
    document ``data/models/models.json`` de 035 reste la source de lecture :
    la console doit démarrer sans base. Un cache mémoire de courte durée
    évite de relire la table à chaque requête.
    """
    global _CACHE, _CACHE_AT, _CACHE_SOURCE
    ttl = MODEL_CACHE_TTL_SECONDS if ttl_seconds is None else float(ttl_seconds)
    source = _cache_source(settings)
    now = time.monotonic()
    with _CACHE_LOCK:
        if (
            not force_refresh
            and _CACHE is not None
            and source == _CACHE_SOURCE
            and now - _CACHE_AT < ttl
        ):
            return list(_CACHE)
    cards = _load_cards(settings)
    with _CACHE_LOCK:
        _CACHE = list(cards)
        _CACHE_AT = time.monotonic()
        _CACHE_SOURCE = source
    return cards


def build_models_page(
    cards: Iterable[ModelCard] | Mapping[str, ModelCard],
    catalog: BenchmarkCatalog | None = None,
    *,
    slo_preset: str | None = None,
) -> ModelsPageData:
    """Construit la page des modèles à partir des cartes et du catalogue.

    Une révision identifiée prime sur le nom servi. Les cartes anciennes gardent la règle 007.
    Une mesure sans carte reste hors de la page : les cartes sont la source
    des familles visibles. Les déploiements d'une même configuration sont
    repliés avant d'être attachés à leur variante.
    """
    ordered = _ordered_cards(cards)
    experiments = list(getattr(catalog, "experiments", ()) or ())
    metrics_by_deployment = _metrics_by_deployment(catalog)
    expectation = _expectation_for(slo_preset)
    page_models: list[ModelCardSummary] = []
    for card in ordered:
        page_models.append(
            _summary_of(
                card,
                experiments,
                metrics_by_deployment,
                catalog=catalog,
                all_cards=ordered,
                expectation=expectation,
            )
        )
    as_of = max((card.as_of for card in ordered), default=None)
    return ModelsPageData(models=page_models, pinned=list(page_models), as_of=as_of)


def build_model_card_detail(
    card: ModelCard | str,
    cards: Iterable[ModelCard] | Mapping[str, ModelCard] | BenchmarkCatalog | None = None,
    catalog: BenchmarkCatalog | None = None,
    *,
    slo_preset: str | None = None,
) -> ModelCardDetail | None:
    """Renvoie la fiche complète d'une carte, ou ``None`` si elle est absente.

    Les signatures ``(carte, catalogue)``, ``(clé, cartes, catalogue)`` et
    ``(carte, cartes, catalogue)`` sont acceptées pour rester compatible avec
    les routes 040 et les appels directs des tests.
    """
    if isinstance(cards, BenchmarkCatalog) and catalog is None:
        catalog = cards
        cards = None
    was_key = isinstance(card, str)
    if was_key:
        key = normalize_model_key(card)
        source = (
            _ordered_cards(cast(Iterable[ModelCard] | Mapping[str, ModelCard], cards))
            if cards is not None
            else get_model_cards()
        )
        for candidate in source:
            if candidate.key == key or normalize_model_key(candidate.key) == key:
                card = candidate
                break
        else:
            # Aliases resolve legacy links only. Experiment identities stay untouched.
            matches = [
                candidate
                for candidate in source
                if any(
                    normalize_model_key(alias) == key
                    for alias in (_raw(candidate).get("lookup_aliases") or ())
                )
            ]
            if len(matches) != 1:
                return None
            card = matches[0]
    source_cards = (
        _ordered_cards(cast(Iterable[ModelCard] | Mapping[str, ModelCard], cards))
        if cards is not None
        else (get_model_cards() if was_key else [card])
    )
    summary = _summary_of(
        card,
        list(getattr(catalog, "experiments", ()) or ()),
        _metrics_by_deployment(catalog),
        catalog=catalog,
        all_cards=source_cards,
        expectation=_expectation_for(slo_preset),
    )
    raw = _raw(card)
    return ModelCardDetail(
        **summary.model_dump(),
        latest_stable_review=raw.get("latest_stable_review"),
        parameter_accounting=raw.get("parameter_accounting"),
        variant_details=raw.get("variants", []),
        reference_configurations=raw.get("reference_configurations", []),
        checkpoints=raw.get("checkpoints", []),
        readme_md=card.readme_md,
        additional_readmes=list(card.additional_readmes),
        config_projection=dict(card.config_projection),
        engine_reviews=dict(card.engine_reviews),
        raw=dict(card.raw),
    )


def _expectation_for(name: str | None) -> Any:
    from apps.engine.models.sustainable_throughput import CLASSIC_EXPECTATION, EXPECTATIONS_BY_NAME

    if not name:
        return CLASSIC_EXPECTATION
    return EXPECTATIONS_BY_NAME.get(name, CLASSIC_EXPECTATION)


def _ordered_cards(
    cards: Iterable[ModelCard] | Mapping[str, ModelCard],
) -> list[ModelCard]:
    if isinstance(cards, Mapping):
        return list(cards.values())
    return list(cards)


def _raw(card: ModelCard) -> dict[str, Any]:
    """Legacy loads wrapped the original record a second time."""
    nested = card.raw.get("raw")
    return nested if isinstance(nested, dict) else card.raw


def _summary_of(
    card: ModelCard,
    experiments: Sequence[ExperimentSummary],
    metrics_by_deployment: Mapping[str, Sequence[Any]],
    *,
    catalog: BenchmarkCatalog | None = None,
    all_cards: Sequence[ModelCard] | None = None,
    expectation: Any | None = None,
) -> ModelCardSummary:
    deployments = _deployments_for_card(
        card,
        experiments,
        metrics_by_deployment,
        catalog=catalog,
        all_cards=all_cards,
        expectation=expectation,
    )
    by_variant: dict[str, list[ModelBenchmarkDeployment]] = {}
    for deployment in deployments:
        by_variant.setdefault(deployment.variant_key, []).append(deployment)
    variants: list[ModelCardVariant] = []
    seen: set[tuple[str, str | None, str]] = set()
    for variant in card.variants:
        identity = (variant.key, variant.hf_id, variant.precision)
        if identity in seen:
            continue
        seen.add(identity)
        variants.append(
            ModelCardVariant(
                key=variant.key,
                hf_id=variant.hf_id,
                precision=variant.precision,
                revision=variant.revision,
                status=variant.status,
                deployments=sorted(
                    by_variant.get(variant.key, ()),
                    key=_deployment_rank,
                    reverse=True,
                ),
            )
        )
    known = {variant.key for variant in variants}
    for variant_key, variant_deployments in by_variant.items():
        if variant_key in known:
            continue
        variants.append(
            ModelCardVariant(
                key=variant_key or "unmatched",
                revision=variant_deployments[0].measured_revision,
                hf_id=variant_deployments[0].resolved_hf_id
                or variant_deployments[0].measured_hf_id,
                status="checkpoint" if variant_key.startswith("checkpoint:") else "unmatched",
                deployments=sorted(variant_deployments, key=_deployment_rank, reverse=True),
            )
        )
    return ModelCardSummary(
        key=card.key,
        company=card.company,
        name=card.name,
        hf_id=card.hf_id,
        revision=card.revision,
        license=card.license,
        layout=card.layout,
        total_b=card.total_b,
        active_b=card.active_b,
        family_total_b=card.family_total_b,
        family_active_b=card.family_active_b,
        context_tokens=card.context_tokens,
        parameter_count_note=card.parameter_count_note,
        family_parameter_scope=_raw(card).get("family_parameter_scope"),
        aa_intelligence_index=_raw(card).get("aa_intelligence_index"),
        reference_count=len(_raw(card).get("reference_configurations", [])),
        evidence_status=card.evidence_status,
        baseline_tp=card.baseline_tp,
        headline=card.headline,
        recommended=card.recommended,
        as_of=card.as_of,
        schema_version=card.schema_version,
        atlas_commit=card.atlas_commit,
        variants=variants,
    )


def _deployments_for_card(
    card: ModelCard,
    experiments: Sequence[ExperimentSummary],
    metrics_by_deployment: Mapping[str, Sequence[Any]],
    *,
    catalog: BenchmarkCatalog | None = None,
    all_cards: Sequence[ModelCard] | None = None,
    expectation: Any | None = None,
) -> list[ModelBenchmarkDeployment]:
    grouped: dict[tuple[str, str], ModelBenchmarkDeployment] = {}
    index = _artifact_index(all_cards or [card])
    for experiment in experiments:
        revision, repo, conflict = _observed_artifact(experiment)
        resolved_repo = None
        matches = (
            []
            if conflict
            else [
                item
                for item in index.get(revision or "", [])
                if not repo or item[1].lower() == repo.lower()
            ]
        )
        if len(matches) == 1:
            owner, resolved_repo, variant_key = matches[0]
            if card.key != owner:
                continue
        else:
            if _card_key_for_experiment(experiment, card, all_cards) != card.key:
                continue
            legacy = _variant_of(card, experiment)
            different_repo = repo and (legacy.hf_id or "").lower() != repo.lower()
            if "reference_configurations" in _raw(card) or revision or conflict or different_repo:
                # The served name can locate a family, but never proves a pinned export.
                variant_key = f"unmatched:{repo or ''}:{revision or 'unknown'}"
                if conflict:
                    variant_key += ":conflict"
            else:
                variant_key = legacy.key
        deployment_key = experiment.deployment_key
        metrics = _metrics_for_experiment(catalog, experiment, metrics_by_deployment)
        config_key = _config_key(experiment)
        group_key = (variant_key, deployment_key)
        candidate = ModelBenchmarkDeployment(
            key=deployment_key,
            deployment_key=deployment_key,
            variant_key=variant_key,
            measured_revision=revision,
            measured_hf_id=repo,
            resolved_hf_id=resolved_repo,
            model=experiment.model,
            engine=experiment.engine,
            runtime_version=experiment.runtime_version,
            gpu_type=experiment.gpu_type,
            num_gpus=experiment.num_gpus,
            max_system_replicas=experiment.max_system_replicas,
            dataset=experiment.dataset,
            datasets=[experiment.dataset] if experiment.dataset else [],
            run_date=_date_of(getattr(experiment, "run_date", None)),
            latest_run_date=_date_of(getattr(experiment, "run_date", None)),
            benchmark_tool=str(getattr(experiment, "benchmark_tool", "") or ""),
            runtime_config=config_key,
            experiment_count=1,
            **_sustainability_fields(metrics, expectation=expectation),
        )
        incumbent = grouped.get(group_key)
        if incumbent is None or _outranks(candidate, incumbent):
            if incumbent is not None:
                candidate.datasets = _merge_datasets(incumbent.datasets, candidate.datasets)
                candidate.experiment_count = incumbent.experiment_count + 1
            grouped[group_key] = candidate
        else:
            incumbent.datasets = _merge_datasets(incumbent.datasets, candidate.datasets)
            incumbent.experiment_count += 1
            if candidate.latest_run_date and (
                incumbent.latest_run_date is None
                or candidate.latest_run_date > incumbent.latest_run_date
            ):
                incumbent.latest_run_date = candidate.latest_run_date
    return list(grouped.values())


def _sustainability_fields(
    metrics: Sequence[Any],
    *,
    expectation: Any | None = None,
) -> dict[str, Any]:
    """Calcule la capacité durable d'un déploiement sous le preset demandé."""
    selected = _expectation_for(None) if expectation is None else expectation
    if not metrics:
        return {
            "max_sustainable_concurrency": None,
            "saturated": False,
            "slo_preset": selected.name,
        }
    try:
        from apps.engine.models.benchmark_sustainability import (
            assess_concurrency_points,
            find_max_sustainable_concurrency,
            sweep_is_saturated,
        )
    except Exception:  # pragma: no cover - imports figés du dépôt
        return {
            "max_sustainable_concurrency": None,
            "saturated": False,
            "slo_preset": selected.name,
        }
    assessments = assess_concurrency_points(
        sorted(metrics, key=lambda row: row.concurrency), selected
    )
    sustainable = find_max_sustainable_concurrency(assessments)
    return {
        "max_sustainable_concurrency": sustainable,
        "saturated": sweep_is_saturated(assessments),
        "slo_preset": selected.name,
    }


def _metrics_by_deployment(catalog: BenchmarkCatalog | None) -> Mapping[str, Sequence[Any]]:
    metrics = getattr(catalog, "metrics", None)
    if isinstance(metrics, Mapping):
        return metrics
    return {}


def _metrics_for_experiment(
    catalog: BenchmarkCatalog | None,
    experiment: ExperimentSummary,
    metrics_by_deployment: Mapping[str, Sequence[Any]],
) -> list[Any]:
    """Exact experiment rows when the catalog carries the PostgreSQL id index."""
    by_id = getattr(catalog, "_by_id", None)
    experiment_id = getattr(experiment, "id", None)
    if isinstance(by_id, Mapping) and by_id:
        return list(by_id.get(str(experiment_id or ""), ()))
    return list(metrics_by_deployment.get(experiment.deployment_key, ()))


def _card_key_for_experiment(
    experiment: ExperimentSummary,
    card: ModelCard,
    all_cards: Sequence[ModelCard] | None = None,
) -> str:
    """Résout le nom mesuré vers la carte au segment le plus long.

    Les familles se chevauchent (``kimi-k3`` et ``kimi-k3-1-pro``) : la
    résolution doit considérer toutes les cartes, pas seulement celle en
    cours, sinon une mesure de la variante longue alimenterait aussi la
    famille courte.
    """
    normalized = normalize_model_key(model_for_benchmark_name(experiment.model))
    candidates: list[tuple[int, str]] = []
    for candidate_card in all_cards or [card]:
        raw = _raw(candidate_card)
        candidate_keys = {normalize_model_key(candidate_card.key)}
        # Names can locate an unmatched measurement in a family, never establish a pin.
        candidate_keys.update(
            normalize_model_key(alias) for alias in raw.get("lookup_aliases") or ()
        )
        for pin in raw.get("checkpoints") or ():
            candidate_keys.add(normalize_model_key(pin["hf_id"].rsplit("/", 1)[-1]))
        for variant in candidate_card.variants:
            if variant.hf_id:
                candidate_keys.add(normalize_model_key(variant.hf_id.rsplit("/", 1)[-1]))
        for candidate in candidate_keys:
            if not candidate:
                continue
            if normalized == candidate:
                candidates.append((len(candidate) + 1000, candidate_card.key))
            elif _contains_segment(normalized, candidate):
                candidates.append((len(candidate), candidate_card.key))
    if not candidates:
        return ""
    best_score = max(score for score, _ in candidates)
    winners = {key for score, key in candidates if score == best_score}
    return card.key if winners == {card.key} else ""


def _contains_segment(value: str, candidate: str) -> bool:
    start = 0
    while True:
        index = value.find(candidate, start)
        if index < 0:
            return False
        before = value[index - 1] if index else ""
        after_index = index + len(candidate)
        after = value[after_index] if after_index < len(value) else ""
        if (not before or before in "-/") and (not after or after in "-/"):
            return True
        start = index + 1


def _observed_artifact(experiment: ExperimentSummary) -> tuple[str | None, str | None, bool]:
    """Read both native CLI and campaign pins. Never expose a filesystem model path."""
    config = getattr(experiment, "system_config", None)
    if not isinstance(config, Mapping):
        return None, None, False
    sources = [config]
    recorded = getattr(experiment, "_recorded_runtime", None)
    if isinstance(recorded, Mapping):
        sources.append(recorded)
    for key in ("extra_args", "runtime_config"):
        nested = config.get(key)
        if isinstance(nested, Mapping):
            sources.append(nested)
    revisions: set[str] = set()
    repos: dict[str, str] = {}
    conflict = False
    for source in sources:
        for key in ("campaign_revision", "revision", "model_revision"):
            value = source.get(key)
            if value is not None and not isinstance(value, str):
                conflict = True
            elif isinstance(value, str) and value.strip():
                revisions.add(value.strip())
        for key in ("model", "hf_id"):
            value = source.get(key)
            if isinstance(value, str) and re.fullmatch(
                r"[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._-]*", value.strip()
            ):
                repos.setdefault(value.strip().lower(), value.strip())
    revision = next(iter(revisions)) if len(revisions) == 1 else None
    repo = next(iter(repos.values())) if len(repos) == 1 else None
    conflict = conflict or len(revisions) > 1 or len(repos) > 1
    if revision and not re.fullmatch(r"[a-f0-9]{40}", revision):
        revision = None
        conflict = True
    return revision, repo, conflict


def _artifact_index(cards: Sequence[ModelCard]) -> dict[str, list[tuple[str, str, str]]]:
    """Only unambiguous immutable identities qualify for a measured weight association."""
    index: dict[str, list[tuple[str, str, str]]] = {}
    for card in cards:
        published = set()
        for variant in card.variants:
            if variant.revision and variant.hf_id:
                published.add((variant.hf_id.lower(), variant.revision))
                index.setdefault(variant.revision, []).append(
                    (card.key, variant.hf_id, variant.key)
                )
        for pin in _raw(card).get("checkpoints", []):
            if (pin["hf_id"].lower(), pin["revision"]) not in published:
                index.setdefault(pin["revision"], []).append(
                    (card.key, pin["hf_id"], f"checkpoint:{pin['key']}")
                )
    return index


def _variant_of(card: ModelCard, experiment: ExperimentSummary) -> ModelVariant:
    normalized = normalize_model_key(model_for_benchmark_name(experiment.model))
    best: tuple[int, ModelVariant] | None = None
    for variant in card.variants:
        candidates = {normalize_model_key(variant.key)}
        if variant.hf_id:
            candidates.add(normalize_model_key(variant.hf_id.rsplit("/", 1)[-1]))
        for candidate in candidates:
            if candidate and _contains_segment(normalized, candidate):
                score = len(candidate)
                if best is None or score > best[0]:
                    best = (score, variant)
    if best is not None:
        return best[1]
    if card.variants:
        return card.variants[0]
    return ModelVariant(key="native", hf_id=card.hf_id, precision="", status="")


def _config_key(experiment: ExperimentSummary) -> str:
    config = getattr(experiment, "runtime_config", None)
    if not config:
        return ""
    if isinstance(config, str):
        return config
    return json.dumps(config, sort_keys=True, separators=(",", ":"), default=str)


def _date_of(value: Any) -> date | None:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return None


def _deployment_rank(deployment: ModelBenchmarkDeployment) -> tuple[int, int, str]:
    sustainable = deployment.max_sustainable_concurrency
    return (
        sustainable if sustainable is not None else -1,
        deployment.latest_run_date.toordinal() if deployment.latest_run_date else 0,
        deployment.deployment_key,
    )


def _outranks(candidate: Any, incumbent: Any) -> bool:
    """Compare deux déploiements (ou deux dates) pour le classement.

    Le critère principal est la capacité durable ; à égalité, la date de run
    la plus récente départage. Les dates nues sont comparées directement.
    """
    candidate_date = _representative_date(candidate)
    incumbent_date = _representative_date(incumbent)
    if isinstance(candidate, (date, datetime)) or isinstance(incumbent, (date, datetime)):
        return candidate_date > incumbent_date
    candidate_value = _rank_value(candidate)
    incumbent_value = _rank_value(incumbent)
    if candidate_value != incumbent_value:
        return candidate_value > incumbent_value
    return candidate_date > incumbent_date


def _rank_value(value: Any) -> int:
    for name in ("max_sustainable_concurrency", "sustainable_concurrency", "benchmark_count"):
        candidate = _field(value, name)
        if isinstance(candidate, int):
            return candidate
    return 0


def _representative_date(value: Any) -> date:
    for name in ("latest_run_date", "run_date", "representative_date", "as_of"):
        candidate = _field(value, name)
        if isinstance(candidate, datetime):
            return candidate.date()
        if isinstance(candidate, date):
            return candidate
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return date.min


def _rank_identity(value: Any) -> Any:
    for name in ("deployment_key", "key"):
        candidate = _field(value, name)
        if candidate:
            return candidate
    return value


def _field(value: Any, name: str) -> Any:
    if isinstance(value, Mapping):
        return value.get(name)
    return getattr(value, name, None)


def _merge_datasets(left: Sequence[str], right: Sequence[str]) -> list[str]:
    return list(dict.fromkeys([*left, *right]))


def _cache_source(settings: Any | None) -> str:
    if settings is None:
        return "bundled"
    dsn = getattr(settings, "postgres_dsn", "")
    secret = getattr(dsn, "get_secret_value", None)
    value = secret() if callable(secret) else str(dsn or "")
    schema = str(getattr(settings, "postgres_schema", "") or "")
    digest = hashlib.sha256(value.encode("utf-8")).hexdigest()[:12] if value else "none"
    return f"postgres:{schema}:{digest}"


def _load_cards(settings: Any | None) -> list[ModelCard]:
    if settings is not None:
        try:
            rows = fetch_model_rows(settings)
        except Exception:
            rows = []
        if rows:
            cards = [_card_from_row(row) for row in rows]
            return [card for card in cards if card is not None]
    return _load_bundled_cards()


def _card_from_row(row: Any) -> ModelCard | None:
    if isinstance(row, Mapping):
        payload = {name: row.get(name) for name in _MODEL_COLUMNS}
    else:
        values = list(row)
        if len(values) != len(_MODEL_COLUMNS):
            return None
        payload = dict(zip(_MODEL_COLUMNS, values, strict=True))
    for name in _JSON_COLUMNS:
        payload[name] = _json_value(
            payload.get(name), {} if name != "variants" and name != "additional_readmes" else []
        )
    if isinstance(payload.get("as_of"), str):
        try:
            payload["as_of"] = date.fromisoformat(payload["as_of"])
        except ValueError:
            return None
    try:
        return ModelCard.model_validate(payload)
    except Exception:
        return None


def _json_value(value: Any, default: Any) -> Any:
    if value is None:
        return default
    if isinstance(value, str):
        try:
            return json.loads(value)
        except ValueError:
            return default
    return value


def _load_bundled_cards() -> list[ModelCard]:
    path = Path(MODEL_CATALOG_PATH)
    if not path.is_file():
        return []
    raw = json.loads(path.read_text(encoding="utf-8"))
    entries = raw.get("models", raw) if isinstance(raw, Mapping) else raw
    if isinstance(entries, Mapping):
        entries = list(entries.values())
    if not isinstance(entries, Sequence):
        return []
    cards: list[ModelCard] = []
    for entry in entries:
        if isinstance(entry, Mapping):
            try:
                cards.append(ModelCard.model_validate(dict(entry)))
            except Exception:
                continue
    return cards
