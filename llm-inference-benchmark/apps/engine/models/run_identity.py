"""Identité canonique d'une expérience : les sept axes et la configuration d'exécution.

Ce module est l'unique parseur de l'identité d'une expérience. Il ne lit ni
l'environnement, ni le disque, ni le réseau : les recettes sont fusionnées en
amont par le scraper de déploiements (étape 006), et les pages web dérivent
leurs axes d'affichage à partir d'ici.

Les sept axes figés à l'écriture sont :

- le modèle, slug canonique de l'artefact de poids ;
- le matériel, triple ``gpu_type × num_gpus × max_system_replicas`` ;
- le runtime, découpé en moteur, version et saveur ;
- le dataset ;
- la configuration d'exécution, représentée par :class:`RuntimeConfig`.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator

from apps.engine.constants import (
    KNOB_PATTERN_TOKENS,
    KNOB_TEXT_TOKENS,
    SERVED_MODEL_NAME_PATTERN,
    VLLM_OPTION_UNSPECIFIED_VALUE,
    WEIGHTS_QUANTIZATION_TOKENS,
)

__all__ = [
    "IDENTITY_AXIS_FIELDS",
    "RUNTIME_CONFIG_FIELD_NAMES",
    "RUNTIME_VERSION_PATTERN",
    "ParsedRuntime",
    "RuntimeConfig",
    "base_model_of",
    "canonical_model_name",
    "engine_family_of",
    "invalid_name_reasons",
    "normalize_model_token",
    "parse_runtime",
    "quant_name_reasons",
    "quant_name_token",
    "recorded_model_name",
    "residual_identity_fields",
    "residual_identity_key",
    "residual_identity_of",
    "runtime_config_key",
    "runtime_config_label",
    "runtime_config_of",
    "weights_family_of",
    "weights_path_of",
    "weights_precision_of",
]

DEFAULT_VALUE = VLLM_OPTION_UNSPECIFIED_VALUE

#: Colonnes qui forment la clé d'unicité à sept axes. ``runtime_config`` est
#: la forme canonique de :class:`RuntimeConfig`, pas son contenu brut.
IDENTITY_AXIS_FIELDS: tuple[str, ...] = (
    "model_name",
    "gpu_type",
    "num_gpus",
    "max_system_replicas",
    "runtime_version",
    "dataset",
    "runtime_config",
)

#: Anciens noms et champs d'entrée qui alimentent les axes ; ils ne sont pas
#: des champs résiduels même lorsqu'ils apparaissent dans ``system_config``.
_AXIS_SOURCE_FIELDS: frozenset[str] = frozenset(
    {
        "dataset_config",
        "gpu_type",
        "max_system_replicas",
        "model",
        "model_name",
        "model_source",
        "num_gpus",
        "overwrite_served_model_name",
        "quantization",
        "runtime_config",
        "runtime_version",
        "served_model_name",
        "target",
        "weights",
        "weights_path",
        "weights_quantization",
    }
)

#: Champs résiduels connus, utilisés lorsque l'appelant ne fournit pas de
#: ``system_config``. Le calcul réel reste dynamique : tout champ présent et
#: non consommé par les sept axes est résiduel.
_KNOWN_RESIDUAL_FIELDS: tuple[str, ...] = (
    "block_size",
    "dtype",
    "enable_expert_parallel",
    "engine_setting_conflicts",
    "extra_args",
    "metadata_vintage",
    "pipeline_parallel_size",
    "recipes_version",
    "seed",
    "swap_space",
    "system_max_cpu",
    "system_max_memory",
    "tensor_parallel_size",
    "trust_remote_code",
)

#: Clés de ``system_config`` qui contiennent des arguments imbriqués. Elles
#: sont aplaties pour la lecture, sans jamais remplacer une valeur de premier
#: niveau.
_NESTED_ARG_KEYS: tuple[str, ...] = (
    "args",
    "engine_args",
    "extra_args",
    "model_args",
    "recipe_engine_args",
    "recipe_extra_args",
    "sglang_args",
    "vllm_args",
)

#: Abréviations du label d'affichage. Le label reste stable et lisible ; il ne
#: contient jamais ``weights_quantization`` (porté par l'axe modèle).
_LABEL_KEYS: dict[str, str] = {
    "kv_cache_dtype": "kv",
    "speculative_method": "spec",
    "speculative_depth": "spec_depth",
    "speculative_attention": "spec_attn",
    "enable_prefix_caching": "prefix",
    "attention_backend": "attn",
    "max_num_batched_tokens": "mnbt",
    "enable_chunked_prefill": "chunked",
    "max_num_seqs": "seqs",
    "max_num_reqs": "reqs",
    "max_num_partial_prefills": "lpt",
    "data_parallel_size": "dp",
    "max_model_len": "ctx",
    "gpu_memory_utilization": "mem",
    "limit_mm_per_prompt": "limit_mm",
    "limit_mm_only": "lmonly",
    "enforce_eager": "eager",
    "enable_async_output": "async",
    "enable_hierarchical_cache": "hicache",
    "schedule_policy": "sched",
    "schedule_conservativeness": "sched_cons",
    "sliding_window": "swa",
    "scheduler_round_robin": "sri",
    "enable_ssm": "ssm",
    "radix_attention": "radix",
    "request_body_amendments": "body",
}

#: Marqueurs qui ne portent aucune valeur et ne doivent jamais figurer dans un
#: nom de modèle servi.
_VALUE_FREE_MARKERS: frozenset[str] = frozenset(
    {"auto", "default", "false", "na", "none", "null", "true", "unknown", "unset"}
)

#: Tags matériels reconnus dans les noms. Les motifs de dimensions
#: (``tp``/``pp``/``dp``/``ep``) viennent de ``KNOB_PATTERN_TOKENS``.
_HARDWARE_TAG_PATTERN = re.compile(
    r"^(?:"
    r"a100|a800|b100|b200|b300|h100|h200|h800|l4|l40s|l40|mi300x?|mi325x?|"
    r"t4|v100|4090|5090|"
    r"gpu(?:mem)?[\d.]*|"
    r"num_gpus?\d*|"
    r"\d+x(?:a100|a800|b100|b200|b300|h100|h200|h800|l4|l40s|mi300x?|t4|v100)"
    r")$"
)

#: Tag moteur de type ``v0300`` : au moins trois chiffres. Un nom de modèle
#: comme ``deepseek-v4-1`` conserve donc son ``v4``.
_ENGINE_BUILD_TAG_PATTERN = re.compile(r"^v\d{3,}$")

#: Têtes de configuration que le parseur retire des noms canoniques.
_CONFIG_SEGMENT_PATTERN = re.compile(
    r"^(?:"
    r"(?:tp|pp|dp|ep)\d+|"
    r"max(?:len|seqs|batched|reqs)\d+|"
    r"gpu(?:mem)?[\d.]+|"
    r"kv[a-z0-9]+|"
    r"attn[a-z0-9]+|"
    r"spec[a-z0-9]*|"
    r"(?:chunked|prefix|async|eager)|"
    r"swap\d+|bs\d+|seed\d+|dtype[a-z0-9]+|quant[a-z0-9]+"
    r")$"
)

_RUNTIME_VERSION_RE = (
    r"^(?P<engine>[a-z][a-z0-9]*)"
    r"(?:-(?P<prefix_flavor>[a-z][a-z0-9]*(?:-[a-z0-9]+)*))?"
    r"-?v(?P<version>\d+\.\d+\.\d+)"
    r"(?:[-+](?P<suffix_flavor>[a-z0-9]+(?:[.-][a-z0-9]+)*))?$"
)

#: Format de référence d'un ``runtime_version``. Le tiret avant ``v`` est
#: optionnel ; la saveur peut précéder ou suivre la version.
RUNTIME_VERSION_PATTERN = re.compile(_RUNTIME_VERSION_RE, re.IGNORECASE)


@dataclass(frozen=True)
class ParsedRuntime:
    """Runtime découpé en moteur, version et saveur optionnelle."""

    engine: str
    version: str
    flavor: str = ""


def parse_runtime(value: object) -> ParsedRuntime | None:
    """Découpe ``runtime_version`` ; renvoie ``None`` si le format est inconnu."""
    if not isinstance(value, str):
        return None
    match = RUNTIME_VERSION_PATTERN.fullmatch(value.strip())
    if match is None:
        return None
    prefix = match.group("prefix_flavor") or ""
    suffix = match.group("suffix_flavor") or ""
    flavors = [part.lower() for part in (prefix, suffix) if part]
    return ParsedRuntime(
        engine=match.group("engine").lower(),
        version=match.group("version"),
        flavor="-".join(flavors),
    )


def engine_family_of(value: object) -> str:
    """Renvoie la famille de moteur, ou ``""`` sans jamais lever."""
    parsed = parse_runtime(value)
    return parsed.engine if parsed is not None else ""


def _canonical_attention_backend(value: object) -> str:
    """Normalise un backend d'attention vers le vocabulaire canonique."""
    text = _text_of(value)
    if not text:
        return DEFAULT_VALUE
    token = normalize_model_token(text)
    if token == DEFAULT_VALUE:
        return DEFAULT_VALUE
    if "fa4" in token:
        return "fa4"
    if "flashmla" in token:
        return "flashmla"
    if "triton" in token:
        return "triton"
    return token or DEFAULT_VALUE


