from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import pytest

from apps.engine.infra.quality_gate import (
    QualityGateError,
    main,
    run_quality_gate,
)


@dataclass
class _Response:
    content: bytes
    payload: object
    status_code: int = 200
    is_redirect: bool = False

    def json(self) -> object:
        return self.payload


def _sender_for_prompts():
    def send(url: str, *, json: dict[str, Any], **kwargs: object) -> _Response:
        prompt = json["messages"][0]["content"]
        if "value violet" in prompt:
            value = "violet"
        elif 'keys "answer"' in prompt:
            value = '{"answer":"ok","count":3}'
        elif "19 + 23" in prompt:
            value = "42"
        elif "Python text" in prompt:
            value = 'print("hello")'
        elif "Suffix key is A" in prompt:
            value = "A"
        elif "Suffix key is B" in prompt:
            value = "B"
        else:
            value = "LONG-CONTEXT-OK"
        return _Response(
            content=b"{}",
            payload={"choices": [{"message": {"role": "assistant", "content": value}}]},
        )

    return send


def test_quality_gate_runs_deterministic_cases_without_execution() -> None:
    seen: list[dict[str, object]] = []

    def sender(url: str, *, json: dict[str, Any], **kwargs: object) -> _Response:
        seen.append(json)
        return _sender_for_prompts()(url, json=json, **kwargs)

    result = run_quality_gate("model", "http://127.0.0.1:8000", post=sender)

    assert result.passed
    assert [case.name for case in result.cases] == [
        "synthetic_retrieval",
        "instruction_json",
        "math",
        "code_as_text",
        "repeated_prefix_a",
        "repeated_prefix_b",
    ]
    assert len(seen) == 6
    assert all(item["temperature"] == 0 for item in seen)
    assert result.cache_state_inferred is False
    assert result.distributional_parity_inferred is False


def test_quality_gate_optional_long_context_is_mocked() -> None:
    result = run_quality_gate(
        "model", "http://127.0.0.1:8000", include_long_context=True, post=_sender_for_prompts()
    )
    assert result.passed
    assert result.cases[-1].name == "long_context_retrieval"


def test_quality_gate_auth_redirects_and_timeout_are_constrained(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "secret")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", "http://127.0.0.1:8000")
    captured: dict[str, object] = {}

    def sender(url: str, **kwargs: object) -> _Response:
        captured.update(kwargs)
        request = dict(kwargs)
        payload = request.pop("json")
        return _sender_for_prompts()(url, json=payload, **request)

    result = run_quality_gate("model", "http://127.0.0.1:8000", post=sender)
    assert result.passed
    assert captured["allow_redirects"] is False
    assert captured["timeout"] == 8.0
    assert captured["headers"] == {"Authorization": "Bearer secret"}


@pytest.mark.parametrize(
    "model, endpoint, timeout",
    [("", "http://x", 8), ("m", "", 8), ("m", "http://x", 0)],
)
def test_quality_gate_rejects_invalid_inputs(model: str, endpoint: str, timeout: float) -> None:
    with pytest.raises(QualityGateError):
        run_quality_gate(model, endpoint, timeout_s=timeout, post=_sender_for_prompts())


def test_quality_gate_is_strict_on_failure_and_never_prints_content(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def bad(*args: object, **kwargs: object) -> _Response:
        return _Response(content=b"{}", payload={"choices": []}, status_code=500)

    from apps.engine.infra import quality_gate

    monkeypatch.setattr(quality_gate.requests, "post", bad)
    assert main(["--model", "m", "--endpoint", "http://127.0.0.1:8000"]) == 1
    del bad
    output = capsys.readouterr().out
    assert "violet" not in output
    assert "cache_state_inferred" in output or output == ""


def test_response_json_shape_is_strict() -> None:
    def malformed(url: str, **kwargs: object) -> _Response:
        return _Response(
            content=b"{}",
            payload={"choices": [{"message": {"content": "42", "secret": "x"}}]},
        )

    result = run_quality_gate("m", "http://127.0.0.1:8000", post=malformed)
    assert not result.passed
    assert all(case.error == "response_invalid" for case in result.cases)


def test_response_accepts_standard_assistant_metadata() -> None:
    def standard(url: str, *, json: dict[str, Any], **kwargs: object) -> _Response:
        return _Response(
            content=b"{}",
            payload={
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": _sender_for_prompts()(url, json=json, **kwargs).json()[
                                "choices"
                            ][0]["message"]["content"],
                            "tool_calls": None,
                            "reasoning": None,
                            "reasoning_content": "internal reasoning",
                            "refusal": None,
                        }
                    }
                ]
            },
        )

    assert run_quality_gate("m", "http://127.0.0.1:8000", post=standard).passed


@pytest.mark.parametrize(
    "message",
    [
        {"role": "user", "content": "42"},
        {"role": "assistant", "content": "42", "tool_calls": [{"id": "x"}]},
        {"role": "assistant", "content": "42", "unexpected": True},
        {"role": "assistant", "content": "42", "refusal": "unavailable"},
    ],
)
def test_response_rejects_bad_assistant_metadata(message: dict[str, object]) -> None:
    def malformed(url: str, **kwargs: object) -> _Response:
        return _Response(content=b"{}", payload={"choices": [{"message": message}]})

    result = run_quality_gate("m", "http://127.0.0.1:8000", post=malformed)
    assert not result.passed
    assert all(case.error == "response_invalid" for case in result.cases)
