"""Dossier local d'un run : génération, scellement et retraite.

Le dossier est la frontière des artefacts d'une invocation : configurations
gelées, identité système et, plus tard, résultats GuideLLM. Il reste local et
n'est jamais téléversé implicitement. Les chemins sont relatifs au répertoire
des runs ; l'appelant les résout sous une racine explicite avant toute
création ou suppression.
"""

from __future__ import annotations

import os
import shutil
import threading
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import unquote
from uuid import uuid4

import yaml
from loguru import logger

from apps.engine.constants import RUNS_PATH
from apps.engine.infra.file_loader import (
    GUIDELLM_SETTINGS_FILE_NAME,
    load_system_metadata_from_yml,
    write_system_metadata_to_file,
)
from apps.engine.models.metadata import SystemMetadata
from apps.engine.models.sweep_stop import SWEEP_STOP_SIDECAR_FILENAME

__all__ = [
    "DATASETS_FILE_NAME",
    "MANUAL_SYSTEM_METADATA_PATH",
    "MANUAL_SYSTEM_METADATA_RELATIVE_PATH",
    "SYSTEM_METADATA_FILE_NAME",
    "RunFolderConflictError",
    "UnsafePathError",
    "delete_experiment_results_folder",
    "delete_run_folder",
    "generate_experiment_results_folder",
    "generate_experiment_results_folder_path",
    "prepare_experiment_results_folder",
    "remove_experiment_results_folder",
    "remove_run_folder",
    "retire_experiment_results_folder",
    "retire_run_folder",
    "validate_experiment_results_folder",
]

DATASETS_FILE_NAME = "datasets.yml"
SYSTEM_METADATA_FILE_NAME = "system_metadata.yml"
MANUAL_SYSTEM_METADATA_RELATIVE_PATH = (
    Path("system_metadata") / "manual" / SYSTEM_METADATA_FILE_NAME
)
MANUAL_SYSTEM_METADATA_PATH = MANUAL_SYSTEM_METADATA_RELATIVE_PATH

_RUN_TIMESTAMP_FORMAT = "%Y_%m_%d_%H_%M_%S_%f"
_PRIVATE_DIRECTORY_MODE = 0o700
_PRIVATE_FILE_MODE = 0o600
_REQUIRED_RUN_FILES: tuple[str, ...] = (
    DATASETS_FILE_NAME,
    GUIDELLM_SETTINGS_FILE_NAME,
    SYSTEM_METADATA_FILE_NAME,
)

#: Clés dont la valeur ne doit jamais être persistée dans le dossier du run.
_SENSITIVE_STORAGE_KEYS: frozenset[str] = frozenset(
    {
        "access_key",
        "access_token",
        "answer",
        "answers",
        "api_key",
        "api_token",
        "authorization",
        "bearer_token",
        "choices",
        "client_secret",
        "completion",
        "completions",
        "content",
        "cookie",
        "cookies",
        "headers",
        "hf_token",
        "input",
        "inputs",
        "chat",
        "conversation",
        "conversations",
        "history",
        "input_text",
        "message",
        "messages",
        "output",
        "output_text",
        "outputs",
        "password",
        "private_key",
        "prompt",
        "prompt_text",
        "prompts",
        "question",
        "questions",
        "refresh_token",
        "request",
        "requests",
        "response",
        "response_text",
        "responses",
        "secret",
        "secret_key",
        "session_token",
        "set-cookie",
        "set_cookie",
        "system_prompt",
        "text",
        "token",
        "user_prompt",
        "x_api_key",
    }
)

#: Paramètres d'URL qui ne doivent pas être recopiés dans le dossier du run.
_SENSITIVE_QUERY_KEYS: frozenset[str] = frozenset(
    {
        "access_key",
        "access_token",
        "api_key",
        "api_token",
        "authorization",
        "bearer_token",
        "credential",
        "key",
        "password",
        "refresh_token",
        "secret",
        "secret_key",
        "session_token",
        "sig",
        "signature",
        "token",
        "x_amz_credential",
        "x_amz_security_token",
        "x_amz_signature",
    }
)

