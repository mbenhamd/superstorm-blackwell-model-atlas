"""Rendu des commandes de service vLLM et SGLang d'un déploiement.

Le tableau de bord affiche la commande exacte qui a servi à mesurer une
expérience. Ce module reconstruit cette commande à partir de la configuration
système persistée, sans contacter de cluster et sans lire de secret. Le rendu
suit la forme de la console : une ligne d'entrée, puis un argument par ligne
avec une continuation de deux espaces.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from pydantic import AliasChoices, BaseModel, ConfigDict, Field

__all__ = [
    "DeploymentConfig",
    "DeploymentConfigQuery",
    "DeploymentConfigResponse",
    "build_deployment_config",
    "build_serve_command",
]

_SAFE_SHELL_ARGUMENT = re.compile(r"^[\w@%+=:,./-]+$")
_SENSITIVE_ARGUMENT = re.compile(
    r"(?:api[_-]?key|access[_-]?token|auth[_-]?token|secret|password|authorization|credential)",
    re.IGNORECASE,
)
_TRUE_STRINGS = frozenset({"1", "true", "yes", "on"})
_FALSE_STRINGS = frozenset({"0", "false", "no", "off", "none", "null", ""})

_VLLM_FLAGS: tuple[tuple[str, str, str], ...] = (
    ("tensor_parallel_size", "--tensor-parallel-size", "int"),
    ("pipeline_parallel_size", "--pipeline-parallel-size", "int"),
    ("data_parallel_size", "--data-parallel-size", "int"),
    ("enable_expert_parallel", "--enable-expert-parallel", "flag"),
    ("max_model_len", "--max-model-len", "int"),
    ("max_num_seqs", "--max-num-seqs", "int"),
    ("max_num_batched_tokens", "--max-num-batched-tokens", "int"),
    ("gpu_memory_utilization", "--gpu-memory-utilization", "float"),
    ("kv_cache_dtype", "--kv-cache-dtype", "text"),
    ("enable_prefix_caching", "--enable-prefix-caching", "flag"),
    ("attention_backend", "--attention-backend", "text"),
    ("dtype", "--dtype", "text"),
    ("trust_remote_code", "--trust-remote-code", "flag"),
    ("enforce_eager", "--enforce-eager", "flag"),
    ("enable_chunked_prefill", "--enable-chunked-prefill", "flag"),
    ("enable_async_output", "--enable-async-output", "flag"),
    ("swap_space", "--swap-space", "float"),
    ("block_size", "--block-size", "int"),
    ("seed", "--seed", "int"),
)

_SGLANG_FLAGS: tuple[tuple[str, str, str], ...] = (
    ("tensor_parallel_size", "--tp-size", "int"),
    ("pipeline_parallel_size", "--pp-size", "int"),
    ("data_parallel_size", "--dp-size", "int"),
    ("max_model_len", "--context-length", "int"),
    ("gpu_memory_utilization", "--mem-fraction-static", "float"),
    ("max_num_seqs", "--max-running-requests", "int"),
    ("max_num_batched_tokens", "--max-total-tokens", "int"),
    ("enable_prefix_caching", "--enable-prefix-caching", "flag"),
    ("attention_backend", "--attention-backend", "text"),
    ("kv_cache_dtype", "--kv-cache-dtype", "text"),
    ("dtype", "--dtype", "text"),
    ("trust_remote_code", "--trust-remote-code", "flag"),
)

_SGLANG_EXTRA_FLAGS: dict[str, str] = {
    "chunked_prefill_size": "--chunked-prefill-size",
    "mem_fraction_static": "--mem-fraction-static",
    "max_running_requests": "--max-running-requests",
    "max_total_tokens": "--max-total-tokens",
    "tp_size": "--tp-size",
    "dp_size": "--dp-size",
    "pp_size": "--pp-size",
    "context_length": "--context-length",
    "quantization": "--quantization",
    "speculative_algorithm": "--speculative-algorithm",
    "speculative_num_steps": "--speculative-num-steps",
    "speculative_eagle_topk": "--speculative-eagle-topk",
    "speculative_num_draft_tokens": "--speculative-num-draft-tokens",
}


class DeploymentConfigQuery(BaseModel):
    """Sélecteur d'un déploiement dans le catalogue.

    Tous les champs sont facultatifs : un appelant peut fournir la clé de
    déploiement déjà calculée, ou les axes d'identité séparément. Les alias
    acceptent les noms camelCase de la console.
    """

    model_config = ConfigDict(extra="allow")

    deployment_key: str = Field(
        default="", validation_alias=AliasChoices("deployment_key", "deploymentKey")
    )
    model: str = Field(
        default="", validation_alias=AliasChoices("model", "model_name", "modelName")
    )
    runtime_version: str = Field(
        default="", validation_alias=AliasChoices("runtime_version", "runtimeVersion")
    )
    gpu_type: str = Field(default="", validation_alias=AliasChoices("gpu_type", "gpuType"))
    num_gpus: int | None = Field(default=None, validation_alias=AliasChoices("num_gpus", "numGpus"))
    max_system_replicas: int | None = Field(
        default=None, validation_alias=AliasChoices("max_system_replicas", "maxSystemReplicas")
    )
    dataset: str = ""
    runtime_config: str = Field(
        default="", validation_alias=AliasChoices("runtime_config", "runtimeConfig")
    )
    experiments: list[Any] = Field(default_factory=list)


class DeploymentConfig(BaseModel):
    """Une configuration de service rendue pour un déploiement."""

    model_config = ConfigDict(extra="allow")

    runtime_config: str = ""
    engine: str = ""
    model: str = ""
    serve_command: str = ""

    @property
    def command(self) -> str:
        """Alias de la commande, utilisé par les charges utiles de page."""
        return self.serve_command

    def __getitem__(self, key: str) -> Any:
        if key in ("command", "serve_command"):
            return self.serve_command
        return getattr(self, key)

    def __str__(self) -> str:
        return self.serve_command


class DeploymentConfigResponse(BaseModel):
    """Toutes les configurations connues d'un même déploiement."""

    model_config = ConfigDict(extra="allow")

    deployment_key: str = ""
    model: str = ""
    runtime_version: str = ""
    gpu_type: str = ""
    num_gpus: int | None = None
    max_system_replicas: int | None = None
    configs: list[DeploymentConfig] = Field(default_factory=list)

    @property
    def serve_command(self) -> str:
        """Commande de la première configuration, ou chaîne vide."""
        return self.configs[0].serve_command if self.configs else ""

    @property
    def command(self) -> str:
        """Alias de ``serve_command`` pour les consommateurs de page."""
        return self.serve_command

    @property
    def configurations(self) -> list[DeploymentConfig]:
        """Alias de ``configs`` pour les charges utiles historiques."""
        return self.configs

    def __iter__(self) -> Any:
        return iter(self.configs)

    def __len__(self) -> int:
        return len(self.configs)

    def __getitem__(self, index: int) -> DeploymentConfig:
        return self.configs[index]

    def __str__(self) -> str:
        return self.serve_command


