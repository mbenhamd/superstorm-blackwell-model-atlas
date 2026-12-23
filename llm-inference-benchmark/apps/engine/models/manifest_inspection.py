"""Vue d'inspection d'un manifeste avant création d'une carte.

L'étape 031 valide un manifeste et l'étape 041 expose le résultat à
l'interface : nom déclaré, identité suggérée, raisons de nommage et champs de
métadonnées que l'opérateur peut corriger sans redéploiement. Les champs
porteurs de requête (nom servi, cible) restent hors de la vue éditable.
"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from apps.engine.models.bench_card import BenchBoardName
from apps.engine.models.metadata import (
    SystemMetadata,
    editable_metadata_fields,
    launch_standard_reasons,
    redact_sensitive_args,
)
from apps.engine.models.run_identity import invalid_name_reasons, quant_name_reasons

__all__ = ["ManifestInspection", "manifest_inspection_of"]


class ManifestInspection(BaseModel):
    """Résultat sérialisable de l'inspection d'un manifeste."""

    model_config = ConfigDict(extra="forbid")

    declared_name: str = ""
    suggested_model_identity: str = ""
    naming_reasons: list[str] = Field(default_factory=list)
    editable_metadata: dict[str, Any] = Field(default_factory=dict)
    launch_standard_reasons: list[str] = Field(default_factory=list)
    board: BenchBoardName = BenchBoardName.BENCH
    gpu_footprint: int = Field(default=1, ge=1)


def manifest_inspection_of(
    metadata: SystemMetadata,
    *,
    declared_name: str = "",
    board: BenchBoardName = BenchBoardName.BENCH,
) -> ManifestInspection:
    """Construit la vue d'inspection à partir des métadonnées scrapées."""
    identity = metadata.model_identity
    naming_reasons = list(invalid_name_reasons(identity))
    naming_reasons.extend(
        quant_name_reasons(
            identity,
            weights_path=metadata.model,
            quantization=metadata.quantization,
        )
    )
    editable = metadata.model_dump(mode="json", include=set(editable_metadata_fields()))
    extra_args = editable.get("extra_args")
    if isinstance(extra_args, dict):
        editable["extra_args"] = redact_sensitive_args(extra_args)
    gpu_footprint = max(
        1,
        (metadata.num_gpus or 0) * max(1, metadata.max_system_replicas),
    )
    return ManifestInspection(
        declared_name=declared_name,
        suggested_model_identity=identity,
        naming_reasons=naming_reasons,
        editable_metadata=editable,
        launch_standard_reasons=launch_standard_reasons(metadata),
        board=board,
        gpu_footprint=gpu_footprint,
    )