def _canonical_speculative_method(value: object) -> str:
    """Normalise ``nextn`` en ``mtp`` et conserve les autres méthodes."""
    text = _text_of(value)
    if not text:
        return DEFAULT_VALUE
    token = normalize_model_token(text)
    if token == "nextn":
        return "mtp"
    return token or DEFAULT_VALUE


def _amendment_text(value: object) -> str:
    """Texte d'amendement qui distingue un booléen d'une chaîne homographe."""
    if isinstance(value, str):
        text = value.strip()
        if text.lower() in {"true", "false"} or re.fullmatch(r"-?\d+(\.\d+)?", text):
            return f"str:{text}"
        return text
    return _text_of(value)


def _normalize_amendments(value: object) -> tuple[tuple[str, str], ...]:
    """Convertit des amendements en tuple stable de paires de chaînes."""
    if value is None:
        return ()
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return ()
        try:
            decoded = json.loads(text)
        except (TypeError, ValueError):
            if "=" in text:
                key, value = text.split("=", 1)
                return ((key.strip(), value.strip()),)
            return ((text, ""),)
        return _normalize_amendments(decoded)
    if isinstance(value, Mapping):
        return tuple(
            (str(key), _amendment_text(item))
            for key, item in sorted(value.items(), key=lambda kv: str(kv[0]))
        )
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes, bytearray)):
        pairs: list[tuple[str, str]] = []
        for item in value:
            if isinstance(item, Mapping):
                path = item.get("path", item.get("key", item.get("name", "")))
                raw = item.get("value", item.get("content", ""))
                pairs.append((_text_of(path), _amendment_text(raw)))
            elif isinstance(item, Sequence) and not isinstance(item, (str, bytes, bytearray)):
                parts = list(item)
                if len(parts) >= 2:
                    # Paires déjà normalisées : ne pas re-typer ``str:...``.
                    pairs.append((_text_of(parts[0]), _text_of(parts[1])))
            elif isinstance(item, str) and "=" in item:
                key, value = item.split("=", 1)
                pairs.append((key.strip(), value.strip()))
        return tuple(pairs)
    return ()


def _clean_text(value: object) -> str:
    """Convertit une valeur scalaire en texte nettoyé, sans lever."""
    if value is None:
        return ""
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, bool):
        return "true" if value else "false"
    return str(value).strip()


def _text_of(value: object) -> str:
    """Alias lisible de :func:`_clean_text` pour les champs d'affichage."""
    return _clean_text(value)


def _compact_json(value: object) -> str:
    """Sérialise en JSON trié et compact, sans dépendre de l'ordre d'insertion."""
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def _sha16(value: object) -> str:
    """Tronque un SHA-256 à seize caractères hexadécimaux."""
    return hashlib.sha256(_compact_json(value).encode("utf-8")).hexdigest()[:16]


def _mapping_of(source: object) -> dict[str, Any]:
    """Vue dictionnaire d'un mapping, d'un modèle pydantic ou d'un objet simple."""
    if isinstance(source, Mapping):
        return {str(key): value for key, value in source.items()}
    if isinstance(source, str):
        text = source.strip()
        if text.startswith("{"):
            try:
                decoded = json.loads(text)
            except (TypeError, ValueError):
                return {}
            if isinstance(decoded, Mapping):
                return {str(key): value for key, value in decoded.items()}
        return {}
    dump = getattr(source, "model_dump", None)
    if callable(dump):
        dumped = dump()
        if isinstance(dumped, Mapping):
            return {str(key): value for key, value in dumped.items()}
    if hasattr(source, "__dict__"):
        return {
            str(key): value for key, value in vars(source).items() if not str(key).startswith("_")
        }
    return {}


