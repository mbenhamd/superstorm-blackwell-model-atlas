"""Sidecar d'arrêt d'une échelle de concurrence.

L'étape 024 écrit ``sweep_stop.json`` à côté de ``benchmarks.json`` quand une
porte d'arrêt anticipé est active. L'écriture en base replie ce sidecar dans
``experiments.system_config["sweep_stop"]`` avant toute suppression du dossier
de run, en conservant les seuils effectifs, le niveau d'arrêt et les niveaux
sautés. Les formes restent tolérantes aux champs supplémentaires afin qu'un
champ ajouté plus tard ne casse pas la relecture d'un sidecar plus récent.
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

__all__ = [
    "SWEEP_STOP_SIDECAR_FILENAME",
    "SweepStopLevelAssessment",
    "SweepStopRecord",
    "load_sweep_stop_record",
]

#: Nom du fichier écrit par l'échelle, importé par l'étape 024.
SWEEP_STOP_SIDECAR_FILENAME = "sweep_stop.json"


class SweepStopLevelAssessment(BaseModel):
    """Évaluation d'un niveau mesuré avant l'arrêt éventuel."""

    model_config = ConfigDict(extra="ignore")

    concurrency: int = Field(ge=1)
    passed: bool
    ttft_p95_ms: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    itl_p95_ms: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    prefill_tokens_per_second: float | None = Field(default=None, ge=0, allow_inf_nan=False)

    @field_validator(
        "concurrency",
        "ttft_p95_ms",
        "itl_p95_ms",
        "prefill_tokens_per_second",
        mode="before",
    )
    @classmethod
    def _reject_bool_numbers(cls, value: object) -> object:
        if isinstance(value, bool):
            raise ValueError("une valeur numérique est attendue, pas un booléen")
        return value


class SweepStopRecord(BaseModel):
    """Contenu du sidecar : décision, motif, seuils et niveaux évalués."""

    model_config = ConfigDict(extra="ignore")

    stopped: bool = False
    reason: str = ""
    expectation: str = ""
    max_itl_ms: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    min_prefill_speed_tok_s: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    stopped_after: int | None = Field(default=None, ge=1)
    skipped_levels: list[Annotated[int, Field(ge=1)]] = Field(default_factory=list)
    levels: list[SweepStopLevelAssessment] = Field(default_factory=list)

    @field_validator("max_itl_ms", "min_prefill_speed_tok_s", "stopped_after", mode="before")
    @classmethod
    def _reject_bool_scalar(cls, value: object) -> object:
        if isinstance(value, bool):
            raise ValueError("une valeur numérique est attendue, pas un booléen")
        return value

    @field_validator("skipped_levels", mode="before")
    @classmethod
    def _reject_bool_skipped_levels(cls, value: object) -> object:
        if (
            isinstance(value, Sequence)
            and not isinstance(value, (str, bytes))
            and any(isinstance(item, bool) for item in value)
        ):
            raise ValueError("skipped_levels doit contenir des entiers positifs")
        return value


def load_sweep_stop_record(source: str | Path) -> SweepStopRecord:
    """Lit et valide ``sweep_stop.json`` depuis un dossier de run ou un fichier."""
    path = Path(source)
    if path.is_dir():
        path = path / SWEEP_STOP_SIDECAR_FILENAME
    if not path.is_file():
        raise FileNotFoundError(f"sidecar d'arrêt absent : {path}")
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError(f"sidecar d'arrêt illisible : {path}") from exc
    if not isinstance(payload, Mapping):
        raise ValueError(f"sidecar d'arrêt invalide (objet JSON attendu) : {path}")
    try:
        return SweepStopRecord.model_validate(payload)
    except ValidationError as exc:
        raise ValueError(f"sidecar d'arrêt invalide : {path} : {exc}") from exc
