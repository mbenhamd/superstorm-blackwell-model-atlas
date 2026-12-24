"""Tests des formateurs de requêtes GuideLLM et de leur sélection."""

from __future__ import annotations

import asyncio
import json
import multiprocessing
import pickle
import re
import uuid
from pathlib import Path
from typing import Any, cast

import pytest
import requests
from guidellm.backends import Backend
from guidellm.backends.openai import ChatCompletionsRequestHandler
from guidellm.benchmark import BenchmarkScenario
from guidellm.schemas import (
    GenerationRequest,
    GenerationRequestArguments,
    GenerationResponse,
    UsageMetrics,
)
from guidellm.schemas.benchmark.entrypoints import BenchmarkArgs
from guidellm.schemas.benchmark.profiles import ConcurrentProfileArgs
from guidellm.schemas.data.deserializers import SyntheticTextDataArgs

from apps.engine.infra import endpoint_probe
from apps.engine.infra.endpoint_probe import (
    STANDARD_BODY_AMENDMENTS,
    EndpointProbeError,
    probe_standard_body_support,
)
from apps.engine.infra.request_handlers import (
    CHAT_COMPLETIONS_REQUEST_TYPE,
    COMPLETIONS_REQUEST_TYPE,
    CompatReasoningChatCompletionsRequestHandler,
    CompatReasoningUniquePrefixChatCompletionsRequestHandler,
    HandlerOverrideOpenAIHTTPBackend,
    OpenAIBackendArgs,
    ReasoningChatCompletionsRequestHandler,
    ReasoningUniquePrefixChatCompletionsRequestHandler,
    UniquePrefixChatCompletionsRequestHandler,
    UniquePrefixTextCompletionsRequestHandler,
    attach_request_handlers,
    backend_override_is_installed,
    resolve_request_handlers,
)
from apps.engine.models.dataset import Dataset


def request() -> GenerationRequest:
    """Requête chat minimale avec un message utilisateur."""
    return GenerationRequest(columns={"text_column": ["bonjour"]})


def response(**overrides: Any) -> GenerationResponse:
    """Réponse GuideLLM minimale, surchargeable."""
    payload: dict[str, Any] = {
        "request_id": "req-1",
        "request_args": "{}",
        "text": None,
        "output_metrics": UsageMetrics(text_tokens=0),
    }
    payload.update(overrides)
    return GenerationResponse.model_validate(payload)


def dataset(*, unique: bool = False, turns: int = 1) -> Dataset:
    """Dataset synthétique minimal."""
    return Dataset.model_validate(
        {
            "graded": False,
            "is_run_by_default": True,
            "unique_prompt_prefix": unique,
            "dataset_config": {
                "conversations": 4,
                "turns": turns,
                "prompt_tokens": 64,
                "output_tokens": 8,
            },
        }
    )


def test_registry_is_swapped_at_import() -> None:
    assert backend_override_is_installed()
    assert cast(Any, Backend.registry)["openai_http"] is HandlerOverrideOpenAIHTTPBackend


def test_backend_create_returns_the_handler_override() -> None:
    args = OpenAIBackendArgs(target="http://127.0.0.1:8000", model="m")

    assert isinstance(Backend.create(args), HandlerOverrideOpenAIHTTPBackend)


def test_native_capability_selects_reasoning_handler() -> None:
    handlers = resolve_request_handlers(True)

    assert handlers == {CHAT_COMPLETIONS_REQUEST_TYPE: ReasoningChatCompletionsRequestHandler}


def test_rejected_capability_selects_compat_handler() -> None:
    handlers = resolve_request_handlers(False)

    assert handlers == {CHAT_COMPLETIONS_REQUEST_TYPE: CompatReasoningChatCompletionsRequestHandler}


def test_unique_prefix_selects_the_reasoning_unique_variant() -> None:
    handlers = resolve_request_handlers(True, unique_prompt_prefix=True)

    assert handlers[CHAT_COMPLETIONS_REQUEST_TYPE] is (
        ReasoningUniquePrefixChatCompletionsRequestHandler
    )