def build_serve_command(experiment: Any) -> str:
    """Rend la commande de service d'une expérience ou d'une configuration."""
    config = _system_config(experiment)
    engine = _engine_of(config, experiment)
    if engine == "sglang":
        lines = _sglang_serve_command(config, experiment)
    else:
        lines = _vllm_serve_command(config, experiment)
    return _join_command(lines)


def build_deployment_config(
    query: Any,
    experiments: Any = None,
    *,
    catalog: Any = None,
) -> DeploymentConfigResponse:
    """Rend toutes les configurations d'un déploiement.

    ``query`` peut être une ``DeploymentConfigQuery``, un mapping ou une
    expérience unique. ``experiments`` peut être une liste de lignes, un
    ``BenchmarkCatalog`` ou un ``DashboardCatalog``. Sans liste explicite, les
    expériences portées par la requête sont utilisées.
    """
    if isinstance(query, (list, tuple)) and experiments is not None:
        query, experiments = experiments, query
    request = _query_of(query)
    rows = _experiment_rows(experiments if experiments is not None else catalog)
    if not rows and request.experiments:
        rows = list(request.experiments)
    if not rows and _looks_like_experiment(query):
        rows = [query]
    if not rows:
        rows = _experiment_rows(getattr(query, "experiments", None))

    selected = [row for row in rows if _matches_query(row, request)]
    if not selected and _looks_like_experiment(query):
        selected = [query]
    if not selected and rows and not _has_selector(request):
        selected = rows

    groups: dict[str, list[DeploymentConfig]] = {}
    for row in selected:
        config = _system_config(row)
        engine = _engine_of(config, row)
        label = _runtime_label(_field(config, "runtime_config", "runtimeConfig", "label"))
        command = build_serve_command(row)
        rendered = DeploymentConfig(
            runtime_config=label,
            engine=engine,
            model=_model_reference(row),
            serve_command=command,
        )
        groups.setdefault(label, [])
        if all(existing.serve_command != command for existing in groups[label]):
            groups[label].append(rendered)

    first = selected[0] if selected else None
    first_config = _system_config(first) if first is not None else {}
    return DeploymentConfigResponse(
        deployment_key=request.deployment_key or _deployment_key(first),
        model=request.model or _text(_field(first, "model", "model_name", "modelName")),
        runtime_version=request.runtime_version
        or _text(_field(first_config, "runtime_version", "runtimeVersion"))
        or _text(_field(first, "runtime_version", "runtimeVersion")),
        gpu_type=request.gpu_type or _text(_field(first, "gpu_type", "gpuType")),
        num_gpus=request.num_gpus
        if request.num_gpus is not None
        else _optional_int(_field(first, "num_gpus", "numGpus")),
        max_system_replicas=request.max_system_replicas
        if request.max_system_replicas is not None
        else _optional_int(_field(first, "max_system_replicas", "maxSystemReplicas")),
        configs=[item for label in sorted(groups) for item in groups[label]],
    )


