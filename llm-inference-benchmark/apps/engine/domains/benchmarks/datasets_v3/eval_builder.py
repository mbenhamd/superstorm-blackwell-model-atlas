"""Constructeur du dataset d'évaluation agentic-code-long-v3-eval.

Le dataset est ancré sur DocFinQA : chaque conversation part d'un document
normalisé, le préfixe porte la règle de notation, et les tours posent des
questions avec des extraits de preuve déterministes. Aucun compte de jetons
de sortie n'est émis : le modèle répond en EOS naturel et le manifeste de
vérité terrain permet la notation par contenu de question.
"""

from __future__ import annotations

import hashlib
import json
import random
import re
from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from apps.engine.domains.benchmarks.datasets_v3.spec import (
    EVAL_BUCKET_UPPER_TOKENS,
    EVAL_EVIDENCE_TURN_TOKEN_RANGES,
    EVAL_MAX_DOC_TOKENS,
    EVAL_SYSTEM_PROMPT,
    EVAL_TURNS_PER_CONVERSATION,
    RepoClass,
)
from apps.engine.domains.benchmarks.datasets_v3.tokenizer import (
    count_tokens,
    load_cl100k_tokenizer,
)

__all__ = [
    "EVIDENCE_PROMPT_TEMPLATE",
    "EVAL_JSONL_FILE_NAME",
    "EVAL_MANIFEST_FILE_NAME",
    "BuiltConversation",
    "EvalBuildReport",
    "EvalConversationRecord",
    "EvalManifest",
    "EvalSourceRecord",
    "EvalTurnRecord",
    "build_eval_dataset",
]

EVAL_JSONL_FILE_NAME = "agentic_code_long_v3_eval.jsonl"
EVAL_MANIFEST_FILE_NAME = "agentic_code_long_v3_eval_manifest.json"
EVIDENCE_PROMPT_TEMPLATE = (
    "Question: {question}\n\nEvidence excerpt:\n{excerpt}\n\nAnswer with the final value only."
)
QUESTION_PROMPT_TEMPLATE = "Question: {question}\n\nAnswer with the final value only."

_NUMERIC_LITERAL_PATTERN = re.compile(r"(?<![\w.])-?\d+(?:\.\d+)?(?![\w.])")


class EvalSourceRecord(BaseModel):
    """Enregistrement DocFinQA, tel que publié (clés capitalisées)."""

    model_config = ConfigDict(populate_by_name=True, extra="ignore")

    context: str = Field(alias="Context")
    question: str = Field(alias="Question")
    program: str = Field(default="", alias="Program")
    answer: str = Field(default="", alias="Answer")


class EvalTurnRecord(BaseModel):
    """Un tour d'évaluation : question, réponse de référence et preuve."""

    model_config = ConfigDict(extra="forbid")

    turn: int
    question: str
    answer: str
    program: str = ""


class EvalConversationRecord(BaseModel):
    """Une conversation d'évaluation et sa classe de document."""

    model_config = ConfigDict(extra="forbid")

    conversation_index: int
    doc_tokens: int
    bucket: RepoClass
    turns: list[EvalTurnRecord]


class EvalManifest(BaseModel):
    """Manifeste de vérité terrain, joint par contenu de question."""

    model_config = ConfigDict(extra="forbid")

    source_sha256: str
    max_doc_tokens: int
    turns_per_conversation: int
    conversations: list[EvalConversationRecord]


@dataclass(frozen=True)
class BuiltConversation:
    """Conversation construite avant écriture : préfixe et invites exactes."""

    record: EvalConversationRecord
    prefix: str
    prompts: tuple[str, ...]
    prompt_token_counts: tuple[int, ...]
    excerpts: tuple[str, ...]


@dataclass(frozen=True)
class EvalBuildReport:
    """Rapport de construction du JSONL et de son manifeste."""

    conversations_count: int
    turns_per_conversation: int
    output_path: Path
    manifest_path: Path
    output_sha256: str
    manifest_sha256: str
    bucket_counts: dict[RepoClass, int]
    max_doc_tokens: int