def test_unique_prefix_selects_the_compat_unique_variant() -> None:
    handlers = resolve_request_handlers(False, unique_prompt_prefix=True)

    assert handlers[CHAT_COMPLETIONS_REQUEST_TYPE] is (
        CompatReasoningUniquePrefixChatCompletionsRequestHandler
    )


def test_attach_sets_the_mapping_on_backend_args() -> None:
    args = OpenAIBackendArgs(target="http://127.0.0.1:8000", model="m")

    returned = attach_request_handlers(args, dataset(unique=True), True)

    assert returned is args
    assert args._request_handlers[CHAT_COMPLETIONS_REQUEST_TYPE] is (
        ReasoningUniquePrefixChatCompletionsRequestHandler
    )


def test_attach_configures_private_endpoint_auth_without_plaintext_repr(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    args = OpenAIBackendArgs(target="http://127.0.0.1:8000", model="m")
    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "test-secret")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", "http://127.0.0.1:8000")

    attach_request_handlers(args, dataset(), True)

    assert args.api_key is not None
    assert args.api_key.get_secret_value() == "test-secret"
    assert "test-secret" not in repr(args)
    assert args.follow_redirects is False


def test_authenticated_https_forces_tls_certificate_verification(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    args = OpenAIBackendArgs(
        target="https://trusted.example", model="m", verify=False, follow_redirects=True
    )
    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "test-secret")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", "https://trusted.example")

    attach_request_handlers(args, dataset(), True)

    assert args.verify is True
    assert args.follow_redirects is False


def test_attach_rejects_auth_for_a_different_origin(monkeypatch: pytest.MonkeyPatch) -> None:
    args = OpenAIBackendArgs(target="http://127.0.0.1:8000", model="m")
    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "test-secret")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", "https://other.invalid")

    with pytest.raises(ValueError, match="does not match"):
        attach_request_handlers(args, dataset(), True)


def test_resolved_subbenchmark_cannot_move_or_unredirect_an_authenticated_backend(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    target = "https://trusted.example"
    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "test-secret")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", target)
    scenario = BenchmarkScenario(
        spec=BenchmarkArgs(
            backend=OpenAIBackendArgs(target=target, model="m"),
            profile=ConcurrentProfileArgs(streams=[1]),
            data=[SyntheticTextDataArgs(prompt_tokens=8)],
        ),
        benchmarks=[
            None,
            {"backend.follow_redirects": True},
            {"backend.target": "https://other.invalid", "backend.follow_redirects": True},
        ],
    )

    attach_request_handlers(scenario, dataset(), True)
    resolved = scenario.get_benchmarks()
    Backend.create(resolved[0].backend)
    same_origin = cast(HandlerOverrideOpenAIHTTPBackend, Backend.create(resolved[1].backend))
    assert same_origin._args.follow_redirects is False
    assert same_origin._args.verify is True
    with pytest.raises(ValueError, match="does not match"):
        Backend.create(resolved[2].backend)


def test_resolved_subbenchmark_cannot_use_userinfo_in_target(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "test-secret")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", "https://trusted.example")
    args = OpenAIBackendArgs(target="https://user:pass@trusted.example", model="m")

    with pytest.raises(ValueError, match="missing or does not match"):
        Backend.create(args)


def test_attach_accepts_a_benchmark_scenario() -> None:
    from guidellm.benchmark import BenchmarkScenario

    scenario = BenchmarkScenario.model_validate(
        {
            "spec": {
                "backend": {"kind": "openai_http", "target": "http://x", "model": "m"},
                "data": [{"kind": "synthetic_text", "prompt_tokens": 8, "output_tokens": 2}],
                "profile": {"kind": "concurrent", "streams": [1]},
            }
        }
    )

    attach_request_handlers(scenario, dataset(), False)

    assert cast(Any, scenario.spec.backend)._request_handlers[CHAT_COMPLETIONS_REQUEST_TYPE] is (
        CompatReasoningChatCompletionsRequestHandler
    )


