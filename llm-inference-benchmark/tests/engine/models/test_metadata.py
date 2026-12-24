"""Tests de l'identité de banc et de la norme de lancement."""

from __future__ import annotations

from copy import deepcopy
from typing import Any, cast

import pytest

from apps.engine.constants import VLLM_ARG_FIELD_NAMES
from apps.engine.models.manifest_inspection import manifest_inspection_of
from apps.engine.models.metadata import (
    REQUEST_BEARING_METADATA_FIELDS,
    SystemMetadata,
    _merge_metadata_overrides,
    editable_metadata_fields,
    launch_standard_reasons,
    parse_metadata_override_pairs,
)

MANIFEST: dict[str, object] = {
    "metadata": {
        "name": "qwen3-8",
        "labels": {"node-pool": "b300-pool"},
    },
    "spec": {
        "predictor": {
            "maxReplicas": 1,
            "model": {
                "runtime": "vllm-openai-v0.8.1",
                "storageUri": "s3://models/Qwen/Qwen3-8B",
                "args": [
                    "--served-model-name=qwen3-8-fp8",
                    "--tensor-parallel-size",
                    "2",
                    "--max-model-len=8192",
                    "--quantization=fp8",
                    "--no-enforce-eager",
                ],
                "resources": {
                    "limits": {"cpu": "8", "memory": "32Gi", "nvidia.com/gpu": "2"},
                    "requests": {"cpu": "4", "memory": "16Gi"},
                },
                "env": [{"name": "RECIPE_VERSION", "value": "2026.01"}],
            },
        }
    },
    "status": {"url": "http://qwen3-8.default.example.com"},
}


def complete_metadata(**overrides: object) -> SystemMetadata:
    values: dict[str, object] = {
        "gpu_type": "B300",
        "num_gpus": 2,
        "max_system_replicas": 1,
        "runtime_version": "vllm-openai-v0.8.1",
        "served_model_name": "qwen3-8",
        "model": "Qwen/Qwen3-8B",
        "target": "http://qwen3-8.default.example.com",
        "max_model_len": 8192,
    }
    values.update(overrides)
    return SystemMetadata.model_validate(values)


def test_system_short_id_is_storage_compatible() -> None:
    metadata = complete_metadata()

    assert metadata.model_identity == "qwen3-8"
    assert metadata.system_short_id == "qwen3-8_1x2B300_vllm-openai-v0.8.1"


def test_overwrite_wins_over_served_name() -> None:
    metadata = complete_metadata(
        served_model_name="qwen3-8",
        overwrite_served_model_name="qwen3-8-fp8",
    )

    assert metadata.model_identity == "qwen3-8-fp8"
    assert metadata.system_short_id.startswith("qwen3-8-fp8_")


def test_request_model_name_uses_served_name_while_report_keeps_alias() -> None:
    metadata = complete_metadata(
        served_model_name="qwen3-8-fp8",
        overwrite_served_model_name="qwen3-8-fp8-report",
    )

    assert metadata.model_identity == "qwen3-8-fp8-report"
    assert metadata.request_model_name == "qwen3-8-fp8"


def test_engine_setting_conflicts_are_kept() -> None:
    metadata = complete_metadata(
        engine_setting_conflicts={"tensor_parallel_size": {"args": 2, "env": 4}}
    )

    assert metadata.engine_setting_conflicts["tensor_parallel_size"] == {
        "args": 2,
        "env": 4,
    }


def test_every_vllm_argument_has_a_field() -> None:
    assert set(VLLM_ARG_FIELD_NAMES) <= set(SystemMetadata.model_fields)


def test_launch_standard_accepts_complete_identity() -> None:
    assert launch_standard_reasons(complete_metadata()) == []


def test_launch_standard_lists_missing_facts() -> None:
    reasons = launch_standard_reasons(SystemMetadata())

    assert "type d'accélérateur manquant" in reasons
    assert "nombre de GPU manquant" in reasons
    assert "chemin de poids manquant" in reasons
    assert any(reason.startswith("runtime illisible") for reason in reasons)
    assert "nom de modèle manquant" in reasons


