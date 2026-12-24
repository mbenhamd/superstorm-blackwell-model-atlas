"""Formes des workloads de performance synthétiques déclarés dans datasets.yml.

Les budgets GuideLLM (``max_seconds``, streams, etc.) restent dans le yml figé
par 017. Ce module ne décrit que la géométrie des conversations et produit un
JSONL reproductible à partir de la graine et du corpus cl100k de 010.
"""

from __future__ import annotations

import hashlib
import json
import os
import random
import zlib
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from apps.engine.domains.benchmarks.datasets_v3.tokenizer import load_cl100k_tokenizer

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
    "decode-intensive": PerfWorkloadShape(
        conversations=2000,
        turns=1,
        prompt_tokens=500,
        output_tokens=2500,
        shared_prefix=None,
    ),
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
        conversations=256,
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

    prefix_texts = _shared_prefix_texts(shape, random_seed, workload_name)
    temp = target.with_name(f"{target.name}.part")
    try:
        with temp.open("w", encoding="utf-8", newline="\n") as handle:
            for conversation_index in range(shape.conversations):
                row = _build_row(
                    shape, conversation_index, prefix_texts, random_seed, workload_name
                )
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


# Ordre et ponctuation font partie du contrat de reproduction des JSONL.
_WORDS = (
    "def return class import from async await yield if else "
    "elif for while try except raise with lambda None True "
    "False self cls super init parser config handler router client "
    "server request response session cache queue worker scheduler backend frontend "
    "module package library service adapter model schema buffer stream token "
    "vector index shard replica primary secondary cluster node gateway proxy "
    "retry timeout latency throughput bandwidth payload header footer metadata registry "
    "factory builder reader writer locker snapshot checkpoint rollback commit merge "
    "rebase branch trunk tag release deploy pipeline stage phase gate "
    "test fixture assert mock stub spy coverage benchmark profile trace "
    "span metric gauge counter histogram percentile average median quantile variance "
).split()


@lru_cache(maxsize=2)
def _corpus(seed: int) -> list[int]:
    rng = random.Random(seed + 1)
    lines = []
    size = 0
    while size < 240_000:
        words = (rng.choice(_WORDS) for _ in range(rng.randint(4, 12)))
        line = " ".join(words) + rng.choice((";", ".", " {", " (", ""))
        lines.append(line)
        size += len(line) + 1
    return load_cl100k_tokenizer().encode_ordinary("\n".join(lines))


def _text_with_tokens(header: str, key: str, target: int, seed: int) -> str:
    """Recompter après décodage, y compris à la jonction en-tête/corpus."""
    encoding = load_cl100k_tokenizer()
    corpus = _corpus(seed)
    offset = zlib.crc32(key.encode()) % len(corpus)
    head = encoding.encode_ordinary(header)
    size = max(target - len(head), 1)

    def window(start: int, count: int) -> list[int]:
        pos = start % len(corpus)
        if pos + count <= len(corpus):
            return corpus[pos : pos + count]
        return (corpus * (1 + (pos + count) // len(corpus)))[pos : pos + count]

    ids = head + window(offset, size)
    for _ in range(50):
        text = encoding.decode(ids)
        ids = encoding.encode_ordinary(text)
        if len(ids) == target:
            return text
        if len(ids) > target:
            ids = ids[:target]
        else:
            ids.extend(window(offset + size, target - len(ids)))
    raise ValueError(f"Impossible de produire {target} jetons pour {key}")


def _shared_prefix_texts(
    shape: PerfWorkloadShape, random_seed: int, workload_name: str
) -> tuple[str, ...]:
    prefix = shape.shared_prefix
    if prefix is None:
        return ()
    return tuple(
        _text_with_tokens(
            f"[{workload_name}] shared prefix {index}:\n",
            f"{workload_name}:prefix:{index}",
            prefix.prefix_tokens,
            random_seed,
        )
        for index in range(prefix.prefix_count)
    )


def _build_row(
    shape: PerfWorkloadShape,
    conversation_index: int,
    prefix_texts: tuple[str, ...],
    random_seed: int,
    workload_name: str,
) -> dict[str, object]:
    prefix = prefix_texts[conversation_index % len(prefix_texts)] if prefix_texts else ""
    row: dict[str, object] = {"prefix": prefix}
    for turn in range(shape.turns):
        row[f"prompt_{turn}"] = _text_with_tokens(
            f"[{workload_name}] conversation {conversation_index} turn {turn}:\n",
            f"{workload_name}:conversation:{conversation_index}:turn:{turn}",
            shape.prompt_tokens,
            random_seed,
        )
        row[f"prompt_tokens_count_{turn}"] = shape.prompt_tokens
        row[f"output_tokens_count_{turn}"] = shape.output_tokens
    return row


def _file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()