def _vllm_serve_command(config: Mapping[str, Any], experiment: Any = None) -> list[list[str]]:
    model = _model_reference(experiment if experiment is not None else config)
    lines: list[list[str]] = [["vllm", "serve", model]]
    seen: set[str] = set()
    for key, flag, kind in _VLLM_FLAGS:
        line = _typed_option(config, key, flag, kind)
        if line is not None:
            lines.append(line)
            seen.add(flag)
    speculative = _vllm_speculative_option(config)
    if speculative:
        lines.append(speculative)
        seen.add(speculative[0])
    quantization = _weights_quantization_option(config)
    if quantization:
        lines.append(quantization)
        seen.add(quantization[0])
    lines.extend(_extra_argument_lines(config, seen))
    return lines


def _sglang_serve_command(config: Mapping[str, Any], experiment: Any = None) -> list[list[str]]:
    model = _model_reference(experiment if experiment is not None else config)
    lines: list[list[str]] = [["python", "-m", "sglang.launch_server"]]
    if model:
        lines.append(["--model-path", model])
    seen: set[str] = {"--model-path"}
    for key, flag, kind in _SGLANG_FLAGS:
        line = _typed_option(config, key, flag, kind)
        if line is not None:
            lines.append(line)
            seen.add(flag)
    speculative = _sglang_speculative_option(config)
    if speculative:
        lines.extend(speculative)
        seen.update(line[0] for line in speculative)
    quantization = _weights_quantization_option(config)
    if quantization:
        lines.append(quantization)
        seen.add(quantization[0])
    lines.extend(_sglang_known_extra_lines(config, seen))
    lines.extend(_extra_argument_lines(config, seen))
    return lines


def _sglang_known_extra_lines(
    config: Mapping[str, Any], seen: set[str] | None = None
) -> list[list[str]]:
    """Rend les arguments SGLang connus présents dans ``extra_args``."""
    seen_flags = set(seen or ())
    extra = _mapping(_field(config, "extra_args", "extraArgs"))
    lines: list[list[str]] = []
    for key, value in extra.items():
        flag = _SGLANG_EXTRA_FLAGS.get(str(key))
        if flag is None or flag in seen_flags:
            continue
        line = _option_line(flag, value)
        if line is not None:
            lines.append(line)
            seen_flags.add(flag)
    return lines


