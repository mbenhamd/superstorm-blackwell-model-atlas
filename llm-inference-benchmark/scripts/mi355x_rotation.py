"""Simulate one full three-workload pass, conditional on successful qualification."""

from __future__ import annotations

import csv
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from apps.engine.constants import DATASETS_SETTINGS_PATH
from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml
from apps.engine.domains.campaigns.dispatch import DispatchProfile
from apps.engine.domains.campaigns.profiles import load_campaign_profiles, workload_issues
from apps.engine.domains.campaigns.rotation import plan_rotation
from scripts.mi355x_context import DEFAULT_SHORTLIST, generate

TASKS = ("chatbot-multiturn", "agentic-code", "unique-prompts")


def simulate() -> dict[str, Any]:
    with DEFAULT_SHORTLIST.open(newline="", encoding="utf-8") as file:
        ids = [r["id"] for r in csv.DictReader(file)]
    base = {p.profile_id: p for p in load_campaign_profiles()}
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / "conditional.csv"
        generate(output_path=path)
        variants = {p.raw["source_profile_id"]: p for p in load_campaign_profiles(path)}
    models = {i: variants.get(i, base[i]) for i in ids}
    registry = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    seconds = {}
    for task in TASKS:
        settings = registry[task].guidellm_overrides
        if settings is None or not settings.max_seconds:
            raise ValueError(f"{task} has no duration budget")
        seconds[task] = int(settings.max_seconds)
    q = []
    for i, p in models.items():
        if (
            not base[i].ready
            or p.tp is None
            or any(workload_issues(p, t, registry[t]) for t in TASKS)
        ):
            raise ValueError(f"unusable candidate {i}")
        q.append(DispatchProfile(i, p.tp, p.launch_digest))
    missing: dict[str, tuple[str, ...]] = {i: TASKS for i in ids}
    groups = []
    ages: dict[tuple[str, str], int] = {}
    while any(missing.values()):
        jobs = plan_rotation(
            q,
            TASKS,
            free=range(8),
            active=set(),
            missing=missing,
            last_success=ages,
            domains={g: g // 4 for g in range(8)},
        )
        if not any(missing[j.profile_id] for j in jobs):
            raise RuntimeError("no progress")
        placements = []
        for job in jobs:
            i = job.profile_id
            p = models[i]
            repeat = not missing[i]
            tasks = missing[i] or (job.task,)
            placements.append(
                dict(
                    source=i,
                    profile=p.profile_id,
                    weights=p.repo,
                    revision=p.revision,
                    engine=p.engine,
                    image=p.image,
                    recipe_sha256=p.launch_digest,
                    context=p.context_cap,
                    requires_long_preflight=i in variants,
                    gpus=job.gpu_ids,
                    tasks=tasks,
                    repeat=repeat,
                )
            )
            for t in tasks:
                ages[i, t] = len(groups) + 1
            missing[i] = ()
        groups.append(placements)
    return dict(
        conditional_on_all_preflights=True,
        concurrency_levels=[1],
        engine_options=["--single-client"],
        weights=len(ids),
        first_pass_pairs=len(ids) * len(TASKS),
        unique_gpu_seconds=sum(p.tp for p in q) * sum(seconds.values()),
        window_seconds_per_group=sum(seconds.values()),
        groups=groups,
    )


if __name__ == "__main__":
    print(json.dumps(simulate(), indent=2))
