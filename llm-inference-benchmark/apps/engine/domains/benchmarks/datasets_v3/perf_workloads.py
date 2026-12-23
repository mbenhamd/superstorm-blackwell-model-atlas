"""Formes des workloads de performance synthétiques déclarés dans datasets.yml.

Les budgets GuideLLM (``max_seconds``, streams, etc.) restent dans le yml figé
par 017. Ce module ne décrit que la géométrie des conversations et produit un
JSONL reproductible à partir de la graine et du corpus cl100k de 010.
"""

from __future__ import annotations

import hashlib
import json
import os
from dataclasses import dataclass
from pathlib import Path

from apps.engine.domains.benchmarks.datasets_v3.tokenizer import count_tokens

__all__ = [
    "PERF_WORKLOAD_SHAPES",
    "PerfWorkloadBuildReport",
    "PerfWorkloadShape",
    "SharedPrefixShape",
    "build_perf_workload_dataset",
]


@dataclass(frozen=True)
class SharedPrefixShape:
    """Préfixe partagé : nombre de jetons et nombre de variantes distinctes."""

    prefix_tokens: int
    prefix_count: int


@dataclass(frozen=True)
class PerfWorkloadShape:
    """Géométrie d'un workload synthétique, sans budget d'exécution."""

    conversations: int
    turns: int
    prompt_tokens: int
    output_tokens: int
    shared_prefix: SharedPrefixShape | None


PERF_WORKLOAD_SHAPES: dict[str, PerfWorkloadShape] = {
    "unique-prompts-smoke": PerfWorkloadShape(
        conversations=200,
        turns=1,
        prompt_tokens=1024,
        output_tokens=256,
        shared_prefix=None,
    ),
    "unique-prompts": PerfWorkloadShape(
        conversations=4000,
        turns=1,
        prompt_tokens=8000,
        output_tokens=500,
        shared_prefix=None,
    ),
    "prefill-intensive-16k-for-slo-threshold": PerfWorkloadShape(
        conversations=320,
        turns=1,
        prompt_tokens=16000,
        output_tokens=100,
        shared_prefix=None,
    ),
    "prefill-intensive-32k-for-slo-threshold": PerfWorkloadShape(
        conversations=320,
        turns=1,
        prompt_tokens=32000,
        output_tokens=100,
        shared_prefix=None,
    ),
    "prefill-intensive-64k-for-slo-threshold": PerfWorkloadShape(
        conversations=320,
        turns=1,
        prompt_tokens=64000,
        output_tokens=100,
        shared_prefix=None,
    ),
    "prefill-intensive-128k-for-slo-threshold": PerfWorkloadShape(
        conversations=320,
        turns=1,
        prompt_tokens=128000,
        output_tokens=100,
        shared_prefix=None,
    ),
    "chatbot-multiturn": PerfWorkloadShape(
        conversations=3500,
        turns=8,
        prompt_tokens=256,
        output_tokens=256,
        shared_prefix=SharedPrefixShape(prefix_tokens=2048, prefix_count=128),
    ),
    "agentic-code": PerfWorkloadShape(
        conversations=512,
        turns=48,
        prompt_tokens=2048,
        output_tokens=512,
        shared_prefix=SharedPrefixShape(prefix_tokens=4096, prefix_count=64),
    ),
    "agentic-code-long": PerfWorkloadShape(
        conversations=96,
        turns=19,
        prompt_tokens=10240,
        output_tokens=512,
        shared_prefix=SharedPrefixShape(prefix_tokens=32768, prefix_count=16),
    ),
}


@dataclass(frozen=True)
class PerfWorkloadBuildReport:
    """Rapport de construction d'un workload synthétique."""

    conversations_count: int
    turns_per_conversation: int
    distinct_shared_prefix_count: int
    output_path: Path
    output_sha256: str


