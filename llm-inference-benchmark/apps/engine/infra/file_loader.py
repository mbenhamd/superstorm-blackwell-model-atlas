"""Chargement des YAML de configuration GuideLLM et des métadonnées système.

Le chargeur ne lit que les arbres ``spec`` de GuideLLM 0.8.1 : il injecte la
cible et le nom de modèle enregistrés, le chemin ou la forme du dataset, les
overrides du workload et les réglages statiques. Les objets produits sont des
:class:`guidellm.benchmark.BenchmarkScenario` validés, jamais des dictionnaires
partiellement résolus.
"""

from __future__ import annotations

import copy
import json
import re
from collections.abc import Mapping
from pathlib import Path
from typing import Any, cast, overload
from urllib.parse import urlsplit

import yaml
from guidellm.benchmark import BenchmarkScenario
from guidellm.schemas import GenerationRequestArguments
from guidellm.schemas.benchmark.transient import TransientPhaseConfig

from apps.engine.constants import BENCHMARK_CONFIG_PATH, PROJECT_ROOT, TOKENIZERS_PATH
from apps.engine.domains.benchmarks.deployments import read_and_parse_deployment_file
from apps.engine.models.dataset import Dataset
from apps.engine.models.metadata import SystemMetadata

__all__ = [
    "DEFAULT_GUIDELLM_TOKENIZER_NAME",
    "DEFAULT_GUIDELLM_TOKENIZER_PATH",
    "format_json_file",
    "generate_system_metadata_from_deployment_file",
    "guidellm_output_directory",
    "load_guidellm_configuration_from_yml",
    "load_guidellm_rate_grid",
    "load_system_metadata_from_yml",
    "pin_guidellm_tokenizer",
    "portable_guidellm_tokenizer",
    "resolve_guidellm_tokenizer_path",
    "set_guidellm_output_directory",
    "write_system_metadata_to_file",
]

DEFAULT_GUIDELLM_OUTPUT_DIRECTORY = Path("guidellm_output")
GUIDELLM_SETTINGS_FILE_NAME = "guidellm_settings.yml"
DEFAULT_GUIDELLM_TOKENIZER_NAME = "cl100k_base"
DEFAULT_GUIDELLM_TOKENIZER_PATH = TOKENIZERS_PATH / DEFAULT_GUIDELLM_TOKENIZER_NAME

_REQUIRED_TOKENIZER_FILES: tuple[str, ...] = ("tokenizer.json", "tokenizer_config.json")
_HUGGINGFACE_TOKENIZER_KINDS: frozenset[str] = frozenset({"huggingface_auto", "hf_auto"})
_WINDOWS_DRIVE_RE = re.compile(r"^[A-Za-z]:[\\/]")
_URL_SCHEME_RE = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*://")

_output_directory: Path = DEFAULT_GUIDELLM_OUTPUT_DIRECTORY


def format_json_file(
    source: str | Path | Any,
    output_path: str | Path | None = None,
    *,
    indent: int = 2,
) -> Any:
    """Lit un JSON, le réécrit proprement s'il y a une destination, et le renvoie.

    L'appel ``format_json_file(path)`` renvoie la structure décodée ; avec une
    destination, le fichier est écrit en JSON UTF-8 trié et indenté. Un mapping
    ou une liste passée directement est sérialisé de la même façon.
    """
    if isinstance(source, (str, Path)):
        payload = json.loads(Path(source).read_text(encoding="utf-8"))
    else:
        payload = source

    if output_path is not None:
        destination = Path(output_path)
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_text(
            json.dumps(payload, indent=indent, ensure_ascii=False, sort_keys=True) + "\n",
            encoding="utf-8",
        )
    return payload


def load_system_metadata_from_yml(
    path: str | Path,
    **overrides: Any,
) -> SystemMetadata:
    """Charge une identité système depuis un YAML et applique les surcharges."""
    metadata_path = Path(path)
    try:
        raw = yaml.safe_load(metadata_path.read_text(encoding="utf-8"))
    except yaml.YAMLError as exc:
        raise ValueError(f"métadonnées YAML illisibles : {metadata_path}") from exc
    if raw is None:
        raw = {}
    if not isinstance(raw, dict):
        raise ValueError(f"métadonnées YAML invalides : {metadata_path}")

    payload = dict(raw)
    payload.update(overrides)
    return SystemMetadata.model_validate(payload)