def test_launch_standard_rejects_invalid_served_name() -> None:
    reasons = launch_standard_reasons(complete_metadata(served_model_name="Qwen3-8"))

    assert any("nom de modèle invalide" in reason for reason in reasons)


def test_launch_standard_accepts_catalog_dotted_served_name() -> None:
    reasons = launch_standard_reasons(
        complete_metadata(served_model_name="qwen3.8-27b", model="Qwen/Qwen3.8-27B")
    )

    assert reasons == []


def test_launch_standard_rejects_runtime_knobs_in_name() -> None:
    reasons = launch_standard_reasons(complete_metadata(served_model_name="qwen3-8-tp2"))

    assert any("réglage d'exécution interdit" in reason for reason in reasons)


def test_launch_standard_rejects_missing_quantization_suffix() -> None:
    reasons = launch_standard_reasons(
        complete_metadata(
            model="Qwen/Qwen3-8B-FP8",
            quantization="fp8",
        )
    )

    assert any("quantification incohérente" in reason for reason in reasons)


def test_launch_standard_accepts_matching_quantization_suffix() -> None:
    reasons = launch_standard_reasons(
        complete_metadata(
            served_model_name="qwen3-8-fp8",
            model="Qwen/Qwen3-8B-FP8",
            quantization="fp8",
        )
    )

    assert reasons == []


def test_from_k8_deployment_resources_raises_for_incomplete_manifest() -> None:
    with pytest.raises(ValueError, match="identité de banc non conforme"):
        SystemMetadata.from_k8_deployment_resources({"resources": []})


def test_parse_deployment_resources_does_not_judge() -> None:
    metadata = SystemMetadata.parse_deployment_resources({"resources": []})

    assert metadata.gpu_type is None
    assert launch_standard_reasons(metadata) != []


def test_parse_deployment_resources_scrapes_manifest() -> None:
    metadata = SystemMetadata.parse_deployment_resources(MANIFEST)

    assert metadata.gpu_type == "B300"
    assert metadata.num_gpus == 2
    assert metadata.system_max_cpu == "8"
    assert metadata.system_max_memory == "32Gi"
    assert metadata.max_system_replicas == 1
    assert metadata.runtime_version == "vllm-openai-v0.8.1"
    assert metadata.served_model_name == "qwen3-8-fp8"
    assert metadata.model == "s3://models/Qwen/Qwen3-8B"
    assert metadata.max_model_len == 8192
    assert metadata.quantization == "fp8"
    assert metadata.enforce_eager is False
    assert metadata.recipes_version == "2026.01"
    assert metadata.target == "http://qwen3-8.default.example.com"
    assert launch_standard_reasons(metadata) == []


def test_required_affinity_gpu_product_is_consistent_and_annotations_are_read() -> None:
    mixed: dict[str, Any] = deepcopy(MANIFEST)
    mixed["spec"]["predictor"]["affinity"] = {
        "nodeAffinity": {
            "requiredDuringSchedulingIgnoredDuringExecution": {
                "nodeSelectorTerms": [
                    {
                        "matchExpressions": [
                            {
                                "key": "amd.com/gpu.product",
                                "operator": "In",
                                "values": ["MI355X", "MI325X"],
                            }
                        ]
                    }
                ]
            }
        }
    }
    mixed["metadata"]["labels"] = {}
    assert SystemMetadata.parse_deployment_resources(mixed).gpu_type is None

    annotated: dict[str, Any] = deepcopy(MANIFEST)
    annotated["metadata"]["annotations"] = {"benchmark.io/gpu-product": "MI355X"}
    annotated["metadata"]["labels"] = {}
    assert SystemMetadata.parse_deployment_resources(annotated).gpu_type == "MI355X"

    unconstrained: dict[str, Any] = deepcopy(MANIFEST)
    unconstrained["metadata"]["labels"] = {}
    unconstrained["spec"]["predictor"]["affinity"] = {
        "nodeAffinity": {
            "requiredDuringSchedulingIgnoredDuringExecution": {
                "nodeSelectorTerms": [
                    {
                        "matchExpressions": [
                            {
                                "key": "amd.com/gpu.product",
                                "operator": "In",
                                "values": ["MI355X"],
                            }
                        ]
                    },
                    {
                        "matchExpressions": [
                            {
                                "key": "kubernetes.io/arch",
                                "operator": "In",
                                "values": ["amd64"],
                            }
                        ]
                    },
                ]
            }
        }
    }
    assert SystemMetadata.parse_deployment_resources(unconstrained).gpu_type is None


