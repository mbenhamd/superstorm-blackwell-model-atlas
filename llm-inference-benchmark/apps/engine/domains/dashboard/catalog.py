"""Lecture en cache du catalogue PostgreSQL pour les pages du tableau de bord.

Les lignes d'expériences et de métriques sont lues via la couche
d'infrastructure de l'étape 019. Une ligne illisible est ignorée et
journalisée une seule fois : une donnée historique incomplète ne doit jamais
transformer une page en erreur 500. Les identités affichées sont dérivées par
``ExperimentSummary`` ; ce module ne réinterprète jamais les axes à la main.
"""

from __future__ import annotations

import hashlib
import json
import logging
import math
import re
import threading
from collections.abc import Iterable, Mapping, Sequence
from datetime import date, datetime
from time import monotonic
from typing import Any

from pydantic import ConfigDict, Field, PrivateAttr

from apps.engine.infra.postgres import (
    UnsupportedMetricsSchema,
    fetch_experiments_rows,
    fetch_metrics_rows,
)
from apps.engine.models.benchmark_catalog import (
    BenchmarkCatalog,
    ExperimentSummary,
    LatencySummary,
    MetricRow,
)
from apps.engine.models.benchmark_sustainability import request_success_rate
from apps.engine.models.run_identity import runtime_config_of

__all__ = [
    "CatalogExperiment",
    "DashboardCatalog",
    "get_benchmark_catalog",
    "get_experiment_metrics",
    "reset_catalog_cache",
]

_LOGGER = logging.getLogger(__name__)
_CACHE_LOCK = threading.Lock()
_CACHE: DashboardCatalog | None = None
_CACHE_SOURCE: str | None = None
_CACHE_UNTIL = 0.0
_RETRY_AFTER = 0.0
_REFRESHING = False
_LOGGED_BAD_ROWS: set[str] = set()


class CatalogExperiment(ExperimentSummary):
    """Expérience enrichie des colonnes utiles aux commandes de service.

    ``ExperimentSummary`` reste la forme partagée par les vues de synthèse.
    Cette sous-classe ajoute uniquement les champs déjà présents dans la
    requête PostgreSQL de l'étape 019 et nécessaires au rendu d'une commande.
    """

    model_config = ConfigDict(extra="forbid")

    id: str | None = None
    runtime_config: str = ""
    _live_runtime_key: str = PrivateAttr(default="")
    # Do not let a label or a stale copy in system_config hide the persisted pins.
    _recorded_runtime: dict[str, Any] = PrivateAttr(default_factory=dict)
    benchmark_tool: str = ""
    run_date: date | None = None
    system_config: dict[str, Any] = Field(default_factory=dict)
    dataset_config: dict[str, Any] = Field(default_factory=dict)

    @property
    def campaign_digest(self) -> str:
        value = self.system_config.get("campaign_recipe_sha256")
        return value if isinstance(value, str) and re.fullmatch(r"[a-f0-9]{64}", value) else ""

    @property
    def deployment_key(self) -> str:
        """Séparer les commandes épinglées avant la déduplication des mesures."""
        key = super().deployment_key
        if self._live_runtime_key:
            key = f"{key}_{self._live_runtime_key}"
        digest = self.campaign_digest
        return f"{key}_{digest}" if digest else key

    @property
    def campaign_label(self) -> str:
        digest = self.campaign_digest
        if not digest:
            return ""
        profile = _mapping(self.system_config.get("extra_args")).get("campaign_profile")
        if isinstance(profile, str) and re.fullmatch(r"MI-[0-9]+", profile):
            return f"{profile} · {digest[:8]}"
        return digest[:8]


class DashboardCatalog(BenchmarkCatalog):
    """Catalogue d'expériences et métriques indexées par déploiement.

    ``metrics`` est indexé par ``deployment_key``. Plusieurs expériences
    peuvent partager un déploiement (même modèle, runtime, matériel et
    réplicas) ; leurs métriques sont alors fusionnées par concurrence en
    gardant la plus récente.
    """

    model_config = ConfigDict(extra="forbid")

    experiments: list[ExperimentSummary] = Field(default_factory=list)
    metrics: dict[str, list[MetricRow]] = Field(default_factory=dict)
    _by_id: dict[str, list[MetricRow]] = PrivateAttr(default_factory=dict)


