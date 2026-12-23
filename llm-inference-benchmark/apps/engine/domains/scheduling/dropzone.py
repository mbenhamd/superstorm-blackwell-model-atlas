"""Cycle de vie Git des manifestes entre le garage et la drop-zone.

Le module reste volontairement pur côté configuration : il ne lit ni site, ni
identité, ni URL distante dans le code. Toutes ces valeurs viennent d'un objet
de configuration fourni par l'appelant, ou de l'environnement Git standard.
Le jeton n'apparaît jamais dans un journal ni dans un message d'erreur.

Un manifeste est déplacé de ``garage/<board>/<arm>/manifest.yaml`` vers
``drop-zone/<board>/<arm>/manifest.yaml`` (et inversement). Le nom de l'arm
vient du slug de la carte ou, à défaut, du chemin du manifeste, jamais d'un
texte libre de l'opérateur. Les opérations de publication et de rangement sont
idempotentes : si le fichier est déjà à destination, aucun commit n'est créé.

Le push est une opération injectée, désactivée par défaut. La fonction de
publication ne fait donc aucun appel réseau implicite : le clone initial est
la seule opération Git distante, et elle est explicitement demandée.
"""

from __future__ import annotations

import hashlib
import os
import re
import shutil
import subprocess
import threading
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, cast

import yaml
from loguru import logger

from apps.engine.domains.benchmarks.deployments import deployment_metadata
from apps.engine.models.bench_card import BenchBoardName
from apps.engine.models.manifest_inspection import ManifestInspection, manifest_inspection_of
from apps.engine.models.metadata import SystemMetadata
from apps.engine.models.run_identity import (
    invalid_name_reasons,
    normalize_model_token,
    quant_name_reasons,
)

__all__ = [
    "DROPZONE_DIRECTORY",
    "DropzoneSettings",
    "GARAGE_DIRECTORY",
    "GIT_PUSH_LOCK",
    "arm_directory_name",
    "board_affinity_of",
    "clone_dropzone",
    "configure_clone_identity",
    "deploy_manifest",
    "dropzone_destination",
    "dropzone_location",
    "garage_destination",
    "garage_manifest",
    "inspect_manifest",
    "normalized_manifest_path",
    "validate_manifest",
]

#: Racine du répertoire publié dans le dépôt Git.
DROPZONE_DIRECTORY = "drop-zone"
#: Racine locale des manifestes non publiés.
GARAGE_DIRECTORY = "garage"
#: Nom du fichier manifeste dans une arm.
MANIFEST_FILENAME = "manifest.yaml"

#: Sérialise les push concurrents du pipeline (033).
GIT_PUSH_LOCK = threading.Lock()

_BOARD_LABEL_KEYS: tuple[str, ...] = (
    "benchmark/board",
    "benchmark.io/board",
    "bench-board",
    "board",
)
_SAFE_ARM = re.compile(r"^[a-z0-9][a-z0-9-]*$")
_MANIFEST_SUFFIXES = frozenset({".yaml", ".yml"})
_GENERIC_STEMS = frozenset({"manifest", "deployment", "k8s", "inferenceservice", "resources"})


class DropzoneError(ValueError):
    """Erreur de publication ou de rangement d'un manifeste."""


@dataclass(frozen=True)
class DropzoneSettings:
    """Configuration explicite des opérations de publication.

    Les champs restent optionnels : un objet de configuration de
    l'application peut être passé à la place, les fonctions lisant alors les
    mêmes noms par attribut ou par clé. Aucune valeur distante n'est codée en
    dur dans ce module.
    """

    checkout_path: Path | None = None
    workspace_root: Path | None = None
    git_remote: str = ""
    git_branch: str = "main"
    git_remote_token: str = ""
    git_author_name: str = ""
    git_author_email: str = ""
    git_clone_environment: Mapping[str, str] | None = None
    clone_environment: Mapping[str, str] | None = None
    board_affinity_label: str = "node-pool"
    dropzone_directory: str = DROPZONE_DIRECTORY
    garage_directory: str = GARAGE_DIRECTORY
    deployment_mode: str = "git"


# ---------------------------------------------------------------------------
# Configuration souple
# ---------------------------------------------------------------------------


def _is_config(value: object) -> bool:
    """Reconnaît un objet de configuration sans imposer sa classe."""
    if isinstance(value, DropzoneSettings):
        return True
    if isinstance(value, Mapping):
        return any(
            key in value
            for key in (
                "workspace_root",
                "checkout_path",
                "git_remote",
                "git_branch",
                "deployment_mode",
                "dropzone_directory",
                "garage_directory",
            )
        )
    return any(
        hasattr(value, name)
        for name in (
            "workspace_root",
            "checkout_path",
            "git_remote",
            "git_branch",
            "deployment_mode",
            "dropzone_directory",
            "garage_directory",
        )
    )


def _setting(settings: object, *names: str, default: Any = None) -> Any:
    """Lit un réglage par attribut ou par clé, sans imposer une classe."""
    for name in names:
        if isinstance(settings, Mapping) and name in settings:
            value = settings[name]
        else:
            value = getattr(settings, name, None)
        if value is not None and value != "":
            return value
    return default


def _text_setting(settings: object, *names: str) -> str:
    value = _setting(settings, *names, default="")
    return str(value).strip() if value is not None else ""


def _path_setting(settings: object, *names: str) -> Path | None:
    value = _setting(settings, *names)
    if value is None or value == "":
        return None
    return Path(value).expanduser()


def _workspace_root(settings: object) -> Path:
    root = _path_setting(
        settings,
        "workspace_root",
        "allowed_workspace",
        "workspace",
        "dropzone_workspace",
        "base_dir",
        "base_path",
        "root",
    )
    return (root or Path.cwd()).resolve()