def _sglang_context_length_line(config: Mapping[str, Any]) -> list[str] | None:
    """Ligne ``--context-length`` déduite de ``max_model_len``."""
    value = _field(config, "max_model_len", "maxModelLen", "context_length")
    if value is None or value == "":
        return None
    return ["--context-length", _scalar_text(value)]


def _vllm_speculative_option(config: Mapping[str, Any]) -> list[str] | None:
    """Option ``--speculative-config`` vLLM, si une spéculation est décrite."""
    explicit = _field(config, "speculative_config", "speculativeConfig")
    if explicit is not None:
        payload = _mapping(explicit)
        if payload:
            return [
                "--speculative-config",
                json.dumps(payload, sort_keys=True, separators=(",", ":")),
            ]
    method = _text(_field(config, "speculative_method", "speculativeMethod"))
    depth = _field(config, "speculative_depth", "speculativeDepth")
    if not method and depth is None:
        return None
    payload: dict[str, Any] = {}
    if method:
        payload["method"] = method
    if depth is not None:
        payload["num_speculative_tokens"] = _optional_int(depth)
    attention = _text(_field(config, "speculative_attention", "speculativeAttention"))
    if attention:
        payload["attention_backend"] = attention
    if not payload:
        return None
    return ["--speculative-config", json.dumps(payload, sort_keys=True, separators=(",", ":"))]


def _sglang_speculative_option(config: Mapping[str, Any]) -> list[list[str]]:
    method = _text(
        _field(
            config,
            "speculative_algorithm",
            "speculativeAlgorithm",
            "speculative_method",
            "speculativeMethod",
        )
    )
    depth = _field(
        config,
        "speculative_num_steps",
        "speculativeNumSteps",
        "speculative_depth",
        "speculativeDepth",
    )
    if not method and depth is None:
        return []
    lines: list[list[str]] = []
    if method:
        lines.append(["--speculative-algorithm", method])
    if depth is not None:
        lines.append(["--speculative-num-steps", _scalar_text(depth)])
    topk = _field(config, "speculative_eagle_topk", "speculativeEagleTopk")
    if topk is not None:
        lines.append(["--speculative-eagle-topk", _scalar_text(topk)])
    draft_tokens = _field(config, "speculative_num_draft_tokens", "speculativeNumDraftTokens")
    if draft_tokens is not None:
        lines.append(["--speculative-num-draft-tokens", _scalar_text(draft_tokens)])
    return lines


def _weights_quantization_option(config: Mapping[str, Any]) -> list[str] | None:
    """Option de quantification des poids, si elle est explicite."""
    value = _field(
        config,
        "quantization",
        "weights_quantization",
        "weightsQuantization",
    )
    text = _text(value)
    if not text or text.lower() in _FALSE_STRINGS:
        return None
    return ["--quantization", text]


def _runtime_label(value: Any) -> str:
    if isinstance(value, Mapping):
        for name in ("label", "name", "key", "id", "runtime_config"):
            label = _text(value.get(name))
            if label:
                return label
        return json.dumps(value, sort_keys=True, separators=(",", ":"))
    if isinstance(value, (list, tuple)):
        return json.dumps(value, sort_keys=True, separators=(",", ":"))
    return _text(value)


def _model_reference(experiment: Any) -> str:
    config = _system_config(experiment)
    for name in (
        "model",
        "model_source",
        "modelSource",
        "model_path",
        "modelPath",
        "hf_id",
        "hfId",
        "served_model_name",
        "servedModelName",
    ):
        value = _text(_field(config, name))
        if value:
            return value
    for name in ("model", "model_name", "hf_id", "served_model_name"):
        value = _text(_field(experiment, name))
        if value:
            return value
    return ""