def _source_key(settings: Any) -> str:
    """Empreinte normalisée de la source PostgreSQL, sans conserver le DSN en clair."""
    raw_dsn = getattr(settings, "postgres_dsn", None)
    if hasattr(raw_dsn, "get_secret_value"):
        dsn = str(raw_dsn.get_secret_value()).strip()
    else:
        dsn = "" if raw_dsn is None else str(raw_dsn).strip()
    raw_schema = getattr(settings, "postgres_schema", None)
    schema = "" if raw_schema is None else str(raw_schema).strip()
    layout = getattr(settings, "postgres_metrics_layout", "typed")
    return hashlib.sha256(f"{dsn}\x00{schema}\x00{layout}".encode()).hexdigest()


def reset_catalog_cache() -> None:
    """Vide le cache du catalogue et les index de métriques associés."""
    global _CACHE, _CACHE_SOURCE, _CACHE_UNTIL, _RETRY_AFTER, _REFRESHING
    with _CACHE_LOCK:
        _CACHE = None
        _CACHE_SOURCE = None
        _CACHE_UNTIL = 0.0
        _RETRY_AFTER = 0.0
        _REFRESHING = False


def get_benchmark_catalog(settings: Any) -> DashboardCatalog:
    """Réutilise une lecture réussie pour cette base pendant le TTL du snapshot.

    Le verrou de cache n'est jamais maintenu pendant les requêtes PostgreSQL :
    un rafraîchissement en cours laisse les autres appelants recevoir le dernier
    catalogue valide. Après une panne transitoire, le catalogue périmé reste
    servi sans prolonger le TTL ; un échec n'est jamais mis en cache.
    """
    global _CACHE, _CACHE_SOURCE, _CACHE_UNTIL, _RETRY_AFTER, _REFRESHING
    source = _source_key(settings)
    backoff = max(0.0, float(getattr(settings, "catalog_failure_backoff_seconds", 0.0)))
    with _CACHE_LOCK:
        stale = _CACHE if _CACHE is not None and _CACHE_SOURCE == source else None
        now = monotonic()
        if stale is not None and (now < _CACHE_UNTIL or now < _RETRY_AFTER):
            return stale
        if stale is not None and _REFRESHING:
            return stale
        _REFRESHING = True

    try:
        try:
            experiments = fetch_experiments_rows(settings)
        except UnsupportedMetricsSchema:
            raise
        except Exception as error:  # noqa: BLE001 - la page reste consultable
            _LOGGER.warning(
                "catalogue: lecture des expériences impossible (%s)", type(error).__name__
            )
            with _CACHE_LOCK:
                current_stale = _CACHE if _CACHE is not None and _CACHE_SOURCE == source else stale
                if current_stale is not None and backoff > 0:
                    _RETRY_AFTER = monotonic() + backoff
            return current_stale if current_stale is not None else DashboardCatalog()
        try:
            rows = fetch_metrics_rows(settings)
        except UnsupportedMetricsSchema:
            raise
        except Exception as error:  # noqa: BLE001 - réessayer au prochain appel
            _LOGGER.warning(
                "catalogue: lecture des métriques impossible (%s)", type(error).__name__
            )
            with _CACHE_LOCK:
                current_stale = _CACHE if _CACHE is not None and _CACHE_SOURCE == source else stale
                if current_stale is not None and backoff > 0:
                    _RETRY_AFTER = monotonic() + backoff
            return current_stale if current_stale is not None else _build_catalog(experiments, [])
        catalog = _build_catalog(experiments, rows)
        with _CACHE_LOCK:
            _CACHE = catalog
            _CACHE_SOURCE = source
            _CACHE_UNTIL = monotonic() + getattr(settings, "snapshot_safety_ttl_seconds", 600.0)
            _RETRY_AFTER = 0.0
        return catalog
    finally:
        with _CACHE_LOCK:
            _REFRESHING = False


