"""Select matched MI355X runtime recipes and archive reproducible lab inputs."""

from __future__ import annotations

import csv
import hashlib
import re
from collections.abc import Mapping, Sequence
from pathlib import Path
from tempfile import TemporaryDirectory

import yaml

from apps.engine.domains.campaigns.profiles import CampaignProfile, load_campaign_profiles
from scripts.mi355x_context import DEFAULT_SHORTLIST, generate

# Alternate -> primary. Matching weights and width do not isolate an engine effect.
PAIRS = {
    "MI-102": "MI-004",  # DeepSeek 1017, target-only versus DSpark K5
    "MI-015": "MI-014",  # Qwen FP8, EAGLE versus MTP
    "MI-027": "MI-026",  # Gemma BF16
    "MI-030": "MI-028",  # Gemma FP8 block
    "MI-041": "MI-040",  # GLM Flash, Red Hat, EAGLE versus MTP
    "MI-035": "MI-103",  # GLM Flash, publisher
    "MI-052": "MI-051",  # GLM, Red Hat, EAGLE versus MTP
    "MI-046": "MI-104",  # GLM, publisher
    "MI-069": "MI-070",  # Kimi, target-only
    "MI-089": "MI-087",  # Mistral Small
    "MI-093": "MI-091",  # Mistral Medium
}


def check_pair(primary: CampaignProfile, alternate: CampaignProfile) -> None:
    """Compare declared launch dimensions before any long-context change."""

    def shape(p: CampaignProfile) -> tuple[object, ...]:
        return p.repo, p.revision, p.tp, p.context_cap, p.max_sequences, p.quantization

    if (
        not primary.ready
        or not alternate.ready
        or {primary.engine, alternate.engine} != {"sglang", "vllm"}
        or shape(primary) != shape(alternate)
        or not primary.tp
        or not primary.context_cap
        or not primary.max_sequences
    ):
        raise ValueError(f"incompatible recipes {primary.profile_id}, {alternate.profile_id}")


def prepare(output: Path) -> dict[str, CampaignProfile]:
    """Build the combined opt-in file. Return effective recipes keyed by base ID."""
    profiles = {p.profile_id: p for p in load_campaign_profiles()}
    with DEFAULT_SHORTLIST.open(encoding="utf-8", newline="") as stream:
        selected = [r["id"] for r in csv.DictReader(stream)]
    if not set(PAIRS.values()) <= set(selected) or set(PAIRS).intersection(selected):
        raise ValueError("alternates require a distinct primary from the shortlist")
    for other, source in PAIRS.items():
        check_pair(profiles[source], profiles[other])
    ids = [*selected, *PAIRS]
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / "selection.csv"
        with path.open("w", newline="", encoding="utf-8") as file:
            writer = csv.writer(file)
            writer.writerow(["id", "rationale", "source_url"])
            writer.writerows((i, "", "") for i in ids)
        generate(shortlist_path=path, output_path=output)
    variants = {p.raw["source_profile_id"]: p for p in load_campaign_profiles(output)}
    return {i: variants.get(i, profiles[i]) for i in ids}


def select_peers(
    available: Sequence[str],
    active: set[str],
    missing: Mapping[str, Sequence[str]],
    latest: Mapping[str, int],
) -> list[str]:
    """Run one runtime per weight. Prefer first coverage, then the older repeat."""
    selected = set(available)
    for alternate, primary in PAIRS.items():
        if primary in active or alternate in active:
            selected.difference_update({primary, alternate} - active)
        elif primary in selected and alternate in selected:
            if missing[primary]:
                selected.remove(alternate)
            elif missing[alternate] or latest[alternate] < latest[primary]:
                selected.remove(primary)
            else:
                selected.remove(alternate)
    return [i for i in available if i in selected]


def lab_yaml(profile: CampaignProfile) -> bytes:
    """Serialize a reviewed campaign recipe for a private, standalone lab garage."""
    if not re.fullmatch(r"[a-f0-9]{40}", profile.revision) or not re.fullmatch(
        r"[^@\s]+@sha256:[a-f0-9]{64}", profile.image
    ):
        raise ValueError("immutable weight and image references required")
    if profile.engine not in {"sglang", "vllm"} or not profile.tp or not profile.context_cap:
        raise ValueError("missing lab launch dimensions")
    payload = {
        "format": "mi355x-lab-v1",
        "campaign_recipe_sha256": profile.launch_digest,
        "profile": profile.profile_id,
        "repo": profile.repo,
        "revision": profile.revision,
        "image": profile.image,
        "engine": profile.engine,
        "command": [profile.entrypoint],
        "args": list(profile.args),
        "env": dict(sorted(profile.env.items())),
        "tp": profile.tp,
        "context": profile.context_cap,
        "max_sequences": profile.max_sequences,
    }
    return yaml.safe_dump(payload, sort_keys=False, width=4096).encode()


def archive(root: Path, digest: str, payload: bytes) -> str:
    """Create only, rejecting a conflicting or edited archive on any later pass."""
    if not re.fullmatch(r"[a-f0-9]{64}", digest):
        raise ValueError("invalid recipe digest")
    dest = root / digest / "manifest.yaml"
    dest.parent.mkdir(parents=True, exist_ok=True)
    try:
        with dest.open("xb") as file:
            file.write(payload)
    except FileExistsError:
        if dest.read_bytes() != payload:
            raise ValueError("archived recipe bytes changed") from None
    return hashlib.sha256(payload).hexdigest()