def _system_config(experiment: Any) -> dict[str, Any]:
    if isinstance(experiment, Mapping):
        nested = _mapping(_field(experiment, "system_config", "systemConfig", "config"))
        merged = dict(nested)
        for key, value in experiment.items():
            if key not in ("system_config", "systemConfig", "config") and value is not None:
                merged.setdefault(str(key), value)
        return merged
    if experiment is None:
        return {}
    if hasattr(experiment, "model_dump"):
        try:
            dumped = experiment.model_dump()
        except Exception:  # noqa: BLE001 - objet tiers sans dump exploitable
            dumped = {}
        if isinstance(dumped, Mapping):
            nested = _mapping(_field(dumped, "system_config", "systemConfig", "config"))
            merged = dict(nested)
            for key, value in dumped.items():
                if key not in ("system_config", "systemConfig", "config") and value is not None:
                    merged.setdefault(str(key), value)
            return merged
    nested = _mapping(_field(experiment, "system_config", "systemConfig", "config"))
    merged = dict(nested)
    for name in (
        "model",
        "model_name",
        "model_source",
        "runtime_version",
        "served_model_name",
        "gpu_type",
        "num_gpus",
        "max_system_replicas",
        "quantization",
        "max_model_len",
        "tensor_parallel_size",
        "pipeline_parallel_size",
        "data_parallel_size",
        "max_num_seqs",
        "gpu_memory_utilization",
        "kv_cache_dtype",
        "extra_args",
    ):
        value = _field(experiment, name)
        if value is not None:
            merged.setdefault(name, value)
    return merged


def _engine_of(config: Mapping[str, Any], experiment: Any = None) -> str:
    for source in (config, experiment):
        for name in (
            "engine",
            "runtime",
            "backend",
            "engine_name",
            "engineName",
            "runtime_version",
            "runtimeVersion",
        ):
            value = _text(_field(source, name)).lower()
            if "sglang" in value:
                return "sglang"
            if "vllm" in value:
                return "vllm"
    return "vllm"


def _typed_option(config: Mapping[str, Any], key: str, flag: str, kind: str) -> list[str] | None:
    value = _field(config, key, _camel(key))
    if value is None or value == "":
        return None
    if kind == "flag":
        if _truthy(value):
            return [flag]
        return None
    if kind == "int":
        number = _optional_int(value)
        return [flag, str(number)] if number is not None else None
    if kind == "float":
        number = _optional_float(value)
        return [flag, _format_number(number)] if number is not None else None
    text = _text(value)
    return [flag, text] if text else None


def _extra_argument_lines(config: Mapping[str, Any], seen: set[str]) -> list[list[str]]:
    extra = _mapping(_field(config, "extra_args", "extraArgs"))
    lines: list[list[str]] = []
    for key, value in extra.items():
        name = str(key)
        if _SENSITIVE_ARGUMENT.search(name):
            continue
        flag = name if name.startswith("--") else f"--{name.replace('_', '-')}"
        if flag in seen:
            continue
        line = _option_line(flag, value)
        if line is not None:
            lines.append(line)
            seen.add(flag)
    return lines


def _option_line(flag: str, value: Any) -> list[str] | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return [flag] if value else None
    if isinstance(value, (Mapping, list, tuple)):
        return [flag, json.dumps(value, sort_keys=True, separators=(",", ":"))]
    text = _text(value)
    if not text or text.lower() in _FALSE_STRINGS:
        return None
    if text.lower() in _TRUE_STRINGS:
        return [flag]
    return [flag, text]


def _join_command(lines: Sequence[Sequence[str]]) -> str:
    rendered = [" ".join(_shell_value(token) for token in line) for line in lines if line]
    return " \\\n  ".join(rendered)


def _shell_value(value: Any) -> str:
    text = _scalar_text(value)
    if text and _SAFE_SHELL_ARGUMENT.match(text):
        return text
    return "'" + text.replace("'", "'\\''") + "'"


def _query_of(value: Any) -> DeploymentConfigQuery:
    if isinstance(value, DeploymentConfigQuery):
        return value
    if isinstance(value, Mapping):
        return DeploymentConfigQuery.model_validate(value)
    return DeploymentConfigQuery.model_validate(
        {
            "deployment_key": _text(_field(value, "deployment_key")),
            "model": _text(_field(value, "model", "model_name")),
            "runtime_version": _text(_field(value, "runtime_version")),
            "gpu_type": _text(_field(value, "gpu_type")),
            "num_gpus": _optional_int(_field(value, "num_gpus")),
            "max_system_replicas": _optional_int(_field(value, "max_system_replicas")),
            "dataset": _text(_field(value, "dataset")),
            "runtime_config": _text(_field(value, "runtime_config")),
            "experiments": [],
        }
    )