def _normalize_arg_key(value: str) -> str:
    """Ramène un nom d'argument vLLM/SGLang à sa forme de dictionnaire."""
    return value.strip().lstrip("-").replace("-", "_").lower()


def _parse_arg_list(items: Iterable[object]) -> dict[str, object]:
    """Fusionne une liste d'arguments ``--clé=valeur`` ou ``--clé valeur``."""
    result: dict[str, object] = {}
    values = [str(item) for item in items]
    index = 0
    while index < len(values):
        item = values[index].strip()
        index += 1
        if not item.startswith("--"):
            continue
        argument = item[2:].strip()
        if not argument:
            continue
        if "=" in argument:
            key, value = argument.split("=", 1)
        else:
            key = argument
            if index < len(values) and not values[index].strip().startswith("--"):
                value = values[index].strip()
                index += 1
            else:
                value = "true"
        result[_normalize_arg_key(key)] = value
    return result


def _parse_arg_string(text: str) -> dict[str, object]:
    """Fusionne une chaîne d'arguments, JSON ou ``clé=valeur`` séparés par espaces."""
    stripped = text.strip()
    if stripped.startswith("{"):
        try:
            decoded = json.loads(stripped)
        except (TypeError, ValueError):
            pass
        else:
            if isinstance(decoded, Mapping):
                return {_normalize_arg_key(str(key)): value for key, value in decoded.items()}
    if "=" in stripped and not stripped.startswith("--"):
        result: dict[str, object] = {}
        for token in stripped.split():
            if "=" not in token:
                continue
            key, value = token.split("=", 1)
            result[_normalize_arg_key(key)] = value
        if result:
            return result
    return _parse_arg_list(stripped.split())


_SPECULATIVE_CONSUMED_KEYS: frozenset[str] = frozenset(
    {
        "attention",
        "attention_backend",
        "depth",
        "method",
        "num_speculative_tokens",
        "speculative_attention",
        "speculative_depth",
        "speculative_method",
    }
)


def _flatten_system_config(source: object) -> dict[str, Any]:
    """Aplatit ``system_config`` et ses arguments imbriqués, premier niveau gagnant."""
    raw = _mapping_of(source)
    flat: dict[str, Any] = {}
    for key, value in raw.items():
        if value is not None:
            flat.setdefault(_normalize_arg_key(str(key)), value)
    for nested_key in _NESTED_ARG_KEYS:
        nested = raw.get(nested_key)
        if isinstance(nested, Mapping):
            for key, value in nested.items():
                flat.setdefault(_normalize_arg_key(str(key)), value)
        elif isinstance(nested, str):
            for key, value in _parse_arg_string(nested).items():
                flat.setdefault(key, value)
        elif isinstance(nested, Sequence) and not isinstance(nested, (str, bytes, bytearray)):
            for key, value in _parse_arg_list(nested).items():
                flat.setdefault(key, value)
        else:
            nested_map = _mapping_of(nested)
            for key, value in nested_map.items():
                flat.setdefault(_normalize_arg_key(str(key)), value)

    for speculative_key in ("speculative_config", "spec_config"):
        blocks = [raw.get(speculative_key)]
        extra = raw.get("extra_args")
        if isinstance(extra, Mapping):
            blocks.append(extra.get(speculative_key))
        for block in blocks:
            for key, value in _mapping_of(block).items():
                normalized = _normalize_arg_key(str(key))
                if normalized not in _SPECULATIVE_CONSUMED_KEYS:
                    flat.setdefault(f"{speculative_key}.{normalized}", value)
    return flat


def _first_present(flat: Mapping[str, Any], names: Sequence[str]) -> object:
    """Renvoie la première valeur non ``None`` parmi des alias de clé."""
    for name in names:
        if name in flat and flat[name] is not None:
            return flat[name]
    return None


def _first_text(flat: Mapping[str, Any], names: Sequence[str], default: str = "") -> str:
    """Renvoie le premier texte non vide parmi des alias de clé."""
    for name in names:
        if name not in flat:
            continue
        text = _text_of(flat[name])
        if text:
            return text
    return default


def _as_bool(value: object) -> bool:
    """Convertit une valeur d'argument en booléen sans lever."""
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    text = _text_of(value).lower()
    if text in {"1", "true", "yes", "on", "enabled", "enable"}:
        return True
    if text in {"", "0", "false", "no", "off", "disabled", "disable", "none", "null"}:
        return False
    return bool(text)


def _first_bool(flat: Mapping[str, Any], names: Sequence[str], default: bool = False) -> bool:
    """Renvoie le premier booléen présent parmi des alias de clé."""
    value = _first_present(flat, names)
    return default if value is None else _as_bool(value)


def _as_int(value: object) -> int | None:
    """Convertit une valeur en entier, ou ``None`` si elle n'est pas numérique."""
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return int(value) if math.isfinite(value) else None
    text = _text_of(value)
    if not text:
        return None
    try:
        return int(text)
    except ValueError:
        try:
            numeric = float(text)
        except ValueError:
            return None
        if not math.isfinite(numeric):
            return None
        return int(numeric)


def _first_int(flat: Mapping[str, Any], names: Sequence[str]) -> int | None:
    """Renvoie le premier entier présent parmi des alias de clé."""
    for name in names:
        if name in flat and flat[name] is not None:
            converted = _as_int(flat[name])
            if converted is not None:
                return converted
    return None


def _as_float(value: object) -> float | None:
    """Convertit une valeur en flottant, ou ``None`` si elle n'est pas numérique."""
    if isinstance(value, bool):
        return float(value)
    if isinstance(value, (int, float)):
        try:
            numeric = float(value)
        except OverflowError:
            return None
        return numeric if math.isfinite(numeric) else None
    text = _text_of(value)
    if not text:
        return None
    try:
        numeric = float(text)
    except ValueError:
        return None
    return numeric if math.isfinite(numeric) else None


