"""Cartes de forme des workloads du tableau de bord.

Les cartes sont une projection des datasets déclarés par 017. Le registre
figé reste la seule source des budgets et des pins ; ce module ne fait que
présenter la géométrie d'une charge. La carte historique
``in-avg-8000-out-500`` est ajoutée après les douze workloads du registre :
elle conserve un profil moyen de 8 000 jetons d'entrée et 500 de sortie pour
les comparaisons antérieures au registre v3.
"""

from __future__ import annotations

from collections.abc import Mapping
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from apps.engine.constants import DATASETS_SETTINGS_PATH
from apps.engine.constants import FOCUS_PROFILE as FOCUS_PROFILE_NAME
from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml
from apps.engine.domains.benchmarks.datasets_v3.perf_workloads import (
    PERF_WORKLOAD_SHAPES,
    SharedPrefixShape,
)
from apps.engine.models.dataset import Dataset, DatasetConfig

__all__ = [
    "FOCUS_PROFILE",
    "FOCUS_PROFILE_NAME",
    "DatasetCard",
    "PrefixBucket",
    "build_dataset_cards",
    "get_dataset_cards",
]


class PrefixBucket(BaseModel):
    """Préfixe partagé d'une charge, avec son poids éventuel."""

    model_config = ConfigDict(extra="ignore", frozen=True)

    prefix_tokens: int = Field(default=0, ge=0)
    prefix_count: int = Field(default=1, ge=1)
    bucket_weight: int = Field(default=100, gt=0, exclude=True)

    @property
    def name(self) -> str:
        """Libellé stable du bucket, utilisé par les tableaux de page."""
        return f"{self.prefix_tokens}x{self.prefix_count}"

    @property
    def tokens(self) -> int:
        """Alias de ``prefix_tokens``."""
        return self.prefix_tokens

    @property
    def count(self) -> int:
        """Alias de ``prefix_count``."""
        return self.prefix_count

    @property
    def weight(self) -> int:
        """Alias de ``bucket_weight``."""
        return self.bucket_weight


class DatasetCard(BaseModel):
    """Forme visible d'un workload : tokens par tour, tours et préfixes."""

    model_config = ConfigDict(extra="ignore", frozen=True)

    name: str
    label: str = ""
    description: str = ""
    prompt_tokens: int | None = Field(default=None, ge=0)
    output_tokens: int | None = Field(default=None, ge=0)
    turns: int = Field(default=1, ge=1)
    conversations: int | None = Field(default=None, ge=1)
    prefix_buckets: list[PrefixBucket] = Field(default_factory=list)
    graded: bool = False
    is_run_by_default: bool = False
    request_format: str = "chat"
    unique_prompt_prefix: bool = False
    source: str = "registry"

    @property
    def total_tokens(self) -> int | None:
        """Nombre de jetons d'un tour complet, si les deux bornes existent."""
        if self.prompt_tokens is None or self.output_tokens is None:
            return None
        return self.prompt_tokens + self.output_tokens


#: Carte synthétique conservée pour les campagnes antérieures au registre v3.
FOCUS_PROFILE = DatasetCard(
    name=FOCUS_PROFILE_NAME,
    label="Focus 8k / 500",
    description=(
        "Profil historique moyen de 8 000 jetons d'entrée et 500 jetons de "
        "sortie, conservé pour comparer les campagnes antérieures au registre v3."
    ),
    prompt_tokens=8000,
    output_tokens=500,
    turns=1,
    conversations=4000,
    source="legacy",
)


def get_dataset_cards(path: str | Path | Any | None = None) -> list[DatasetCard]:
    """Renvoie les cartes du registre, puis la carte historique.

    ``path`` accepte un chemin, un objet de réglages portant
    ``datasets_settings_path`` ou rien (le fichier figé de 017). Le registre
    est lu à chaque appel : les cartes ne sont pas un cache de résultats.
    """
    registry_path = _registry_path(path)
    datasets = load_datasets_from_yml(registry_path)
    return build_dataset_cards(datasets)