_TIMESTAMP_LOCK = threading.Lock()
_LAST_TIMESTAMP = ""
_TIMESTAMP_SEQUENCE = 0
_USED_TIMESTAMPS: set[str] = set()


class UnsafePathError(ValueError, OSError):
    """Chemin refusé parce qu'il sortirait de la frontière autorisée."""


class RunFolderConflictError(ValueError):
    """Dossier de run déjà utilisé par une autre configuration."""


def _normalized_key(value: object) -> str:
    return str(value).strip().lstrip("-").replace("-", "_").lower()


def _safe_component(value: object, *, label: str) -> str:
    text = str(value).strip()
    if not text or text != str(value):
        raise ValueError(f"{label} invalide : {value!r}")
    if text in {".", ".."} or any(char in text for char in ("/", "\\", "\x00")):
        raise ValueError(f"{label} invalide : {value!r}")
    return text


def _safe_dataset_name(value: object) -> str:
    return _safe_component(value, label="nom de jeu de données")


def _next_timestamp(moment: datetime) -> str:
    """Horodatage unique même quand l'horloge est figée entre deux appels.

    L'unicité ne dépend pas de l'appel précédent : un même horodatage explicite
    réutilisé après d'autres appels reçoit lui aussi un suffixe.
    """
    global _LAST_TIMESTAMP, _TIMESTAMP_SEQUENCE

    base = moment.strftime(_RUN_TIMESTAMP_FORMAT)
    with _TIMESTAMP_LOCK:
        sequence = _TIMESTAMP_SEQUENCE if base == _LAST_TIMESTAMP else 0
        stamp = base if sequence == 0 else f"{base}_{sequence:04d}"
        while stamp in _USED_TIMESTAMPS:
            sequence += 1
            stamp = f"{base}_{sequence:04d}"
        _LAST_TIMESTAMP = base
        _TIMESTAMP_SEQUENCE = sequence
        _USED_TIMESTAMPS.add(stamp)
    return stamp


def generate_experiment_results_folder_path(
    system_short_id: str,
    dataset_name: str | None = None,
    timestamp: datetime | None = None,
    *,
    when: datetime | None = None,
    root: str | Path | None = None,
    **aliases: Any,
) -> Path:
    """Chemin relatif ``<modèle>/<matériel>/<runtime>/<jeu>/<horodatage>``.

    ``system_short_id`` est découpé sur ``_`` en exactement trois axes, comme
    documenté par :attr:`SystemMetadata.system_short_id`. Le chemin renvoyé est
    relatif : l'appelant le résout sous ``RUNS_PATH`` ou sous sa propre racine.
    """
    if dataset_name is None:
        for alias in ("experiment_name", "workload_name", "run_name", "dataset"):
            if aliases.get(alias) is not None:
                dataset_name = str(aliases[alias])
                break
    if dataset_name is None:
        raise TypeError("generate_experiment_results_folder_path exige un nom de jeu de données")

    parts = str(system_short_id).split("_")
    if len(parts) != 3:
        raise ValueError(
            "system_short_id doit contenir exactement trois segments séparés par '_', "
            f"reçu {system_short_id!r}"
        )
    safe_parts = [_safe_component(part, label="segment de system_short_id") for part in parts]
    dataset = _safe_dataset_name(dataset_name)
    moment = timestamp if timestamp is not None else when
    if moment is None:
        moment = datetime.now()
    relative = Path(*safe_parts, dataset, _next_timestamp(moment))
    if root is None:
        return relative

    root_path = Path(root)
    candidate = root_path / relative
    _ensure_beneath(root_path, candidate)
    return candidate


def _lexical_parts(path: Path) -> tuple[str, ...]:
    return tuple(str(part) for part in path.parts)


