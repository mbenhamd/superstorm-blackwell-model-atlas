"""Scraper de manifestes de déploiement k8s et de leurs recettes d'exécution.

Le module lit un fichier YAML multi-documents (InferenceService, Route,
Ingress) et construit l'identité de banc de l'étape 005 sans juger : la norme
de lancement reste portée par :class:`SystemMetadata`. Il ne sonde jamais le
réseau ; :func:`probe_and_record_request_body_amendments` est l'unique point
d'entrée réseau et le CLI (029) décide quand l'appeler.

Les fonctions ``extract_*`` acceptent indifféremment la liste des ressources
ou le seul InferenceService. Un fait absent renvoie ``None`` ou ``""`` plutôt
qu'une valeur inventée.
"""

from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any, TypeGuard

import yaml

from apps.engine.constants import (
    GPU_PRODUCT_TYPE_PATTERNS,
    NODE_POOL_AFFINITY_LABEL,
    RECIPES_ENGINE_ARGS_ENV_NAME,
    VLLM_ARG_FIELD_NAMES,
)
from apps.engine.domains.campaigns.launch import launch_sha256
from apps.engine.infra import endpoint_probe
from apps.engine.models.metadata import SystemMetadata, recipe_version_of
from apps.engine.models.run_identity import parse_runtime

__all__ = [
    "deployment_metadata",
    "extract_data_parallel_size",
    "extract_enable_expert_parallel",
    "extract_gpu_type",
    "extract_inference_service",
    "extract_ingress",
    "extract_max_model_len",
    "extract_max_num_system_replicas",
    "extract_node_pool_label",
    "extract_num_gpu",
    "extract_pipeline_parallel_size",
    "extract_recipes_version",
    "extract_route_or_ingress",
    "extract_runtime_version",
    "extract_served_model_name",
    "extract_system_max_cpu",
    "extract_system_max_memory",
    "extract_target_url",
    "extract_target_url_from_route_or_ingress",
    "extract_tensor_parallel_size",
    "extract_vllm_options",
    "probe_and_record_request_body_amendments",
    "read_and_parse_deployment_file",
]

# Ressources GPU standard, dans l'ordre historique NVIDIA d'abord.
_GPU_RESOURCE_NAMES: tuple[str, ...] = ("nvidia.com/gpu", "amd.com/gpu", "gpu")

# Métadonnées explicites d'adaptation au nœud : elles nomment la ressource
# GPU à lire et le produit à afficher (par exemple une ressource AMD
# configurée par l'opérateur au lieu de ``amd.com/gpu``).
_GPU_RESOURCE_METADATA_KEYS: tuple[str, ...] = (
    "benchmark/gpu-resource",
    "benchmark.io/gpu-resource",
)
_GPU_PRODUCT_METADATA_KEYS: tuple[str, ...] = (
    "benchmark/gpu-product",
    "benchmark.io/gpu-product",
)

# Clés de label, d'annotation, de nodeSelector ou d'affinité qui portent un
# produit GPU. ``node-pool`` reste un indice de dernier recours.
_GPU_PRODUCT_KEYS: tuple[str, ...] = (
    "nvidia.com/gpu.product",
    "amd.com/gpu.product",
    "beta.amd.com/gpu-product-name",
    "amd.com/gpu.device-id",
    "gpu.product",
    "gpu-type",
    "gpu_type",
    "accelerator",
    NODE_POOL_AFFINITY_LABEL,
)

_GPU_PRODUCT_ENV_NAMES: tuple[str, ...] = (
    "GPU_TYPE",
    "GPU_PRODUCT",
    "GPU_PRODUCT_TYPE",
    "NVIDIA_GPU_PRODUCT",
    "AMD_GPU_PRODUCT",
)

# Arguments vLLM à valeurs multiples : seule la première valeur est conservée
# et le drapeau est replié en ``--flag=premiere``.
_NARGS_ARG_NAMES: frozenset[str] = frozenset({"served_model_name"})
_BOOLEAN_ARG_NAMES: frozenset[str] = frozenset(
    {
        "enable_expert_parallel",
        "enable_prefix_caching",
        "enforce_eager",
        "enable_chunked_prefill",
        "enable_async_output",
        "trust_remote_code",
    }
)

# Alias d'arguments reconnus vers les champs de SystemMetadata.
_OPTION_ALIASES: dict[str, str] = {
    "tp": "tensor_parallel_size",
    "context_length": "max_model_len",
    "tp_size": "tensor_parallel_size",
    "max_running_requests": "max_num_seqs",
    "speculative_algorithm": "speculative_method",
    "speculative_num_draft_tokens": "speculative_depth",
    "max_model_num_seqs": "max_num_seqs",
}

_KNOWN_OPTION_NAMES: frozenset[str] = frozenset(VLLM_ARG_FIELD_NAMES) | frozenset(
    {"model", "served_model_name"}
)


def read_and_parse_deployment_file(filepath: str | Path) -> SystemMetadata:
    """Lit un manifeste YAML et renvoie l'identité de banc scrapée (005).

    Le fichier peut contenir plusieurs documents k8s ; l'InferenceService, la
    Route et l'Ingress sont résolus séparément. La validation et la norme de
    lancement restent celles de :class:`SystemMetadata` : cette fonction ne
    duplique ni l'une ni l'autre.
    """
    path = Path(filepath)
    payload = path.read_bytes()
    resources = _load_deployment_resources(payload, path)
    return deployment_metadata(resources, payload)


def deployment_metadata(
    resources: Sequence[Mapping[str, Any]], payload: bytes, *, garage: bool = False
) -> SystemMetadata:
    """Lie les octets lus à leur interprétation, sans relire un fichier mutable."""
    service = _inference_service_of(resources)
    annotations = _annotations_of(service)
    if "benchmark.io/model-revision" in annotations:
        metadata = _annotated_launch(resources, service, annotations)
    elif garage:
        metadata = SystemMetadata.parse_deployment_resources(resources)
    else:
        metadata = _system_metadata_from_resources(resources)
    metadata.manifest_sha256 = hashlib.sha256(payload).hexdigest()
    return metadata