def build_perf_workload_dataset(
    output_path: Path,
    workload_name: str,
    random_seed: int = 42,
    shape: PerfWorkloadShape | None = None,
) -> PerfWorkloadBuildReport:
    """Écrit le JSONL d'un workload synthétique et renvoie son rapport."""
    if shape is None:
        try:
            shape = PERF_WORKLOAD_SHAPES[workload_name]
        except KeyError as exc:
            raise ValueError(f"workload de performance inconnu : {workload_name}") from exc
    _validate_shape(shape)
    target = _target_path(Path(output_path))
    target.parent.mkdir(parents=True, exist_ok=True)

    prefix_texts = _shared_prefix_texts(shape, random_seed)
    temp = target.with_name(f"{target.name}.part")
    try:
        with temp.open("w", encoding="utf-8", newline="\n") as handle:
            for conversation_index in range(shape.conversations):
                row = _build_row(shape, conversation_index, prefix_texts, random_seed)
                handle.write(json.dumps(row, ensure_ascii=False) + "\n")
        os.replace(temp, target)
    finally:
        if temp.exists():
            temp.unlink()

    return PerfWorkloadBuildReport(
        conversations_count=shape.conversations,
        turns_per_conversation=shape.turns,
        distinct_shared_prefix_count=(
            shape.shared_prefix.prefix_count if shape.shared_prefix is not None else 0
        ),
        output_path=target,
        output_sha256=_file_sha256(target),
    )


def _target_path(path: Path) -> Path:
    if path.suffix:
        return path
    return path / "perf.jsonl"


def _validate_shape(shape: PerfWorkloadShape) -> None:
    if shape.conversations <= 0 or shape.turns <= 0:
        raise ValueError("conversations et tours doivent être positifs")
    if shape.prompt_tokens <= 0 or shape.output_tokens <= 0:
        raise ValueError("les comptes de jetons doivent être positifs")
    if shape.shared_prefix is not None:
        if shape.shared_prefix.prefix_tokens <= 0 or shape.shared_prefix.prefix_count <= 0:
            raise ValueError("un préfixe partagé doit être non vide")


def _shared_prefix_texts(shape: PerfWorkloadShape, random_seed: int) -> tuple[str, ...]:
    prefix = shape.shared_prefix
    if prefix is None:
        return ()
    return tuple(
        _text_with_tokens(
            _prompt_header(f"shared-prefix:{random_seed}:{index}"),
            prefix.prefix_tokens,
        )
        for index in range(prefix.prefix_count)
    )


def _build_row(
    shape: PerfWorkloadShape,
    conversation_index: int,
    prefix_texts: tuple[str, ...],
    random_seed: int,
) -> dict[str, object]:
    if prefix_texts:
        prefix = prefix_texts[conversation_index % len(prefix_texts)]
    else:
        prefix = ""
    row: dict[str, object] = {"prefix": prefix}
    for turn_index in range(shape.turns):
        header = _prompt_header(f"{random_seed}:{conversation_index}:{turn_index}")
        prompt = _text_with_tokens(header, shape.prompt_tokens)
        row[f"prompt_{turn_index}"] = prompt
        row[f"prompt_tokens_count_{turn_index}"] = count_tokens(prompt)
        row[f"output_tokens_count_{turn_index}"] = shape.output_tokens
    return row


def _text_with_tokens(header: str, token_count: int) -> str:
    header_tokens = count_tokens(header)
    body_tokens = max(0, token_count - header_tokens)
    body = " the" * body_tokens
    text = f"{header}{body}"
    actual = count_tokens(text)
    if actual == token_count:
        return text
    if actual < token_count:
        return f"{text}{' the' * (token_count - actual)}"
    trimmed = body_tokens - (actual - token_count)
    return f"{header}{' the' * max(0, trimmed)}"


def _prompt_header(key: str) -> str:
    """En-tête déterministe et unique par requête."""
    return f"[request {key}]\n"


def _corpus_offset(key: str, corpus_length: int) -> int:
    """Offset déterministe dans le corpus pour une clé de requête."""
    if corpus_length <= 0:
        raise ValueError("la longueur du corpus doit être positive")
    digest = hashlib.sha256(key.encode("utf-8")).digest()
    return int.from_bytes(digest[:8], "big") % corpus_length


def _file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()