def get_experiment_metrics(
    settings: Any,
    experiment: Any = None,
    *,
    experiment_id: str | None = None,
    catalog: DashboardCatalog | BenchmarkCatalog | None = None,
) -> list[MetricRow]:
    """Renvoie les métriques d'une expérience ou d'un déploiement.

    ``experiment`` accepte une ``ExperimentSummary``, une ligne PostgreSQL,
    une chaîne d'identifiant ou de clé de déploiement. Les métriques déjà
    chargées avec le catalogue sont réutilisées ; sinon la table des métriques
    est relue et filtrée par identifiant.
    """
    if isinstance(catalog, DashboardCatalog):
        current = catalog
    else:
        current = get_benchmark_catalog(settings)
    identifier = experiment_id or _experiment_identifier(experiment)
    if identifier is None:
        return []
    if identifier in current.metrics:
        return list(current.metrics[identifier])
    return list(current._by_id.get(identifier, []))


def _build_catalog(experiment_rows: Iterable[Any], metric_rows: Iterable[Any]) -> DashboardCatalog:
    metrics_by_id: dict[str, list[MetricRow]] = {}
    for row in metric_rows:
        try:
            identifier, metric = _parse_metric_row(row)
        except Exception as error:  # noqa: BLE001 - ligne historique incomplète
            _log_bad_row("métrique", row, error)
            continue
        if identifier:
            metrics_by_id.setdefault(identifier, []).append(metric)

    experiments: list[CatalogExperiment] = []
    metrics_by_deployment: dict[str, list[MetricRow]] = {}
    for row in experiment_rows:
        try:
            experiment = _parse_experiment_row(row)
        except Exception as error:  # noqa: BLE001 - ligne historique incomplète
            _log_bad_row("expérience", row, error)
            continue
        experiments.append(experiment)
        rows = metrics_by_id.get(experiment.id or "", [])
        if rows:
            existing = metrics_by_deployment.setdefault(experiment.deployment_key, [])
            existing.extend(rows)

    for deployment_key, rows in metrics_by_deployment.items():
        metrics_by_deployment[deployment_key] = _deduplicate_metrics(rows)
    catalog = DashboardCatalog(experiments=experiments, metrics=metrics_by_deployment)
    catalog._by_id = {exp.id: metrics_by_id.get(exp.id, []) for exp in experiments if exp.id}
    return catalog


def _parse_experiment_row(row: Any) -> CatalogExperiment:
    values = _row_mapping(
        row,
        (
            "model",
            "gpu_type",
            "num_gpus",
            "max_system_replicas",
            "runtime_version",
            "dataset",
            "runtime_config",
            "benchmark_tool",
            "run_date",
            "system_config",
            "dataset_config",
        ),
    )
    model = _text(values.get("model") or values.get("model_name"))
    if not model:
        raise ValueError("modèle absent")
    gpu_type = _text(values.get("gpu_type"))
    runtime_version = _text(values.get("runtime_version"))
    runtime_config = values.get("runtime_config")
    system_config = _mapping(values.get("system_config"))
    # Imported system metadata may omit knobs present in the persisted identity.
    # Older projections without a runtime column still need reconstruction.
    if "model_name" in values and "runtime_config" not in values:
        runtime_config = runtime_config_of(system_config).model_dump(mode="json")
    if isinstance(runtime_config, Mapping):
        system_config.setdefault("runtime_config", dict(runtime_config))
    experiment = CatalogExperiment(
        id=_text(values.get("id")) or None,
        model=model,
        runtime_version=runtime_version,
        gpu_type=gpu_type,
        num_gpus=_integer(values.get("num_gpus"), default=0),
        max_system_replicas=_integer(values.get("max_system_replicas"), default=1),
        dataset=_text(values.get("dataset")),
        runtime_config=_runtime_label(runtime_config),
        benchmark_tool=_text(values.get("benchmark_tool")),
        run_date=_date_or_none(values.get("run_date")),
        system_config=system_config,
        dataset_config=_mapping(values.get("dataset_config")),
    )
    if isinstance(runtime_config, Mapping) and "runtime_config" in values:
        experiment._recorded_runtime = dict(runtime_config)
    if "model_name" in values and isinstance(runtime_config, Mapping):
        payload = json.dumps(dict(runtime_config), sort_keys=True, separators=(",", ":"))
        experiment._live_runtime_key = hashlib.sha256(payload.encode()).hexdigest()[:16]
    return experiment