def _annotated_launch(
    resources: Sequence[Mapping[str, Any]],
    service: dict[str, Any],
    annotations: dict[str, Any],
) -> SystemMetadata:
    """Lit le conteneur effectif d'un InferenceService de campagne."""
    if sum(_kind_of(item) == "InferenceService" for item in resources) != 1:
        raise ValueError("un seul InferenceService attendu pour la campagne")
    predictor = _predictor_of(service)
    containers = predictor.get("containers")
    if containers is None:
        model = _model_of(service)
    elif isinstance(containers, list) and len(containers) == 1 and not predictor.get("model"):
        model = _mapping_of(containers[0])
    else:
        raise ValueError("conteneur de campagne ambigu")
    repo = _first_text(annotations.get("benchmark.io/model-repo"))
    revision = _first_text(annotations.get("benchmark.io/model-revision"))
    runtime = _first_text(annotations.get("benchmark.io/runtime-version"), model.get("runtime"))
    if not repo or not runtime or not revision:
        raise ValueError("dépôt, révision et version du runtime requis pour la campagne")
    if model.get("runtime") and runtime != model["runtime"]:
        raise ValueError("runtime de campagne contradictoire")
    if predictor.get("maxReplicas") != 1 or predictor.get("minReplicas") != 1:
        raise ValueError("une réplique fixe requise pour la campagne")
    resources_block = _mapping_of(model.get("resources"))
    gpu_key = _gpu_resource_name(service) or "amd.com/gpu"
    if gpu_key != "amd.com/gpu":
        raise ValueError("ressource amd.com/gpu requise pour la campagne MI355X")
    limits = _mapping_of(resources_block.get("limits"))
    requests = _mapping_of(resources_block.get("requests"))
    gpu_count = str(limits.get(gpu_key, ""))
    if (
        gpu_count not in {"1", "2", "4", "8"}
        or str(requests.get(gpu_key, gpu_count)) != gpu_count
        or any(
            name in section
            for section in (limits, requests)
            for name in _GPU_RESOURCE_NAMES
            if name != gpu_key
        )
    ):
        raise ValueError("limites et demandes de GPU absentes ou incompatibles")
    env: dict[str, str] = {}
    if not isinstance(model.get("env"), list) or model.get("envFrom") or predictor.get("env"):
        raise ValueError("environnement de campagne indirect ou ambigu")
    for item in model.get("env", []):
        pair = _mapping_of(item)
        key, value = pair.get("name"), pair.get("value")
        if (
            not isinstance(key, str)
            or not isinstance(value, str)
            or key in env
            or "valueFrom" in pair
        ):
            raise ValueError("variable de campagne indirecte, invalide ou dupliquée")
        env[key] = value
    command = model.get("command")
    args = model.get("args")
    if (
        not isinstance(command, list)
        or not isinstance(args, list)
        or not all(isinstance(arg, str) for arg in [*command, *args])
    ):
        raise ValueError("commande et arguments explicites requis pour la campagne")
    # Projeter le conteneur personnalisé sur le format lu par les extracteurs.
    # Les annotations décrivent le montage /model et la version constatée.
    normalized = {**model, "runtime": runtime}
    spec = {**_spec_of(service), "predictor": {**predictor, "model": normalized}}
    projected = {**service, "spec": spec}
    metadata = _system_metadata_from_resources(
        [projected if _kind_of(item) == "InferenceService" else item for item in resources]
    )
    metadata.model = repo
    metadata.overwrite_served_model_name = metadata.canonical_model_name
    metadata.mark_observed_launch(
        launch_sha256(repo, revision, _first_text(model.get("image")), command, args, env)
    )
    return metadata


def _load_deployment_resources(payload: bytes, path: Path) -> list[dict[str, Any]]:
    """Décode tous les documents YAML d'un manifeste en ressources k8s."""
    text = payload.decode("utf-8")
    try:
        documents = list(yaml.safe_load_all(text))
    except yaml.YAMLError as exc:
        raise ValueError(f"manifeste YAML illisible : {path}") from exc

    resources: list[dict[str, Any]] = []
    for document in documents:
        resources.extend(_flatten_document(document))
    if not resources:
        raise ValueError(f"manifeste de déploiement vide : {path}")
    return resources


def _flatten_document(document: object) -> list[dict[str, Any]]:
    """Aplatit une liste YAML ou une ressource ``List`` k8s."""
    if _is_sequence(document):
        resources: list[dict[str, Any]] = []
        for item in document:
            resources.extend(_flatten_document(item))
        return resources

    mapping = _mapping_of(document)
    if not mapping:
        return []
    if _kind_of(mapping).endswith("List") and _is_sequence(mapping.get("items")):
        return _resource_list(mapping.get("items"))
    return [mapping]


def extract_inference_service(resources: object) -> dict[str, Any] | None:
    """Renvoie la ressource ``InferenceService`` du manifeste, ou ``None``."""
    for resource in _resource_list(resources):
        if _kind_of(resource) == "InferenceService":
            return resource

    mapping = _mapping_of(resources)
    if _looks_like_inference_service(mapping):
        return mapping
    return None


def extract_ingress(resources: object) -> dict[str, Any] | None:
    """Renvoie la ressource ``Ingress`` du manifeste, ou ``None``."""
    for resource in _resource_list(resources):
        if _kind_of(resource) == "Ingress":
            return resource
    return None


def extract_route_or_ingress(resources: object) -> dict[str, Any] | None:
    """Renvoie la Route OpenShift prioritaire, sinon l'Ingress, sinon ``None``."""
    for resource in _resource_list(resources):
        if _kind_of(resource) == "Route":
            return resource
    return extract_ingress(resources)


def extract_target_url_from_route_or_ingress(resource: object) -> str:
    """Construit l'URL exposée par une Route ou un Ingress k8s.

    Route : ``spec.host`` et ``spec.path`` ; Ingress : premier ``spec.rules``
    puis le statut du load-balancer. Le schéma est ``https`` dès qu'un bloc
    TLS est déclaré, sinon ``http``.
    """
    mapping = _mapping_of(resource)
    if not mapping:
        selected = extract_route_or_ingress(resource)
        mapping = selected or {}
    if not mapping:
        return ""

    kind = _kind_of(mapping)
    if kind == "Route" or "host" in _mapping_of(mapping.get("spec")):
        return _route_url(mapping)
    if kind == "Ingress" or "rules" in _mapping_of(mapping.get("spec")):
        return _ingress_url(mapping)
    return _route_url(mapping) or _ingress_url(mapping)