def load_guidellm_rate_grid(path: str | Path) -> list[int]:
    """Lit la grille de débit ``spec.profile.streams`` du fichier GuideLLM."""
    settings_path = Path(path)
    if settings_path.is_dir():
        settings_path = settings_path / GUIDELLM_SETTINGS_FILE_NAME
    try:
        raw = yaml.safe_load(settings_path.read_text(encoding="utf-8"))
    except yaml.YAMLError as exc:
        raise ValueError(f"configuration GuideLLM illisible : {settings_path}") from exc
    if not isinstance(raw, dict):
        raise ValueError(f"configuration GuideLLM invalide : {settings_path}")

    spec = raw.get("spec", raw)
    if not isinstance(spec, dict):
        raise ValueError(f"configuration GuideLLM sans arbre spec : {settings_path}")
    profile = spec.get("profile")
    if not isinstance(profile, dict) or "streams" not in profile:
        raise ValueError(f"configuration GuideLLM sans spec.profile.streams : {settings_path}")

    streams = profile["streams"]
    if isinstance(streams, int):
        return list(range(1, streams + 1))
    if not isinstance(streams, list):
        raise ValueError(f"spec.profile.streams doit être une liste : {settings_path}")
    return [int(value) for value in streams]


def _spec_tree_of(raw: object, settings_path: Path) -> dict[str, Any]:
    """Renvoie une copie mutable de l'arbre spec d'un fichier GuideLLM."""
    if not isinstance(raw, dict):
        raise ValueError(f"configuration GuideLLM invalide : {settings_path}")
    spec = raw.get("spec", raw)
    if not isinstance(spec, dict):
        raise ValueError(f"configuration GuideLLM sans arbre spec : {settings_path}")
    return copy.deepcopy(spec)


def _load_guidellm_spec(settings_path: str | Path) -> dict[str, Any]:
    """Lit le YAML GuideLLM et renvoie son arbre ``spec`` détaché."""
    path = Path(settings_path)
    if path.is_dir():
        path = path / GUIDELLM_SETTINGS_FILE_NAME
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    except yaml.YAMLError as exc:
        raise ValueError(f"configuration GuideLLM illisible : {path}") from exc
    return _spec_tree_of(raw, path)


def _inject_backend_system_settings(
    spec: dict[str, Any],
    system_metadata: SystemMetadata | None,
    *,
    request_format: str | None = None,
) -> None:
    """Injecte cible, modèle enregistré et format de requête dans le backend."""
    backend = spec.setdefault("backend", {})
    if not isinstance(backend, dict):
        raise ValueError("spec.backend doit être un mapping")
    if system_metadata is not None:
        if system_metadata.target:
            backend["target"] = system_metadata.target
        model_name = system_metadata.request_model_name
        if model_name:
            backend["model"] = model_name
    if request_format == "completion":
        backend["request_format"] = "/v1/completions"
    elif request_format == "chat":
        backend["request_format"] = "/v1/chat/completions"


def _normalize_transient_phase_value(value: Any) -> Any:
    """Désactive vraiment une phase à 0 dans GuideLLM 0.8.1.

    GuideLLM convertit un flottant ``0.0`` en ``TransientPhaseConfig(percent=0.0)``,
    ce qui calcule ``phase_requests = 0`` (non ``None``) sur un niveau borné par
    ``max_requests`` et déclenche une frontière de warmup/cooldown qui écarte des
    requêtes mesurées. Passer ``None`` (``percent=None, value=None``) désactive
    réellement la phase. Un mapping portant des clés inconnues (hors
    ``percent``/``value``/``mode``) échoue bruyamment au lieu d'être ignoré.
    """
    if isinstance(value, (int, float)) and not isinstance(value, bool) and value == 0:
        return None
    if isinstance(value, Mapping):
        unknown = sorted(set(value.keys()) - {"percent", "value", "mode"})
        if unknown:
            raise ValueError(
                f"clés warmup/cooldown inconnues : {', '.join(str(k) for k in unknown)}"
            )
        percent = value.get("percent")
        raw_val = value.get("value")
        percent_zero = percent is None or (
            isinstance(percent, (int, float)) and not isinstance(percent, bool) and percent == 0
        )
        val_zero = raw_val is None or (
            isinstance(raw_val, (int, float)) and not isinstance(raw_val, bool) and raw_val == 0
        )
        if percent_zero and val_zero:
            return None
    return value


