"""Constructeur du dataset de performance v3 « agentic-code-long ».

Le fichier est entièrement déterministe à partir d'une graine : les
conversations suivent les formes de tour de :mod:`spec`, les classes de dépôt
sont réparties selon les comptes figés, et la fenêtre de contention répète les
préfixes chauds. Les comptes de jetons déclarés sont mesurés sur le texte
réellement émis avec le tokenizer cl100k, jamais saisis à la main.
"""

from __future__ import annotations

import hashlib
import json
import random
from collections import Counter
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Any

from apps.engine.domains.benchmarks.datasets_v3.spec import (
    PERF_CLASS_CONVERSATIONS,
    PERF_CLASS_PREFIX_TOKENS,
    PERF_CLASS_REPO_POOL_SIZE,
    PERF_CONTENTION_WINDOW,
    PERF_CONVERSATIONS_COUNT,
    PERF_JITTER_MAX_FRACTION,
    PERF_TURN_PHASE_LABELS,
    PERF_TURN_SHAPE_TOKENS,
    PERF_TURNS_PER_CONVERSATION,
    ContentionWindowSpec,
    RepoClass,
    contention_window_class_counts,
    validate_contention_window,
)
from apps.engine.domains.benchmarks.datasets_v3.tokenizer import count_tokens

__all__ = [
    "TURN_HEADERS_BY_PHASE",
    "ConversationPlanEntry",
    "PerfBuildParams",
    "PerfBuildReport",
    "build_perf_dataset",
]

TURN_HEADERS_BY_PHASE: dict[str, str] = {
    "kickoff": "[kickoff] Task briefing:\n",
    "explore": "[explore] Repository exploration:\n",
    "edit": "[edit] Apply the change:\n",
    "test": "[test] Run the tests:\n",
    "fix": "[fix] Correct the failure:\n",
    "iterate": "[iterate] Continue the implementation:\n",
    "synthesize": "[synthesize] Summarize the change:\n",
}


@dataclass(frozen=True)
class PerfBuildParams:
    """Paramètres d'une construction de dataset de performance."""

    workload_name: str
    dataset_path: Path
    output_path: Path | None = None
    random_seed: int = 42

    @property
    def total_conversations(self) -> int:
        """Nombre de conversations produites par ce constructeur."""
        return PERF_CONVERSATIONS_COUNT


@dataclass(frozen=True)
class ConversationPlanEntry:
    """Une conversation planifiée : classe de dépôt et dépôt simulé."""

    conversation_index: int
    repo_class: RepoClass
    repo_id: str
    is_window: bool = False


@dataclass(frozen=True)
class PerfBuildReport:
    """Résultat d'une construction, avec l'empreinte du fichier écrit."""

    workload_name: str
    dataset_path: Path
    conversation_count: int
    class_counts: dict[RepoClass, int]
    sha256: str
    repo_count: dict[RepoClass, int] = field(default_factory=dict)

    @property
    def path(self) -> Path:
        """Alias du chemin du fichier produit."""
        return self.dataset_path


def build_perf_dataset(params: PerfBuildParams) -> PerfBuildReport:
    """Construit le JSONL de performance et renvoie son rapport."""
    _validate_build_params(params)
    plan = _build_conversation_plan(params)
    target = _target_path(params)
    target.parent.mkdir(parents=True, exist_ok=True)

    class_counts: Counter[RepoClass] = Counter(entry.repo_class for entry in plan)
    with target.open("w", encoding="utf-8", newline="\n") as handle:
        for entry in plan:
            row = _build_row(entry, params.random_seed)
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")

    if params.output_path is not None:
        mirror = _target_path(
            PerfBuildParams(
                workload_name=params.workload_name,
                dataset_path=params.output_path,
                random_seed=params.random_seed,
            )
        )
        if mirror != target:
            mirror.parent.mkdir(parents=True, exist_ok=True)
            mirror.write_bytes(target.read_bytes())

    return PerfBuildReport(
        workload_name=params.workload_name,
        dataset_path=target,
        conversation_count=len(plan),
        class_counts=dict(class_counts),
        sha256=_file_sha256(target),
        repo_count=_count_repos(plan),
    )


def _target_path(params: PerfBuildParams) -> Path:
    path = params.dataset_path
    if path.suffix:
        return path
    return path / "perf.jsonl"


def _validate_build_params(params: PerfBuildParams) -> None:
    if not params.workload_name.strip():
        raise ValueError("le nom de workload est obligatoire")
    if params.random_seed < 0:
        raise ValueError("la graine doit être positive ou nulle")
    if params.dataset_path is None:
        raise ValueError("le chemin du dataset est obligatoire")
    if sum(PERF_CLASS_CONVERSATIONS.values()) != PERF_CONVERSATIONS_COUNT:
        raise ValueError("les comptes de classes ne totalisent pas 300 conversations")
    validate_contention_window(PERF_CONTENTION_WINDOW)
    _validate_window_repetitions(PERF_CONTENTION_WINDOW)


