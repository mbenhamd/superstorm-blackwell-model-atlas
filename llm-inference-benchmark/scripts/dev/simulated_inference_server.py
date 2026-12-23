#!/usr/bin/env python3
"""Serveur d'inférence OpenAI-compatible pour les preuves locales.

Le serveur ne prétend jamais mesurer un moteur réel : il rend le contrat HTTP
observable (modèles, chat, completion, streaming SSE, compteurs d'usage) avec
une latence et une longueur de sortie contrôlées. Il sert aux tests de bout en
bout du banc, jamais à une revendication de performance.
"""

from __future__ import annotations

import argparse
import json
import threading
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, cast

__all__ = ["SimulatedOpenAIServer", "main"]


def _estimate_tokens(text: str) -> int:
    """Estimation stable pour l'usage, indépendante d'un tokenizer réel."""
    return max(1, (len(text) + 3) // 4)


def _completion_text(tokens: int) -> str:
    """Texte déterministe dont la longueur suit le budget demandé."""
    if tokens <= 0:
        return ""
    return " ".join(["token"] * tokens)


class SimulatedOpenAIServer(ThreadingHTTPServer):
    """Serveur multi-thread avec un compteur de requêtes partagé."""

    daemon_threads = True

    def __init__(
        self,
        server_address: tuple[str, int],
        *,
        model: str = "gpt2",
        delay_ms: float = 0.0,
        default_tokens: int = 16,
    ) -> None:
        super().__init__(server_address, _Handler)
        self.model = model
        self.delay_ms = max(0.0, float(delay_ms))
        self.default_tokens = max(1, int(default_tokens))
        self.request_count = 0
        self.completion_count = 0
        self._counter_lock = threading.Lock()

    def record_request(self) -> int:
        with self._counter_lock:
            self.request_count += 1
            return self.request_count

    def record_completion(self) -> int:
        with self._counter_lock:
            self.completion_count += 1
            return self.completion_count

    def stats(self) -> dict[str, Any]:
        with self._counter_lock:
            return {
                "requests": self.request_count,
                "completions": self.completion_count,
                "model": self.model,
                "delay_ms": self.delay_ms,
            }


class _Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "SimulatedOpenAI/1.0"

    @property
    def sim(self) -> SimulatedOpenAIServer:
        return cast(SimulatedOpenAIServer, self.server)

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        """Silence les journaux par requête : le banc en génère des milliers."""

    def _send_json(self, status: int, payload: object) -> None:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict[str, Any] | None:
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0:
            return None
        raw = self.rfile.read(length)
        try:
            value = json.loads(raw)
        except (UnicodeDecodeError, json.JSONDecodeError):
            return None
        return value if isinstance(value, dict) else None

    def do_GET(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0]
        self.sim.record_request()
        if path in {"/health", "/healthz", "/v1/health"}:
            self._send_json(HTTPStatus.OK, {"status": "ok"})
            return
        if path == "/v1/models":
            self._send_json(
                HTTPStatus.OK,
                {
                    "object": "list",
                    "data": [
                        {
                            "id": self.sim.model,
                            "object": "model",
                            "created": 0,
                            "owned_by": "simulated",
                        }
                    ],
                },
            )
            return
        if path == "/__stats":
            self._send_json(HTTPStatus.OK, self.sim.stats())
            return
        self._send_json(HTTPStatus.NOT_FOUND, {"error": {"message": "not found"}})

    def do_POST(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0]
        self.sim.record_request()
        body = self._read_json()
        if body is None:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": {"message": "JSON body required"}})
            return
        if path in {"/v1/chat/completions", "/v1/completions"}:
            self._completion(path, body)
            return
        if path in {"/tokenize", "/v1/tokenize"}:
            text = body.get("prompt") or body.get("text") or ""
            if not isinstance(text, str):
                text = json.dumps(text)
            self._send_json(HTTPStatus.OK, {"count": _estimate_tokens(text), "tokens": []})
            return
        self._send_json(HTTPStatus.NOT_FOUND, {"error": {"message": "not found"}})

    def _completion(self, path: str, body: dict[str, Any]) -> None:
        requested = body.get("max_tokens") or body.get("max_completion_tokens")
        try:
            tokens = int(requested) if requested is not None else self.sim.default_tokens
        except (TypeError, ValueError):
            tokens = self.sim.default_tokens
        tokens = max(1, min(tokens, 2048))
        prompt_text = self._prompt_text(path, body)
        prompt_tokens = _estimate_tokens(prompt_text)
        text = _completion_text(tokens)
        completion_id = f"sim-{self.sim.record_completion()}"
        created = int(time.time())
        delay = self.sim.delay_ms / 1000.0
        if delay:
            time.sleep(delay)

        if bool(body.get("stream")):
            self._stream(path, body, completion_id, created, text, prompt_tokens, tokens, delay)
            return

        if path.endswith("chat/completions"):
            choice: dict[str, Any] = {
                "index": 0,
                "message": {"role": "assistant", "content": text},
                "finish_reason": "length",
            }
        else:
            choice = {"index": 0, "text": text, "finish_reason": "length"}
        self._send_json(
            HTTPStatus.OK,
            {
                "id": completion_id,
                "object": "chat.completion"
                if path.endswith("chat/completions")
                else "text_completion",
                "created": created,
                "model": self.sim.model,
                "choices": [choice],
                "usage": {
                    "prompt_tokens": prompt_tokens,
                    "completion_tokens": tokens,
                    "total_tokens": prompt_tokens + tokens,
                },
            },
        )

    def _prompt_text(self, path: str, body: dict[str, Any]) -> str:
        if path.endswith("chat/completions"):
            messages = body.get("messages")
            if isinstance(messages, list):
                parts = []
                for message in messages:
                    if isinstance(message, dict):
                        content = message.get("content")
                        if isinstance(content, str):
                            parts.append(content)
                        elif isinstance(content, list):
                            parts.extend(
                                item.get("text", "") for item in content if isinstance(item, dict)
                            )
                return "\n".join(str(part) for part in parts)
            return ""
        prompt = body.get("prompt", "")
        if isinstance(prompt, list):
            return "\n".join(str(item) for item in prompt)
        return str(prompt)

    def _stream(
        self,
        path: str,
        body: dict[str, Any],
        completion_id: str,
        created: int,
        text: str,
        prompt_tokens: int,
        tokens: int,
        delay: float,
    ) -> None:
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self.end_headers()
        is_chat = path.endswith("chat/completions")

        def send(payload: object) -> None:
            data = f"data: {json.dumps(payload, separators=(',', ':'))}\n\n".encode()
            self.wfile.write(data)
            self.wfile.flush()

        if is_chat:
            send(
                {
                    "id": completion_id,
                    "object": "chat.completion.chunk",
                    "created": created,
                    "model": self.sim.model,
                    "choices": [
                        {"index": 0, "delta": {"role": "assistant"}, "finish_reason": None}
                    ],
                }
            )
            send(
                {
                    "id": completion_id,
                    "object": "chat.completion.chunk",
                    "created": created,
                    "model": self.sim.model,
                    "choices": [{"index": 0, "delta": {"content": text}, "finish_reason": None}],
                }
            )
            send(
                {
                    "id": completion_id,
                    "object": "chat.completion.chunk",
                    "created": created,
                    "model": self.sim.model,
                    "choices": [{"index": 0, "delta": {}, "finish_reason": "length"}],
                }
            )
        else:
            send(
                {
                    "id": completion_id,
                    "object": "text_completion",
                    "created": created,
                    "model": self.sim.model,
                    "choices": [{"index": 0, "text": text, "finish_reason": "length"}],
                }
            )
        if (
            body.get("stream_options", {}).get("include_usage")
            if isinstance(body.get("stream_options"), dict)
            else False
        ):
            send(
                {
                    "id": completion_id,
                    "object": "chat.completion.chunk" if is_chat else "text_completion",
                    "created": created,
                    "model": self.sim.model,
                    "choices": [],
                    "usage": {
                        "prompt_tokens": prompt_tokens,
                        "completion_tokens": tokens,
                        "total_tokens": prompt_tokens + tokens,
                    },
                }
            )
        self.wfile.write(b"data: [DONE]\n\n")
        self.wfile.flush()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=18000)
    parser.add_argument("--model", default="gpt2")
    parser.add_argument("--delay-ms", type=float, default=0.0)
    parser.add_argument("--default-tokens", type=int, default=16)
    args = parser.parse_args(argv)
    server = SimulatedOpenAIServer(
        (args.host, args.port),
        model=args.model,
        delay_ms=args.delay_ms,
        default_tokens=args.default_tokens,
    )
    print(
        json.dumps(
            {
                "event": "listening",
                "host": args.host,
                "port": args.port,
                "model": args.model,
                "delay_ms": args.delay_ms,
            }
        ),
        flush=True,
    )
    try:
        server.serve_forever(poll_interval=0.1)
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