def _existing_endpoint_mode(settings: object) -> bool:
    mode = _text_setting(
        settings,
        "deployment_mode",
        "mode",
        "publish_mode",
        "endpoint_mode",
        "mode_existant",
    ).lower()
    if mode in {"existing", "existing_endpoint", "endpoint", "endpoint-existant"}:
        return True
    return bool(
        _setting(
            settings,
            "existing_endpoint",
            "existing_endpoint_mode",
            "existing_deployment",
            "skip_git_publication",
            default=False,
        )
    )


def _ensure_within(path: Path, root: Path) -> Path:
    """Résout un chemin et refuse toute sortie de l'espace autorisé."""
    resolved = path.expanduser().resolve()
    try:
        resolved.relative_to(root)
    except ValueError as exc:
        raise DropzoneError(f"chemin hors de l'espace autorisé : {path}") from exc
    return resolved


def _ensure_within_workspace(settings: object, path: Path) -> Path:
    return _ensure_within(path, _workspace_root(settings))


# ---------------------------------------------------------------------------
# Chemins et noms
# ---------------------------------------------------------------------------


def normalized_manifest_path(manifest_path: str | Path) -> Path:
    """Normalise un chemin de manifeste en nom relatif sûr.

    Accepte un fichier ``.yaml``/``.yml`` ou un répertoire d'arm contenant
    ``manifest.yaml``. Refuse les chemins absolus, les remontées ``..`` et les
    suffixes inconnus.
    """
    raw = Path(str(manifest_path).strip())
    if not raw.name:
        raise DropzoneError("chemin de manifeste vide")
    if raw.is_absolute() or any(part == ".." for part in raw.parts):
        raise DropzoneError(f"chemin de manifeste non relatif : {manifest_path}")
    parts = [part for part in raw.parts if part not in {"", "."}]
    if not parts:
        raise DropzoneError("chemin de manifeste vide")
    if raw.suffix.lower() in _MANIFEST_SUFFIXES:
        return Path(*parts)
    # Un répertoire d'arm est accepté : le fichier conventionnel est ajouté.
    if raw.suffix == "":
        return Path(*parts) / MANIFEST_FILENAME
    raise DropzoneError(f"suffixe de manifeste inconnu : {raw.suffix}")


def _manifest_file(path: Path) -> Path:
    normalized = normalized_manifest_path(path)
    if normalized.name == MANIFEST_FILENAME and normalized.parent.name:
        return normalized
    return normalized


def _card_slug(value: object) -> str:
    slug = getattr(value, "slug", None)
    if not slug and isinstance(value, Mapping):
        slug = value.get("slug")
    return normalize_model_token(slug) if slug else ""


def arm_directory_name(manifest_path: object) -> str:
    """Nom d'arm (slug de carte) dérivé du manifeste, jamais du texte libre.

    Une carte fournit son slug ; pour ``.../<arm>/manifest.yaml``, le nom est
    ``<arm>`` ; pour ``.../<slug>.yaml``, c'est le nom du fichier. Le résultat
    est normalisé et refusé s'il est vide ou non conforme.
    """
    slug = _card_slug(manifest_path)
    if slug:
        if not _SAFE_ARM.fullmatch(slug):
            raise DropzoneError(f"slug de carte invalide : {slug}")
        return slug
    path = Path(str(manifest_path))
    name = path.name
    if name == MANIFEST_FILENAME:
        stem = path.parent.name
    else:
        stem = path.stem
    if not stem or stem in _GENERIC_STEMS or stem in {"bench", "testing", "garage", "drop-zone"}:
        # Un manifeste nommé génériquement à la racine n'a pas d'arm lisible.
        parent = path.parent.name
        if (
            parent
            and parent not in _GENERIC_STEMS
            and parent
            not in {
                "bench",
                "testing",
                "garage",
                "drop-zone",
            }
        ):
            stem = parent
        else:
            raise DropzoneError(f"nom d'arm introuvable : {manifest_path}")
    arm = normalize_model_token(stem)
    if not arm or not _SAFE_ARM.fullmatch(arm):
        raise DropzoneError(f"nom d'arm invalide : {manifest_path}")
    return arm


def _board_of(value: object) -> BenchBoardName:
    if isinstance(value, BenchBoardName):
        return value
    text = normalize_model_token(value)
    tokens = {token for token in re.split(r"[^a-z0-9]+", text) if token}
    if tokens & {"testing", "test", "qa"}:
        return BenchBoardName.TESTING
    return BenchBoardName.BENCH


def _board_affinity_key(settings: object | None, label: str | None = None) -> str:
    if label:
        return str(label).strip()
    configured = _text_setting(
        settings,
        "board_affinity_label",
        "board_label",
        "board_affinity_key",
        "node_pool_label",
    )
    return configured or "node-pool"


def _board_from_node_affinity(resources: Sequence[Mapping[str, Any]], key: str) -> str:
    try:
        from apps.engine.domains.benchmarks.deployments import (
            _node_affinity_values,
            extract_node_pool_label,
        )
    except Exception:  # pragma: no cover - dépendance optionnelle de l'aperçu
        return ""
    for resource in resources:
        values = _node_affinity_values(resource, key)
        if values:
            return values[0]
    if key == "node-pool":
        for resource in resources:
            value = extract_node_pool_label(resource)
            if value:
                return value
    return ""