def test_attach_accepts_a_raw_spec_tree() -> None:
    spec: dict[str, Any] = {"backend": {"kind": "openai_http"}}

    attach_request_handlers(spec, None, True)

    assert cast(Any, spec["backend"])["_request_handlers"][CHAT_COMPLETIONS_REQUEST_TYPE] is (
        ReasoningChatCompletionsRequestHandler
    )


def test_attach_without_backend_is_loud() -> None:
    with pytest.raises(ValueError, match="backend"):
        attach_request_handlers({"spec": {}}, None, True)


def test_reasoning_handler_accepts_reasoning_only_without_usage() -> None:
    ReasoningChatCompletionsRequestHandler().post_validation(
        response(reasoning_text="je réfléchis")
    )


def test_reasoning_handler_still_rejects_empty_response() -> None:
    with pytest.raises(ValueError, match="UNUSABLE"):
        ReasoningChatCompletionsRequestHandler().post_validation(response())


def test_reasoning_handler_rejects_blank_reasoning() -> None:
    with pytest.raises(ValueError, match="UNUSABLE"):
        ReasoningChatCompletionsRequestHandler().post_validation(response(reasoning_text="   "))


def test_reasoning_handler_keeps_normal_text_validation() -> None:
    ReasoningChatCompletionsRequestHandler().post_validation(
        response(text="une réponse", output_metrics=UsageMetrics(text_tokens=2))
    )


def test_compat_handler_preserves_requested_fields_and_keeps_max_tokens() -> None:
    handler = CompatReasoningChatCompletionsRequestHandler()

    arguments = handler.format(
        GenerationRequest(
            columns={"text_column": ["bonjour"]},
            output_metrics=UsageMetrics(text_tokens=7),
        ),
        model="m",
        stream=True,
        extras=None,
        max_tokens=7,
    )

    body = cast(dict[str, Any], arguments.body)
    assert body["stream_options"] == {
        "include_usage": True,
        "continuous_usage_stats": True,
    }
    assert body["ignore_eos"] is True
    assert "stop" in body
    assert body["max_tokens"] == 7
    assert "max_completion_tokens" not in body


@pytest.mark.parametrize(
    ("standard", "limit_key"),
    [(True, "max_completion_tokens"), (False, "max_tokens")],
)
def test_jsonl_output_counts_set_each_chat_turn_budget(
    tmp_path: Path, standard: bool, limit_key: str
) -> None:
    from apps.engine.domains.benchmarks.datasets_v3.verification import _guidellm_graphs

    row = {
        "prompt_0": "first",
        "output_tokens_count_0": 256,
        "prompt_1": "second",
        "output_tokens_count_1": 512,
    }
    path = tmp_path / "turns.jsonl"
    path.write_text(json.dumps(row) + "\n", encoding="utf-8")
    (graph,) = _guidellm_graphs(path, limit=1)
    handler = resolve_request_handlers(standard)[CHAT_COMPLETIONS_REQUEST_TYPE]()
    history = []
    for node, tokens in zip(graph.nodes.values(), (256, 512), strict=True):
        req = node.request
        assert req.output_metrics.text_tokens == tokens
        body = handler.format(req, model="m", stream=True, history=history).body
        explicit = handler.format(
            req,
            model="m",
            stream=True,
            history=history,
            max_tokens=256,
            extras=GenerationRequestArguments(body={"ignore_eos": True}),
        ).body
        assert body == explicit
        assert body[limit_key] == tokens
        assert body["ignore_eos"] is True
        assert set(body) & {"max_completion_tokens", "max_tokens"} == {limit_key}
        history.append((req, response(text="ok")))


def test_compat_handler_keeps_stream_flag() -> None:
    arguments = CompatReasoningChatCompletionsRequestHandler().format(
        request(), model="m", stream=True
    )

    assert arguments.stream is True
    assert cast(dict[str, Any], arguments.body)["stream"] is True


def _assert_chat_nonce(text: str) -> None:
    assert re.match(r"^\[[0-9a-f]{8}\] ", text)


