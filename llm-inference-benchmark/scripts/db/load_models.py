#!/usr/bin/env python3
"""Charge ``data/models/models.json`` dans la table ``models``.

Le catalogue est la provenance autorisée : le script ne complète jamais un
modèle manquant et ne devine aucune valeur. Il valide la version de schéma,
prépare une ligne par modèle puis upsert par clé. Sans ``--apply``, il affiche
seulement le plan.
"""

from __future__ import annotations

import argparse
import json
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from apps.engine.infra.postgres import get_postgres_connection
from apps.engine.settings import ProjectSettings
from scripts.db.project_atlas import SOURCE, validate_projection

REPO_ROOT = Path(__file__).resolve().parents[2]
MODELS_FILE = REPO_ROOT / "data" / "models" / "models.json"
SUPPORTED_SCHEMA_VERSION = 1

COLUMNS: tuple[str, ...] = (
    "key",
    "company",
    "name",
    "hf_id",
    "revision",
    "license",
    "layout",
    "context_tokens",
    "total_b",
    "active_b",
    "family_total_b",
    "family_active_b",
    "baseline_tp",
    "headline",
    "recommended",
    "evidence_status",
    "parameter_count_note",
    "config_projection",
    "variants",
    "engine_reviews",
    "readme_md",
    "additional_readmes",
    "raw",
    "as_of",
    "schema_version",
    "atlas_commit",
)

JSON_COLUMNS: frozenset[str] = frozenset(
    {
        "headline",
        "recommended",
        "config_projection",
        "variants",
        "engine_reviews",
        "additional_readmes",
        "raw",
    }
)

UPSERT_SQL = f"""
INSERT INTO models ({", ".join(COLUMNS)})
VALUES ({", ".join("%s" for _ in COLUMNS)})
ON CONFLICT (key) DO UPDATE SET
{", ".join(f"{column} = EXCLUDED.{column}" for column in COLUMNS if column != "key")}
""".strip()


class ModelsLoadError(ValueError):
    """Le document de catalogue est incompatible ou incohérent."""


def _jsonb(value: Any) -> str | None:
    if value is None:
        return None
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _row(model: Mapping[str, Any], document: Mapping[str, Any]) -> dict[str, Any]:
    key = model.get("key")
    if not isinstance(key, str) or not key.strip():
        raise ModelsLoadError("un modèle sans clé ne peut pas être chargé")
    if document.get("source") == SOURCE:
        return dict(model)
    row: dict[str, Any] = {}
    for column in COLUMNS:
        if column == "raw":
            value: Any = dict(model)
        elif column == "as_of":
            value = document.get("as_of")
        elif column == "schema_version":
            value = document.get("schema_version")
        elif column == "atlas_commit":
            value = document.get("atlas_commit")
        else:
            value = model.get(column)
        row[column] = value
    return row


def model_rows(document: Mapping[str, Any]) -> list[dict[str, Any]]:
    """Valide le document et renvoie les lignes prêtes pour l'upsert."""
    if not isinstance(document, Mapping):
        raise ModelsLoadError("le catalogue doit être un objet JSON")
    version = document.get("schema_version")
    if version != SUPPORTED_SCHEMA_VERSION:
        raise ModelsLoadError(
            f"version de catalogue inconnue {version!r} (attendu {SUPPORTED_SCHEMA_VERSION})"
        )
    models = document.get("models")
    if not isinstance(models, Sequence) or isinstance(models, (str, bytes)):
        raise ModelsLoadError("models doit être une liste")
    if "mi355x_checkpoints" in document:
        raise ModelsLoadError("Utiliser scripts.db.project_atlas avant le chargement")
    if document.get("source") == SOURCE:
        try:
            validate_projection(document)
        except (ValueError, KeyError, TypeError, AttributeError) as error:
            raise ModelsLoadError(f"Projection Atlas invalide : {error}") from error
    elif any(
        isinstance(m, Mapping)
        and isinstance(m.get("raw"), Mapping)
        and "reference_configurations" in m["raw"]
        for m in models
    ):
        raise ModelsLoadError("Projection Atlas sans version reconnue")
    rows = [_row(model, document) for model in models]
    keys = [row["key"] for row in rows]
    if len(keys) != len(set(keys)):
        raise ModelsLoadError("clés de modèles dupliquées dans le catalogue")
    return rows


def _params(row: Mapping[str, Any]) -> tuple[Any, ...]:
    values: list[Any] = []
    for column in COLUMNS:
        value = row[column]
        values.append(_jsonb(value) if column in JSON_COLUMNS else value)
    return tuple(values)


def _execute(target: Any, rows: Sequence[Mapping[str, Any]]) -> None:
    cursor_factory = getattr(target, "cursor", None)
    if callable(cursor_factory):
        with cursor_factory() as cursor:
            for row in rows:
                cursor.execute(UPSERT_SQL, _params(row))
        commit = getattr(target, "commit", None)
        if callable(commit):
            commit()
        return
    for row in rows:
        target.execute(UPSERT_SQL, _params(row))


def load_models(
    target: Any,
    document: Mapping[str, Any] | None = None,
    *,
    apply: bool = False,
) -> list[dict[str, Any]]:
    """Prépare ou applique le chargement ; renvoie toujours les lignes validées."""
    if document is None:
        document = json.loads(MODELS_FILE.read_text(encoding="utf-8"))
    rows = model_rows(document)
    if not apply:
        return rows
    if hasattr(target, "postgres_dsn") or hasattr(target, "postgres_schema"):
        with get_postgres_connection(target) as connection:
            _execute(connection, rows)
    else:
        _execute(target, rows)
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, default=MODELS_FILE)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="affiche le plan (défaut)")
    mode.add_argument("--apply", action="store_true", help="écrit dans PostgreSQL")
    args = parser.parse_args(argv)
    document = json.loads(args.catalog.read_text(encoding="utf-8"))
    rows = model_rows(document)
    if not args.apply:
        print(f"plan : {len(rows)} modèles à upsert depuis {args.catalog.name}")
        for row in rows:
            print(f"  {row['key']}")
        return 0
    load_models(ProjectSettings(), document, apply=True)
    print(f"{len(rows)} modèles chargés")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
