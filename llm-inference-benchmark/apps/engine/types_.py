"""Types partagés des configurations de charge de travail et de performance."""

from typing import TypedDict


class WorkloadProfileRaw(TypedDict):
    """Profil de charge de travail brut, exprimé en nombre de jetons."""

    name: str
    prompt_tokens: int
    output_tokens: int
    description: str


class PerformanceModeRaw(TypedDict):
    """Mode de performance brut et ses seuils de latence."""

    name: str
    min_prefill: float
    max_itl: float
    description: str