def test_unique_prefix_prepends_a_fresh_nonce_each_send() -> None:
    handler = UniquePrefixChatCompletionsRequestHandler()

    first = cast(dict[str, Any], handler.format(request(), model="m").body)
    second = cast(dict[str, Any], handler.format(request(), model="m").body)

    first_text = _first_user_text(first)
    second_text = _first_user_text(second)
    assert first_text != second_text
    _assert_chat_nonce(first_text)
    _assert_chat_nonce(second_text)
    assert first_text.endswith("bonjour")


def test_unique_prefix_nonce_is_visible_in_string_content() -> None:
    handler = UniquePrefixChatCompletionsRequestHandler()
    req = GenerationRequest(columns={"text_column": ["salut"]})

    body = cast(dict[str, Any], handler.format(req, model="m").body)

    text = _first_user_text(body)
    _assert_chat_nonce(text)
    assert text.endswith("salut")


def test_unique_prefix_leaves_system_message_untouched() -> None:
    handler = UniquePrefixChatCompletionsRequestHandler()
    req = GenerationRequest(
        columns={
            "prefix_column": ["tu es un assistant"],
            "text_column": ["question"],
        }
    )

    body = cast(dict[str, Any], handler.format(req, model="m").body)

    assert body["messages"][0]["role"] == "system"
    assert "uuid" not in str(body["messages"][0]["content"]).lower()
    _assert_chat_nonce(_first_user_text(body))


def test_unique_prefix_is_not_shared_between_requests() -> None:
    handler = ReasoningUniquePrefixChatCompletionsRequestHandler()
    req = request()

    texts = {
        _first_user_text(cast(dict[str, Any], handler.format(req, model="m").body))
        for _ in range(5)
    }

    assert len(texts) == 5


def test_unique_prefix_keeps_multipart_shape_and_source(monkeypatch: pytest.MonkeyPatch) -> None:
    from apps.engine.infra.request_handlers import _prepend_unique_nonce

    fixed = uuid.UUID("abcd1234-2222-4333-8444-555555555555")
    monkeypatch.setattr(uuid, "uuid4", lambda: fixed)
    image = {"type": "image_url", "image_url": {"url": "test"}}
    text = {"type": "text", "text": "hello"}
    messages = [{"role": "user", "content": [image, text, text]}]
    for _ in range(2):
        body = {"messages": messages}
        _prepend_unique_nonce(body)
        assert body["messages"][0]["content"] == [
            image,
            {"type": "text", "text": "[abcd1234] hello"},
            text,
        ]
    mixed: dict[str, Any] = {"messages": [{"role": "user", "content": [image]}, *messages]}
    _prepend_unique_nonce(mixed)
    assert mixed["messages"][0]["content"] == [image]
    assert mixed["messages"][1]["content"] == [
        image,
        {"type": "text", "text": "[abcd1234] hello"},
        text,
    ]
    assert text["text"] == "hello"
    assert messages[0]["content"] == [image, text, text]


def test_unique_prefix_ignores_a_body_without_messages() -> None:
    from apps.engine.infra.request_handlers import _prepend_unique_nonce

    body: dict[str, Any] = {"model": "m"}
    _prepend_unique_nonce(body)

    assert body == {"model": "m"}


def test_private_mapping_survives_pickle_roundtrip() -> None:
    args = OpenAIBackendArgs(target="http://x", model="m")
    args._request_handlers = resolve_request_handlers(False, unique_prompt_prefix=True)

    restored = pickle.loads(pickle.dumps(args))

    assert restored._request_handlers[CHAT_COMPLETIONS_REQUEST_TYPE] is (
        CompatReasoningUniquePrefixChatCompletionsRequestHandler
    )


def _spawned_registry(_: Any) -> tuple[str, str]:
    """Entrée picklable exécutée dans un worker spawn."""
    from guidellm.backends import Backend as WorkerBackend

    registry = cast(Any, WorkerBackend.registry)
    return (
        registry["openai_http"].__name__,
        registry["openai_http"].__module__,
    )