def build_dataset_cards(
    datasets: Mapping[str, Dataset] | Any | None = None,
    *,
    include_focus_profile: bool = True,
) -> list[DatasetCard]:
    """Projette un registre déjà chargé en cartes de page.

    Un objet de réglages est accepté pour les appelants qui le transmettent
    par erreur à la place du registre ; dans ce cas le registre est relu.
    """
    if datasets is None:
        datasets = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    elif not isinstance(datasets, Mapping):
        datasets = load_datasets_from_yml(_registry_path(datasets))
    cards: list[DatasetCard] = []
    for name, dataset in datasets.items():
        cards.append(_card_of(name, dataset))
    if include_focus_profile and all(card.name != FOCUS_PROFILE_NAME for card in cards):
        cards.append(FOCUS_PROFILE.model_copy())
    return cards


def _card_of(name: str, dataset: Dataset) -> DatasetCard:
    shape = dataset.dataset_config
    file_shape = dataset.file_dataset
    if shape is not None:
        prompt_tokens = shape.prompt_tokens
        output_tokens = shape.output_tokens
        turns = shape.turns
        conversations = shape.conversations
    elif file_shape is not None:
        prompt_tokens = file_shape.prompt_tokens
        output_tokens = file_shape.output_tokens
        turns = file_shape.turns
        conversations = file_shape.conversations
    else:
        prompt_tokens = output_tokens = None
        turns = 1
        conversations = None
    buckets = _prefix_buckets(name, shape)
    return DatasetCard(
        name=name,
        label=_label_of(name),
        description=_description_of(name),
        prompt_tokens=prompt_tokens,
        output_tokens=output_tokens,
        turns=turns,
        conversations=conversations,
        prefix_buckets=buckets,
        graded=dataset.graded,
        is_run_by_default=dataset.is_run_by_default,
        request_format=dataset.request_format,
        unique_prompt_prefix=dataset.unique_prompt_prefix,
        source="registry",
    )


def _prefix_buckets(name: str, shape: DatasetConfig | None) -> list[PrefixBucket]:
    if shape is not None and shape.prefix_buckets:
        return [
            PrefixBucket(
                prefix_tokens=bucket.prefix_tokens,
                prefix_count=bucket.prefix_count,
                bucket_weight=bucket.bucket_weight,
            )
            for bucket in shape.prefix_buckets
        ]
    perf_shape = PERF_WORKLOAD_SHAPES.get(name)
    shared = perf_shape.shared_prefix if perf_shape is not None else None
    if isinstance(shared, SharedPrefixShape):
        return [
            PrefixBucket(
                prefix_tokens=shared.prefix_tokens,
                prefix_count=shared.prefix_count,
            )
        ]
    return []


def _registry_path(value: Any) -> Path:
    if value is None:
        return DATASETS_SETTINGS_PATH
    if isinstance(value, (str, Path)):
        return Path(value)
    for name in ("datasets_settings_path", "datasets_path", "DATASETS_SETTINGS_PATH"):
        candidate = getattr(value, name, None)
        if candidate:
            return Path(candidate)
    return DATASETS_SETTINGS_PATH


def _label_of(name: str) -> str:
    return name.replace("-", " ").replace("_", " ").strip().capitalize()


def _description_of(name: str) -> str:
    if name.startswith("prefill-intensive-"):
        context = name.removeprefix("prefill-intensive-").removesuffix("-for-slo-threshold")
        return f"Charge d'entrée {context} pour éprouver le seuil de préremplissage."
    if name.startswith("agentic-code-long"):
        return "Conversations agentiques longues avec préfixe partagé."
    if name == "agentic-code":
        return "Conversations agentiques multi-tours avec préfixe partagé."
    if name == "chatbot-multiturn":
        return "Conversations de chatbot multi-tours avec préfixe partagé."
    if name.startswith("unique-prompts"):
        return "Prompts uniques, sans préfixe partagé."
    return ""
