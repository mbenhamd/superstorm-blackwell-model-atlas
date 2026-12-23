#!/usr/bin/env python3
"""Canonise les ``model_name`` vers les clés du catalogue de modèles.

Les noms historiques (nom commercial, identifiant Hugging Face, variante)
peuvent désigner le même artefact. La migration ne devine jamais : chaque nom
doit correspondre à une clé, un nom ou un ``hf_id`` du catalogue. Après
mapping, une collision à sept axes bloque toute écriture.

Dry-run par défaut ; sous verrou de table, avec table de sauvegarde.
"""

from __future__ import annotations

import argparse
import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from apps.engine.infra.postgres import get_postgres_connection
from apps.engine.settings import ProjectSettings
from scripts.db.audit_name_knobs import canonicalize_runtime_config
from scripts.db.migrate_runtime_config_key import jsonb_identity_key

REPO_ROOT = Path(__file__).resolve().parents[2]
CATALOG_FILE = REPO_ROOT / "data" / "models" / "models.json"
TABLE = "experiments"
BACKUP_TABLE = "experiments_backup_model_name_v1"
LOCK_KEY = 0x052_2026_02


class ModelNameMigrationError(ValueError):
    """Un nom ne peut pas être canonisé sans ambiguïté."""


def normalize_model_name(value: str) -> str:
    text = value.strip().lower().replace("_", "-").replace(" ", "-")
    while "--" in text:
        text = text.replace("--", "-")
    return text.strip("-")


def _aliases_of(model: Mapping[str, Any]) -> set[str]:
    aliases: set[str] = set()
    for key in ("key", "name", "hf_id"):
        value = model.get(key)
        if isinstance(value, str) and value.strip():
            aliases.add(normalize_model_name(value))
            if "/" in value:
                aliases.add(normalize_model_name(value.rsplit("/", 1)[-1]))
    variants = model.get("variants")
    if isinstance(variants, list):
        for variant in variants:
            if isinstance(variant, Mapping):
                hf_id = variant.get("hf_id")
                if isinstance(hf_id, str) and hf_id.strip():
                    aliases.add(normalize_model_name(hf_id))
                    aliases.add(normalize_model_name(hf_id.rsplit("/", 1)[-1]))
    return aliases


@dataclass(frozen=True)
class AliasIndex:
    """Alias non ambigus, identifiants exacts et alias conflictuels séparés."""

    exact: Mapping[str, str]
    aliases: Mapping[str, str]
    ambiguous: Mapping[str, tuple[str, ...]]


def build_alias_index(document: Mapping[str, Any]) -> AliasIndex:
    models = document.get("models")
    if not isinstance(models, list):
        raise ModelNameMigrationError("catalogue models.json invalide")
    exact: dict[str, str] = {}
    owners: dict[str, set[str]] = {}
    for model in models:
        if not isinstance(model, Mapping):
            raise ModelNameMigrationError("entrée de catalogue non objet")
        key = model.get("key")
        if not isinstance(key, str) or not key:
            raise ModelNameMigrationError("modèle sans clé")
        normalized_key = normalize_model_name(key)
        existing_key = exact.get(normalized_key)
        if existing_key is not None and existing_key != key:
            raise ModelNameMigrationError(f"clé de catalogue dupliquée : {key!r}")
        exact[normalized_key] = key
        for alias in _aliases_of(model):
            owners.setdefault(alias, set()).add(key)
    ambiguous = {alias: tuple(sorted(keys)) for alias, keys in owners.items() if len(keys) > 1}
    aliases = {
        alias: next(iter(keys))
        for alias, keys in owners.items()
        if len(keys) == 1 and alias not in exact
    }
    return AliasIndex(exact=exact, aliases=aliases, ambiguous=ambiguous)


def build_aliases(document: Mapping[str, Any]) -> dict[str, str]:
    """Vue plate rétrocompatible ; les alias ambigus restent hors de la vue."""
    index = build_alias_index(document)
    return {**index.exact, **index.aliases}


def canonical_model_name(value: str, aliases: Mapping[str, str] | AliasIndex) -> str:
    index = aliases if isinstance(aliases, AliasIndex) else AliasIndex({}, aliases, {})
    normalized = normalize_model_name(value)
    exact = index.exact.get(normalized)
    if exact is not None:
        return exact
    ambiguous = index.ambiguous.get(normalized)
    if ambiguous is not None:
        raise ModelNameMigrationError(
            f"alias {value!r} ambigu entre {', '.join(ambiguous)} ; utiliser un identifiant exact"
        )
    target = index.aliases.get(normalized)
    if target is None:
        raise ModelNameMigrationError(
            f"nom de modèle inconnu {value!r} : l'ajouter au catalogue, ne pas deviner"
        )
    return target