def board_affinity_of(
    manifest: object,
    *,
    settings: object | None = None,
    label: str | None = None,
) -> BenchBoardName:
    """Lit l'affinité de tableau dans un manifeste ou ses métadonnées.

    L'ordre de lecture est : labels/annotations explicites de tableau, puis
    affinité de nœud de la clé configurée (``node-pool`` par défaut, 006), puis
    ``bench``. La clé est lue dans la configuration opérateur ; aucune valeur
    de pool ou de site n'est codée dans le module.
    """
    card_board = getattr(manifest, "board", None)
    if card_board is None and isinstance(manifest, Mapping):
        card_board = manifest.get("board")
    if isinstance(card_board, (str, BenchBoardName)):
        return _board_of(card_board)
    resources = _as_resources(manifest)
    key = _board_affinity_key(settings, label)
    keys = (key, *(candidate for candidate in _BOARD_LABEL_KEYS if candidate != key))
    for resource in resources:
        metadata = resource.get("metadata") if isinstance(resource, Mapping) else None
        if not isinstance(metadata, Mapping):
            continue
        for source in (metadata.get("labels"), metadata.get("annotations")):
            if not isinstance(source, Mapping):
                continue
            for candidate in keys:
                value = source.get(candidate)
                if value:
                    return _board_of(value)
    value = _board_from_node_affinity(resources, key)
    return _board_of(value) if value else BenchBoardName.BENCH


def _as_resources(manifest: object) -> list[Mapping[str, Any]]:
    if isinstance(manifest, Mapping):
        return [manifest]
    if isinstance(manifest, Sequence) and not isinstance(manifest, (str, bytes)):
        return [item for item in manifest if isinstance(item, Mapping)]
    if isinstance(manifest, (str, Path)):
        candidate = Path(str(manifest))
        if candidate.is_file():
            try:
                return _load_manifest_resources(candidate)
            except (OSError, ValueError):
                return []
    return []


def _manifest_reference(value: object) -> object:
    """Chemin ou slug d'un manifeste, acceptant une carte ou un objet proche."""
    for name in ("manifest_path", "path", "slug"):
        candidate = getattr(value, name, None)
        if candidate:
            return candidate
    if isinstance(value, Mapping):
        for name in ("manifest_path", "path", "slug"):
            if value.get(name):
                return value[name]
    return value


def _board_from_reference_path(value: object) -> BenchBoardName | None:
    parts = Path(str(value)).parts
    for index, part in enumerate(parts):
        if part in {DROPZONE_DIRECTORY, GARAGE_DIRECTORY} and index + 1 < len(parts):
            return _board_of(parts[index + 1])
    return None


def _reference_board(value: object) -> BenchBoardName | None:
    board = getattr(value, "board", None)
    if board is None and isinstance(value, Mapping):
        board = value.get("board")
    if board is None:
        return None
    return _board_of(board)


def _split_destination_args(
    manifest_path: object,
    board: object,
    settings: object | None,
) -> tuple[object | None, BenchBoardName | None, object | None]:
    """Accepte ``(manifest, board)`` et ``(settings, manifest)``.

    Les destinations restent relatives au clone ; un appel sans manifeste
    renvoie la racine du répertoire, ce qui permet de construire les cartes de
    destination sans connaître les noms d'arm.
    """
    if _is_config(manifest_path):
        if board is None:
            return None, None, manifest_path
        settings = manifest_path
        manifest_path, board = board, None
    elif _is_config(board):
        settings = board
        board = None
    if manifest_path is None:
        return None, None, settings
    reference_board = _reference_board(manifest_path)
    if board is None and reference_board is not None:
        board = reference_board
    if board is not None and not isinstance(board, (str, BenchBoardName)):
        settings = settings or board
        board = None
    return manifest_path, (_board_of(board) if board is not None else None), settings


def _dropzone_root(settings: object | None) -> Path:
    root = _text_setting(settings, "dropzone_directory", "dropzone_root")
    return Path(root or DROPZONE_DIRECTORY)


def _garage_root(settings: object | None) -> Path:
    root = _text_setting(settings, "garage_directory", "garage_root")
    return Path(root or GARAGE_DIRECTORY)


def dropzone_location(
    manifest_path: object | None = None,
    board: object | None = None,
    *,
    settings: object | None = None,
) -> Path:
    """Répertoire d'arm dans la drop-zone, relatif à la racine du clone."""
    manifest_path, board_name, settings = _split_destination_args(manifest_path, board, settings)
    root = _dropzone_root(settings)
    if manifest_path is None:
        return root
    if board_name is None:
        board_name = _board_from_reference_path(manifest_path)
    arm = arm_directory_name(manifest_path)
    board_value = (board_name or BenchBoardName.BENCH).value
    return root / board_value / arm


def dropzone_destination(
    manifest_path: object | None = None,
    board: object | None = None,
    *,
    settings: object | None = None,
) -> Path:
    """Chemin publié du manifeste dans la drop-zone."""
    return dropzone_location(manifest_path, board, settings=settings) / MANIFEST_FILENAME


def garage_destination(
    manifest_path: object | None = None,
    board: object | None = None,
    *,
    settings: object | None = None,
) -> Path:
    """Chemin local du manifeste rangé dans le garage."""
    manifest_path, board_name, settings = _split_destination_args(manifest_path, board, settings)
    root = _garage_root(settings)
    if manifest_path is None:
        return root
    if board_name is None:
        board_name = _board_from_reference_path(manifest_path)
    arm = arm_directory_name(manifest_path)
    board_value = (board_name or BenchBoardName.BENCH).value
    return root / board_value / arm / MANIFEST_FILENAME


# ---------------------------------------------------------------------------
# Lecture et validation
# ---------------------------------------------------------------------------


def _read_manifest_documents(path: Path) -> tuple[bytes, list[Any]]:
    try:
        payload = path.read_bytes()
    except OSError as exc:
        raise DropzoneError(f"manifeste illisible : {path}") from exc
    try:
        return payload, [
            document
            for document in yaml.safe_load_all(payload.decode("utf-8"))
            if document is not None
        ]
    except yaml.YAMLError as exc:
        raise ValueError(f"manifeste YAML illisible : {path}") from exc


