#!/usr/bin/env python3
"""Migre la clé d'identité des expériences vers ``runtime_config`` canonique.

La migration est dry-run par défaut. Sous verrou consultatif et dans une seule
transaction, elle : canonise chaque ``runtime_config`` (retrait des marqueurs
sans valeur), vérifie qu'aucune collision à sept axes n'apparaît, crée une
table de sauvegarde, met à jour les configurations modifiées puis crée l'index
unique. Aucune ligne n'est supprimée et aucun ancien index n'est supprimé.
"""

from __future__ import annotations

import argparse
import json
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from apps.engine.infra.postgres import get_postgres_connection
from apps.engine.models.run_identity import _normalize_amendments
from apps.engine.settings import ProjectSettings
from scripts.db.audit_name_knobs import NameKnobError, canonicalize_runtime_config

TABLE = "experiments"
BACKUP_TABLE = "experiments_backup_runtime_config_v1"
NEW_INDEX = "experiments_seven_axis_runtime_config_key"
LOCK_KEY = 0x052_2026_01
IDENTITY_COLUMNS = (
    "model_name",
    "gpu_type",
    "num_gpus",
    "max_system_replicas",
    "runtime_version",
    "dataset",
    "runtime_config",
)


class MigrationError(ValueError):
    """La migration ne peut pas être appliquée sans perte ou ambiguïté."""


def _decimal_text(value: Decimal) -> str:
    """Texte JSON exact d'un Decimal, sans arrondi de contexte."""
    if not value.is_finite():
        raise MigrationError("nombre JSON non fini dans runtime_config")
    sign, digits, exponent = value.as_tuple()
    if not isinstance(exponent, int):
        raise MigrationError("exposant décimal invalide dans runtime_config")
    significant = list(digits)
    while len(significant) > 1 and significant[-1] == 0:
        significant.pop()
        exponent += 1
    if not any(significant):
        return "0"
    text = "".join(str(digit) for digit in significant)
    if exponent >= 0:
        text += "0" * exponent
    else:
        point = len(text) + exponent
        if point > 0:
            text = text[:point] + "." + text[point:]
        else:
            text = "0." + "0" * (-point) + text
    return ("-" if sign else "") + text


def _canonical_json_value(value: Any) -> str:
    if isinstance(value, Mapping):
        return (
            "{"
            + ",".join(
                f"{json.dumps(str(key), ensure_ascii=False)}:{_canonical_json_value(item)}"
                for key, item in sorted(value.items(), key=lambda pair: str(pair[0]))
            )
            + "}"
        )
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(_canonical_json_value(item) for item in value) + "]"
    if isinstance(value, Decimal):
        return _decimal_text(value)
    if isinstance(value, float):
        if not value == value or value in (float("inf"), float("-inf")):
            raise MigrationError("nombre JSON non fini dans runtime_config")
        return json.dumps(value, ensure_ascii=False, allow_nan=False)
    if isinstance(value, (str, int, bool)) or value is None:
        return json.dumps(value, ensure_ascii=False)
    raise MigrationError(f"valeur JSON non sérialisable : {type(value).__name__}")


def canonical_json(value: Any) -> str:
    """Sérialisation canonique exacte, Decimal compris."""
    return _canonical_json_value(value)


def _decimal_key(value: Decimal) -> tuple[int, tuple[int, ...], int]:
    """Clé numérique exacte : 1, 1.0 et 1e0 donnent la même clé."""
    if not value.is_finite():
        raise MigrationError("nombre JSON non fini dans runtime_config")
    sign, digits, exponent = value.as_tuple()
    if not isinstance(exponent, int):
        raise MigrationError("exposant décimal invalide dans runtime_config")
    significant = list(digits)
    while len(significant) > 1 and significant[-1] == 0:
        significant.pop()
        exponent += 1
    if not any(significant):
        return (0, (0,), 0)
    return (int(sign), tuple(significant), exponent)


def jsonb_identity_key(value: Any) -> Any:
    """Clé hashable qui reproduit l'égalité JSONB, notamment 1 == 1.0.

    PostgreSQL stocke les nombres JSONB en ``numeric`` : l'ordre des clés est
    ignoré et deux écritures numériquement égales sont égales, même si leur
    texte diffère. Une comparaison de chaînes JSON laisserait passer une
    collision que l'index UNIQUE refuserait ensuite. Les nombres sont donc
    ramenés à un ``Decimal`` normalisé et les objets à des tuples triés.
    """
    if value is None:
        return ("null", None)
    if isinstance(value, bool):
        return ("bool", value)
    if isinstance(value, (int, float, Decimal)):
        number = Decimal(str(value))
        return ("number", _decimal_key(number))
    if isinstance(value, str):
        return ("string", value)
    if isinstance(value, (list, tuple)):
        return ("array", tuple(jsonb_identity_key(item) for item in value))
    if isinstance(value, Mapping):
        return (
            "object",
            tuple(sorted((str(key), jsonb_identity_key(item)) for key, item in value.items())),
        )
    raise MigrationError(f"valeur JSON non supportée : {type(value).__name__}")