def _first_float(flat: Mapping[str, Any], names: Sequence[str]) -> float | None:
    """Renvoie le premier flottant présent parmi des alias de clé."""
    for name in names:
        if name in flat and flat[name] is not None:
            converted = _as_float(flat[name])
            if converted is not None:
                return converted
    return None


def _speculative_config_of(flat: Mapping[str, Any]) -> dict[str, Any]:
    """Vue dictionnaire du bloc ``speculative_config``, si présent."""
    value = flat.get("speculative_config")
    if value is None:
        value = flat.get("spec_config")
    if value is None:
        value = flat.get("spec")
    if isinstance(value, Mapping):
        return {str(key): item for key, item in value.items()}
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return {}
        try:
            decoded = json.loads(text)
        except (TypeError, ValueError):
            if "=" in text:
                return _parse_arg_string(text)
            return {"method": text}
        if isinstance(decoded, Mapping):
            return {str(key): item for key, item in decoded.items()}
    return {}


def _attention_backend_of(flat: Mapping[str, Any]) -> str:
    """Dérive le backend d'attention depuis ``attention_backend``/``attention_config``."""
    direct = _first_text(flat, ("attention_backend", "attn_backend", "attn"))
    config = flat.get("attention_config")
    if isinstance(config, Mapping):
        for key in ("backend", "attention_backend", "name", "type"):
            if key in config:
                candidate = _text_of(config[key])
                if candidate:
                    return _canonical_attention_backend(candidate)
        for key, value in config.items():
            candidate = _canonical_attention_backend(key)
            if candidate in {"fa4", "triton", "flashmla"} and _as_bool(value):
                return candidate
    elif config is not None:
        candidate = _text_of(config)
        if candidate:
            return _canonical_attention_backend(candidate)
    return _canonical_attention_backend(direct) if direct else DEFAULT_VALUE


def _limit_mm_value(value: object) -> str:
    """Canonicalise ``limit_mm_per_prompt`` en chaîne lisible et stable."""
    if value is None:
        return DEFAULT_VALUE
    if isinstance(value, Mapping):
        return _compact_json({str(key): item for key, item in value.items()})
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes, bytearray)):
        return _compact_json(list(value))
    text = _text_of(value)
    if not text:
        return DEFAULT_VALUE
    if text.startswith(("{", "[")):
        try:
            decoded = json.loads(text)
        except (TypeError, ValueError):
            return text
        return _compact_json(decoded)
    return text


def _weights_quantization_of(flat: Mapping[str, Any]) -> str:
    """Renifle le jeton de quantification, sans jamais lire le nom du modèle."""
    direct = _first_text(flat, ("weights_quantization",))
    if direct:
        token = _sniff_quantization_token(direct)
        return token or direct.lower()
    for name in ("quantization", "quant"):
        candidate = _first_text(flat, (name,))
        if candidate:
            token = _sniff_quantization_token(candidate)
            if token:
                return token
    path = _first_text(flat, ("model", "model_source", "weights_path", "weights", "source"))
    return _sniff_quantization_token(path) or DEFAULT_VALUE


class RuntimeConfig(BaseModel):
    """Configuration d'exécution canonique, extraite de ``system_config``.

    Les champs sont ordonnés et figés. ``weights_quantization`` est requis :
    il fait partie de la clé canonique, mais reste caché du label d'affichage.
    """

    model_config = ConfigDict(frozen=True, extra="forbid")

    weights_quantization: str
    kv_cache_dtype: str = DEFAULT_VALUE
    speculative_method: str = DEFAULT_VALUE
    speculative_depth: int | None = None
    speculative_attention: str = DEFAULT_VALUE
    enable_prefix_caching: bool = False
    attention_backend: str = DEFAULT_VALUE
    max_num_batched_tokens: int | None = None
    enable_chunked_prefill: bool = False
    max_num_seqs: int | None = None
    max_num_reqs: int | None = None
    max_num_partial_prefills: int | None = None
    data_parallel_size: int | None = None
    max_model_len: int | None = None
    gpu_memory_utilization: float | None = None
    limit_mm_per_prompt: str = DEFAULT_VALUE
    limit_mm_only: bool = False
    enforce_eager: bool = False
    enable_async_output: bool = False
    enable_hierarchical_cache: bool = False
    schedule_policy: str = DEFAULT_VALUE
    schedule_conservativeness: str = DEFAULT_VALUE
    sliding_window: int | None = None
    scheduler_round_robin: bool = False
    enable_ssm: bool = False
    radix_attention: bool = False
    request_body_amendments: tuple[tuple[str, str], ...] = ()

    # Absence sérialisée comme avant pour les identités hors campagne.
    campaign_recipe_sha256: str | None = Field(
        default=None, pattern=r"^[a-f0-9]{64}$", exclude_if=lambda value: value is None
    )

    @field_validator("weights_quantization", mode="before")
    @classmethod
    def _validate_weights_quantization(cls, value: object) -> str:
        text = _clean_text(value)
        if not text:
            raise ValueError("weights_quantization est requis")
        token = _sniff_quantization_token(text)
        return token or text.lower()

    @field_validator(
        "kv_cache_dtype",
        "speculative_method",
        "speculative_attention",
        "attention_backend",
        "schedule_policy",
        "schedule_conservativeness",
        mode="before",
    )
    @classmethod
    def _validate_string_field(cls, value: object, info: ValidationInfo) -> str:
        text = _clean_text(value)
        if not text:
            return DEFAULT_VALUE
        if info.field_name == "speculative_method":
            return _canonical_speculative_method(text)
        if info.field_name in {"attention_backend", "speculative_attention"}:
            return _canonical_attention_backend(text)
        return text.lower()

    @field_validator("limit_mm_per_prompt", mode="before")
    @classmethod
    def _validate_limit_mm_per_prompt(cls, value: object) -> str:
        return _limit_mm_value(value)

    @field_validator("request_body_amendments", mode="before")
    @classmethod
    def _validate_request_body_amendments(cls, value: object) -> tuple[tuple[str, str], ...]:
        return _normalize_amendments(value)


RUNTIME_CONFIG_FIELD_NAMES: tuple[str, ...] = tuple(RuntimeConfig.model_fields)