def test_registry_survives_a_spawn_worker() -> None:
    context = multiprocessing.get_context("spawn")
    with context.Pool(1) as pool:
        name, module = pool.apply(_spawned_registry, (None,))

    assert name == "HandlerOverrideOpenAIHTTPBackend"
    assert module == "apps.engine.infra.request_handlers"


def test_prepare_resolve_request_uses_the_attached_handlers() -> None:
    args = OpenAIBackendArgs(target="http://127.0.0.1:8000", model="m")
    args._request_handlers = resolve_request_handlers(True, unique_prompt_prefix=True)
    backend = HandlerOverrideOpenAIHTTPBackend(args)

    handler, arguments, kwargs = asyncio.run(backend._prepare_resolve_request(request()))

    assert isinstance(handler, ReasoningUniquePrefixChatCompletionsRequestHandler)
    assert kwargs["url"] == "http://127.0.0.1:8000/v1/chat/completions"
    _assert_chat_nonce(_first_user_text(cast(dict[str, Any], arguments.body)))


def test_prepare_resolve_request_without_mapping_uses_native_factory() -> None:
    args = OpenAIBackendArgs(target="http://127.0.0.1:8000", model="m")
    backend = HandlerOverrideOpenAIHTTPBackend(args)

    handler, arguments, kwargs = asyncio.run(backend._prepare_resolve_request(request()))

    assert isinstance(handler, ChatCompletionsRequestHandler)
    assert kwargs["url"].endswith("/v1/chat/completions")


