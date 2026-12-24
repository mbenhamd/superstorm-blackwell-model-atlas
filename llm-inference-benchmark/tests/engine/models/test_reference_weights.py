"""Synthetic manifests for the reference model axis and quantization rules."""

from typing import Any

import pytest

from apps.engine.models.reference_weights import (
    reference_base_model_of,
    reference_canonical_model_name,
    reference_extra_args_of,
    reference_quant_name_reasons,
    reference_quantization_arg_token,
    reference_weights_family_of,
    reference_weights_path_of,
    reference_weights_precision_of,
    reference_weights_quantization_of,
)


@pytest.mark.parametrize(
    ("name", "axis", "family", "precision"),
    [
        ("Test.3_7B-FP8_E4M3", "test-3-7b-fp8-e4m3", "test-3-7b", "fp8-e4m3"),
        ("Test__7B-NVFP4", "test--7b-nvfp4", "test--7b", "nvfp4"),
        ("test-fp8-extra", "test-fp8-extra", "test-fp8-extra", ""),
        ("test-fp8-nvfp4", "test-fp8-nvfp4", "test-fp8", "nvfp4"),
        ("-fp8", "-fp8", "-fp8", ""),
        ("", "", "", ""),
    ],
)
def test_model_axis_keeps_the_precision_suffix(
    name: str, axis: str, family: str, precision: str
) -> None:
    assert reference_base_model_of(name) == axis
    assert reference_weights_family_of(name) == family
    assert reference_weights_precision_of(name) == precision


def test_normalized_extras_preserve_values_and_require_a_dictionary() -> None:
    extras = {"Model-Source": "Org/Test.3", "Use-FLAG": True, "size": 0}
    assert reference_extra_args_of({"extra_args": extras}) == {
        "model_source": "Org/Test.3",
        "use_flag": "True",
        "size": "0",
    }
    assert reference_extra_args_of({"extra_args": ["--quantization", "fp8"]}) == {}


@pytest.mark.parametrize(
    ("config", "path", "artifact"),
    [
        ({"model": "Org/Test.3/MAIN/ (cached)"}, "Org/Test.3/MAIN/ (cached)", "test-3"),
        ({"model": "default", "extra_args": {"model_path": "Org/Test"}}, "Org/Test", "test"),
        ({"model": None, "extra_args": {"model_path": "Org/Test"}}, "Org/Test", "test"),
        ({"model": "", "extra_args": {"model_path": "Org/Test"}}, "", None),
        ({"extra_args": {"model-path": "Org/Test"}}, "", None),
        ({"extra_args": {"model_path": 7}}, "", None),
        (
            {"model": "/mnt/models/main/", "served_model_name": "alias-fp8"},
            "/mnt/models/main/",
            None,
        ),
        ({"model_source": "Org/Test", "weights_path": "Org/Other"}, "", None),
    ],
)
def test_source_selection_and_missing_artifacts(
    config: dict[str, Any], path: str, artifact: str | None
) -> None:
    assert reference_weights_path_of(config) == path
    assert reference_canonical_model_name(config) == artifact


def test_download_source_supplies_artifact_when_model_is_generic() -> None:
    config = {
        "model": "/mnt/model",
        "extra_args": {
            "model_path": "Org/Other-FP8",
            "Model-Source": "s3://modelhub-model-huggingface-test/NVIDIA-Test.3_NVFP4/main",
        },
    }
    assert reference_canonical_model_name(config) == "test-3-nvfp4"
    assert reference_weights_quantization_of(config) == "nvfp4"
    assert (
        reference_canonical_model_name(
            {"extra_args": {"model_source": "s3://modelhub-model-huggingface-test/main"}}
        )
        is None
    )


def test_path_then_source_then_argument_determine_weight_precision() -> None:
    extras = {"model-source": "Org/Test-NVFP4", "quantization": "fp8_dynamic"}
    config = {"model": "Org/nvidia-Test-FP8_Block", "extra_args": extras}
    assert reference_canonical_model_name(config) == "test-fp8-block"
    assert reference_weights_quantization_of(config) == "fp8-block"
    assert reference_weights_quantization_of({"extra_args": extras}) == "nvfp4"
    fallback = {"model": "Org/Test", "extra_args": {"quantization": "fp8_dynamic"}}
    assert reference_canonical_model_name(fallback) == "test"
    assert reference_weights_quantization_of(fallback) == "fp8-dynamic"


@pytest.mark.parametrize(
    ("value", "token"),
    [
        ("ModelOpt_FP4", "nvfp4"),
        ("modelopt-fp4", ""),
        ("export.FP8_E4M3", "fp8_e4m3"),
        ("customFP8", "fp8"),
        ("unknown", ""),
    ],
)
def test_quantization_argument_and_unknown_residual(value: str, token: str) -> None:
    assert reference_quantization_arg_token(value) == token
    config = {"extra_args": {"Quantization": value}}
    assert reference_weights_quantization_of(config) == (token or "default")


def test_served_name_compute_dtype_and_cache_settings_cannot_declare_weight_precision() -> None:
    config = {
        "served_model_name": "test-kvfp8",
        "overwrite_served_model_name": "test-nvfp4",
        "dtype": "fp8",
        "kv_cache_dtype": "fp8",
        "quantization": "fp8",
        "extra_args": {"dtype": "bfloat16"},
    }
    assert reference_weights_quantization_of(config) == "default"
    assert reference_canonical_model_name(config) is None
    assert reference_quant_name_reasons(config, "test") == []
    assert reference_quant_name_reasons(config, "test-nvfp4")


def test_suffix_validation_uses_the_folded_spelling_verbatim() -> None:
    config = {"model": "Org/Test-FP8_E4M3"}
    assert reference_quant_name_reasons(config, "test-fp8-e4m3") == []
    for invalid in ("test", "test-fp8_e4m3", "test-fp8", "test-nvfp4"):
        assert "-fp8-e4m3" in reference_quant_name_reasons(config, invalid)[0]
