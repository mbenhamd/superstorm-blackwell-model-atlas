"""Identité d'un banc à mesurer et norme de lancement.

Ce module décrit ce qu'est un SUT : matériel, runtime, réplicas, poids et
arguments effectivement servis. Il scrape un manifeste k8s déjà décodé
(InferenceService) sans jamais juger, puis expose deux vues :

- :meth:`SystemMetadata.from_k8_deployment_resources`, qui applique la norme
  de lancement et refuse une identité incomplète en levant ``ValueError`` ;
- :func:`launch_standard_reasons`, la vue non levante utilisée par l'aperçu
  du formulaire et le CLI.

Les surcharges opérateur corrigent un manifeste mal parsé sans redéploiement.
Les champs qui portent la requête HTTP (``served_model_name`` et ``target``)
ne sont jamais surchargeables : ils changent la cible de la mesure.
"""

from __future__ import annotations

import json
import re
from collections.abc import Mapping, Sequence
from typing import Any, TypeGuard, get_args, get_origin

from pydantic import BaseModel, ConfigDict, Field, PrivateAttr, ValidationError

from apps.engine.constants import (
    GPU_PRODUCT_TYPE_PATTERNS,
    RECIPES_VERSION_ENV_NAME,
    SERVED_MODEL_NAME_PATTERN,
    VLLM_ARG_FIELD_NAMES,
)
from apps.engine.models.run_identity import (
    canonical_model_name,
    invalid_name_reasons,
    parse_runtime,
    quant_name_reasons,
    recorded_model_name,
)

__all__ = [
    "REQUEST_BEARING_METADATA_FIELDS",
    "SystemMetadata",
    "editable_metadata_fields",
    "launch_standard_reasons",
    "parse_metadata_override_pairs",
    "redact_sensitive_args",
]

#: Champs qui décident de la requête envoyée au SUT ; les surcharger
#: reviendrait à changer la cible de la mesure sans redéploiement.
REQUEST_BEARING_METADATA_FIELDS: frozenset[str] = frozenset({"served_model_name", "target"})

#: Champs calculés ou renseignés par la sonde, jamais édités par l'opérateur.
_NON_EDITABLE_METADATA_FIELDS: frozenset[str] = frozenset(
    {
        "engine_setting_conflicts",
        "request_body_amendments",
        "manifest_sha256",
        "campaign_recipe_sha256",
    }
)

_GPU_RESOURCE_NAMES = frozenset({"gpu", "nvidia.com/gpu", "amd.com/gpu"})
_GPU_PRODUCT_RESOURCE_NAMES = frozenset(
    {"nvidia.com/gpu.product", "amd.com/gpu.product", "gpu.product"}
)

#: Arguments d'authentification qui ne doivent jamais entrer dans l'identité
#: sérialisée ni dans la vue d'inspection : ils ne décrivent pas le banc.
_SENSITIVE_ARG_NAMES: frozenset[str] = frozenset(
    {
        "access_token",
        "api_key",
        "api_token",
        "authorization",
        "bearer_token",
        "hf_token",
        "password",
        "secret",
        "token",
    }
)

#: Arguments dont la valeur reste du texte, même si elle ressemble à un nombre
#: (un nom servi ``0012`` ne doit pas devenir ``12``).
_TEXT_ARG_NAMES: frozenset[str] = frozenset(
    {
        "model",
        "model_source",
        "overwrite_served_model_name",
        "recipes_version",
        "runtime_version",
        "served_model_name",
        "target",
    }
)