#: Alias d'entrée consommés par :func:`runtime_config_of`. Ils ne doivent pas
#: réapparaître dans l'identité résiduelle, sous peine de compter deux fois le
#: même réglage.
_RUNTIME_CONFIG_ALIASES: frozenset[str] = frozenset(
    {
        "amendments",
        "async",
        "async_output",
        "attn",
        "attn_backend",
        "attention_config",
        "chunked",
        "chunked_prefill",
        "disable_chunked_prefill",
        "disable_prefix_caching",
        "no_chunked_prefill",
        "no_prefix_caching",
        "nopc",
        "context_length",
        "ctx",
        "dp",
        "eager",
        "gpu_memory_fraction",
        "hierarchical_cache",
        "hicache",
        "kv",
        "kv_cache",
        "kv_dtype",
        "limit_mm",
        "lmonly",
        "lpt",
        "max_num_requests",
        "mem",
        "memory_fraction",
        "mnbt",
        "num_speculative_tokens",
        "partial_prefills",
        "prefix",
        "prefix_caching",
        "quant",
        "quantization",
        "radix",
        "reqs",
        "round_robin",
        "sched",
        "scheduling_conservativeness",
        "scheduling_policy",
        "seqs",
        "spec",
        "spec_attention",
        "spec_config",
        "spec_method",
        "speculative_config",
        "sri",
        "ssm",
        "swa",
    }
)

#: Champs exclus du contenu résiduel, y compris à l'intérieur d'``extra_args``.
_RESIDUAL_CONTENT_EXCLUDED: frozenset[str] = (
    _AXIS_SOURCE_FIELDS | frozenset(RUNTIME_CONFIG_FIELD_NAMES) | _RUNTIME_CONFIG_ALIASES
)

#: Clés qui ne sont jamais des champs résiduels de premier niveau.
_RESIDUAL_FIELD_EXCLUDED: frozenset[str] = (
    _RESIDUAL_CONTENT_EXCLUDED
    | frozenset(IDENTITY_AXIS_FIELDS)
    | frozenset(_NESTED_ARG_KEYS)
    | frozenset(
        {
            "benchmark_tool",
            "dataset_config",
            "guidellm_tokenizer",
            "run_date",
            "sweep_stop",
        }
    )
)


def _residual_field_excluded(flat: Mapping[str, Any]) -> frozenset[str]:
    """Return residual exclusions for campaign and legacy configurations.

    ``manifest_sha256`` was added to deployment metadata after unannotated
    runs already existed.  It remains part of a pinned campaign's residual
    identity, where ``campaign_recipe_sha256`` binds the launch manifest, but
    it cannot split legacy reruns that have no campaign annotation.
    """
    if flat.get("campaign_recipe_sha256") not in (None, ""):
        return _RESIDUAL_FIELD_EXCLUDED
    return _RESIDUAL_FIELD_EXCLUDED | frozenset({"manifest_sha256"})


def runtime_config_of(system_config: object) -> RuntimeConfig:
    """Construit la configuration canonique depuis ``system_config``.

    Aucune variable d'environnement n'est lue : la fusion des recettes est la
    responsabilité de l'étape 006.
    """
    if isinstance(system_config, RuntimeConfig):
        return system_config

    flat = _flatten_system_config(system_config)
    speculative = _speculative_config_of(flat)

    speculative_method = _first_text(flat, ("speculative_method", "spec_method"))
    if not speculative_method:
        speculative_method = _first_text(speculative, ("method", "speculative_method"))

    speculative_depth = _first_int(flat, ("speculative_depth", "num_speculative_tokens"))
    if speculative_depth is None:
        speculative_depth = _first_int(
            speculative, ("depth", "num_speculative_tokens", "speculative_depth")
        )

    speculative_attention = _first_text(flat, ("speculative_attention", "spec_attention"))
    if not speculative_attention:
        speculative_attention = _first_text(
            speculative, ("attention", "attention_backend", "speculative_attention")
        )

    limit_mm_per_prompt = _limit_mm_value(_first_present(flat, ("limit_mm_per_prompt", "limit_mm")))
    limit_mm_only_present = _first_present(flat, ("limit_mm_only", "lmonly"))
    limit_mm_only = (
        _as_bool(limit_mm_only_present)
        if limit_mm_only_present is not None
        else limit_mm_per_prompt != DEFAULT_VALUE
    )

    amendments = _first_present(
        flat,
        ("request_body_amendments", "request_body_amendment", "amendments"),
    )

    prefix_caching = _first_present(flat, ("enable_prefix_caching", "prefix_caching", "prefix"))
    if prefix_caching is None:
        no_prefix = _first_present(flat, ("no_prefix_caching", "disable_prefix_caching", "nopc"))
        prefix_caching = None if no_prefix is None else not _as_bool(no_prefix)

    chunked_prefill = _first_present(flat, ("enable_chunked_prefill", "chunked_prefill", "chunked"))
    if chunked_prefill is None:
        no_chunked = _first_present(flat, ("no_chunked_prefill", "disable_chunked_prefill"))
        chunked_prefill = None if no_chunked is None else not _as_bool(no_chunked)

    return RuntimeConfig(
        weights_quantization=_weights_quantization_of(flat),
        campaign_recipe_sha256=flat.get("campaign_recipe_sha256"),
        kv_cache_dtype=_first_text(
            flat, ("kv_cache_dtype", "kv_cache", "kv_dtype", "kv"), DEFAULT_VALUE
        ),
        speculative_method=speculative_method,
        speculative_depth=speculative_depth,
        speculative_attention=speculative_attention,
        enable_prefix_caching=False if prefix_caching is None else _as_bool(prefix_caching),
        attention_backend=_attention_backend_of(flat),
        max_num_batched_tokens=_first_int(flat, ("max_num_batched_tokens", "mnbt")),
        enable_chunked_prefill=False if chunked_prefill is None else _as_bool(chunked_prefill),
        max_num_seqs=_first_int(flat, ("max_num_seqs", "seqs")),
        max_num_reqs=_first_int(flat, ("max_num_reqs", "reqs", "max_num_requests")),
        max_num_partial_prefills=_first_int(
            flat, ("max_num_partial_prefills", "partial_prefills", "lpt")
        ),
        data_parallel_size=_first_int(flat, ("data_parallel_size", "dp")),
        max_model_len=_first_int(flat, ("max_model_len", "context_length", "ctx")),
        gpu_memory_utilization=_first_float(
            flat, ("gpu_memory_utilization", "memory_fraction", "gpu_memory_fraction", "mem")
        ),
        limit_mm_per_prompt=limit_mm_per_prompt,
        limit_mm_only=limit_mm_only,
        enforce_eager=_first_bool(flat, ("enforce_eager", "eager")),
        enable_async_output=_first_bool(flat, ("enable_async_output", "async_output", "async")),
        enable_hierarchical_cache=_first_bool(
            flat, ("enable_hierarchical_cache", "hicache", "hierarchical_cache")
        ),
        schedule_policy=_first_text(
            flat, ("schedule_policy", "scheduling_policy", "sched"), DEFAULT_VALUE
        ),
        schedule_conservativeness=_first_text(
            flat, ("schedule_conservativeness", "scheduling_conservativeness"), DEFAULT_VALUE
        ),
        sliding_window=_first_int(flat, ("sliding_window", "swa")),
        scheduler_round_robin=_first_bool(flat, ("scheduler_round_robin", "sri", "round_robin")),
        enable_ssm=_first_bool(flat, ("enable_ssm", "ssm")),
        radix_attention=_first_bool(flat, ("radix_attention", "radix")),
        request_body_amendments=_normalize_amendments(amendments),
    )


