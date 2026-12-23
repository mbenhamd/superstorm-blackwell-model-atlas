"""Cartes de modèles et variantes du catalogue, indépendantes du service.

Le catalogue est une projection validée de ``data/models/models.json`` : une
carte par famille, une variante par artefact de poids. Aucun champ ne décrit
un compte, un site, un déploiement ou une API de fournisseur ; les identités
de modèle restent des clés et des identifiants Hugging Face.
"""

from __future__ import annotations

import re
from datetime import date
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, model_validator

__all__ = [
    "BENCHMARK_NAME_ALIASES",
    "ModelCard",
    "ModelVariant",
    "model_for_benchmark_name",
    "normalize_model_key",
]

#: Noms servis par le banc qui ne sont pas la clé canonique du catalogue.
#: La valeur est la liste des alias du modèle canonique.
BENCHMARK_NAME_ALIASES: dict[str, list[str]] = {
    "gemma-4-31b-it": ["gemma-4-31b-no-spec"],
}

_MULTIPLE_DASHES = re.compile(r"-{2,}")


class ModelVariant(BaseModel):
    """Un artefact de poids mesurable d'une famille de modèles.

    ``hf_id`` reste facultatif au sens de la valeur : certains artefacts
    internes n'ont pas de dépôt Hugging Face, mais le champ doit être présent
    dans le document source.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    key: str
    hf_id: str | None
    precision: str
    revision: str | None = Field(default=None, pattern=r"^[a-f0-9]{40}$")
    status: str

    @model_validator(mode="after")
    def require_published_identity(self) -> ModelVariant:
        if self.revision and not (self.hf_id or "").strip():
            raise ValueError("A revision requires a published artifact")
        return self


class ModelCard(BaseModel):
    """Carte validée d'une famille de modèles.

    Les champs de provenance (``config_projection``, ``engine_reviews``,
    ``additional_readmes`` et ``raw``) restent des structures opaques : ils
    sont recopiés depuis le catalogue sans être interprétés ici. ``as_of``
    est la date de validité du document, ``schema_version`` et
    ``atlas_commit`` identifient la révision qui l'a produit.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    key: str
    company: str
    name: str
    hf_id: str
    revision: str
    license: str
    layout: str
    total_b: float | None
    active_b: float | None
    family_total_b: float | None
    family_active_b: float | None
    context_tokens: int
    parameter_count_note: str | None
    evidence_status: str
    variants: list[ModelVariant]
    readme_md: str | None
    baseline_tp: int | None
    headline: str
    recommended: str
    config_projection: dict[str, Any]
    engine_reviews: dict[str, Any]
    additional_readmes: list[Any]
    raw: dict[str, Any]
    as_of: date
    schema_version: int
    atlas_commit: str


def normalize_model_key(value: str) -> str:
    """Normalise une clé de modèle en minuscules avec des tirets uniques.

    Les points, les soulignés et les espaces deviennent des tirets ; les
    tirets consécutifs sont réduits et les séparateurs de bord sont retirés.
    """
    normalized = re.sub(r"[\s._]+", "-", value.strip().lower())
    normalized = _MULTIPLE_DASHES.sub("-", normalized)
    return normalized.strip("-")


def _normalize_benchmark_name(value: str) -> str:
    """Applique la normalisation réduite des noms servis par le banc."""
    normalized = value.strip().lower().replace(".", "-")
    normalized = _MULTIPLE_DASHES.sub("-", normalized)
    return normalized.strip("-")


def _candidate_present(value: str, candidate: str) -> bool:
    """Cherche un candidat sur une frontière de segment (``-`` ou ``/``)."""
    start = 0
    while True:
        index = value.find(candidate, start)
        if index < 0:
            return False
        before = value[index - 1] if index else ""
        after_index = index + len(candidate)
        after = value[after_index] if after_index < len(value) else ""
        if (not before or before in "-/") and (not after or after in "-/"):
            return True
        start = index + 1


def model_for_benchmark_name(name: str) -> str:
    """Résout un nom de modèle mesuré vers sa clé canonique de catalogue.

    Les points deviennent des tirets et la casse est abaissée. La clé
    canonique et ses alias sont candidats ; le candidat le plus long trouvé
    sur une frontière de segment gagne. Sans correspondance, le nom normalisé
    est renvoyé tel quel, ce qui laisse l'appelant décider de l'ignorer.
    """
    normalized = _normalize_benchmark_name(name)
    matches: list[tuple[int, str, str]] = []
    for canonical_key, aliases in BENCHMARK_NAME_ALIASES.items():
        for candidate in (canonical_key, *aliases):
            normalized_candidate = _normalize_benchmark_name(candidate)
            if _candidate_present(normalized, normalized_candidate):
                matches.append((len(normalized_candidate), normalized_candidate, canonical_key))
    if not matches:
        return normalized
    return max(matches)[2]
