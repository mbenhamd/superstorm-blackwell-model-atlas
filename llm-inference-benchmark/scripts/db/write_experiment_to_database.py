#!/usr/bin/env python3
"""Écrit une expérience et ses métriques depuis un document JSON.

Le document contient ``experiment`` (les six axes non-JSON et les configurations)
et ``metrics`` (une ligne par concurrence). Le script réutilise le writer
transactionnel du moteur, qui remplace les métriques de la cellule et refuse les
conflits de résidu. Sans ``--apply``, il valide et affiche seulement le plan.
"""

from __future__ import annotations

import argparse
import json
import math
from collections.abc import Mapping
from datetime import date
from pathlib import Path
from typing import Any

from apps.engine.domains.benchmarks.database import (
    ExperimentRecord,
    MetricRecord,
    write_records,
)
from apps.engine.settings import ProjectSettings


class WriteError(ValueError):
    """Le document est incomplet ou incohérent."""


def _required(mapping: Mapping[str, Any], key: str) -> Any:
    if key not in mapping or mapping[key] in (None, ""):
        raise WriteError(f"champ requis manquant : {key}")
    return mapping[key]


def _finite(value: float, key: str) -> float:
    if not math.isfinite(value):
        raise WriteError(f"champ numérique non fini : {key}")
    return value


def _required_float(mapping: Mapping[str, Any], key: str) -> float:
    value = _required(mapping, key)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise WriteError(f"champ numérique invalide : {key}")
    return _finite(float(value), key)


def _optional_float(mapping: Mapping[str, Any], key: str) -> float | None:
    value = mapping.get(key)
    if value in (None, ""):
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise WriteError(f"champ numérique invalide : {key}")
    return _finite(float(value), key)


def _nonnegative_float(mapping: Mapping[str, Any], key: str) -> float:
    value = _required_float(mapping, key)
    if value < 0:
        raise WriteError(f"{key} doit être positif ou nul")
    return value


def _nonnegative_int(mapping: Mapping[str, Any], key: str) -> int:
    value = _required_int(mapping, key)
    if value < 0:
        raise WriteError(f"{key} doit être positif ou nul")
    return value


def _required_int(mapping: Mapping[str, Any], key: str) -> int:
    value = _required(mapping, key)
    if isinstance(value, bool) or not isinstance(value, int):
        raise WriteError(f"champ entier invalide : {key}")
    return value


def _metric_from_row(row: Mapping[str, Any]) -> MetricRecord:
    concurrency = _required_int(row, "concurrency")
    if concurrency < 1:
        raise WriteError("concurrency doit être positif")
    duration_s = _required_float(row, "duration_s")
    if duration_s <= 0:
        raise WriteError("duration_s doit être positif")
    warmup = _optional_float(row, "warmup_duration_s")
    cooldown = _optional_float(row, "cooldown_duration_s")
    if warmup is not None and warmup < 0:
        raise WriteError("warmup_duration_s doit être positif ou nul")
    if cooldown is not None and cooldown < 0:
        raise WriteError("cooldown_duration_s doit être positif ou nul")
    return MetricRecord(
        concurrency=concurrency,
        ttft_ms=dict(row.get("ttft_ms") or {}),
        itl_ms=dict(row.get("itl_ms") or {}),
        request_latency_ms=dict(row.get("request_latency_ms") or {}),
        requests_per_second=_nonnegative_float(row, "requests_per_second"),
        input_tokens_per_sec=_nonnegative_float(row, "input_tokens_per_sec"),
        output_tokens_per_sec=_nonnegative_float(row, "output_tokens_per_sec"),
        total_tokens_per_sec=_nonnegative_float(row, "total_tokens_per_sec"),
        successful_requests=_nonnegative_int(row, "successful_requests"),
        errored_requests=_nonnegative_int(row, "errored_requests"),
        incomplete_requests=_nonnegative_int(row, "incomplete_requests"),
        duration_s=duration_s,
        warmup_duration_s=warmup,
        cooldown_duration_s=cooldown,
        prompt_tokens_mean=_optional_float(row, "prompt_tokens_mean"),
        raw_results=dict(row.get("raw_results") or {}),
        prefill_tok_s_p50=_optional_float(row, "prefill_tok_s_p50"),
        prefill_tok_s_p95=_optional_float(row, "prefill_tok_s_p95"),
        output_tok_s_p50=_optional_float(row, "output_tok_s_p50"),
        output_tok_s_p95=_optional_float(row, "output_tok_s_p95"),
        total_tok_s_p50=_optional_float(row, "total_tok_s_p50"),
        total_tok_s_p95=_optional_float(row, "total_tok_s_p95"),
        output_tok_s_per_user_p50=_optional_float(row, "output_tok_s_per_user_p50"),
        output_tok_s_per_user_p95=_optional_float(row, "output_tok_s_per_user_p95"),
    )


def record_from_document(document: Mapping[str, Any]) -> ExperimentRecord:
    experiment = document.get("experiment")
    if not isinstance(experiment, Mapping):
        raise WriteError("experiment doit être un objet JSON")
    if "metrics" not in document:
        raise WriteError("champ requis manquant : metrics")
    metrics = document["metrics"]
    if not isinstance(metrics, list):
        raise WriteError("metrics doit être une liste")
    if not metrics:
        # Le writer remplace les métriques de la cellule : une liste vide
        # effacerait des mesures existantes sans nouvelle preuve.
        raise WriteError("metrics ne peut pas être une liste vide")
    raw_date = _required(experiment, "run_date")
    try:
        run_date = raw_date if isinstance(raw_date, date) else date.fromisoformat(str(raw_date))
    except ValueError as error:
        raise WriteError("run_date doit être une date ISO") from error
    num_gpus = _required_int(experiment, "num_gpus")
    max_system_replicas = _required_int(experiment, "max_system_replicas")
    if num_gpus < 1:
        raise WriteError("num_gpus doit être positif")
    if max_system_replicas < 1:
        raise WriteError("max_system_replicas doit être positif")
    return ExperimentRecord(
        model_name=str(_required(experiment, "model_name")),
        gpu_type=str(_required(experiment, "gpu_type")),
        num_gpus=num_gpus,
        max_system_replicas=max_system_replicas,
        runtime_version=str(_required(experiment, "runtime_version")),
        dataset=str(_required(experiment, "dataset")),
        benchmark_tool=str(experiment.get("benchmark_tool") or "guidellm"),
        run_date=run_date,
        system_config=dict(experiment.get("system_config") or {}),
        dataset_config=dict(experiment.get("dataset_config") or {}),
        metrics=tuple(_metric_from_row(row) for row in metrics),
    )


def write_experiment(document: Mapping[str, Any], settings: ProjectSettings) -> None:
    record = record_from_document(document)
    write_records(record, settings)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("document", type=Path)
    parser.add_argument("--dsn", help="DSN explicite ; sinon POSTGRES_DSN")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="valide sans écrire (défaut)")
    mode.add_argument("--apply", action="store_true", help="écrit dans PostgreSQL")
    args = parser.parse_args(argv)
    document = json.loads(args.document.read_text(encoding="utf-8"))
    record = record_from_document(document)
    print(
        f"{record.model_name} / {record.gpu_type} x{record.num_gpus} / "
        f"{record.runtime_version} / {record.dataset} : {len(record.metrics)} paliers"
    )
    if not args.apply:
        return 0
    settings = ProjectSettings()
    if args.dsn:
        settings = ProjectSettings(postgres_dsn=args.dsn)
    write_experiment(document, settings)
    print("expérience écrite")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
