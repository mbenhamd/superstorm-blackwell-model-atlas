"""Tests des formes, préfixes et budgets des workloads de performance."""

from __future__ import annotations

import json
import re
from dataclasses import fields
from pathlib import Path

from apps.engine.domains.benchmarks.datasets_v3.perf_workloads import (
    PERF_WORKLOAD_SHAPES,
    PerfWorkloadBuildReport,
    PerfWorkloadShape,
    SharedPrefixShape,
    _shared_prefix_texts,
    build_perf_workload_dataset,
)
from apps.engine.domains.benchmarks.datasets_v3.tokenizer import count_tokens
from apps.engine.domains.benchmarks.ladder import concurrency_levels_of
from apps.engine.models.dataset import Dataset, DatasetConfig, GuidellmOverrides

_EXPECTED_KEYS = {
    "decode-intensive",
    "unique-prompts-smoke",
    "unique-prompts",
    "prefill-intensive-16k-for-slo-threshold",
    "prefill-intensive-32k-for-slo-threshold",
    "prefill-intensive-64k-for-slo-threshold",
    "prefill-intensive-128k-for-slo-threshold",
    "chatbot-multiturn",
    "agentic-code",
    "agentic-code-long",
}


def _shape(
    *,
    conversations: int = 3,
    turns: int = 2,
    prompt_tokens: int = 32,
    output_tokens: int = 8,
    shared_prefix: SharedPrefixShape | None = None,
) -> PerfWorkloadShape:
    return PerfWorkloadShape(
        conversations=conversations,
        turns=turns,
        prompt_tokens=prompt_tokens,
        output_tokens=output_tokens,
        shared_prefix=shared_prefix,
    )


def _dataset(budgets: dict[int, int] | None = None) -> Dataset:
    return Dataset(
        graded=False,
        is_run_by_default=True,
        dataset_config=DatasetConfig(
            conversations=4,
            turns=1,
            prompt_tokens=8,
            output_tokens=2,
        ),
        guidellm_overrides=GuidellmOverrides(
            requests_per_concurrency=budgets or {},
        ),
    )


def test_perf_workload_shapes_have_exactly_the_contract_geometry() -> None:
    assert set(PERF_WORKLOAD_SHAPES) == _EXPECTED_KEYS
    assert [field.name for field in fields(PerfWorkloadShape)] == [
        "conversations",
        "turns",
        "prompt_tokens",
        "output_tokens",
        "shared_prefix",
    ]

    assert PERF_WORKLOAD_SHAPES["decode-intensive"] == PerfWorkloadShape(2000, 1, 500, 2500, None)
    assert PERF_WORKLOAD_SHAPES["unique-prompts-smoke"] == PerfWorkloadShape(
        conversations=200,
        turns=1,
        prompt_tokens=1024,
        output_tokens=256,
        shared_prefix=None,
    )
    assert PERF_WORKLOAD_SHAPES["unique-prompts"] == PerfWorkloadShape(
        conversations=4000,
        turns=1,
        prompt_tokens=8000,
        output_tokens=500,
        shared_prefix=None,
    )
    for size in (16, 32, 64, 128):
        assert PERF_WORKLOAD_SHAPES[
            f"prefill-intensive-{size}k-for-slo-threshold"
        ] == PerfWorkloadShape(
            conversations=320,
            turns=1,
            prompt_tokens=size * 1000,
            output_tokens=100,
            shared_prefix=None,
        )


def test_smoke_workload_builds_one_unique_prompt_per_row(tmp_path: Path) -> None:
    shape = PERF_WORKLOAD_SHAPES["unique-prompts-smoke"]
    assert shape.conversations == 200
    assert shape.turns == 1
    assert shape.prompt_tokens == 1024
    assert shape.output_tokens == 256
    assert shape.shared_prefix is None

    report = build_perf_workload_dataset(tmp_path / "smoke", "unique-prompts-smoke")
    rows = [
        json.loads(line) for line in report.output_path.read_text(encoding="utf-8").splitlines()
    ]

    assert len(rows) == 200
    assert all(row["prefix"] == "" for row in rows)
    assert len({row["prompt_0"] for row in rows}) == 200
    assert all(row["prompt_tokens_count_0"] == 1024 for row in rows)
    assert all(row["output_tokens_count_0"] == 256 for row in rows)
    assert report.distinct_shared_prefix_count == 0