class SystemMetadata(BaseModel):
    """Identité scrapée d'un banc et arguments de lancement associés.

    ``extra="ignore"`` est volontaire : le manifeste contient des champs que
    le banc n'exploite pas. ``engine_setting_conflicts`` est donc déclaré
    explicitement, sans quoi les désaccords enregistrés par l'étape 006
    seraient silencieusement supprimés et le garde-fou de l'étape 028 ne
    pourrait jamais se déclencher.
    """

    model_config = ConfigDict(extra="ignore", validate_assignment=True)

    # Résultat de la sonde de corps standard, conservé en mémoire seulement :
    # il pilote le choix du formateur sans modifier l'identité persistée.
    _standard_body_probe_accepted: bool | None = PrivateAttr(default=None)

    manifest_sha256: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")
    campaign_recipe_sha256: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")
    # Calculé sur le bloc de lancement observé, jamais repris du rapport.
    _observed_launch_sha256: str | None = PrivateAttr(default=None)

    @property
    def observed_launch_sha256(self) -> str | None:
        return self._observed_launch_sha256

    def mark_observed_launch(self, digest: str) -> None:
        self._observed_launch_sha256 = digest

    # Matériel et réplicas.
    gpu_type: str | None = None
    num_gpus: int | None = Field(default=None, ge=0)
    gpu_memory_gb: float | None = Field(default=None, ge=0)
    cpu_type: str | None = None
    cpu_cores: int | None = Field(default=None, ge=0)
    ram_gb: float | None = Field(default=None, ge=0)
    os: str | None = None
    system_max_cpu: str | None = None
    system_max_memory: str | None = None
    max_system_replicas: int = Field(default=1, ge=1)

    # Runtime et poids.
    runtime_version: str = ""
    served_model_name: str = ""
    overwrite_served_model_name: str = ""
    model: str = ""
    target: str = ""
    max_model_len: int | None = Field(default=None, ge=1)
    recipes_version: str = ""

    # Arguments vLLM explicitement connus. Les noms viennent de 002 : tout
    # argument absent de cette liste atterrit dans ``extra_args``.
    tensor_parallel_size: int | None = Field(default=None, ge=1)
    pipeline_parallel_size: int | None = Field(default=None, ge=1)
    data_parallel_size: int | None = Field(default=None, ge=1)
    enable_expert_parallel: bool = False
    max_num_seqs: int | None = Field(default=None, ge=1)
    max_num_batched_tokens: int | None = Field(default=None, ge=1)
    gpu_memory_utilization: float | None = Field(default=None, gt=0, le=1)
    kv_cache_dtype: str | None = None
    enable_prefix_caching: bool = False
    attention_backend: str | None = None
    speculative_method: str | None = None
    speculative_depth: int | None = Field(default=None, ge=0)
    speculative_attention: str | None = None
    enforce_eager: bool = False
    enable_chunked_prefill: bool = False
    enable_async_output: bool = False
    swap_space: float | None = Field(default=None, ge=0)
    block_size: int | None = Field(default=None, ge=1)
    seed: int | None = None
    trust_remote_code: bool = False
    dtype: str | None = None
    quantization: str | None = None

    # Champs libres et traces.
    request_body_amendments: list[str] | dict[str, Any] = Field(default_factory=list)
    extra_args: dict[str, Any] = Field(default_factory=dict)
    engine_setting_conflicts: dict[str, Any] = Field(default_factory=dict)

    @property
    def standard_body_probe_accepted(self) -> bool | None:
        """Vrai si la sonde a accepté le corps standard, ``None`` sans sonde."""
        return self._standard_body_probe_accepted

    def mark_standard_body_probe_accepted(self) -> None:
        """Mémorise un succès de la sonde pour garder le formateur natif."""
        self._standard_body_probe_accepted = True

    @property
    def model_identity(self) -> str:
        """Nom enregistré de l'expérience ; la surcharge gagne sur le nom servi."""
        return recorded_model_name(
            {"model": self.model},
            served_model_name=self.served_model_name,
            overwrite_served_model_name=self.overwrite_served_model_name,
        )

    @property
    def request_model_name(self) -> str:
        """Nom à envoyer au serveur : le nom servi, jamais l'alias de rapport.

        ``overwrite_served_model_name`` ne corrige que le nom enregistré ; il ne
        doit pas changer la cible HTTP. Sans nom servi connu, l'identité
        enregistrée reste le seul repli disponible.
        """
        served = self.served_model_name.strip()
        return served or self.model_identity

    @property
    def canonical_model_name(self) -> str:
        """Slug canonique de l'artefact de poids, quantification comprise."""
        return canonical_model_name(
            {"model": self.model},
            weights_path=self.model,
            quantization=self.quantization,
        )

    @property
    def system_short_id(self) -> str:
        """Identifiant court du SUT, découpable par ``storage.py`` sur ``_``.

        Exemple : ``qwen3-8_1x2B300_vllm-openai-v0.8.1``. Le type de GPU
        n'est jamais séparé du nombre par une espace.
        """
        gpu_type = self.gpu_type or ""
        num_gpus = self.num_gpus if self.num_gpus is not None else 0
        return (
            f"{self.model_identity}_{self.max_system_replicas}"
            f"x{num_gpus}{gpu_type}_{self.runtime_version}"
        )

    @classmethod
    def from_k8_deployment_resources(cls, resources: object, **overrides: object) -> SystemMetadata:
        """Scrape un manifeste puis applique la norme de lancement.

        Lève ``ValueError`` en listant toutes les violations ; la création de
        carte répond alors 422. Utiliser :meth:`parse_deployment_resources`
        pour une lecture non levante.
        """
        metadata = cls.parse_deployment_resources(resources, **overrides)
        metadata._enforce_launch_standard()
        return metadata

    @classmethod
    def parse_deployment_resources(cls, resources: object, **overrides: object) -> SystemMetadata:
        """Scrape un manifeste sans juger, puis applique les surcharges."""
        if isinstance(resources, cls):
            metadata = resources.model_copy(deep=True)
        else:
            metadata = cls.model_validate(_scrape_deployment(resources))
        if overrides:
            metadata = _merge_metadata_overrides(metadata, overrides)
        return metadata

    def _enforce_launch_standard(self) -> None:
        """Lève ``ValueError`` si l'identité n'est pas publiable."""
        reasons = launch_standard_reasons(self)
        if reasons:
            raise ValueError("identité de banc non conforme : " + " ; ".join(reasons))