def runtime_config_key(config: object) -> str:
    """Clé canonique de seize hexadécimaux : SHA-256 tronqué d'un JSON trié."""
    runtime_config = runtime_config_of(config)
    payload = runtime_config.model_dump(mode="json")
    return hashlib.sha256(_compact_json(payload).encode("utf-8")).hexdigest()[:16]


def runtime_config_label(config: object) -> str:
    """Label d'affichage lisible, sans ``weights_quantization``."""
    runtime_config = runtime_config_of(config)
    parts: list[str] = []
    for field_name in RUNTIME_CONFIG_FIELD_NAMES:
        if field_name in {"weights_quantization", "campaign_recipe_sha256"}:
            continue
        value = getattr(runtime_config, field_name)
        default = RuntimeConfig.model_fields[field_name].default
        if value == default:
            continue
        key = _LABEL_KEYS.get(field_name, field_name)
        if isinstance(value, bool):
            parts.append(key)
        elif field_name == "request_body_amendments":
            body = _compact_json([list(pair) for pair in value])
            parts.append(f"{key}={body}")
        elif isinstance(value, float):
            parts.append(f"{key}={value:g}")
        else:
            parts.append(f"{key}={value}")
    return ", ".join(parts) or DEFAULT_VALUE


def normalize_model_token(value: object) -> str:
    """Normalise un jeton de nom : minuscules, tirets, séparateurs fondus."""
    text = _text_of(value).lower()
    if not text:
        return ""
    text = re.sub(r"[^a-z0-9]+", "-", text)
    text = re.sub(r"-{2,}", "-", text)
    return text.strip("-")


def _segments(name: str) -> list[str]:
    """Découpe un nom normalisé en segments non vides."""
    return [segment for segment in name.split("-") if segment]


def _strip_org_prefix(name: str, weights_path: str) -> str:
    """Retire une répétition d'organisation en tête de nom canonique."""
    normalized = normalize_model_token(name)
    if not normalized:
        return ""
    segments = _segments(normalized)
    org = ""
    path = weights_path.strip()
    if path:
        if "--" in path:
            org = path.split("--", 1)[0]
        else:
            parts = [part for part in re.split(r"[\\/]", path) if part]
            if len(parts) >= 2:
                org = parts[-2]
    org_token = normalize_model_token(org)
    if org_token and len(segments) > 1:
        org_segments = _segments(org_token)
        while (
            org_segments
            and segments[: len(org_segments)] == org_segments
            and len(segments) > len(org_segments)
        ):
            segments = segments[len(org_segments) :]
    while len(segments) > 1 and segments[0] == segments[1]:
        segments.pop(0)
    return "-".join(segments)


def _is_hardware_segment(segment: str) -> bool:
    """Indique si un segment est un tag matériel ou une dimension parallèle."""
    return bool(
        _HARDWARE_TAG_PATTERN.fullmatch(segment) or _CONFIG_SEGMENT_PATTERN.fullmatch(segment)
    )


def _strip_known_knobs(name: str) -> str:
    """Retire les réglages d'exécution et tags matériels d'un nom canonique."""
    kept: list[str] = []
    for segment in _segments(normalize_model_token(name)):
        if segment in KNOB_TEXT_TOKENS or segment in _VALUE_FREE_MARKERS:
            continue
        if _ENGINE_BUILD_TAG_PATTERN.fullmatch(segment):
            continue
        if _is_hardware_segment(segment):
            continue
        kept.append(segment)
    return "-".join(kept)


def _quant_suffix_of(name: str) -> str:
    """Renvoie le suffixe de quantification d'un nom normalisé, ou ``""``."""
    normalized = normalize_model_token(name)
    for token in sorted(WEIGHTS_QUANTIZATION_TOKENS, key=len, reverse=True):
        safe = normalize_model_token(token)
        if normalized == safe or normalized.endswith(f"-{safe}"):
            return safe
    return ""


def _strip_quant_suffix(name: str) -> str:
    """Retire un ou plusieurs suffixes de quantification d'un nom normalisé."""
    normalized = normalize_model_token(name)
    while True:
        suffix = _quant_suffix_of(normalized)
        if not suffix:
            return normalized
        if normalized == suffix:
            return ""
        normalized = normalized[: -(len(suffix) + 1)]


def _sniff_quantization_token(value: object) -> str:
    """Renifle le jeton de quantification le plus long dans un chemin ou un argument."""
    text = _text_of(value)
    if not text:
        return ""
    normalized_text = text.replace("_", "-")
    candidates: list[tuple[str, str]] = []
    for token in WEIGHTS_QUANTIZATION_TOKENS:
        candidates.append((token, token))
        normalized = normalize_model_token(token)
        if normalized != token:
            candidates.append((normalized, token))
    candidates.sort(key=lambda item: len(item[0]), reverse=True)
    for needle, token in candidates:
        pattern = rf"(?<![a-z0-9]){re.escape(needle)}(?![a-z0-9])"
        if re.search(pattern, text, re.IGNORECASE) or re.search(
            pattern, normalized_text, re.IGNORECASE
        ):
            return token
    return ""


def quant_name_token(value: object) -> str:
    """Forme sûre pour un nom du jeton de quantification détecté."""
    token = _sniff_quantization_token(value)
    return normalize_model_token(token) if token else ""