def _apply_guidellm_overrides(
    configuration: BenchmarkScenario | dict[str, Any],
    dataset: Dataset | None,
    *,
    random_seed: int | None = None,
) -> BenchmarkScenario | dict[str, Any]:
    """Applique les overrides du workload dans l'arbre ``spec`` fourni.

    La fonction accepte soit l'arbre brut (dict ``spec``), soit un
    :class:`BenchmarkScenario` déjà validé, et renvoie le même type. Les
    overrides restent strictement limités aux sept champs de 007.
    """
    if dataset is None or dataset.guidellm_overrides is None:
        return configuration

    overrides = dataset.guidellm_overrides
    if isinstance(configuration, dict):
        _apply_overrides_to_spec(configuration, dataset, overrides, random_seed)
        return configuration

    spec = configuration.spec
    if overrides.max_seconds is not None:
        spec.constraints = _replace_max_duration(spec.constraints, overrides.max_seconds)
    if overrides.warmup is not None:
        cast(Any, spec.profile).warmup = TransientPhaseConfig.create_from_value(
            _normalize_transient_phase_value(overrides.warmup)
        )
    if overrides.cooldown is not None:
        cast(Any, spec.profile).cooldown = TransientPhaseConfig.create_from_value(
            _normalize_transient_phase_value(overrides.cooldown)
        )
    if overrides.sample_requests is not None:
        spec.data_loader.samples = _samples_for(dataset, overrides.sample_requests)
    if overrides.max_tokens is not None:
        cast(Any, spec.backend).max_tokens = overrides.max_tokens
    if overrides.extras:
        cast(Any, spec.backend).extras = GenerationRequestArguments(body=dict(overrides.extras))
    if random_seed is not None:
        spec.seed = _static_seed(random_seed)
    return configuration


def _apply_overrides_to_spec(
    spec: dict[str, Any],
    dataset: Dataset,
    overrides: Any,
    random_seed: int | None,
) -> None:
    """Variante dict de :func:`_apply_guidellm_overrides`."""
    if overrides.max_seconds is not None:
        spec["constraints"] = _replace_max_duration_raw(
            spec.get("constraints", []), overrides.max_seconds
        )
    profile = spec.setdefault("profile", {})
    if isinstance(profile, dict):
        if overrides.warmup is not None:
            profile["warmup"] = _normalize_transient_phase_value(overrides.warmup)
        if overrides.cooldown is not None:
            profile["cooldown"] = _normalize_transient_phase_value(overrides.cooldown)
    if overrides.sample_requests is not None:
        loader = spec.setdefault("data_loader", {})
        if isinstance(loader, dict):
            loader["samples"] = _samples_for(dataset, overrides.sample_requests)
    backend = spec.setdefault("backend", {})
    if isinstance(backend, dict):
        if overrides.max_tokens is not None:
            backend["max_tokens"] = overrides.max_tokens
        if overrides.extras:
            backend["extras"] = {"body": dict(overrides.extras)}
    if random_seed is not None:
        spec["seed"] = {"kind": "static", "value": random_seed}


def _replace_max_duration(constraints: Any, seconds: float) -> Any:
    """Remplace toute contrainte ``max_duration`` par le budget demandé."""
    from guidellm.schemas.scheduler.constraints.request import MaxDurationConstraintArgs

    kept = [
        constraint
        for constraint in constraints
        if getattr(constraint, "kind", "") != "max_duration"
    ]
    kept.append(MaxDurationConstraintArgs(kind="max_duration", seconds=seconds))
    return kept


def _replace_max_duration_raw(constraints: Any, seconds: float) -> list[dict[str, Any]]:
    """Variante dict de :func:`_replace_max_duration`."""
    kept = [
        dict(constraint)
        for constraint in constraints
        if not (isinstance(constraint, dict) and constraint.get("kind") == "max_duration")
    ]
    kept.append({"kind": "max_duration", "seconds": seconds})
    return kept


def _samples_for(dataset: Dataset, sample_requests: int) -> int:
    """Convertit un budget de requêtes en nombre de conversations GuideLLM."""
    turns = _turns_of(dataset)
    if turns > 1 and sample_requests % turns == 0:
        return sample_requests // turns
    return sample_requests


