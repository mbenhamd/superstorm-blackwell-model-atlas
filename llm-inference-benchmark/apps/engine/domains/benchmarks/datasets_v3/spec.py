"""Contrat de la famille de datasets v3 « agentic-code-long ».

Ce module est l'unique source de vérité des formes de conversation, des
classes de dépôt et de la fenêtre de contention de préfixes. Les valeurs sont
figées : les empreintes ``expected_sha256`` des datasets construits en
dépendent, et une conversation v3 ne doit jamais dépasser le pire cas de
contexte v2 (237 056 jetons) sous peine d'invalider les plafonds de
``max_model_len``.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum

__all__ = [
    "EVAL_ANSWER_MAX_TOKENS",
    "EVAL_BUCKET_UPPER_TOKENS",
    "EVAL_DOCFINQA_SOURCE_SHA256",
    "EVAL_DOCFINQA_SOURCE_SIZE_BYTES",
    "EVAL_EVIDENCE_TURN_TOKEN_RANGES",
    "EVAL_MAX_DOC_TOKENS",
    "EVAL_SMOKE_MAX_DOC_TOKENS",
    "EVAL_SYSTEM_PROMPT",
    "EVAL_TURNS_PER_CONVERSATION",
    "PERF_CLASS_CONVERSATIONS",
    "PERF_CLASS_PREFIX_TOKENS",
    "PERF_CLASS_REPO_POOL_SIZE",
    "PERF_CONTENTION_WINDOW",
    "PERF_CONVERSATIONS_COUNT",
    "PERF_JITTER_MAX_FRACTION",
    "PERF_TURN_PHASE_LABELS",
    "PERF_TURN_SHAPE_TOKENS",
    "PERF_TURNS_PER_CONVERSATION",
    "V2_WORST_CASE_CONTEXT_TOKENS",
    "ContentionWindowSpec",
    "RepoClass",
    "contention_window_class_counts",
    "contention_window_length",
    "validate_contention_window",
]


class RepoClass(StrEnum):
    """Taille du dépôt simulé : petite, moyenne ou grande."""

    SMALL = "S"
    MEDIUM = "M"
    LARGE = "L"


#: Pire cas de contexte v2 : préfixe 32 768 + 19 × (10 240 entrée + 512 sortie).
V2_WORST_CASE_CONTEXT_TOKENS = 237_056

PERF_CONVERSATIONS_COUNT = 300
PERF_TURNS_PER_CONVERSATION = 19

#: Formes de tour non jitterées : (jetons d'entrée, jetons de sortie).
PERF_TURN_SHAPE_TOKENS: tuple[tuple[int, int], ...] = (
    (2048, 1024),  # 0 — kickoff
    (16384, 384),  # 1 — exploration
    (16384, 384),  # 2
    (16384, 384),  # 3
    (16384, 384),  # 4
    (2048, 2048),  # 5 — édition
    (2048, 2048),  # 6
    (2048, 2048),  # 7
    (2048, 2048),  # 8
    (2048, 2048),  # 9
    (14336, 384),  # 10 — tests
    (14336, 384),  # 11
    (3072, 1024),  # 12 — corrections
    (3072, 1024),  # 13
    (3072, 1024),  # 14
    (3072, 1024),  # 15
    (6144, 768),  # 16 — itération
    (6144, 768),  # 17
    (1024, 1536),  # 18 — synthèse
)

PERF_TURN_PHASE_LABELS: tuple[str, ...] = (
    "kickoff",
    "explore",
    "explore",
    "explore",
    "explore",
    "edit",
    "edit",
    "edit",
    "edit",
    "edit",
    "test",
    "test",
    "fix",
    "fix",
    "fix",
    "fix",
    "iterate",
    "iterate",
    "synthesize",
)

#: Jitter unilatéral : tirage dans [0,85, 1] × cible. Un jitter symétrique
#: dépasserait le budget de contexte v2.
PERF_JITTER_MAX_FRACTION = 0.15

PERF_CLASS_PREFIX_TOKENS: dict[RepoClass, int] = {
    RepoClass.SMALL: 8192,
    RepoClass.MEDIUM: 32768,
    RepoClass.LARGE: 81920,
}
PERF_CLASS_CONVERSATIONS: dict[RepoClass, int] = {
    RepoClass.SMALL: 75,
    RepoClass.MEDIUM: 150,
    RepoClass.LARGE: 75,
}
PERF_CLASS_REPO_POOL_SIZE: dict[RepoClass, int] = {
    RepoClass.SMALL: 24,
    RepoClass.MEDIUM: 48,
    RepoClass.LARGE: 12,
}


@dataclass(frozen=True)
class ContentionWindowSpec:
    """Composition de la fenêtre de préfixes chauds.

    La fenêtre est un préfixe des conversations de performance : elle ne
    porte aucun axe de tour. Les répétitions indiquent combien de
    conversations partagent chaque préfixe de dépôt du pool.
    """

    conversations_count: int = 26
    large_conversations: int = 7
    large_repo_repetitions: tuple[int, ...] = (4, 2, 1)
    medium_conversations: int = 13
    medium_repo_repetitions: tuple[int, ...] = (3, 2, 2, 2, 2, 1, 1)
    small_conversations: int = 6


PERF_CONTENTION_WINDOW = ContentionWindowSpec()


def contention_window_class_counts(
    spec: ContentionWindowSpec = PERF_CONTENTION_WINDOW,
) -> dict[RepoClass, int]:
    """Nombre de conversations de la fenêtre par classe de dépôt."""
    return {
        RepoClass.LARGE: spec.large_conversations,
        RepoClass.MEDIUM: spec.medium_conversations,
        RepoClass.SMALL: spec.small_conversations,
    }


def contention_window_length(spec: ContentionWindowSpec = PERF_CONTENTION_WINDOW) -> int:
    """Nombre de conversations de la fenêtre."""
    return sum(contention_window_class_counts(spec).values())


def validate_contention_window(spec: ContentionWindowSpec = PERF_CONTENTION_WINDOW) -> None:
    """Refuse une fenêtre dont les classes ne totalisent pas son compte.

    Les contrôles de budget de jetons appartiennent à l'étape 015 et les
    règles d'expansion à l'étape 012 : ici, seule la cohérence des totaux de
    classes est vérifiée.
    """
    total = contention_window_length(spec)
    if total != spec.conversations_count:
        raise ValueError(
            "fenêtre de contention incohérente : "
            f"{total} conversations par classe pour {spec.conversations_count} annoncées"
        )


# --- Famille évaluation (DocFinQA) -----------------------------------------

#: Fichier ``test.json`` du dataset public kensho/DocFinQA, révision LFS.
EVAL_DOCFINQA_SOURCE_SHA256 = "0ebf95ccc719e72f45333e256928c90e8fa7a9a81f226dcb38ad7b3a48a3ff42"
EVAL_DOCFINQA_SOURCE_SIZE_BYTES = 581_393_499

EVAL_TURNS_PER_CONVERSATION = 3
EVAL_MAX_DOC_TOKENS = 380_000
EVAL_BUCKET_UPPER_TOKENS: dict[RepoClass, int] = {
    RepoClass.SMALL: 110_000,
    RepoClass.MEDIUM: 180_000,
    RepoClass.LARGE: 380_000,
}
EVAL_ANSWER_MAX_TOKENS = 64
EVAL_SYSTEM_PROMPT = (
    "Answer the question using only the document. Reply with the final value "
    "only, without explanation, units or currency symbols. Preserve the number "
    "of decimal places used in the document."
)
EVAL_EVIDENCE_TURN_TOKEN_RANGES: dict[int, tuple[int, int]] = {
    0: (0, 0),
    1: (2_048, 6_144),
    2: (256, 2_048),
}
EVAL_SMOKE_MAX_DOC_TOKENS = 110_000
