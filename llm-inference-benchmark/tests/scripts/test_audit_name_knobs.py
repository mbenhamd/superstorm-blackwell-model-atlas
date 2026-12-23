from __future__ import annotations

import pytest

from scripts.db.audit_name_knobs import (
    NameKnobError,
    audit_name_knobs,
    canonical_identity,
    canonicalize_runtime_config,
    is_name_knob,
    normalize_knob_name,
)


def test_normalize_knob_name_accepts_cli_and_camel_case() -> None:
    assert normalize_knob_name("--served-model-name") == "served_model_name"
    assert normalize_knob_name("servedModelName") == "served_model_name"
    assert normalize_knob_name("tensor_parallel_size") == "tensor_parallel_size"


def test_value_free_marker_is_dropped() -> None:
    canonical = canonicalize_runtime_config(
        {
            "served_model_name": "Kimi-K3",
            "tensor_parallel_size": 8,
            "trust_remote_code": True,
            "enforce_eager": False,
        }
    )
    assert canonical == {"served_model_name": "Kimi-K3", "tensor_parallel_size": 8}


def test_marker_with_value_is_refused() -> None:
    for value in ("yes", 1, 0):
        with pytest.raises(NameKnobError, match="identité ambiguë"):
            canonicalize_runtime_config({"trust_remote_code": value})


def test_conflicting_aliases_are_refused() -> None:
    with pytest.raises(NameKnobError, match="défini deux fois"):
        canonicalize_runtime_config({"served_model_name": "kimi", "--served-model-name": "other"})


def test_duplicate_aliases_are_refused_even_with_the_same_value() -> None:
    with pytest.raises(NameKnobError, match="défini deux fois"):
        canonicalize_runtime_config({"served_model_name": "kimi", "--served-model-name": "kimi"})


def test_unknown_name_knob_is_refused() -> None:
    with pytest.raises(NameKnobError, match="name knob inconnu"):
        canonicalize_runtime_config({"deployment_name": "private-target"})


def test_audit_reports_retained_and_dropped() -> None:
    report = audit_name_knobs(
        {
            "model_name": "Kimi-K3",
            "tokenizer": "moonshotai/Kimi-K3",
            "trust_remote_code": True,
            "tensor_parallel_size": 8,
        }
    )
    assert report.retained == {
        "model_name": "Kimi-K3",
        "tokenizer": "moonshotai/Kimi-K3",
    }
    assert report.dropped == ("trust_remote_code",)
    assert report.name_knobs == ("model_name", "tokenizer")


def test_identity_includes_name_knobs() -> None:
    identity = canonical_identity(
        {
            "model_name": "Kimi-K3",
            "gpu_type": "MI355X",
            "num_gpus": 8,
            "max_system_replicas": 1,
            "runtime_version": "vllm-0.11",
            "dataset": "unique-prompts",
            "runtime_config": {"served_model_name": "kimi", "trust_remote_code": True},
        }
    )
    assert identity["runtime_config"] == {"served_model_name": "kimi"}
    assert is_name_knob("served_model_name")


def test_identity_refuses_missing_axis() -> None:
    with pytest.raises(NameKnobError, match="identité incomplète"):
        canonical_identity(
            {
                "model_name": "Kimi-K3",
                "gpu_type": "MI355X",
                "num_gpus": 8,
                "max_system_replicas": 1,
                "runtime_version": "vllm-0.11",
                "dataset": "",
                "runtime_config": {},
            }
        )


def test_report_serialization_redacts_name_knob_values() -> None:
    report = audit_name_knobs({"served_model_name": "private-artifact", "trust_remote_code": True})
    payload = report.as_dict()
    assert payload["retained"] == ["served_model_name"]
    assert "private-artifact" not in repr(payload)


def test_marker_error_does_not_echo_the_rejected_value() -> None:
    with pytest.raises(NameKnobError) as raised:
        canonicalize_runtime_config({"trust_remote_code": "s3://private/model"})
    assert "s3://private/model" not in str(raised.value)
    assert "str" in str(raised.value)


def test_pinned_campaign_retains_the_writers_eager_boolean() -> None:
    for value in (True, False):
        config = {"campaign_recipe_sha256": "a" * 64, "enforce_eager": value}
        assert canonicalize_runtime_config(config) == config
        assert audit_name_knobs(config).dropped == ()


def test_pinned_campaign_retains_eager_boolean_with_camel_recipe_key() -> None:
    config = {"campaignRecipeSha256": "a" * 64, "enforce_eager": False}
    assert canonicalize_runtime_config(config) == {
        "campaign_recipe_sha256": "a" * 64,
        "enforce_eager": False,
    }
    assert audit_name_knobs(config).dropped == ()


def test_campaign_recipe_aliases_still_collide_after_normalization() -> None:
    with pytest.raises(NameKnobError, match="défini deux fois"):
        canonicalize_runtime_config(
            {"campaign_recipe_sha256": "a" * 64, "campaignRecipeSha256": "a" * 64}
        )