def test_probe_canary_exposes_the_standard_amendments(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: dict[str, Any] = {}

    class FakeResponse:
        status_code = 200

    def fake_post(url: str, json: dict[str, Any], timeout: int) -> FakeResponse:
        captured["url"] = url
        captured["json"] = json
        captured["timeout"] = timeout
        return FakeResponse()

    monkeypatch.setattr(endpoint_probe.requests, "post", fake_post)

    body = probe_standard_body_support("http://127.0.0.1:8000", "qwen3-8-fp8")

    assert captured["url"].endswith("/v1/chat/completions")
    for amendment in STANDARD_BODY_AMENDMENTS:
        for key, value in amendment.items():
            assert body[key] == value
    assert body["model"] == "qwen3-8-fp8"


def test_probe_canary_raises_on_rejection(monkeypatch: pytest.MonkeyPatch) -> None:
    class FakeResponse:
        status_code = 400

    monkeypatch.setattr(
        endpoint_probe.requests,
        "post",
        lambda url, json, timeout: FakeResponse(),
    )

    with pytest.raises(EndpointProbeError, match="HTTP 400"):
        probe_standard_body_support("http://127.0.0.1:8000", "m")


def test_probe_canary_raises_on_network_error(monkeypatch: pytest.MonkeyPatch) -> None:
    def fake_post(url: str, json: dict[str, Any], timeout: int) -> Any:
        raise requests.ConnectionError("coupé")

    monkeypatch.setattr(endpoint_probe.requests, "post", fake_post)

    with pytest.raises(EndpointProbeError, match="sonde indisponible"):
        probe_standard_body_support("http://127.0.0.1:8000", "m")


def _first_user_text(body: dict[str, Any] | None) -> str:
    """Texte du premier message utilisateur, quel que soit le format de contenu."""
    if body is None:
        raise AssertionError("corps de requête absent")
    for message in body["messages"]:
        if message.get("role") != "user":
            continue
        content = message["content"]
        if isinstance(content, str):
            return content
        return cast(str, content[0]["text"]) + " " + cast(str, content[-1]["text"])
    raise AssertionError("aucun message utilisateur")


def test_unique_prefix_applies_to_text_completions_requests() -> None:
    handlers = resolve_request_handlers(True, unique_prompt_prefix=True)
    assert handlers[COMPLETIONS_REQUEST_TYPE] is UniquePrefixTextCompletionsRequestHandler

    args = OpenAIBackendArgs(
        target="http://127.0.0.1:8000",
        model="m",
        request_format=COMPLETIONS_REQUEST_TYPE,
    )
    completion_dataset = Dataset.model_validate(
        {
            "graded": False,
            "is_run_by_default": False,
            "request_format": "completion",
            "unique_prompt_prefix": True,
            "dataset_config": {
                "conversations": 2,
                "turns": 1,
                "prompt_tokens": 32,
                "output_tokens": 8,
            },
        }
    )
    attach_request_handlers(args, completion_dataset, True)
    backend = cast(HandlerOverrideOpenAIHTTPBackend, Backend.create(args))

    _, first_args, _ = asyncio.run(backend._prepare_resolve_request(request()))
    _, second_args, _ = asyncio.run(backend._prepare_resolve_request(request()))
    first_prompt = cast(dict[str, Any], first_args.body)["prompt"]
    second_prompt = cast(dict[str, Any], second_args.body)["prompt"]
    first_nonce, first_rest = first_prompt.split(" ", 1)
    second_nonce, second_rest = second_prompt.split(" ", 1)
    assert uuid.UUID(first_nonce).version == 4
    assert uuid.UUID(second_nonce).version == 4
    assert first_nonce != second_nonce
    assert first_rest == "bonjour"
    assert second_rest == "bonjour"


def test_unique_prefix_completions_handles_prompt_lists_without_mutating() -> None:
    from apps.engine.infra.request_handlers import _prepend_unique_prompt_nonce

    shared_list = ["first prompt", "second prompt"]
    body: dict[str, Any] = {"prompt": shared_list}
    _prepend_unique_prompt_nonce(body)

    assert shared_list == ["first prompt", "second prompt"]
    assert body["prompt"] is not shared_list
    assert len(body["prompt"]) == 2
    for original, prefixed in zip(shared_list, body["prompt"], strict=True):
        nonce, rest = prefixed.split(" ", 1)
        assert uuid.UUID(nonce).version == 4
        assert rest == original

    token_body: dict[str, Any] = {"prompt": [101, 202]}
    _prepend_unique_prompt_nonce(token_body)
    assert token_body["prompt"] == [101, 202]

    no_prompt: dict[str, Any] = {"model": "m"}
    _prepend_unique_prompt_nonce(no_prompt)
    assert "prompt" not in no_prompt


def test_attached_handlers_survive_deep_copy_and_pickle_on_loaded_scenario() -> None:
    from apps.engine.constants import BENCHMARK_CONFIG_PATH
    from apps.engine.infra.file_loader import load_guidellm_configuration_from_yml
    from apps.engine.models.metadata import SystemMetadata

    meta = SystemMetadata.model_validate(
        {"target": "http://127.0.0.1:8000", "served_model_name": "m", "model": "org/m"}
    )
    cfg = load_guidellm_configuration_from_yml(
        BENCHMARK_CONFIG_PATH / "guidellm_settings.yml", dataset(unique=True), meta
    )
    attach_request_handlers(cfg, dataset(unique=True), supports_standard_body=True)
    roundtripped = pickle.loads(pickle.dumps(cfg.model_copy(deep=True)))
    handlers = getattr(roundtripped.spec.backend, "_request_handlers", {})
    assert handlers[CHAT_COMPLETIONS_REQUEST_TYPE] is (
        ReasoningUniquePrefixChatCompletionsRequestHandler
    )
    assert handlers[COMPLETIONS_REQUEST_TYPE] is UniquePrefixTextCompletionsRequestHandler


@pytest.mark.parametrize(
    "handler",
    [ReasoningChatCompletionsRequestHandler, CompatReasoningChatCompletionsRequestHandler],
)
def test_multiturn_session_affinity(handler: Any) -> None:
    first = request()
    first.request_id = "request-one"
    second = request()
    second.request_id = "request-two"
    formatter = handler()
    initial = formatter.format(first, model="m")
    followup = formatter.format(second, model="m", history=[(first, response(text="ok"))])
    assert initial.headers["X-Session-Id"] == followup.headers["X-Session-Id"] == "request-one"
    assert formatter.format(second, model="m").headers["X-Session-Id"] == "request-two"
