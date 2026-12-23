#!/usr/bin/env python3
"""Ajoute et remplit ``metrics.prompt_tokens_mean`` sans écraser une valeur.

La valeur est lue dans ``raw_results`` quand elle y figure, sinon dérivée de
``input_tokens_per_sec / requests_per_second``. Une ligne qui ne permet aucun
calcul reste NULL : aucune valeur n'est inventée. Dry-run par défaut.
"""

from __future__ import annotations

import argparse
from typing import Any

from apps.engine.infra.postgres import get_postgres_connection
from apps.engine.settings import ProjectSettings

ADD_COLUMN_SQL = "ALTER TABLE metrics ADD COLUMN IF NOT EXISTS prompt_tokens_mean DOUBLE PRECISION"

BACKFILL_SQL = """
UPDATE metrics
SET prompt_tokens_mean = CASE
    WHEN (raw_results ->> 'prompt_tokens_mean') ~ '^[0-9]+([.][0-9]+)?$'
        THEN (raw_results ->> 'prompt_tokens_mean')::double precision
    WHEN requests_per_second > 0
        THEN input_tokens_per_sec / requests_per_second
    ELSE NULL
END
WHERE prompt_tokens_mean IS NULL
""".strip()

COUNT_SQL = "SELECT count(*) FROM metrics WHERE prompt_tokens_mean IS NULL"

DDL_STATEMENTS: tuple[str, ...] = (ADD_COLUMN_SQL, BACKFILL_SQL)
STATEMENTS = DDL_STATEMENTS


def ddl_statements() -> tuple[str, ...]:
    return DDL_STATEMENTS


def apply_backfill(target: Any) -> None:
    """Exécute le DDL et le remplissage sur une connexion ou une configuration."""
    if hasattr(target, "postgres_dsn") or hasattr(target, "postgres_schema"):
        with get_postgres_connection(target) as connection:
            _execute(connection)
        return
    _execute(target)


def _execute(target: Any) -> None:
    cursor_factory = getattr(target, "cursor", None)
    if callable(cursor_factory):
        with cursor_factory() as cursor:
            for statement in DDL_STATEMENTS:
                cursor.execute(statement)
        commit = getattr(target, "commit", None)
        if callable(commit):
            commit()
        return
    for statement in DDL_STATEMENTS:
        target.execute(statement)


def remaining_nulls(connection: Any) -> int:
    cursor = connection.cursor()
    cursor.execute(COUNT_SQL)
    row = cursor.fetchone()
    return int(row[0]) if row else 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="affiche le plan (défaut)")
    mode.add_argument("--apply", action="store_true", help="exécute la migration")
    args = parser.parse_args(argv)
    if not args.apply:
        for statement in DDL_STATEMENTS:
            print(statement)
            print()
        return 0
    apply_backfill(ProjectSettings())
    print("prompt_tokens_mean prêt")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
