"""Rebuild the four pinned performance corpora and compare every ordinary token ID."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from transformers import AutoTokenizer

from apps.engine.constants import DATASETS_SETTINGS_PATH
from apps.engine.domains.benchmarks.dataset import (
    build_declared_file_dataset,
    load_datasets_from_yml,
)
from apps.engine.domains.benchmarks.datasets_v3.perf_workloads import PERF_WORKLOAD_SHAPES
from apps.engine.domains.benchmarks.datasets_v3.tokenizer import load_cl100k_tokenizer
from apps.engine.infra.file_loader import DEFAULT_GUIDELLM_TOKENIZER_PATH

DEFAULTS = ("unique-prompts", "chatbot-multiturn", "agentic-code")


def verify_rows(path: Path, name: str, tokenizer: Any) -> int:
    """Check all prompt and prefix fields against the independent BPE asset."""
    shape = PERF_WORKLOAD_SHAPES[name]
    reference = load_cl100k_tokenizer()
    fields = rows = 0
    prefix_tokens = shape.shared_prefix.prefix_tokens if shape.shared_prefix else 0
    with path.open(encoding="utf-8") as source:
        for rows, line in enumerate(source, 1):
            row = json.loads(line)
            for turn in range(-1, shape.turns):
                key = "prefix" if turn < 0 else f"prompt_{turn}"
                budget = prefix_tokens if turn < 0 else shape.prompt_tokens
                ids = reference.encode_ordinary(row[key])
                if (
                    len(ids) != budget
                    or tokenizer.encode(row[key], add_special_tokens=False) != ids
                ):
                    raise ValueError(f"{name} row {rows}, {key} has a token discrepancy")
                fields += 1
    if rows != shape.conversations:
        raise ValueError(f"{name} expected {shape.conversations} conversations, got {rows}")
    return fields


def main() -> None:
    datasets = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    if {name for name, item in datasets.items() if item.is_run_by_default} != set(DEFAULTS):
        raise ValueError("Unexpected default workload selection")
    tokenizer = AutoTokenizer.from_pretrained(
        DEFAULT_GUIDELLM_TOKENIZER_PATH, local_files_only=True
    )
    if tokenizer is None:
        raise ValueError("Missing local tokenizer")
    for name in (*DEFAULTS, "agentic-code-long"):
        with TemporaryDirectory() as tmp:
            dataset = datasets[name]
            built = build_declared_file_dataset(name, dataset, Path(tmp))
            if not built.expected_sha256 or built.sha256 != built.expected_sha256:
                raise ValueError(f"Unverified dataset {name}")
            fields = verify_rows(built.path, name, tokenizer)
            print(name, built.sha256, fields, "fields OK", flush=True)


if __name__ == "__main__":
    main()