def extract_target_url(resources: object) -> str:
    """URL de la cible : Route prioritaire, puis Ingress, puis statut KServe."""
    route = _first_kind(resources, "Route")
    ingress = extract_ingress(resources)
    for resource in (route, ingress):
        if resource is None:
            continue
        url = extract_target_url_from_route_or_ingress(resource)
        if url:
            return url

    service = _inference_service_of(resources)
    status = _mapping_of(service.get("status"))
    address = _mapping_of(status.get("address"))
    components = _mapping_of(status.get("components"))
    predictor = _mapping_of(components.get("predictor"))
    return _first_text(
        status.get("url"),
        address.get("url"),
        predictor.get("url"),
        _mapping_of(predictor.get("address")).get("url"),
        service.get("target"),
    )


def _route_url(mapping: Mapping[str, Any]) -> str:
    """URL d'une Route OpenShift, y compris son statut d'admission."""
    spec = _mapping_of(mapping.get("spec"))
    host = _first_text(spec.get("host"))
    if not host:
        for entry in _sequence_of(_mapping_of(mapping.get("status")).get("ingress")):
            host = _first_text(_mapping_of(entry).get("host"))
            if host:
                break
    if not host:
        return ""
    scheme = "https" if _mapping_of(spec.get("tls")) else "http"
    return _join_url(scheme, host, _first_text(spec.get("path")))


def _ingress_url(mapping: Mapping[str, Any]) -> str:
    """URL d'un Ingress networking.k8s.io/v1."""
    spec = _mapping_of(mapping.get("spec"))
    host = ""
    path = ""
    for rule in _sequence_of(spec.get("rules")):
        rule_mapping = _mapping_of(rule)
        host = _first_text(rule_mapping.get("host"))
        for candidate in _sequence_of(_mapping_of(rule_mapping.get("http")).get("paths")):
            path = _first_text(_mapping_of(candidate).get("path"))
            break
        if host:
            break
    if not host:
        load_balancer = _mapping_of(_mapping_of(mapping.get("status")).get("loadBalancer"))
        for entry in _sequence_of(load_balancer.get("ingress")):
            entry_mapping = _mapping_of(entry)
            host = _first_text(entry_mapping.get("hostname"), entry_mapping.get("ip"))
            if host:
                break
    if not host:
        return ""
    scheme = "https" if _sequence_of(spec.get("tls")) else "http"
    return _join_url(scheme, host, path)


def _join_url(scheme: str, host: str, path: str) -> str:
    """Assemble ``scheme://host/path`` sans barre oblique finale superflue."""
    url = f"{scheme}://{host.strip().strip('/')}"
    cleaned = path.strip()
    if cleaned and cleaned != "/":
        url = f"{url}/{cleaned.strip('/')}"
    return url


def extract_gpu_type(source: object) -> str | None:
    """Type canonique du GPU, ou texte produit explicite, ou ``None``.

    Les produits H100/H200/B200/B300 sont canonisés ; le jeton BLACKWELL
    renvoie B300. Une métadonnée explicite ``benchmark/gpu-product`` (ou
    ``<ressource>.product`` quand ``benchmark/gpu-resource`` est déclaré)
    prime et peut porter un produit AMD non canonique, restitué tel quel.
    """
    service = _inference_service_of(source)
    explicit = _explicit_gpu_product(service)
    if explicit:
        return _match_gpu_product_to_type(explicit) or explicit

    canonical_products = {
        canonical
        for product in _collect_gpu_products(service)
        if (canonical := _match_gpu_product_to_type(product))
    }
    if len(canonical_products) == 1:
        return next(iter(canonical_products))
    return None


def _collect_gpu_products(source: object) -> list[str]:
    """Produits GPU candidats, du plus explicite au plus indirect."""
    service = _inference_service_of(source)
    products: list[str] = []

    def add(value: object) -> None:
        text = _first_text(value)
        if text and text not in products:
            products.append(text)

    labels = _labels_of(service)
    annotations = _annotations_of(service)
    add(service.get("gpu_type"))
    for key in _GPU_PRODUCT_METADATA_KEYS:
        add(annotations.get(key))
        add(labels.get(key))

    resource_name = _gpu_resource_name(service)
    if resource_name:
        add(annotations.get(f"{resource_name}.product"))
        add(labels.get(f"{resource_name}.product"))

    for key in _GPU_PRODUCT_KEYS:
        add(labels.get(key))
        add(annotations.get(key))

    selector = _node_selector(service)
    for key in _GPU_PRODUCT_KEYS:
        add(selector.get(key))

    for key in _GPU_PRODUCT_KEYS:
        for value in _node_affinity_values(service, key):
            add(value)

    env = _model_env(service)
    for name in _GPU_PRODUCT_ENV_NAMES:
        add(env.get(name))

    for key in ("nvidia.com/gpu.product", "amd.com/gpu.product", "gpu.product"):
        add(_resource_quantity(service, (key,), prefer_requests=False))

    model = _model_of(service)
    predictor = _predictor_of(service)
    add(_first_text(model.get("image"), predictor.get("image")).partition("@")[0])
    return products


def _match_gpu_product_to_type(product: object) -> str | None:
    """Canonise un produit GPU connu via ``GPU_PRODUCT_TYPE_PATTERNS``."""
    text = _first_text(product).upper()
    if not text:
        return None
    for token, canonical in GPU_PRODUCT_TYPE_PATTERNS:
        if token in text:
            return canonical
    return None


def _gpu_resource_name(source: object) -> str:
    """Nom de ressource GPU déclaré explicitement dans les métadonnées."""
    service = _inference_service_of(source)
    labels = _labels_of(service)
    annotations = _annotations_of(service)
    for key in _GPU_RESOURCE_METADATA_KEYS:
        value = _first_text(annotations.get(key), labels.get(key))
        if value:
            return value
    return ""


def _explicit_gpu_product(source: object) -> str:
    """Produit GPU déclaré explicitement, ou ``""``."""
    service = _inference_service_of(source)
    labels = _labels_of(service)
    annotations = _annotations_of(service)
    for key in _GPU_PRODUCT_METADATA_KEYS:
        value = _first_text(annotations.get(key), labels.get(key))
        if value:
            return value
    resource_name = _gpu_resource_name(service)
    if resource_name:
        return _first_text(
            annotations.get(f"{resource_name}.product"),
            labels.get(f"{resource_name}.product"),
        )
    return ""


