"""Tests du registre 017 : chargement, sélection, graines et reconstruction."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import pytest

from apps.engine.constants import DATASETS_SETTINGS_PATH
from apps.engine.domains.benchmarks.dataset import (
    EVAL_SMOKE_WORKLOAD_NAME,
    EVAL_WORKLOAD_NAME,
    GRADED_WORKLOADS,
    DatasetDriftError,
    build_declared_file_dataset,
    derive_dataset_seed,
    load_datasets_from_yml,
    select_datasets,
)
from apps.engine.domains.benchmarks.datasets_v3.perf_workloads import (
    PERF_WORKLOAD_SHAPES,
    PerfWorkloadBuildReport,
    PerfWorkloadShape,
)
from apps.engine.models.dataset import Dataset


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def _synthetic_dataset() -> Dataset:
    return Dataset.model_validate(
        {
            "graded": False,
            "is_run_by_default": True,
            "dataset_config": {
                "conversations": 2,
                "turns": 1,
                "prompt_tokens": 8,
                "output_tokens": 4,
            },
        }
    )


def _file_dataset(expected: str) -> Dataset:
    return Dataset.model_validate(
        {
            "graded": False,
            "is_run_by_default": True,
            "file_dataset": {
                "conversations": 1,
                "turns": 1,
                "expected_sha256": expected,
                "prompt_tokens": 8,
                "output_tokens": 4,
            },
        }
    )


def test_load_datasets_accepts_a_sealed_payload(tmp_path: Path) -> None:
    payload = DATASETS_SETTINGS_PATH.read_bytes()

    datasets = load_datasets_from_yml(tmp_path / "absent.yml", payload=payload)

    assert datasets == load_datasets_from_yml(DATASETS_SETTINGS_PATH)


def test_registry_declares_thirteen_workloads() -> None:
    datasets = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    assert len(datasets) == 13
    assert set(PERF_WORKLOAD_SHAPES) <= set(datasets)
    assert EVAL_WORKLOAD_NAME in datasets
    assert EVAL_SMOKE_WORKLOAD_NAME in datasets


def test_registry_entries_have_exactly_one_shape() -> None:
    datasets = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    for name, dataset in datasets.items():
        assert (dataset.dataset_config is None) != (dataset.file_dataset is None), name


def test_registry_marks_only_eval_workloads_graded() -> None:
    datasets = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    assert {name for name, dataset in datasets.items() if dataset.graded} == set(GRADED_WORKLOADS)


def test_select_default_uses_flag() -> None:
    datasets = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    selected = select_datasets(datasets, None)
    assert set(selected) == {
        name for name, dataset in datasets.items() if dataset.is_run_by_default
    }
    assert "unique-prompts-smoke" not in selected


def test_select_all_returns_every_dataset() -> None:
    datasets = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    assert list(select_datasets(datasets, "all")) == list(datasets)


def test_select_named_subset_preserves_request_order() -> None:
    datasets = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    selected = select_datasets(datasets, ["chatbot-multiturn", "agentic-code"])
    assert list(selected) == ["chatbot-multiturn", "agentic-code"]


def test_select_all_cannot_be_combined_with_names() -> None:
    datasets = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    with pytest.raises(ValueError, match="ne se combine"):
        select_datasets(datasets, ["all", "agentic-code"])


def test_select_unknown_name_fails_loudly() -> None:
    datasets = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    with pytest.raises(ValueError, match="inconnus"):
        select_datasets(datasets, ["absent"])


def test_select_empty_sequence_fails() -> None:
    datasets = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    with pytest.raises(ValueError, match="vide"):
        select_datasets(datasets, [])


def test_seed_is_deterministic_and_distinct() -> None:
    first = derive_dataset_seed("agentic-code")
    assert first == derive_dataset_seed("agentic-code")
    assert first != derive_dataset_seed("chatbot-multiturn")
    assert first >= 42


def test_seed_rejects_empty_name() -> None:
    with pytest.raises(ValueError, match="vide"):
        derive_dataset_seed("")


def test_existing_drift_is_refused_without_calling_builder(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    dataset = _file_dataset(_sha("expected"))
    target = tmp_path / "perf.jsonl"
    target.write_text("other", encoding="utf-8")

    def forbidden(*args: Any, **kwargs: Any) -> None:
        raise AssertionError("le constructeur ne doit pas être appelé")

    monkeypatch.setattr("apps.engine.domains.benchmarks.dataset.build_perf_dataset", forbidden)
    with pytest.raises(DatasetDriftError, match="empreinte"):
        build_declared_file_dataset("agentic-code-long-v3", dataset, tmp_path)


def test_existing_matching_file_is_not_rebuilt(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    payload = "matching"
    dataset = _file_dataset(_sha(payload))
    (tmp_path / "perf.jsonl").write_text(payload, encoding="utf-8")

    def forbidden(*args: Any, **kwargs: Any) -> None:
        raise AssertionError("le constructeur ne doit pas être appelé")

    monkeypatch.setattr("apps.engine.domains.benchmarks.dataset.build_perf_dataset", forbidden)
    result = build_declared_file_dataset("agentic-code-long-v3", dataset, tmp_path)
    assert result.sha256 == _sha(payload)
    assert result.rebuilt is False


def test_synthetic_workload_dispatches_to_seeded_builder(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[tuple[Path, str, int, PerfWorkloadShape | None]] = []

    def fake(
        output_path: Path,
        workload_name: str,
        random_seed: int = 42,
        shape: PerfWorkloadShape | None = None,
    ) -> PerfWorkloadBuildReport:
        calls.append((output_path, workload_name, random_seed, shape))
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text('{"row": 1}\n', encoding="utf-8")
        return PerfWorkloadBuildReport(
            conversations_count=1,
            turns_per_conversation=1,
            distinct_shared_prefix_count=0,
            output_path=output_path,
            output_sha256=_sha('{"row": 1}\n'),
        )

    monkeypatch.setattr("apps.engine.domains.benchmarks.dataset.build_perf_workload_dataset", fake)
    result = build_declared_file_dataset("unique-prompts-smoke", _synthetic_dataset(), tmp_path)
    assert result.rebuilt is True
    assert result.path == tmp_path / "perf.jsonl"
    assert calls and calls[0][1] == "unique-prompts-smoke"
    assert calls[0][2] == 42


def test_eval_workload_builds_from_explicit_source(tmp_path: Path) -> None:
    source = tmp_path / "source.jsonl"
    records: list[dict[str, str]] = []
    for doc_index in range(2):
        context = f"Document {doc_index} " + " the" * 500
        for turn_index in range(3):
            answer = str(1000 + doc_index * 10 + turn_index)
            records.append(
                {
                    "Context": context,
                    "Question": f"what is the value for document {doc_index} turn {turn_index}?",
                    "Program": f"value = {answer}\nanswer = value",
                    "Answer": answer,
                }
            )
    source.write_text(json.dumps(records), encoding="utf-8")
    datasets = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    result = build_declared_file_dataset(
        EVAL_WORKLOAD_NAME,
        datasets[EVAL_WORKLOAD_NAME],
        tmp_path / "run",
        source_path=source,
    )
    assert result.rebuilt is True
    assert result.path.name == "agentic_code_long_v3_eval.jsonl"
    assert result.path.is_file()
    assert result.manifest_path is not None
    assert result.manifest_path.is_file()


def test_unknown_dataset_fails_loudly(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="aucun constructeur"):
        build_declared_file_dataset("absent", _synthetic_dataset(), tmp_path)


def test_load_rejects_empty_registry(tmp_path: Path) -> None:
    path = tmp_path / "datasets.yml"
    path.write_text("datasets: {}\n", encoding="utf-8")
    with pytest.raises(ValueError, match="aucun dataset"):
        load_datasets_from_yml(path)


def test_load_rejects_non_mapping(tmp_path: Path) -> None:
    path = tmp_path / "datasets.yml"
    path.write_text("- item\n", encoding="utf-8")
    with pytest.raises(ValueError, match="table"):
        load_datasets_from_yml(path)
