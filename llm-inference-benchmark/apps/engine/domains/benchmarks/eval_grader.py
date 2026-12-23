"""Notation déterministe d'un run d'évaluation agentic-code-long-v3-eval.

Le run est un dossier local : ``benchmarks.json`` porte les requêtes
GuideLLM et le manifeste de vérité terrain porte les questions, réponses de
référence et classes de document. La jointure se fait d'abord par contenu du
dernier message utilisateur, puis par conversation et index de tour lorsque
les arguments de requête ont été écartés par l'échantillonnage ou par une
chaîne de dispatch. Le résultat est réécrit dans le dossier sous
``eval_scores.yml`` ; aucun objet de score ne traverse la CLI.
"""

from __future__ import annotations

import json
import math
import re
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path
from typing import Any
from uuid import uuid4

import yaml
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from apps.engine.domains.benchmarks.datasets_v3.eval_builder import (
    EVAL_MANIFEST_FILE_NAME,
    EvalManifest,
    EvalTurnRecord,
)

__all__ = [
    "EVAL_SCORES_FILE_NAME",
    "EvalBucketScore",
    "EvalQuestionScore",
    "EvalScores",
    "GradingError",
    "answers_match",
    "assert_eval_context_fits",
    "grade_eval_run",
    "load_eval_scores",
    "normalize_answer",
    "wilson_interval",
]

EVAL_SCORES_FILE_NAME = "eval_scores.yml"
_BENCHMARKS_FILE_NAME = "benchmarks.json"
_Z_95 = 1.959963984540054
_NUMERIC_PATTERN = re.compile(r"[-+]?(?:\d[\d,]*(?:\.\d+)?|\.\d+)(?:[eE][-+]?\d+)?")
_QUESTION_PATTERN = re.compile(r"Question:\s*(.*?)(?:\n\s*\n|$)", re.DOTALL)


class GradingError(ValueError):
    """Le run ne peut pas être noté sans ambiguïté."""


class EvalQuestionScore(BaseModel):
    """Score d'une question d'évaluation."""

    model_config = ConfigDict(extra="forbid")

    conversation_index: int
    turn: int
    bucket: str
    question: str
    expected: str
    response: str = ""
    correct: bool

    @property
    def answer(self) -> str:
        """Réponse de référence, nom historique du contrat."""
        return self.expected

    @property
    def prediction(self) -> str:
        """Réponse produite par le SUT."""
        return self.response

    @property
    def ground_truth(self) -> str:
        """Réponse de référence, alias explicite."""
        return self.expected

    @property
    def is_correct(self) -> bool:
        """Alias booléen de ``correct``."""
        return self.correct


class EvalBucketScore(BaseModel):
    """Agrégat Wilson d'une classe de document."""

    model_config = ConfigDict(extra="forbid")

    bucket: str
    correct: int
    total: int
    accuracy: float
    wilson_low: float
    wilson_high: float

    @model_validator(mode="after")
    def _check_counts(self) -> EvalBucketScore:
        """Refuse un agrégat de classe incohérent."""
        if self.total < 0 or self.correct < 0 or self.correct > self.total:
            raise ValueError("correct doit être dans [0, total]")
        return self

    @property
    def name(self) -> str:
        """Nom de la classe de document."""
        return self.bucket

    @property
    def low(self) -> float:
        """Borne basse de l'intervalle de Wilson."""
        return self.wilson_low

    @property
    def high(self) -> float:
        """Borne haute de l'intervalle de Wilson."""
        return self.wilson_high

    @property
    def interval(self) -> tuple[float, float]:
        """Intervalle de Wilson de la classe."""
        return (self.wilson_low, self.wilson_high)

    def compact_summary(self) -> dict[str, Any]:
        """Résumé plat destiné aux métriques persistées."""
        return {
            "bucket": self.bucket,
            "correct": self.correct,
            "total": self.total,
            "accuracy": self.accuracy,
            "wilson_low": self.wilson_low,
            "wilson_high": self.wilson_high,
        }


