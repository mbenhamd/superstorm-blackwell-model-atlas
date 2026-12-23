"""Carte du tableau de banc : une ligne ``scheduled_experiments``.

La carte est gelée et refuse les champs inconnus : le planificateur la
reconstruit depuis PostgreSQL et la remplace par ``model_copy`` à chaque
transition. ``scheduled_start_at`` est écrit à ``None`` à la création et
recopié tel quel ensuite ; ``grid_row``/``grid_col`` à ``None`` signifient
« en backlog ».
"""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from apps.engine.models.bench_progress import BenchProgressReport
from apps.engine.models.early_stop_settings import EarlyStopSettings

__all__ = [
    "BenchBoardName",
    "BenchCard",
    "BenchCardStatus",
    "ExecutionState",
]


class BenchCardStatus(StrEnum):
    """Les deux seuls états durables d'une carte."""

    SCHEDULED = "scheduled"
    DONE = "done"


class BenchBoardName(StrEnum):
    """Tableau lu dans l'affinité de nœud du manifeste."""

    BENCH = "bench"
    TESTING = "testing"


class ExecutionState(StrEnum):
    """État d'exécution du pipeline, distinct du statut kanban."""

    PENDING = "pending"
    DEPLOYING = "deploying"
    BENCHING = "benching"
    FAILED = "failed"
    CANCELLED = "cancelled"


class BenchCard(BaseModel):
    """Une carte planifiée, telle que persistée dans ``scheduled_experiments``."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: UUID
    slug: str
    manifest_path: str
    status: BenchCardStatus = BenchCardStatus.SCHEDULED
    position: int = Field(default=0, ge=0)
    board: BenchBoardName = BenchBoardName.BENCH
    datasets: list[str] = Field(default_factory=list)
    gpu_footprint: int = Field(default=1, ge=1)
    metadata_overrides: dict[str, Any] = Field(default_factory=dict)
    campaign_profile: str | None = None
    campaign_source: str | None = None
    campaign_snapshot: dict[str, Any] = Field(default_factory=dict)
    grid_row: int | None = Field(default=None, ge=0)
    grid_col: int | None = Field(default=None, ge=0)
    scheduled_start_at: datetime | None = None
    execution_state: ExecutionState = ExecutionState.PENDING
    deploy_started_at: datetime | None = None
    bench_started_at: datetime | None = None
    finished_at: datetime | None = None
    error_note: str | None = None
    progress: BenchProgressReport | None = None
    early_stop_settings: EarlyStopSettings = Field(default_factory=EarlyStopSettings)
    blocked: bool = False
    cancel_requested: bool = False
    garage_after_bench: bool = True
    created_at: datetime
    updated_at: datetime
