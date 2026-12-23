"""Exceptions métier partagées par les domaines du moteur.

Les erreurs de règle de carte et de configuration sont des erreurs de valeur :
elles signalent une entrée refusée avant toute écriture. Les annulations de
pipeline sont des erreurs d'exécution, car elles interrompent un travail déjà
engagé. Aucune de ces classes ne porte de secret ni de chemin local.
"""

from __future__ import annotations

__all__ = [
    "BenchmarkDataError",
    "BenchmarkNotFoundError",
    "CardRuleViolation",
    "GpuParallelismConfigError",
    "NoSustainableConcurrencyError",
    "PipelineCancelled",
    "SustainableThroughputError",
]


class CardRuleViolation(ValueError):
    """Placement ou transition refusés par les règles du tableau de banc."""


class GpuParallelismConfigError(CardRuleViolation):
    """Empreinte GPU incohérente avec les ressources du nœud."""


class SustainableThroughputError(ValueError):
    """Mesures insuffisantes pour établir un débit soutenable."""


class BenchmarkNotFoundError(LookupError):
    """Run ou carte introuvable dans le catalogue."""


class BenchmarkDataError(ValueError):
    """Données de benchmark absentes, illisibles ou incohérentes."""


class NoSustainableConcurrencyError(ValueError):
    """Aucun niveau de concurrence ne satisfait le SLO demandé."""


class PipelineCancelled(RuntimeError):
    """Annulation coopérative demandée pendant un pipeline de banc."""