def test_from_k8_deployment_resources_applies_overrides() -> None:
    metadata = SystemMetadata.from_k8_deployment_resources(
        MANIFEST,
        num_gpus="4",
        gpu_type="B200",
    )

    assert metadata.num_gpus == 4
    assert metadata.gpu_type == "B200"
    assert metadata.system_short_id == "qwen3-8-fp8_1x4B200_vllm-openai-v0.8.1"


def test_parse_metadata_override_pairs() -> None:
    parsed = parse_metadata_override_pairs(["num_gpus=4", "runtime_version=vllm-openai-v0.8.1"])

    assert parsed == {"num_gpus": "4", "runtime_version": "vllm-openai-v0.8.1"}


def test_parse_metadata_override_pairs_rejects_malformed() -> None:
    with pytest.raises(ValueError, match="champ=valeur"):
        parse_metadata_override_pairs(["num_gpus"])
    with pytest.raises(ValueError, match="inconnu"):
        parse_metadata_override_pairs(["inconnu=1"])


def test_merge_refuses_request_bearing_overrides() -> None:
    for field in REQUEST_BEARING_METADATA_FIELDS:
        with pytest.raises(ValueError, match="surcharge interdite"):
            _merge_metadata_overrides(complete_metadata(), {field: "valeur"})


def test_merge_applies_typed_overrides() -> None:
    metadata = _merge_metadata_overrides(
        complete_metadata(),
        {"num_gpus": "4", "enforce_eager": "true", "extra_args": '{"model_source": "hf"}'},
    )

    assert metadata.num_gpus == 4
    assert metadata.enforce_eager is True
    assert metadata.extra_args == {"model_source": "hf"}


def test_merge_rejects_invalid_override_value() -> None:
    with pytest.raises(ValueError):
        _merge_metadata_overrides(complete_metadata(), {"num_gpus": "zero"})


def test_editable_fields_exclude_request_bearing_and_traces() -> None:
    editable = editable_metadata_fields()

    assert "gpu_type" in editable
    assert "model" in editable
    assert "served_model_name" not in editable
    assert "target" not in editable
    assert "engine_setting_conflicts" not in editable
    assert "request_body_amendments" not in editable


def test_authentication_arguments_never_reach_serialized_metadata() -> None:
    manifest = deepcopy(MANIFEST)
    model = cast(Any, manifest)["spec"]["predictor"]["model"]
    model["args"] = [
        *model["args"],
        "--api-key=SENTINEL-SECRET",
        "--hf-token",
        "SENTINEL-HF",
    ]

    metadata = SystemMetadata.parse_deployment_resources(manifest)

    assert metadata.extra_args == {}
    assert "SENTINEL-SECRET" not in metadata.model_dump_json()
    assert "SENTINEL-HF" not in metadata.model_dump_json()
    assert "SENTINEL-SECRET" not in manifest_inspection_of(metadata).model_dump_json()


def test_list_wrapped_inference_service_keeps_all_facts() -> None:
    alone = SystemMetadata.parse_deployment_resources(MANIFEST)
    listed = SystemMetadata.parse_deployment_resources([MANIFEST])
    with_route = SystemMetadata.parse_deployment_resources(
        [MANIFEST, {"kind": "Route", "spec": {"host": "qwen3-8.example.com"}}]
    )

    assert listed.model_dump() == alone.model_dump()
    assert with_route.model_dump() == alone.model_dump()