class EvalScores(BaseModel):
    """Scores complets d'un run d'évaluation, écrits puis relus du dossier."""

    model_config = ConfigDict(extra="forbid")

    correct: int
    total: int
    accuracy: float
    wilson_low: float
    wilson_high: float
    request_regime: str = "chat"
    questions: list[EvalQuestionScore] = Field(default_factory=list)
    buckets: list[EvalBucketScore] = Field(default_factory=list)

    @model_validator(mode="after")
    def _check_counts(self) -> EvalScores:
        """Refuse un total incohérent avec le nombre de bonnes réponses."""
        if self.total < 0 or self.correct < 0 or self.correct > self.total:
            raise ValueError("correct doit être dans [0, total]")
        return self

    @property
    def total_questions(self) -> int:
        """Nombre total de questions notées."""
        return self.total

    @property
    def correct_answers(self) -> int:
        """Nombre de réponses correctes."""
        return self.correct

    @property
    def interval(self) -> tuple[float, float]:
        """Intervalle de Wilson global."""
        return (self.wilson_low, self.wilson_high)

    @property
    def wilson_interval(self) -> tuple[float, float]:
        """Alias explicite de l'intervalle de Wilson global."""
        return self.interval

    def compact_summary(self) -> dict[str, Any]:
        """Résumé compact pour ``raw_results`` sans recopier les réponses."""
        return {
            "request_regime": self.request_regime,
            "correct": self.correct,
            "total": self.total,
            "accuracy": self.accuracy,
            "wilson_low": self.wilson_low,
            "wilson_high": self.wilson_high,
            "buckets": [bucket.compact_summary() for bucket in self.buckets],
        }


def _normalize_separators(text: str) -> str:
    """Distingue séparateur de milliers et virgule décimale."""
    if "," not in text:
        return text
    if "." in text:
        return text.replace(",", "")
    if re.fullmatch(r"[-+]?\d{1,3}(?:,\d{3})+", text.strip()):
        return text.replace(",", "")
    if re.fullmatch(r"[-+]?\d+,\d{1,2}", text.strip()):
        return text.replace(",", ".")
    return text.replace(",", "")


def normalize_answer(value: object, decimals: int | None = None) -> str:
    """Normalise une réponse : devise, séparateurs, espaces et casse.

    Un jeton numérique est extrait en priorité, ce qui tolère une phrase
    d'explication autour de la valeur. ``decimals`` quantifie le jeton quand
    l'appelant veut une comparaison à précision fixe.
    """
    if value is None:
        return ""
    if decimals is not None and (
        isinstance(decimals, bool) or not isinstance(decimals, int) or decimals < 0
    ):
        raise ValueError("decimals doit être un entier positif ou nul")
    text = str(value).strip()
    if not text:
        return ""
    text = text.replace("\u2212", "-").replace("\u2013", "-").replace("\u00a0", " ")
    text = re.sub(r"(?<=\d) (?=\d)", "", text)
    text = re.sub(r"[$€£¥%]", "", text).strip()
    match = _NUMERIC_PATTERN.search(text)
    if match:
        token = _normalize_separators(match.group(0))
        if decimals is not None:
            try:
                quantum = Decimal(1).scaleb(-decimals)
                quantized = Decimal(token).quantize(quantum, rounding=ROUND_HALF_UP)
                return f"{quantized:.{decimals}f}"
            except (InvalidOperation, ValueError):
                return token
        return token
    return " ".join(text.strip(" .,;:!?").casefold().split())


def _decimals(value: str) -> int:
    """Nombre de chiffres après le point d'un jeton normalisé."""
    if "." not in value:
        return 0
    return len(value.rsplit(".", 1)[1])


def _gt_decimals(ground_truth: object) -> int:
    """Nombre de décimales de la vérité terrain."""
    return _decimals(normalize_answer(ground_truth))


def answers_match(prediction: object, ground_truth: object) -> bool:
    """Compare deux réponses à valeur numérique et précision égales.

    Une réponse vide ne peut jamais être correcte, même si la vérité terrain
    est vide : une absence de sortie n'est pas une réponse.
    """
    predicted = normalize_answer(prediction)
    expected = normalize_answer(ground_truth)
    if not predicted or not expected:
        return False
    if predicted == expected:
        return True
    try:
        if Decimal(predicted) != Decimal(expected):
            return False
    except (InvalidOperation, ValueError):
        return False
    return _decimals(predicted) == _gt_decimals(ground_truth)