def _flatten_documents(documents: Sequence[Any]) -> list[Mapping[str, Any]]:
    resources: list[Mapping[str, Any]] = []
    for document in documents:
        if isinstance(document, Mapping):
            if str(document.get("kind", "")).endswith("List"):
                items = document.get("items")
                if isinstance(items, Sequence) and not isinstance(items, (str, bytes)):
                    resources.extend(item for item in items if isinstance(item, Mapping))
                    continue
            resources.append(document)
        elif isinstance(document, Sequence) and not isinstance(document, (str, bytes)):
            resources.extend(item for item in document if isinstance(item, Mapping))
    if not resources:
        raise ValueError("manifeste de déploiement vide")
    return resources


def _load_manifest_resources(path: Path) -> list[Mapping[str, Any]]:
    return _flatten_documents(_read_manifest_documents(path)[1])


def _manifest_base(settings: object) -> Path:
    checkout = _path_setting(
        settings,
        "checkout_path",
        "checkout",
        "dropzone_checkout",
        "repository_path",
        "repo_path",
        "clone_path",
    )
    if checkout is not None:
        return _ensure_within_workspace(settings, checkout)
    return _workspace_root(settings)


def _source_path(value: object, settings: object | None) -> Path:
    raw = Path(str(value)).expanduser()
    if not raw.is_absolute() and settings is not None:
        raw = _manifest_base(settings) / raw
    if raw.is_dir():
        raw = raw / MANIFEST_FILENAME
    if settings is not None:
        raw = _ensure_within_workspace(settings, raw)
    return raw


def _manifest_file_for_validation(manifest_path: str | Path, settings: object | None) -> Path:
    raw = Path(str(manifest_path)).expanduser()
    if not raw.is_absolute() and settings is not None:
        raw = _manifest_base(settings) / raw
    if not raw.is_file() and raw.is_dir():
        raw = raw / MANIFEST_FILENAME
    if not raw.is_file():
        raise DropzoneError(f"manifeste introuvable : {manifest_path}")
    if settings is not None:
        return _ensure_within_workspace(settings, raw)
    return raw.resolve()


def _canonical_naming_reasons(metadata: SystemMetadata) -> list[str]:
    canonical = metadata.canonical_model_name
    if not canonical:
        return ["nom canonique manquant"]
    reasons = [f"nom canonique invalide : {reason}" for reason in invalid_name_reasons(canonical)]
    reasons.extend(
        f"quantification incohérente : {reason}"
        for reason in quant_name_reasons(
            canonical,
            weights_path=metadata.model,
            quantization=metadata.quantization,
        )
    )
    return reasons


def validate_manifest(
    manifest_path: object,
    settings: object | None = None,
    *,
    metadata_overrides: Mapping[str, object] | None = None,
) -> SystemMetadata:
    """Valide un manifeste et renvoie ses métadonnées de banc (005).

    Lève :class:`ValueError` en listant toutes les violations de nommage et de
    norme de lancement. Le fichier doit rester dans l'espace de travail
    autorisé quand une configuration est fournie.
    """
    if _is_config(manifest_path) and settings is not None:
        manifest_path, settings = cast(str | Path, settings), manifest_path
    path = _manifest_file_for_validation(cast(str | Path, manifest_path), settings)
    payload, documents = _read_manifest_documents(path)
    resources = _flatten_documents(documents)
    parsed = deployment_metadata(resources, payload, garage=True)
    overrides = dict(metadata_overrides or {})
    metadata = SystemMetadata.from_k8_deployment_resources(parsed, **overrides)
    reasons = _canonical_naming_reasons(metadata)
    if reasons:
        raise ValueError("identité de banc non conforme : " + " ; ".join(reasons))
    return metadata


def _declared_name(resources: Sequence[Mapping[str, Any]]) -> str:
    for resource in resources:
        metadata = resource.get("metadata")
        if isinstance(metadata, Mapping) and metadata.get("name"):
            return str(metadata["name"])
    return ""


def inspect_manifest(
    manifest_path: object,
    settings: object | None = None,
    *,
    metadata_overrides: Mapping[str, object] | None = None,
) -> ManifestInspection:
    """Vue non levante d'un manifeste pour le formulaire de carte (031/041)."""
    if _is_config(manifest_path) and settings is not None:
        manifest_path, settings = cast(str | Path, settings), manifest_path
    path = _manifest_file_for_validation(cast(str | Path, manifest_path), settings)
    payload, documents = _read_manifest_documents(path)
    resources = _flatten_documents(documents)
    parsed = deployment_metadata(resources, payload, garage=True)
    overrides = dict(metadata_overrides or {})
    metadata = SystemMetadata.parse_deployment_resources(parsed, **overrides)
    inspection = manifest_inspection_of(
        metadata,
        declared_name=_declared_name(resources) or arm_directory_name(path),
        board=board_affinity_of(resources, settings=settings),
    )
    canonical = metadata.canonical_model_name
    if canonical:
        naming_reasons = list(inspection.naming_reasons)
        for reason in _canonical_naming_reasons(metadata):
            if reason not in naming_reasons:
                naming_reasons.append(reason)
        inspection = inspection.model_copy(
            update={
                "suggested_model_identity": canonical,
                "naming_reasons": naming_reasons,
            }
        )
    return inspection


# ---------------------------------------------------------------------------
# Git
# ---------------------------------------------------------------------------


def _git(
    args: Sequence[str],
    *,
    cwd: Path | None = None,
    env: Mapping[str, str] | None = None,
    check: bool = True,
) -> subprocess.CompletedProcess[str]:
    command = ["git", *args]
    return subprocess.run(
        command,
        cwd=str(cwd) if cwd is not None else None,
        env=dict(env) if env is not None else None,
        check=check,
        text=True,
        capture_output=True,
    )


def _identity(settings: object | None) -> tuple[str, str]:
    if settings is None:
        name = os.environ.get("GIT_AUTHOR_NAME") or os.environ.get("GIT_COMMITTER_NAME", "")
        email = os.environ.get("GIT_AUTHOR_EMAIL") or os.environ.get("GIT_COMMITTER_EMAIL", "")
        return name, email
    name = _text_setting(
        settings,
        "git_author_name",
        "git_committer_name",
        "git_user_name",
        "committer_name",
        "author_name",
        "committer",
        "author",
    )
    email = _text_setting(
        settings,
        "git_author_email",
        "git_committer_email",
        "git_user_email",
        "committer_email",
        "author_email",
        "committer_mail",
        "author_mail",
    )
    return name, email