def _turns_of(dataset: Dataset) -> int:
    """Nombre de tours d'une conversation, quelle que soit la forme du dataset."""
    if dataset.dataset_config is not None:
        return dataset.dataset_config.turns
    if dataset.file_dataset is not None:
        return dataset.file_dataset.turns
    return 1


def _static_seed(value: int) -> Any:
    """Construit une graine statique GuideLLM."""
    from guidellm.schemas.benchmark.random import StaticRandomArgs

    return StaticRandomArgs(kind="static", value=int(value))


def _inject_dataset_data(
    spec: dict[str, Any],
    dataset: Dataset | None,
    dataset_path: str | Path | None,
) -> None:
    """Injecte la source de données (fichier ou synthétique) dans le spec."""
    if dataset is None:
        if dataset_path is not None:
            spec["data"] = [{"kind": "json_file", "path": str(dataset_path)}]
        return

    if dataset.dataset_config is not None:
        config = dataset.dataset_config
        payload: dict[str, Any] = {
            "kind": "synthetic_text",
            "prompt_tokens": config.prompt_tokens,
            "output_tokens": config.output_tokens,
            "turns": config.turns,
        }
        for field in (
            "prompt_tokens_stdev",
            "prompt_tokens_min",
            "prompt_tokens_max",
            "output_tokens_stdev",
            "output_tokens_min",
            "output_tokens_max",
        ):
            value = getattr(config, field)
            if value is not None:
                payload[field] = value
        if config.prefix_buckets:
            payload["prefix_buckets"] = [
                bucket.model_dump(mode="json") for bucket in config.prefix_buckets
            ]
        spec["data"] = [payload]
        return

    if dataset.file_dataset is not None:
        if dataset_path is None:
            raise ValueError("un dataset fichier exige le chemin du fichier construit")
        spec["data"] = [{"kind": "json_file", "path": str(dataset_path)}]


def _is_explicit_local_path(text: str) -> bool:
    """Reconnaît une référence manifestement locale (chemin absolu, relatif ou dépôt)."""
    lowered = text.lower()
    return (
        text.startswith(("/", "./", "../", "~", "\\"))
        or lowered.startswith("file:")
        or "\\" in text
        or bool(_WINDOWS_DRIVE_RE.match(text))
        or text == "tokenizers"
        or text.startswith("tokenizers/")
    )


def _safe_local_basename(raw_path: str) -> str:
    """Extrait le dernier segment non sensible d'un chemin POSIX ou Windows."""
    parts = [part for part in re.split(r"[/\\]+", raw_path.strip()) if part]
    if not parts:
        return "unknown"
    candidate = parts[-1]
    if (
        candidate in {".", ".."}
        or candidate.startswith("~")
        or bool(re.fullmatch(r"[A-Za-z]:", candidate))
    ):
        return "unknown"
    return candidate


def _safe_expanduser(path: Path) -> Path:
    """Développe ``~`` sans lever si l'utilisateur ``~inconnu`` n'existe pas."""
    try:
        return path.expanduser()
    except RuntimeError:
        return path


def _resolve_local_candidate(candidate: Path, *, raw_text: str = "") -> Path:
    """Résout un chemin local, avec repli sur ``PROJECT_ROOT`` pour les chemins relatifs."""
    expanded = _safe_expanduser(candidate)
    if expanded.is_absolute() or expanded.exists():
        return expanded
    repo_candidate = PROJECT_ROOT / expanded
    if repo_candidate.exists() or raw_text == "tokenizers" or raw_text.startswith("tokenizers/"):
        return repo_candidate
    return expanded


def _validate_local_tokenizer_dir(directory: Path) -> Path:
    """Vérifie qu'un répertoire de tokenizer local contient ses fichiers requis."""
    if not directory.exists():
        raise FileNotFoundError(f"tokenizer GuideLLM introuvable : {directory}")
    if not directory.is_dir():
        raise ValueError(
            "spec.tokenizer.model doit pointer vers un répertoire de tokenizer "
            f"contenant tokenizer.json : {directory}"
        )
    missing = [name for name in _REQUIRED_TOKENIZER_FILES if not (directory / name).is_file()]
    if missing:
        raise FileNotFoundError(
            f"fichiers tokenizer GuideLLM absents dans {directory} : {', '.join(missing)}"
        )
    return directory.resolve()


