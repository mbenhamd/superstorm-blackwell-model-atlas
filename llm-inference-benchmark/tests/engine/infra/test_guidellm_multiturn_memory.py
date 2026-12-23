"""Tests du bornage mémoire des conversations multi-tours GuideLLM."""

from __future__ import annotations

import random
from typing import Any, cast

import pytest
from guidellm.benchmark.schemas.accumulator import GenerativeRequestsAccumulator
from guidellm.scheduler.dag import DAGExecutionState
from guidellm.scheduler.schemas import ConversationGraph
from guidellm.schemas import (
    GenerationRequest,
    GenerationResponse,
    RequestInfo,
    UsageMetrics,
)

from apps.engine.infra.guidellm_multiturn_memory import (
    bounded_multiturn_retention,
)


def make_graph() -> ConversationGraph[GenerationRequest]:
    """Graphe minimal à un nœud, suffisant pour l'état du worker."""
    request = GenerationRequest(columns={"text_column": ["bonjour"]})
    return ConversationGraph[GenerationRequest].model_validate(
        {
            "graph_id": "graph-1",
            "nodes": {
                "node-1": {
                    "node_id": "node-1",
                    "agent_id": "agent-1",
                    "request": request,
                }
            },
        }
    )


def make_response(request: GenerationRequest) -> GenerationResponse:
    """Réponse complète, avec corps de requête sérialisé."""
    return GenerationResponse(
        request_id=request.request_id,
        request_args='{"body": {"messages": [{"role": "user", "content": "bonjour"}]}}',
        text="salut",
        output_metrics=UsageMetrics(text_tokens=1),
    )


def test_completed_turn_keeps_text_and_metrics_but_not_request_body() -> None:
    state = DAGExecutionState(make_graph())
    node = state.graph.nodes["node-1"]
    response = make_response(node.request)

    with bounded_multiturn_retention():
        state.mark_completed("node-1", node.request, response)

    stored = state._completed["node-1"].response
    assert stored is not response
    assert stored is not None
    assert stored.request_args is None
    assert stored.text == "salut"
    assert stored.output_metrics.text_tokens == 1
    # L'original reste intact : la file IPC peut encore l'encoder.
    assert response.request_args is not None


def test_completed_turn_without_response_is_untouched() -> None:
    state = DAGExecutionState(make_graph())
    node = state.graph.nodes["node-1"]

    with bounded_multiturn_retention():
        state.mark_completed("node-1", node.request, None)

    assert state._completed["node-1"].response is None


def test_retention_restores_original_behavior() -> None:
    state = DAGExecutionState(make_graph())
    node = state.graph.nodes["node-1"]
    response = make_response(node.request)

    state.mark_completed("node-1", node.request, response)

    stored = state._completed["node-1"].response
    assert stored is not None
    assert stored.request_args is not None


def test_retention_restores_methods_on_error() -> None:
    original = DAGExecutionState.mark_completed

    with pytest.raises(RuntimeError):
        with bounded_multiturn_retention():
            raise RuntimeError("boom")

    assert DAGExecutionState.mark_completed is original


def test_rejected_reservoir_entry_is_cleared() -> None:
    accumulator = GenerativeRequestsAccumulator(sample_size=1)
    request = GenerationRequest(columns={"text_column": ["bonjour"]})
    response = make_response(request)
    info = RequestInfo(request_id=request.request_id, status="completed")

    with bounded_multiturn_retention():
        for _ in range(3):
            accumulator.update_estimate(response, request, info, True)

    assert accumulator.samples is not None
    assert len(accumulator.samples) == 1
    rejected = [
        stats
        for index, stats in enumerate(accumulator.requests_stats)
        if index not in accumulator.samples
    ]
    assert rejected
    assert all(stats.request_args is None for stats in rejected)


def test_sampled_reservoir_entries_keep_their_body() -> None:
    accumulator = GenerativeRequestsAccumulator(sample_size=10)
    request = GenerationRequest(columns={"text_column": ["bonjour"]})
    response = make_response(request)
    info = RequestInfo(request_id=request.request_id, status="completed")

    with bounded_multiturn_retention():
        for _ in range(3):
            accumulator.update_estimate(response, request, info, True)

    assert accumulator.samples == [0, 1, 2]
    assert all(stats.request_args is not None for stats in accumulator.requests_stats)


def test_reservoir_sampling_decisions_are_unchanged() -> None:
    """Le bornage ne modifie ni la taille ni les indices échantillonnés."""
    request = GenerationRequest(columns={"text_column": ["bonjour"]})
    response = make_response(request)
    info = RequestInfo(request_id=request.request_id, status="completed")

    reference = GenerativeRequestsAccumulator(sample_size=1)
    bounded = GenerativeRequestsAccumulator(sample_size=1)
    previous_state = random.getstate()
    try:
        random.seed(1234)
        for _ in range(4):
            reference.update_estimate(response, request, info, True)

        random.seed(1234)
        with bounded_multiturn_retention():
            for _ in range(4):
                bounded.update_estimate(response, request, info, True)
    finally:
        random.setstate(previous_state)

    assert bounded.samples == reference.samples
    assert len(bounded.requests_stats) == len(reference.requests_stats)