def _parse_metric_row(row: Any) -> tuple[str | None, MetricRow]:
    values = _row_mapping(
        row,
        (
            "experiment_id",
            "concurrency",
            "ttft_ms",
            "itl_ms",
            "request_latency_ms",
            "goodput",
            "requests_per_second",
            "input_tokens_per_sec",
            "output_tokens_per_sec",
            "total_tokens_per_sec",
            "successful_requests",
            "errored_requests",
            "incomplete_requests",
            "duration_s",
            "warmup_duration_s",
            "cooldown_duration_s",
            "raw_results",
            "prompt_tokens_mean",
            "prefill_tok_s_p50",
            "prefill_tok_s_p95",
            "output_tok_s_p50",
            "output_tok_s_p95",
            "total_tok_s_p50",
            "total_tok_s_p95",
            "output_tok_s_per_user_p50",
            "output_tok_s_per_user_p95",
        ),
    )
    identifier = _text(values.get("experiment_id")) or None
    concurrency = _integer(values.get("concurrency"), default=0)
    if concurrency <= 0:
        raise ValueError("concurrence invalide")
    raw = _mapping(values.get("raw_results"))
    ttft = _latency_summary(values.get("ttft_ms"), raw.get("ttft_ms"))
    itl = _latency_summary(values.get("itl_ms"), raw.get("itl_ms"))
    success = _success(values)
    prompt_tokens_raw = _first_present(
        values.get("prompt_tokens_mean"), raw.get("prompt_tokens_mean")
    )
    if success:
        prompt_tokens = _positive_prompt_tokens(prompt_tokens_raw)
    else:
        prompt_tokens = _optional_prompt_tokens(prompt_tokens_raw)
    prefill = _float(
        _first_present(
            values.get("input_tokens_per_sec"),
            _mapping(raw.get("prompt_tokens_per_second")).get("mean"),
            values.get("prefill_tok_s_p50"),
            _mapping(raw.get("prompt_tokens_per_second")).get("p50"),
        ),
        default=0.0,
    )
    # The unqualified rate columns are recorded means. Percentile columns are
    # retained as fallback data when the mean is absent; explicit zeroes stay
    # valid measurements through _first_present.
    output = _float(
        _first_present(
            values.get("output_tokens_per_sec"),
            _mapping(raw.get("output_tokens_per_second")).get("mean"),
            values.get("output_tok_s_p50"),
            _mapping(raw.get("output_tokens_per_second")).get("p50"),
        ),
        default=0.0,
    )
    total = _float(
        _first_present(
            values.get("total_tokens_per_sec"),
            _mapping(raw.get("tokens_per_second")).get("mean"),
            values.get("total_tok_s_p50"),
            _mapping(raw.get("tokens_per_second")).get("p50"),
            prefill + output,
        ),
        default=prefill + output,
    )
    return identifier, MetricRow(
        concurrency=concurrency,
        goodput=values.get("goodput"),
        prompt_tokens=prompt_tokens,
        ttft=ttft,
        itl=itl,
        prefill_tokens_per_second=max(prefill, 0.0),
        output_tokens_per_second=max(output, 0.0),
        total_tokens_per_second=max(total, 0.0),
        success=success,
        success_rate=request_success_rate(
            values.get("successful_requests"),
            values.get("errored_requests"),
            values.get("incomplete_requests"),
        ),
    )


def _deduplicate_metrics(rows: list[MetricRow]) -> list[MetricRow]:
    """Garde une mesure par concurrence, dans l'ordre croissant."""
    by_concurrency: dict[int, MetricRow] = {}
    for row in rows:
        by_concurrency.setdefault(row.concurrency, row)
    return [by_concurrency[key] for key in sorted(by_concurrency)]


def _row_mapping(row: Any, names: Sequence[str]) -> dict[str, Any]:
    if isinstance(row, Mapping):
        return {str(key): value for key, value in row.items()}
    if isinstance(row, (str, bytes)):
        raise TypeError("ligne non structurée")
    if not isinstance(row, Sequence):
        raise TypeError("ligne non structurée")
    values = list(row)
    if len(values) == len(names) + 1:
        # Requête historique avec l'identifiant UUID en première colonne.
        return {"id": values[0], **dict(zip(names, values[1:], strict=False))}
    if len(values) < len(names):
        raise ValueError(f"ligne à {len(values)} colonnes, {len(names)} attendues")
    return dict(zip(names, values[: len(names)], strict=False))