def resolve_guidellm_tokenizer_path(
    configured_model: object = None,
    *,
    default_path: str | Path | None = None,
) -> tuple[str, bool]:
    """Résout le tokenizer GuideLLM et échoue bruyamment s'il manque localement.

    Sans ``spec.tokenizer.model`` déclaré, épingle le répertoire vendu avec le
    dépôt (``tokenizers/cl100k_base``) afin que l'exécution hors ligne ne tente
    aucun téléchargement et ne retombe pas silencieusement sur le nom servi.
    Renvoie ``(identifiant_résolu, est_local)``.
    """
    if configured_model is None or (
        isinstance(configured_model, str) and not configured_model.strip()
    ):
        raw_default = default_path if default_path is not None else DEFAULT_GUIDELLM_TOKENIZER_PATH
        target = _resolve_local_candidate(Path(raw_default), raw_text=str(raw_default))
        return str(_validate_local_tokenizer_dir(target)), True

    if isinstance(configured_model, Path):
        target = _resolve_local_candidate(configured_model, raw_text=str(configured_model))
        return str(_validate_local_tokenizer_dir(target)), True

    if not isinstance(configured_model, str):
        raise ValueError(
            f"spec.tokenizer.model doit être une chaîne, reçu {type(configured_model).__name__}"
        )

    stripped = configured_model.strip()
    if stripped.lower().startswith("file:"):
        raise ValueError(f"spec.tokenizer.model ne doit pas être une URI file: : {stripped!r}")

    explicit_local = _is_explicit_local_path(stripped)
    candidate = _safe_expanduser(Path(stripped))
    if not explicit_local:
        if candidate.exists():
            return str(_validate_local_tokenizer_dir(candidate)), True
        repo_candidate = PROJECT_ROOT / candidate
        if repo_candidate.exists():
            return str(_validate_local_tokenizer_dir(repo_candidate)), True
        return stripped, False

    target = _resolve_local_candidate(candidate, raw_text=stripped)
    return str(_validate_local_tokenizer_dir(target)), True


def _extract_raw_tokenizer_model(value: object, *, in_tokenizer: bool = False) -> str | None:
    """Extrait ``tokenizer.model`` d'un scénario, rapport, mapping ou chemin.

    Ne lit jamais un champ ``model`` hors d'un bloc ``tokenizer`` afin de ne
    pas confondre le modèle servi (``config.model`` ou ``backend.model``) avec
    le tokenizer GuideLLM.
    """
    if value is None:
        return None
    if isinstance(value, Path):
        return str(value)
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    if isinstance(value, Mapping):
        if in_tokenizer:
            return _extract_raw_tokenizer_model(value.get("model"), in_tokenizer=True)
        if "tokenizer" in value:
            extracted = _extract_raw_tokenizer_model(value.get("tokenizer"), in_tokenizer=True)
            if extracted is not None:
                return extracted
        for key in ("spec", "config"):
            if key in value:
                extracted = _extract_raw_tokenizer_model(value.get(key), in_tokenizer=False)
                if extracted is not None:
                    return extracted
        return None
    if in_tokenizer:
        return _extract_raw_tokenizer_model(getattr(value, "model", None), in_tokenizer=True)
    tokenizer = getattr(value, "tokenizer", None)
    if tokenizer is not None and tokenizer is not value:
        extracted = _extract_raw_tokenizer_model(tokenizer, in_tokenizer=True)
        if extracted is not None:
            return extracted
    for attr in ("spec", "config"):
        nested = getattr(value, attr, None)
        if nested is not None and nested is not value:
            extracted = _extract_raw_tokenizer_model(nested, in_tokenizer=False)
            if extracted is not None:
                return extracted
    return None