def extract_node_pool_label(source: object) -> str | None:
    """Valeur du label d'affinité de nœud ``node-pool``, ou ``None``."""
    service = _inference_service_of(source)
    value = _first_text(
        _labels_of(service).get(NODE_POOL_AFFINITY_LABEL),
        _annotations_of(service).get(NODE_POOL_AFFINITY_LABEL),
        _node_selector(service).get(NODE_POOL_AFFINITY_LABEL),
    )
    if value:
        return value
    for candidate in _node_affinity_values(service, NODE_POOL_AFFINITY_LABEL):
        if candidate:
            return candidate
    return None


def extract_num_gpu(source: object) -> int | None:
    """Nombre de GPU par réplique lu dans ``requests`` puis ``limits``.

    La ressource explicitement configurée (``benchmark/gpu-resource``) est
    lue en premier, puis ``nvidia.com/gpu``, ``amd.com/gpu`` et ``gpu``.
    Une valeur absente renvoie ``None``, jamais zéro.
    """
    service = _inference_service_of(source)
    names: list[str] = []
    explicit = _gpu_resource_name(service)
    if explicit:
        names.append(explicit)
    names.extend(name for name in _GPU_RESOURCE_NAMES if name not in names)
    return _as_int(_resource_quantity(service, names, prefer_requests=True))


def extract_system_max_cpu(source: object) -> str | None:
    """Quantité CPU maximale déclarée (``limits`` puis ``requests``)."""
    service = _inference_service_of(source)
    return _quantity_text(_resource_quantity(service, ("cpu",), prefer_requests=False))


def extract_system_max_memory(source: object) -> str | None:
    """Quantité mémoire maximale déclarée (``limits`` puis ``requests``)."""
    service = _inference_service_of(source)
    return _quantity_text(_resource_quantity(service, ("memory",), prefer_requests=False))


def extract_tensor_parallel_size(source: object) -> int | None:
    """Taille TP : arguments (recette comprise) prioritaires sur ``TP_SIZE``."""
    service = _inference_service_of(source)
    options = extract_vllm_options(service)
    value = _as_int(options.get("tensor_parallel_size"))
    if value is not None:
        return value
    env = _model_env(service)
    return _as_int(_first_text(env.get("TP_SIZE"), env.get("TENSOR_PARALLEL_SIZE")))


def extract_pipeline_parallel_size(source: object) -> int | None:
    """Taille PP : arguments prioritaires sur ``PP_SIZE``."""
    service = _inference_service_of(source)
    options = extract_vllm_options(service)
    value = _as_int(options.get("pipeline_parallel_size"))
    if value is not None:
        return value
    env = _model_env(service)
    return _as_int(_first_text(env.get("PP_SIZE"), env.get("PIPELINE_PARALLEL_SIZE")))


def extract_data_parallel_size(source: object) -> int | None:
    """Taille DP : arguments prioritaires sur ``DP_SIZE``."""
    service = _inference_service_of(source)
    options = extract_vllm_options(service)
    value = _as_int(options.get("data_parallel_size"))
    if value is not None:
        return value
    env = _model_env(service)
    return _as_int(_first_text(env.get("DP_SIZE"), env.get("DATA_PARALLEL_SIZE")))


def extract_enable_expert_parallel(source: object) -> bool:
    """Active le parallélisme expert depuis les arguments ou l'environnement."""
    service = _inference_service_of(source)
    options = extract_vllm_options(service)
    value = options.get("enable_expert_parallel")
    if value is not None:
        return _as_bool(value)
    env = _model_env(service)
    return _as_bool(_first_text(env.get("ENABLE_EXPERT_PARALLEL")))


def extract_runtime_version(source: object) -> str:
    """Runtime lisible : ``spec`` KServe, environnement, puis image taguée."""
    service = _inference_service_of(source)
    model = _model_of(service)
    predictor = _predictor_of(service)
    env = _model_env(service)
    runtime = _first_text(
        model.get("runtime"),
        predictor.get("runtime"),
        service.get("runtime_version"),
        env.get("RUNTIME_VERSION"),
        env.get("RUNTIME"),
    )
    image = _first_text(model.get("image"), predictor.get("image"), service.get("image"))
    return _runtime_version_of(runtime, image)


def extract_served_model_name(source: object) -> str:
    """Nom servi : arguments > environnement > nom de l'InferenceService.

    Le nom de la ressource sert de défaut stable et conforme au motif de nom
    servi ; le dernier recours est le basename du chemin de poids.
    """
    service = _inference_service_of(source)
    options = extract_vllm_options(service)
    served = _first_text(options.get("served_model_name"))
    if served:
        return served
    env = _model_env(service)
    served = _first_text(env.get("SERVED_MODEL_NAME"), env.get("SERVED_NAME"))
    if served:
        return served
    served = _first_text(service.get("served_model_name"))
    if served:
        return served
    served = _first_text(_metadata_of(service).get("name"))
    if served:
        return served
    return _weights_basename(_model_reference(service, options))


def extract_max_model_len(source: object) -> int | None:
    """Contexte maximal : ``--max-model-len``/``--context-length``, env, ressource."""
    service = _inference_service_of(source)
    options = extract_vllm_options(service)
    value = _as_int(options.get("max_model_len"))
    if value is not None:
        return value
    env = _model_env(service)
    value = _as_int(_first_text(env.get("MAX_MODEL_LEN"), env.get("CONTEXT_LENGTH")))
    if value is not None:
        return value
    return _as_int(_resource_quantity(service, ("max_model_len",), prefer_requests=False))


def extract_max_num_system_replicas(source: object) -> int:
    """Nombre maximal de réplicas, au moins 1 (défaut KServe)."""
    service = _inference_service_of(source)
    spec = _spec_of(service)
    predictor = _predictor_of(service)
    env = _model_env(service)
    value = _as_int(
        _first_text(
            predictor.get("maxReplicas"),
            spec.get("maxReplicas"),
            env.get("MAX_SYSTEM_REPLICAS"),
            service.get("max_system_replicas"),
        )
    )
    if value is None or value < 1:
        return 1
    return value


def extract_recipes_version(source: object) -> str:
    """La version de recette de l’environnement prime sur le manifeste."""
    service = _inference_service_of(source)
    env = _model_env(service)
    return recipe_version_of(env, service.get("recipes_version"))


