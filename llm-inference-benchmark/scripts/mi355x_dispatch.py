"""Plan one scheduler tick for a pinned MI355X shortlist.

This command only emits a plan.  The API/scheduler remains responsible for
claiming cards and launching KServe services.
"""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

from apps.engine.constants import DATASETS_SETTINGS_PATH
from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml
from apps.engine.domains.campaigns.dispatch import select_dispatch
from apps.engine.domains.campaigns.profiles import (
    CampaignProfile,
    load_campaign_profiles,
    workload_issues,
)


def _pairs(values: list[str]) -> tuple[tuple[str, str], ...]:
    result = []
    for value in values:
        profile, separator, task = value.partition(":")
        result.append((profile, task if separator else ""))
    return tuple(result)


def _shortlisted(
    path: Path, tasks: list[str]
) -> tuple[tuple[CampaignProfile, ...], dict[str, tuple[str, ...]]]:
    with path.open(newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    ids = [str(row.get("id") or "").strip() for row in rows]
    if not ids or any(not profile_id for profile_id in ids):
        raise ValueError("shortlist contains an empty profile ID")
    if len(set(ids)) != len(ids):
        raise ValueError("shortlist contains duplicate profile IDs")
    profiles = {profile.profile_id: profile for profile in load_campaign_profiles()}
    unknown = sorted(set(ids) - profiles.keys())
    if unknown:
        raise ValueError("shortlist contains unknown campaign IDs: " + ", ".join(unknown))
    registry = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    selected = []
    eligible: dict[str, tuple[str, ...]] = {}
    for profile_id in ids:
        profile = profiles[profile_id]
        if not profile.ready:
            raise ValueError(
                f"shortlist profile {profile_id} is not ready: {profile.pending_reason}"
            )
        usable = tuple(task for task in tasks if not workload_issues(profile, task, registry[task]))
        if usable:
            eligible[profile_id] = usable
        else:
            continue
        selected.append(profile)
    return tuple(selected), eligible


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--shortlist",
        type=Path,
        default=DATASETS_SETTINGS_PATH.parent / "campaigns" / "mi355x_priority.csv",
    )
    parser.add_argument(
        "--tasks", nargs="+", default=["chatbot-multiturn", "agentic-code", "unique-prompts"]
    )
    parser.add_argument("--free-gpus", type=int)
    parser.add_argument("--free-gpu-ids", nargs="+", type=int)
    parser.add_argument("--done", nargs="*", default=[])
    parser.add_argument("--failed", nargs="*", default=[])
    parser.add_argument("--active", nargs="*", default=[])
    parser.add_argument("--loaded-model", action="append", default=[])
    parser.add_argument("--drain-tp8", action="store_true")
    parser.add_argument(
        "--all-waves",
        action="store_true",
        help="simulate successive equal-duration groups with the same free devices",
    )
    args = parser.parse_args()
    if args.free_gpus is None and args.free_gpu_ids is None:
        parser.error("one of --free-gpus or --free-gpu-ids is required")
    try:
        profiles, eligible = _shortlisted(args.shortlist, args.tasks)
    except (OSError, KeyError, ValueError) as exc:
        parser.error(str(exc))
    completed = list(_pairs(args.done))
    loaded = args.loaded_model
    waves = []
    while True:
        try:
            assignments = select_dispatch(
                profiles,
                args.tasks,
                free_gpus=args.free_gpus,
                free_gpu_ids=args.free_gpu_ids,
                completed=completed,
                failed=_pairs(args.failed),
                active=_pairs(args.active),
                loaded_models=loaded,
                drain_tp8=args.drain_tp8,
                eligible_tasks=eligible,
            )
        except ValueError as exc:
            parser.error(str(exc))
        batch = [assignment.__dict__ for assignment in assignments]
        if not args.all_waves:
            print(json.dumps(batch, indent=2))
            return
        if not assignments:
            break
        waves.append(batch)
        completed.extend(item.key for item in assignments)
        loaded = [item.model_key for item in assignments]
    print(json.dumps(waves, indent=2))


if __name__ == "__main__":
    main()
