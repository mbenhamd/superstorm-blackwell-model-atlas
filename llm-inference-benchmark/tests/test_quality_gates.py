"""Tests de cohérence des garde-fous de dépôt (pré-commit, dépendances)."""

from __future__ import annotations

import tomllib
from pathlib import Path
from typing import Any, cast

import yaml

ROOT = Path(__file__).resolve().parents[1]
TOKENIZER_ASSETS = (
    ROOT / "apps/engine/domains/benchmarks/datasets_v3/assets/cl100k_base.tiktoken",
    ROOT / "tokenizers/cl100k_base/tokenizer.json",
)


def _pre_commit_hooks() -> list[dict[str, Any]]:
    config = yaml.safe_load((ROOT / ".pre-commit-config.yaml").read_text(encoding="utf-8"))
    hooks: list[dict[str, Any]] = []
    for repo in config["repos"]:
        hooks.extend(repo.get("hooks", []))
    return hooks


def test_large_file_hook_allows_vendored_tokenizer_assets() -> None:
    hook = next(item for item in _pre_commit_hooks() if item["id"] == "check-added-large-files")
    maxkb = next(
        int(str(arg).split("=", 1)[1])
        for arg in hook.get("args", [])
        if str(arg).startswith("--maxkb=")
    )
    largest_asset = max(path.stat().st_size for path in TOKENIZER_ASSETS)

    assert maxkb * 1024 >= largest_asset


def test_uvicorn_is_a_locked_runtime_dependency() -> None:
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    dependencies = cast(list[str], project["project"]["dependencies"])

    assert any(dependency.split(">=")[0].split("==")[0] == "uvicorn" for dependency in dependencies)


def test_guidellm_is_a_locked_runtime_dependency() -> None:
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    dependencies = cast(list[str], project["project"]["dependencies"])

    assert "guidellm==0.8.1" in dependencies


def test_production_image_does_not_copy_untracked_datasets() -> None:
    dockerfile = (ROOT / "Dockerfile").read_text(encoding="utf-8")

    assert "COPY datasets" not in dockerfile


def test_docker_context_excludes_operator_instructions_and_datasets() -> None:
    ignored = {
        line.strip()
        for line in (ROOT / ".dockerignore").read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.startswith("#")
    }

    assert "instructions_importants.md" in ignored
    assert "**/instructions_importants.md" in ignored
    assert "datasets" in ignored
    assert "**/datasets" in ignored
