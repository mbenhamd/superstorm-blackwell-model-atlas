"""Standalone local quality gate for an OpenAI-compatible inference endpoint.

This is a small acceptance check, not a benchmark.  It verifies deterministic
retrieval, instruction/JSON handling, arithmetic, code-as-text, repeated-prefix
requests and (optionally) long-context retrieval.  It never executes returned
code and never claims cache state or distributional parity from these checks.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

import requests

from apps.engine.infra.endpoint_probe import EndpointProbeError, endpoint_token

QUALITY_GATE_TIMEOUT_SECONDS = 8.0
MAX_RESPONSE_BYTES = 64 * 1024


class QualityGateError(ValueError):
    """Invalid gate configuration or an unusable endpoint response."""


@dataclass(frozen=True)
class QualityCaseResult:
    name: str
    passed: bool
    error: str = ""


@dataclass(frozen=True)
class QualityGateResult:
    passed: bool
    cases: tuple[QualityCaseResult, ...]
    cache_state_inferred: bool = False
    distributional_parity_inferred: bool = False


Post = Callable[..., Any]


def run_quality_gate(
    model: str,
    endpoint: str,
    *,
    include_long_context: bool = False,
    timeout_s: float = QUALITY_GATE_TIMEOUT_SECONDS,
    post: Post | None = None,
) -> QualityGateResult:
    """Run fixed local quality checks against ``endpoint``.

    ``post`` is injectable for deterministic tests.  Production calls use
    ``requests.post`` with origin-bound endpoint-probe authentication,
    redirects disabled and a short finite timeout.  Response bodies are never
    included in results or CLI output.
    """
    target = _validate_inputs(model, endpoint, timeout_s)
    sender = post or requests.post
    request_kwargs: dict[str, Any] = {
        "timeout": timeout_s,
        "allow_redirects": False,
    }
    try:
        token = endpoint_token(target)
    except EndpointProbeError as exc:
        raise QualityGateError("auth_invalid") from exc
    if token:
        request_kwargs["headers"] = {"Authorization": "Bearer " + token}

    cases = _cases(include_long_context)
    results: list[QualityCaseResult] = []
    for case_name, prompt, checker in cases:
        try:
            response = sender(
                f"{target.rstrip('/')}/v1/chat/completions",
                json={
                    "model": model.strip(),
                    "messages": [{"role": "user", "content": prompt}],
                    "temperature": 0,
                    "max_tokens": 256,
                },
                **request_kwargs,
            )
            if (
                bool(getattr(response, "is_redirect", False))
                or int(getattr(response, "status_code", 0)) != 200
            ):
                raise QualityGateError("http_failure")
            content = _response_content(response)
            checker(content)
        except QualityGateError as exc:
            results.append(QualityCaseResult(case_name, False, str(exc)))
        except (requests.RequestException, TypeError, ValueError, KeyError, json.JSONDecodeError):
            results.append(QualityCaseResult(case_name, False, "response_invalid"))
        else:
            results.append(QualityCaseResult(case_name, True))
    return QualityGateResult(
        passed=all(item.passed for item in results),
        cases=tuple(results),
    )


def _validate_inputs(model: str, endpoint: str, timeout_s: float) -> str:
    model = model.strip()
    if not model:
        raise QualityGateError("model_required")
    if not isinstance(timeout_s, (int, float)) or isinstance(timeout_s, bool):
        raise QualityGateError("timeout_invalid")
    if not math.isfinite(float(timeout_s)) or not 0 < float(timeout_s) <= 30:
        raise QualityGateError("timeout_invalid")
    try:
        parts = urlsplit(endpoint.strip())
        if (
            parts.scheme not in {"http", "https"}
            or not parts.hostname
            or parts.username is not None
            or parts.password is not None
            or parts.query
            or parts.fragment
        ):
            raise QualityGateError("endpoint_invalid")
        _ = parts.port
    except ValueError as exc:
        raise QualityGateError("endpoint_invalid") from exc
    return endpoint.strip()


def _response_content(response: Any) -> str:
    raw = getattr(response, "content", None)
    if isinstance(raw, (bytes, bytearray)) and len(raw) > MAX_RESPONSE_BYTES:
        raise QualityGateError("response_too_large")
    payload = response.json()
    if not isinstance(payload, Mapping):
        raise QualityGateError("response_invalid")
    choices = payload.get("choices")
    if not isinstance(choices, list) or len(choices) != 1 or not isinstance(choices[0], Mapping):
        raise QualityGateError("response_invalid")
    message = choices[0].get("message")
    if not isinstance(message, Mapping) or set(message) - {
        "role",
        "content",
        "tool_calls",
        "reasoning_content",
        "reasoning",
        "refusal",
    }:
        raise QualityGateError("response_invalid")
    if message.get("role") != "assistant" or message.get("refusal"):
        raise QualityGateError("response_invalid")
    tool_calls = message.get("tool_calls", [])
    if tool_calls is not None and (not isinstance(tool_calls, list) or tool_calls):
        raise QualityGateError("response_invalid")
    content = message.get("content")
    if not isinstance(content, str) or not content.strip():
        raise QualityGateError("response_invalid")
    return content


Checker = Callable[[str], None]


def _exact(expected: str) -> Checker:
    def check(content: str) -> None:
        if content != expected:
            raise QualityGateError("content_mismatch")

    return check


def _json_exact(expected: Mapping[str, Any]) -> Checker:
    def check(content: str) -> None:
        try:
            value = json.loads(content)
        except json.JSONDecodeError as exc:
            raise QualityGateError("json_invalid") from exc
        if value != dict(expected):
            raise QualityGateError("json_mismatch")

    return check


def _cases(include_long_context: bool) -> tuple[tuple[str, str, Checker], ...]:
    prefix = "QUALITY-GATE PREFIX: The answer must be exact.\n"
    cases: list[tuple[str, str, Checker]] = [
        (
            "synthetic_retrieval",
            "A record has key atlas-test-17 and value violet. Return only the value.",
            _exact("violet"),
        ),
        (
            "instruction_json",
            'Return exactly JSON with keys "answer" and "count": answer is "ok", count is 3.',
            _json_exact({"answer": "ok", "count": 3}),
        ),
        ("math", "Compute 19 + 23. Return only the integer.", _exact("42")),
        (
            "code_as_text",
            'Return exactly this Python text, without markdown fences: print("hello")',
            _exact('print("hello")'),
        ),
        (
            "repeated_prefix_a",
            prefix + "Suffix key is A. Return only the suffix key.",
            _exact("A"),
        ),
        (
            "repeated_prefix_b",
            prefix + "Suffix key is B. Return only the suffix key.",
            _exact("B"),
        ),
    ]
    if include_long_context:
        context = " ".join(["LONG-CONTEXT-FILL"] * 1200)
        cases.append(
            (
                "long_context_retrieval",
                f"{context}\nThe retrieval marker is LONG-CONTEXT-OK. Return only the marker.",
                _exact("LONG-CONTEXT-OK"),
            )
        )
    return tuple(cases)


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", required=True)
    parser.add_argument("--endpoint", required=True)
    parser.add_argument("--include-long-context", action="store_true")
    parser.add_argument("--timeout", type=float, default=QUALITY_GATE_TIMEOUT_SECONDS)
    return parser


def main(argv: Iterable[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        result = run_quality_gate(
            args.model,
            args.endpoint,
            include_long_context=args.include_long_context,
            timeout_s=args.timeout,
        )
    except QualityGateError as exc:
        print(json.dumps({"passed": False, "error": str(exc)}))
        return 2
    print(
        json.dumps(
            {
                "passed": result.passed,
                "cases": [
                    {"name": item.name, "passed": item.passed, "error": item.error}
                    for item in result.cases
                ],
                "cache_state_inferred": False,
                "distributional_parity_inferred": False,
            },
            sort_keys=True,
        )
    )
    return 0 if result.passed else 1


if __name__ == "__main__":
    sys.exit(main())