def portable_guidellm_tokenizer(value: object) -> str | None:
    """Identifiant portable du tokenizer GuideLLM, sans chemin absolu hôte.

    Un chemin sous la racine du dépôt est enregistré en relatif POSIX
    (``tokenizers/cl100k_base``) ; un chemin local extérieur ou une URL est
    réduit à ``local:<nom>`` (sans hôte, identifiants ni requête) afin de ne
    jamais exposer de cible machine en base ni dans un bundle de backfill. Un
    identifiant Hugging Face reste inchangé.
    """
    raw = _extract_raw_tokenizer_model(value)
    if not raw:
        return None
    if _URL_SCHEME_RE.match(raw) or raw.lower().startswith("file:"):
        parsed_path = urlsplit(raw).path
        return f"local:{_safe_local_basename(parsed_path)}"

    repo_root = PROJECT_ROOT.resolve()
    explicit_local = _is_explicit_local_path(raw)
    candidate = _safe_expanduser(Path(raw))
    if explicit_local or candidate.exists() or (PROJECT_ROOT / candidate).exists():
        if candidate.is_absolute():
            resolved = candidate.resolve()
        elif candidate.exists():
            resolved = candidate.resolve()
        elif (PROJECT_ROOT / candidate).exists():
            resolved = (PROJECT_ROOT / candidate).resolve()
        else:
            resolved = candidate
        try:
            relative = resolved.relative_to(repo_root).as_posix()
        except ValueError:
            return f"local:{_safe_local_basename(raw)}"
        if relative and relative != ".":
            return relative
        return f"local:{_safe_local_basename(str(repo_root))}"
    return raw


def _inject_tokenizer_settings(spec: dict[str, Any]) -> None:
    """Épingle le tokenizer GuideLLM dans le spec avant validation."""
    raw_tokenizer = spec.get("tokenizer")
    if raw_tokenizer is None:
        tokenizer: dict[str, Any] = {"kind": "huggingface_auto"}
        spec["tokenizer"] = tokenizer
    elif isinstance(raw_tokenizer, dict):
        tokenizer = raw_tokenizer
        tokenizer.setdefault("kind", "huggingface_auto")
    else:
        raise ValueError("spec.tokenizer doit être un mapping")

    resolved, is_local = resolve_guidellm_tokenizer_path(tokenizer.get("model"))
    tokenizer["model"] = resolved
    kind = str(tokenizer.get("kind") or "huggingface_auto")
    if is_local and kind in _HUGGINGFACE_TOKENIZER_KINDS:
        raw_kwargs = tokenizer.get("load_kwargs")
        if raw_kwargs is None:
            load_kwargs: dict[str, Any] = {}
        elif isinstance(raw_kwargs, dict):
            load_kwargs = dict(raw_kwargs)
        else:
            raise ValueError("spec.tokenizer.load_kwargs doit être un mapping")
        load_kwargs.setdefault("local_files_only", True)
        tokenizer["load_kwargs"] = load_kwargs