def launch_standard_reasons(metadata: SystemMetadata | Mapping[str, Any]) -> list[str]:
    """Vue non levante des violations de la norme de lancement.

    L'aperçu du formulaire (031) affiche ces raisons ; la création de carte
    les transforme en refus 422 via :meth:`SystemMetadata.from_k8_deployment_resources`.
    """
    if isinstance(metadata, Mapping):
        try:
            metadata = SystemMetadata.model_validate(metadata)
        except ValidationError as exc:
            reasons = [
                f"métadonnée invalide : {'.'.join(str(part) for part in error['loc'])} : "
                f"{error['msg']}"
                for error in exc.errors()
            ]
            reasons.extend(launch_standard_reasons(SystemMetadata()))
            return reasons

    reasons: list[str] = []

    if not metadata.gpu_type:
        reasons.append("type d'accélérateur manquant")
    if not metadata.num_gpus:
        reasons.append("nombre de GPU manquant")
    if not metadata.model:
        reasons.append("chemin de poids manquant")

    parsed_runtime = parse_runtime(metadata.runtime_version)
    if parsed_runtime is None:
        reasons.append(f"runtime illisible : {metadata.runtime_version or '(vide)'}")

    identity = metadata.model_identity
    if not identity:
        reasons.append("nom de modèle manquant")
    elif re.fullmatch(SERVED_MODEL_NAME_PATTERN, identity) is None:
        reasons.append(f"nom de modèle invalide : {identity}")
    else:
        reasons.extend(
            f"nom de modèle invalide : {reason}" for reason in invalid_name_reasons(identity)
        )

    quantization = metadata.quantization
    if not quantization and isinstance(metadata.extra_args, Mapping):
        raw_quantization = metadata.extra_args.get("quantization")
        quantization = str(raw_quantization) if raw_quantization is not None else None
    reasons.extend(
        f"quantification incohérente : {reason}"
        for reason in quant_name_reasons(
            identity,
            weights_path=metadata.model,
            quantization=quantization,
        )
    )

    deduplicated: list[str] = []
    for reason in reasons:
        if reason not in deduplicated:
            deduplicated.append(reason)
    return deduplicated


