"""Build an offline models document from a pinned research atlas without touching a DB."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
from collections import defaultdict
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any

from apps.engine.models.model_catalog import ModelCard, normalize_model_key

SOURCE = "atlas-projection-v1"
SHA = re.compile(r"[0-9a-f]{40}")
Record = dict[str, Any]


def _unique(records: list[Record], field: str) -> dict[str, Record]:
    result = {}
    for record in records:
        key = record[field]
        if not isinstance(key, str) or not key or key in result:
            raise ValueError(f"Empty or duplicate {field}: {key!r}")
        result[key] = record
    return result


def _identity(item: Record, field: str = "revision") -> tuple[str, str]:
    repo, revision = item["hf_id"], item[field]
    if not isinstance(repo, str) or not repo.strip() or not SHA.fullmatch(revision or ""):
        raise ValueError(f"Incomplete artifact identity: {repo!r}")
    return repo, revision


def _readme(model: Record, read: Callable[[str], bytes]) -> str | None:
    pin = model.get("huggingface_readme")
    if not pin:
        return None
    if _identity(pin) != _identity(model):
        raise ValueError(f"README revision mismatch: {model['key']}")
    return _verified_text(pin, read)


def _verified_text(pin: Record, read: Callable[[str], bytes]) -> str:
    _identity(pin)
    path = pin["path"]
    if not path.startswith("companies/") or ".." in Path(path).parts:
        raise ValueError("Invalid publisher README path")
    data = read(path)
    if hashlib.sha256(data).hexdigest() != pin["sha256"]:
        raise ValueError(f"README digest mismatch: {pin['hf_id']}")
    return data.decode("utf-8")


def project(commit: str, read: Callable[[str], bytes]) -> Record:
    """Map source records explicitly. No inferred deployment or manufactured weight."""
    if not SHA.fullmatch(commit):
        raise ValueError("Supply the full 40-character atlas commit")
    return _project(
        commit,
        json.loads(read("catalog/models.json")),
        json.loads(read("catalog/configurations.json")),
        read,
    )


def _project(
    commit: str, doc: Record, configs: list[Record], read: Callable[[str], bytes]
) -> Record:
    if doc["schema_version"] != 1:
        raise ValueError("Unsupported atlas schema")
    models = _unique(doc["models"], "key")
    if not models:
        raise ValueError("Empty model catalog")
    checkpoints = _unique(doc["mi355x_checkpoints"]["records"], "key")
    configurations = _unique(configs, "id")
    names: set[str] = set()
    owners: dict[str, str] = {}
    by_model: dict[str, list[Record]] = defaultdict(list)
    for key, model in models.items():
        _identity(model)
        variants = _unique(model["variants"], "key")
        for variant in variants.values():
            if variant.get("hf_id") is not None:
                _identity(variant)
            elif variant.get("revision") is not None:
                raise ValueError(f"Unpublished variant with a revision: {key}")
        if not any(
            (v.get("hf_id"), v.get("revision")) == _identity(model) for v in variants.values()
        ):
            raise ValueError(f"Target missing from variants: {key}")
        for label in (key, *(model.get("lookup_aliases") or [])):
            normalized = normalize_model_key(label)
            if not normalized or normalized in names:
                raise ValueError(f"Ambiguous lookup: {label}")
            names.add(normalized)
        for pin in model.get("mi355x_checkpoint_keys") or []:
            if pin in owners or pin not in checkpoints:
                raise ValueError(f"Unknown or repeated checkpoint: {pin}")
            owners[pin] = key
    if owners.keys() != checkpoints.keys():
        raise ValueError("Orphan checkpoint")
    for config_id, config in configurations.items():
        key = config["model_key"]
        if key not in models or config.get("tested_on_target") is not False:
            raise ValueError(f"Expected an unmeasured reference: {config_id}")
        platform = config.get("hardware_platform", "nvidia-b300")
        if platform not in ("nvidia-b300", "amd-mi355x"):
            raise ValueError(f"Unknown hardware platform: {config_id}")
        identity = _identity(config, "model_revision")
        pin = config.get("checkpoint_key")
        if pin:
            if (
                platform != "amd-mi355x"
                or owners.get(pin) != key
                or _identity(checkpoints[pin]) != identity
                or config_id not in checkpoints[pin]["configuration_ids"]
            ):
                raise ValueError(f"Checkpoint mismatch: {config_id}")
        else:
            variants = _unique(models[key]["variants"], "key")
            variant = variants.get(config["variant"])
            if not variant or identity[0] != variant.get("hf_id"):
                raise ValueError(f"Artifact mismatch: {config_id}")
            if identity != _identity(variant):
                # Historical Flash Next probes predate the AMD checkpoint directory.
                if not (
                    platform == "amd-mi355x"
                    and key == "qwen3.8-flash-next"
                    and config["status"] == "compatibility-probe"
                    and identity
                    == ("Qwen/Qwen3.8-Flash-Next-FP8", "7fb48d708ca6cd8eeed8f4db0433be18af96984f")
                ):
                    raise ValueError(f"Revision mismatch: {config_id}")
        by_model[key].append({**config, "hardware_platform": platform, "evidence": "reference"})
    for pin, record in checkpoints.items():
        _identity(record)
        linked = [x["id"] for x in by_model[owners[pin]] if x.get("checkpoint_key") == pin]
        if sorted(linked) != sorted(record["configuration_ids"]):
            raise ValueError(f"Checkpoint links disagree: {pin}")
    envelope = {"schema_version": 1, "as_of": doc["as_of"], "atlas_commit": commit}
    cards = []
    for key, model in models.items():
        raw = {
            **model,
            "reference_configurations": by_model[key],
            "checkpoints": [checkpoints[p] for p in (model.get("mi355x_checkpoint_keys") or [])],
        }
        variants = [
            {
                "key": v["key"],
                "precision": v["precision"],
                "status": v["status"],
                "hf_id": v.get("hf_id"),
                "revision": v.get("revision"),
            }
            for v in model["variants"]
        ]
        card = ModelCard.model_validate(
            {
                **{field: model.get(field) for field in ModelCard.model_fields},
                **envelope,
                "context_tokens": model["context"],
                "variants": variants,
                "engine_reviews": (model.get("latest_stable_review") or {}).get("engines") or {},
                "readme_md": _readme(model, read),
                "additional_readmes": [
                    {
                        **pin,
                        "name": Path(pin["path"]).parent.name,
                        "content": _verified_text(pin, read),
                    }
                    for pin in (model.get("additional_huggingface_readmes") or [])
                ],
                "raw": raw,
            }
        )
        cards.append(card.model_dump(mode="json"))
    return {**envelope, "source": SOURCE, "models": cards}


def validate_projection(document: Mapping[str, Any]) -> None:
    """Replay the same relationship and digest checks from a portable document."""
    commit = document["atlas_commit"]
    if not SHA.fullmatch(commit):
        raise ValueError("Invalid atlas commit")
    models, checkpoints, configs = [], [], []
    files: dict[str, bytes] = {}
    for card in document["models"]:
        raw = dict(card["raw"])
        checkpoints.extend(raw.pop("checkpoints"))
        configs.extend(raw.pop("reference_configurations"))
        models.append(raw)
        if pin := raw.get("huggingface_readme"):
            files[pin["path"]] = card["readme_md"].encode()
        for additional in card["additional_readmes"]:
            files[additional["path"]] = additional["content"].encode()
    source = {
        "schema_version": document["schema_version"],
        "as_of": document["as_of"],
        "models": models,
        "mi355x_checkpoints": {"records": checkpoints},
    }
    rebuilt = _project(commit, source, configs, files.__getitem__)
    if rebuilt != document:
        raise ValueError("Inconsistent projected models, references or provenance")


def from_git(repo: Path, commit: str) -> Record:
    def read(path: str) -> bytes:
        return subprocess.check_output(
            ["git", "-C", str(repo), "cat-file", "blob", f"{commit}:{path}"]
        )

    return project(commit, read)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, required=True)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--output", type=Path, help="New file only. Omit for a validation dry run.")
    args = parser.parse_args()
    document = from_git(args.repo, args.commit)
    encoded = json.dumps(document, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    if args.output:
        with args.output.open("x", encoding="utf-8") as output:
            output.write(encoded)
    digest = hashlib.sha256(encoded.encode()).hexdigest()
    print(f"{len(document['models'])} models at {args.commit}, sha256={digest}")


if __name__ == "__main__":
    main()