def pin_guidellm_tokenizer(configuration: BenchmarkScenario) -> str:
    """Garantit qu'un scénario GuideLLM a un tokenizer épinglé avant exécution.

    Couvre ``spec.tokenizer`` et les surcharges par sous-benchmark dans
    ``benchmarks`` afin qu'aucune exécution ne parte avec ``model=None``.
    Renvoie l'identifiant portable du tokenizer principal.
    """
    spec = getattr(configuration, "spec", None)
    tokenizer = getattr(spec, "tokenizer", None)
    if tokenizer is None:
        raise ValueError("configuration GuideLLM sans bloc spec.tokenizer")

    spec_kind = str(getattr(tokenizer, "kind", None) or "huggingface_auto")
    resolved, is_local = resolve_guidellm_tokenizer_path(getattr(tokenizer, "model", None))
    tokenizer.model = resolved
    spec_local_files_only = False
    if is_local and spec_kind in _HUGGINGFACE_TOKENIZER_KINDS:
        load_kwargs = getattr(tokenizer, "load_kwargs", None)
        if load_kwargs is None:
            tokenizer.load_kwargs = {"local_files_only": True}
            spec_local_files_only = True
        elif isinstance(load_kwargs, dict):
            load_kwargs.setdefault("local_files_only", True)
            spec_local_files_only = bool(load_kwargs.get("local_files_only"))

    for override in getattr(configuration, "benchmarks", None) or ():
        if not isinstance(override, dict):
            continue
        if "tokenizer.model" in override:
            override_model, override_local = resolve_guidellm_tokenizer_path(
                override["tokenizer.model"]
            )
            override["tokenizer.model"] = override_model
            override_kind = str(override.get("tokenizer.kind") or spec_kind)
            if override_kind in _HUGGINGFACE_TOKENIZER_KINDS:
                spec_kwargs = getattr(tokenizer, "load_kwargs", None)
                base_kwargs = dict(spec_kwargs) if isinstance(spec_kwargs, dict) else {}
                if override_local and "tokenizer.load_kwargs.local_files_only" not in override:
                    if "tokenizer.load_kwargs" in override:
                        raw_kwargs = override["tokenizer.load_kwargs"]
                        if raw_kwargs is None:
                            override["tokenizer.load_kwargs"] = {
                                **base_kwargs,
                                "local_files_only": True,
                            }
                        elif isinstance(raw_kwargs, dict):
                            raw_kwargs.setdefault("local_files_only", True)
                    else:
                        override["tokenizer.load_kwargs"] = {
                            **base_kwargs,
                            "local_files_only": True,
                        }
                elif (
                    not override_local
                    and spec_local_files_only
                    and "tokenizer.load_kwargs.local_files_only" not in override
                ):
                    raw_kwargs = override.get("tokenizer.load_kwargs")
                    if isinstance(raw_kwargs, dict):
                        raw_kwargs.setdefault("local_files_only", False)
                    elif "tokenizer.load_kwargs" not in override:
                        override["tokenizer.load_kwargs"] = {
                            **base_kwargs,
                            "local_files_only": False,
                        }
        if "tokenizer" in override:
            nested = override["tokenizer"]
            if nested is None:
                default_model, default_local = resolve_guidellm_tokenizer_path(None)
                pinned: dict[str, Any] = {"kind": spec_kind, "model": default_model}
                if default_local and spec_kind in _HUGGINGFACE_TOKENIZER_KINDS:
                    pinned["load_kwargs"] = {"local_files_only": True}
                override["tokenizer"] = pinned
            elif isinstance(nested, dict):
                override_model, override_local = resolve_guidellm_tokenizer_path(
                    nested.get("model")
                )
                nested["model"] = override_model
                kind = str(nested.get("kind") or spec_kind)
                if kind in _HUGGINGFACE_TOKENIZER_KINDS:
                    if override_local:
                        nested_kwargs = nested.get("load_kwargs")
                        if nested_kwargs is None:
                            nested["load_kwargs"] = {"local_files_only": True}
                        elif isinstance(nested_kwargs, dict):
                            nested_kwargs.setdefault("local_files_only", True)
                    elif spec_local_files_only:
                        nested_kwargs = nested.get("load_kwargs")
                        if nested_kwargs is None:
                            nested["load_kwargs"] = {"local_files_only": False}
                        elif isinstance(nested_kwargs, dict):
                            nested_kwargs.setdefault("local_files_only", False)
            elif hasattr(nested, "model"):
                override_model, override_local = resolve_guidellm_tokenizer_path(
                    getattr(nested, "model", None)
                )
                nested.model = override_model
                nested_kind = str(getattr(nested, "kind", None) or spec_kind)
                if nested_kind in _HUGGINGFACE_TOKENIZER_KINDS:
                    nested_kwargs = getattr(nested, "load_kwargs", None)
                    if override_local:
                        if nested_kwargs is None:
                            nested.load_kwargs = {"local_files_only": True}
                        elif isinstance(nested_kwargs, dict):
                            nested_kwargs.setdefault("local_files_only", True)
                    elif spec_local_files_only and isinstance(nested_kwargs, dict):
                        nested_kwargs.setdefault("local_files_only", False)

    portable = portable_guidellm_tokenizer(resolved)
    return portable or resolved


def _create_validated_guidellm_configuration(
    spec: dict[str, Any],
    *,
    dataset: Dataset | None = None,
    random_seed: int | None = 42,
) -> BenchmarkScenario:
    """Valide l'arbre spec et applique les overrides du dataset."""
    if dataset is not None and dataset.guidellm_overrides is not None:
        _apply_overrides_to_spec(spec, dataset, dataset.guidellm_overrides, random_seed)
    profile = spec.get("profile")
    if isinstance(profile, dict):
        if "warmup" in profile:
            profile["warmup"] = _normalize_transient_phase_value(profile["warmup"])
        if "cooldown" in profile:
            profile["cooldown"] = _normalize_transient_phase_value(profile["cooldown"])
    return BenchmarkScenario.model_validate({"spec": spec})


