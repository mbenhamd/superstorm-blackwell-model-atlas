"""Modèles de comparaison et classifieur de forme de charge.

Le tableau de bord compare des déploiements sur un même dataset. Un dataset
est décrit par son profil de jetons (entrée/sortie) ; la famille de charge
(``balanced``, ``prefill_intensive``, ``decode_intensive``) sert à ranger les
cartes dans le bon panier de comparaison.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from apps.engine.models.sustainable_throughput import WORKLOAD_PATTERNS

__all__ = [
    "BasketCard",
    "ComparisonPoint",
    "ComparisonSeries",
    "DatasetOption",
    "DatasetTokens",
    "dataset_token_profile",
    "workload_profile_family",
]


class DatasetTokens(BaseModel):
    """Profil de jetons d'entrée et de sortie d'un dataset."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    prompt_tokens: int = Field(ge=0)
    output_tokens: int = Field(ge=0)

    @property
    def total_tokens(self) -> int:
        """Nombre total de jetons d'une requête du profil."""
        return self.prompt_tokens + self.output_tokens


class DatasetOption(BaseModel):
    """Option de dataset proposée dans le sélecteur de comparaison."""

    model_config = ConfigDict(extra="ignore")

    name: str
    tokens: DatasetTokens | None = None
    workload_family: str = ""


class BasketCard(BaseModel):
    """Une carte sélectionnée dans le panier de comparaison."""

    model_config = ConfigDict(extra="ignore")

    deployment_key: str
    dataset: str
    label: str = ""
    tokens: DatasetTokens | None = None


class ComparisonPoint(BaseModel):
    """Un point de concurrence d'une série de comparaison."""

    model_config = ConfigDict(extra="ignore")

    concurrency: int = Field(ge=1)
    ttft_p50_ms: float | None = None
    ttft_p95_ms: float | None = None
    itl_p50_ms: float | None = None
    itl_p95_ms: float | None = None
    output_tokens_per_second: float | None = None
    total_tokens_per_second: float | None = None


class ComparisonSeries(BaseModel):
    """Série de métriques d'un déploiement, avec son empreinte GPU totale."""

    model_config = ConfigDict(extra="ignore")

    deployment_key: str
    label: str = ""
    gpu_type: str = ""
    num_gpus: int = Field(default=0, ge=0)
    max_system_replicas: int = Field(default=1, ge=1)
    points: list[ComparisonPoint] = Field(default_factory=list)

    @property
    def total_gpus(self) -> int:
        """GPU engagés par ce déploiement, réplicas comprises."""
        return self.num_gpus * self.max_system_replicas


def dataset_token_profile(config: Mapping[str, Any] | None) -> DatasetTokens | None:
    """Extrait le profil de jetons d'une configuration de dataset.

    Accepte la configuration à plat (``prompt_tokens``/``output_tokens``) ou
    enveloppée dans ``dataset_config``, comme les JSONB d'expérience. Renvoie
    ``None`` dès qu'un des deux nombres manque : un profil partiel fausserait
    le classifieur.
    """
    if not isinstance(config, Mapping):
        return None
    source: Mapping[str, Any] = config
    for key in ("dataset_config", "file_dataset"):
        nested = config.get(key)
        if isinstance(nested, Mapping):
            source = nested
            break
    prompt_tokens = _first_int(source.get("prompt_tokens"), source.get("input_tokens"))
    output_tokens = _first_int(source.get("output_tokens"))
    if prompt_tokens is None or output_tokens is None:
        return None
    return DatasetTokens(prompt_tokens=prompt_tokens, output_tokens=output_tokens)


# Les campagnes déjà enregistrées utilisaient les trois anciens profils.
# Conserver leur famille lors du rapprochement avec les nouveaux profils.
_LEGACY_PROFILE_SHAPES = {
    "balanced": (8192, 1024),
    "prefill_intensive": (32768, 256),
    "decode_intensive": (1024, 4096),
}


def workload_profile_family(tokens: DatasetTokens) -> str:
    """Classe un profil dans la forme de charge la plus proche.

    La distance est calculée sur les logarithmes des nombres de jetons, pour
    que les écarts relatifs comptent autant en entrée qu'en sortie. Les clés
    renvoyées sont celles de ``WORKLOAD_PATTERNS`` (008).
    """
    target = (
        math.log2(max(1, tokens.prompt_tokens)),
        math.log2(max(1, tokens.output_tokens)),
    )

    def distance(name: str) -> float:
        pattern = WORKLOAD_PATTERNS[name]
        shapes = ((pattern.prompt_tokens, pattern.output_tokens), _LEGACY_PROFILE_SHAPES[name])
        return min(
            math.hypot(target[0] - math.log2(prompt), target[1] - math.log2(output))
            for prompt, output in shapes
        )

    return min(WORKLOAD_PATTERNS, key=distance)


def _first_int(*values: object) -> int | None:
    """Premier entier convertible, sinon ``None``."""
    for value in values:
        if value is None or isinstance(value, bool):
            continue
        try:
            return int(str(value).strip())
        except (TypeError, ValueError):
            continue
    return None
