"""Tests du profil de jetons et du classifieur de forme de charge."""

from __future__ import annotations

from apps.engine.models.benchmark_comparison import (
    BasketCard,
    ComparisonPoint,
    ComparisonSeries,
    DatasetOption,
    DatasetTokens,
    dataset_token_profile,
    workload_profile_family,
)
from apps.engine.models.dataset import Dataset


def test_dataset_tokens_total() -> None:
    tokens = DatasetTokens(prompt_tokens=8192, output_tokens=1024)

    assert tokens.total_tokens == 9216


def test_dataset_token_profile_flat_config() -> None:
    profile = dataset_token_profile({"prompt_tokens": 8192, "output_tokens": 1024})

    assert profile == DatasetTokens(prompt_tokens=8192, output_tokens=1024)


def test_dataset_token_profile_nested_config() -> None:
    profile = dataset_token_profile(
        {"dataset_config": {"prompt_tokens": 1024, "output_tokens": 4096}}
    )

    assert profile == DatasetTokens(prompt_tokens=1024, output_tokens=4096)


def test_dataset_token_profile_missing_part_is_none() -> None:
    assert dataset_token_profile({"prompt_tokens": 8192}) is None
    assert dataset_token_profile(None) is None


def test_workload_profile_family_matches_reference_shapes() -> None:
    assert (
        workload_profile_family(DatasetTokens(prompt_tokens=8000, output_tokens=500)) == "balanced"
    )
    assert (
        workload_profile_family(DatasetTokens(prompt_tokens=8000, output_tokens=100))
        == "prefill_intensive"
    )
    assert (
        workload_profile_family(DatasetTokens(prompt_tokens=500, output_tokens=2500))
        == "decode_intensive"
    )


def test_workload_profile_family_keeps_historical_shapes() -> None:
    assert workload_profile_family(DatasetTokens(prompt_tokens=8192, output_tokens=1024)) == (
        "balanced"
    )
    assert workload_profile_family(DatasetTokens(prompt_tokens=32768, output_tokens=256)) == (
        "prefill_intensive"
    )
    assert workload_profile_family(DatasetTokens(prompt_tokens=1024, output_tokens=4096)) == (
        "decode_intensive"
    )


def test_workload_profile_family_prefers_closest_ratio() -> None:
    assert workload_profile_family(DatasetTokens(prompt_tokens=4096, output_tokens=2048)) == (
        "balanced"
    )


def test_dataset_option_carries_profile_and_family() -> None:
    option = DatasetOption(
        name="balanced-8192-1024",
        tokens=DatasetTokens(prompt_tokens=8192, output_tokens=1024),
        workload_family="balanced",
    )

    assert option.name == "balanced-8192-1024"
    assert option.tokens is not None
    assert option.tokens.total_tokens == 9216


def test_basket_card_and_series_total_gpus() -> None:
    card = BasketCard(deployment_key="dep-a", dataset="balanced-8192-1024", label="A")
    series = ComparisonSeries(
        deployment_key=card.deployment_key,
        label=card.label,
        gpu_type="B300",
        num_gpus=4,
        max_system_replicas=2,
        points=[ComparisonPoint(concurrency=8, itl_p95_ms=20.0)],
    )

    assert series.total_gpus == 8
    assert series.points[0].concurrency == 8


def test_comparison_series_defaults_to_single_replica() -> None:
    series = ComparisonSeries(deployment_key="dep-a", num_gpus=2)

    assert series.total_gpus == 2


def test_dataset_token_profile_reads_serialized_file_dataset() -> None:
    dataset = Dataset.model_validate(
        {
            "graded": False,
            "is_run_by_default": False,
            "file_dataset": {
                "conversations": 1,
                "turns": 1,
                "expected_sha256": "a" * 64,
                "prompt_tokens": 8192,
                "output_tokens": 256,
            },
        }
    )

    serialized = dataset.model_dump()

    assert serialized["dataset_config"] is None
    assert dataset_token_profile(serialized) == DatasetTokens(
        prompt_tokens=8192,
        output_tokens=256,
    )