def _experiment_rows(value: Any) -> list[Any]:
    if value is None:
        return []
    if isinstance(value, Mapping):
        experiments = value.get("experiments")
        return list(experiments) if isinstance(experiments, Sequence) else []
    experiments = getattr(value, "experiments", None)
    if experiments is not None:
        return list(experiments)
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes)):
        return list(value)
    return []


def _matches_query(row: Any, query: DeploymentConfigQuery) -> bool:
    if query.deployment_key and _deployment_key(row) != query.deployment_key:
        return False
    config = _system_config(row)
    pairs = (
        ("model", query.model, _text(_field(row, "model", "model_name"))),
        (
            "runtime_version",
            query.runtime_version,
            _text(_field(row, "runtime_version")) or _text(_field(config, "runtime_version")),
        ),
        ("gpu_type", query.gpu_type, _text(_field(row, "gpu_type"))),
        ("dataset", query.dataset, _text(_field(row, "dataset"))),
        ("runtime_config", query.runtime_config, _text(_field(config, "runtime_config"))),
    )
    for _, wanted, actual in pairs:
        if wanted and wanted != actual:
            return False
    if query.num_gpus is not None and query.num_gpus != _optional_int(_field(row, "num_gpus")):
        return False
    if query.max_system_replicas is not None and query.max_system_replicas != _optional_int(
        _field(row, "max_system_replicas")
    ):
        return False
    return True


def _has_selector(query: DeploymentConfigQuery) -> bool:
    return bool(
        query.deployment_key
        or query.model
        or query.runtime_version
        or query.gpu_type
        or query.dataset
        or query.runtime_config
        or query.num_gpus is not None
        or query.max_system_replicas is not None
    )


def _looks_like_experiment(value: Any) -> bool:
    if value is None or isinstance(value, (str, bytes, Mapping, DeploymentConfigQuery)):
        return False
    return any(
        hasattr(value, name)
        for name in ("model", "runtime_version", "system_config", "deployment_key")
    )


def _deployment_key(value: Any) -> str:
    if value is None:
        return ""
    key = _text(_field(value, "deployment_key"))
    if key:
        return key
    model = _text(_field(value, "model", "model_name"))
    runtime = _text(_field(value, "runtime_version"))
    gpu = _text(_field(value, "gpu_type"))
    replicas = _optional_int(_field(value, "max_system_replicas")) or 1
    gpus = _optional_int(_field(value, "num_gpus")) or 0
    if not (model and runtime):
        return ""
    return f"{model}_{replicas}x{gpus}x{gpu}_{runtime}"


def _field(source: Any, *names: str, default: Any = None) -> Any:
    if source is None:
        return default
    if isinstance(source, Mapping):
        for name in names:
            if name in source and source[name] is not None:
                return source[name]
        return default
    for name in names:
        if hasattr(source, name):
            value = getattr(source, name)
            if value is not None:
                return value
    return default


def _mapping(value: Any) -> dict[str, Any]:
    if isinstance(value, Mapping):
        return {str(key): item for key, item in value.items()}
    return {}


def _camel(name: str) -> str:
    head, *tail = name.split("_")
    return head + "".join(part.title() for part in tail)


def _text(value: Any) -> str:
    if value is None:
        return ""
    return str(value).strip()


def _scalar_text(value: Any) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    return _text(value)


def _truthy(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    return _text(value).lower() in _TRUE_STRINGS


def _optional_int(value: Any) -> int | None:
    if value is None or value == "":
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _optional_float(value: Any) -> float | None:
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _format_number(value: float) -> str:
    return f"{value:g}"


def _iter_experiments(rows: Iterable[Any]) -> Iterable[Any]:
    return rows
