#!/usr/bin/env python3
"""Construit et vérifie les datasets v3, puis écrit les rapports YAML.

Le script est volontairement un point d'entrée autonome : il insère la racine
du dépôt dans ``sys.path`` avant d'importer le paquet applicatif, ce qui permet
de l'exécuter depuis n'importe quel répertoire courant. Il n'écrit que dans
``--output-dir`` ; aucune source, aucun secret et aucun résultat brut ne sort
du dossier choisi.
"""

# ruff: noqa: E402 -- le bootstrap sys.path doit précéder les imports du paquet.

from __future__ import annotations

import hashlib
import sys
from pathlib import Path
from typing import Literal

import typer
import yaml

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from apps.engine.domains.benchmarks.dataset import (  # noqa: E402
    DOCFINQA_CACHE_DIR_NAME,
    DOCFINQA_SOURCE,
    EVAL_DATASET_FILE_NAME,
    PERF_DATASET_FILE_NAME,
)
from apps.engine.domains.benchmarks.datasets_v3 import (  # noqa: E402
    PerfBuildParams,
    VerificationReport,
    build_eval_dataset,
    build_perf_dataset,
    verify_eval_dataset,
    verify_perf_dataset,
)
from apps.engine.domains.benchmarks.datasets_v3.eval_builder import (  # noqa: E402
    EVAL_MANIFEST_FILE_NAME,
)

DATASET_CHOICES = ("perf", "eval", "both")
PERF_REPORT_FILE_NAME = "perf_verification_report.yml"
EVAL_REPORT_FILE_NAME = "eval_verification_report.yml"
EXIT_VERIFICATION_FAILED = 1
EXIT_SOURCE_REJECTED = 2

app = typer.Typer(
    add_completion=False,
    no_args_is_help=True,
    help="Construit les datasets v3 et vérifie leur contrat avant usage.",
)

_DATASET_OPTION = typer.Option(
    "both",
    "--dataset",
    help="Type de dataset à construire et vérifier.",
)
_OUTPUT_DIR_OPTION = typer.Option(
    Path("datasets/v3"),
    "--output-dir",
    help="Dossier de sortie des JSONL, manifestes et rapports.",
)
_SOURCE_OPTION = typer.Option(
    None,
    "--source",
    exists=True,
    dir_okay=False,
    help="Source DocFinQA locale (branche eval uniquement).",
)
_SEED_OPTION = typer.Option(42, "--seed", help="Graine des datasets de performance.")
_ALLOW_NON_CANONICAL_OPTION = typer.Option(
    False,
    "--allow-non-canonical-source",
    is_flag=True,
    help="Autoriser une source d'évaluation non épinglée (reconstruction).",
)


def _file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _write_report(path: Path, report: VerificationReport) -> None:
    payload = report.model_dump(mode="json")
    path.write_text(
        yaml.safe_dump(payload, sort_keys=False, allow_unicode=True),
        encoding="utf-8",
    )


def _build_perf(output_dir: Path, seed: int) -> int:
    target = output_dir / PERF_DATASET_FILE_NAME
    report = build_perf_dataset(
        PerfBuildParams(
            workload_name="agentic-code-long-v3",
            dataset_path=target,
            output_path=target,
            random_seed=seed,
        )
    )
    verification = verify_perf_dataset(
        report.path,
        expected_sha256=report.sha256,
        random_seed=seed,
        rebuild=True,
    )
    _write_report(output_dir / PERF_REPORT_FILE_NAME, verification)
    failed = [check.name for check in verification.checks if not check.passed]
    typer.echo(
        f"perf: {report.path} ({report.conversation_count} conversations, sha256 {report.sha256})"
    )
    if failed:
        typer.echo(f"perf: contrôles en échec : {', '.join(failed)}", err=True)
        return EXIT_VERIFICATION_FAILED
    typer.echo(f"perf: {len(verification.checks)} contrôles verts")
    return 0


def _resolve_eval_source(source: Path | None) -> Path | None:
    if source is not None:
        return source
    cached = REPO_ROOT / DOCFINQA_CACHE_DIR_NAME / DOCFINQA_SOURCE.cache_file_name
    return cached if cached.is_file() else None


def _build_eval(output_dir: Path, source: Path | None, allow_non_canonical_source: bool) -> int:
    source_path = _resolve_eval_source(source)
    if source_path is None or not source_path.is_file():
        typer.echo(
            "eval: source DocFinQA absente ; fournir --source ou remplir "
            f"{REPO_ROOT / DOCFINQA_CACHE_DIR_NAME}",
            err=True,
        )
        return EXIT_SOURCE_REJECTED

    actual_sha = _file_sha256(source_path)
    actual_size = source_path.stat().st_size
    canonical = actual_sha == DOCFINQA_SOURCE.sha256 and actual_size == DOCFINQA_SOURCE.size_bytes
    if not canonical and not allow_non_canonical_source:
        typer.echo(
            "eval: source DocFinQA non conforme : "
            f"sha256={actual_sha} taille={actual_size} ; attendu "
            f"sha256={DOCFINQA_SOURCE.sha256} taille={DOCFINQA_SOURCE.size_bytes} "
            "(--allow-non-canonical-source pour un essai de reconstruction)",
            err=True,
        )
        return EXIT_SOURCE_REJECTED

    target = output_dir / EVAL_DATASET_FILE_NAME
    manifest = output_dir / EVAL_MANIFEST_FILE_NAME
    report = build_eval_dataset(source_path, target, manifest)
    verification = verify_eval_dataset(
        report.output_path,
        report.manifest_path,
        source_path=source_path,
        expected_sha256=report.output_sha256,
    )
    _write_report(output_dir / EVAL_REPORT_FILE_NAME, verification)
    failed = [check.name for check in verification.checks if not check.passed]
    typer.echo(
        f"eval: {report.output_path} ({report.conversations_count} conversations, "
        f"sha256 {report.output_sha256})"
    )
    if failed:
        typer.echo(f"eval: contrôles en échec : {', '.join(failed)}", err=True)
        return EXIT_VERIFICATION_FAILED
    typer.echo(f"eval: {len(verification.checks)} contrôles verts")
    return 0


@app.command()
def main(
    dataset: Literal["perf", "eval", "both"] = _DATASET_OPTION,
    output_dir: Path = _OUTPUT_DIR_OPTION,
    source: Path | None = _SOURCE_OPTION,
    seed: int = _SEED_OPTION,
    allow_non_canonical_source: bool = _ALLOW_NON_CANONICAL_OPTION,
) -> None:
    """Construit les datasets demandés, vérifie chaque contrôle et écrit les rapports."""
    output_dir.mkdir(parents=True, exist_ok=True)
    exit_code = 0
    if dataset in {"perf", "both"}:
        exit_code = max(exit_code, _build_perf(output_dir, seed))
    if dataset in {"eval", "both"}:
        exit_code = max(
            exit_code,
            _build_eval(output_dir, source, allow_non_canonical_source),
        )
    if exit_code:
        raise typer.Exit(code=exit_code)


if __name__ == "__main__":
    app()