def _recorded_name_of(source: object) -> str:
    """Nom enregistré : la surcharge gagne toujours sur le nom servi."""
    if isinstance(source, str):
        return source.strip()
    overwrite = _text_of(_field_of(source, "overwrite_served_model_name"))
    if overwrite:
        return overwrite
    served = _text_of(_field_of(source, "served_model_name"))
    if served:
        return served
    identity = _text_of(_field_of(source, "model_identity"))
    return identity


def _field_of(source: object, name: str) -> object:
    """Lit un champ d'un mapping ou d'un objet sans dépendre de son type."""
    if isinstance(source, Mapping):
        return source.get(name)
    dump = getattr(source, "model_dump", None)
    if callable(dump):
        dumped = dump()
        if isinstance(dumped, Mapping) and name in dumped:
            return dumped[name]
    return getattr(source, name, None)


def weights_path_of(source: object) -> str:
    """Chemin de l'artefact de poids, avec repli sur ``extra_args.model_source``."""
    if isinstance(source, str):
        return source.strip()
    direct = _text_of(_field_of(source, "model"))
    if direct:
        return direct
    for name in ("weights_path", "weights", "model_source", "source"):
        candidate = _text_of(_field_of(source, name))
        if candidate:
            return candidate
    extra_args = _extra_args_map(_field_of(source, "extra_args"))
    for name in ("model_source", "model", "weights_path", "source"):
        candidate = _text_of(extra_args.get(name))
        if candidate:
            return candidate
    return ""


def recorded_model_name(
    source: object | None = None,
    *,
    served_model_name: str | None = None,
    overwrite_served_model_name: str | None = None,
) -> str:
    """Nom enregistré d'une expérience ; la surcharge gagne sur le nom servi."""
    overwrite = _text_of(overwrite_served_model_name)
    if overwrite:
        return overwrite
    served = _text_of(served_model_name)
    if served:
        return served
    if source is None:
        return ""
    return _recorded_name_of(source)


def _weights_basename(value: str) -> str:
    """Dernier segment d'un chemin ou identifiant Hugging Face."""
    text = value.strip().rstrip("/\\")
    if not text:
        return ""
    if "--" in text:
        text = text.rsplit("--", 1)[-1]
    text = re.split(r"[\\/]", text)[-1]
    return text


def _canonical_from_parts(
    name: str,
    weights_path: str,
    quantization: str = "",
    model_source: str = "",
) -> str:
    """Assemble un slug canonique à partir d'un nom, d'un chemin et d'un jeton."""
    path = weights_path.strip()
    raw_name = name.strip()
    if "--" in raw_name or "/" in raw_name or "\\" in raw_name:
        raw_name = _weights_basename(raw_name)
    base = normalize_model_token(raw_name)
    if not base:
        base = normalize_model_token(_weights_basename(path))
    base = _strip_org_prefix(base, path)
    base = _strip_known_knobs(base)
    token = (
        quant_name_token(quantization)
        or _sniff_quantization_token(path)
        or _sniff_quantization_token(model_source)
    )
    if token:
        existing = _quant_suffix_of(base)
        if existing and existing != token:
            base = _strip_quant_suffix(base)
        if not _quant_suffix_of(base):
            base = f"{base}-{token}" if base else token
    base = normalize_model_token(base)
    if not base:
        base = "model"
    if re.fullmatch(SERVED_MODEL_NAME_PATTERN, base) is None:
        base = normalize_model_token(base) or "model"
    if re.fullmatch(SERVED_MODEL_NAME_PATTERN, base) is None:
        base = "model"
    return base


def canonical_model_name(
    model: object | None = None,
    weights_path: str | None = None,
    model_source: str | None = None,
    quantization: str | None = None,
    *,
    served_model_name: str | None = None,
    overwrite_served_model_name: str | None = None,
) -> str:
    """Slug canonique de l'artefact de poids.

    ``model`` peut être un nom enregistré, un mapping ou un objet de métadonnées.
    Les sources de quantification sont lues sur le chemin, la source et
    l'argument de quantification ; jamais sur le nom.
    """
    if model is None:
        model = overwrite_served_model_name or served_model_name
    if isinstance(model, str):
        name = model
        path = (weights_path or "").strip()
        source = (model_source or "").strip()
        quant = (quantization or "").strip()
    else:
        name = _recorded_name_of(model) if model is not None else ""
        path = (
            (weights_path or weights_path_of(model)).strip()
            if model is not None
            else (weights_path or "").strip()
        )
        flat = _flatten_system_config(model) if model is not None else {}
        source = (model_source or _first_text(flat, ("model_source", "source"))).strip()
        quant = (
            quantization or _first_text(flat, ("quantization", "weights_quantization", "quant"))
        ).strip()
    if not path and source:
        path = source
    return _canonical_from_parts(name, path, quant, source)


def base_model_of(name: object) -> str:
    """Nom de base, sans suffixe de quantification ni réglage d'exécution."""
    if isinstance(name, str):
        raw_name = name
    else:
        raw_name = _recorded_name_of(name)
    if "--" in raw_name or "/" in raw_name or "\\" in raw_name:
        raw_name = _weights_basename(raw_name)
    normalized = normalize_model_token(raw_name)
    if not normalized:
        return ""
    normalized = _strip_known_knobs(normalized)
    return _strip_quant_suffix(normalized)


def weights_family_of(weights: object) -> str:
    """Famille de poids extraite d'un chemin ou d'un nom, sans quantification."""
    if isinstance(weights, str):
        path = weights
    else:
        path = weights_path_of(weights)
    basename = _weights_basename(path)
    if not basename:
        return ""
    normalized = normalize_model_token(basename)
    normalized = _strip_org_prefix(normalized, path)
    normalized = _strip_known_knobs(normalized)
    return _strip_quant_suffix(normalized)


def weights_precision_of(weights: object) -> str:
    """Jeton de précision/quantification reniflé dans le chemin ou la source."""
    if isinstance(weights, str):
        sources = [weights]
    else:
        flat = _flatten_system_config(weights)
        sources = [
            _first_text(flat, ("weights_quantization",)),
            _first_text(flat, ("quantization", "quant")),
            weights_path_of(weights),
        ]
    for source in sources:
        token = _sniff_quantization_token(source)
        if token:
            return token
    return ""


