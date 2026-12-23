#!/usr/bin/env python3
"""Crée ou complète la table ``scheduled_experiments`` du tableau de banc.

Le script est volontairement portable : il ne présuppose ni base, ni schéma,
ni environnement de déploiement. Il exécute une suite de statements
idempotents, puis crée l'index de lecture ``(status, position)``. Le DSN et le
schéma viennent de la configuration habituelle du projet ; aucune valeur de
connexion n'est affichée ni écrite dans un fichier.
"""

# ruff: noqa: E402 -- le bootstrap sys.path doit précéder les imports du paquet.

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from apps.engine.infra.postgres import get_postgres_connection, require_typed_metrics  # noqa: E402
from apps.engine.settings import ProjectSettings  # noqa: E402

TABLE_NAME = "scheduled_experiments"

CREATE_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS scheduled_experiments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT,
    manifest_path TEXT UNIQUE,
    status TEXT DEFAULT 'backlog',
    position INT,
    datasets TEXT[] DEFAULT '{}',
    board TEXT DEFAULT 'bench',
    grid_row INT,
    grid_col INT,
    gpu_footprint INT,
    metadata_overrides JSONB DEFAULT '{}',
    campaign_profile TEXT NOT NULL DEFAULT '',
    campaign_source TEXT NOT NULL DEFAULT '',
    campaign_snapshot JSONB DEFAULT '{}',
    scheduled_start_at TIMESTAMPTZ,
    execution_state TEXT,
    deploy_started_at TIMESTAMPTZ,
    bench_started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    error_note TEXT,
    progress JSONB,
    early_stop_settings JSONB,
    blocked BOOLEAN,
    cancel_requested BOOLEAN,
    garage_after_bench BOOLEAN DEFAULT true,
    claimed_by TEXT,
    claim_expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
)
""".strip()

#: Colonnes ajoutées après la première version du tableau. Chaque statement
#: est idempotent pour qu'une base déjà migrée reste valide.
ADDITIVE_COLUMN_SQL: tuple[str, ...] = (
    "ALTER TABLE scheduled_experiments ADD COLUMN IF NOT EXISTS grid_row INT",
    "ALTER TABLE scheduled_experiments ADD COLUMN IF NOT EXISTS grid_col INT",
    "ALTER TABLE scheduled_experiments ADD COLUMN IF NOT EXISTS gpu_footprint INT",
    "ALTER TABLE scheduled_experiments ADD COLUMN IF NOT EXISTS early_stop_settings JSONB",
    (
        "ALTER TABLE scheduled_experiments "
        "ADD COLUMN IF NOT EXISTS metadata_overrides JSONB DEFAULT '{}'"
    ),
    ("ALTER TABLE scheduled_experiments ADD COLUMN IF NOT EXISTS datasets TEXT[] DEFAULT '{}'"),
    (
        "ALTER TABLE scheduled_experiments "
        "ADD COLUMN IF NOT EXISTS garage_after_bench BOOLEAN DEFAULT true"
    ),
    ("ALTER TABLE scheduled_experiments ADD COLUMN IF NOT EXISTS claimed_by TEXT"),
    ("ALTER TABLE scheduled_experiments ADD COLUMN IF NOT EXISTS claim_expires_at TIMESTAMPTZ"),
    (
        "ALTER TABLE scheduled_experiments "
        "ADD COLUMN IF NOT EXISTS campaign_profile TEXT NOT NULL DEFAULT ''"
    ),
    (
        "ALTER TABLE scheduled_experiments "
        "ADD COLUMN IF NOT EXISTS campaign_source TEXT NOT NULL DEFAULT ''"
    ),
    (
        "ALTER TABLE scheduled_experiments "
        "ADD COLUMN IF NOT EXISTS campaign_snapshot JSONB DEFAULT '{}'"
    ),
)

CREATE_INDEX_SQL = """
CREATE INDEX IF NOT EXISTS scheduled_experiments_status_position_idx
ON scheduled_experiments (status, position)
""".strip()

DDL_STATEMENTS: tuple[str, ...] = (
    CREATE_TABLE_SQL,
    *ADDITIVE_COLUMN_SQL,
    CREATE_INDEX_SQL,
)

# Alias explicites pour les appelants qui inspectent le plan avant exécution.
CREATE_TABLE_STATEMENT = CREATE_TABLE_SQL
ADD_COLUMN_SQL = ADDITIVE_COLUMN_SQL
STATEMENTS = DDL_STATEMENTS


def ddl_statements() -> tuple[str, ...]:
    """Renvoie la suite ordonnée et idempotente des statements DDL."""
    return DDL_STATEMENTS


def _looks_like_settings(target: Any) -> bool:
    return hasattr(target, "postgres_dsn") or hasattr(target, "postgres_schema")


def _execute_statements(target: Any, statements: tuple[str, ...]) -> None:
    """Exécute les statements sur une connexion ou un curseur injecté."""
    cursor_factory = getattr(target, "cursor", None)
    if callable(cursor_factory):
        with cursor_factory() as cursor:
            require_typed_metrics(cursor)
            for statement in statements:
                cursor.execute(statement)
        commit = getattr(target, "commit", None)
        if callable(commit):
            commit()
        return
    require_typed_metrics(target)
    for statement in statements:
        target.execute(statement)


def create_scheduled_experiments_table(target: Any) -> None:
    """Applique le DDL à une connexion, un curseur ou une configuration.

    Avec un objet de configuration (``ProjectSettings``), la connexion est
    ouverte puis fermée ici. Avec une connexion ou un curseur, l'appelant
    garde la propriété de la transaction.
    """
    if _looks_like_settings(target):
        with get_postgres_connection(target) as connection:
            _execute_statements(connection, DDL_STATEMENTS)
        return
    _execute_statements(target, DDL_STATEMENTS)


def apply_ddl(target: Any) -> None:
    """Alias de :func:`create_scheduled_experiments_table`."""
    create_scheduled_experiments_table(target)


def ensure_scheduled_experiments_table(target: Any) -> None:
    """Alias explicite pour les migrations additives."""
    create_scheduled_experiments_table(target)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--apply", action="store_true", help="Applique le DDL à la base configurée.")
    mode.add_argument(
        "--dry-run",
        action="store_true",
        help="Affiche les statements sans ouvrir de connexion PostgreSQL.",
    )
    args = parser.parse_args(argv)
    if not args.apply:
        for statement in DDL_STATEMENTS:
            print(statement)
            print()
        return 0
    create_scheduled_experiments_table(ProjectSettings())
    print(f"table {TABLE_NAME} prête")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
