#!/usr/bin/env python3
"""Liste les expériences et le nombre de paliers de métriques disponibles.

Outil de diagnostic en lecture seule : le DSN n'est jamais affiché, aucune
ligne n'est modifiée et les résultats restent bornés par ``--limit``.
"""

from __future__ import annotations

import argparse
import json
import os
from typing import Any, cast

import psycopg
from psycopg.rows import dict_row

RUNS_SQL = """
SELECT
    e.id::text AS id,
    e.model_name,
    e.gpu_type,
    e.num_gpus,
    e.max_system_replicas,
    e.runtime_version,
    e.dataset,
    e.benchmark_tool,
    e.run_date::text AS run_date,
    count(m.id)::int AS metric_levels,
    min(m.concurrency)::int AS min_concurrency,
    max(m.concurrency)::int AS max_concurrency
FROM experiments e
LEFT JOIN metrics m ON m.experiment_id = e.id
WHERE (%(model_name)s::text IS NULL OR e.model_name = %(model_name)s::text)
  AND (%(dataset)s::text IS NULL OR e.dataset = %(dataset)s::text)
GROUP BY e.id
ORDER BY e.run_date DESC, e.model_name, e.runtime_version
LIMIT %(limit)s
""".strip()


class ListError(ValueError):
    """Le DSN ou les paramètres de liste sont invalides."""


def _connect(dsn: str) -> psycopg.Connection[Any]:
    if not dsn.strip():
        raise ListError("DSN vide : aucune connexion possible")
    return psycopg.connect(dsn, connect_timeout=10, row_factory=cast(Any, dict_row))


def list_runs(
    connection: Any,
    *,
    model_name: str | None = None,
    dataset: str | None = None,
    limit: int = 50,
) -> list[dict[str, Any]]:
    if limit < 1 or limit > 1000:
        raise ListError("limit doit être comprise entre 1 et 1000")
    cursor = connection.cursor(row_factory=dict_row)
    cursor.execute(
        RUNS_SQL,
        {"model_name": model_name, "dataset": dataset, "limit": limit},
    )
    return [dict(row) for row in cursor.fetchall() or []]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dsn", default=os.environ.get("POSTGRES_DSN", ""))
    parser.add_argument("--model-name")
    parser.add_argument("--dataset")
    parser.add_argument("--limit", type=int, default=50)
    parser.add_argument("--json", action="store_true", help="sortie JSON")
    args = parser.parse_args(argv)
    with _connect(args.dsn) as connection:
        runs = list_runs(
            connection,
            model_name=args.model_name,
            dataset=args.dataset,
            limit=args.limit,
        )
    if args.json:
        print(json.dumps(runs, indent=2, ensure_ascii=False, sort_keys=True))
    else:
        for run in runs:
            print(
                f"{run['run_date']}  {run['model_name']}  {run['gpu_type']} x{run['num_gpus']}"
                f"  {run['runtime_version']}  {run['dataset']}"
                f"  {run['metric_levels']} paliers"
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