def _reject_traversal(path: Path) -> None:
    for part in _lexical_parts(path):
        if part in {".", ".."} or "\x00" in part:
            raise UnsafePathError(f"chemin interdit : {path}")


def _ensure_beneath(root: Path, candidate: Path) -> Path:
    """Vérifie que ``candidate`` reste sous ``root`` après résolution."""
    _reject_traversal(root)
    _reject_traversal(candidate)
    root_resolved = root.resolve()
    candidate_resolved = candidate.resolve()
    if candidate_resolved == root_resolved:
        raise UnsafePathError(f"le dossier du run ne peut pas être la racine : {candidate}")
    try:
        candidate_resolved.relative_to(root_resolved)
    except ValueError as error:
        raise UnsafePathError(f"chemin hors de la racine autorisée : {candidate}") from error
    return candidate_resolved


def _resolve_run_folder(folder: Path, workspace_root: Path | None) -> Path:
    """Résout le dossier sous la racine explicite et refuse les pièges."""
    _reject_traversal(folder)
    original = folder
    if workspace_root is not None:
        root = Path(workspace_root)
        candidate = folder if folder.is_absolute() else root / folder
    else:
        candidate = folder
    if candidate.is_symlink():
        raise UnsafePathError(f"lien symbolique refusé comme dossier de run : {original}")
    if workspace_root is not None:
        resolved = _ensure_beneath(root, candidate)
    else:
        resolved = folder.resolve()
    if resolved == Path(resolved.anchor):
        raise UnsafePathError(f"suppression du système de fichiers refusée : {original}")
    if resolved == Path.home().resolve():
        raise UnsafePathError(f"suppression du répertoire personnel refusée : {original}")
    if resolved == Path.cwd().resolve():
        raise UnsafePathError(f"suppression du répertoire courant refusée : {original}")
    if resolved == RUNS_PATH.resolve():
        raise UnsafePathError(f"suppression de la racine des runs refusée : {original}")
    return resolved


def _create_private_directories(folder: Path) -> None:
    """Crée chaque parent manquant en mode privé, sans toucher aux existants."""
    missing: list[Path] = []
    current = folder
    while not current.exists():
        missing.append(current)
        parent = current.parent
        if parent == current:
            break
        current = parent
    if current.exists() and not current.is_dir():
        raise NotADirectoryError(f"un fichier occupe le chemin du dossier de run : {current}")
    for directory in reversed(missing):
        try:
            directory.mkdir(mode=_PRIVATE_DIRECTORY_MODE, exist_ok=True)
        except FileExistsError as error:
            raise NotADirectoryError(
                f"un fichier occupe le chemin du dossier de run : {directory}"
            ) from error
        os.chmod(directory, _PRIVATE_DIRECTORY_MODE)
    os.chmod(folder, _PRIVATE_DIRECTORY_MODE)


def _staging_directory(folder: Path) -> Path:
    staging = folder / f".prepare-{os.getpid()}-{threading.get_ident()}-{uuid4().hex}"
    staging.mkdir(mode=_PRIVATE_DIRECTORY_MODE)
    os.chmod(staging, _PRIVATE_DIRECTORY_MODE)
    return staging


def _copy_private(source: Path, destination: Path) -> None:
    shutil.copy2(source, destination)
    os.chmod(destination, _PRIVATE_FILE_MODE)


def _write_private(destination: Path, payload: bytes) -> None:
    destination.write_bytes(payload)
    os.chmod(destination, _PRIVATE_FILE_MODE)


