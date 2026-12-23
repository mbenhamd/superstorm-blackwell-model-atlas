"""Vérifie l'inventaire Git et les contrats de l'édition de référence.

Le manifeste ``config/edition/manifest.json`` décrit l'édition courante :
liste exacte des chemins suivis, propriétaire et mode de vérification de
chaque chemin, empreintes des fichiers verrouillés et statut de la
référence historique. Le manifeste s'exclut lui-même de l'inventaire et des
verrous : aucun hachage ne dépend de son propre contenu.

Commandes :

    uv run python -m scripts.quality.verify_edition verify
    uv run python -m scripts.quality.verify_edition inventory
    uv run python -m scripts.quality.verify_edition snapshot --json
    uv run python -m scripts.quality.verify_edition reference
    uv run python -m scripts.quality.verify_edition update --check
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

SCHEMA = "benchmark-edition-manifest/1"
SNAPSHOT_SCHEMA = "benchmark-edition-snapshot/1"
MANIFEST_PATH = "config/edition/manifest.json"
MODES = frozenset({"bytes", "contract", "generated"})
KINDS = frozenset({"exact", "prefix"})
COMMIT_RE = re.compile(r"^[0-9a-f]{40}$")
GIT_BLOB_RE = re.compile(r"^[0-9a-f]{40}$")
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")

EXIT_OK = 0
EXIT_DRIFT = 1
EXIT_INVALID = 2
EXIT_REFERENCE = 3


class EditionError(Exception):
    """Erreur d'utilisation, de manifeste ou d'état Git inexploitable."""

    exit_code = EXIT_INVALID


class ManifestError(EditionError):
    """Manifeste absent, illisible ou incohérent."""


class DriftError(EditionError):
    """Dérive constatée entre le manifeste et l'arbre suivi."""

    exit_code = EXIT_DRIFT


@dataclass(frozen=True)
class TrackedEntry:
    path: str
    mode: str
    blob: str
    stage: int
    flag: str | None = None


def _git(root: Path, *args: str) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        ["git", "-C", str(root), *args],
        capture_output=True,
        check=False,
    )


def _git_text(root: Path, *args: str) -> str:
    result = _git(root, *args)
    if result.returncode != 0:
        detail = result.stderr.decode("utf-8", "replace").strip()
        raise EditionError(f"git {' '.join(args)} a échoué: {detail}")
    return result.stdout.decode("utf-8", "replace")


def _git_bytes(root: Path, *args: str) -> bytes:
    result = _git(root, *args)
    if result.returncode != 0:
        detail = result.stderr.decode("utf-8", "replace").strip()
        raise EditionError(f"git {' '.join(args)} a échoué: {detail}")
    return result.stdout


def _git_ok(root: Path, *args: str) -> bool:
    return _git(root, *args).returncode == 0


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _check_project_root(root: Path) -> None:
    prefix = _git_text(root, "rev-parse", "--show-prefix").rstrip("\n")
    if prefix not in ("", "llm-inference-benchmark/"):
        raise EditionError(f"racine Git inattendue: {prefix}")


def _manifest_relative(root: Path, manifest_path: Path) -> str:
    try:
        relative = manifest_path.resolve().relative_to(root.resolve())
    except ValueError as exc:
        raise ManifestError("le manifeste doit être sous la racine Git") from exc
    return relative.as_posix()


def _load_manifest(path: Path) -> dict[str, Any]:
    try:
        raw = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise ManifestError(f"manifeste illisible: {path}: {exc}") from exc
    except UnicodeDecodeError as exc:
        raise ManifestError(f"manifeste non UTF-8: {path}: {exc}") from exc
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ManifestError(f"manifeste JSON invalide: {exc}") from exc
    if not isinstance(data, dict):
        raise ManifestError("le manifeste doit être un objet JSON")
    return data


