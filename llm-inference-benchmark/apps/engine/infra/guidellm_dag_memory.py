"""Worker-local conversation history compaction without importing the benchmark loader."""

import copy
from threading import Lock
from typing import Any
from unittest.mock import patch

from guidellm.scheduler.dag import DAGExecutionState

_REQUEST_BODY_FIELD = "request_args"
_lock = Lock()
_scopes = 0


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


def _mark_completed(
    self: DAGExecutionState[Any, Any], node_id: str, request: Any, response: Any
) -> list[str]:
    return _original(self, node_id, request, _without_request_body(response))


_original = DAGExecutionState.mark_completed
_patch = patch.object(DAGExecutionState, "mark_completed", _mark_completed)


def install_dag_history_compaction() -> None:
    """Acquire one scope for a backend or the parent process."""
    global _scopes, _original
    with _lock:
        if _scopes == 0:
            _original = DAGExecutionState.mark_completed
            _patch.start()
        _scopes += 1


def restore_dag_history_compaction() -> None:
    """Leave other active backends patched until the final scope exits."""
    global _scopes
    with _lock:
        if _scopes == 0:
            return
        _scopes -= 1
        if _scopes == 0:
            _patch.stop()