def _experiment_identifier(experiment: Any) -> str | None:
    if experiment is None:
        return None
    if isinstance(experiment, str):
        return experiment
    if isinstance(experiment, Mapping):
        for key in ("id", "experiment_id", "deployment_key"):
            value = _text(experiment.get(key))
            if value:
                return value
        return None
    if isinstance(experiment, Sequence) and not isinstance(experiment, (str, bytes)):
        try:
            parsed = _parse_experiment_row(experiment)
        except Exception:  # noqa: BLE001 - ligne incomplète : pas de métriques
            return None
        return parsed.id or parsed.deployment_key
    for name in ("id", "deployment_key"):
        value = _text(getattr(experiment, name, ""))
        if value:
            return value
    return None


def _latency_summary(primary: Any, fallback: Any) -> LatencySummary:
    values = _mapping(primary) or _mapping(fallback)

    def optional(name: str) -> float | None:
        value = values.get(name)
        if value is None or value == "":
            return None
        return max(_float(value, default=0.0), 0.0)

    # Aucun repli p99→p95 ni moyenne→p50 : une valeur absente reste inconnue.
    # Inventer un centile ferait passer un niveau SLO sans mesure.
    return LatencySummary(p50=optional("p50"), p95=optional("p95"), p99=optional("p99"))


def _success(values: Mapping[str, Any]) -> bool:
    return _integer(values.get("successful_requests"), default=0) > 0


def _mapping(value: Any) -> dict[str, Any]:
    if isinstance(value, Mapping):
        return {str(key): item for key, item in value.items()}
    if isinstance(value, str) and value.strip():
        try:
            parsed = json.loads(value)
        except json.JSONDecodeError:
            return {}
        if isinstance(parsed, Mapping):
            return {str(key): item for key, item in parsed.items()}
    return {}


def _text(value: Any) -> str:
    if value is None:
        return ""
    return str(value).strip()


def _first_present(*values: Any) -> Any:
    """Première valeur non absente (conserve un zéro explicite)."""
    for value in values:
        if value is not None and value != "":
            return value
    return None


def _positive_prompt_tokens(value: Any) -> int:
    """Nombre de jetons de prompt strictement positif ; refuse NULL, non fini ou <= 0."""
    if value is None or value == "" or isinstance(value, bool):
        raise ValueError("prompt_tokens_mean absent")
    try:
        numeric = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"prompt_tokens_mean invalide : {value!r}") from exc
    if not math.isfinite(numeric) or numeric <= 0:
        raise ValueError(f"prompt_tokens_mean non positif : {value!r}")
    rounded = round(numeric)
    if rounded <= 0:
        raise ValueError(f"prompt_tokens_mean arrondi à zéro : {value!r}")
    return rounded


def _optional_prompt_tokens(value: Any) -> int:
    """Conserve les paliers en échec (0 succès) sans inventer de valeur positive."""
    try:
        return _positive_prompt_tokens(value)
    except ValueError:
        return 0


def _integer(value: Any, *, default: int) -> int:
    if value is None or value == "":
        return default
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _float(value: Any, *, default: float) -> float:
    if value is None or value == "":
        return default
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _runtime_label(value: Any) -> str:
    if isinstance(value, Mapping):
        for key in ("label", "name", "key", "id", "runtime_config"):
            label = _text(value.get(key))
            if label:
                return label
        return json.dumps(value, sort_keys=True, separators=(",", ":"))
    if isinstance(value, (list, tuple)):
        return json.dumps(value, sort_keys=True, separators=(",", ":"))
    return _text(value)


def _date_or_none(value: Any) -> date | None:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str) and value.strip():
        try:
            return date.fromisoformat(value.strip()[:10])
        except ValueError:
            return None
    return None


def _log_bad_row(kind: str, row: Any, error: Exception) -> None:
    key = f"{kind}:{row!r}"[:500]
    if key in _LOGGED_BAD_ROWS:
        return
    _LOGGED_BAD_ROWS.add(key)
    _LOGGER.warning("catalogue: ligne %s ignorée (%s)", kind, error)
