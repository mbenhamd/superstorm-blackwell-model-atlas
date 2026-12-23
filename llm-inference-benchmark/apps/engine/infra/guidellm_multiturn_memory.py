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

import copy
import os
from collections.abc import Generator
from contextlib import contextmanager
from typing import Any

from guidellm.benchmark.schemas.accumulator import GenerativeRequestsAccumulator
from guidellm.scheduler.dag import DAGExecutionState

__all__ = ["bounded_multiturn_retention", "install_worker_retention"]

_REQUEST_BODY_FIELD = "request_args"
_RETENTION_ENV_VAR = "BENCH_BOUNDED_MULTITURN_RETENTION"
_worker_patch_installed = False
_context_patch_depth = 0


def _without_request_body(response: Any) -> Any:
    """Copie la réponse sans son corps, pour l'état conservé par le worker.

    La réponse d'origine est déjà dans la file IPC quand ``mark_completed``
    s'exécute ; la modifier sur place risquerait de retirer ``request_args``
    avant son encodage. La copie conserve texte et métriques, et l'original
    reste intact pour la sérialisation.
    """
    if response is None:
        return None
    try:
        return response.model_copy(update={_REQUEST_BODY_FIELD: None})
    except (AttributeError, TypeError, ValueError):
        pass
    try:
        retained = copy.copy(response)
        setattr(retained, _REQUEST_BODY_FIELD, None)
        return retained
    except (AttributeError, TypeError, ValueError):
        # Une réponse immuable ou d'un autre type n'est pas concernée.
        return response


def install_worker_retention() -> None:
    """Installe le bornage dans un worker ``spawn``/``forkserver``.

    Le patch de :func:`bounded_multiturn_retention` vit dans le processus
    parent ; sous ``spawn`` le worker réimporte GuideLLM et ne l'hérite pas.
    Le contexte pose donc :data:`_RETENTION_ENV_VAR`, et le module de backend
    (importé par le worker pour dépioter ses arguments) appelle cette fonction
    à l'import. Sans la variable, aucun effet : les autres runs GuideLLM
    gardent leur comportement natif.
    """
    global _worker_patch_installed
    if _worker_patch_installed or _context_patch_depth > 0:
        return
    if os.environ.get(_RETENTION_ENV_VAR) != "1":
        return
    original_mark_completed = DAGExecutionState.mark_completed

    def mark_completed(
        self: DAGExecutionState[Any, Any],
        node_id: str,
        request: Any,
        response: Any,
    ) -> list[str]:
        return original_mark_completed(self, node_id, request, _without_request_body(response))

    DAGExecutionState.mark_completed = mark_completed  # type: ignore[method-assign]
    _worker_patch_installed = True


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
    original_mark_completed = DAGExecutionState.mark_completed
    original_update_estimate = GenerativeRequestsAccumulator.update_estimate
    previous_env = os.environ.get(_RETENTION_ENV_VAR)
    os.environ[_RETENTION_ENV_VAR] = "1"

    def mark_completed(
        self: DAGExecutionState[Any, Any],
        node_id: str,
        request: Any,
        response: Any,
    ) -> list[str]:
        return original_mark_completed(self, node_id, request, _without_request_body(response))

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

    global _context_patch_depth
    _context_patch_depth += 1
    DAGExecutionState.mark_completed = mark_completed  # type: ignore[method-assign]
    GenerativeRequestsAccumulator.update_estimate = update_estimate  # type: ignore[method-assign]
    try:
        yield
    finally:
        DAGExecutionState.mark_completed = original_mark_completed  # type: ignore[method-assign]
        GenerativeRequestsAccumulator.update_estimate = original_update_estimate  # type: ignore[method-assign]
        _context_patch_depth -= 1
        if previous_env is None:
            os.environ.pop(_RETENTION_ENV_VAR, None)
        else:
            os.environ[_RETENTION_ENV_VAR] = previous_env