def parse_metadata_override_pairs(pairs: Sequence[str]) -> dict[str, str]:
    """Convertit des paires ``champ=valeur`` en surcharges typées plus tard.

    Le refus des champs porteurs de requête appartient à
    :func:`_merge_metadata_overrides`, pas au parseur : le CLI peut ainsi
    analyser une paire avant de la refuser avec un message dédié.
    """
    parsed: dict[str, str] = {}
    for raw in pairs:
        text = str(raw).strip()
        if not text:
            raise ValueError("surcharge vide")
        field, separator, value = text.partition("=")
        field = field.strip()
        if not separator or not field:
            raise ValueError(f"surcharge invalide (champ=valeur attendu) : {text!r}")
        if field not in SystemMetadata.model_fields:
            raise ValueError(f"champ de métadonnées inconnu : {field}")
        parsed[field] = value.strip()
    return parsed


def editable_metadata_fields() -> tuple[str, ...]:
    """Champs que l'opérateur peut corriger depuis le formulaire.

    Les champs porteurs de requête et les traces calculées (conflits, corps
    amendé) sont exclus.
    """
    excluded = REQUEST_BEARING_METADATA_FIELDS | _NON_EDITABLE_METADATA_FIELDS
    return tuple(name for name in SystemMetadata.model_fields if name not in excluded)


def _merge_metadata_overrides(
    metadata: SystemMetadata, overrides: Mapping[str, object]
) -> SystemMetadata:
    """Applique des surcharges typées, en refusant les champs de requête."""
    refused = sorted(set(overrides) & REQUEST_BEARING_METADATA_FIELDS)
    if refused:
        raise ValueError(
            "surcharge interdite : ces champs changent la requête mesurée : " + ", ".join(refused)
        )
    computed = sorted(set(overrides) & _NON_EDITABLE_METADATA_FIELDS)
    if computed:
        raise ValueError(
            "surcharge interdite : ces champs sont calculés par le scraper : " + ", ".join(computed)
        )
    unknown = sorted(set(overrides) - set(SystemMetadata.model_fields))
    if unknown:
        raise ValueError("champs de métadonnées inconnus : " + ", ".join(unknown))

    updates = {field: _coerce_override_value(field, value) for field, value in overrides.items()}
    merged = metadata.model_copy(update=updates)
    validated = SystemMetadata.model_validate(merged.model_dump())
    if metadata.observed_launch_sha256:
        if validated.model_dump() != metadata.model_dump():
            raise ValueError("surcharge interdite pour un manifeste de campagne épinglé")
        validated.mark_observed_launch(metadata.observed_launch_sha256)
    return validated


def _coerce_override_value(field: str, value: object) -> object:
    """Convertit une valeur texte de surcharge vers le type pydantic du champ."""
    if not isinstance(value, str):
        return value
    text = value.strip()
    annotation = SystemMetadata.model_fields[field].annotation
    origin = get_origin(annotation)
    if origin is not None:
        non_none = [item for item in get_args(annotation) if item is not type(None)]
        annotation = non_none[0] if len(non_none) == 1 else annotation
    if annotation is bool:
        lowered = text.lower()
        if lowered in {"1", "true", "yes", "oui", "on"}:
            return True
        if lowered in {"0", "false", "no", "non", "off"}:
            return False
        raise ValueError(f"valeur booléenne invalide pour {field} : {text!r}")
    if annotation is int:
        return int(text)
    if annotation is float:
        return float(text)
    if annotation is dict or origin is dict:
        decoded = json.loads(text)
        if not isinstance(decoded, dict):
            raise ValueError(f"objet JSON attendu pour {field}")
        return decoded
    return text


