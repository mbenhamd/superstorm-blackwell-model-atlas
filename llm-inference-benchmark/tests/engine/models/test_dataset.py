"""Tests des conteneurs de dataset et de catalogue de modèles.

Les cas restent hors ligne : aucun fichier de ``config/`` ou ``data/`` n'est
lu. Les fixtures locales figent les formes du contrat 007.
"""

from __future__ import annotations

from datetime import date
from typing import Any

import pytest
from pydantic import ValidationError

from apps.engine.models import model_catalog
from apps.engine.models.dataset import (
    Dataset,
    DatasetConfig,
    FileDatasetConfig,
    GuidellmOverrides,
    SyntheticTextPrefixBucketConfig,
)
from apps.engine.models.model_catalog import (
    ModelCard,
    ModelVariant,
    model_for_benchmark_name,
    normalize_model_key,
)


def synthetic_config(**overrides: Any) -> DatasetConfig:
    """Construit une forme synthétique déterministe pour les tests."""
    payload: dict[str, Any] = {
        "conversations": 8,
        "turns": 1,
        "prompt_tokens": 128,
        "output_tokens": 64,
    }
    payload.update(overrides)
    return DatasetConfig.model_validate(payload)


def file_config(**overrides: Any) -> FileDatasetConfig:
    """Construit une forme fichier avec un pin SHA-256 valide."""
    payload: dict[str, Any] = {
        "conversations": 8,
        "turns": 1,
        "expected_sha256": "a" * 64,
        "prompt_tokens": 128,
        "output_tokens": 64,
    }
    payload.update(overrides)
    return FileDatasetConfig.model_validate(payload)


def dataset(**overrides: Any) -> Dataset:
    """Construit un dataset synthétique minimal valide."""
    payload: dict[str, Any] = {
        "graded": False,
        "is_run_by_default": True,
        "dataset_config": synthetic_config(),
    }
    payload.update(overrides)
    return Dataset.model_validate(payload)


def model_card_payload(**overrides: Any) -> dict[str, Any]:
    """Construit une carte de modèle complète pour les tests."""
    payload: dict[str, Any] = {
        "key": "gemma-4-31b-it",
        "company": "google",
        "name": "Gemma 4 31B IT",
        "hf_id": "google/gemma-4-31B-it",
        "revision": "842da3794eaa0b77d5f08bae87a17459d91ff475",
        "license": "Apache-2.0",
        "layout": "windowed-dense",
        "total_b": None,
        "active_b": None,
        "family_total_b": 31.0,
        "family_active_b": 31.0,
        "context_tokens": 262144,
        "parameter_count_note": "Comptage arrondi de la famille texte.",
        "evidence_status": "Cartes et configuration épinglées ; non chargé.",
        "variants": [
            {
                "key": "bf16",
                "hf_id": "google/gemma-4-31B-it",
                "precision": "BF16",
                "status": "Vérifié au commit épinglé.",
            }
        ],
        "readme_md": "# Gemma 4 31B IT\n",
        "baseline_tp": 1,
        "headline": "Dense multimodal 31B.",
        "recommended": "TP1 BF16 comme ancre de qualité.",
        "config_projection": {"layers": 60},
        "engine_reviews": {"vllm-v0.35.0": {"reviewed_on": "2026-12-09"}},
        "additional_readmes": [],
        "raw": {"key": "gemma-4-31b-it"},
        "as_of": "2026-12-09",
        "schema_version": 1,
        "atlas_commit": "0" * 40,
    }
    payload.update(overrides)
    return payload


def test_guidellm_overrides_has_the_guidellm_fields() -> None:
    assert list(GuidellmOverrides.model_fields) == [
        "max_seconds",
        "warmup",
        "cooldown",
        "requests_per_concurrency",
        "concurrencies",
        "sample_requests",
        "extras",
        "max_tokens",
    ]


def test_guidellm_overrides_rejects_unknown_key() -> None:
    with pytest.raises(ValidationError):
        GuidellmOverrides.model_validate({"unknown": 1})


