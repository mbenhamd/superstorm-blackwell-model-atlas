"""Porte d'arrêt précoce d'un sweep de concurrence.

La règle est le jumeau temps réel de la frontière C_max du tableau de bord :
un niveau est évalué contre un preset SLO, et deux échecs consécutifs
saturent le sweep. Les chemins de lecture sont ceux que 027 persiste, afin
que l'arrêt et le C_max calculé sur les lignes stockées coïncident.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

from apps.engine.models.benchmark_sustainability import (
    LevelMetrics,
    assess_level,
    request_success_rate,
    sweep_is_saturated,
)
from apps.engine.models.sustainable_throughput import (
    ConcurrencyPointAssessment,
    LatencyPerformanceExpectation,
)


def _field(value: Any, name: str, default: Any = None) -> Any:
    """Lit un champ sur un modèle pydantic ou un mapping JSON."""
    if isinstance(value, Mapping):
        return value.get(name, default)
    return getattr(value, name, default)


def _level_benchmark(value: Any) -> Any:
    """Isole l'unique benchmark d'un rapport de niveau, ou le passe tel quel."""
    benchmarks = _field(value, "benchmarks")
    if benchmarks is None:
        return value
    if len(benchmarks) != 1:
        raise ValueError(f"un niveau doit contenir exactement un benchmark, reçu {len(benchmarks)}")
    return benchmarks[0]


def _level_concurrency_of(level_benchmark: Any) -> int:
    """Lit la concurrence effective du niveau, sans valeur de repli silencieuse."""
    strategy = _field(_field(level_benchmark, "config"), "strategy")
    rate = async_level_rate(strategy)
    if rate is not None:
        return rate
    concurrency = _field(strategy, "max_concurrency")
    if isinstance(concurrency, bool) or not isinstance(concurrency, int) or concurrency <= 0:
        raise ValueError(
            "config.strategy.max_concurrency est obligatoire pour évaluer "
            f"un niveau sans taux valide, reçu {concurrency!r}"
        )
    return concurrency


def async_level_rate(strategy: Any) -> int | None:
    """Group open-loop constant and Poisson traffic by target arrival rate."""
    strategy_type = str(
        _field(strategy, "type", "") or _field(strategy, "type_", "") or type(strategy).__name__
    ).lower()
    rate = _field(strategy, "rate")
    if (
        ("poisson" in strategy_type or "constant" in strategy_type)
        and isinstance(rate, (int, float))
        and not isinstance(rate, bool)
        and math.isfinite(rate)
        and rate > 0
    ):
        return max(1, round(rate))
    return None


def _successful_count(metrics: Any) -> int | None:
    """Compte les requêtes réussies, avec repli sur les distributions."""
    request_totals = _field(metrics, "request_totals")
    count = _field(request_totals, "successful")
    if isinstance(count, int) and not isinstance(count, bool):
        return count
    for name in ("time_to_first_token_ms", "prompt_token_count"):
        successful = _field(_field(metrics, name), "successful")
        count = _field(successful, "count")
        if isinstance(count, int) and not isinstance(count, bool):
            return count
    return None


def _number(value: Any, path: str) -> float:
    """Convertit une mesure en flottant fini, ou échoue en nommant le chemin."""
    if value is None:
        raise ValueError(f"la mesure {path} est absente")
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise ValueError(f"la mesure {path} n'est pas numérique : {value!r}")
    number = float(value)
    if not math.isfinite(number):
        raise ValueError(f"la mesure {path} n'est pas finie : {value!r}")
    return number


def _mean(metrics: Any, name: str) -> float:
    """Lit la moyenne de la distribution réussie, avec repli sur la racine."""
    distribution = _field(metrics, name)
    successful = _field(distribution, "successful")
    value = _field(successful, "mean") if successful is not None else None
    if value is None:
        value = _field(distribution, "mean")
    return _number(value, f"metrics.{name}.successful.mean")


def _percentile(metrics: Any, name: str, percentile: str) -> float:
    """Lit un percentile de la distribution réussie, avec repli sur la racine."""
    distribution = _field(metrics, name)
    successful = _field(distribution, "successful")
    percentiles = _field(successful, "percentiles") if successful is not None else None
    value = _field(percentiles, percentile)
    if value is None:
        value = _field(_field(distribution, "percentiles"), percentile)
    return _number(value, f"metrics.{name}.successful.percentiles.{percentile}")


def _level_metrics_of(level_benchmark: Any) -> LevelMetrics:
    """Extrait les mesures d'un niveau aux chemins exacts du rapport GuideLLM.

    Les chemins sont ceux que ``build_metric_records`` (027) persiste :
    ``*.successful.percentiles.p50/p95`` pour TTFT et ITL, et
    ``*.successful.mean`` pour les jetons et les débits. Un niveau sans
    requête réussie ne peut pas passer : ses mesures sont nulles et
    ``success`` est faux, ce qui sature le sweep après deux niveaux.
    """
    benchmark = _level_benchmark(level_benchmark)
    concurrency = _level_concurrency_of(benchmark)
    metrics = _field(benchmark, "metrics")
    if metrics is None:
        raise ValueError("le benchmark de niveau ne porte pas de métriques")

    totals = _field(metrics, "request_totals")
    rate = request_success_rate(
        _field(totals, "successful"), _field(totals, "errored"), _field(totals, "incomplete")
    )
    successful = _successful_count(metrics)
    if successful is None or successful <= 0:
        return LevelMetrics(
            concurrency=concurrency,
            prompt_tokens=0,
            ttft_p50_ms=None,
            ttft_p95_ms=None,
            itl_p50_ms=None,
            itl_p95_ms=None,
            prefill_tokens_per_second=0.0,
            output_tokens_per_second=0.0,
            total_tokens_per_second=0.0,
            success=False,
            success_rate=rate,
        )

    prompt_tokens = int(round(_mean(metrics, "prompt_token_count")))
    total_name = (
        "tokens_per_second"
        if _field(metrics, "tokens_per_second") is not None
        else "total_tokens_per_second"
    )
    return LevelMetrics(
        concurrency=concurrency,
        prompt_tokens=prompt_tokens,
        ttft_p50_ms=_percentile(metrics, "time_to_first_token_ms", "p50"),
        ttft_p95_ms=_percentile(metrics, "time_to_first_token_ms", "p95"),
        itl_p50_ms=_percentile(metrics, "inter_token_latency_ms", "p50"),
        itl_p95_ms=_percentile(metrics, "inter_token_latency_ms", "p95"),
        prefill_tokens_per_second=_mean(metrics, "prompt_tokens_per_second"),
        output_tokens_per_second=_mean(metrics, "output_tokens_per_second"),
        total_tokens_per_second=_mean(metrics, total_name),
        success=True,
        success_rate=rate,
    )


@dataclass
class EarlyStopGate:
    """Évalue chaque niveau et décide si le sweep doit s'arrêter."""

    expectation: LatencyPerformanceExpectation
    assessments: list[ConcurrencyPointAssessment] = field(default_factory=list)

    def record(self, level_benchmark: Any) -> ConcurrencyPointAssessment:
        """Évalue un niveau, l'ajoute aux assessments et le retourne."""
        level = _level_metrics_of(level_benchmark)
        assessment = ConcurrencyPointAssessment(
            concurrency=level.concurrency,
            passed=assess_level(level, self.expectation),
            ttft_p50_ms=level.ttft_p50_ms,
            ttft_p95_ms=level.ttft_p95_ms,
            itl_p50_ms=level.itl_p50_ms,
            itl_p95_ms=level.itl_p95_ms,
            prefill_tokens_per_second=level.prefill_tokens_per_second,
            total_tokens_per_second=level.total_tokens_per_second,
            output_tokens_per_second=level.output_tokens_per_second,
        )
        self.assessments.append(assessment)
        return assessment

    def should_stop(self) -> bool:
        """Vrai après deux échecs consécutifs, jamais après un échec isolé."""
        return sweep_is_saturated(self.assessments)