def _validate_window_repetitions(spec: ContentionWindowSpec) -> None:
    for repo_class, repetitions in (
        (RepoClass.LARGE, spec.large_repo_repetitions),
        (RepoClass.MEDIUM, spec.medium_repo_repetitions),
    ):
        expected = contention_window_class_counts(spec)[repo_class]
        if sum(repetitions) != expected:
            raise ValueError(
                f"répétitions {repo_class.value} incohérentes : "
                f"{sum(repetitions)} pour {expected} conversations"
            )
    if len(spec.large_repo_repetitions) > PERF_CLASS_REPO_POOL_SIZE[RepoClass.LARGE]:
        raise ValueError("trop de dépôts L dans la fenêtre")
    if len(spec.medium_repo_repetitions) > PERF_CLASS_REPO_POOL_SIZE[RepoClass.MEDIUM]:
        raise ValueError("trop de dépôts M dans la fenêtre")


def _build_conversation_plan(params: PerfBuildParams) -> list[ConversationPlanEntry]:
    window = _build_window_assignments(PERF_CONTENTION_WINDOW)
    if len(window) != PERF_CONTENTION_WINDOW.conversations_count:
        raise ValueError("la fenêtre de contention n'a pas la bonne longueur")

    remaining_counts = {
        repo_class: PERF_CLASS_CONVERSATIONS[repo_class]
        - sum(1 for entry in window if entry.repo_class is repo_class)
        for repo_class in RepoClass
    }
    suffix_classes = _interleave_class_sequence(
        remaining_counts, prefix=[entry.repo_class for entry in window]
    )
    suffix_repos = {
        repo_class: _clamped_repo_repetition_expansion(
            PERF_CLASS_REPO_POOL_SIZE[repo_class],
            remaining_counts[repo_class],
            repo_prefix=repo_class.value,
        )
        for repo_class in RepoClass
    }
    suffix_cursor = {repo_class: 0 for repo_class in RepoClass}

    plan = list(window)
    for repo_class in suffix_classes:
        repo_id = suffix_repos[repo_class][suffix_cursor[repo_class]]
        suffix_cursor[repo_class] += 1
        plan.append(
            ConversationPlanEntry(
                conversation_index=len(plan),
                repo_class=repo_class,
                repo_id=repo_id,
                is_window=False,
            )
        )

    if len(plan) != PERF_CONVERSATIONS_COUNT:
        raise ValueError("le plan de conversations n'a pas 300 entrées")
    return plan


def _build_window_assignments(
    spec: ContentionWindowSpec = PERF_CONTENTION_WINDOW,
) -> list[ConversationPlanEntry]:
    class_counts = contention_window_class_counts(spec)
    repo_sequences = {
        RepoClass.LARGE: _balanced_repo_order(
            [f"L-{index}" for index in range(len(spec.large_repo_repetitions))],
            spec.large_repo_repetitions,
        ),
        RepoClass.MEDIUM: _balanced_repo_order(
            [f"M-{index}" for index in range(len(spec.medium_repo_repetitions))],
            spec.medium_repo_repetitions,
        ),
        RepoClass.SMALL: _balanced_repo_order(
            ["S-0"],
            (spec.small_conversations,),
        ),
    }
    cursors = {repo_class: 0 for repo_class in RepoClass}
    entries: list[ConversationPlanEntry] = []
    for repo_class in _interleave_class_sequence(class_counts):
        cursor = cursors[repo_class]
        entries.append(
            ConversationPlanEntry(
                conversation_index=len(entries),
                repo_class=repo_class,
                repo_id=repo_sequences[repo_class][cursor],
                is_window=True,
            )
        )
        cursors[repo_class] += 1
    return entries


def _interleave_class_sequence(
    counts: dict[RepoClass, int],
    prefix: list[RepoClass] | None = None,
) -> list[RepoClass]:
    """Entrelace les classes sans jamais créer trois fois la même d'affilée."""
    remaining = {repo_class: counts.get(repo_class, 0) for repo_class in RepoClass}
    sequence: list[RepoClass] = list(prefix or [])
    while sum(remaining.values()) > 0:
        candidates = [repo_class for repo_class, count in remaining.items() if count > 0]
        candidates.sort(key=lambda repo_class: (-remaining[repo_class], repo_class.value))
        chosen = next(
            (
                repo_class
                for repo_class in candidates
                if not _would_create_run_of_three(sequence, repo_class)
            ),
            None,
        )
        if chosen is None:
            raise ValueError("impossible d'entrelacer les classes sans triplet")
        sequence.append(chosen)
        remaining[chosen] -= 1
    return sequence[len(prefix or []) :]