def test_guidellm_overrides_accepts_zero_warmup_and_cooldown() -> None:
    defaults = GuidellmOverrides()
    assert defaults.warmup is None
    assert defaults.cooldown is None

    overrides = GuidellmOverrides(warmup=0, cooldown=0)

    assert overrides.warmup == 0
    assert overrides.cooldown == 0
    assert overrides.max_seconds is None
    assert overrides.sample_requests is None
    assert overrides.max_tokens is None
    assert overrides.requests_per_concurrency == {}
    assert overrides.extras == {}


def test_guidellm_overrides_accepts_positive_budgets() -> None:
    overrides = GuidellmOverrides(
        max_seconds=60.0,
        requests_per_concurrency={1: 4, 8: 32},
        sample_requests=128,
        extras={"ignore": ["output"]},
        max_tokens=256,
    )

    assert overrides.requests_per_concurrency == {1: 4, 8: 32}
    assert overrides.sample_requests == 128
    assert overrides.extras == {"ignore": ["output"]}
    assert overrides.max_tokens == 256


@pytest.mark.parametrize(
    "payload",
    [
        {"max_seconds": 0},
        {"concurrencies": []},
        {"concurrencies": [1, True]},
        {"concurrencies": [2, 2]},
        {"concurrencies": [0]},
        {"concurrencies": [1], "requests_per_concurrency": {2: 4}},
        {"sample_requests": 0},
        {"max_tokens": 0},
        {"requests_per_concurrency": {0: 1}},
        {"requests_per_concurrency": {1: 0}},
        {"requests_per_concurrency": {-1: 1}},
        {"requests_per_concurrency": {1: -1}},
    ],
)
def test_guidellm_overrides_rejects_non_positive_budgets(payload: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        GuidellmOverrides.model_validate(payload)


@pytest.mark.parametrize("value", ["a" * 64, "A" * 64, "0123456789abcdef" * 4])
def test_file_dataset_accepts_a_64_hex_sha256(value: str) -> None:
    assert file_config(expected_sha256=value).expected_sha256 == value


@pytest.mark.parametrize(
    "value",
    ["a" * 63, "a" * 65, "g" * 64, "", "a" * 64 + " "],
)
def test_file_dataset_rejects_a_non_64_hex_sha256(value: str) -> None:
    with pytest.raises(ValidationError):
        file_config(expected_sha256=value)


def test_dataset_requires_graded_and_run_by_default() -> None:
    assert Dataset.model_fields["graded"].is_required()
    assert Dataset.model_fields["is_run_by_default"].is_required()

    with pytest.raises(ValidationError):
        Dataset.model_validate({"is_run_by_default": True, "dataset_config": synthetic_config()})
    with pytest.raises(ValidationError):
        Dataset.model_validate({"graded": False, "dataset_config": synthetic_config()})


def test_dataset_requires_exactly_one_shape() -> None:
    with pytest.raises(ValidationError):
        Dataset.model_validate({"graded": False, "is_run_by_default": True})

    with pytest.raises(ValidationError):
        dataset(
            dataset_config=synthetic_config(),
            file_dataset=file_config(),
        )


def test_dataset_accepts_each_shape_with_overrides() -> None:
    overrides = GuidellmOverrides(sample_requests=16, max_tokens=32)
    synthetic = dataset(guidellm_overrides=overrides)
    file_dataset = dataset(
        dataset_config=None,
        file_dataset=file_config(),
        guidellm_overrides=overrides,
    )

    assert synthetic.dataset_config is not None
    assert synthetic.file_dataset is None
    assert synthetic.guidellm_overrides == overrides
    assert file_dataset.dataset_config is None
    assert file_dataset.file_dataset is not None
    assert file_dataset.guidellm_overrides == overrides


def test_dataset_rejects_an_unknown_request_format() -> None:
    with pytest.raises(ValidationError):
        dataset(request_format="responses")


def test_dataset_rejects_unique_prompt_prefix_with_shared_prefixes() -> None:
    bucket = SyntheticTextPrefixBucketConfig(prefix_tokens=2048, prefix_count=128)
    config = synthetic_config(prefix_buckets=[bucket])

    with pytest.raises(ValidationError):
        dataset(unique_prompt_prefix=True, dataset_config=config)


def test_dataset_rejects_unique_prompt_prefix_with_multiple_turns() -> None:
    config = synthetic_config(turns=2)

    with pytest.raises(ValidationError):
        dataset(unique_prompt_prefix=True, dataset_config=config)


def test_dataset_accepts_unique_prompt_prefix_with_one_turn() -> None:
    assert dataset(unique_prompt_prefix=True).unique_prompt_prefix is True


def test_synthetic_prefix_bucket_matches_guidellm_defaults() -> None:
    bucket = SyntheticTextPrefixBucketConfig()

    assert bucket.bucket_weight == 100
    assert bucket.prefix_count == 1
    assert bucket.prefix_tokens == 0


@pytest.mark.parametrize(
    "payload",
    [
        {"bucket_weight": 0},
        {"prefix_count": 0},
        {"prefix_tokens": -1},
    ],
)
def test_synthetic_prefix_bucket_rejects_invalid_values(payload: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        SyntheticTextPrefixBucketConfig.model_validate(payload)


def test_synthetic_config_accepts_optional_distribution_fields() -> None:
    config = synthetic_config(
        prompt_tokens_stdev=8,
        prompt_tokens_min=64,
        prompt_tokens_max=256,
        output_tokens_stdev=4,
        output_tokens_min=32,
        output_tokens_max=128,
    )

    assert config.prompt_tokens_stdev == 8
    assert config.prompt_tokens_min == 64
    assert config.prompt_tokens_max == 256
    assert config.output_tokens_stdev == 4
    assert config.output_tokens_min == 32
    assert config.output_tokens_max == 128


@pytest.mark.parametrize(
    "payload",
    [
        {"prompt_tokens_stdev": 0},
        {"prompt_tokens_min": 0},
        {"prompt_tokens_max": -1},
        {"output_tokens_stdev": 0},
        {"output_tokens_min": 0},
        {"output_tokens_max": -1},
    ],
)
def test_synthetic_config_rejects_non_positive_distribution_knobs(
    payload: dict[str, Any],
) -> None:
    with pytest.raises(ValidationError):
        synthetic_config(**payload)


def test_normalize_model_key() -> None:
    assert normalize_model_key("  Qwen3.8_27B  ") == "qwen3-8-27b"
    assert normalize_model_key("A..B__C") == "a-b-c"
    assert normalize_model_key("--A---B--") == "a-b"


def test_model_for_benchmark_name_applies_alias_and_dot_normalization() -> None:
    assert model_for_benchmark_name("gemma-4-31b-no-spec") == "gemma-4-31b-it"
    assert model_for_benchmark_name("Gemma.4.31B.IT") == "gemma-4-31b-it"
    assert model_for_benchmark_name("RedHatAI/gemma-4-31B-it-FP8") == "gemma-4-31b-it"
    assert model_for_benchmark_name("unknown-model") == "unknown-model"


def test_model_for_benchmark_name_longest_match_wins(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setitem(model_catalog.BENCHMARK_NAME_ALIASES, "gemma-4", ["gemma-4-31b"])

    assert model_for_benchmark_name("gemma-4-31b-no-spec") == "gemma-4-31b-it"


def test_model_variant_accepts_a_null_hf_id_and_rejects_unknown_keys() -> None:
    variant = ModelVariant(key="fp8", hf_id=None, precision="FP8", status="Revu.")

    assert variant.hf_id is None
    with pytest.raises(ValidationError):
        ModelVariant.model_validate(
            {
                "key": "fp8",
                "hf_id": None,
                "precision": "FP8",
                "status": "Revu.",
                "revision": "inconnu",
            }
        )


def test_model_card_requires_every_catalog_field() -> None:
    card = ModelCard.model_validate(model_card_payload())

    assert card.key == "gemma-4-31b-it"
    assert card.total_b is None
    assert card.as_of == date(2026, 12, 9)
    assert card.additional_readmes == []

    payload = model_card_payload()
    del payload["atlas_commit"]
    with pytest.raises(ValidationError):
        ModelCard.model_validate(payload)


def test_model_card_rejects_unknown_key() -> None:
    with pytest.raises(ValidationError):
        ModelCard.model_validate(model_card_payload(unknown=True))