def extract_vllm_options(source: object) -> dict[str, Any]:
    """Options vLLM structurées, recette fusionnée et conflits conservés.

    Les arguments connus deviennent des champs ; les inconnus atterrissent
    dans ``extra_args``. ``--speculative-config`` est déplié et
    ``--served-model-name`` multi-valeurs est replié sur la première. Les
    désaccords entre ``RECIPE_EXTRA_ARGS`` et les arguments du modèle sont
    consignés sous ``engine_setting_conflicts`` sans être résolus.
    """
    service = _inference_service_of(source)
    model_args = _unpack_model_args(_model_args(service))
    recipe_args = _engine_recipe_args(service)
    merged, conflicts = _merge_recipe_engine_args(model_args, recipe_args)

    options: dict[str, Any] = {}
    extra: dict[str, Any] = {}
    for raw_name, value in merged.items():
        name = _OPTION_ALIASES.get(raw_name, raw_name)
        if name == "speculative_config":
            for key, item in _unpack_speculative_config(value).items():
                _record_option(options, extra, key, item)
            continue
        _record_option(options, extra, name, value)

    if extra:
        options["extra_args"] = extra
    if conflicts:
        options["engine_setting_conflicts"] = conflicts
    return options


def _record_option(
    options: dict[str, Any],
    extra: dict[str, Any],
    name: str,
    value: object,
) -> None:
    """Range une option connue dans ``options``, sinon dans ``extra``."""
    canonical = _OPTION_ALIASES.get(name, name)
    target = options if canonical in _KNOWN_OPTION_NAMES else extra
    target.setdefault(canonical, value)


def _unpack_model_args(args: Sequence[str]) -> dict[str, Any]:
    """Aplatit une liste d'arguments vLLM en ``nom -> valeur typée``.

    Chaque élément peut lui-même contenir ``--clé valeur``. Les formes
    ``--clé=valeur`` et ``--clé valeur`` se replient sur le même nom,
    ``--no-clé`` vaut ``False`` et les guillemets restent un niveau YAML :
    aucun ``shlex`` n'est appliqué.
    """
    tokens: list[str] = []
    for element in args:
        tokens.extend(_split_model_arg(element))

    parsed: dict[str, Any] = {}
    index = 0
    while index < len(tokens):
        name, value, index = _unpack_one_arg(tokens, index)
        if not name:
            continue
        parsed[name] = value
    return parsed


def _unpack_one_arg(tokens: Sequence[str], index: int) -> tuple[str, Any, int]:
    """Dépile l'argument à ``index`` et renvoie ``(nom, valeur, index suivant)``."""
    token = str(tokens[index]).strip()
    if not token.startswith("-"):
        return "", None, index + 1

    body = token[2:] if token.startswith("--") else token[1:]
    if "=" in body:
        name, _, raw_value = body.partition("=")
        return _normalize_arg_name(name), _typed_arg_value(raw_value), index + 1

    if body.startswith(("no-", "no_")):
        return _normalize_arg_name(body[3:]), False, index + 1

    name = _normalize_arg_name(body)
    if name in _BOOLEAN_ARG_NAMES:
        if index + 1 < len(tokens):
            candidate = str(tokens[index + 1]).strip().lower()
            if candidate in {"true", "false", "yes", "no", "on", "off"}:
                return name, _typed_arg_value(candidate), index + 2
        return name, True, index + 1

    values: list[str] = []
    cursor = index + 1
    while cursor < len(tokens) and not _is_option_token(tokens[cursor]):
        values.append(str(tokens[cursor]).strip())
        cursor += 1

    if name in _NARGS_ARG_NAMES:
        return name, _collapse_served_model_name(values), cursor
    if values:
        return name, _typed_arg_value(values[0]), cursor
    return name, True, index + 1


def _is_option_token(value: object) -> bool:
    """Treat negative numeric values as values, not short option names."""
    text = str(value).strip()
    if re.fullmatch(r"-\d+(?:\.\d+)?", text):
        return False
    return text.startswith("-")


def _split_model_arg(element: str) -> list[str]:
    """Découpe un élément d'arguments sans ``shlex``.

    Un élément ``--clé valeur`` donne deux jetons ; une valeur JSON contenant
    des espaces reste un seul jeton.
    """
    text = str(element).strip()
    if not text:
        return []
    if not text.startswith("-"):
        return [text]

    flag, separator, remainder = text.partition(" ")
    if "=" in flag:
        _, _, inline_value = flag.partition("=")
        if inline_value.startswith(("{", "[")):
            return [text]
    if not separator:
        return [text]
    remainder = remainder.strip()
    if remainder.startswith(("{", "[")):
        return [flag, remainder]
    return [flag, *remainder.split()]


def _collapse_served_model_name(values: Sequence[str]) -> str:
    """Première valeur non vide d'un argument vLLM ``nargs``."""
    for value in values:
        text = str(value).strip()
        if text:
            return text
    return ""


def _typed_arg_value(value: object) -> object:
    """Type un argument : booléen, entier, flottant, JSON ou texte."""
    if not isinstance(value, str):
        return value
    text = value.strip()
    lowered = text.lower()
    if lowered in {"true", "yes", "on"}:
        return True
    if lowered in {"false", "no", "off"}:
        return False
    if re.fullmatch(r"-?\d+", text):
        return int(text)
    if re.fullmatch(r"-?(?:\d+\.\d*|\.\d+|\d+[eE][-+]?\d+)(?:[eE][-+]?\d+)?", text):
        try:
            return float(text)
        except ValueError:
            return text
    if text.startswith(("{", "[")):
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            return text
    return text


def _raw_arg_text(value: object) -> str:
    """Texte stable d'une valeur d'argument, pour comparaison et conflit."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (Mapping, Sequence)) and not isinstance(value, (str, bytes, bytearray)):
        try:
            return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
        except (TypeError, ValueError):
            return str(value)
    return str(value).strip()


def _normalize_arg_name(name: object) -> str:
    """Nom d'argument canonique : sans tirets, en minuscules, souligné."""
    return str(name).strip().lstrip("-").replace("-", "_").lower()


def _engine_arg_text(value: object) -> str:
    """Texte d'une valeur d'argument moteur, partagé par la fusion recette."""
    return _raw_arg_text(value)


