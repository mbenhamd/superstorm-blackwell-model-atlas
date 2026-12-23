#!/usr/bin/env python3
"""Ajoute et remplit les percentiles de débit des métriques.

Les huit colonnes restent NULL tant que ``raw_results`` ne contient pas le
percentile correspondant : aucun repli paresseux n'est calculé à la lecture.
Le script est idempotent, dry-run par défaut et ne remplit que les colonnes
NULL.
"""

from __future__ import annotations

import argparse
from typing import Any

from apps.engine.infra.postgres import get_postgres_connection
from apps.engine.settings import ProjectSettings

PERCENTILE_COLUMNS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("prefill_tok_s_p50", ("prompt_tokens_per_second",)),
    ("prefill_tok_s_p95", ("prompt_tokens_per_second",)),
    ("output_tok_s_p50", ("output_tokens_per_second",)),
    ("output_tok_s_p95", ("output_tokens_per_second",)),
    # Le writer historique préfère ``tokens_per_second`` et ne retombe sur
    # ``total_tokens_per_second`` que lorsque le centile demandé manque dans
    # la première série (``_percentile_of`` dans database.py). Le backfill
    # reproduit ce repli centile par centile : un objet présent mais incomplet
    # ne doit pas bloquer une valeur de repli, et une valeur primaire à zéro
    # reste prioritaire.
    ("total_tok_s_p50", ("tokens_per_second", "total_tokens_per_second")),
    ("total_tok_s_p95", ("tokens_per_second", "total_tokens_per_second")),
    ("output_tok_s_per_user_p50", ("output_tokens_per_second_per_user",)),
    ("output_tok_s_per_user_p95", ("output_tokens_per_second_per_user",)),
)

ADD_COLUMN_SQL: tuple[str, ...] = tuple(
    f"ALTER TABLE metrics ADD COLUMN IF NOT EXISTS {column} DOUBLE PRECISION"
    for column, _ in PERCENTILE_COLUMNS
)


NUMERIC_TEXT_PATTERN = r"'^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$'"


def _backfill_statement(column: str, sources: tuple[str, ...]) -> str:
    percentile = column.rsplit("_", 1)[-1]
    paths = [
        path
        for source in sources
        for path in (
            f"(raw_results #>> '{{metrics,{source},successful,percentiles,{percentile}}}')",
            f"(raw_results #>> '{{metrics,{source},percentiles,{percentile}}}')",
            f"(raw_results #>> '{{metrics,{source},{percentile}}}')",
            f"(raw_results #>> '{{{source},successful,percentiles,{percentile}}}')",
            f"(raw_results #>> '{{{source},percentiles,{percentile}}}')",
            f"(raw_results #>> '{{{source},{percentile}}}')",
        )
    ]
    values = [
        f"CASE WHEN {path} ~ {NUMERIC_TEXT_PATTERN} THEN {path}::double precision END"
        for path in paths
    ]
    candidate = f"COALESCE({', '.join(values)})"
    return f"""
UPDATE metrics
SET {column} = {candidate}
WHERE {column} IS NULL AND {candidate} IS NOT NULL
""".strip()


BACKFILL_SQL: tuple[str, ...] = tuple(
    _backfill_statement(column, source) for column, source in PERCENTILE_COLUMNS
)

DDL_STATEMENTS: tuple[str, ...] = (*ADD_COLUMN_SQL, *BACKFILL_SQL)
STATEMENTS = DDL_STATEMENTS


def ddl_statements() -> tuple[str, ...]:
    return DDL_STATEMENTS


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


def apply_backfill(target: Any) -> None:
    if hasattr(target, "postgres_dsn") or hasattr(target, "postgres_schema"):
        with get_postgres_connection(target) as connection:
            _execute(connection)
        return
    _execute(target)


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
    print("percentiles de débit prêts")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