def wilson_interval(correct: int, total: int) -> tuple[float, float]:
    """Intervalle de Wilson à 95 %, bornes dans ``[0, 1]``.

    Le cas ``total == 0`` renvoie l'intervalle non informatif ``(0, 1)`` :
    aucune observation ne justifie une certitude.
    """
    if (
        isinstance(correct, bool)
        or isinstance(total, bool)
        or not isinstance(correct, int)
        or not isinstance(total, int)
    ):
        raise ValueError("correct et total doivent être des entiers")
    if total <= 0:
        return (0.0, 1.0)
    if correct < 0 or correct > total:
        raise ValueError(f"correct={correct} hors de [0, {total}]")
    proportion = correct / total
    denominator = 1.0 + _Z_95 * _Z_95 / total
    center = (proportion + _Z_95 * _Z_95 / (2.0 * total)) / denominator
    margin = (
        _Z_95
        * math.sqrt(proportion * (1.0 - proportion) / total + _Z_95 * _Z_95 / (4.0 * total * total))
        / denominator
    )
    return (max(0.0, center - margin), min(1.0, center + margin))


def _field(value: Any, name: str, default: Any = None) -> Any:
    """Lit un champ sur un modèle pydantic ou un mapping JSON."""
    if isinstance(value, Mapping):
        return value.get(name, default)
    return getattr(value, name, default)


def _normalize_regime(request_regime: object) -> str:
    """Ramène le régime de requête à ``chat`` ou ``completion``."""
    text = str(request_regime or "chat").strip().lower()
    if "completion" in text and "chat" not in text:
        return "completion"
    if "natural" in text or text in {"eos", "natural_eos"}:
        return "natural_eos"
    if "chat" in text or text == "":
        return "chat"
    raise GradingError(f"request_regime inconnu : {request_regime!r}")


def _content_text(content: object) -> str:
    """Aplatit un contenu chat texte ou multimodal en chaîne."""
    if content is None:
        return ""
    if isinstance(content, str):
        return content
    if isinstance(content, Mapping):
        for key in ("text", "content", "value"):
            if key in content:
                return _content_text(content[key])
        return ""
    if isinstance(content, Sequence) and not isinstance(content, (bytes, bytearray)):
        return "\n".join(part for item in content if (part := _content_text(item)))
    return str(content)


def _content_from_arguments(arguments: Any, request_regime: str) -> str:
    """Extrait le dernier message utilisateur ou le prompt de complétion."""
    body = _field(arguments, "body", arguments)
    if not isinstance(body, Mapping):
        return ""
    if request_regime == "completion":
        for key in ("prompt", "input", "content"):
            value = body.get(key)
            if value is not None:
                return _content_text(value)
        return ""
    messages = body.get("messages")
    if not isinstance(messages, Sequence) or isinstance(messages, (str, bytes)):
        return _content_text(body.get("content"))
    for message in reversed(messages):
        if not isinstance(message, Mapping):
            continue
        if str(message.get("role", "")).casefold() != "user":
            continue
        return _content_text(message.get("content"))
    return ""


def _parse_request_arguments(stats: Any) -> Any:
    """Décode ``request_args`` sans masquer une corruption de rétention."""
    raw = _field(stats, "request_args")
    if raw is None or raw == "":
        return None
    if isinstance(raw, Mapping):
        return raw
    if not isinstance(raw, str):
        return None
    try:
        return json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return None


def _request_content(stats: Any, request_regime: str) -> str:
    """Contenu du dernier tour enregistré pour une requête."""
    arguments = _parse_request_arguments(stats)
    if arguments is None:
        return ""
    return _content_from_arguments(arguments, request_regime)


def _asked_text(content: str) -> str:
    """Isole le texte après ``Question:`` quand l'invite le porte."""
    match = _QUESTION_PATTERN.search(content)
    if match:
        return " ".join(match.group(1).split())
    return " ".join(content.split())


def _longest_suffix_question(content: str, questions: Sequence[Any]) -> Any | None:
    """Question la plus longue dont le texte termine le contenu normalisé."""
    text = " ".join(content.split())
    best: Any | None = None
    best_length = -1
    for question in questions:
        text_value = (
            str(_field(question, "question", "")) if not isinstance(question, str) else question
        )
        candidate = " ".join(text_value.split())
        if candidate and text.endswith(candidate) and len(candidate) > best_length:
            best = question
            best_length = len(candidate)
    return best