def _model_env_value(source: object, name: str) -> str:
    """Valeur d'une variable d'environnement du modèle, ou ``""``."""
    return _first_text(_env_of(source).get(name))


def _env_of(source: object) -> dict[str, str]:
    """Environnement d'une ressource k8s ou d'un mapping ``NOM -> valeur``."""
    mapping = _mapping_of(source)
    if _looks_like_resource(mapping):
        return _model_env(mapping)
    return _env_map(source)


def _engine_recipe_args(source: object) -> dict[str, Any]:
    """Arguments de recette lus dans ``RECIPE_EXTRA_ARGS`` du modèle."""
    return _recipe_engine_args(_env_of(source))


def _recipe_engine_args(env: object) -> dict[str, Any]:
    """Décode ``RECIPE_EXTRA_ARGS`` : objet JSON, ligne d'options ou paires."""
    raw = _first_text(_env_of(env).get(RECIPES_ENGINE_ARGS_ENV_NAME))
    if not raw:
        return {}
    if raw.startswith("{"):
        try:
            decoded = json.loads(raw)
        except json.JSONDecodeError:
            return {}
        if isinstance(decoded, Mapping):
            return {
                _normalize_arg_name(key): _typed_arg_value(value) for key, value in decoded.items()
            }
        return {}
    if raw.startswith("--"):
        return _unpack_model_args([raw])

    parsed: dict[str, Any] = {}
    for token in re.split(r"[\s,]+", raw):
        if not token:
            continue
        key, separator, value = token.partition("=")
        parsed[_normalize_arg_name(key)] = _typed_arg_value(value) if separator else True
    return parsed