def configure_clone_identity(
    clone: str | Path,
    *,
    settings: object | None = None,
    name: str | None = None,
    email: str | None = None,
) -> None:
    """Configure l'identité de commit du clone, sans jamais la coder en dur.

    L'identité vient des paramètres explicites, de la configuration opérateur
    ou de l'environnement Git. Si aucune identité n'est fournie, Git garde son
    comportement habituel (identité globale ou refus explicite).
    """
    clone_path = Path(clone).expanduser().resolve()
    if not clone_path.is_dir():
        raise DropzoneError(f"clone Git introuvable : {clone}")
    resolved_name, resolved_email = _identity(settings)
    resolved_name = name or resolved_name
    resolved_email = email or resolved_email
    try:
        if resolved_name:
            _git(["config", "user.name", resolved_name], cwd=clone_path)
        if resolved_email:
            _git(["config", "user.email", resolved_email], cwd=clone_path)
    except subprocess.CalledProcessError:
        raise DropzoneError(f"dépôt Git invalide : {clone}") from None


_BRANCH_FORBIDDEN = re.compile(r"[\s~^:?*\[\\]")


def _branch_name(settings: object) -> str:
    branch = (
        _text_setting(
            settings,
            "git_branch",
            "branch",
            "dropzone_branch",
            "git_branch_name",
            "remote_branch",
        )
        or "main"
    )
    if (
        not branch
        or branch.startswith(("-", "/", "."))
        or branch.endswith(("/", ".", ".lock"))
        or ".." in branch
        or _BRANCH_FORBIDDEN.search(branch)
    ):
        raise DropzoneError(f"nom de branche invalide : {branch}")
    return branch


def _remote_url(settings: object, *, include_token: bool) -> str:
    remote = _text_setting(
        settings,
        "git_remote",
        "git_remote_url",
        "remote_url",
        "repo_url",
        "repository_url",
        "git_url",
        "origin_url",
        "remote",
    )
    if not remote:
        raise DropzoneError("dépôt distant non configuré")
    token = _text_setting(settings, "git_remote_token", "git_token", "token")
    if not include_token or not token:
        return remote
    if remote.startswith("https://"):
        # Le jeton est placé dans l'URL uniquement pour le processus Git ; il
        # n'est jamais journalisé ni renvoyé dans une erreur.
        return remote.replace("https://", f"https://x-access-token:{token}@", 1)
    return remote


def _clone_environment(settings: object, *, token: str) -> dict[str, str]:
    environment = dict(os.environ)
    supplied = _setting(
        settings,
        "git_clone_environment",
        "clone_environment",
        "git_environment",
        "git_env",
        "clone_env",
        "environment",
    )
    if isinstance(supplied, Mapping):
        environment.update({str(key): str(value) for key, value in supplied.items()})
    environment.setdefault("GIT_TERMINAL_PROMPT", "0")
    if token:
        # Évite qu'un helper de credentials local réutilise un autre compte.
        environment["GIT_CONFIG_COUNT"] = "1"
        environment["GIT_CONFIG_KEY_0"] = "credential.helper"
        environment["GIT_CONFIG_VALUE_0"] = ""
    return environment


def clone_dropzone(settings: object, work_dir: str | Path) -> Path:
    """Clone le dépôt de publication dans un répertoire de travail explicite.

    Le jeton, quand il existe, est injecté dans l'URL du processus uniquement ;
    sinon Git utilise le helper de credentials de l'opérateur. Le chemin de
    travail est refusé s'il sort de l'espace autorisé.
    """
    if _existing_endpoint_mode(settings):
        raise DropzoneError("mode endpoint existant : aucune publication Git")
    workspace = _workspace_root(settings)
    target = _ensure_within(Path(work_dir), workspace)
    remote = _remote_url(settings, include_token=False)
    token = _text_setting(settings, "git_remote_token", "git_token", "token")
    branch = _branch_name(settings)
    if target.exists() and any(target.iterdir()):
        # Réutilisation explicite d'un checkout : on ne l'écrase pas.
        if (target / ".git").exists():
            _assert_branch(target, branch)
            configure_clone_identity(target, settings=settings)
            return target
        raise DropzoneError(f"répertoire de travail non vide : {target}")
    target.parent.mkdir(parents=True, exist_ok=True)
    clone_url = _remote_url(settings, include_token=True) if token else remote
    target_existed = target.exists()
    try:
        _git(
            [
                "clone",
                "--branch",
                branch,
                "--single-branch",
                "--depth",
                "1",
                clone_url,
                str(target),
            ],
            env=_clone_environment(settings, token=token),
        )
        if token:
            # L'URL de clone porte le jeton ; on ne le laisse pas dans la
            # configuration durable du checkout.
            _git(["remote", "set-url", "origin", remote], cwd=target)
    except subprocess.CalledProcessError:
        # Le message de Git peut contenir l'URL ou le jeton : ne jamais le
        # propager, même dans la chaîne de cause de l'exception.
        if not target_existed:
            shutil.rmtree(target, ignore_errors=True)
        raise DropzoneError("clone du dépôt de publication impossible") from None
    configure_clone_identity(target, settings=settings)
    return target


def _assert_branch(clone: Path, branch: str) -> None:
    """Vérifie que le checkout est bien sur la branche configurée."""
    result = _git(["branch", "--show-current"], cwd=clone)
    current = result.stdout.strip()
    if current != branch:
        raise DropzoneError(f"branche du checkout inattendue : {current!r} (attendu {branch!r})")


