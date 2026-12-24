"""Conteneurs validés des datasets et de leurs overrides GuideLLM.

Ces objets décrivent uniquement la forme d'un workload : conversations,
tours, profil de tokens, préfixes partagés, pin SHA-256 des fichiers et
overrides de charge. Ils ne connaissent ni ordonnanceur, ni service, ni
fournisseur de stockage ; le registre (étape 017) les charge depuis
``config/datasets.yml`` et les passe au lanceur de banc.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

__all__ = [
    "Dataset",
    "DatasetConfig",
    "FileDatasetConfig",
    "GuidellmOverrides",
    "SyntheticTextPrefixBucketConfig",
]


class GuidellmOverrides(BaseModel):
    """Surcharges de charge appliquées à la spécification GuideLLM.

    Les valeurs absentes (``None``) gardent le réglage global du
    fichier GuideLLM ; ``warmup=0.0`` et ``cooldown=0.0`` désactivent
    explicitement ces phases.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    max_seconds: float | None = Field(default=None, gt=0)
    warmup: float | None = Field(default=None, ge=0)
    cooldown: float | None = Field(default=None, ge=0)
    requests_per_concurrency: dict[int, int] = Field(default_factory=dict)
    concurrencies: list[Annotated[int, Field(strict=True, gt=0)]] | None = Field(
        default=None, min_length=1, exclude_if=lambda value: value is None
    )
    sample_requests: int | None = Field(default=None, gt=0)
    extras: dict[str, Any] = Field(default_factory=dict)
    max_tokens: int | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def validate_concurrency_grid(self) -> Self:
        if self.concurrencies is not None:
            levels = set(self.concurrencies)
            if len(levels) != len(self.concurrencies):
                raise ValueError("concurrencies contient des doublons")
            if self.requests_per_concurrency and levels != set(self.requests_per_concurrency):
                raise ValueError("concurrencies et requests_per_concurrency doivent coïncider")
        return self

    @field_validator("requests_per_concurrency")
    @classmethod
    def validate_positive_requests_per_concurrency(cls, value: dict[int, int]) -> dict[int, int]:
        """Refuse les paliers de concurrence et les budgets non positifs."""
        if any(concurrency <= 0 or requests <= 0 for concurrency, requests in value.items()):
            raise ValueError(
                "requests_per_concurrency exige des clés et des valeurs strictement positives"
            )
        return value


class SyntheticTextPrefixBucketConfig(BaseModel):
    """Un groupe déterministe de préfixes partagés pour un dataset synthétique.

    Les trois champs reprennent le schéma GuideLLM : ``bucket_weight`` pondère
    le groupe dans la distribution, ``prefix_count`` fixe le nombre de
    préfixes distincts et ``prefix_tokens`` leur longueur en tokens. Aucun
    état d'exécution n'est stocké ici.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    bucket_weight: int = Field(default=100, gt=0)
    prefix_count: int = Field(default=1, ge=1)
    prefix_tokens: int = Field(default=0, ge=0)


class DatasetConfig(BaseModel):
    """Forme d'un dataset synthétique construit par le banc.

    ``turns`` compte les requêtes séquentielles d'une conversation ;
    ``conversations`` le nombre de conversations. Les champs de tokens
    suivent la distribution synthétique de GuideLLM (moyenne, écart-type,
    minimum, maximum) ; les réglages de distribution restent facultatifs.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    conversations: int = Field(gt=0)
    turns: int = Field(gt=0)
    prompt_tokens: int = Field(gt=0)
    prompt_tokens_stdev: int | None = Field(default=None, gt=0)
    prompt_tokens_min: int | None = Field(default=None, gt=0)
    prompt_tokens_max: int | None = Field(default=None, gt=0)
    output_tokens: int = Field(gt=0)
    output_tokens_stdev: int | None = Field(default=None, gt=0)
    output_tokens_min: int | None = Field(default=None, gt=0)
    output_tokens_max: int | None = Field(default=None, gt=0)
    prefix_buckets: list[SyntheticTextPrefixBucketConfig] = Field(default_factory=list)


class FileDatasetConfig(BaseModel):
    """Forme d'un dataset déjà construit, identifié par son empreinte SHA-256.

    Le fichier reste la seule source de contenu ; ce conteneur ne transporte
    qu'un pin de contenu et le profil attendu, jamais de chemin de stockage
    propre à un fournisseur.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    conversations: int = Field(gt=0)
    turns: int = Field(gt=0)
    expected_sha256: str = Field(pattern=r"^[0-9a-fA-F]{64}$")
    prompt_tokens: int = Field(gt=0)
    output_tokens: int = Field(gt=0)


class Dataset(BaseModel):
    """Dataset validé, synthétique ou fichier, avec ses overrides de charge.

    ``graded`` et ``is_run_by_default`` appartiennent au dataset lui-même :
    ils pilotent la sélection et le grading sans dépendre du registre.
    Exactement une des deux formes ``dataset_config`` ou ``file_dataset``
    doit être fournie ; ``guidellm_overrides`` est commune aux deux.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    graded: bool
    is_run_by_default: bool
    request_format: Literal["chat", "completion"] = "chat"
    unique_prompt_prefix: bool = False
    dataset_config: DatasetConfig | None = None
    file_dataset: FileDatasetConfig | None = None
    guidellm_overrides: GuidellmOverrides | None = None

    @model_validator(mode="after")
    def validate_exactly_one_dataset_shape(self) -> Self:
        """Impose exactement une forme : synthétique ou fichier."""
        if (self.dataset_config is None) == (self.file_dataset is None):
            raise ValueError(
                "exactement une forme de dataset est requise : dataset_config ou file_dataset"
            )
        return self

    @model_validator(mode="after")
    def reject_unique_prompt_prefix_with_shared_prefixes(self) -> Self:
        """Interdit les préfixes partagés quand chaque prompt doit être unique.

        Un dataset à prompt unique ne peut ni réutiliser des buckets de
        préfixes partagés ni dérouler plusieurs tours, puisque l'historique
        d'une conversation partagerait alors le préfixe des tours suivants.
        """
        if not self.unique_prompt_prefix:
            return self

        if self.dataset_config is not None and self.dataset_config.prefix_buckets:
            raise ValueError("unique_prompt_prefix est incompatible avec des préfixes partagés")

        turns = (
            self.dataset_config.turns
            if self.dataset_config is not None
            else self.file_dataset.turns
            if self.file_dataset is not None
            else 0
        )
        if turns > 1:
            raise ValueError("unique_prompt_prefix exige turns == 1")
        return self