def _merge_recipe_engine_args(
    model_args: Mapping[str, Any],
    recipe_args: Mapping[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Fusionne args du modèle et recette ; les désaccords sont conservés.

    Les arguments du modèle restent la valeur effective ; la valeur recette
    divergente est consignée sous ``engine_setting_conflicts`` avec les deux
    côtés, sans jamais trancher silencieusement.
    """

    def canonical(args: Mapping[str, Any]) -> dict[str, Any]:
        result: dict[str, Any] = {}
        for key, value in args.items():
            raw = _normalize_arg_name(key)
            name = _OPTION_ALIASES.get(raw, raw)
            if name in result and _engine_arg_text(result[name]) != _engine_arg_text(value):
                raise ValueError(f"alias divergents pour {name}")
            result[name] = value
        return result

    merged = canonical(model_args)
    conflicts: dict[str, Any] = {}
    for name, recipe_value in canonical(recipe_args).items():
        if name not in merged:
            merged[name] = recipe_value
            continue
        model_value = merged[name]
        if _engine_arg_text(model_value) != _engine_arg_text(recipe_value):
            conflicts[name] = {"args": model_value, "recipe": recipe_value}
    return merged, conflicts


def _unpack_speculative_config(value: object) -> dict[str, Any]:
    """Déplie ``--speculative-config`` vers les champs de SystemMetadata."""
    config: dict[str, Any] = {}
    if isinstance(value, Mapping):
        config = {_normalize_arg_name(key): item for key, item in value.items()}
    elif isinstance(value, str):
        text = value.strip()
        if not text:
            return {}
        try:
            decoded = json.loads(text)
        except json.JSONDecodeError:
            decoded = None
        if isinstance(decoded, Mapping):
            config = {_normalize_arg_name(key): item for key, item in decoded.items()}
        else:
            for token in re.split(r"[\s,]+", text):
                key, separator, raw_value = token.partition("=")
                if separator:
                    config[_normalize_arg_name(key)] = _typed_arg_value(raw_value)

    result: dict[str, Any] = {}
    for key, item in config.items():
        if key in {"method", "speculative_method"}:
            result["speculative_method"] = item
        elif key in {"depth", "num_speculative_tokens", "speculative_depth"}:
            depth = _as_int(item)
            result["speculative_depth"] = depth if depth is not None else item
        elif key in {"attention", "attention_backend", "speculative_attention"}:
            result["speculative_attention"] = item
        else:
            result[key] = item
    return result


def probe_and_record_request_body_amendments(metadata: SystemMetadata) -> dict[str, Any]:
    """Sonde 004 et enregistre le corps fusionné sur ``metadata``.

    L'appel est direct, sans injection : la sonde reste couverte par les
    tests de 004 et le CLI (029) décide du moment. Aucun réseau n'est
    déclenché hors exécution réelle.
    """
    body = endpoint_probe.probe_standard_body_support(
        metadata.target,
        metadata.request_model_name,
    )
    metadata.request_body_amendments = body
    metadata.mark_standard_body_probe_accepted()
    return body


def _system_metadata_from_resources(resources: object) -> SystemMetadata:
    """Assemble l'identité de banc à partir des extractions de ce module."""
    service = _inference_service_of(resources)
    base = SystemMetadata.parse_deployment_resources(service)
    options = extract_vllm_options(service)
    recipe_conflicts = _mapping_of(options.get("engine_setting_conflicts"))

    facts: dict[str, Any] = {
        "gpu_type": extract_gpu_type(service),
        "num_gpus": extract_num_gpu(service),
        "system_max_cpu": extract_system_max_cpu(service),
        "system_max_memory": extract_system_max_memory(service),
        "max_system_replicas": extract_max_num_system_replicas(service),
        "runtime_version": extract_runtime_version(service),
        "served_model_name": extract_served_model_name(service),
        "model": _model_reference(service, options),
        "target": extract_target_url(resources),
        "max_model_len": extract_max_model_len(service),
        "recipes_version": extract_recipes_version(service),
        "tensor_parallel_size": extract_tensor_parallel_size(service),
        "pipeline_parallel_size": extract_pipeline_parallel_size(service),
        "data_parallel_size": extract_data_parallel_size(service),
        "enable_expert_parallel": extract_enable_expert_parallel(service),
        "extra_args": _mapping_of(options.get("extra_args")),
        "engine_setting_conflicts": _merge_conflicts(
            recipe_conflicts,
            _parallelism_conflicts(service, options),
        ),
    }
    for name in _KNOWN_OPTION_NAMES:
        if name in options:
            facts[name] = options[name]

    merged = base.model_dump()
    for key, value in facts.items():
        if key in {"extra_args", "engine_setting_conflicts"}:
            merged[key] = {**_mapping_of(merged.get(key)), **_mapping_of(value)}
            continue
        if value is None or value == "":
            continue
        merged[key] = value
    return SystemMetadata.model_validate(merged)


def _model_reference(service: Mapping[str, Any], options: Mapping[str, Any]) -> str:
    """Chemin de poids : argument ``--model``, env, puis ``storageUri``."""
    model = _model_of(service)
    env = _model_env(service)
    return _first_text(
        options.get("model"),
        env.get("MODEL"),
        env.get("MODEL_NAME"),
        env.get("WEIGHTS"),
        model.get("storageUri"),
        model.get("storage_uri"),
        service.get("model"),
    )


def _parallelism_conflicts(
    service: Mapping[str, Any],
    options: Mapping[str, Any],
) -> dict[str, Any]:
    """Consigne les désaccords arguments/environnement, sans les résoudre."""
    env = _model_env(service)
    conflicts: dict[str, Any] = {}
    for field, env_names in (
        ("tensor_parallel_size", ("TP_SIZE", "TENSOR_PARALLEL_SIZE")),
        ("max_model_len", ("MAX_MODEL_LEN",)),
    ):
        arg_value = _as_int(options.get(field))
        env_value = _as_int(_first_text(*(env.get(name) for name in env_names)))
        if arg_value is not None and env_value is not None and arg_value != env_value:
            conflicts[field] = {"args": arg_value, "env": env_value}
    return conflicts


def _merge_conflicts(*sources: Mapping[str, Any]) -> dict[str, Any]:
    """Fusionne des conflits par champ en conservant tous les côtés connus."""
    merged: dict[str, Any] = {}
    for source in sources:
        for field, detail in source.items():
            current = merged.get(field)
            if isinstance(current, Mapping) and isinstance(detail, Mapping):
                merged[field] = {**current, **detail}
            else:
                merged[field] = detail
    return merged


def _weights_basename(model: str) -> str:
    """Dernier segment d'un chemin de poids, ou ``""``."""
    text = _first_text(model).rstrip("/")
    if not text:
        return ""
    return text.rsplit("/", 1)[-1]


def _runtime_version_of(runtime: str, image: str) -> str:
    """Normalise un runtime lisible ou une image taguée (même règle que 005)."""
    candidate = runtime.strip()
    if candidate and parse_runtime(candidate) is not None:
        return candidate
    if image:
        image_ref = image.rsplit("/", 1)[-1].split("@", 1)[0]
        name, _, tag = image_ref.partition(":")
        name = name.lower().replace("_", "-")
        for assembled in (f"{name}-{tag}", f"{name}-v{tag}"):
            if parse_runtime(assembled) is not None:
                return assembled
    return candidate


def _resource_requirements(service: object) -> list[dict[str, Any]]:
    """Blocs ``ResourceRequirements`` du modèle, du prédicteur et du spec."""
    mapping = _mapping_of(service)
    spec = _spec_of(mapping)
    predictor = _predictor_of(mapping)
    model = _model_of(mapping)
    candidates: list[object] = [
        model.get("resources"),
        predictor.get("resources"),
        spec.get("resources"),
        mapping.get("resources"),
        _container_resources(predictor),
        _container_resources(spec),
    ]

    requirements: list[dict[str, Any]] = []
    for candidate in candidates:
        if isinstance(candidate, Mapping):
            requirements.append(_mapping_of(candidate))
        elif _is_sequence(candidate):
            for item in candidate:
                entry = _mapping_of(item)
                if entry:
                    requirements.append(entry)
    return requirements


def _container_resources(block: Mapping[str, Any]) -> dict[str, Any]:
    """Ressources du premier conteneur déclaré dans un bloc k8s."""
    for container in _sequence_of(block.get("containers")):
        resources = _mapping_of(_mapping_of(container).get("resources"))
        if resources:
            return resources
    return {}


def _resource_quantity(
    service: object,
    names: Sequence[str],
    *,
    prefer_requests: bool,
) -> object:
    """Première quantité trouvée pour l'un des noms de ressource."""
    order = ("requests", "limits") if prefer_requests else ("limits", "requests")
    for requirement in _resource_requirements(service):
        nested = "limits" in requirement or "requests" in requirement
        for section in order:
            block = _mapping_of(requirement.get(section))
            for name in names:
                if name in block:
                    return block[name]
        if not nested:
            for name in names:
                if name in requirement:
                    return requirement[name]
    return None


def _gpu_resource_candidates(service: object) -> list[str]:
    """Ressource GPU explicite d'abord, puis les noms standard historiques."""
    names: list[str] = []
    explicit = _gpu_resource_name(service)
    if explicit:
        names.append(explicit)
    names.extend(name for name in _GPU_RESOURCE_NAMES if name not in names)
    return names


def _node_selector(service: object) -> dict[str, Any]:
    """nodeSelector fusionné du prédicteur et du modèle."""
    mapping = _mapping_of(service)
    selector: dict[str, Any] = {}
    for block in (mapping, _predictor_of(mapping), _model_of(mapping)):
        selector.update(_mapping_of(block.get("nodeSelector")))
    return selector


def _node_affinity_values(service: object, key: str) -> list[str]:
    """Valeurs d'affinité de nœud pour une clé de label donnée."""
    mapping = _mapping_of(service)
    spec = _spec_of(mapping)
    predictor = _predictor_of(mapping)
    model = _model_of(mapping)
    values: list[str] = []
    for block in (spec, predictor, model):
        affinity = _mapping_of(block.get("affinity"))
        node_affinity = _mapping_of(
            block.get("nodeAffinity") or affinity.get("nodeAffinity") or affinity
        )
        for expression in _node_affinity_expressions(node_affinity):
            entry = _mapping_of(expression)
            if (
                _first_text(entry.get("key")) != key
                or _first_text(entry.get("operator"), "In") != "In"
            ):
                continue
            for value in _sequence_of(entry.get("values")):
                text = _first_text(value)
                if text:
                    values.append(text)
    return values


def _node_affinity_expressions(node_affinity: Mapping[str, Any]) -> list[object]:
    """Expressions d'affinité, y compris les termes requis et préférés."""
    expressions: list[object] = list(_sequence_of(node_affinity.get("matchExpressions")))
    for section_key in ("requiredDuringSchedulingIgnoredDuringExecution",):
        section = _mapping_of(node_affinity.get(section_key))
        for term in _sequence_of(section.get("nodeSelectorTerms")):
            expressions.extend(_sequence_of(_mapping_of(term).get("matchExpressions")))
        for preference in _sequence_of(section.get("preferences")):
            preference_block = _mapping_of(_mapping_of(preference).get("preference"))
            expressions.extend(_sequence_of(preference_block.get("matchExpressions")))
    return expressions


def _inference_service_of(source: object) -> dict[str, Any]:
    """InferenceService d'une source quelconque, ou dictionnaire vide."""
    mapping = _mapping_of(source)
    if _looks_like_inference_service(mapping):
        return mapping
    return extract_inference_service(source) or {}


def _resource_list(source: object) -> list[dict[str, Any]]:
    """Liste de ressources k8s à partir d'une ressource, d'une liste ou d'un conteneur."""
    if isinstance(source, Mapping):
        mapping = _mapping_of(source)
        if _kind_of(mapping).endswith("List") and _is_sequence(mapping.get("items")):
            return _resource_list(mapping.get("items"))
        if _looks_like_resource(mapping):
            return [mapping]
        for key in ("resources", "items"):
            if _is_sequence(mapping.get(key)):
                return _resource_list(mapping.get(key))
        return [mapping]
    if _is_sequence(source):
        resources: list[dict[str, Any]] = []
        for item in source:
            resources.extend(_resource_list(item))
        return resources
    return []


def _looks_like_resource(mapping: Mapping[str, Any]) -> bool:
    """Vrai pour un objet k8s ou un manifeste 005 déjà aplati."""
    return any(key in mapping for key in ("apiVersion", "kind", "metadata", "spec"))


def _looks_like_inference_service(mapping: Mapping[str, Any]) -> bool:
    """Vrai pour une InferenceService, même privée de ``kind``."""
    if _kind_of(mapping) == "InferenceService":
        return True
    spec = _mapping_of(mapping.get("spec"))
    return "predictor" in spec or "model" in spec


def _first_kind(resources: object, kind: str) -> dict[str, Any] | None:
    """Première ressource du type demandé."""
    for resource in _resource_list(resources):
        if _kind_of(resource) == kind:
            return resource
    return None


def _kind_of(mapping: Mapping[str, Any]) -> str:
    """Champ ``kind`` normalisé d'une ressource k8s."""
    return _first_text(mapping.get("kind"))


def _metadata_of(service: object) -> dict[str, Any]:
    """Bloc ``metadata`` d'une ressource."""
    return _mapping_of(_mapping_of(service).get("metadata"))


def _labels_of(service: object) -> dict[str, Any]:
    """Labels d'une ressource."""
    return _mapping_of(_metadata_of(service).get("labels"))


def _annotations_of(service: object) -> dict[str, Any]:
    """Annotations d'une ressource."""
    return _mapping_of(_metadata_of(service).get("annotations"))


def _spec_of(service: object) -> dict[str, Any]:
    """Bloc ``spec`` d'une ressource."""
    return _mapping_of(_mapping_of(service).get("spec"))


def _predictor_of(service: object) -> dict[str, Any]:
    """Bloc ``spec.predictor`` d'une InferenceService."""
    return _mapping_of(_spec_of(service).get("predictor"))


def _model_of(service: object) -> dict[str, Any]:
    """Bloc ``spec.predictor.model`` d'une InferenceService."""
    return _mapping_of(_predictor_of(service).get("model"))


def _model_args(service: object) -> list[str]:
    """Arguments vLLM du modèle, du prédicteur ou du manifeste aplati."""
    mapping = _mapping_of(service)
    return _string_list(
        _model_of(mapping).get("args") or _predictor_of(mapping).get("args") or mapping.get("args")
    )


def _model_env(service: object) -> dict[str, str]:
    """Environnement fusionné du manifeste, du prédicteur et du modèle."""
    mapping = _mapping_of(service)
    predictor = _predictor_of(mapping)
    model = _model_of(mapping)
    env: dict[str, str] = {}
    for block in (mapping, predictor, model):
        env.update(_env_map(block.get("env")))
    return env


def _env_map(env: object) -> dict[str, str]:
    """Vue ``NOM -> valeur`` d'une liste d'env k8s ou d'un mapping."""
    if isinstance(env, Mapping):
        return {str(key): _first_text(value) for key, value in env.items()}
    result: dict[str, str] = {}
    if _is_sequence(env):
        for item in env:
            entry = _mapping_of(item)
            name = _first_text(entry.get("name"))
            if name:
                result[name] = _first_text(entry.get("value"))
    return result


def _quantity_text(value: object) -> str | None:
    """Quantité k8s en texte, ou ``None`` si absente."""
    text = _first_text(value)
    return text or None


def _as_int(value: object) -> int | None:
    """Entier convertible, ou ``None`` (booléens exclus)."""
    if value is None or isinstance(value, bool):
        return None
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        try:
            return int(float(str(value).strip()))
        except (TypeError, ValueError):
            return None


def _as_bool(value: object) -> bool:
    """Booléen permissif pour une valeur d'environnement ou d'argument."""
    if isinstance(value, bool):
        return value
    if value is None:
        return False
    text = str(value).strip().lower()
    if text in {"true", "yes", "on", "1"}:
        return True
    if text in {"false", "no", "off", "0", ""}:
        return False
    return bool(text)


def _first_text(*values: object) -> str:
    """Première valeur texte non vide, sans lever."""
    for value in values:
        if value is None:
            continue
        text = str(value).strip()
        if text:
            return text
    return ""


def _mapping_of(value: object) -> dict[str, Any]:
    """Vue mapping d'une valeur, ou dictionnaire vide."""
    if isinstance(value, Mapping):
        return {str(key): item for key, item in value.items()}
    return {}


def _string_list(value: object) -> list[str]:
    """Liste de textes d'un champ k8s, ou liste vide."""
    if _is_sequence(value):
        return [str(item) for item in value]
    if isinstance(value, str):
        return [value]
    return []


def _sequence_of(value: object) -> list[object]:
    """Séquence non textuelle sous forme de liste."""
    if _is_sequence(value):
        return list(value)
    return []


def _is_sequence(value: object) -> TypeGuard[Sequence[object]]:
    """Séquence non textuelle."""
    return isinstance(value, Sequence) and not isinstance(value, (str, bytes, bytearray))