def _question_matches(
    content: str,
    candidates: Sequence[tuple[int, int, EvalTurnRecord]],
) -> tuple[int, int, EvalTurnRecord] | None:
    """Trouve la question la plus longue citée par le contenu d'une requête."""
    asked = _asked_text(content)
    if not asked:
        return None
    exact = [item for item in candidates if " ".join(item[2].question.split()) == asked]
    if exact:
        return exact[0]
    suffix = _longest_suffix_question(asked, [item[2] for item in candidates])
    if suffix is not None:
        for item in candidates:
            if item[2] is suffix:
                return item
    matches = []
    for item in candidates:
        question = " ".join(item[2].question.split())
        if not question:
            continue
        if question in asked:
            matches.append(item)
    if not matches:
        return None
    return max(matches, key=lambda item: len(item[2].question))


def _question_by_conversation_turn(
    manifest: EvalManifest | Sequence[Any],
    conversation_index: int,
    turn: int,
) -> EvalTurnRecord | None:
    """Retrouve la question d'une conversation et d'un index de tour."""
    conversations = manifest.conversations if isinstance(manifest, EvalManifest) else manifest
    wanted = _field(conversation_index, "conversation_index", conversation_index)
    for conversation in conversations:
        if int(_field(conversation, "conversation_index", -1)) != int(wanted):
            continue
        for question in _field(conversation, "turns", []) or []:
            if int(_field(question, "turn", -1)) == int(turn):
                return question
    return None


@dataclass(frozen=True)
class _JoinedQuestion:
    """Question du manifeste associée à la requête qui y a répondu."""

    conversation_index: int
    turn: int
    question: EvalTurnRecord
    request: Any


class _ContentJoin:
    """Jointure par contenu entre les requêtes d'un run et le manifeste.

    L'ordre des deux premiers arguments est toléré dans les deux sens pour
    rester compatible avec les appels historiques ``(manifest, requests)`` et
    ``(requests, manifest)``.
    """

    def __init__(
        self,
        first: Any = None,
        second: Any = None,
        request_regime: str = "chat",
    ) -> None:
        if isinstance(first, EvalManifest):
            self.manifest: EvalManifest | None = first
            self.requests: list[Any] = list(second or [])
        else:
            self.requests = list(first or [])
            self.manifest = second if isinstance(second, EvalManifest) else None
        self.request_regime = _normalize_regime(request_regime)
        self.joined: list[_JoinedQuestion] = []

    @property
    def questions(self) -> list[_JoinedQuestion]:
        """Résultat de la jointure, alias de ``joined``."""
        return self.joined

    def join(self) -> list[_JoinedQuestion]:
        """Exécute la jointure et mémorise son résultat."""
        if self.manifest is None:
            raise GradingError("_ContentJoin exige un EvalManifest")
        self.joined = _join_questions_by_content(self.requests, self.manifest, self.request_regime)
        return self.joined


def _joined_question_record(
    question: EvalTurnRecord,
    request: Any,
    conversation_index: int = 0,
    turn: int | None = None,
) -> _JoinedQuestion:
    """Construit l'enregistrement de jointure d'une question."""
    if not isinstance(question, EvalTurnRecord) and isinstance(request, EvalTurnRecord):
        question, request = request, question
    question_turn = _field(question, "turn")
    return _JoinedQuestion(
        conversation_index=int(conversation_index),
        turn=int(turn if turn is not None else question_turn),
        question=question,
        request=request,
    )


def _all_questions(
    manifest: EvalManifest | Sequence[Any],
) -> list[tuple[int, int, EvalTurnRecord]]:
    """Liste ordonnée des questions du manifeste."""
    conversations = manifest.conversations if isinstance(manifest, EvalManifest) else manifest
    questions: list[tuple[int, int, EvalTurnRecord]] = []
    for conversation in conversations:
        conversation_index = int(_field(conversation, "conversation_index", -1))
        for question in _field(conversation, "turns", []) or []:
            questions.append((conversation_index, int(_field(question, "turn", -1)), question))
    return questions


def _requests_of(benchmark: Any) -> list[Any]:
    """Toutes les requêtes d'un benchmark, quel que soit leur statut."""
    requests = _field(benchmark, "requests")
    if requests is None:
        return []
    if isinstance(requests, Mapping) or not isinstance(requests, Sequence):
        collected: list[Any] = []
        for status in ("successful", "errored", "incomplete"):
            value = (
                requests.get(status) if isinstance(requests, Mapping) else _field(requests, status)
            )
            if isinstance(value, Sequence) and not isinstance(value, (str, bytes)):
                collected.extend(value)
        if collected:
            return collected
    if isinstance(requests, Sequence) and not isinstance(requests, (str, bytes)):
        return list(requests)
    return []