def build_eval_dataset(
    source_path: Path,
    output_path: Path,
    manifest_path: Path | None = None,
    *,
    max_doc_tokens: int = EVAL_MAX_DOC_TOKENS,
) -> EvalBuildReport:
    """Construit le JSONL d'évaluation et le manifeste de vérité terrain."""
    source_path = Path(source_path)
    output_path = Path(output_path)
    if max_doc_tokens <= 0:
        raise ValueError("max_doc_tokens doit être positif")
    raw = source_path.read_bytes()
    source_sha256 = hashlib.sha256(raw).hexdigest()
    records = _load_source_records(raw)
    conversations = _build_conversations(records, max_doc_tokens=max_doc_tokens)
    if not conversations:
        raise ValueError("aucune conversation d'évaluation constructible")

    if manifest_path is None:
        manifest_path = output_path.with_name(EVAL_MANIFEST_FILE_NAME)
    manifest_path = Path(manifest_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.parent.mkdir(parents=True, exist_ok=True)

    _write_jsonl(output_path, conversations)
    manifest = EvalManifest(
        source_sha256=source_sha256,
        max_doc_tokens=max_doc_tokens,
        turns_per_conversation=EVAL_TURNS_PER_CONVERSATION,
        conversations=[conversation.record for conversation in conversations],
    )
    manifest_path.write_text(
        json.dumps(manifest.model_dump(mode="json"), ensure_ascii=False, indent=2, sort_keys=True)
        + "\n",
        encoding="utf-8",
    )

    bucket_counts: Counter[RepoClass] = Counter(
        conversation.record.bucket for conversation in conversations
    )
    return EvalBuildReport(
        conversations_count=len(conversations),
        turns_per_conversation=EVAL_TURNS_PER_CONVERSATION,
        output_path=output_path,
        manifest_path=manifest_path,
        output_sha256=_file_sha256(output_path),
        manifest_sha256=_file_sha256(manifest_path),
        bucket_counts=dict(bucket_counts),
        max_doc_tokens=max_doc_tokens,
    )


def _load_source_records(raw: bytes) -> list[EvalSourceRecord]:
    payload = json.loads(raw.decode("utf-8"))
    if isinstance(payload, dict):
        payload = payload.get("data") or payload.get("records") or []
    if not isinstance(payload, list):
        raise ValueError("la source DocFinQA doit être une liste d'enregistrements")
    records: list[EvalSourceRecord] = []
    for item in payload:
        if not isinstance(item, dict):
            raise ValueError("enregistrement DocFinQA invalide")
        records.append(EvalSourceRecord.model_validate(item))
    return records


def _build_conversations(
    records: Sequence[EvalSourceRecord],
    *,
    max_doc_tokens: int = EVAL_MAX_DOC_TOKENS,
) -> list[BuiltConversation]:
    grouped: dict[str, list[EvalSourceRecord]] = {}
    for record in records:
        normalized = _normalize_document(record.context)
        if not normalized:
            continue
        grouped.setdefault(normalized, []).append(record)

    conversations: list[BuiltConversation] = []
    seen_questions: set[str] = set()
    for document, document_records in sorted(grouped.items()):
        doc_tokens = count_tokens(document)
        if doc_tokens <= 0 or doc_tokens > max_doc_tokens:
            continue
        questions = _deduplicate_questions(document_records, exclude=seen_questions)
        if len(questions) < EVAL_TURNS_PER_CONVERSATION:
            continue
        selected = _claim_shipped_questions(questions[:EVAL_TURNS_PER_CONVERSATION])
        if len(selected) < EVAL_TURNS_PER_CONVERSATION:
            continue
        for source in selected:
            seen_questions.add(_question_key(source.question))
        conversation_index = len(conversations)
        bucket = _bucket_for_doc_tokens(doc_tokens)
        prefix = _build_prefix(document)
        prompts: list[str] = []
        counts: list[int] = []
        excerpts: list[str] = []
        turns: list[EvalTurnRecord] = []
        for turn_index, source in enumerate(selected):
            prompt, excerpt = _build_turn_prompt(
                source,
                document=document,
                conversation_index=conversation_index,
                turn_index=turn_index,
            )
            prompts.append(prompt)
            counts.append(count_tokens(prompt))
            excerpts.append(excerpt)
            turns.append(
                EvalTurnRecord(
                    turn=turn_index,
                    question=source.question,
                    answer=source.answer,
                    program=source.program,
                )
            )
        conversations.append(
            BuiltConversation(
                record=EvalConversationRecord(
                    conversation_index=conversation_index,
                    doc_tokens=doc_tokens,
                    bucket=bucket,
                    turns=turns,
                ),
                prefix=prefix,
                prompts=tuple(prompts),
                prompt_token_counts=tuple(counts),
                excerpts=tuple(excerpts),
            )
        )
    return conversations


def _build_prefix(document: str) -> str:
    return f"{EVAL_SYSTEM_PROMPT}\n\nDocument:\n{document}"


def _build_turn_prompt(
    record: EvalSourceRecord,
    *,
    document: str,
    conversation_index: int,
    turn_index: int,
) -> tuple[str, str]:
    if turn_index == 0:
        return QUESTION_PROMPT_TEMPLATE.format(question=record.question), ""
    excerpt = _evidence_excerpt(
        document,
        answer=record.answer,
        program=record.program,
        key=f"{conversation_index}:{turn_index}:{record.question}",
        turn_index=turn_index,
    )
    return (
        EVIDENCE_PROMPT_TEMPLATE.format(question=record.question, excerpt=excerpt),
        excerpt,
    )


def _evidence_excerpt(
    document: str,
    *,
    answer: str,
    program: str,
    key: str,
    turn_index: int,
) -> str:
    lower, upper = EVAL_EVIDENCE_TURN_TOKEN_RANGES.get(turn_index, (0, 0))
    tokenizer = load_cl100k_tokenizer()
    token_ids = tokenizer.encode(document)
    if not token_ids:
        return ""
    upper = min(max(1, upper or lower), len(token_ids))
    lower = min(max(1, lower or upper), upper)
    generator = random.Random(_seed_of(key))
    window = generator.randint(lower, upper)
    offset = generator.randint(0, max(0, len(token_ids) - window))
    for _ in range(32):
        excerpt = tokenizer.decode(token_ids[offset : offset + window])
        if not _excerpt_is_distractor(excerpt, answer, program):
            return excerpt
        offset = (offset + window) % max(1, len(token_ids) - window + 1)
    return tokenizer.decode(token_ids[:window])


def _excerpt_is_distractor(excerpt: str, answer: str, program: str = "") -> bool:
    literals = set(_program_numeric_literals(answer)) | set(_program_numeric_literals(program))
    return bool(program_literals_in_text(excerpt, literals))


def _program_numeric_literals(program: str) -> tuple[str, ...]:
    return tuple(dict.fromkeys(_NUMERIC_LITERAL_PATTERN.findall(program)))


def program_literals_in_text(text: str, literals: Iterable[str]) -> tuple[str, ...]:
    found: list[str] = []
    for literal in literals:
        if literal and re.search(rf"(?<![\w.]){re.escape(literal)}(?![\w.])", text):
            found.append(literal)
    return tuple(found)


def _question_key(text: str) -> str:
    """Clé de déduplication normalisée d'une question."""
    return " ".join(text.split()).casefold()


def _deduplicate_questions(
    records: Sequence[EvalSourceRecord],
    *,
    exclude: Iterable[str] = (),
) -> list[EvalSourceRecord]:
    excluded = {_question_key(item) for item in exclude}
    seen: set[str] = set()
    unique: list[EvalSourceRecord] = []
    for record in records:
        key = _question_key(record.question)
        if not key or key in excluded or key in seen:
            continue
        seen.add(key)
        unique.append(record)
    return unique


def _claim_shipped_questions(
    records: Sequence[EvalSourceRecord],
) -> list[EvalSourceRecord]:
    """Vérifie que chaque question retenue est bien portée par un tour."""
    shipped: list[EvalSourceRecord] = []
    for record in records:
        question = " ".join(record.question.split())
        if question:
            shipped.append(record)
    return shipped


def _normalize_document(document: str) -> str:
    return " ".join(document.split())


def _bucket_for_doc_tokens(doc_tokens: int) -> RepoClass:
    if doc_tokens <= EVAL_BUCKET_UPPER_TOKENS[RepoClass.SMALL]:
        return RepoClass.SMALL
    if doc_tokens <= EVAL_BUCKET_UPPER_TOKENS[RepoClass.MEDIUM]:
        return RepoClass.MEDIUM
    return RepoClass.LARGE


def _write_jsonl(path: Path, conversations: Sequence[BuiltConversation]) -> None:
    with path.open("w", encoding="utf-8", newline="\n") as handle:
        for conversation in conversations:
            row: dict[str, Any] = {"prefix": conversation.prefix}
            for turn_index, prompt in enumerate(conversation.prompts):
                row[f"prompt_{turn_index}"] = prompt
                row[f"prompt_tokens_count_{turn_index}"] = conversation.prompt_token_counts[
                    turn_index
                ]
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")


def _file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _seed_of(value: str) -> int:
    return int.from_bytes(hashlib.sha256(value.encode("utf-8")).digest()[:8], "big")