def test_reservoir_without_sampling_is_untouched() -> None:
    accumulator = GenerativeRequestsAccumulator(sample_size=None)
    request = GenerationRequest(columns={"text_column": ["bonjour"]})
    response = make_response(request)
    info = RequestInfo(request_id=request.request_id, status="completed")

    with bounded_multiturn_retention():
        accumulator.update_estimate(response, request, info, True)

    assert accumulator.samples is None
    assert accumulator.requests_stats[0].request_args is not None


def _spawn_worker_probe(queue: object, payload: bytes) -> None:
    """Sonde exécutée dans un vrai worker ``spawn`` (import frais de GuideLLM).

    ``pickle.loads`` dépiote un argument de backend défini dans
    ``apps.engine.infra.request_handlers`` : c'est exactement le chemin
    d'import qu'emprunte un worker GuideLLM, et donc le point où le hook doit
    s'installer.
    """
    import pickle

    from guidellm.scheduler.dag import DAGExecutionState
    from guidellm.scheduler.schemas import ConversationGraph
    from guidellm.schemas import GenerationRequest, GenerationResponse, UsageMetrics

    request = GenerationRequest(columns={"text_column": ["bonjour"]})
    graph = ConversationGraph[GenerationRequest].model_validate(
        {
            "graph_id": "graph-spawn",
            "nodes": {
                "node-1": {
                    "node_id": "node-1",
                    "agent_id": "agent-1",
                    "request": request,
                }
            },
        }
    )
    pickle.loads(payload)  # importe request_handlers et installe le hook
    state = DAGExecutionState(graph)
    response = GenerationResponse(
        request_id=request.request_id,
        request_args='{"body": {"messages": []}}',
        text="salut",
        output_metrics=UsageMetrics(text_tokens=1),
    )
    state.mark_completed("node-1", request, response)
    stored = state._completed["node-1"].response
    assert stored is not None
    cast(Any, queue).put(stored.request_args is None)


def test_spawn_worker_imports_retention_hook(monkeypatch: pytest.MonkeyPatch) -> None:
    """Sous ``spawn``, le worker réimporte GuideLLM : le hook doit s'y installer."""
    import multiprocessing
    import pickle

    from apps.engine.infra.request_handlers import OpenAIBackendArgs

    payload = pickle.dumps(OpenAIBackendArgs(target="http://127.0.0.1:8000", model="m"))
    context = multiprocessing.get_context("spawn")
    queue = context.Queue()
    monkeypatch.setenv("BENCH_BOUNDED_MULTITURN_RETENTION", "1")
    process = context.Process(target=_spawn_worker_probe, args=(queue, payload))
    process.start()
    try:
        process.join(timeout=60)
        assert process.exitcode == 0
        assert queue.get(timeout=5) is True
    finally:
        if process.is_alive():
            process.terminate()
            process.join(timeout=10)
        queue.close()
        queue.join_thread()


def test_spawn_worker_without_marker_keeps_native_behavior(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Sans la variable, le hook ne touche pas les autres runs GuideLLM."""
    import multiprocessing
    import pickle

    from apps.engine.infra.request_handlers import OpenAIBackendArgs

    payload = pickle.dumps(OpenAIBackendArgs(target="http://127.0.0.1:8000", model="m"))
    context = multiprocessing.get_context("spawn")
    queue = context.Queue()
    monkeypatch.delenv("BENCH_BOUNDED_MULTITURN_RETENTION", raising=False)
    process = context.Process(target=_spawn_worker_probe, args=(queue, payload))
    process.start()
    try:
        process.join(timeout=60)
        assert process.exitcode == 0
        assert queue.get(timeout=5) is False
    finally:
        if process.is_alive():
            process.terminate()
            process.join(timeout=10)
        queue.close()
        queue.join_thread()


def test_worker_install_is_skipped_while_context_patches(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Un import pendant le contexte ne doit pas empiler un patch permanent."""
    from apps.engine.infra import guidellm_multiturn_memory as module

    monkeypatch.setattr(module, "_worker_patch_installed", False)
    original = DAGExecutionState.mark_completed

    with bounded_multiturn_retention():
        module.install_worker_retention()
        assert module._worker_patch_installed is False

    assert DAGExecutionState.mark_completed is original


def test_update_estimate_without_append_does_not_clear_an_entry(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Le nettoyage ne vise que l'entrée réellement ajoutée par GuideLLM."""
    cleared: list[int] = []

    class FakeAccumulator:
        requests_stats = [object()]
        samples: list[int] = []

        def clear_stats_data(self, index: int) -> None:
            cleared.append(index)

    def no_append(self: Any, *args: Any, **kwargs: Any) -> str:
        return "stats"

    monkeypatch.setattr(GenerativeRequestsAccumulator, "update_estimate", no_append)
    accumulator = cast(Any, FakeAccumulator())

    with bounded_multiturn_retention():
        update = cast(Any, GenerativeRequestsAccumulator.update_estimate)
        result = update(accumulator, None, None, None, True)

    assert result == "stats"
    assert cleared == []