def _request_identity(stats: Any) -> tuple[str, int] | None:
    """Identité GuideLLM d'une requête : conversation et index de tour."""
    info = _field(stats, "info")
    conversation_id = _field(info, "conversation_id")
    turn = _field(info, "turn_index")
    if conversation_id is None or not isinstance(turn, int) or isinstance(turn, bool):
        return None
    return (str(conversation_id), int(turn))


def _request_status_priority(stats: Any) -> int:
    """Préfère une réponse réussie à une tentative errored ou incomplète."""
    info = _field(stats, "info")
    status = str(_field(info, "status", "") or "").casefold()
    if "error" in status or "fail" in status:
        return 2
    if "incomplete" in status:
        return 1
    return 0


def _dedupe_requests(requests: Sequence[Any]) -> list[Any]:
    """Déduplique les tentatives d'une même conversation et d'un même tour."""
    ordered: list[Any] = []
    positions: dict[tuple[str, int], int] = {}
    for stats in requests:
        identity = _request_identity(stats)
        if identity is None:
            ordered.append(stats)
            continue
        position = positions.get(identity)
        if position is None:
            positions[identity] = len(ordered)
            ordered.append(stats)
        elif _request_status_priority(stats) < _request_status_priority(ordered[position]):
            ordered[position] = stats
    return ordered


def _benchmarks_of(report: Any) -> list[Any]:
    """Liste des benchmarks d'un rapport JSON ou pydantic."""
    benchmarks = _field(report, "benchmarks")
    if not isinstance(benchmarks, Sequence) or isinstance(benchmarks, (str, bytes)):
        raise GradingError("benchmarks.json ne porte pas de liste benchmarks")
    return list(benchmarks)


def _assert_request_count_matches_questions(
    report: Any,
    manifest: EvalManifest,
    request_regime: str = "chat",
) -> Any:
    """Choisit l'unique niveau complet et vérifie une requête par question."""
    expected = len(_all_questions(manifest))
    if isinstance(report, Sequence) and not isinstance(report, (str, bytes, Mapping)):
        requests = _dedupe_requests(list(report))
        if len(requests) != expected:
            raise GradingError(
                f"nombre de requêtes incohérent : attendu {expected} questions, "
                f"reçu {len(requests)} requêtes ; vérifier metrics.sample_size"
            )
        return requests
    benchmarks = _benchmarks_of(report)
    if not benchmarks:
        if expected == 0:
            return []
        raise GradingError("benchmarks.json ne contient aucun benchmark")
    matching = [
        benchmark
        for benchmark in benchmarks
        if len(_dedupe_requests(_requests_of(benchmark))) == expected
    ]
    if len(benchmarks) == 1:
        chosen = benchmarks[0]
    elif len(matching) == 1:
        chosen = matching[0]
    else:
        counts = [len(_requests_of(benchmark)) for benchmark in benchmarks]
        raise GradingError(
            "un run d'évaluation doit contenir un seul niveau complet ; "
            f"attendu {expected} requêtes, reçu {counts} ; vérifier "
            "metrics.sample_size"
        )
    actual = len(_dedupe_requests(_requests_of(chosen)))
    if actual != expected:
        raise GradingError(
            f"nombre de requêtes incohérent : attendu {expected} questions, "
            f"reçu {actual} requêtes ; vérifier metrics.sample_size "
            "(GuideLLM doit conserver request_args et output pour chaque requête)"
        )
    return chosen


def _assert_retention_kept_request_args(
    requests: Sequence[Any],
    request_regime: str = "chat",
) -> None:
    """Vérifie que chaque requête a conservé ses arguments et son contenu."""
    if not isinstance(requests, Sequence) or isinstance(requests, (str, bytes)):
        requests = _dedupe_requests(_requests_of(requests))
    for index, stats in enumerate(requests):
        arguments = _parse_request_arguments(stats)
        if arguments is None:
            raise GradingError(
                f"request_args absent pour la requête {index} ; "
                "metrics.sample_size a écarté les arguments ou le patch de "
                "rétention 020/021 ne les a pas conservés"
            )
        if not _content_from_arguments(arguments, request_regime):
            raise GradingError(f"request_args sans contenu utilisateur pour la requête {index}")