def _copy_guidellm_settings_private(source: Path, destination: Path) -> None:
    """Copie la configuration gelée en retirant la clé d'API éventuelle.

    La configuration vivante garde la clé ; seul l'instantané du dossier de run
    ne doit pas la conserver. Sans clé, la copie reste octet pour octet.
    """
    try:
        payload = yaml.safe_load(source.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError):
        _copy_private(source, destination)
        return
    if not isinstance(payload, dict):
        _copy_private(source, destination)
        return
    spec = payload.get("spec")
    backend = spec.get("backend") if isinstance(spec, dict) else None
    if not isinstance(backend, dict) or "api_key" not in backend:
        _copy_private(source, destination)
        return
    backend.pop("api_key", None)
    destination.write_text(
        yaml.safe_dump(payload, sort_keys=False, allow_unicode=True),
        encoding="utf-8",
    )
    os.chmod(destination, _PRIVATE_FILE_MODE)


def _redact_url(value: str) -> str:
    """Retire les identifiants et paramètres sensibles d'une URL de cible."""
    if "://" not in value:
        return value
    scheme, rest = value.split("://", 1)
    authority_and_path, query_marker, query = rest.partition("?")
    authority, separator, path = authority_and_path.partition("/")
    if "@" in authority:
        authority = authority.rsplit("@", 1)[-1]
    kept: list[str] = []
    for pair in query.split("&") if query_marker else ():
        name, equals, _ = pair.partition("=")
        if _normalized_key(unquote(name)) in _SENSITIVE_QUERY_KEYS:
            continue
        kept.append(f"{name}{equals}{_}" if equals else name)
    redacted_query = f"?{'&'.join(kept)}" if kept else ""
    return f"{scheme}://{authority}" + (f"/{path}" if separator else "") + redacted_query


def _sanitize_value(value: object) -> object:
    if isinstance(value, dict):
        sanitized: dict[str, object] = {}
        for key, item in value.items():
            normalized = _normalized_key(key)
            if normalized in _SENSITIVE_STORAGE_KEYS:
                continue
            if normalized == "body" and isinstance(item, str):
                continue
            sanitized[str(key)] = _sanitize_value(item)
        return sanitized
    if isinstance(value, list):
        return [_sanitize_value(item) for item in value]
    if isinstance(value, tuple):
        return [_sanitize_value(item) for item in value]
    if isinstance(value, str):
        return _redact_url(value)
    return value


def _sanitize_metadata_payload(payload: dict[str, Any]) -> dict[str, Any]:
    sanitized = _sanitize_value(payload)
    if not isinstance(sanitized, dict):  # pragma: no cover - structure défensive
        raise TypeError("le payload de métadonnées doit être un objet")
    return sanitized


def _assert_existing_generation_matches(destination: Path, staging: Path) -> None:
    """Refuse d'associer des résultats existants à une autre configuration.

    Un dossier qui contient déjà ``benchmarks.json`` a mesuré la génération
    précédente. Tant que les trois fichiers d'entrée sont identiques, une
    reprise est légitime et les résultats restent en place. Dès qu'un seul
    diffère, remplacer les entrées laisserait les anciens résultats attachés à
    une configuration qu'ils n'ont jamais mesurée.
    """
    if not (destination / "benchmarks.json").is_file():
        return
    missing = [name for name in _REQUIRED_RUN_FILES if not (destination / name).is_file()]
    if missing:
        raise RunFolderConflictError(
            "dossier de run déjà utilisé mais incomplet : " + ", ".join(missing)
        )
    changed = [
        name
        for name in _REQUIRED_RUN_FILES
        if (destination / name).read_bytes() != (staging / name).read_bytes()
    ]
    if changed:
        raise RunFolderConflictError(
            "dossier de run déjà utilisé avec une autre configuration : " + ", ".join(changed)
        )


def _manual_metadata_path(config_folder: Path) -> Path:
    return config_folder / MANUAL_SYSTEM_METADATA_RELATIVE_PATH