def _runtime_config_for_key(row: Mapping[str, Any]) -> Mapping[str, Any]:
    """Relit le JSONB en texte pour conserver les décimales exactes."""
    text = row.get("runtime_config_text")
    if text is None:
        config = row.get("runtime_config")
        if not isinstance(config, Mapping):
            raise MigrationError(f"runtime_config non objet pour id={row.get('id')}")
        return config
    try:
        config = json.loads(str(text), parse_float=Decimal)
    except json.JSONDecodeError as error:
        raise MigrationError(f"runtime_config JSON invalide pour id={row.get('id')}") from error
    if not isinstance(config, Mapping):
        raise MigrationError(f"runtime_config non objet pour id={row.get('id')}")
    return config


def _cursor(connection: Any) -> Any:
    from psycopg.rows import dict_row

    return connection.cursor(row_factory=dict_row)


def read_unique_indexes(connection: Any) -> list[dict[str, Any]]:
    cursor = _cursor(connection)
    cursor.execute(
        """
        SELECT i.indexrelid::regclass::text AS index_name,
               i.indisunique AS is_unique,
               i.indisvalid AS is_valid,
               i.indisready AS is_ready,
               i.indpred IS NOT NULL AS is_partial,
               i.indexprs IS NOT NULL AS has_expressions,
               array_agg(a.attname ORDER BY key.ord) AS columns
        FROM pg_index i
        JOIN pg_class t ON t.oid = i.indrelid
        JOIN LATERAL unnest(i.indkey::smallint[]) WITH ORDINALITY
             AS key(attnum, ord) ON TRUE
        LEFT JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = key.attnum
        WHERE t.relname = %s
          AND t.relnamespace = current_schema()::regnamespace
          AND key.ord <= i.indnkeyatts
        GROUP BY i.indexrelid, i.indisunique, i.indisvalid, i.indisready,
                 (i.indpred IS NOT NULL), (i.indexprs IS NOT NULL)
        ORDER BY i.indexrelid
        """,
        (TABLE,),
    )
    return [dict(row) for row in cursor.fetchall() or []]


def _index_is_identity(row: Mapping[str, Any]) -> bool:
    return (
        bool(row.get("is_unique"))
        and bool(row.get("is_valid", True))
        and bool(row.get("is_ready", True))
        and not bool(row.get("is_partial", False))
        and not bool(row.get("has_expressions", False))
        and tuple(row.get("columns") or ()) == IDENTITY_COLUMNS
    )


def already_migrated(connection: Any) -> bool:
    return any(_index_is_identity(row) for row in read_unique_indexes(connection))


def canonical_rows(connection: Any) -> tuple[list[dict[str, Any]], list[tuple[Any, ...]]]:
    """Renvoie les lignes canonisées et les collisions détectées."""
    cursor = _cursor(connection)
    cursor.execute(
        f"""
        SELECT id, model_name, gpu_type, num_gpus, max_system_replicas,
               runtime_version, dataset, runtime_config,
               runtime_config::text AS runtime_config_text
        FROM {TABLE}
        ORDER BY id
        """
    )
    rows: list[dict[str, Any]] = []
    seen: dict[tuple[Any, ...], Any] = {}
    collisions: list[tuple[Any, ...]] = []
    for raw in cursor.fetchall() or []:
        row = dict(raw)
        config = row.get("runtime_config")
        if not isinstance(config, Mapping):
            raise MigrationError(f"runtime_config non objet pour id={row.get('id')}")
        exact_config = _runtime_config_for_key(row)
        try:
            canonical = canonicalize_runtime_config(exact_config)
            canonical = {
                k: list(_normalize_amendments(v)) if k == "request_body_amendments" else v
                for k, v in canonical.items()
                if v is not None
            }
        except (NameKnobError, ValueError) as error:
            raise MigrationError(
                f"runtime_config invalide pour id={row.get('id')}: {error}"
            ) from error
        row["runtime_config_raw"] = exact_config
        row["runtime_config_canonical"] = canonical
        row["runtime_config_json"] = canonical_json(canonical)
        key = (
            row["model_name"],
            row["gpu_type"],
            row["num_gpus"],
            row["max_system_replicas"],
            row["runtime_version"],
            row["dataset"],
            jsonb_identity_key(canonical),
        )
        if key in seen:
            collisions.append((seen[key], row["id"]))
        else:
            seen[key] = row["id"]
        rows.append(row)
    return rows, collisions


