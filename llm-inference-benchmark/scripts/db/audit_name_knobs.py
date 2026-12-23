#!/usr/bin/env python3
"""Audit des « name knobs » avant de figer une identité d'expérience.

Un *name knob* est un paramètre d'exécution qui nomme un artefact (modèle servi,
tokenizer, révision, template de chat, adaptateur). Sa valeur change l'identité
de l'expérience et doit donc rester dans ``runtime_config``, le septième axe de
la clé canonique. Les marqueurs sans valeur (``trust_remote_code``,
``enforce_eager``, ...) sont retirés par politique : ils ne distinguent pas deux
identités comparables.

Le module est volontairement sans accès PostgreSQL. Il sert de porte d'entrée
avant un export, une migration ou une écriture de run.
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

__all__ = [
    "NAME_KNOBS",
    "NAME_KNOB_ALIASES",
    "VALUE_FREE_MARKERS",
    "NameKnobError",
    "NameKnobReport",
    "audit_name_knobs",
    "canonical_identity",
    "canonicalize_runtime_config",
    "is_name_knob",
    "normalize_knob_name",
]

#: Paramètres qui nomment un artefact et déterminent donc l'identité.
NAME_KNOBS: frozenset[str] = frozenset(
    {
        "base_model",
        "chat_template",
        "code_revision",
        "draft_model",
        "lora_modules",
        "model",
        "model_name",
        "revision",
        "served_model_name",
        "speculative_model",
        "tokenizer",
        "tokenizer_revision",
    }
)

#: Alias de ligne de commande et variantes camelCase acceptés.
NAME_KNOB_ALIASES: dict[str, str] = {
    "--base-model": "base_model",
    "--chat-template": "chat_template",
    "--code-revision": "code_revision",
    "--draft-model": "draft_model",
    "--lora-modules": "lora_modules",
    "--model": "model",
    "--model-name": "model_name",
    "--revision": "revision",
    "--served-model-name": "served_model_name",
    "--speculative-model": "speculative_model",
    "--tokenizer": "tokenizer",
    "--tokenizer-revision": "tokenizer_revision",
    "basemodel": "base_model",
    "chatTemplate": "chat_template",
    "codeRevision": "code_revision",
    "draftModel": "draft_model",
    "loraModules": "lora_modules",
    "modelName": "model_name",
    "servedModelName": "served_model_name",
    "speculativeModel": "speculative_model",
    "tokenizerRevision": "tokenizer_revision",
}

#: Marqueurs booléens sans contenu d'identité : retirés du runtime_config.
VALUE_FREE_MARKERS: frozenset[str] = frozenset(
    {
        "disable_log_requests",
        "enable_auto_tool_choice",
        "enforce_eager",
        "skip_tokenizer_init",
        "trust_remote_code",
    }
)

_NAME_SUFFIXES = ("_model", "_name", "_revision", "_template", "_tokenizer")


class NameKnobError(ValueError):
    """Un knob ambigu ou un marqueur porteur de valeur a été rencontré."""


@dataclass(frozen=True)
class NameKnobReport:
    """Résultat d'audit, sérialisable et sans valeur secrète."""

    retained: Mapping[str, Any] = field(default_factory=dict)
    dropped: tuple[str, ...] = ()
    name_knobs: tuple[str, ...] = ()

    def as_dict(self) -> dict[str, Any]:
        # Les valeurs des name knobs restent dans l'identité canonique mais ne
        # sortent jamais dans un rapport : elles peuvent nommer un artefact
        # privé ou embarquer un chemin de stockage.
        return {
            "retained": sorted(self.retained),
            "dropped": list(self.dropped),
            "name_knobs": list(self.name_knobs),
        }


def normalize_knob_name(name: str) -> str:
    """Normalise ``--served-model-name`` / ``servedModelName`` en snake_case."""
    text = str(name).strip()
    if text in NAME_KNOB_ALIASES:
        return NAME_KNOB_ALIASES[text]
    if text.startswith("--"):
        text = text[2:]
    text = text.replace("-", "_")
    out: list[str] = []
    for index, character in enumerate(text):
        if character.isupper() and index and text[index - 1] not in "_":
            out.append("_")
        out.append(character.lower())
    return "".join(out)


def is_name_knob(name: str) -> bool:
    """Vrai si le nom ressemble à un knob qui désigne un artefact."""
    normalized = normalize_knob_name(name)
    return normalized in NAME_KNOBS or normalized.endswith(_NAME_SUFFIXES)