def prepare_experiment_results_folder(
    target_deployment_filepath: str | Path | None,
    config_folder: Path,
    experiment_results_folder: Path,
    system_metadata: SystemMetadata,
    *,
    datasets_file: str | Path | None = None,
    datasets_payload: bytes | None = None,
    write_effective_metadata: bool = False,
    workspace_root: Path | None = None,
) -> Path:
    """Crée le dossier d'un run et y copie les trois artefacts de départ.

    ``datasets_file`` permet de sceller le registre réellement exécuté quand
    le CLI lit une fixture locale ; absent, le registre gelé du dossier de
    configuration est copié. Les sources sont validées avant toute création.
    Chaque fichier est écrit
    dans un sous-dossier de transit privé puis remplacé atomiquement : un échec
    laisse les résultats déjà présents (``benchmarks.json``) réutilisables.
    Si le dossier contient déjà des résultats, les trois entrées doivent être
    identiques ; sinon :class:`RunFolderConflictError` refuse de rattacher les
    anciens résultats à la nouvelle configuration.
    """
    if not isinstance(system_metadata, SystemMetadata):
        raise TypeError("prepare_experiment_results_folder attend un SystemMetadata")
    config_folder = Path(config_folder)
    destination = Path(experiment_results_folder)

    settings_source = config_folder / GUIDELLM_SETTINGS_FILE_NAME
    datasets_source = (
        Path(datasets_file) if datasets_file is not None else config_folder / DATASETS_FILE_NAME
    )
    sources = [settings_source]
    if datasets_payload is None:
        sources.append(datasets_source)
    for source in sources:
        if not source.is_file():
            raise FileNotFoundError(f"configuration de run absente : {source}")

    manual_source: Path | None = None
    if target_deployment_filepath:
        pass
    else:
        manual_source = _manual_metadata_path(config_folder)
        if not manual_source.is_file():
            raise FileNotFoundError(f"métadonnées manuelles absentes : {manual_source}")
        load_system_metadata_from_yml(manual_source)

    destination = _resolve_run_folder(destination, workspace_root)
    if destination.exists() and not destination.is_dir():
        raise NotADirectoryError(f"un fichier occupe le dossier de run : {destination}")

    created_destination = not destination.exists()
    _create_private_directories(destination)
    staging = _staging_directory(destination)
    try:
        _copy_guidellm_settings_private(settings_source, staging / GUIDELLM_SETTINGS_FILE_NAME)
        if datasets_payload is None:
            _copy_private(datasets_source, staging / DATASETS_FILE_NAME)
        else:
            _write_private(staging / DATASETS_FILE_NAME, datasets_payload)

        if target_deployment_filepath or write_effective_metadata:
            payload = _sanitize_metadata_payload(system_metadata.model_dump(mode="json"))
            sanitized_metadata = SystemMetadata.model_validate(payload)
            write_system_metadata_to_file(sanitized_metadata, staging / SYSTEM_METADATA_FILE_NAME)
        else:
            assert manual_source is not None
            raw_payload = yaml.safe_load(manual_source.read_text(encoding="utf-8")) or {}
            if not isinstance(raw_payload, dict):
                raise ValueError(f"métadonnées manuelles invalides : {manual_source}")
            sanitized_payload = _sanitize_metadata_payload(raw_payload)
            if sanitized_payload == raw_payload:
                _copy_private(manual_source, staging / SYSTEM_METADATA_FILE_NAME)
            else:
                sanitized_metadata = SystemMetadata.model_validate(sanitized_payload)
                write_system_metadata_to_file(
                    sanitized_metadata, staging / SYSTEM_METADATA_FILE_NAME
                )

        os.chmod(staging / SYSTEM_METADATA_FILE_NAME, _PRIVATE_FILE_MODE)
        _assert_existing_generation_matches(destination, staging)
        previous_payloads: dict[str, bytes | None] = {}
        for name in _REQUIRED_RUN_FILES:
            target = destination / name
            previous_payloads[name] = target.read_bytes() if target.is_file() else None
        published: list[str] = []
        try:
            for name in _REQUIRED_RUN_FILES:
                os.replace(staging / name, destination / name)
                published.append(name)
                os.chmod(destination / name, _PRIVATE_FILE_MODE)
        except BaseException:
            # Les trois fichiers forment une seule génération : si la
            # publication s'interrompt, restaurer atomiquement ceux déjà
            # remplacés plutôt que laisser un mélange ancien/nouveau avec
            # benchmarks.json. Seuls les fichiers publiés sont restaurés.
            restore_failures: list[str] = []
            for name in published:
                target = destination / name
                payload = previous_payloads[name]
                temporary = destination / f".restore-{name}-{uuid4().hex}"
                try:
                    if payload is None:
                        target.unlink(missing_ok=True)
                    else:
                        temporary.write_bytes(payload)
                        os.chmod(temporary, _PRIVATE_FILE_MODE)
                        os.replace(temporary, target)
                        os.chmod(target, _PRIVATE_FILE_MODE)
                except OSError as restore_error:
                    restore_failures.append(f"{name}: {restore_error}")
                finally:
                    temporary.unlink(missing_ok=True)
            if restore_failures:
                logger.error(
                    "Restauration partielle du dossier de run {} : {}",
                    destination,
                    "; ".join(restore_failures),
                )
            raise
    except BaseException:
        shutil.rmtree(staging, ignore_errors=True)
        if created_destination and destination.is_dir() and not any(destination.iterdir()):
            destination.rmdir()
        raise
    finally:
        shutil.rmtree(staging, ignore_errors=True)
    return destination