def plan(connection: Any) -> dict[str, Any]:
    rows, collisions = canonical_rows(connection)
    changed = [
        row
        for row in rows
        if canonical_json(row.get("runtime_config_raw", row.get("runtime_config")))
        != row["runtime_config_json"]
    ]
    return {
        "already_migrated": already_migrated(connection),
        "rows": len(rows),
        "changed": len(changed),
        "collisions": collisions,
        "backup_table": BACKUP_TABLE,
        "index": NEW_INDEX,
    }


def _create_backup(cursor: Any, changed: Sequence[Mapping[str, Any]]) -> bool:
    """Crée une sauvegarde unique avant la première écriture.

    Une table existante peut contenir l'état d'une migration antérieure ; la
    réutiliser rendrait la restauration ambiguë. Le nom fixe est donc refusé
    dès qu'il est déjà présent, et aucune sauvegarde n'est créée sans écriture.
    """
    if not changed:
        return False
    existing = cursor.execute("SELECT to_regclass(%s) AS relation", (BACKUP_TABLE,)).fetchone()
    if existing is not None and existing.get("relation") is not None:
        raise MigrationError(
            f"table de sauvegarde déjà présente : {BACKUP_TABLE} ; migration refusée"
        )
    cursor.execute(f"CREATE TABLE {BACKUP_TABLE} AS TABLE {TABLE}")
    return True


def migrate(connection: Any, *, apply: bool = False) -> dict[str, Any]:
    report = plan(connection)
    if not apply:
        return report
    if report["collisions"]:
        raise MigrationError(
            f"{len(report['collisions'])} collision(s) à sept axes après canonisation ; "
            "résolution manuelle requise"
        )
    # Un index déjà présent ne prouve pas que les configurations sont
    # canoniques : la migration doit encore valider les collisions et appliquer
    # les mises à jour nécessaires. Le verrou est posé avant de conclure au
    # no-op, sinon un écrivain concurrent peut insérer entre le plan et la
    # décision.
    cursor = _cursor(connection)
    cursor.execute("SELECT pg_advisory_xact_lock(%s)", (LOCK_KEY,))
    # Le verrou consultatif ne coordonne que les migrations. Un écrivain
    # concurrent pourrait insérer une configuration non canonique entre le
    # plan et la création de l'index ; SHARE ROW EXCLUSIVE bloque INSERT,
    # UPDATE et DELETE sans empêcher les lectures pendant la transaction.
    cursor.execute(f"LOCK TABLE {TABLE} IN SHARE ROW EXCLUSIVE MODE")
    report = plan(connection)
    if report["collisions"]:
        raise MigrationError("collision apparue pendant la migration")
    if report["already_migrated"] and not report["changed"]:
        return report
    rows, _ = canonical_rows(connection)
    changed = [
        row
        for row in rows
        if canonical_json(row.get("runtime_config_raw", row.get("runtime_config")))
        != row["runtime_config_json"]
    ]
    report["backup_created"] = _create_backup(cursor, changed)
    for row in changed:
        cursor.execute(
            f"UPDATE {TABLE} SET runtime_config = %s::jsonb, updated_at = NOW() WHERE id = %s",
            (row["runtime_config_json"], row["id"]),
        )
    cursor.execute(
        f"""
        CREATE UNIQUE INDEX IF NOT EXISTS {NEW_INDEX}
        ON {TABLE} (model_name, gpu_type, num_gpus, max_system_replicas,
                    runtime_version, dataset, runtime_config)
        """
    )
    indexes = read_unique_indexes(connection)
    matching = [
        row for row in indexes if str(row.get("index_name", "")).split(".")[-1] == NEW_INDEX
    ]
    if not matching or not _index_is_identity(matching[0]):
        raise MigrationError(
            f"index {NEW_INDEX} présent mais invalide ou non conforme ; "
            "reconstruction manuelle requise"
        )
    commit = getattr(connection, "commit", None)
    if callable(commit):
        commit()
    report["applied_at"] = datetime.now(UTC).isoformat()
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="affiche le plan (défaut)")
    mode.add_argument("--apply", action="store_true", help="exécute la migration")
    args = parser.parse_args(argv)
    settings = ProjectSettings()
    try:
        # Le try/except doit englober le contexte : sinon psycopg commite la
        # transaction au retour normal, et un refus laisserait la sauvegarde et
        # les mises à jour partielles en base.
        with get_postgres_connection(settings) as connection:
            report = migrate(connection, apply=args.apply)
    except MigrationError as error:
        print(f"migration refusée : {error}")
        return 1
    print(json.dumps(report, indent=2, ensure_ascii=False, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