def _rows(connection: Any) -> list[dict[str, Any]]:
    from psycopg.rows import dict_row

    cursor = connection.cursor(row_factory=dict_row)
    cursor.execute(
        f"""
        SELECT id, model_name, gpu_type, num_gpus, max_system_replicas,
               runtime_version, dataset, runtime_config
        FROM {TABLE}
        ORDER BY id
        """
    )
    return [dict(row) for row in cursor.fetchall() or []]


def plan(connection: Any, aliases: Mapping[str, str] | AliasIndex) -> dict[str, Any]:
    rows = _rows(connection)
    seen: dict[tuple[Any, ...], Any] = {}
    collisions: list[tuple[Any, ...]] = []
    updates: list[dict[str, Any]] = []
    for row in rows:
        target = canonical_model_name(str(row["model_name"]), aliases)
        config = row.get("runtime_config")
        if not isinstance(config, Mapping):
            raise ModelNameMigrationError(f"runtime_config non objet pour id={row.get('id')}")
        canonical_config = jsonb_identity_key(canonicalize_runtime_config(config))
        key = (
            target,
            row["gpu_type"],
            row["num_gpus"],
            row["max_system_replicas"],
            row["runtime_version"],
            row["dataset"],
            canonical_config,
        )
        if key in seen:
            collisions.append((seen[key], row["id"]))
        else:
            seen[key] = row["id"]
        if target != row["model_name"]:
            updates.append({"id": row["id"], "from": row["model_name"], "to": target})
    return {
        "rows": len(rows),
        "updates": updates,
        "collisions": collisions,
        "backup_table": BACKUP_TABLE,
    }


def _create_backup(cursor: Any, updates: Sequence[Mapping[str, Any]]) -> bool:
    """Crée une sauvegarde unique avant la première écriture.

    Une table existante peut contenir l'état d'une migration antérieure ; la
    réutiliser rendrait la restauration ambiguë. Le nom fixe est donc refusé
    dès qu'il est déjà présent, et aucune sauvegarde n'est créée sans écriture.
    """
    if not updates:
        return False
    existing = cursor.execute("SELECT to_regclass(%s) AS relation", (BACKUP_TABLE,)).fetchone()
    if existing is not None and existing.get("relation") is not None:
        raise ModelNameMigrationError(
            f"table de sauvegarde déjà présente : {BACKUP_TABLE} ; migration refusée"
        )
    cursor.execute(f"CREATE TABLE {BACKUP_TABLE} AS TABLE {TABLE}")
    return True


def migrate(
    connection: Any, aliases: Mapping[str, str] | AliasIndex, *, apply: bool = False
) -> dict[str, Any]:
    report = plan(connection, aliases)
    if not apply:
        return report
    if report["collisions"]:
        raise ModelNameMigrationError("collision à sept axes après mapping ; migration refusée")
    from psycopg.rows import dict_row

    cursor = connection.cursor(row_factory=dict_row)
    cursor.execute("SELECT pg_advisory_xact_lock(%s)", (LOCK_KEY,))
    # Le verrou consultatif ne coordonne que les migrations. SHARE ROW
    # EXCLUSIVE bloque INSERT, UPDATE et DELETE des écrivains pendant le
    # re-plan et les mises à jour, tout en laissant les lectures se poursuivre.
    cursor.execute(f"LOCK TABLE {TABLE} IN SHARE ROW EXCLUSIVE MODE")
    report = plan(connection, aliases)
    if report["collisions"]:
        raise ModelNameMigrationError("collision apparue pendant la migration")
    backup_created = _create_backup(cursor, report["updates"])
    report["backup_created"] = backup_created
    for update in report["updates"]:
        cursor.execute(
            f"UPDATE {TABLE} SET model_name = %s, updated_at = NOW() WHERE id = %s",
            (update["to"], update["id"]),
        )
    commit = getattr(connection, "commit", None)
    if callable(commit):
        commit()
    report["applied_at"] = datetime.now(UTC).isoformat()
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, default=CATALOG_FILE)
    parser.add_argument("--dry-run", action="store_true", help="affiche le plan (défaut)")
    parser.add_argument("--apply", action="store_true", help="exécute la migration")
    args = parser.parse_args(argv)
    document = json.loads(args.catalog.read_text(encoding="utf-8"))
    aliases = build_alias_index(document)
    with get_postgres_connection(ProjectSettings()) as connection:
        try:
            report = migrate(connection, aliases, apply=args.apply)
        except ModelNameMigrationError as error:
            print(f"migration refusée : {error}")
            return 1
    print(json.dumps(report, indent=2, ensure_ascii=False, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