def quant_name_reasons(
    model_name: object,
    weights_path: str | None = None,
    model_source: str | None = None,
    quantization: str | None = None,
) -> list[str]:
    """Raisons pour lesquelles le nom ne reflète pas la quantification des poids."""
    if isinstance(model_name, str):
        name = model_name
        path = (weights_path or "").strip()
        source = (model_source or "").strip()
        quant = (quantization or "").strip()
    else:
        name = _recorded_name_of(model_name)
        path = (weights_path or weights_path_of(model_name)).strip()
        flat = _flatten_system_config(model_name)
        source = (model_source or _first_text(flat, ("model_source", "source"))).strip()
        quant = (
            quantization or _first_text(flat, ("quantization", "weights_quantization", "quant"))
        ).strip()
    token = (
        _sniff_quantization_token(quant)
        or _sniff_quantization_token(path)
        or _sniff_quantization_token(source)
    )
    if not token:
        return []
    expected = normalize_model_token(token)
    normalized = _strip_org_prefix(normalize_model_token(name), path)
    if normalized == expected or normalized.endswith(f"-{expected}"):
        return []
    actual = _quant_suffix_of(normalized)
    if actual:
        return [f"le nom porte la quantification '{actual}' au lieu de '{expected}'"]
    return [f"le suffixe de quantification '{expected}' est absent du nom"]


def _invalid_reason(reason: str, segment: str) -> str:
    """Formate une raison de nom invalide en conservant le segment fautif."""
    return f"{reason} : {segment}"


def invalid_name_reasons(model_name: object) -> list[str]:
    """Raisons pour lesquelles un nom contient un réglage, un tag ou un marqueur."""
    name = _recorded_name_of(model_name) if not isinstance(model_name, str) else model_name
    normalized = normalize_model_token(name)
    if not normalized:
        return ["nom vide"]
    segments = _segments(normalized)
    reasons: list[str] = []
    seen: set[str] = set()
    seen_segments: set[str] = set()

    def add(reason: str, segment: str) -> None:
        if segment in seen_segments:
            return
        seen_segments.add(segment)
        text = _invalid_reason(reason, segment)
        if text not in seen:
            seen.add(text)
            reasons.append(text)

    for segment in segments:
        if segment in KNOB_TEXT_TOKENS:
            add("segment de configuration interdit", segment)
        if segment in _VALUE_FREE_MARKERS:
            add("marqueur sans valeur", segment)
        if _ENGINE_BUILD_TAG_PATTERN.fullmatch(segment):
            add("tag moteur interdit", segment)
        if _HARDWARE_TAG_PATTERN.fullmatch(segment):
            add("tag matériel interdit", segment)
        if _CONFIG_SEGMENT_PATTERN.fullmatch(segment) and segment not in KNOB_TEXT_TOKENS:
            add("réglage d'exécution interdit", segment)

    for pattern in KNOB_PATTERN_TOKENS:
        for match in re.finditer(pattern, f"-{normalized}"):
            segment = match.group(0).lstrip("-")
            if pattern == r"-v\d+" and len(segment) - 1 < 3:
                continue
            add("motif de configuration interdit", segment)

    return reasons


def _canonical_value(value: object) -> object:
    """Valeur JSON stable pour l'identité résiduelle."""
    if isinstance(value, Mapping):
        return {str(key): _canonical_value(item) for key, item in sorted(value.items(), key=str)}
    if isinstance(value, (list, tuple)):
        return [_canonical_value(item) for item in value]
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    return _text_of(value)


def _extra_args_map(value: object) -> dict[str, object]:
    """Vue dictionnaire stable de ``extra_args``, quel que soit son emballage."""
    if isinstance(value, Mapping):
        return {_normalize_arg_key(str(key)): item for key, item in value.items()}
    if isinstance(value, str):
        return _parse_arg_string(value)
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes, bytearray)):
        return _parse_arg_list(value)
    mapped = _mapping_of(value)
    if mapped:
        return {_normalize_arg_key(str(key)): item for key, item in mapped.items()}
    return {}


def _residual_extra_args(raw: Mapping[str, Any]) -> dict[str, object]:
    """Arguments imbriqués non consommés par les axes ni par RuntimeConfig."""
    shadowed = {
        _normalize_arg_key(str(key))
        for key, value in raw.items()
        if str(key) != "extra_args" and value is not None
    }
    extra = _extra_args_map(raw.get("extra_args"))
    return {
        key: _canonical_value(value)
        for key, value in sorted(extra.items())
        if key not in _RESIDUAL_CONTENT_EXCLUDED and key not in shadowed
    }


def residual_identity_fields(system_config: object | None = None) -> tuple[str, ...]:
    """Champs qui déterminent la comparabilité sans faire partie des sept axes.

    Sans argument, renvoie la liste connue. Avec un ``system_config``, renvoie
    les champs réellement présents qui ne sont consommés ni par les axes ni par
    :class:`RuntimeConfig`.
    """
    if system_config is None:
        return _KNOWN_RESIDUAL_FIELDS
    raw = _mapping_of(system_config)
    flat = _flatten_system_config(system_config)
    extra_keys = set(_extra_args_map(raw.get("extra_args")))
    raw_keys = {
        _normalize_arg_key(str(key))
        for key, value in raw.items()
        if str(key) != "extra_args" and value is not None
    }
    excluded = _residual_field_excluded(flat)
    keys = {
        key
        for key in flat
        if key not in excluded
        and not key.startswith("_")
        and flat[key] is not None
        and not (key in extra_keys and key not in raw_keys)
    }
    if _residual_extra_args(raw):
        keys.add("extra_args")
    return tuple(sorted(keys))


def residual_identity_of(system_config: object) -> dict[str, object]:
    """Vue canonique et stable des champs résiduels d'une expérience."""
    raw = _mapping_of(system_config)
    flat = _flatten_system_config(system_config)
    extra = _residual_extra_args(raw)
    identity: dict[str, object] = {}
    for field in residual_identity_fields(system_config):
        if field == "extra_args":
            identity[field] = extra
        elif field in flat:
            identity[field] = _canonical_value(flat[field])
    return identity


def residual_identity_key(system_config: object) -> str:
    """Clé stable de l'identité résiduelle, pour les contrôles de collision."""
    return _sha16(residual_identity_of(system_config))
