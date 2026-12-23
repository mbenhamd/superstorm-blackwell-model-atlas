"""Inspect MI355X candidates, render a KServe fragment or check a saved manifest offline."""

from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path
from typing import Any

import yaml

from apps.engine.constants import DATASETS_SETTINGS_PATH
from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml
from apps.engine.domains.benchmarks.deployments import read_and_parse_deployment_file
from apps.engine.domains.campaigns.launch import launch_sha256
from apps.engine.domains.campaigns.packing import campaign_plan
from apps.engine.domains.campaigns.profiles import (
    CampaignProfile,
    campaign_summary,
    load_campaign_profile,
    load_campaign_profiles,
    outside_mi355x_campaign,
    resolve_campaign_recipe,
)
from apps.engine.models.run_identity import parse_runtime


def predictor_fragment(profile: CampaignProfile, runtime: str) -> dict[str, Any]:
    """Only the portable fields. The platform supplies storage, probes and routing."""
    if not profile.ready:
        raise ValueError(f"{profile.profile_id}: {profile.pending_reason}")
    parsed = parse_runtime(runtime)
    if parsed is None or parsed.engine != profile.engine_family:
        raise ValueError(f"{profile.profile_id}: incompatible runtime version")
    gpu = {"amd.com/gpu": str(profile.tp)}
    return {
        "metadata": {
            "annotations": {
                "benchmark.io/gpu-product": "MI355X",
                "benchmark.io/model-repo": profile.repo,
                "benchmark.io/model-revision": profile.revision,
                "benchmark.io/runtime-version": runtime,
            }
        },
        "spec": {
            "predictor": {
                "minReplicas": 1,
                "maxReplicas": 1,
                "containers": [
                    {
                        "name": "kserve-container",
                        "image": profile.image,
                        "command": [profile.entrypoint],
                        "args": list(profile.args),
                        "env": [{"name": k, "value": v} for k, v in sorted(profile.env.items())],
                        "resources": {"requests": gpu, "limits": dict(gpu)},
                    }
                ],
            }
        },
    }


def match_atlas(path: Path, profiles: tuple[CampaignProfile, ...]) -> dict[str, str]:
    """Compare exact launches. A mirror, different TP or changed flag is a new candidate."""
    candidates = [p for p in profiles if p.ready]
    references = json.loads(path.read_text(encoding="utf-8"))
    matches = {}
    for ref in references:
        if ref.get("hardware_platform") != "amd-mi355x":
            continue
        if outside_mi355x_campaign(ref["hf_id"]):
            continue
        key = ref["id"]
        digest = launch_sha256(
            ref["hf_id"],
            ref["model_revision"],
            ref["engine_image"],
            [ref["engine_entrypoint"]],
            ref["engine_args"],
            ref["engine_env"],
        )
        ids = [
            p.profile_id
            for p in candidates
            if p.launch_digest == digest
            and p.engine == ref["engine"]
            and p.tp == ref["gpu_count"] == ref["tensor_parallel_size"]
            and p.context_cap == ref["context_cap"]
            and ref["data_parallel_size"] == 1
        ]
        if len(ids) != 1 or key in matches:
            raise ValueError(f"{key}: expected one exact campaign match")
        matches[key] = ids[0]
    if not matches:
        raise ValueError("no amd-mi355x references")
    return matches


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", help="MI-001, MI-102, …")
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--plan", action="store_true", help="pack one workload into GPU groups")
    parser.add_argument("--gpus", type=int, help="available GPUs, 1 to 8 (default 8)")
    parser.add_argument("--dataset", help="primary workload (default unique-prompts-smoke)")
    parser.add_argument("--fill-with", help="use spare slots for this second workload")
    parser.add_argument("--isolated", action="store_true", help="one profile at a time")
    parser.add_argument("--only", nargs="+", help="restrict plan to these profile IDs")
    parser.add_argument("--done", nargs="+", help="omit completed or unavailable profile IDs")
    parser.add_argument("--csv", action="store_true", help="write the plan as CSV to stdout")
    action.add_argument("--atlas", type=Path, help="path to catalog/configurations.json")
    action.add_argument("--manifest", type=Path, help="private KServe YAML to verify")
    action.add_argument("--runtime-version", help="observed runtime for the YAML fragment")
    args = parser.parse_args()
    if args.plan and args.profile:
        parser.error("use --only to select profiles for --plan")
    if not args.plan and any(
        (
            args.gpus is not None,
            args.dataset,
            args.fill_with,
            args.isolated,
            args.only,
            args.done,
            args.csv,
        )
    ):
        parser.error("planning options require --plan")
    if args.atlas and args.profile:
        parser.error("--atlas checks the entire campaign")
    if (args.manifest or args.runtime_version is not None) and not args.profile:
        parser.error("--profile is required")
    try:
        if args.profile:
            profile = load_campaign_profile(args.profile)
            if args.manifest:
                metadata = read_and_parse_deployment_file(args.manifest)
                metadata, profile = resolve_campaign_recipe(metadata, args.profile)
                print(f"{profile.profile_id} manifest_sha256={metadata.manifest_sha256}")
                print(f"campaign_recipe_sha256={profile.launch_digest}")
            elif args.runtime_version is not None:
                print(
                    yaml.safe_dump(
                        predictor_fragment(profile, args.runtime_version), sort_keys=False
                    ),
                    end="",
                )
            else:
                details = profile.as_dict(load_datasets_from_yml(DATASETS_SETTINGS_PATH))
                print(json.dumps(details, ensure_ascii=False, indent=2))
            return
        profiles = load_campaign_profiles()
        if args.plan:
            plan = campaign_plan(
                profiles,
                load_datasets_from_yml(DATASETS_SETTINGS_PATH),
                args.dataset or "unique-prompts-smoke",
                gpus=8 if args.gpus is None else args.gpus,
                only=args.only,
                done=args.done or (),
                isolated=args.isolated,
                fill_with=args.fill_with,
            )
            if args.csv:
                fields = [
                    "wave",
                    "used",
                    "free",
                    "profile",
                    "dataset",
                    "repo",
                    "engine",
                    "tp",
                    "grid_row",
                    "grid_col",
                    "context",
                    "recipe_sha256",
                ]
                writer = csv.DictWriter(sys.stdout, fieldnames=fields, lineterminator="\n")
                writer.writeheader()
                for wave in plan["waves"]:
                    for job in wave["jobs"]:
                        writer.writerow(
                            {
                                "wave": wave["wave"],
                                "used": wave["used"],
                                "free": wave["free"],
                                **job,
                            }
                        )
                print(
                    f"{plan['primary_runs']} primary, {plan['extra_runs']} extra, "
                    f"{len(plan['excluded'])} excluded, {plan['minimum_waves']} waves, "
                    f"{plan['used_slots']}/{plan['total_slots']} GPU slots",
                    file=sys.stderr,
                )
            else:
                print(json.dumps(plan, ensure_ascii=False, indent=2))
            return
        report = campaign_summary(profiles)
        if args.atlas:
            report["atlas_matches"] = match_atlas(args.atlas, profiles)
        print(json.dumps(report, ensure_ascii=False, indent=2))
    except (ValueError, KeyError, OSError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