def _request_sort_key(stats: Any) -> tuple[int, str]:
    """Ordre stable des requêtes d'une conversation."""
    info = _field(stats, "info")
    turn = _field(info, "turn_index")
    request_id = str(_field(info, "request_id", "") or _field(stats, "request_id", ""))
    turn_index = int(turn) if isinstance(turn, int) and not isinstance(turn, bool) else 10**9
    return (turn_index, request_id)


def _group_requests(requests: Sequence[Any]) -> list[list[Any]]:
    """Groupe les requêtes par conversation GuideLLM, ordre de première vue."""
    groups: dict[str, list[Any]] = defaultdict(list)
    for index, stats in enumerate(requests):
        info = _field(stats, "info")
        conversation_id = _field(info, "conversation_id")
        key = str(conversation_id) if conversation_id else f"__request_{index}"
        groups[key].append(stats)
    return [sorted(group, key=_request_sort_key) for group in groups.values()]


def _join_questions_by_content(
    requests: Sequence[Any],
    manifest: EvalManifest,
    request_regime: str = "chat",
) -> list[_JoinedQuestion]:
    """Joint les questions aux requêtes par contenu, puis par tour."""
    candidates = _all_questions(manifest)
    assigned: dict[tuple[int, int], _JoinedQuestion] = {}
    used_requests: set[int] = set()
    group_conversation: dict[int, int] = {}
    groups = _group_requests(requests)
    for group_index, group in enumerate(groups):
        for stats in group:
            if id(stats) in used_requests:
                continue
            content = _request_content(stats, request_regime)
            if not content:
                continue
            available = [item for item in candidates if (item[0], item[1]) not in assigned]
            match = _question_matches(content, available)
            if match is None:
                continue
            conversation_index, turn, question = match
            assigned[(conversation_index, turn)] = _joined_question_record(
                question, stats, conversation_index, turn
            )
            used_requests.add(id(stats))
            group_conversation.setdefault(group_index, conversation_index)
    used_conversations = set(group_conversation.values())
    for group_index, group in enumerate(groups):
        conversation_index = group_conversation.get(group_index)
        if conversation_index is None:
            # Le repli par tour n'est légitime que si le groupe n'a aucun
            # contenu permettant d'établir son identité. Un contenu présent
            # mais non joint est un conflit, pas une question argless.
            if any(_request_content(stats, request_regime) for stats in group):
                continue
            conversation_index = next(
                (
                    conversation.conversation_index
                    for conversation in manifest.conversations
                    if conversation.conversation_index not in used_conversations
                ),
                manifest.conversations[
                    group_index % len(manifest.conversations)
                ].conversation_index,
            )
            group_conversation[group_index] = conversation_index
            used_conversations.add(conversation_index)
        for stats in group:
            if id(stats) in used_requests:
                continue
            if _request_content(stats, request_regime):
                # Le contenu n'a pas trouvé de question : ne pas le rattacher
                # au tour d'une autre question de la même conversation.
                continue
            info = _field(stats, "info")
            turn = _field(info, "turn_index")
            turn_index = int(turn) if isinstance(turn, int) and not isinstance(turn, bool) else -1
            if (conversation_index, turn_index) in assigned:
                continue
            question = _question_by_conversation_turn(manifest, conversation_index, turn_index)
            if question is None or (conversation_index, question.turn) in assigned:
                question = next(
                    (
                        candidate
                        for candidate in candidates
                        if candidate[0] == conversation_index
                        and (candidate[0], candidate[1]) not in assigned
                    ),
                    None,
                )
                if question is None:
                    continue
                conversation_index, turn_index, question = question
            assigned[(conversation_index, turn_index)] = _joined_question_record(
                question, stats, conversation_index, turn_index
            )
            used_requests.add(id(stats))
    return sorted(
        assigned.values(),
        key=lambda item: (item.conversation_index, item.turn),
    )


def _join_argless_questions(
    joined: Sequence[_JoinedQuestion],
    requests: Sequence[Any],
    manifest: EvalManifest,
    request_regime: str = "chat",
) -> list[_JoinedQuestion]:
    """Complète les requêtes sans contenu par leur conversation et leur tour."""
    by_key = {(item.conversation_index, item.turn): item for item in joined}
    for item in _join_questions_by_content(requests, manifest, request_regime):
        by_key.setdefault((item.conversation_index, item.turn), item)
    return sorted(by_key.values(), key=lambda item: (item.conversation_index, item.turn))