def _would_create_run_of_three(sequence: list[RepoClass], candidate: RepoClass) -> bool:
    return len(sequence) >= 2 and sequence[-1] is candidate and sequence[-2] is candidate


def _balanced_repo_order(repo_ids: list[str], repetitions: tuple[int, ...]) -> list[str]:
    """Répartit des répétitions en évitant deux dépôts identiques de suite."""
    remaining = {repo_id: repetitions[index] for index, repo_id in enumerate(repo_ids)}
    order: list[str] = []
    while sum(remaining.values()) > 0:
        candidates = [repo_id for repo_id, count in remaining.items() if count > 0]
        candidates.sort(key=lambda repo_id: (-remaining[repo_id], repo_id))
        chosen = next(
            (repo_id for repo_id in candidates if not order or order[-1] != repo_id),
            candidates[0],
        )
        order.append(chosen)
        remaining[chosen] -= 1
    return order


def _clamped_repo_repetition_expansion(
    repo_pool_size: int,
    class_conversations: int,
    repetitions: tuple[int, ...] | None = None,
    repo_prefix: str = "repo",
) -> list[str]:
    """Étend un motif de répétitions à exactement ``class_conversations``."""
    if repo_pool_size <= 0:
        raise ValueError("le pool de dépôts doit être positif")
    if class_conversations < 0:
        raise ValueError("le nombre de conversations doit être positif ou nul")
    pattern = repetitions or (1,) * repo_pool_size
    expanded: list[str] = []
    index = 0
    while len(expanded) < class_conversations:
        repo_id = f"{repo_prefix}-{index % repo_pool_size}"
        repeat = max(1, pattern[index % len(pattern)])
        expanded.extend([repo_id] * repeat)
        index += 1
        if index > class_conversations + repo_pool_size:
            break
    if len(expanded) < class_conversations:
        expanded.extend(
            f"{repo_prefix}-{index % repo_pool_size}"
            for index in range(class_conversations - len(expanded))
        )
    return expanded[:class_conversations]


@lru_cache(maxsize=512)
def _repo_text_cached(repo_id: str, repo_class: RepoClass, prefix_tokens: int) -> str:
    """Texte de dépôt déterministe, mis en cache par identité de dépôt."""
    body = _filler_text(prefix_tokens)
    return f"Repository {repo_id} (class {repo_class.value})\n{body}"


@lru_cache(maxsize=4096)
def _build_turn_text(
    repo_id: str,
    turn_index: int,
    input_tokens: int,
) -> str:
    """Texte d'un tour, en-tête de phase compris, calibré sur ``input_tokens``."""
    phase = PERF_TURN_PHASE_LABELS[turn_index]
    header = TURN_HEADERS_BY_PHASE[phase]
    header_tokens = count_tokens(header)
    body_tokens = max(0, input_tokens - header_tokens)
    body = _filler_text(body_tokens)
    return f"{header}{repo_id} turn {turn_index}\n{body}"


def _filler_text(token_count: int) -> str:
    """Texte de remplissage dont chaque « the » est un jeton cl100k."""
    return " the" * max(0, token_count)


def _turn_header(turn_index: int) -> str:
    """En-tête de phase d'un tour."""
    return TURN_HEADERS_BY_PHASE[PERF_TURN_PHASE_LABELS[turn_index]]


def _jittered_count(target: int, random_seed: int, turn_index: int) -> int:
    """Compte de sortie jitteré unilatéralement dans [0.85, 1] × cible."""
    generator = random.Random(_seed_of(f"{random_seed}:{turn_index}"))
    factor = 1.0 - PERF_JITTER_MAX_FRACTION * generator.random()
    return max(1, round(target * factor))


def _build_row(entry: ConversationPlanEntry, random_seed: int) -> dict[str, Any]:
    prefix_tokens = PERF_CLASS_PREFIX_TOKENS[entry.repo_class]
    row: dict[str, Any] = {
        "prefix": _repo_text_cached(entry.repo_id, entry.repo_class, prefix_tokens)
    }
    for turn_index, (input_tokens, output_tokens) in enumerate(PERF_TURN_SHAPE_TOKENS):
        text = _build_turn_text(entry.repo_id, turn_index, input_tokens)
        row[f"prompt_{turn_index}"] = text
        row[f"prompt_tokens_count_{turn_index}"] = count_tokens(text)
        row[f"output_tokens_count_{turn_index}"] = _jittered_count(
            output_tokens,
            random_seed + entry.conversation_index * PERF_TURNS_PER_CONVERSATION,
            turn_index,
        )
    return row


def _count_repos(plan: list[ConversationPlanEntry]) -> dict[RepoClass, int]:
    return {
        repo_class: len({entry.repo_id for entry in plan if entry.repo_class is repo_class})
        for repo_class in RepoClass
    }


def _file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _seed_of(value: str) -> int:
    return int.from_bytes(hashlib.sha256(value.encode("utf-8")).digest()[:8], "big")