def load_guidellm_configuration_from_yml(
    settings_path: str | Path,
    dataset: Dataset | None = None,
    system_metadata: SystemMetadata | None = None,
    dataset_path: str | Path | None = None,
    *,
    output_directory: str | Path | None = None,
    random_seed: int | None = 42,
    **aliases: Any,
) -> BenchmarkScenario:
    """Charge, enrichit et valide la configuration GuideLLM d'un dataset.

    Les alias tolèrent les appels historiques du CLI (``config_path``,
    ``metadata``, ``data_path``, ``output_dir``, ``seed``) sans changer le
    comportement : le fichier reste la seule source de la grille et des
    contraintes globales.
    """
    settings_path = aliases.pop("config_path", settings_path)
    dataset = aliases.pop("workload", dataset)
    system_metadata = aliases.pop("metadata", system_metadata)
    dataset_path = aliases.pop("data_path", dataset_path)
    dataset_path = aliases.pop("dataset_file", dataset_path)
    output_directory = aliases.pop("output_dir", output_directory)
    random_seed = aliases.pop("seed", random_seed)
    if aliases:
        unknown = ", ".join(sorted(aliases))
        raise TypeError(f"arguments inconnus pour le chargeur GuideLLM : {unknown}")

    spec = _load_guidellm_spec(settings_path)
    _inject_backend_system_settings(
        spec,
        system_metadata,
        request_format=dataset.request_format if dataset is not None else None,
    )
    _inject_tokenizer_settings(spec)
    _inject_dataset_data(spec, dataset, dataset_path)

    if dataset is not None:
        turns = _turns_of(dataset)
        overrides = dataset.guidellm_overrides
        sample_requests = overrides.sample_requests if overrides is not None else None
        conversations = (
            dataset.dataset_config.conversations
            if dataset.dataset_config is not None
            else dataset.file_dataset.conversations
            if dataset.file_dataset is not None
            else turns
        )
        samples = (
            _samples_for(dataset, sample_requests) if sample_requests is not None else conversations
        )
        data_loader = spec.setdefault("data_loader", {})
        if isinstance(data_loader, dict):
            data_loader["samples"] = samples

    if random_seed is not None:
        spec["seed"] = {"kind": "static", "value": int(random_seed)}
    if output_directory is not None:
        set_guidellm_output_directory(output_directory)

    return _create_validated_guidellm_configuration(
        spec,
        dataset=dataset,
        random_seed=None,
    )


def set_guidellm_output_directory(directory: str | Path) -> Path:
    """Fixe le répertoire de sortie que les invocations GuideLLM utiliseront."""
    global _output_directory
    _output_directory = Path(directory)
    return _output_directory


def guidellm_output_directory() -> Path:
    """Renvoie le répertoire de sortie GuideLLM courant."""
    return _output_directory


def generate_system_metadata_from_deployment_file(path: str | Path) -> SystemMetadata:
    """Scrape un manifeste k8s et construit l'identité système (005/006)."""
    return read_and_parse_deployment_file(path)


@overload
def write_system_metadata_to_file(
    metadata: SystemMetadata,
    path: str | Path,
) -> Path: ...


@overload
def write_system_metadata_to_file(
    metadata: str | Path,
    path: SystemMetadata,
) -> Path: ...


def write_system_metadata_to_file(
    metadata: SystemMetadata | str | Path,
    path: str | Path | SystemMetadata | None = None,
) -> Path:
    """Écrit une identité système en YAML et renvoie le chemin écrit.

    Les deux ordres ``(metadata, path)`` et ``(path, metadata)`` sont acceptés
    pour rester compatible avec les appels historiques du CLI.
    """
    if isinstance(metadata, (str, Path)) and isinstance(path, SystemMetadata):
        metadata, path = path, metadata
    if not isinstance(metadata, SystemMetadata):
        raise TypeError("write_system_metadata_to_file attend un SystemMetadata")
    if path is None or isinstance(path, SystemMetadata):
        raise ValueError("write_system_metadata_to_file exige un chemin de destination")

    destination = Path(path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    payload = metadata.model_dump(mode="json", exclude_none=True)
    destination.write_text(
        yaml.safe_dump(payload, sort_keys=False, allow_unicode=True),
        encoding="utf-8",
    )
    return destination


def default_guidellm_settings_path() -> Path:
    """Chemin du fichier GuideLLM gelé du dépôt."""
    return BENCHMARK_CONFIG_PATH / GUIDELLM_SETTINGS_FILE_NAME