def validate_experiment_results_folder(
    experiment_results_folder: str | Path,
    *,
    require_benchmarks: bool = False,
) -> Path:
    """Valide la structure minimale d'un dossier de run et le renvoie."""
    folder = Path(experiment_results_folder)
    if not folder.is_dir():
        raise FileNotFoundError(f"dossier de run absent : {folder}")
    missing = [name for name in _REQUIRED_RUN_FILES if not (folder / name).is_file()]
    if require_benchmarks and not (folder / "benchmarks.json").is_file():
        missing.append("benchmarks.json")
    if missing:
        raise FileNotFoundError(f"dossier de run incomplet : {', '.join(missing)}")
    return folder


def delete_experiment_results_folder(
    experiment_results_folder: str | Path,
    *,
    missing_ok: bool = False,
    workspace_root: str | Path | None = None,
    committed: bool = False,
    sweep_stop_persisted: bool = False,
) -> None:
    """Retire explicitement le dossier d'une invocation après commit confirmé.

    Si le dossier contient ``sweep_stop.json``, sa suppression est refusée tant
    que l'appelant ne confirme pas que la décision d'arrêt a bien été persistée
    dans la ligne d'expérience (``sweep_stop_persisted=True``).
    """
    if not committed:
        raise ValueError("la retraite exige un commit confirmé")
    folder = Path(experiment_results_folder)
    root = Path(workspace_root) if workspace_root is not None else None
    resolved = _resolve_run_folder(folder, root)
    if not resolved.exists():
        if missing_ok:
            return
        raise FileNotFoundError(f"dossier de run absent : {folder}")
    if resolved.is_file():
        raise NotADirectoryError(f"le chemin n'est pas un dossier de run : {folder}")
    missing = [
        name
        for name in (*_REQUIRED_RUN_FILES, "benchmarks.json")
        if not (resolved / name).is_file()
    ]
    if missing:
        raise UnsafePathError(
            "retraite refusée : dossier de run incomplet, fichiers absents : " + ", ".join(missing)
        )
    if (resolved / SWEEP_STOP_SIDECAR_FILENAME).is_file() and not sweep_stop_persisted:
        raise ValueError(
            "la retraite d'un dossier portant sweep_stop.json exige sa persistance confirmée"
        )
    shutil.rmtree(resolved)


generate_experiment_results_folder = generate_experiment_results_folder_path
remove_experiment_results_folder = delete_experiment_results_folder
retire_experiment_results_folder = delete_experiment_results_folder
delete_run_folder = delete_experiment_results_folder
remove_run_folder = delete_experiment_results_folder
retire_run_folder = delete_experiment_results_folder