def _refresh_branch(clone: Path, branch: str, *, owned: bool) -> None:
    """Remet le clone sur la branche configurée avant un commit/push.

    Un clone temporaire peut être réinitialisé sans risque. Un checkout
    explicite, lui, n'est jamais réécrit : on vérifie sa branche et on avance
    seulement en fast-forward, afin de ne pas détruire le manifeste source.
    """
    try:
        _git(["fetch", "--quiet", "origin", branch], cwd=clone)
    except subprocess.CalledProcessError:
        raise DropzoneError(f"branche distante introuvable : {branch}") from None
    if owned:
        _git(["checkout", "--quiet", "--force", "-B", branch, f"origin/{branch}"], cwd=clone)
        return
    _assert_branch(clone, branch)
    local = _git(["rev-parse", "HEAD"], cwd=clone).stdout.strip()
    remote = _git(["rev-parse", f"origin/{branch}"], cwd=clone).stdout.strip()
    if local == remote:
        return
    ancestor = _git(["merge-base", "--is-ancestor", local, remote], cwd=clone, check=False)
    if ancestor.returncode == 0:
        _git(["merge", "--ff-only", "--quiet", f"origin/{branch}"], cwd=clone)


def _head_sha(clone: Path) -> str:
    result = _git(["rev-parse", "HEAD"], cwd=clone)
    return result.stdout.strip()


def _same_bytes(left: Path, right: Path) -> bool:
    try:
        return left.read_bytes() == right.read_bytes()
    except OSError:
        return False


def _committed(clone: Path, relative: Path) -> bool:
    """Vrai si le chemin est présent dans HEAD (pas seulement sur disque)."""
    result = _git(["cat-file", "-e", f"HEAD:{relative.as_posix()}"], cwd=clone, check=False)
    return result.returncode == 0


def _committed_bytes(clone: Path, relative: Path) -> bytes:
    # Le mode texte de _git normalise les fins de ligne et change le SHA.
    return subprocess.run(
        ["git", "cat-file", "blob", f"HEAD:{relative.as_posix()}"],
        cwd=clone,
        check=True,
        capture_output=True,
    ).stdout


def _push_if_needed(
    clone: Path,
    branch: str,
    push: Callable[[Path, str], object] | None,
) -> None:
    """Pousse un commit local déjà construit mais encore absent du remote."""
    if push is None:
        return
    local = _head_sha(clone)
    remote = _git(["rev-parse", "--verify", f"origin/{branch}"], cwd=clone, check=False)
    if remote.returncode != 0 or remote.stdout.strip() != local:
        push(clone, branch)


def _commit(
    clone: Path,
    relative_paths: Sequence[Path],
    *,
    message: str,
    settings: object | None,
    push: Callable[[Path, str], object] | None,
    branch: str,
    expected_payload: bytes | None = None,
) -> str | None:
    paths = [str(path) for path in relative_paths]
    # Vérifier les filtres Git avant de modifier l’index. Un fichier CRLF
    # marqué text eol=lf ne doit pas produire un blob différent du SHA lu.
    expected: dict[Path, bytes | None] = {}
    for path in relative_paths:
        if not (clone / path).is_file():
            if expected_payload is not None:
                raise DropzoneError("manifeste disparu avant le commit")
            expected[path] = None
            continue
        data = (clone / path).read_bytes()
        if expected_payload is not None and data != expected_payload:
            raise DropzoneError("manifeste modifié avant le commit")
        expected[path] = data
        plain = _git(["hash-object", "--no-filters", "--", str(path)], cwd=clone)
        filtered = _git(["hash-object", "--", str(path)], cwd=clone)
        if plain.stdout != filtered.stdout:
            raise DropzoneError("un filtre Git modifie les octets du manifeste")

    def verify_head() -> None:
        for path, payload in expected.items():
            body = _committed_bytes(clone, path) if _committed(clone, path) else None
            if body != payload:
                raise DropzoneError("le blob Git ne correspond pas au manifeste attendu")

    _git(["add", "-A", "--", *paths], cwd=clone)
    # Ne jamais inclure un fichier déjà indexé par l'appelant : le commit
    # reste limité aux chemins de cette opération.
    staged = _git(["diff", "--cached", "--quiet", "--", *paths], cwd=clone, check=False)
    if staged.returncode == 0:
        verify_head()
        return None
    name, email = _identity(settings)
    command = ["-c", "commit.gpgsign=false"]
    if name:
        command.extend(["-c", f"user.name={name}"])
    if email:
        command.extend(["-c", f"user.email={email}"])
    command.extend(["commit", "-m", message, "--", *paths])
    environment = dict(os.environ)
    if name:
        environment["GIT_AUTHOR_NAME"] = name
        environment["GIT_COMMITTER_NAME"] = name
    if email:
        environment["GIT_AUTHOR_EMAIL"] = email
        environment["GIT_COMMITTER_EMAIL"] = email
    _git(command, cwd=clone, env=environment)
    verify_head()
    if push is not None:
        push(clone, branch)
    return _head_sha(clone)


