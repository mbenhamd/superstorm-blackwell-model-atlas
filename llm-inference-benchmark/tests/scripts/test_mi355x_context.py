from __future__ import annotations

import csv
import json
from pathlib import Path

import pytest

from apps.engine.constants import DATASETS_SETTINGS_PATH
from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml
from apps.engine.domains.campaigns.profiles import load_campaign_profiles, workload_issues
from scripts.mi355x_context import (
    DEFAULT_CAMPAIGN,
    DEFAULT_CONTEXT_CAP,
    DEFAULT_SHORTLIST,
    generate,
)


def test_generates_twenty_long_context_rows_without_touching_inputs(tmp_path: Path) -> None:
    output = tmp_path / "context.csv"
    rows = generate(output_path=output)

    assert len(rows) == 20
    sources = {p.profile_id: p for p in load_campaign_profiles()}
    with DEFAULT_SHORTLIST.open() as handle:
        expected = {
            r["id"] for r in csv.DictReader(handle) if sources[r["id"]].context_cap == 16384
        }
    assert {row["source_profile_id"] for row in rows} == expected
    for row in rows:
        source = sources[row["source_profile_id"]]
        assert row["revision"] == source.revision and row["image"] == source.image
        assert (
            sum(a != b for a, b in zip(json.loads(row["args_json"]), source.args, strict=True)) == 1
        )
    assert all(row["id"].endswith(f"-LC{DEFAULT_CONTEXT_CAP}") for row in rows)
    assert all(row["scope"] == "context opt-in" for row in rows)
    assert all(row["opt_in"] == "true" for row in rows)
    assert all("source_profile_id=" in row["notes"] for row in rows)
    assert all("pending preflight" in row["notes"] for row in rows)

    profiles = load_campaign_profiles(output)
    assert len(profiles) == 20
    assert all(not profile.ready for profile in profiles)
    assert all("preflight" in profile.pending_reason for profile in profiles)

    datasets = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    # These are three bounded workloads admitted by the 163,840-token opt-in
    # cap.  The long replay has a 237,056-token worst case and must stay
    # excluded until a larger cap is generated explicitly.
    names = ("agentic-code", "unique-prompts", "chatbot-multiturn")
    for profile in profiles:
        assert profile.context_cap == DEFAULT_CONTEXT_CAP
        assert all(not workload_issues(profile, name, datasets[name]) for name in names)
        assert workload_issues(profile, "agentic-code-long-v3", datasets["agentic-code-long-v3"])


def test_context_argument_is_rewritten_for_vllm_and_sglang(tmp_path: Path) -> None:
    output = tmp_path / "context.csv"
    generate(output_path=output)
    with output.open(newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))

    for row in rows:
        args = json.loads(row["args_json"])
        flag = "--context-length" if row["engine"] == "sglang" else "--max-model-len"
        assert args.count(flag) == 1
        assert args[args.index(flag) + 1] == str(DEFAULT_CONTEXT_CAP)


def test_generation_never_overwrites_a_reviewed_campaign_or_an_existing_file(tmp_path):
    with pytest.raises(ValueError, match="separate"):
        generate(output_path=DEFAULT_CAMPAIGN)
    out = tmp_path / "old.csv"
    out.write_text("unchanged")
    with pytest.raises(FileExistsError):
        generate(output_path=out)
    assert out.read_text() == "unchanged"
