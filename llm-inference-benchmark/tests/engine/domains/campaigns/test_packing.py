"""Contrôle du plan de placement sans serveur ni allocation GPU."""

from __future__ import annotations

import csv
import io
import itertools
import sys
from collections import Counter
from functools import cache

import pytest

from apps.engine.constants import DATASETS_SETTINGS_PATH
from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml
from apps.engine.domains.campaigns.packing import campaign_plan
from apps.engine.domains.campaigns.profiles import (
    load_campaign_profile,
    load_campaign_profiles,
    outside_mi355x_campaign,
)
from apps.engine.domains.scheduling.grid import validate_cell_bounds
from scripts.mi355x import main

PROFILES = load_campaign_profiles()
REGISTRY = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
SMOKE = "unique-prompts-smoke"
CHAT = "chatbot-multiturn"


def test_full_campaign_reaches_bound_without_changing_any_recipe() -> None:
    base = campaign_plan(PROFILES, REGISTRY, SMOKE)
    assert base["primary_runs"] == 87 and base["extra_runs"] == 0
    assert base["primary_slots"] == base["used_slots"] == 390
    assert base["minimum_waves"] == len(base["waves"]) == 49
    assert Counter(w["free"] for w in base["waves"]) == {0: 48, 2: 1}
    plan = campaign_plan(PROFILES, REGISTRY, SMOKE, fill_with=CHAT)
    assert plan["used_slots"] == plan["total_slots"] == 392
    assert plan["extra_runs"] == 1
    assert plan["waves"][0]["jobs"][0]["profile"] == "MI-001"
    assert plan["waves"][1]["jobs"][0]["profile"] == "MI-102"
    assert plan == campaign_plan(PROFILES[::-1], REGISTRY, SMOKE, fill_with=CHAT)
    by_id = {p.profile_id: p for p in PROFILES if p.ready}
    seen = set()
    for col, wave in enumerate(plan["waves"]):
        assert wave["used"] == 8 and wave["free"] == 0
        rows: set[int] = set()
        for job in wave["jobs"]:
            key = job["profile"], job["dataset"]
            assert key not in seen
            if job["dataset"] == CHAT:
                assert key == ("MI-016", CHAT) and ("MI-016", SMOKE) in seen
            seen.add(key)
            p = by_id[job["profile"]]
            assert p.tp == job["tp"] and p.launch_digest == job["recipe_sha256"]
            assert job["grid_col"] == col
            validate_cell_bounds(job["tp"], job["grid_row"], col)
            block = set(range(job["grid_row"], job["grid_row"] + job["tp"]))
            assert rows.isdisjoint(block)
            rows.update(block)
        assert rows == set(range(8))
    assert {name for name, dataset in seen if dataset == SMOKE} == set(by_id)
    assert set(plan["excluded"]) == {p.profile_id for p in PROFILES if not p.ready}


def test_variable_capacity_remaining_and_workload_eligibility() -> None:
    plan = campaign_plan(PROFILES, REGISTRY, SMOKE, gpus=4, done=["MI-009"])
    assert plan["primary_runs"] == 54 and plan["minimum_waves"] == 34
    assert "MI-009" in plan["excluded"] and "MI-001" in plan["excluded"]
    assert all(w["used"] <= 4 for w in plan["waves"])
    long = campaign_plan(PROFILES, REGISTRY, "agentic-code-long-v3", fill_with=CHAT)
    assert long["primary_runs"] == long["minimum_waves"] == 12
    assert long["extra_runs"] == 0
    empty = campaign_plan(PROFILES, REGISTRY, "agentic-code", gpus=4)
    assert empty["waves"] == [] and empty["total_slots"] == 0
    small = ["MI-009", "MI-016", "MI-017", "MI-026", "MI-078"]
    grouped = campaign_plan(PROFILES, REGISTRY, SMOKE, only=small)
    assert [j["tp"] for j in grouped["waves"][0]["jobs"]] == [4, 2, 1, 1]
    solo = campaign_plan(PROFILES, REGISTRY, SMOKE, only=small, isolated=True)
    assert len(solo["waves"]) == 4 and all(len(w["jobs"]) == 1 for w in solo["waves"])
    with pytest.raises(ValueError):
        campaign_plan(PROFILES, REGISTRY, SMOKE, only=["MI-056"])
    with pytest.raises(ValueError):
        campaign_plan(PROFILES, REGISTRY, SMOKE, only=["MI-009", "MI-009"])
    with pytest.raises(ValueError):
        campaign_plan(PROFILES, REGISTRY, SMOKE, fill_with=SMOKE)
    with pytest.raises(ValueError):
        campaign_plan(PROFILES, REGISTRY, SMOKE, isolated=True, fill_with=CHAT)
    with pytest.raises(ValueError):
        campaign_plan(PROFILES, REGISTRY, "absent")
    for gpus in (0, 9, True):
        with pytest.raises(ValueError):
            campaign_plan(PROFILES, REGISTRY, SMOKE, gpus=gpus)


def test_minimum_waves_against_exhaustive_search() -> None:
    # Oracle indépendant : essayer tous les groupes possibles contenant le
    # premier élément, sans hypothèse sur l'ordre des largeurs.
    @cache
    def optimum(widths: tuple[int, ...], capacity: int) -> int:
        if not widths:
            return 0
        rest = widths[1:]
        return 1 + min(
            optimum(tuple(w for i, w in enumerate(rest) if i not in group), capacity)
            for size in range(len(rest) + 1)
            for group in itertools.combinations(range(len(rest)), size)
            if widths[0] + sum(rest[i] for i in group) <= capacity
        )

    for capacity in range(1, 9):
        sizes = [k for k in (1, 2, 4, 8) if k <= capacity]
        pools = {k: [p for p in PROFILES if p.ready and p.tp == k] for k in sizes}
        for counts in itertools.product(range(4), repeat=len(sizes)):
            profiles = [p for k, n in zip(sizes, counts, strict=True) for p in pools[k][:n]]
            widths = tuple(p.tp or 0 for p in profiles)
            plan = campaign_plan(profiles, REGISTRY, SMOKE, gpus=capacity)
            assert len(plan["waves"]) == optimum(widths, capacity)


def test_pruned_profiles_and_cli_csv(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    for name in (
        "zai-org/GLM-5.2",
        "amd/GLM-5.2-Quark",
        "RedHatAI/Inkling-2-Mini",
        "thinkingmachines/Inkling",
        "other/Inkling-MXFP4",
        "lightseekorg/Inkling-MXFP4-preview",
        "Qwen/Qwen3.8-Flash-Next-FP8",
    ):
        assert outside_mi355x_campaign(name)
    assert not outside_mi355x_campaign("lightseekorg/Inkling-MXFP4")
    for name in ("zai-org/GLM-5.3-Flash", "Qwen/Qwen3.8-27B-FP8", "Qwen/Qwen4-35B-A3B"):
        assert not outside_mi355x_campaign(name)
    for index in (*range(56, 64), 75, 81):
        with pytest.raises(ValueError, match="inconnu"):
            load_campaign_profile(f"MI-{index:03d}")
    monkeypatch.setattr(sys, "argv", ["mi355x", "--plan", "--fill-with", CHAT, "--csv"])
    main()
    out = capsys.readouterr()
    assert len(list(csv.DictReader(io.StringIO(out.out)))) == 88
    assert "392/392" in out.err