def _require_mapping(value: Any, label: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ManifestError(f"{label} doit être un objet")
    return value


def _require_list(value: Any, label: str) -> list[Any]:
    if not isinstance(value, list):
        raise ManifestError(f"{label} doit être une liste")
    return value


def _require_string(value: Any, label: str, *, allow_empty: bool = False) -> str:
    if not isinstance(value, str):
        raise ManifestError(f"{label} doit être une chaîne")
    if not allow_empty and not value:
        raise ManifestError(f"{label} ne peut pas être vide")
    return value


def _validate_path(path: str, label: str) -> None:
    _require_string(path, label)
    if path.startswith("/") or "\\" in path or path.endswith("/"):
        raise ManifestError(f"{label} doit être un chemin POSIX relatif: {path!r}")
    parts = path.split("/")
    if any(part in {"", ".", ".."} for part in parts):
        raise ManifestError(f"{label} contient un segment interdit: {path!r}")


def _validate_manifest_structure(data: dict[str, Any]) -> None:
    if data.get("schema") != SCHEMA:
        raise ManifestError(f"schéma attendu {SCHEMA!r}")

    edition = _require_mapping(data.get("edition"), "edition")
    _require_string(edition.get("id"), "edition.id")
    base_commit = _require_string(edition.get("base_commit"), "edition.base_commit")
    if COMMIT_RE.fullmatch(base_commit) is None:
        raise ManifestError("edition.base_commit doit être un SHA complet de 40 caractères")

    reference = _require_mapping(edition.get("reference"), "edition.reference")
    _require_string(reference.get("commit"), "edition.reference.commit")
    status = _require_string(reference.get("status"), "edition.reference.status")
    if status not in {"available", "unavailable"}:
        raise ManifestError("edition.reference.status doit valoir available ou unavailable")
    if status == "unavailable":
        _require_string(reference.get("reason"), "edition.reference.reason")

    owners = _require_mapping(data.get("owners"), "owners")
    if not owners:
        raise ManifestError("owners ne peut pas être vide")
    for owner, description in owners.items():
        _require_string(owner, "owners[clé]")
        _require_string(description, f"owners[{owner!r}]")

    contracts = _require_mapping(data.get("contracts"), "contracts")
    for name, argv in contracts.items():
        _require_string(name, "contracts[clé]")
        items = _require_list(argv, f"contracts[{name!r}]")
        if not items:
            raise ManifestError(f"contracts[{name!r}] ne peut pas être vide")
        for index, item in enumerate(items):
            _require_string(item, f"contracts[{name!r}][{index}]")

    rules = _require_list(data.get("rules"), "rules")
    if not rules:
        raise ManifestError("rules ne peut pas être vide")
    for index, rule in enumerate(rules):
        label = f"rules[{index}]"
        rule = _require_mapping(rule, label)
        kind = _require_string(rule.get("kind"), f"{label}.kind")
        if kind not in KINDS:
            raise ManifestError(f"{label}.kind doit valoir exact ou prefix")
        path = _require_string(rule.get("path"), f"{label}.path")
        _validate_path(path.rstrip("/"), f"{label}.path")
        if kind == "prefix" and not path.endswith("/"):
            raise ManifestError(f"{label}.path doit finir par / pour un préfixe")
        owner = _require_string(rule.get("owner"), f"{label}.owner")
        if owner not in owners:
            raise ManifestError(f"{label}.owner inconnu: {owner!r}")
        mode = _require_string(rule.get("mode"), f"{label}.mode")
        if mode not in MODES:
            raise ManifestError(f"{label}.mode doit valoir bytes, contract ou generated")
        if mode == "generated":
            source = _require_string(rule.get("source"), f"{label}.source")
            _validate_path(source, f"{label}.source")
        if mode == "contract":
            contract = _require_string(rule.get("contract"), f"{label}.contract")
            if contract not in contracts:
                raise ManifestError(f"{label}.contract inconnu: {contract!r}")

    inventory = _require_list(data.get("inventory"), "inventory")
    seen: set[str] = set()
    for index, item in enumerate(inventory):
        path = _require_string(item, f"inventory[{index}]")
        _validate_path(path, f"inventory[{index}]")
        if path in seen:
            raise ManifestError(f"inventory contient un doublon: {path!r}")
        seen.add(path)
    if inventory != sorted(inventory):
        raise ManifestError("inventory doit être trié")
    if MANIFEST_PATH in seen:
        raise ManifestError("le manifeste ne peut pas figurer dans inventory")

    locks = _require_mapping(data.get("locks"), "locks")
    for path, lock in locks.items():
        _validate_path(path, "locks[clé]")
        if path == MANIFEST_PATH:
            raise ManifestError("le manifeste ne peut pas figurer dans locks")
        lock = _require_mapping(lock, f"locks[{path!r}]")
        git_blob = _require_string(lock.get("git_blob"), f"locks[{path!r}].git_blob")
        if GIT_BLOB_RE.fullmatch(git_blob) is None:
            raise ManifestError(f"locks[{path!r}].git_blob doit être un SHA Git de 40 caractères")
        digest = _require_string(lock.get("sha256"), f"locks[{path!r}].sha256")
        if SHA256_RE.fullmatch(digest) is None:
            raise ManifestError(f"locks[{path!r}].sha256 doit être un SHA-256")
        at_revision = lock.get("at_revision")
        if at_revision is not None:
            at_revision = _require_string(at_revision, f"locks[{path!r}].at_revision")
            if COMMIT_RE.fullmatch(at_revision) is None:
                raise ManifestError(f"locks[{path!r}].at_revision doit être un SHA complet ou null")
        git_mode = lock.get("git_mode")
        if git_mode is not None:
            git_mode = _require_string(git_mode, f"locks[{path!r}].git_mode")
            if git_mode not in {"100644", "100755"}:
                raise ManifestError(f"locks[{path!r}].git_mode doit valoir 100644 ou 100755")


def _validate_manifest_consistency(data: dict[str, Any]) -> None:
    inventory = data["inventory"]
    rules = data["rules"]
    locks = data["locks"]
    seen = set(inventory)
    for path in inventory:
        rule = _resolve_rule(path, rules)
        if rule is None:
            raise ManifestError(f"inventory contient un chemin sans règle: {path!r}")
        if rule["mode"] == "bytes" and path not in locks:
            raise ManifestError(f"inventory contient un fichier bytes sans verrou: {path!r}")
        if rule["mode"] != "bytes" and path in locks:
            raise ManifestError(f"inventory contient un verrou pour un fichier non bytes: {path!r}")
        if rule["mode"] == "generated" and rule["source"] not in inventory:
            raise ManifestError(
                f"la source générée de {path!r} n'est pas inventoriée: {rule['source']!r}"
            )
    for path in locks:
        if path not in seen:
            raise ManifestError(f"locks contient un chemin absent de inventory: {path!r}")
        rule = _resolve_rule(path, rules)
        if rule is None or rule["mode"] != "bytes":
            raise ManifestError(f"locks contient un chemin non bytes: {path!r}")


def _validate_manifest(data: dict[str, Any]) -> None:
    _validate_manifest_structure(data)
    _validate_manifest_consistency(data)


def _resolve_rule(path: str, rules: Sequence[dict[str, Any]]) -> dict[str, Any] | None:
    for rule in rules:
        kind = rule["kind"]
        if kind == "exact" and path == rule["path"]:
            return rule
        if kind == "prefix" and path.startswith(rule["path"]):
            return rule
    return None


def _tracked_entries(root: Path) -> dict[str, TrackedEntry]:
    raw = _git_bytes(root, "ls-files", "-v", "-s", "-z")
    entries: dict[str, TrackedEntry] = {}
    for record in raw.split(b"\0"):
        if not record:
            continue
        try:
            meta, raw_path = record.split(b"\t", 1)
            parts = meta.decode("ascii").split()
            if len(parts) == 4:
                flag, mode, blob, stage = parts
            elif len(parts) == 3:
                flag, (mode, blob, stage) = None, parts
            else:
                raise ValueError("champs inattendus")
        except (ValueError, UnicodeDecodeError) as exc:
            raise EditionError("sortie de git ls-files illisible") from exc
        path = raw_path.decode("utf-8", "surrogateescape")
        entries[path] = TrackedEntry(path=path, mode=mode, blob=blob, stage=int(stage), flag=flag)
    return entries


def _classify_entries(
    manifest: dict[str, Any],
    entries: dict[str, TrackedEntry],
    *,
    manifest_relative: str,
) -> tuple[dict[str, dict[str, Any]], list[str]]:
    rows: dict[str, dict[str, Any]] = {}
    errors: list[str] = []
    rules = manifest["rules"]
    for path, entry in sorted(entries.items()):
        if path == manifest_relative:
            continue
        if entry.mode not in {"100644", "100755"} or entry.stage != 0:
            errors.append(f"UNSUPPORTED_TRACKED_MODE {path} mode={entry.mode} stage={entry.stage}")
            continue
        if entry.flag is not None and (entry.flag == "S" or entry.flag.islower()):
            errors.append(f"UNSUPPORTED_INDEX_FLAG {path} flag={entry.flag}")
            continue
        rule = _resolve_rule(path, rules)
        if rule is None:
            errors.append(f"UNOWNED_PATH {path}")
            continue
        if rule["mode"] == "generated" and entry.mode != "100644":
            errors.append(f"GENERATED_MODE_UNSUPPORTED {path} mode={entry.mode}")
            continue
        row: dict[str, Any] = {
            "path": path,
            "blob": entry.blob,
            "git_mode": entry.mode,
            "owner": rule["owner"],
            "mode": rule["mode"],
        }
        if rule["mode"] == "generated":
            row["source"] = rule["source"]
        rows[path] = row
    return rows, errors


def _lock_bytes(root: Path, path: str, entry: TrackedEntry) -> dict[str, Any]:
    blob = _git_bytes(root, "cat-file", "blob", entry.blob)
    return {
        "git_blob": entry.blob,
        "git_mode": entry.mode,
        "sha256": _sha256(blob),
        "at_revision": None,
    }


def _revision_lock_matches(root: Path, revision: str, path: str, lock: dict[str, Any]) -> bool:
    if not _git_ok(root, "merge-base", "--is-ancestor", revision, "HEAD"):
        return False
    if not _git_ok(root, "cat-file", "-e", f"{revision}:./{path}"):
        return False
    if _git_text(root, "rev-parse", f"{revision}:./{path}").strip() != lock["git_blob"]:
        return False
    git_mode = lock.get("git_mode")
    if git_mode is None:
        return True
    entry = _git_text(root, "ls-tree", revision, "--", path).split()
    return bool(entry) and entry[0] == git_mode


def _manifest_entry_errors(manifest_relative: str, entry: TrackedEntry) -> list[str]:
    errors: list[str] = []
    if entry.mode != "100644" or entry.stage != 0:
        errors.append(f"MANIFEST_UNSUPPORTED_MODE {manifest_relative}")
    if entry.flag is not None and (entry.flag == "S" or entry.flag.islower()):
        errors.append(f"MANIFEST_UNSUPPORTED_INDEX_FLAG {manifest_relative} flag={entry.flag}")
    return errors


def _check_clean_manifest(root: Path, manifest_relative: str) -> list[str]:
    errors: list[str] = []
    status = _git_bytes(root, "status", "--porcelain", "-z", "--", manifest_relative)
    if status.strip(b"\0"):
        errors.append(f"MANIFEST_DIRTY {manifest_relative}")
    return errors


def _check_reference(root: Path, manifest: dict[str, Any]) -> tuple[bool, list[str]]:
    reference = manifest["edition"]["reference"]
    commit = reference["commit"]
    exists = _git_ok(root, "cat-file", "-e", f"{commit}^{{commit}}")
    status = reference["status"]
    errors: list[str] = []
    if status == "unavailable" and exists:
        errors.append(f"REFERENCE_STATUS_MISMATCH {commit} déclarée indisponible mais résolvable")
    if status == "available" and not exists:
        errors.append(f"REFERENCE_STATUS_MISMATCH {commit} déclarée disponible mais absente")
    return exists, errors


def _verify_inventory(
    root: Path,
    manifest: dict[str, Any],
    entries: dict[str, TrackedEntry],
    manifest_relative: str,
) -> tuple[dict[str, dict[str, Any]], list[str]]:
    errors: list[str] = []
    actual = {path: entry for path, entry in entries.items() if path != manifest_relative}
    expected = set(manifest["inventory"])
    for path in sorted(expected - set(actual)):
        errors.append(f"MISSING_TRACKED_PATH {path}")
    for path in sorted(set(actual) - expected):
        errors.append(f"UNEXPECTED_TRACKED_PATH {path}")

    rows, classify_errors = _classify_entries(manifest, actual, manifest_relative=manifest_relative)
    errors.extend(classify_errors)

    if manifest_relative in manifest["inventory"] or manifest_relative in manifest["locks"]:
        errors.append(f"MANIFEST_SELF_REFERENCE {manifest_relative}")

    for path, row in sorted(rows.items()):
        entry = actual[path]
        rule = _resolve_rule(path, manifest["rules"])
        if rule is None:
            continue
        if row["mode"] == "bytes":
            lock = manifest["locks"].get(path)
            if lock is None:
                errors.append(f"MISSING_LOCK {path}")
                continue
            if lock["git_blob"] != entry.blob:
                errors.append(f"LOCKED_BLOB_MISMATCH {path}")
            if lock.get("git_mode") is not None and lock["git_mode"] != entry.mode:
                errors.append(f"LOCKED_MODE_MISMATCH {path}")
            committed = _git_bytes(root, "cat-file", "blob", entry.blob)
            if _sha256(committed) != lock["sha256"]:
                errors.append(f"LOCKED_SHA256_MISMATCH {path}")
            worktree = root / path
            try:
                worktree_bytes = worktree.read_bytes()
            except OSError:
                errors.append(f"LOCKED_FILE_MISSING {path}")
            else:
                if _sha256(worktree_bytes) != lock["sha256"]:
                    errors.append(f"LOCKED_FILE_MODIFIED {path}")
            at_revision = lock.get("at_revision")
            if at_revision is not None:
                if not _git_ok(root, "cat-file", "-e", f"{at_revision}:./{path}"):
                    errors.append(f"LOCK_AT_REVISION_MISSING {path} {at_revision}")
                elif not _revision_lock_matches(root, at_revision, path, lock):
                    errors.append(f"LOCK_AT_REVISION_MISMATCH {path} {at_revision}")
        elif row["mode"] == "generated":
            source = row["source"]
            if source not in actual:
                errors.append(f"GENERATED_SOURCE_MISSING {path} {source}")
                continue
            if actual[source].blob != entry.blob:
                errors.append(f"GENERATED_FILE_DRIFT {path} source={source}")
                continue
            source_path = root / source
            output_path = root / path
            try:
                if source_path.read_bytes() != output_path.read_bytes():
                    errors.append(f"GENERATED_FILE_DRIFT {path} source={source}")
            except OSError:
                errors.append(f"GENERATED_FILE_MISSING {path} source={source}")
    return rows, errors


def _worktree_drift(root: Path, manifest_relative: str) -> list[str]:
    # Porcelain v1 always names paths relative to the repository, even from a subdirectory.
    prefix = _git_text(root, "rev-parse", "--show-prefix").rstrip("\n")
    records = _git_bytes(
        root, "status", "--porcelain", "-z", "--untracked-files=no", "--", "."
    ).split(b"\0")
    errors: list[str] = []
    index = 0
    while index < len(records):
        record = records[index]
        index += 1
        if len(record) < 4:
            continue
        code = record[:2].decode("ascii", "replace")
        path = record[3:].decode("utf-8", "surrogateescape").removeprefix(prefix)
        if "R" in code or "C" in code:
            index += 1
        if path == manifest_relative:
            continue
        errors.append(f"WORKTREE_DRIFT {path}")
    return errors


def _check_contracts(
    root: Path,
    manifest: dict[str, Any],
    names: Sequence[str] | None,
) -> list[str]:
    contracts = manifest["contracts"]
    selected = list(contracts) if not names else list(names)
    errors: list[str] = []
    for name in selected:
        argv = contracts.get(name)
        if argv is None:
            raise ManifestError(f"contrat inconnu: {name!r}")
        try:
            result = subprocess.run(
                [str(item) for item in argv],
                cwd=root,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                check=False,
            )
        except OSError as exc:
            errors.append(f"CONTRACT_FAILED {name} launch: {exc}")
            continue
        if result.returncode != 0:
            detail = (result.stderr or result.stdout).strip().replace("\n", " ")[:300]
            errors.append(f"CONTRACT_FAILED {name} rc={result.returncode}: {detail}")
    return errors


def verify(
    root: Path,
    manifest_path: Path,
    *,
    require_reference: bool = False,
    contracts: Sequence[str] | None = None,
) -> tuple[int, list[str], dict[str, Any]]:
    errors: list[str] = []
    try:
        manifest = _load_manifest(manifest_path)
        _validate_manifest(manifest)
    except EditionError as exc:
        return EXIT_INVALID, [str(exc)], {}

    try:
        _check_project_root(root)
    except EditionError as exc:
        return EXIT_INVALID, [str(exc)], {}

    manifest_relative = _manifest_relative(root, manifest_path)
    entries = _tracked_entries(root)
    if manifest_relative not in entries:
        errors.append(f"MANIFEST_NOT_TRACKED {manifest_relative}")
    else:
        errors.extend(_manifest_entry_errors(manifest_relative, entries[manifest_relative]))
    errors.extend(_check_clean_manifest(root, manifest_relative))

    edition = manifest["edition"]
    base_commit = edition["base_commit"]
    if not _git_ok(root, "cat-file", "-e", f"{base_commit}^{{commit}}"):
        errors.append(f"EDITION_BASE_UNAVAILABLE {base_commit}")
    elif not _git_ok(root, "merge-base", "--is-ancestor", base_commit, "HEAD"):
        errors.append(f"EDITION_BASE_NOT_ANCESTOR {base_commit}")

    reference_exists, reference_errors = _check_reference(root, manifest)
    errors.extend(reference_errors)

    if contracts is not None:
        errors.extend(_worktree_drift(root, manifest_relative))
        head_before = _git_text(root, "rev-parse", "HEAD").strip()
        try:
            errors.extend(_check_contracts(root, manifest, contracts))
        except EditionError as exc:
            errors.append(str(exc))
        head_after = _git_text(root, "rev-parse", "HEAD").strip()
        if head_after != head_before:
            errors.append(f"HEAD_CHANGED_DURING_CONTRACTS {head_before} {head_after}")
        errors.extend(_check_clean_manifest(root, manifest_relative))
        try:
            reloaded = _load_manifest(manifest_path)
            _validate_manifest(reloaded)
        except EditionError as exc:
            errors.append(str(exc))
        else:
            if reloaded != manifest:
                errors.append(f"MANIFEST_CHANGED_DURING_CONTRACTS {manifest_relative}")
            manifest = reloaded
            entries = _tracked_entries(root)
            if manifest_relative not in entries:
                errors.append(f"MANIFEST_NOT_TRACKED {manifest_relative}")
            else:
                errors.extend(_manifest_entry_errors(manifest_relative, entries[manifest_relative]))
            edition = manifest["edition"]
            base_commit = edition["base_commit"]
            if not _git_ok(root, "cat-file", "-e", f"{base_commit}^{{commit}}"):
                errors.append(f"EDITION_BASE_UNAVAILABLE {base_commit}")
            elif not _git_ok(root, "merge-base", "--is-ancestor", base_commit, "HEAD"):
                errors.append(f"EDITION_BASE_NOT_ANCESTOR {base_commit}")
            reference_exists, reference_errors = _check_reference(root, manifest)
            errors.extend(reference_errors)

    reference_required = (
        require_reference and manifest["edition"]["reference"]["status"] == "unavailable"
    )
    if reference_required:
        errors.append(
            "HISTORICAL_REFERENCE_UNAVAILABLE "
            f"{manifest['edition']['reference']['commit']}: "
            f"{manifest['edition']['reference'].get('reason', '')}"
        )

    rows, inventory_errors = _verify_inventory(root, manifest, entries, manifest_relative)
    errors.extend(inventory_errors)
    errors.extend(_worktree_drift(root, manifest_relative))

    deduplicated = list(dict.fromkeys(errors))
    if reference_required:
        status_label = "reference_unavailable"
    else:
        status_label = "ok" if not deduplicated else "drift"
    status = {
        "status": status_label,
        "reference": {
            "commit": manifest["edition"]["reference"]["commit"],
            "declared": manifest["edition"]["reference"]["status"],
            "available": reference_exists,
        },
        "inventory_count": len(manifest["inventory"]),
        "errors": deduplicated,
    }
    if reference_required:
        return EXIT_REFERENCE, deduplicated, status
    return (EXIT_OK if not deduplicated else EXIT_DRIFT), deduplicated, status


def _snapshot(root: Path, manifest_path: Path) -> dict[str, Any]:
    manifest = _load_manifest(manifest_path)
    _validate_manifest(manifest)
    _check_project_root(root)
    manifest_relative = _manifest_relative(root, manifest_path)
    entries = _tracked_entries(root)
    rows, errors = _classify_entries(manifest, entries, manifest_relative=manifest_relative)
    if errors:
        raise DriftError("; ".join(errors))
    manifest_entry = entries.get(manifest_relative)
    if manifest_entry is None:
        raise ManifestError(f"manifeste non suivi: {manifest_relative}")
    manifest_errors = _manifest_entry_errors(manifest_relative, manifest_entry)
    if manifest_errors:
        raise DriftError("; ".join(manifest_errors))
    paths: list[dict[str, Any]] = []
    for path, row in sorted(rows.items()):
        item: dict[str, Any] = {
            "path": path,
            "owner": row["owner"],
            "mode": row["mode"],
            "git_mode": row["git_mode"],
            "blob": row["blob"],
        }
        if row["mode"] == "bytes":
            lock = manifest["locks"].get(path)
            if lock is None:
                raise ManifestError(f"verrou manquant pour {path}")
            item["sha256"] = lock["sha256"]
            item["git_blob"] = lock["git_blob"]
            item["at_revision"] = lock.get("at_revision")
        elif row["mode"] == "generated":
            item["source"] = row["source"]
            source_entry = entries.get(row["source"])
            item["source_blob"] = source_entry.blob if source_entry else None
        paths.append(item)
    return {
        "schema": SNAPSHOT_SCHEMA,
        "edition": manifest["edition"],
        "manifest": {
            "path": manifest_relative,
            "blob": manifest_entry.blob,
            "dirty": bool(
                _git_text(root, "status", "--porcelain", "--", manifest_relative).strip()
            ),
        },
        "paths": paths,
    }


def _write_manifest(path: Path, manifest: dict[str, Any]) -> None:
    payload = json.dumps(manifest, indent=2, ensure_ascii=False, sort_keys=True) + "\n"
    descriptor, temporary_name = tempfile.mkstemp(
        prefix=f".{path.name}.", suffix=".tmp", dir=path.parent
    )
    temporary = Path(temporary_name)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(payload)
        temporary.chmod(0o644)
        os.replace(temporary, path)
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise


def update(
    root: Path,
    manifest_path: Path,
    *,
    check_only: bool = False,
    at_revision: str | None = None,
) -> tuple[int, list[str]]:
    manifest = _load_manifest(manifest_path)
    _validate_manifest_structure(manifest)
    manifest_relative = _manifest_relative(root, manifest_path)
    entries = _tracked_entries(root)
    actual = {path: entry for path, entry in entries.items() if path != manifest_relative}
    rows, errors = _classify_entries(manifest, actual, manifest_relative=manifest_relative)
    if errors:
        return EXIT_INVALID, errors

    base_commit = manifest["edition"]["base_commit"]
    if not _git_ok(root, "cat-file", "-e", f"{base_commit}^{{commit}}"):
        return EXIT_INVALID, [f"EDITION_BASE_UNAVAILABLE {base_commit}"]

    revision = at_revision
    if revision is not None:
        if COMMIT_RE.fullmatch(revision) is None:
            return EXIT_INVALID, [f"AT_REVISION_INVALID {revision}"]
        if not _git_ok(root, "cat-file", "-e", f"{revision}^{{commit}}"):
            return EXIT_INVALID, [f"AT_REVISION_UNAVAILABLE {revision}"]
        if not _git_ok(root, "merge-base", "--is-ancestor", revision, "HEAD"):
            return EXIT_INVALID, [f"AT_REVISION_NOT_ANCESTOR {revision}"]

    locks: dict[str, dict[str, Any]] = {}
    for path, row in sorted(rows.items()):
        if row["mode"] != "bytes":
            continue
        entry = actual[path]
        previous = manifest["locks"].get(path)
        if (
            previous is not None
            and previous.get("git_blob") == entry.blob
            and previous.get("git_mode") == entry.mode
        ):
            lock = dict(previous)
            lock["sha256"] = _sha256(_git_bytes(root, "cat-file", "blob", entry.blob))
            anchor = lock.get("at_revision")
            if anchor is not None and not _git_ok(root, "cat-file", "-e", f"{anchor}^{{commit}}"):
                errors.append(f"AT_REVISION_UNAVAILABLE {path} {anchor}")
            elif anchor is not None and not _revision_lock_matches(root, anchor, path, lock):
                lock["at_revision"] = None
                if _revision_lock_matches(root, base_commit, path, lock):
                    lock["at_revision"] = base_commit
        else:
            lock = _lock_bytes(root, path, entry)
            if _revision_lock_matches(root, base_commit, path, lock):
                lock["at_revision"] = base_commit
        if revision is not None and lock.get("at_revision") is None:
            if _revision_lock_matches(root, revision, path, lock):
                lock["at_revision"] = revision
            else:
                lock["at_revision"] = None
        locks[path] = lock

    for path, row in rows.items():
        if row["mode"] == "generated" and row["source"] not in actual:
            errors.append(f"GENERATED_SOURCE_MISSING {path} {row['source']}")
    if errors:
        return EXIT_INVALID, errors

    updated = copy.deepcopy(manifest)
    updated["inventory"] = sorted(actual)
    updated["locks"] = locks
    try:
        _validate_manifest(updated)
    except ManifestError as exc:
        return EXIT_INVALID, [str(exc)]
    changed = updated != manifest
    if check_only:
        if changed:
            return EXIT_DRIFT, ["MANIFEST_STALE"]
        return EXIT_OK, []
    if changed:
        _write_manifest(manifest_path, updated)
    return EXIT_OK, []


def _json_dump(data: Any) -> str:
    return json.dumps(data, indent=2, ensure_ascii=False, sort_keys=True) + "\n"


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="verify_edition")
    parser.add_argument("--root", type=Path, default=Path.cwd(), help="répertoire du banc")
    parser.add_argument("--manifest", type=Path, default=None, help="chemin du manifeste")
    subparsers = parser.add_subparsers(dest="command", required=True)

    verify_parser = subparsers.add_parser("verify", help="vérifie l'inventaire et les verrous")
    verify_parser.add_argument("--json", action="store_true")
    verify_parser.add_argument("--require-reference", action="store_true")
    verify_parser.add_argument("--contracts", nargs="*", metavar="NOM")

    inventory_parser = subparsers.add_parser("inventory", help="affiche l'inventaire attribué")
    inventory_parser.add_argument("--json", action="store_true")

    snapshot_parser = subparsers.add_parser("snapshot", help="produit un instantané canonique")
    snapshot_parser.add_argument("--json", action="store_true")

    reference_parser = subparsers.add_parser("reference", help="affiche le statut de référence")
    reference_parser.add_argument("--json", action="store_true")

    update_parser = subparsers.add_parser("update", help="régénère inventaire et verrous")
    update_parser.add_argument("--check", action="store_true")
    update_parser.add_argument("--at-revision", default=None)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    root = args.root.resolve()
    manifest_path = args.manifest or (root / MANIFEST_PATH)
    if not manifest_path.is_absolute():
        manifest_path = root / manifest_path
    try:
        if args.command == "verify":
            code, errors, status = verify(
                root,
                manifest_path,
                require_reference=args.require_reference,
                contracts=args.contracts,
            )
            if args.json:
                if status:
                    sys.stdout.write(_json_dump(status))
                else:
                    label = "reference_unavailable" if code == EXIT_REFERENCE else "invalid"
                    sys.stdout.write(_json_dump({"status": label, "errors": errors}))
            elif code == EXIT_OK:
                sys.stdout.write("edition inventory: OK\n")
            else:
                for error in errors:
                    sys.stderr.write(error + "\n")
            return code
        if args.command == "inventory":
            manifest = _load_manifest(manifest_path)
            _validate_manifest(manifest)
            entries = _tracked_entries(root)
            manifest_relative = _manifest_relative(root, manifest_path)
            rows, errors = _classify_entries(manifest, entries, manifest_relative=manifest_relative)
            if errors:
                for error in errors:
                    sys.stderr.write(error + "\n")
                return EXIT_DRIFT
            if args.json:
                sys.stdout.write(_json_dump([rows[path] for path in sorted(rows)]))
            else:
                for path in sorted(rows):
                    row = rows[path]
                    sys.stdout.write(f"{path}\t{row['owner']}\t{row['mode']}\n")
            return EXIT_OK
        if args.command == "snapshot":
            sys.stdout.write(_json_dump(_snapshot(root, manifest_path)))
            return EXIT_OK
        if args.command == "reference":
            manifest = _load_manifest(manifest_path)
            _validate_manifest(manifest)
            reference = manifest["edition"]["reference"]
            exists = _git_ok(root, "cat-file", "-e", f"{reference['commit']}^{{commit}}")
            consistent = (reference["status"] == "available") == exists
            payload = {
                "commit": reference["commit"],
                "declared": reference["status"],
                "available": exists,
                "consistent": consistent,
                "reason": reference.get("reason"),
            }
            sys.stdout.write(_json_dump(payload))
            return EXIT_OK if consistent else EXIT_DRIFT
        if args.command == "update":
            code, errors = update(
                root,
                manifest_path,
                check_only=args.check,
                at_revision=args.at_revision,
            )
            for error in errors:
                sys.stderr.write(error + "\n")
            if code == EXIT_OK:
                sys.stdout.write("edition manifest: OK\n")
            return code
    except EditionError as exc:
        sys.stderr.write(f"{exc}\n")
        return exc.exit_code
    return EXIT_INVALID


if __name__ == "__main__":
    raise SystemExit(main())
