"""Bornage mémoire des conversations multi-tours de GuideLLM 0.8.1.

Pendant un sweep, le worker conserve l'état du graphe de conversation : chaque
nœud terminé garde la ``GenerationResponse`` complète, dont ``request_args``
contient le corps HTTP sérialisé du tour. Sur les charges agentiques à long
contexte, ces copies s'accumulent alors que seul le texte et les métriques
servent à construire l'historique et les mesures.

Ce contexte retire uniquement ces corps de requête des copies conservées par
le worker. Il ne touche ni à l'ordonnancement, ni aux messages IPC (envoyés
avant l'enregistrement), ni aux arguments de requête, ni aux probabilités de
l'échantillonnage par réservoir, ni aux métriques. GuideLLM laisse par ailleurs
une entrée rejetée du réservoir avec ses données complètes ; la même passe la
vide.
"""

from __future__ import annotations

from collections.abc import Generator
from contextlib import contextmanager
from typing import Any
from unittest.mock import patch

from guidellm.benchmark.schemas.accumulator import GenerativeRequestsAccumulator

from apps.engine.infra.guidellm_dag_memory import (
    install_dag_history_compaction,
    restore_dag_history_compaction,
)

__all__ = ["bounded_multiturn_retention"]


def _clear_rejected_reservoir_entry(accumulator: Any, index: int) -> None:
    """Vide l'entrée rejetée du réservoir si elle n'a pas été échantillonnée."""
    samples = getattr(accumulator, "samples", None)
    if samples is None or index in samples:
        return
    clear = getattr(accumulator, "clear_stats_data", None)
    if clear is not None:
        clear(index)


@contextmanager
def bounded_multiturn_retention() -> Generator[None]:
    """Borne la rétention des corps de requête pendant l'exécution GuideLLM.

    Le contexte est réentrant et restaure exactement les méthodes d'origine,
    y compris si l'exécution lève.
    """
    original_update_estimate = GenerativeRequestsAccumulator.update_estimate

    def update_estimate(
        self: GenerativeRequestsAccumulator,
        response: Any,
        request: Any,
        info: Any,
        prefer_response_metrics: bool,
    ) -> Any:
        previous_count = len(self.requests_stats)
        stats = original_update_estimate(self, response, request, info, prefer_response_metrics)
        current_count = len(self.requests_stats)
        if current_count == previous_count + 1:
            _clear_rejected_reservoir_entry(self, current_count - 1)
        return stats

    install_dag_history_compaction()
    try:
        with patch.object(GenerativeRequestsAccumulator, "update_estimate", update_estimate):
            yield
    finally:
        restore_dag_history_compaction()