def _scrape_deployment(source: object) -> dict[str, Any]:
    """Extrait les faits d'un manifeste k8s ou d'une liste de ressources."""
    documents = _manifest_documents(source)
    if not documents:
        raise ValueError("manifeste de déploiement attendu : mapping ou liste de ressources")
    raw = _preferred_manifest_document(documents)

    metadata_block = _as_mapping(raw.get("metadata"))
    spec = _as_mapping(raw.get("spec"))
    predictor = _as_mapping(spec.get("predictor"))
    model_block = _as_mapping(predictor.get("model"))

    labels = _as_mapping(metadata_block.get("labels"))
    annotations = _as_mapping(metadata_block.get("annotations"))
    node_selector = _as_mapping(predictor.get("nodeSelector"))
    node_selector = {**node_selector, **_as_mapping(model_block.get("nodeSelector"))}
    node_affinity = _as_mapping(_as_mapping(predictor.get("affinity")).get("nodeAffinity"))
    containers = predictor.get("containers")
    container = _as_mapping(containers[0]) if _is_sequence(containers) and containers else {}

    args = _string_list(
        model_block.get("args") or container.get("args") or predictor.get("args") or raw.get("args")
    )
    env = _env_map(
        model_block.get("env") or container.get("env") or predictor.get("env") or raw.get("env")
    )
    arg_fields = _parse_model_args(args)

    resources = (
        raw.get("resources")
        or model_block.get("resources")
        or container.get("resources")
        or predictor.get("resources")
    )
    quantities = _collect_resource_quantities(resources)

    runtime_version = _runtime_version_of(
        _first_text(
            model_block.get("runtime"),
            predictor.get("runtime"),
            raw.get("runtime_version"),
            env.get("RUNTIME_VERSION"),
            env.get("RUNTIME"),
        ),
        _first_text(
            model_block.get("image"),
            container.get("image"),
            predictor.get("image"),
            raw.get("image"),
        ),
    )

    gpu_type = _first_text(
        raw.get("gpu_type"),
        labels.get("gpu-type"),
        labels.get("accelerator"),
        labels.get("node-pool"),
        annotations.get("gpu-type"),
        annotations.get("accelerator"),
        annotations.get("benchmark.io/gpu-product"),
        annotations.get("benchmark/gpu-product"),
        _gpu_product_from_selector(node_selector),
        node_selector.get("gpu-type"),
        node_selector.get("node-pool"),
        env.get("GPU_TYPE"),
    )
    if not gpu_type:
        gpu_type = _affinity_gpu_product(node_affinity)
    gpu_type = _canonical_gpu_type(gpu_type)
    if not gpu_type:
        gpu_type = _canonical_gpu_type(
            _first_text(
                quantities.get("nvidia.com/gpu.product"),
                quantities.get("amd.com/gpu.product"),
                quantities.get("beta.amd.com/gpu-product-name"),
            )
        )

    resource_gpus = _first_int(
        *(quantities.get(name) for name in sorted(_GPU_RESOURCE_NAMES)),
        quantities.get("gpu_count"),
    )
    if resource_gpus is not None:
        num_gpus = resource_gpus
    else:
        num_gpus = _product_of_parallelism(arg_fields, env, quantities)

    model = _first_text(
        arg_fields.get("model"),
        env.get("MODEL"),
        env.get("MODEL_NAME"),
        env.get("WEIGHTS"),
        model_block.get("storageUri"),
        model_block.get("storage_uri"),
        raw.get("model"),
    )

    max_system_replicas = _first_int(
        predictor.get("maxReplicas"),
        spec.get("maxReplicas"),
        raw.get("max_system_replicas"),
        env.get("MAX_SYSTEM_REPLICAS"),
    )
    if max_system_replicas is None:
        max_system_replicas = 1

    conflicts: dict[str, Any] = {}
    for field_name, env_names in (
        ("tensor_parallel_size", ("TP_SIZE", "TENSOR_PARALLEL_SIZE")),
        ("max_model_len", ("MAX_MODEL_LEN",)),
    ):
        arg_value = arg_fields.get(field_name)
        env_value = _first_text(*(env.get(name) for name in env_names))
        if arg_value is not None and env_value:
            env_int = _first_int(env_value)
            if env_int is not None and env_int != arg_value:
                conflicts[field_name] = {"args": arg_value, "env": env_int}

    scraped: dict[str, Any] = {
        "gpu_type": gpu_type or None,
        "num_gpus": num_gpus,
        "system_max_cpu": _first_text(quantities.get("cpu")),
        "system_max_memory": _first_text(quantities.get("memory")),
        "max_system_replicas": max_system_replicas,
        "runtime_version": runtime_version,
        "served_model_name": _first_text(
            arg_fields.get("served_model_name"),
            env.get("SERVED_MODEL_NAME"),
            raw.get("served_model_name"),
        ),
        "overwrite_served_model_name": _first_text(
            raw.get("overwrite_served_model_name"),
            env.get("OVERWRITE_SERVED_MODEL_NAME"),
        ),
        "model": model,
        "target": _target_of(raw),
        "max_model_len": _first_int(
            arg_fields.get("max_model_len"),
            env.get("MAX_MODEL_LEN"),
            quantities.get("max_model_len"),
        ),
        "recipes_version": recipe_version_of(env, raw.get("recipes_version")),
        "request_body_amendments": {},
        "extra_args": arg_fields.get("extra_args", {}),
        "engine_setting_conflicts": conflicts,
    }

    for field_name in VLLM_ARG_FIELD_NAMES:
        if field_name in arg_fields and field_name not in scraped:
            scraped[field_name] = arg_fields[field_name]
    for field_name in ("tensor_parallel_size", "pipeline_parallel_size", "data_parallel_size"):
        if field_name in arg_fields:
            scraped[field_name] = arg_fields[field_name]

    if not scraped.get("gpu_type") and quantities.get("gpu_type"):
        scraped["gpu_type"] = _canonical_gpu_type(quantities.get("gpu_type"))
    return scraped


