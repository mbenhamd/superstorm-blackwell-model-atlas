"""Vocabulaire de progression d'un banc et rapport persisté sur la carte.

Le sous-processus de banc écrit une ligne structurée par étape et par
transition dataset@débit (étape 022). Le planificateur relit ces lignes et
stocke le dernier :class:`BenchProgressReport` dans le JSONB ``progress`` de
la carte. L'ordre des étapes est un contrat : le rapport et l'interface
racontent la même histoire.
"""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field

__all__ = [
    "BENCH_PROGRESS_SEQUENCE",
    "BenchProgressReport",
    "BenchProgressStage",
    "BenchWorkItem",
]


class BenchProgressStage(StrEnum):
    """Étapes d'un banc, dans l'ordre où elles se produisent."""

    DEPLOYING = "deploying"
    AWAITING_ROUTE = "awaiting-route"
    PREPARING = "preparing"
    DATASET = "dataset"
    BENCHMARKING = "benchmarking"
    GRADING = "grading"
    PERSISTING = "persisting"
    GARAGING = "garaging"


#: Les huit étapes dans l'ordre, pour les barres de progression et les tests.
BENCH_PROGRESS_SEQUENCE: tuple[BenchProgressStage, ...] = tuple(BenchProgressStage)


class BenchWorkItem(BaseModel):
    """Un couple dataset@débit du plan de mesure."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    dataset: str
    rate: int = Field(ge=1)


class BenchProgressReport(BaseModel):
    """Dernier état connu du banc, persisté tel quel sur la carte.

    L'invariant de découpage du travail est porté par les trois listes :
    ``completed_work + [current_work] + remaining_work`` reconstitue le plan
    complet, dans l'ordre.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    stage: BenchProgressStage
    detail: str = ""
    completed_work: list[BenchWorkItem] = Field(default_factory=list)
    current_work: BenchWorkItem | None = None
    remaining_work: list[BenchWorkItem] = Field(default_factory=list)
    reported_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