def test_generic_engine_image_is_not_a_gpu_product() -> None:
    manifest = {
        "kind": "InferenceService",
        "spec": {
            "predictor": {
                "model": {
                    "image": "vllm/vllm-openai:v0.8.1",
                    "runtime": "vllm-openai-v0.8.1",
                    "storageUri": "s3://models/Qwen/Qwen3-8B",
                    "args": ["--served-model-name=qwen3-8-fp8"],
                }
            }
        },
    }

    metadata = SystemMetadata.parse_deployment_resources(manifest)

    assert metadata.gpu_type is None


def test_gpu_product_resource_is_used_when_present() -> None:
    manifest = {
        "kind": "InferenceService",
        "spec": {
            "predictor": {
                "model": {
                    "runtime": "vllm-openai-v0.8.1",
                    "storageUri": "s3://models/Qwen/Qwen3-8B",
                    "args": ["--served-model-name=qwen3-8-fp8"],
                    "resources": {"limits": {"nvidia.com/gpu.product": "NVIDIA-B200"}},
                }
            }
        },
    }

    metadata = SystemMetadata.parse_deployment_resources(manifest)

    assert metadata.gpu_type == "B200"


def test_gpu_count_uses_full_parallelism_product() -> None:
    manifest = {
        "kind": "InferenceService",
        "spec": {
            "predictor": {
                "model": {
                    "runtime": "vllm-openai-v0.8.1",
                    "storageUri": "s3://models/Qwen/Qwen3-8B",
                    "args": [
                        "--served-model-name=qwen3-8-fp8",
                        "--tensor-parallel-size=2",
                        "--pipeline-parallel-size=4",
                        "--data-parallel-size=2",
                    ],
                }
            }
        },
    }

    metadata = SystemMetadata.parse_deployment_resources(manifest)

    assert metadata.num_gpus == 16


def test_explicit_gpu_limit_wins_over_parallelism_product() -> None:
    manifest = deepcopy(MANIFEST)
    model = cast(Any, manifest)["spec"]["predictor"]["model"]
    model["args"] = [
        "--served-model-name=qwen3-8-fp8",
        "--tensor-parallel-size=2",
        "--pipeline-parallel-size=4",
    ]
    model["resources"] = {"limits": {"nvidia.com/gpu": "2"}}

    metadata = SystemMetadata.parse_deployment_resources(manifest)

    assert metadata.num_gpus == 2


def test_served_name_with_leading_zero_is_preserved() -> None:
    manifest = {
        "kind": "InferenceService",
        "spec": {
            "predictor": {
                "model": {
                    "runtime": "vllm-openai-v0.8.1",
                    "storageUri": "s3://models/Qwen/Qwen3-8B",
                    "args": ["--served-model-name=0012"],
                }
            }
        },
    }

    metadata = SystemMetadata.parse_deployment_resources(manifest)

    assert metadata.served_model_name == "0012"


def test_merge_refuses_computed_field_overrides() -> None:
    metadata = complete_metadata(
        engine_setting_conflicts={"tensor_parallel_size": {"args": 2, "env": 4}}
    )

    with pytest.raises(ValueError, match="calculés"):
        _merge_metadata_overrides(metadata, {"engine_setting_conflicts": "{}"})

    with pytest.raises(ValueError, match="calculés"):
        SystemMetadata.from_k8_deployment_resources(
            MANIFEST,
            engine_setting_conflicts="{}",
        )


def test_launch_standard_reasons_does_not_raise_on_invalid_preview() -> None:
    reasons = launch_standard_reasons({"num_gpus": -1})

    assert any("métadonnée invalide" in reason for reason in reasons)
    assert any("nombre de GPU manquant" in reason for reason in reasons)