def canonicalize_runtime_config(runtime_config: Mapping[str, Any]) -> dict[str, Any]:
    """Retourne le runtime_config canonique, ou refuse un knob non déclaré.

    Les marqueurs sans valeur sont supprimés. Un marqueur porteur d'une valeur
    non booléenne est ambigu et bloque l'audit : le retirer silencieusement
    pourrait fusionner deux expériences distinctes.
    """
    canonical: dict[str, Any] = {}
    campaign_recipe_present = any(
        normalize_knob_name(str(raw_name)) == "campaign_recipe_sha256"
        for raw_name in runtime_config
    )
    for raw_name, value in runtime_config.items():
        name = normalize_knob_name(str(raw_name))
        if name in VALUE_FREE_MARKERS:
            if value is not None and not isinstance(value, bool):
                raise NameKnobError(
                    f"marqueur sans valeur {normalize_knob_name(str(raw_name))!r} "
                    f"de type {type(value).__name__} : "
                    "identité ambiguë, résolution explicite requise"
                )
            # Le writer inclut enforce_eager, y compris False, dans le JSON
            # unique. Garder la clé exacte pour les campagnes épinglées sans
            # reclasser les anciens bundles qui la supprimaient.
            if name != "enforce_eager" or not campaign_recipe_present:
                continue
        if is_name_knob(name) and name not in NAME_KNOBS:
            raise NameKnobError(
                f"name knob inconnu {raw_name!r} : l'ajouter à NAME_KNOBS ou le retirer"
            )
        if name in canonical:
            # Même valeur ou non, deux écritures du même knob canonique rendent
            # la provenance ambiguë et masquent un éventuel doublon de source.
            raise NameKnobError(
                f"knob {name!r} défini deux fois : identité ambiguë, résolution explicite requise"
            )
        canonical[name] = value
    return canonical


def audit_name_knobs(runtime_config: Mapping[str, Any]) -> NameKnobReport:
    """Audite un runtime_config et renvoie les knobs retenus/retirés."""
    canonical = canonicalize_runtime_config(runtime_config)
    retained = {
        name: value for name, value in canonical.items() if is_name_knob(name) or name in NAME_KNOBS
    }
    dropped = tuple(
        sorted(
            normalize_knob_name(str(name))
            for name in runtime_config
            if normalize_knob_name(str(name)) in VALUE_FREE_MARKERS
            and normalize_knob_name(str(name)) not in canonical
        )
    )
    return NameKnobReport(
        retained=retained,
        dropped=dropped,
        name_knobs=tuple(sorted(retained)),
    )


def canonical_identity(experiment: Mapping[str, Any]) -> dict[str, Any]:
    """Construit les sept axes canoniques et vérifie que les knobs y figurent.

    ``runtime_config`` est canonicalisé (ordre des clés indépendant) puis inclus
    tel quel dans l'identité. Les name knobs retenus sont donc, par construction,
    reflétés dans l'identité ; un knob retiré ne peut pas modifier l'identité.
    """
    runtime_config = experiment.get("runtime_config", {})
    if not isinstance(runtime_config, Mapping):
        raise NameKnobError("runtime_config doit être un objet JSON")
    canonical_runtime = canonicalize_runtime_config(runtime_config)
    identity = {
        "model_name": experiment.get("model_name"),
        "gpu_type": experiment.get("gpu_type"),
        "num_gpus": experiment.get("num_gpus"),
        "max_system_replicas": experiment.get("max_system_replicas"),
        "runtime_version": experiment.get("runtime_version"),
        "dataset": experiment.get("dataset"),
        "runtime_config": json.loads(json.dumps(canonical_runtime, sort_keys=True)),
    }
    missing = [axis for axis, value in identity.items() if value in (None, "")]
    if missing:
        raise NameKnobError(f"identité incomplète : {', '.join(missing)}")
    return identity


def main(argv: list[str] | None = None) -> int:
    """Audite un fichier JSON contenant un runtime_config ou une expérience."""
    import argparse
    import sys
    from pathlib import Path

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path, help="fichier JSON à auditer")
    args = parser.parse_args(argv)
    document = json.loads(args.path.read_text(encoding="utf-8"))
    runtime_config = (
        document.get("runtime_config", document) if isinstance(document, dict) else None
    )
    if not isinstance(runtime_config, dict):
        print("audit: runtime_config objet requis", file=sys.stderr)
        return 2
    try:
        report = audit_name_knobs(runtime_config)
    except NameKnobError as error:
        print(f"audit refusé : {error}", file=sys.stderr)
        return 1
    print(json.dumps(report.as_dict(), indent=2, sort_keys=True, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