def _derive_argless_questions(
    requests: Sequence[Any],
    manifest: EvalManifest,
    request_regime: str = "chat",
) -> list[_JoinedQuestion]:
    """Questions dérivées pour les seules requêtes sans contenu enregistré."""
    argless = [
        stats
        for stats in requests
        if not _request_content(stats, _normalize_regime(request_regime))
    ]
    if not argless:
        return []
    argless_ids = {id(stats) for stats in argless}
    return [
        item
        for item in _join_questions_by_content(requests, manifest, request_regime)
        if id(item.request) in argless_ids
    ]


def _derive_dispatch_chain_successors(
    joined: Sequence[_JoinedQuestion],
    manifest: EvalManifest,
    conversation_index: int,
) -> list[_JoinedQuestion]:
    """Complète une chaîne de dispatch par les tours suivants du manifeste."""
    present = {item.turn for item in joined if item.conversation_index == conversation_index}
    conversation = next(
        (
            item
            for item in manifest.conversations
            if int(_field(item, "conversation_index", -1)) == int(conversation_index)
        ),
        None,
    )
    if conversation is None:
        return list(joined)
    successors = list(joined)
    for question in _field(conversation, "turns", []) or []:
        question_turn = int(_field(question, "turn", -1))
        if question_turn in present:
            continue
        successors.append(
            _joined_question_record(question, None, conversation_index, question_turn)
        )
    return successors


def _assert_every_question_joined(
    joined: Sequence[_JoinedQuestion],
    manifest: EvalManifest,
) -> None:
    """Refuse une jointure partielle ou dupliquée."""
    expected = {(index, turn) for index, turn, _ in _all_questions(manifest)}
    actual = {(item.conversation_index, item.turn) for item in joined}
    if len(actual) != len(joined):
        raise GradingError("une question a été jointe plusieurs fois")
    missing = sorted(expected - actual)
    extra = sorted(actual - expected)
    if missing or extra:
        raise GradingError(
            f"jointure incomplète : {len(missing)} question(s) manquante(s) "
            f"{missing[:5]}, {len(extra)} hors manifeste {extra[:5]}"
        )


def _score_questions(
    joined: Sequence[_JoinedQuestion],
    request_regime: str = "chat",
    manifest: EvalManifest | None = None,
) -> list[EvalQuestionScore]:
    """Note chaque question jointe, une sortie absente étant incorrecte."""
    del request_regime
    scores: list[EvalQuestionScore] = []
    for item in joined:
        output = _field(item.request, "output")
        response = "" if output is None else str(output).strip()
        expected = _field(item.question, "answer", "")
        scores.append(
            EvalQuestionScore(
                conversation_index=item.conversation_index,
                turn=item.turn,
                bucket=(
                    _bucket_of(manifest, item.conversation_index) if manifest is not None else ""
                ),
                question=str(_field(item.question, "question", "")),
                expected=expected,
                response=response,
                correct=answers_match(response, expected),
            )
        )
    return scores


def _bucket_of(manifest: EvalManifest, conversation_index: int) -> str:
    """Classe de document d'une conversation."""
    conversations = manifest.conversations if isinstance(manifest, EvalManifest) else manifest
    for conversation in conversations:
        if int(_field(conversation, "conversation_index", -1)) == int(conversation_index):
            return str(_field(conversation, "bucket", ""))
    return ""


def _build_scores(
    questions: Sequence[EvalQuestionScore],
    manifest: EvalManifest,
    request_regime: str,
) -> EvalScores:
    """Agrège les scores par classe et calcule les intervalles de Wilson."""
    grouped: dict[str, list[EvalQuestionScore]] = defaultdict(list)
    for score in questions:
        grouped[score.bucket].append(score)
    buckets: list[EvalBucketScore] = []
    for bucket in sorted(grouped):
        items = grouped[bucket]
        correct = sum(1 for item in items if item.correct)
        low, high = wilson_interval(correct, len(items))
        buckets.append(
            EvalBucketScore(
                bucket=bucket,
                correct=correct,
                total=len(items),
                accuracy=correct / len(items) if items else 0.0,
                wilson_low=low,
                wilson_high=high,
            )
        )
    correct = sum(1 for item in questions if item.correct)
    total = len(questions)
    low, high = wilson_interval(correct, total)
    return EvalScores(
        correct=correct,
        total=total,
        accuracy=correct / total if total else 0.0,
        wilson_low=low,
        wilson_high=high,
        request_regime=request_regime,
        questions=list(questions),
        buckets=buckets,
    )


