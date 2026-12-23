"""Réglages d'arrêt anticipé choisis sur la carte de banc.

L'arrêt anticipé coupe une échelle de concurrence après deux niveaux
consécutifs hors SLO (étape 023). La carte conserve le choix de l'opérateur,
pas les seuils résolus : RECOMMENDED suit le preset frontier, CUSTOM porte
ses deux seuils, DISABLED n'arrête jamais.
"""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field, model_validator

from apps.engine.models.sustainable_throughput import (
    EXPECTATIONS_BY_NAME,
    LatencyPerformanceExpectation,
)

__all__ = [
    "EarlyStopMode",
    "EarlyStopSettings",
    "early_stop_expectation_of",
]


class EarlyStopMode(StrEnum):
    """Politique d'arrêt anticipé d'une carte."""

    RECOMMENDED = "recommended"
    CUSTOM = "custom"
    DISABLED = "disabled"


class EarlyStopSettings(BaseModel):
    """Choix d'arrêt anticipé ; les seuils custom vont ensemble ou pas du tout."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    mode: EarlyStopMode = EarlyStopMode.RECOMMENDED
    custom_max_itl_ms: float | None = Field(default=None, gt=0)
    custom_min_prefill_tok_s: float | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def _validate_custom_thresholds(self) -> EarlyStopSettings:
        has_itl = self.custom_max_itl_ms is not None
        has_prefill = self.custom_min_prefill_tok_s is not None
        if has_itl != has_prefill:
            raise ValueError(
                "custom_max_itl_ms et custom_min_prefill_tok_s vont ensemble ou pas du tout"
            )
        if self.mode is EarlyStopMode.CUSTOM and not has_itl:
            raise ValueError("le mode custom exige les deux seuils")
        return self


def early_stop_expectation_of(
    settings: EarlyStopSettings,
) -> LatencyPerformanceExpectation | None:
    """Résout les seuils effectifs, ou ``None`` quand l'arrêt est désactivé.

    RECOMMENDED suit le preset frontier, comme la recommandation du tableau
    de bord ; CUSTOM construit une attente portant les deux seuils saisis.
    """
    if settings.mode is EarlyStopMode.DISABLED:
        return None
    if settings.mode is EarlyStopMode.RECOMMENDED:
        return EXPECTATIONS_BY_NAME["frontier"]
    # Le validateur garantit que les deux seuils sont présents en mode custom.
    assert settings.custom_max_itl_ms is not None
    assert settings.custom_min_prefill_tok_s is not None
    return LatencyPerformanceExpectation(
        name="custom",
        min_prefill_speed_tok_s=settings.custom_min_prefill_tok_s,
        max_itl_ms=settings.custom_max_itl_ms,
        description="Seuils personnalisés de la carte",
    )
