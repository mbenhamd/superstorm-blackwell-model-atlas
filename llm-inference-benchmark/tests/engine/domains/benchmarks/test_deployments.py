"""Tests hors ligne du scraper de manifestes de déploiement (006).

Aucun test ne touche le réseau : la sonde de corps est remplacée par un
double local et le scraper de fichier ne l'appelle jamais.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import pytest
import yaml

from apps.engine.domains.benchmarks.deployments import (
    _collapse_served_model_name,
    _collect_gpu_products,
    _engine_arg_text,
    _engine_recipe_args,
    _match_gpu_product_to_type,
    _merge_recipe_engine_args,
    _model_env_value,
    _normalize_arg_name,
    _raw_arg_text,
    _recipe_engine_args,
    _split_model_arg,
    _typed_arg_value,
    _unpack_model_args,
    _unpack_one_arg,
    _unpack_speculative_config,
    extract_data_parallel_size,
    extract_enable_expert_parallel,
    extract_gpu_type,
    extract_inference_service,
    extract_ingress,
    extract_max_model_len,
    extract_max_num_system_replicas,
    extract_node_pool_label,
    extract_num_gpu,
    extract_pipeline_parallel_size,
    extract_recipes_version,
    extract_route_or_ingress,
    extract_runtime_version,
    extract_served_model_name,
    extract_system_max_cpu,
    extract_system_max_memory,
    extract_target_url,
    extract_target_url_from_route_or_ingress,
    extract_tensor_parallel_size,
    extract_vllm_options,
    probe_and_record_request_body_amendments,
    read_and_parse_deployment_file,
)
from apps.engine.infra import endpoint_probe
from apps.engine.models.metadata import SystemMetadata

DEFAULT_RESOURCES: dict[str, Any] = {
    "requests": {"cpu": "4", "memory": "16Gi"},
    "limits": {"cpu": "8", "memory": "32Gi"},
}


def inference_service(
    *,
    name: str = "qwen3-8",
    labels: Mapping[str, str] | None = None,
    annotations: Mapping[str, str] | None = None,
    args: Sequence[str] = (),
    env: Mapping[str, str] | None = None,
    resources: Mapping[str, Any] | None = None,
    node_selector: Mapping[str, str] | None = None,
    node_affinity: Mapping[str, Any] | None = None,
    max_replicas: int = 1,
    runtime: str | None = "vllm-openai-v0.8.1",
    image: str | None = None,
    storage_uri: str = "s3://models/Qwen/Qwen3-8B",
) -> dict[str, Any]:
    """InferenceService KServe minimal et paramétrable."""
    model: dict[str, Any] = {
        "storageUri": storage_uri,
        "args": list(args),
        "resources": dict(resources if resources is not None else DEFAULT_RESOURCES),
    }
    if runtime is not None:
        model["runtime"] = runtime
    if image is not None:
        model["image"] = image
    if env is not None:
        model["env"] = [{"name": key, "value": value} for key, value in env.items()]
    if node_selector is not None:
        model["nodeSelector"] = dict(node_selector)

    predictor: dict[str, Any] = {"maxReplicas": max_replicas, "model": model}
    if node_affinity is not None:
        predictor["affinity"] = {"nodeAffinity": node_affinity}

    metadata: dict[str, Any] = {"name": name}
    if labels is not None:
        metadata["labels"] = dict(labels)
    if annotations is not None:
        metadata["annotations"] = dict(annotations)

    return {
        "apiVersion": "serving.kserve.io/v1beta1",
        "kind": "InferenceService",
        "metadata": metadata,
        "spec": {"predictor": predictor},
        "status": {"url": f"http://{name}.default.svc.cluster.local"},
    }


def route_fixture(
    *,
    host: str = "qwen3-8.example.com",
    path: str = "/",
    tls: bool = True,
) -> dict[str, Any]:
    """Route OpenShift exposant le service."""
    spec: dict[str, Any] = {"host": host, "path": path}
    if tls:
        spec["tls"] = {"termination": "edge"}
    return {
        "apiVersion": "route.openshift.io/v1",
        "kind": "Route",
        "metadata": {"name": "qwen3-8"},
        "spec": spec,
    }


def ingress_fixture() -> dict[str, Any]:
    """Ingress networking.k8s.io/v1 exposant le service."""
    return {
        "apiVersion": "networking.k8s.io/v1",
        "kind": "Ingress",
        "metadata": {"name": "qwen3-8"},
        "spec": {
            "rules": [
                {
                    "host": "ingress.example.com",
                    "http": {"paths": [{"path": "/", "pathType": "Prefix"}]},
                }
            ]
        },
    }


def deployment_fixture() -> dict[str, Any]:
    """InferenceService complet du scénario nominal."""
    return inference_service(
        labels={"node-pool": "b300-pool"},
        args=[
            "--served-model-name=qwen3-8-fp8",
            "--tensor-parallel-size=2",
            "--max-model-len=8192",
            "--no-enforce-eager",
        ],
        resources={
            "requests": {"cpu": "4", "memory": "16Gi", "nvidia.com/gpu": "2"},
            "limits": {"cpu": "8", "memory": "32Gi"},
        },
    )


def write_manifest(tmp_path: Path, *documents: object) -> Path:
    """Écrit un manifeste YAML multi-documents et renvoie son chemin."""
    path = tmp_path / "deployment.yaml"
    path.write_text(yaml.safe_dump_all(list(documents), sort_keys=False), encoding="utf-8")
    return path


# --- Lecture de fichier et assemblage SystemMetadata -------------------------


def test_read_and_parse_deployment_file_builds_system_metadata(tmp_path: Path) -> None:
    path = write_manifest(tmp_path, deployment_fixture(), route_fixture())

    metadata = read_and_parse_deployment_file(path)

    assert isinstance(metadata, SystemMetadata)
    assert metadata.gpu_type == "B300"
    assert metadata.num_gpus == 2
    assert metadata.tensor_parallel_size == 2
    assert metadata.runtime_version == "vllm-openai-v0.8.1"
    assert metadata.served_model_name == "qwen3-8-fp8"
    assert metadata.system_max_cpu == "8"
    assert metadata.system_max_memory == "32Gi"
    assert metadata.max_model_len == 8192
    assert metadata.enforce_eager is False
    assert metadata.target == "https://qwen3-8.example.com"
    assert metadata.model == "s3://models/Qwen/Qwen3-8B"
    assert metadata.extra_args == {}
    assert metadata.engine_setting_conflicts == {}
    assert metadata.request_body_amendments == {}
    assert "1x2B300" in metadata.system_short_id
    SystemMetadata.from_k8_deployment_resources(metadata)


def test_read_and_parse_deployment_file_accepts_k8s_list(tmp_path: Path) -> None:
    document = {
        "apiVersion": "v1",
        "kind": "List",
        "items": [deployment_fixture()],
    }
    path = write_manifest(tmp_path, document, route_fixture())

    metadata = read_and_parse_deployment_file(path)

    assert metadata.served_model_name == "qwen3-8-fp8"
    assert metadata.target == "https://qwen3-8.example.com"


def test_read_and_parse_deployment_file_without_inference_service(tmp_path: Path) -> None:
    path = write_manifest(tmp_path, route_fixture())

    metadata = read_and_parse_deployment_file(path)

    assert metadata.gpu_type is None
    assert metadata.num_gpus is None
    assert metadata.target == "https://qwen3-8.example.com"


def test_read_and_parse_deployment_file_rejects_empty_manifest(tmp_path: Path) -> None:
    path = tmp_path / "empty.yaml"
    path.write_text("# aucun document\n", encoding="utf-8")

    with pytest.raises(ValueError, match="vide"):
        read_and_parse_deployment_file(path)


def test_read_and_parse_deployment_file_does_not_probe(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def explode(*args: object, **kwargs: object) -> dict[str, Any]:
        raise AssertionError("la sonde réseau ne doit pas être appelée")

    monkeypatch.setattr(endpoint_probe, "probe_standard_body_support", explode)
    path = write_manifest(tmp_path, deployment_fixture(), route_fixture())

    metadata = read_and_parse_deployment_file(path)

    assert metadata.request_body_amendments == {}


# --- Résolution des ressources ----------------------------------------------


def test_extract_inference_service_from_list_container_and_bare_spec() -> None:
    service = deployment_fixture()

    assert extract_inference_service([route_fixture(), service]) == service
    assert extract_inference_service({"resources": [route_fixture(), service]}) == service
    assert extract_inference_service({"kind": "List", "items": [service]}) == service
    bare = {"spec": {"predictor": {"model": {}}}}
    assert extract_inference_service(bare) == bare
    assert extract_inference_service([route_fixture()]) is None


def test_extract_ingress_and_route_or_ingress() -> None:
    ingress = ingress_fixture()
    route = route_fixture()

    assert extract_ingress([route, ingress]) == ingress
    assert extract_ingress([route]) is None
    assert extract_route_or_ingress([ingress, route]) == route
    assert extract_route_or_ingress([ingress]) == ingress
    assert extract_route_or_ingress([deployment_fixture()]) is None


def test_extract_target_url_from_route_and_ingress() -> None:
    assert (
        extract_target_url_from_route_or_ingress(route_fixture()) == "https://qwen3-8.example.com"
    )
    assert (
        extract_target_url_from_route_or_ingress(route_fixture(path="/v1", tls=False))
        == "http://qwen3-8.example.com/v1"
    )
    assert (
        extract_target_url_from_route_or_ingress(ingress_fixture()) == "http://ingress.example.com"
    )

    load_balancer = {
        "kind": "Ingress",
        "spec": {},
        "status": {"loadBalancer": {"ingress": [{"ip": "203.0.113.10"}]}},
    }
    assert extract_target_url_from_route_or_ingress(load_balancer) == "http://203.0.113.10"


def test_extract_target_url_prefers_route_over_ingress_and_status() -> None:
    service = deployment_fixture()
    route = route_fixture()
    ingress = ingress_fixture()

    assert extract_target_url([ingress, route, service]) == "https://qwen3-8.example.com"
    assert extract_target_url([ingress, service]) == "http://ingress.example.com"
    assert extract_target_url([service]) == "http://qwen3-8.default.svc.cluster.local"


def test_extract_target_url_reads_status_components() -> None:
    service = inference_service()
    service["status"] = {
        "components": {"predictor": {"address": {"url": "http://predictor.example.com"}}}
    }

    assert extract_target_url([service]) == "http://predictor.example.com"


# --- GPU : produit, ressource configurable et quantité -----------------------


@pytest.mark.parametrize(
    ("product", "expected"),
    [
        ("NVIDIA H100 80GB", "H100"),
        ("H200", "H200"),
        ("NVIDIA-B200", "B200"),
        ("B300", "B300"),
        ("BLACKWELL", "B300"),
        ("MI300X", "MI300X"),
    ],
)
def test_extract_gpu_type_maps_known_products(product: str, expected: str | None) -> None:
    service = inference_service(labels={"nvidia.com/gpu.product": product})

    assert extract_gpu_type(service) == expected


def test_extract_gpu_type_reads_configurable_amd_resource() -> None:
    service = inference_service(
        labels={
            "benchmark/gpu-resource": "amd.com/gpu",
            "benchmark/gpu-product": "MI300X",
        },
        resources={"requests": {"amd.com/gpu": "8"}},
    )

    assert extract_gpu_type(service) == "MI300X"
    assert extract_num_gpu(service) == 8


def test_extract_gpu_type_canonicalizes_explicit_product() -> None:
    service = inference_service(
        annotations={
            "benchmark/gpu-resource": "amd.com/gpu",
            "benchmark/gpu-product": "AMD Instinct MI300X",
        },
        resources={"limits": {"amd.com/gpu": 4}},
    )

    assert extract_gpu_type(service) == "MI300X"


def test_extract_gpu_type_preserves_nvidia_case() -> None:
    service = inference_service(
        labels={"nvidia.com/gpu.product": "NVIDIA H100 80GB"},
        resources={"limits": {"nvidia.com/gpu": "8"}},
    )

    assert extract_gpu_type(service) == "H100"
    assert extract_num_gpu(service) == 8


def test_extract_gpu_type_absent_is_none() -> None:
    assert extract_gpu_type(inference_service()) is None
    assert _match_gpu_product_to_type(None) is None
    assert _match_gpu_product_to_type("MI300X") == "MI300X"


def test_extract_gpu_type_reads_flattened_metadata() -> None:
    flattened = {"gpu_type": "B300", "spec": {"predictor": {"model": {}}}}

    assert extract_gpu_type(flattened) == "B300"


def test_collect_gpu_products_orders_labels_selector_and_env() -> None:
    service = inference_service(
        labels={"gpu-type": "H200", "node-pool": "b300-pool"},
        node_selector={"nvidia.com/gpu.product": "NVIDIA-B200"},
        env={"GPU_PRODUCT": "NVIDIA H100"},
    )

    products = _collect_gpu_products(service)

    assert products[:3] == ["H200", "b300-pool", "NVIDIA-B200"]
    assert "NVIDIA H100" in products


def test_extract_num_gpu_prefers_requests_then_limits() -> None:
    both = inference_service(
        resources={"requests": {"nvidia.com/gpu": "2"}, "limits": {"nvidia.com/gpu": "8"}}
    )
    assert extract_num_gpu(both) == 2

    limits_only = inference_service(resources={"limits": {"nvidia.com/gpu": 8}})
    assert extract_num_gpu(limits_only) == 8

    generic = inference_service(resources={"limits": {"gpu": 4}})
    assert extract_num_gpu(generic) == 4

    amd = inference_service(resources={"requests": {"amd.com/gpu": "6"}})
    assert extract_num_gpu(amd) == 6


def test_extract_num_gpu_absent_is_none() -> None:
    assert extract_num_gpu(inference_service()) is None
    assert extract_num_gpu(inference_service(resources={"requests": {"cpu": "4"}})) is None


def test_extract_system_max_resources_prefer_limits() -> None:
    service = inference_service()
    assert extract_system_max_cpu(service) == "8"
    assert extract_system_max_memory(service) == "32Gi"

    requests_only = inference_service(resources={"requests": {"cpu": "2", "memory": "4Gi"}})
    assert extract_system_max_cpu(requests_only) == "2"
    assert extract_system_max_memory(requests_only) == "4Gi"

    empty = inference_service(resources={"requests": {}})
    assert extract_system_max_cpu(empty) is None
    assert extract_system_max_memory(empty) is None


def test_extract_node_pool_label_sources() -> None:
    assert extract_node_pool_label(inference_service(labels={"node-pool": "b300-pool"})) == (
        "b300-pool"
    )
    assert extract_node_pool_label(inference_service(node_selector={"node-pool": "h200-pool"})) == (
        "h200-pool"
    )

    affinity = {
        "requiredDuringSchedulingIgnoredDuringExecution": {
            "nodeSelectorTerms": [
                {
                    "matchExpressions": [
                        {"key": "node-pool", "operator": "In", "values": ["b200-pool"]}
                    ]
                }
            ]
        }
    }
    assert extract_node_pool_label(inference_service(node_affinity=affinity)) == "b200-pool"
    assert extract_node_pool_label(inference_service()) is None


def test_gpu_affinity_requires_required_in_expression() -> None:
    preferred = {
        "preferredDuringSchedulingIgnoredDuringExecution": {
            "preference": {
                "matchExpressions": [{"key": "amd.com/gpu.product", "values": ["MI355X"]}]
            }
        }
    }
    assert extract_gpu_type(inference_service(node_affinity=preferred)) is None

    mixed = {"nvidia.com/gpu.product": "H100", "amd.com/gpu.product": "MI355X"}
    assert extract_gpu_type(inference_service(node_selector=mixed)) is None


# --- Priorités arguments / environnement ------------------------------------


def test_tensor_parallel_size_args_win_over_env() -> None:
    service = inference_service(args=["--tensor-parallel-size=2"], env={"TP_SIZE": "4"})

    assert extract_tensor_parallel_size(service) == 2
    assert extract_tensor_parallel_size(inference_service(env={"TENSOR_PARALLEL_SIZE": "8"})) == 8
    assert extract_tensor_parallel_size(inference_service()) is None


def test_short_tp_and_boolean_values_are_not_swallowed() -> None:
    service = inference_service(args=["--enforce-eager", "false", "-tp", "2"])
    options = extract_vllm_options(service)
    assert options["enforce_eager"] is False
    assert options["tensor_parallel_size"] == 2


def test_negative_numeric_argument_is_not_a_new_flag() -> None:
    assert extract_vllm_options(inference_service(args=["--seed", "-1"]))["seed"] == -1


def test_served_model_name_args_win_over_env() -> None:
    service = inference_service(
        args=["--served-model-name", "qwen3-8-fp8"],
        env={"SERVED_MODEL_NAME": "env-name"},
    )

    assert extract_served_model_name(service) == "qwen3-8-fp8"
    assert extract_served_model_name(inference_service(env={"SERVED_MODEL_NAME": "env-name"})) == (
        "env-name"
    )
    assert extract_served_model_name(inference_service()) == "qwen3-8"
    assert extract_served_model_name(inference_service(name="")) == "Qwen3-8B"
    flattened = {
        "served_model_name": "flat-name",
        "spec": {"predictor": {"model": {"storageUri": "s3://models/Qwen/Qwen3-8B"}}},
    }
    assert extract_served_model_name(flattened) == "flat-name"


def test_max_model_len_reads_both_flags_and_env() -> None:
    assert extract_max_model_len(inference_service(args=["--max-model-len=8192"])) == 8192
    assert extract_max_model_len(inference_service(args=["--context-length", "4096"])) == 4096
    assert extract_max_model_len(inference_service(env={"MAX_MODEL_LEN": "2048"})) == 2048
    assert extract_max_model_len(inference_service(env={"CONTEXT_LENGTH": "1024"})) == 1024
    assert extract_max_model_len(inference_service()) is None

    service = inference_service(args=["--max-model-len=8192"], env={"MAX_MODEL_LEN": "2048"})
    assert extract_max_model_len(service) == 8192


def test_parallelism_sizes_and_expert_parallel() -> None:
    service = inference_service(
        args=[
            "--pipeline-parallel-size=2",
            "--data-parallel-size=4",
            "--enable-expert-parallel",
        ]
    )

    assert extract_pipeline_parallel_size(service) == 2
    assert extract_data_parallel_size(service) == 4
    assert extract_enable_expert_parallel(service) is True

    env = inference_service(env={"PP_SIZE": "2", "DP_SIZE": "4", "ENABLE_EXPERT_PARALLEL": "true"})
    assert extract_pipeline_parallel_size(env) == 2
    assert extract_data_parallel_size(env) == 4
    assert extract_enable_expert_parallel(env) is True
    assert extract_enable_expert_parallel(inference_service()) is False


def test_extract_runtime_version_prefers_runtime_then_image() -> None:
    assert extract_runtime_version(inference_service()) == "vllm-openai-v0.8.1"
    assert extract_runtime_version(
        inference_service(runtime=None, env={"RUNTIME_VERSION": "sglang-v0.4.6"})
    ) == ("sglang-v0.4.6")
    assert extract_runtime_version(
        inference_service(runtime=None, image="vllm/vllm-openai:v0.8.1")
    ) == ("vllm-openai-v0.8.1")
    assert extract_runtime_version(inference_service(runtime=None)) == ""


def test_extract_max_num_system_replicas_defaults_to_one() -> None:
    assert extract_max_num_system_replicas(inference_service()) == 1
    assert extract_max_num_system_replicas(inference_service(max_replicas=3)) == 3
    assert extract_max_num_system_replicas(inference_service(max_replicas=0)) == 1
    assert (
        extract_max_num_system_replicas(
            inference_service(max_replicas=3, env={"MAX_SYSTEM_REPLICAS": "5"})
        )
        == 3
    )


def test_recipe_bundle_version_is_shared_across_readers() -> None:
    service = inference_service(env={"RECIPES_VERSION": "2026.02"})
    assert extract_recipes_version(service) == "2026.02"
    assert SystemMetadata.parse_deployment_resources(service).recipes_version == "2026.02"
    conflict = inference_service(env={"RECIPES_VERSION": "a", "RECIPE_VERSION": "b"})
    with pytest.raises(ValueError, match="disagree"):
        extract_recipes_version(conflict)
    with pytest.raises(ValueError, match="disagree"):
        SystemMetadata.parse_deployment_resources(conflict)


def test_extract_recipes_version_prefers_env() -> None:
    assert (
        extract_recipes_version(inference_service(env={"RECIPE_VERSION": "2026.01"})) == "2026.01"
    )
    assert extract_recipes_version(inference_service()) == ""


# --- Arguments vLLM et recettes ---------------------------------------------


def test_unpack_model_args_folds_all_supported_forms() -> None:
    parsed = _unpack_model_args(
        [
            "--tensor-parallel-size=2",
            "--max-model-len",
            "8192",
            "--no-enforce-eager",
            "--served-model-name",
            "qwen3-8-fp8",
            "qwen3-8-alias",
            "--gpu-memory-utilization",
            "0.9",
        ]
    )

    assert parsed["tensor_parallel_size"] == 2
    assert parsed["max_model_len"] == 8192
    assert parsed["enforce_eager"] is False
    assert parsed["served_model_name"] == "qwen3-8-fp8"
    assert parsed["gpu_memory_utilization"] == 0.9


def test_unpack_model_args_accepts_one_element_per_flag() -> None:
    parsed = _unpack_model_args(["--tensor-parallel-size 2", "--max-model-len=4096"])

    assert parsed == {"tensor_parallel_size": 2, "max_model_len": 4096}


def test_split_model_arg_keeps_json_value_whole() -> None:
    tokens = _split_model_arg('--speculative-config {"method": "mtp", "num_speculative_tokens": 3}')

    assert tokens == [
        "--speculative-config",
        '{"method": "mtp", "num_speculative_tokens": 3}',
    ]
    inline = '--speculative-config={"method": "mtp", "depth": 3}'
    assert _split_model_arg(inline) == [inline]
    assert _unpack_model_args([inline])["speculative_config"] == {"method": "mtp", "depth": 3}
    assert _split_model_arg("plain") == ["plain"]
    assert _split_model_arg("  ") == []


def test_unpack_one_arg_handles_nargs_and_negation() -> None:
    assert _unpack_one_arg(["--no-enforce-eager"], 0) == ("enforce_eager", False, 1)
    assert _unpack_one_arg(["--served-model-name", "a", "b"], 0) == ("served_model_name", "a", 3)
    assert _unpack_one_arg(["--key", "value"], 0) == ("key", "value", 2)
    assert _unpack_one_arg(["value"], 0) == ("", None, 1)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("true", True),
        ("no", False),
        ("-3", -3),
        ("0.25", 0.25),
        ("1e-5", 1e-5),
        ('{"a": 1}', {"a": 1}),
        ("text", "text"),
    ],
)
def test_typed_arg_value(raw: str, expected: object) -> None:
    assert _typed_arg_value(raw) == expected


def test_raw_arg_text_and_normalize_arg_name() -> None:
    assert _raw_arg_text(True) == "true"
    assert _raw_arg_text(False) == "false"
    assert _raw_arg_text({"b": 2, "a": 1}) == '{"a":1,"b":2}'
    assert _raw_arg_text("  x ") == "x"
    assert _raw_arg_text(None) == ""
    assert _engine_arg_text({"a": 1}) == '{"a":1}'
    assert _normalize_arg_name("--max-model-len") == "max_model_len"
    assert _normalize_arg_name("max_model_len") == "max_model_len"


def test_collapse_served_model_name() -> None:
    assert _collapse_served_model_name(["first", "", "second"]) == "first"
    assert _collapse_served_model_name([]) == ""


def test_unpack_speculative_config() -> None:
    assert _unpack_speculative_config(
        {"method": "mtp", "num_speculative_tokens": "3", "attention": "fa4"}
    ) == {
        "speculative_method": "mtp",
        "speculative_depth": 3,
        "speculative_attention": "fa4",
    }
    assert _unpack_speculative_config('{"method": "eagle", "depth": 2}') == {
        "speculative_method": "eagle",
        "speculative_depth": 2,
    }
    assert _unpack_speculative_config("") == {}


def test_extract_vllm_options_maps_known_args_and_extra_args() -> None:
    service = inference_service(
        args=[
            "--tensor-parallel-size",
            "2",
            "--max-model-len=4096",
            "--gpu-memory-utilization",
            "0.9",
            "--enable-prefix-caching",
            "--unknown-flag",
            "alpha",
        ]
    )

    options = extract_vllm_options(service)

    assert options["tensor_parallel_size"] == 2
    assert options["max_model_len"] == 4096
    assert options["gpu_memory_utilization"] == 0.9
    assert options["enable_prefix_caching"] is True
    assert options["extra_args"] == {"unknown_flag": "alpha"}
    assert "engine_setting_conflicts" not in options


def test_extract_vllm_options_expands_speculative_config() -> None:
    service = inference_service(
        args=[
            "--speculative-config",
            '{"method": "mtp", "num_speculative_tokens": 3, "attention": "fa4",'
            ' "draft_model": "x"}',
        ]
    )

    options = extract_vllm_options(service)

    assert options["speculative_method"] == "mtp"
    assert options["speculative_depth"] == 3
    assert options["speculative_attention"] == "fa4"
    assert options["extra_args"] == {"draft_model": "x"}


def test_recipe_engine_args_parses_json_line_and_pairs() -> None:
    assert _recipe_engine_args(
        {"RECIPE_EXTRA_ARGS": '{"max_num_reqs": 64, "enable-lora": true}'}
    ) == ({"max_num_reqs": 64, "enable_lora": True})
    assert _recipe_engine_args({"RECIPE_EXTRA_ARGS": "--max-num-reqs 64 --enable-lora"}) == {
        "max_num_reqs": 64,
        "enable_lora": True,
    }
    assert _recipe_engine_args({"RECIPE_EXTRA_ARGS": "max_num_reqs=64,enable_lora=true"}) == {
        "max_num_reqs": 64,
        "enable_lora": True,
    }
    assert _recipe_engine_args({"RECIPE_EXTRA_ARGS": "{"}) == {}
    assert _recipe_engine_args({}) == {}


def test_engine_recipe_args_reads_model_env() -> None:
    service = inference_service(env={"RECIPE_EXTRA_ARGS": '{"max_num_reqs": 64}'})

    assert _engine_recipe_args(service) == {"max_num_reqs": 64}
    assert _engine_recipe_args({"RECIPE_EXTRA_ARGS": '{"max_num_reqs": 32}'}) == {
        "max_num_reqs": 32
    }
    assert _recipe_engine_args(service) == {"max_num_reqs": 64}
    assert _model_env_value(service, "RECIPE_EXTRA_ARGS") == '{"max_num_reqs": 64}'


def test_model_env_value_accepts_env_mapping() -> None:
    assert _model_env_value({"TP_SIZE": "8"}, "TP_SIZE") == "8"
    assert _model_env_value(inference_service(env={"TP_SIZE": "4"}), "TP_SIZE") == "4"
    assert _model_env_value(inference_service(), "ABSENT") == ""


def test_merge_recipe_engine_args_keeps_model_value_and_records_conflict() -> None:
    merged, conflicts = _merge_recipe_engine_args(
        {"tensor_parallel_size": 2, "max_model_len": 8192},
        {"tensor_parallel_size": 4, "max_num_reqs": 64},
    )

    assert merged == {
        "tensor_parallel_size": 2,
        "max_model_len": 8192,
        "max_num_reqs": 64,
    }
    assert conflicts == {"tensor_parallel_size": {"args": 2, "recipe": 4}}


@pytest.mark.parametrize(
    "model,recipe", [("tp_size", "tensor_parallel_size"), ("tensor_parallel_size", "tp_size")]
)
def test_tp_alias_conflicts_are_checked_before_merge(model: str, recipe: str) -> None:
    merged, conflicts = _merge_recipe_engine_args({model: 2}, {recipe: 4})
    assert merged == {"tensor_parallel_size": 2}
    assert conflicts == {"tensor_parallel_size": {"args": 2, "recipe": 4}}
    assert not _merge_recipe_engine_args({model: 2}, {recipe: 2})[1]
    with pytest.raises(ValueError, match="alias divergents"):
        _merge_recipe_engine_args({model: 2, recipe: 4}, {})


def test_extract_vllm_options_merges_recipe_and_records_conflict() -> None:
    service = inference_service(
        args=["--tensor-parallel-size=2"],
        env={"RECIPE_EXTRA_ARGS": '{"tensor_parallel_size": 4, "max_num_reqs": 64}'},
    )

    options = extract_vllm_options(service)

    assert options["tensor_parallel_size"] == 2
    assert options["extra_args"] == {"max_num_reqs": 64}
    assert options["engine_setting_conflicts"] == {"tensor_parallel_size": {"args": 2, "recipe": 4}}


def test_extract_vllm_options_recipe_agreement_is_not_a_conflict() -> None:
    service = inference_service(
        args=["--tensor-parallel-size=2"],
        env={"RECIPE_EXTRA_ARGS": '{"tensor_parallel_size": 2}'},
    )

    options = extract_vllm_options(service)

    assert options["tensor_parallel_size"] == 2
    assert "engine_setting_conflicts" not in options


# --- Recettes et conflits dans SystemMetadata --------------------------------


def test_read_and_parse_deployment_file_records_recipe_conflict(tmp_path: Path) -> None:
    service = inference_service(
        args=["--tensor-parallel-size=2"],
        env={"RECIPE_EXTRA_ARGS": '{"tensor_parallel_size": 4, "max_num_reqs": 64}'},
    )
    path = write_manifest(tmp_path, service)

    metadata = read_and_parse_deployment_file(path)

    assert metadata.tensor_parallel_size == 2
    assert metadata.extra_args["max_num_reqs"] == 64
    assert metadata.engine_setting_conflicts["tensor_parallel_size"] == {
        "args": 2,
        "recipe": 4,
    }


def test_read_and_parse_deployment_file_records_env_conflict(tmp_path: Path) -> None:
    service = inference_service(
        args=["--tensor-parallel-size=2"],
        env={"TP_SIZE": "4"},
    )
    path = write_manifest(tmp_path, service)

    metadata = read_and_parse_deployment_file(path)

    assert metadata.tensor_parallel_size == 2
    assert metadata.engine_setting_conflicts["tensor_parallel_size"] == {"args": 2, "env": 4}


def test_read_and_parse_deployment_file_uses_recipe_values(tmp_path: Path) -> None:
    service = inference_service(
        env={"RECIPE_EXTRA_ARGS": '{"tensor_parallel_size": 8, "max_num_reqs": 64}'}
    )
    path = write_manifest(tmp_path, service)

    metadata = read_and_parse_deployment_file(path)

    assert metadata.tensor_parallel_size == 8
    assert metadata.extra_args["max_num_reqs"] == 64


# --- Sonde de corps de requête ----------------------------------------------


def test_probe_and_record_request_body_amendments(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[tuple[str, str]] = []
    probed: dict[str, Any] = {"stream": True, "stream_options": {"include_usage": True}}

    def fake_probe(target: str, model: str) -> dict[str, Any]:
        calls.append((target, model))
        return dict(probed)

    monkeypatch.setattr(endpoint_probe, "probe_standard_body_support", fake_probe)
    metadata = SystemMetadata(
        model="s3://models/Qwen/Qwen3-8B",
        served_model_name="qwen3-8-fp8",
        target="https://qwen3-8.example.com",
    )

    body = probe_and_record_request_body_amendments(metadata)

    assert body == probed
    assert metadata.request_body_amendments == probed
    assert metadata.standard_body_probe_accepted is True
    assert calls == [("https://qwen3-8.example.com", "qwen3-8-fp8")]


def test_probe_sends_the_served_name_not_the_report_alias(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[tuple[str, str]] = []

    def fake_probe(target: str, model: str) -> dict[str, Any]:
        calls.append((target, model))
        return {"stream": True}

    monkeypatch.setattr(endpoint_probe, "probe_standard_body_support", fake_probe)
    metadata = SystemMetadata(
        model="s3://models/Qwen/Qwen3-8B",
        served_model_name="qwen3-8-fp8",
        overwrite_served_model_name="qwen3-8-report",
        target="https://qwen3-8.example.com",
    )

    probe_and_record_request_body_amendments(metadata)

    assert metadata.model_identity == "qwen3-8-report"
    assert calls == [("https://qwen3-8.example.com", "qwen3-8-fp8")]