def _load_run_inputs(run_folder: Path) -> tuple[Any, EvalManifest]:
    """Charge ``benchmarks.json`` et le manifeste de vérité terrain du run."""
    folder = Path(run_folder)
    report_path = folder / _BENCHMARKS_FILE_NAME
    if not report_path.is_file():
        raise GradingError(f"benchmarks.json absent du run : {report_path}")
    manifest_path = folder / EVAL_MANIFEST_FILE_NAME
    if not manifest_path.is_file():
        matches = sorted(folder.rglob(EVAL_MANIFEST_FILE_NAME))
        if len(matches) != 1:
            raise GradingError(
                f"manifeste d'évaluation introuvable ou ambigu dans {folder} "
                f"({len(matches)} candidat(s))"
            )
        manifest_path = matches[0]
    try:
        report = json.loads(report_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise GradingError(f"benchmarks.json illisible : {exc}") from exc
    try:
        manifest = EvalManifest.model_validate_json(manifest_path.read_text(encoding="utf-8"))
    except (OSError, ValidationError, json.JSONDecodeError) as exc:
        raise GradingError(f"manifeste d'évaluation illisible : {exc}") from exc
    return report, manifest


def _write_eval_scores(run_folder: Path, scores: EvalScores) -> Path:
    """Écrit les scores dans le dossier du run, de façon atomique."""
    path = Path(run_folder) / EVAL_SCORES_FILE_NAME
    temporary = path.with_name(f".{path.name}.{uuid4().hex}.tmp")
    payload = scores.model_dump(mode="json")
    try:
        temporary.write_text(
            yaml.safe_dump(payload, sort_keys=False, allow_unicode=True),
            encoding="utf-8",
        )
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)
    return path


def grade_eval_run(run_folder: Path, request_regime: str = "chat") -> EvalScores:
    """Note un run d'évaluation et réécrit ``eval_scores.yml`` dans son dossier."""
    folder = Path(run_folder)
    regime = _normalize_regime(request_regime)
    report, manifest = _load_run_inputs(folder)
    benchmark = _assert_request_count_matches_questions(report, manifest, regime)
    requests = _dedupe_requests(_requests_of(benchmark))
    _assert_retention_kept_request_args(requests, regime)
    joined = _join_questions_by_content(requests, manifest, regime)
    _assert_every_question_joined(joined, manifest)
    scores = _build_scores(_score_questions(joined, regime, manifest), manifest, regime)
    _write_eval_scores(folder, scores)
    return scores


def load_eval_scores(run_folder: Path) -> EvalScores:
    """Relit les scores persistés d'un run d'évaluation."""
    path = Path(run_folder) / EVAL_SCORES_FILE_NAME
    if not path.is_file():
        raise GradingError(f"scores d'évaluation absents : {path}")
    try:
        payload = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError) as exc:
        raise GradingError(f"scores d'évaluation illisibles : {exc}") from exc
    if not isinstance(payload, Mapping):
        raise GradingError(f"scores d'évaluation invalides : {path}")
    try:
        return EvalScores.model_validate(dict(payload))
    except ValidationError as exc:
        raise GradingError(f"scores d'évaluation invalides : {exc}") from exc


def assert_eval_context_fits(metadata: Any, min_model_len: int) -> None:
    """Vérifie le plancher de contexte du modèle pour l'évaluation."""
    max_model_len = _field(metadata, "max_model_len")
    if max_model_len is None:
        raise GradingError("max_model_len est absent des métadonnées système")
    if isinstance(max_model_len, bool) or isinstance(min_model_len, bool):
        raise GradingError("max_model_len et min_model_len doivent être des entiers")
    try:
        available = int(max_model_len)
        required = int(min_model_len)
    except (TypeError, ValueError) as exc:
        raise GradingError(
            f"max_model_len ou min_model_len non entier : {max_model_len!r}, {min_model_len!r}"
        ) from exc
    if available < required:
        raise GradingError(
            f"contexte insuffisant pour l'évaluation : max_model_len={available}, "
            f"minimum requis={required}"
        )