def _manifest_documents(source: object) -> list[dict[str, Any]]:
    """Liste aplatie des documents k8s d'un manifeste, sans deviner les faits."""
    if _is_sequence(source):
        documents: list[dict[str, Any]] = []
        for item in source:
            documents.extend(_manifest_documents(item))
        return documents
    if not isinstance(source, Mapping):
        raise ValueError("manifeste de déploiement attendu : mapping ou liste de ressources")
    raw = {str(key): value for key, value in source.items()}
    kind = str(raw.get("kind", ""))
    if kind.endswith("List") and _is_sequence(raw.get("items")):
        return _manifest_documents(raw.get("items"))
    resources = raw.get("resources")
    if _is_sequence(resources) and any(
        isinstance(item, Mapping) and ("kind" in item or "spec" in item) for item in resources
    ):
        return _manifest_documents(resources)
    return [raw]


def _preferred_manifest_document(documents: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """InferenceService prioritaire, sinon premier document exploitable."""
    for document in documents:
        if str(document.get("kind", "")) == "InferenceService":
            return {str(key): value for key, value in document.items()}
    for document in documents:
        raw = {str(key): value for key, value in document.items()}
        if _as_mapping(raw.get("spec")).get("predictor"):
            return raw
    return {str(key): value for key, value in documents[0].items()}


def _target_of(raw: Mapping[str, Any]) -> str:
    """URL de service lue dans le statut KServe ou l'environnement."""
    status = _as_mapping(raw.get("status"))
    address = _as_mapping(status.get("address"))
    components = _as_mapping(status.get("components"))
    predictor = _as_mapping(components.get("predictor"))
    return _first_text(
        raw.get("target"),
        status.get("url"),
        address.get("url"),
        predictor.get("url"),
    )


def _parse_model_args(args: Sequence[str]) -> dict[str, Any]:
    """Aplati une liste d'arguments ``--clé=valeur`` ou ``--clé valeur``."""
    parsed: dict[str, Any] = {}
    extra_args: dict[str, Any] = {}
    index = 0
    while index < len(args):
        token = str(args[index]).strip()
        if not token.startswith("-"):
            index += 1
            continue
        body = token[2:] if token.startswith("--") else token[1:]
        if "=" in body:
            name, value = body.split("=", 1)
        elif (
            body
            not in {
                "enable-expert-parallel",
                "enable-prefix-caching",
                "enforce-eager",
                "enable-chunked-prefill",
                "enable-async-output",
                "trust-remote-code",
            }
            and index + 1 < len(args)
            and not _is_option_token(args[index + 1])
        ):
            name = body
            value = str(args[index + 1])
            index += 1
        else:
            name = body
            value = True
        index += 1
        name = name.strip().replace("-", "_")
        if name == "tp":
            name = "tensor_parallel_size"
        if (
            name
            in {
                "enable_expert_parallel",
                "enable_prefix_caching",
                "enforce_eager",
                "enable_chunked_prefill",
                "enable_async_output",
                "trust_remote_code",
            }
            and value is True
            and index < len(args)
            and str(args[index]).strip().lower() in {"true", "false", "yes", "no", "on", "off"}
        ):
            value = str(args[index]).strip()
            index += 1
        if name in _SENSITIVE_ARG_NAMES:
            continue
        if name.startswith("no_"):
            parsed[name[3:]] = False
            continue
        typed = (
            value.strip()
            if name in _TEXT_ARG_NAMES and isinstance(value, str)
            else _typed_arg_value(value)
        )
        if name in VLLM_ARG_FIELD_NAMES or name in {
            "model",
            "served_model_name",
            "model_source",
            "runtime_version",
            "recipes_version",
            "target",
            "request_body_amendments",
            "max_model_len",
            "overwrite_served_model_name",
        }:
            parsed[name] = typed
        else:
            extra_args[name] = typed
    if extra_args:
        parsed["extra_args"] = extra_args
    return parsed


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
    if re.fullmatch(r"-?\d+\.\d+", text):
        return float(text)
    if text.startswith(("{", "[")):
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            return text
    return text


def _is_option_token(value: object) -> bool:
    """Treat negative numeric values as values, not short option names."""
    text = str(value).strip()
    if re.fullmatch(r"-\d+(?:\.\d+)?", text):
        return False
    return text.startswith("-")


def _env_map(env: object) -> dict[str, str]:
    """Vue ``NOM -> valeur`` d'une liste d'env k8s ou d'un mapping."""
    if isinstance(env, Mapping):
        return {str(key): _first_text(value) for key, value in env.items()}
    result: dict[str, str] = {}
    if _is_sequence(env):
        for item in env:
            entry = _as_mapping(item)
            name = _first_text(entry.get("name"))
            if name:
                result[name] = _first_text(entry.get("value"))
    return result


def _collect_resource_quantities(resources: object) -> dict[str, Any]:
    """Aplati des ``ResourceRequirements`` k8s en ``nom -> quantité``."""
    quantities: dict[str, Any] = {}

    def absorb(mapping: object, *, overwrite: bool) -> None:
        for key, value in _as_mapping(mapping).items():
            if overwrite or key not in quantities:
                quantities[str(key)] = value

    if isinstance(resources, Mapping):
        requirements = _as_mapping(resources)
        if "limits" in requirements or "requests" in requirements:
            absorb(requirements.get("limits"), overwrite=True)
            absorb(requirements.get("requests"), overwrite=False)
        else:
            absorb(requirements, overwrite=True)
    elif _is_sequence(resources):
        for item in resources:
            entry = _as_mapping(item)
            if "name" in entry:
                quantities[str(entry["name"])] = entry.get("limits", entry.get("requests"))
            else:
                absorb(entry.get("limits"), overwrite=True)
                absorb(entry.get("requests"), overwrite=False)
    return quantities


def _product_of_parallelism(
    arg_fields: Mapping[str, Any],
    env: Mapping[str, str],
    quantities: Mapping[str, Any],
) -> int | None:
    """Déduit le nombre de GPU du produit TP×PP×DP quand il est explicite."""
    values: list[int] = []
    for name, env_names in (
        ("tensor_parallel_size", ("TP_SIZE", "TENSOR_PARALLEL_SIZE")),
        ("pipeline_parallel_size", ("PP_SIZE", "PIPELINE_PARALLEL_SIZE")),
        ("data_parallel_size", ("DP_SIZE", "DATA_PARALLEL_SIZE")),
    ):
        value = _first_int(arg_fields.get(name), *(env.get(item) for item in env_names))
        if value is not None:
            values.append(value)
    if not values:
        return None
    product = 1
    for value in values:
        product *= value
    return product


def _runtime_version_of(runtime: str, image: str) -> str:
    """Normalise ``vllm-openai-v0.8.1`` ou une image taguée en runtime lisible."""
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


def _canonical_gpu_type(value: object) -> str:
    """Mappe un produit GPU connu vers son type canonique, sinon renvoie le texte."""
    text = _first_text(value).upper()
    if not text:
        return ""
    for token, canonical in GPU_PRODUCT_TYPE_PATTERNS:
        if token in text:
            return canonical
    return _first_text(value)


def _affinity_gpu_product(node_affinity: Mapping[str, Any]) -> str:
    """Read GPU product values from required or preferred node affinity."""
    keys = {
        "nvidia.com/gpu.product",
        "amd.com/gpu.product",
        "benchmark.io/gpu-product",
        "benchmark/gpu-product",
        "beta.amd.com/gpu-product-name",
        "amd.com/gpu.device-id",
        "gpu-type",
    }
    section = _as_mapping(node_affinity.get("requiredDuringSchedulingIgnoredDuringExecution"))
    if not section:
        return ""
    values: set[str] = set()
    raw_terms = section.get("nodeSelectorTerms")
    terms = raw_terms if _is_sequence(raw_terms) else ()
    for term in terms:
        term_values: set[str] = set()
        raw_expressions = _as_mapping(term).get("matchExpressions")
        expressions = raw_expressions if _is_sequence(raw_expressions) else ()
        for expression in expressions:
            entry = _as_mapping(expression)
            if (
                _first_text(entry.get("key")) in keys
                and _first_text(entry.get("operator"), "In") == "In"
            ):
                raw_values = entry.get("values")
                eligible = raw_values if _is_sequence(raw_values) else ()
                term_values.update(_first_text(value) for value in eligible if _first_text(value))
        # Required nodeSelectorTerms are OR alternatives. Every alternative
        # must constrain exactly one GPU product before any inference is safe.
        if len(term_values) != 1:
            return ""
        values.update(term_values)
    return next(iter(values)) if len(values) == 1 else ""


def _gpu_product_from_selector(selector: Mapping[str, Any]) -> str:
    """Return a selector GPU product only when it is unambiguous."""
    keys = (
        "nvidia.com/gpu.product",
        "amd.com/gpu.product",
        "benchmark.io/gpu-product",
        "benchmark/gpu-product",
        "beta.amd.com/gpu-product-name",
        "amd.com/gpu.device-id",
    )
    values = {_first_text(selector.get(key)) for key in keys}
    values.discard("")
    return next(iter(values)) if len(values) == 1 else ""


def redact_sensitive_args(values: Mapping[str, object]) -> dict[str, object]:
    """Retire les arguments d'authentification d'une vue sérialisable."""
    return {
        str(key): value
        for key, value in values.items()
        if str(key).strip().lstrip("-").replace("-", "_").lower() not in _SENSITIVE_ARG_NAMES
    }


def recipe_version_of(env: Mapping[str, object], fallback: object) -> str:
    """Read the recipe bundle version without silently masking contradictory pins."""
    primary = _first_text(env.get(RECIPES_VERSION_ENV_NAME))
    legacy = _first_text(env.get("RECIPE_VERSION"))
    if primary and legacy and primary != legacy:
        raise ValueError("RECIPES_VERSION and RECIPE_VERSION disagree")
    return primary or legacy or _first_text(fallback)


def _first_text(*values: object) -> str:
    """Première valeur texte non vide, sans lever."""
    for value in values:
        if value is None:
            continue
        text = str(value).strip()
        if text:
            return text
    return ""


def _first_int(*values: object) -> int | None:
    """Premier entier convertible, sinon ``None``."""
    for value in values:
        if value is None or isinstance(value, bool):
            continue
        try:
            return int(str(value).strip())
        except (TypeError, ValueError):
            continue
    return None


def _as_mapping(value: object) -> dict[str, Any]:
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


def _is_sequence(value: object) -> TypeGuard[Sequence[object]]:
    """Séquence non textuelle."""
    return isinstance(value, Sequence) and not isinstance(value, (str, bytes, bytearray))