def _write_bytes_atomic(payload: bytes, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_name(f".{destination.name}.tmp-{os.getpid()}")
    try:
        temporary.write_bytes(payload)
        os.replace(temporary, destination)
    finally:
        temporary.unlink(missing_ok=True)


def _remove_empty_parents(path: Path, stop: Path) -> None:
    current = path
    while current != stop and current != current.parent:
        try:
            current.rmdir()
        except OSError:
            break
        current = current.parent


# ---------------------------------------------------------------------------
# Publication et rangement
# ---------------------------------------------------------------------------


def _publication_settings(settings: object) -> tuple[str, Path | None]:
    branch = _branch_name(settings)
    checkout = _path_setting(
        settings,
        "checkout_path",
        "checkout",
        "dropzone_checkout",
        "repository_path",
        "repo_path",
        "clone_path",
    )
    if checkout is not None:
        checkout = _ensure_within_workspace(settings, checkout)
    return branch, checkout


def _is_git_checkout(path: Path) -> bool:
    if not path.is_dir():
        return False
    result = _git(["rev-parse", "--git-dir"], cwd=path, check=False)
    return result.returncode == 0


def _prepare_clone(
    settings: object,
    work_dir: str | Path | None,
    *,
    checkout: str | Path | None = None,
) -> tuple[Path, bool]:
    """Ouvre le checkout explicite, ou clone dans le répertoire fourni.

    Le contrat 031 exige un checkout explicite : aucun clone temporaire
    implicite n'est créé, sinon le commit renvoyé disparaîtrait avec le clone.
    """
    if checkout is not None:
        checkout_path = _ensure_within_workspace(settings, Path(checkout))
    else:
        _, checkout_path = _publication_settings(settings)
    if checkout_path is not None:
        if not _is_git_checkout(checkout_path):
            raise DropzoneError(f"checkout Git explicite invalide : {checkout_path}")
        _assert_branch(checkout_path, _branch_name(settings))
        return checkout_path, False
    if work_dir is None:
        raise DropzoneError("checkout Git explicite requis pour publier ou ranger")
    workspace = _workspace_root(settings)
    target = _ensure_within(Path(work_dir), workspace)
    if target.exists() and _is_git_checkout(target):
        _assert_branch(target, _branch_name(settings))
        return target, False
    existed = target.exists()
    try:
        clone_dropzone(settings, target)
    except Exception:
        if not existed:
            shutil.rmtree(target, ignore_errors=True)
        raise
    return target, False


def deploy_manifest(
    settings: object,
    manifest_path: str | Path,
    *,
    board: BenchBoardName | str | None = None,
    work_dir: str | Path | None = None,
    checkout: str | Path | None = None,
    message: str | None = None,
    commit_message: str | None = None,
    push: Callable[[Path, str], object] | None = None,
    push_operation: Callable[[Path, str], object] | None = None,
    keep_source: bool = False,
    expected_manifest_sha256: str | None = None,
) -> str | None:
    """Publie un manifeste du garage vers la drop-zone, puis commit local.

    L'opération est idempotente : si le manifeste est déjà publié, aucun
    nouveau commit n'est créé. Le push n'est exécuté que si un callable est
    fourni explicitement. Le clone temporaire est supprimé en cas d'échec.
    ``keep_source`` conserve le manifeste d'origine : le runner en a besoin
    après publication pour relire la cible et lancer la mesure.
    """
    if _existing_endpoint_mode(settings):
        # Mode endpoint existant : la publication Git est sautée, sans exiger
        # ni remote, ni branche, ni identité.
        return None
    if checkout is not None and work_dir is not None:
        raise DropzoneError("checkout et work_dir sont mutuellement exclusifs")
    push = push or push_operation
    reference = _manifest_reference(manifest_path)
    source = _source_path(reference, settings)
    source_exists = source.is_file()
    if source_exists:
        metadata = validate_manifest(source, settings=settings)
        if expected_manifest_sha256 and metadata.manifest_sha256 != expected_manifest_sha256:
            raise DropzoneError("manifeste modifié depuis la création de la carte")
        resources = _load_manifest_resources(source)
        board_name = (
            _board_of(board)
            if board is not None
            else board_affinity_of(resources, settings=settings)
        )
        expected_manifest_sha256 = metadata.manifest_sha256
    else:
        board_name = (
            _board_of(board)
            if board is not None
            else (
                _reference_board(manifest_path)
                or _board_from_reference_path(reference)
                or BenchBoardName.BENCH
            )
        )
    arm = arm_directory_name(manifest_path)
    with GIT_PUSH_LOCK:
        clone, owned = _prepare_clone(settings, work_dir, checkout=checkout)
        try:
            branch, _ = _publication_settings(settings)
            _refresh_branch(clone, branch, owned=owned)
            relative = Path(dropzone_destination(arm, board_name))
            destination = clone / relative
            destination_committed = _committed(clone, relative)
            # Le rafraîchissement Git ou une édition du garage peut avoir
            # modifié le fichier depuis la validation. Publier ces mêmes octets.
            payload = source.read_bytes() if source_exists else None
            if (
                payload is not None
                and hashlib.sha256(payload).hexdigest() != expected_manifest_sha256
            ):
                raise DropzoneError("manifeste modifié pendant la publication")
            committed = _committed_bytes(clone, relative) if destination_committed else None
            if (
                payload is None
                and expected_manifest_sha256
                and (
                    committed is None
                    or hashlib.sha256(committed).hexdigest() != expected_manifest_sha256
                )
            ):
                raise DropzoneError(
                    "manifeste introuvable ou publication différente de la campagne"
                )
            if (
                committed is not None
                and not destination.exists()
                and (payload == committed or (payload is None and expected_manifest_sha256))
            ):
                _write_bytes_atomic(committed, destination)
            if (
                committed is not None
                and destination.is_file()
                and (payload is None or payload == committed == destination.read_bytes())
            ):
                _push_if_needed(clone, branch, push)
                if source_exists and not keep_source and source.resolve() != destination.resolve():
                    source.unlink(missing_ok=True)
                return _head_sha(clone)
            if payload is None:
                raise DropzoneError(f"manifeste introuvable ou non commité : {reference}")
            if source.resolve() == destination.resolve():
                _commit(
                    clone,
                    [relative],
                    expected_payload=payload,
                    message=commit_message or message or f"deploy: {arm}",
                    settings=settings,
                    push=push,
                    branch=branch,
                )
                _push_if_needed(clone, branch, push)
                return _head_sha(clone)
            destination_existed = destination.exists()
            _write_bytes_atomic(payload, destination)
            try:
                sha = _commit(
                    clone,
                    [relative],
                    expected_payload=payload,
                    message=commit_message or message or f"deploy: {arm}",
                    settings=settings,
                    push=push,
                    branch=branch,
                )
            except Exception:
                if not destination_existed and not _committed(clone, relative):
                    destination.unlink(missing_ok=True)
                    _remove_empty_parents(destination.parent, clone)
                raise
            _push_if_needed(clone, branch, push)
            if source_exists and not keep_source and source.resolve() != destination.resolve():
                source.unlink(missing_ok=True)
            return sha or _head_sha(clone)
        except Exception:
            logger.error("publication du manifeste {} échouée", arm)
            raise
        finally:
            if owned:
                shutil.rmtree(clone, ignore_errors=True)


def garage_manifest(
    settings: object,
    manifest_path: str | Path,
    *,
    board: BenchBoardName | str | None = None,
    work_dir: str | Path | None = None,
    checkout: str | Path | None = None,
    message: str | None = None,
    commit_message: str | None = None,
    push: Callable[[Path, str], object] | None = None,
    push_operation: Callable[[Path, str], object] | None = None,
) -> str | None:
    """Range un manifeste de la drop-zone vers le garage local (inverse de 031).

    Idempotent : un manifeste déjà rangé ne produit aucun commit. La copie
    locale n'est écrite qu'après le commit réussi ; une panne de push laisse
    donc le manifeste publié intact.
    """
    if _existing_endpoint_mode(settings):
        # Mode endpoint existant : la publication Git est sautée, sans exiger
        # ni remote, ni branche, ni identité.
        return None
    if checkout is not None and work_dir is not None:
        raise DropzoneError("checkout et work_dir sont mutuellement exclusifs")
    push = push or push_operation
    reference = _manifest_reference(manifest_path)
    arm = arm_directory_name(manifest_path)
    if board is not None:
        board_name = _board_of(board)
    else:
        board_name = _reference_board(manifest_path) or _board_from_reference_path(reference)
        board_name = board_name or BenchBoardName.BENCH
    relative_garage = Path(garage_destination(arm, board_name))
    with GIT_PUSH_LOCK:
        clone, owned = _prepare_clone(settings, work_dir, checkout=checkout)
        try:
            branch, _ = _publication_settings(settings)
            _refresh_branch(clone, branch, owned=owned)
            base = clone
            garage = _ensure_within(base / relative_garage, base)
            relative_published = Path(dropzone_destination(arm, board_name))
            published = clone / relative_published
            garage_committed = _committed(clone, relative_garage)
            published_committed = _committed(clone, relative_published)
            if (
                not garage_committed
                and not published_committed
                and garage.is_file()
                and not published.exists()
                and _git(
                    ["log", "-1", "--format=%H", "--diff-filter=D", "--", str(relative_published)],
                    cwd=clone,
                ).stdout.strip()
            ):
                # Le retrait est déjà commité. Une nouvelle version locale
                # non suivie ne fait pas partie de cette opération.
                _push_if_needed(clone, branch, push)
                return _head_sha(clone)
            if garage_committed and not published_committed:
                # Le déplacement est déjà commité : terminer le nettoyage et
                # pousser un éventuel commit resté local après une panne.
                if published.exists():
                    published.unlink(missing_ok=True)
                    _remove_empty_parents(published.parent, clone)
                if not garage.exists():
                    _write_bytes_atomic(_committed_bytes(clone, relative_garage), garage)
                _push_if_needed(clone, branch, push)
                return _head_sha(clone)
            if published_committed and not published.exists():
                # Un fichier supprimé sur disque reste déployé tant que HEAD
                # le contient. Reprendre le repli normal depuis le blob.
                _write_bytes_atomic(_committed_bytes(clone, relative_published), published)
            if not published.exists():
                if garage.exists():
                    sha = _commit(
                        clone,
                        [relative_garage],
                        message=commit_message or message or f"garage: {arm}",
                        settings=settings,
                        push=push,
                        branch=branch,
                    )
                    _push_if_needed(clone, branch, push)
                    return sha or _head_sha(clone)
                raise DropzoneError(f"manifeste publié introuvable : {arm}")
            if published_committed and garage.is_file():
                # Un autre essai peut déjà avoir modifié le garage. Ne pas
                # écraser ni publier ses éditions lors du retrait. Le blob
                # déployé reste accessible dans le commit de publication.
                payload = published.read_bytes()
                paths = [relative_published]
                if _same_bytes(published, garage):
                    paths.append(relative_garage)
                elif payload != _committed_bytes(clone, relative_published):
                    raise DropzoneError("garage et manifeste publié modifiés simultanément")
                published.unlink(missing_ok=True)
                _remove_empty_parents(published.parent, clone)
                try:
                    sha = _commit(
                        clone,
                        paths,
                        message=commit_message or message or f"garage: {arm}",
                        settings=settings,
                        push=push,
                        branch=branch,
                    )
                except Exception:
                    if _committed(clone, relative_published):
                        _write_bytes_atomic(payload, published)
                    raise
                _push_if_needed(clone, branch, push)
                return sha or _head_sha(clone)
            payload = published.read_bytes()
            garage_existed = garage.exists()
            _write_bytes_atomic(payload, garage)
            published.unlink(missing_ok=True)
            _remove_empty_parents(published.parent, clone)
            try:
                sha = _commit(
                    clone,
                    [relative_published, relative_garage],
                    message=commit_message or message or f"garage: {arm}",
                    settings=settings,
                    push=push,
                    branch=branch,
                )
            except Exception:
                if not published_committed or _committed(clone, relative_published):
                    _write_bytes_atomic(payload, published)
                if not garage_existed and not _committed(clone, relative_garage):
                    garage.unlink(missing_ok=True)
                raise
            _push_if_needed(clone, branch, push)
            return sha or _head_sha(clone)

        except Exception:
            logger.error("rangement du manifeste {} échoué", arm)
            raise
        finally:
            if owned:
                shutil.rmtree(clone, ignore_errors=True)