def test_shared_prefix_buckets_match_the_contract() -> None:
    assert PERF_WORKLOAD_SHAPES["chatbot-multiturn"] == PerfWorkloadShape(
        conversations=3500,
        turns=8,
        prompt_tokens=256,
        output_tokens=256,
        shared_prefix=SharedPrefixShape(prefix_tokens=2048, prefix_count=128),
    )
    assert PERF_WORKLOAD_SHAPES["agentic-code"] == PerfWorkloadShape(
        conversations=512,
        turns=48,
        prompt_tokens=2048,
        output_tokens=512,
        shared_prefix=SharedPrefixShape(prefix_tokens=4096, prefix_count=64),
    )
    assert PERF_WORKLOAD_SHAPES["agentic-code-long"] == PerfWorkloadShape(
        conversations=256,
        turns=19,
        prompt_tokens=10240,
        output_tokens=512,
        shared_prefix=SharedPrefixShape(prefix_tokens=32768, prefix_count=16),
    )


def test_shared_prefix_texts_are_distinct_deterministic_and_cycled(
    tmp_path: Path,
) -> None:
    shape = _shape(conversations=5, turns=1, shared_prefix=SharedPrefixShape(16, 3))
    first = _shared_prefix_texts(shape, 42, "shared")
    second = _shared_prefix_texts(shape, 42, "shared")

    assert first == second
    assert len(first) == 3
    assert len(set(first)) == 3
    assert all(count_tokens(text) == 16 for text in first)
    assert _shared_prefix_texts(_shape(shared_prefix=None), 42, "shared") == ()

    report = build_perf_workload_dataset(
        tmp_path / "shared.jsonl",
        "shared",
        shape=shape,
    )
    rows = [
        json.loads(line) for line in report.output_path.read_text(encoding="utf-8").splitlines()
    ]

    assert [row["prefix"] for row in rows] == [first[0], first[1], first[2], first[0], first[1]]
    assert report.distinct_shared_prefix_count == 3


def test_build_is_deterministic_for_a_seed_and_changes_with_another(tmp_path: Path) -> None:
    shape = _shape(shared_prefix=SharedPrefixShape(16, 2))
    first = build_perf_workload_dataset(tmp_path / "first.jsonl", "same", 42, shape)
    second = build_perf_workload_dataset(tmp_path / "second.jsonl", "same", 42, shape)
    other = build_perf_workload_dataset(tmp_path / "other.jsonl", "same", 43, shape)

    assert first.output_path.read_bytes() == second.output_path.read_bytes()
    assert first.output_sha256 == second.output_sha256
    assert first.output_sha256 != other.output_sha256
    assert first.output_path.read_bytes() != other.output_path.read_bytes()


def test_jsonl_rows_expose_only_the_declared_turn_fields(tmp_path: Path) -> None:
    shape = _shape(conversations=3, turns=2, prompt_tokens=32, output_tokens=8)
    report = build_perf_workload_dataset(tmp_path / "rows.jsonl", "rows", shape=shape)
    rows = [
        json.loads(line) for line in report.output_path.read_text(encoding="utf-8").splitlines()
    ]

    expected_keys = {"prefix"}
    for turn in range(2):
        expected_keys.update(
            {
                f"prompt_{turn}",
                f"prompt_tokens_count_{turn}",
                f"output_tokens_count_{turn}",
            }
        )
    assert len(rows) == 3
    for row in rows:
        assert set(row) == expected_keys
        assert "requests_per_concurrency" not in row
        assert "max_seconds" not in row
        for turn in range(2):
            assert row[f"prompt_tokens_count_{turn}"] == 32
            assert row[f"output_tokens_count_{turn}"] == 8
            assert count_tokens(row[f"prompt_{turn}"]) == 32


def test_build_report_exposes_the_contract_fields(tmp_path: Path) -> None:
    shape = _shape(conversations=2, turns=3, shared_prefix=SharedPrefixShape(8, 2))
    report = build_perf_workload_dataset(tmp_path / "report", "report", shape=shape)

    assert [field.name for field in fields(PerfWorkloadBuildReport)] == [
        "conversations_count",
        "turns_per_conversation",
        "distinct_shared_prefix_count",
        "output_path",
        "output_sha256",
    ]
    assert report.conversations_count == 2
    assert report.turns_per_conversation == 3
    assert report.distinct_shared_prefix_count == 2
    assert report.output_path.is_file()
    assert re.fullmatch(r"[0-9a-f]{64}", report.output_sha256)


def test_concurrency_levels_of_uses_budget_keys_not_alphabetical_strings() -> None:
    assert concurrency_levels_of(_dataset({16: 5, 2: 5, 4: 5}), [1, 8]) == [2, 4, 16]
    assert concurrency_levels_of(_dataset(), [8, 1, 4]) == [1, 4, 8]
    assert concurrency_levels_of(None, None) == [
        1,
        2,
        4,
        8,
        16,
        32,
        48,
        64,
        96,
        128,
        160,
        192,
        224,
        256,
    ]
