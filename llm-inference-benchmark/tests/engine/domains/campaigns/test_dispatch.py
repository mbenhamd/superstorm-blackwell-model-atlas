"""Pure tests for live campaign dispatch."""

import json
import sys

from apps.engine.domains.campaigns.dispatch import DispatchProfile, select_dispatch
from scripts.mi355x_dispatch import main


def test_dispatch_fills_eight_rows_without_duplicate_profile() -> None:
    profiles = [
        DispatchProfile("tp4", 4, "vllm-a"),
        DispatchProfile("tp2", 2, "vllm-b"),
        DispatchProfile("tp1", 1, "vllm-c"),
        DispatchProfile("tp8", 8, "vllm-d"),
    ]
    picked = select_dispatch(profiles, ("coding", "chat", "long"), free_gpus=8)
    assert sum(job.tp for job in picked) == 8
    assert len({job.profile_id for job in picked}) == len(picked)
    assert [job.profile_id for job in picked] == ["tp8"]


def test_dispatch_prefers_loaded_recipe_and_keeps_three_tasks_sequential() -> None:
    profile = DispatchProfile("recipe", 4, "loaded")
    other = DispatchProfile("other", 4, "cold")
    one = select_dispatch([profile, other], ["a", "b", "c"], free_gpus=4, loaded_models=["loaded"])
    assert one[0].profile_id == "recipe"
    two = select_dispatch(
        [profile, other],
        ["a", "b", "c"],
        free_gpus=4,
        loaded_models=["loaded"],
        active=[{"profile_id": "recipe", "task": "a"}],
        completed=[("recipe", "b")],
    )
    assert two[0].key == ("other", "a")


def test_dispatch_prevents_tp8_starvation_on_full_capacity() -> None:
    profiles = [
        DispatchProfile("small-a", 4),
        DispatchProfile("small-b", 4),
        DispatchProfile("wide", 8),
    ]
    picked = select_dispatch(profiles, ["task"], free_gpus=8)
    assert [job.profile_id for job in picked] == ["wide"]


def test_dispatch_maximizes_capacity_and_is_deterministic() -> None:
    profiles = [DispatchProfile("four", 4), DispatchProfile("two", 2), DispatchProfile("one", 1)]
    first = select_dispatch(profiles, ["task"], free_gpus=7)
    second = select_dispatch(tuple(reversed(profiles)), ["task"], free_gpus=7)
    assert first == second
    assert sum(job.tp for job in first) == 7


def test_dispatch_rejects_bad_capacity_and_profile() -> None:
    try:
        select_dispatch([], ["task"], free_gpus=9)
    except ValueError:
        pass
    else:
        raise AssertionError("invalid capacity accepted")
    try:
        select_dispatch([{"id": "bad", "tp": 3}], ["task"], free_gpus=3)
    except ValueError:
        pass
    else:
        raise AssertionError("invalid TP accepted")


def test_active_profile_blocks_its_other_datasets_and_tasks_keep_input_order() -> None:
    profile = DispatchProfile("recipe", 1)
    picked = select_dispatch(
        [profile, DispatchProfile("other", 1)],
        ["smoke", "chatbot", "agentic"],
        free_gpus=1,
        active=[("recipe", "smoke")],
    )
    assert picked[0].key == ("other", "smoke")


def test_dispatch_reports_noncontiguous_physical_gpu_ids() -> None:
    picked = select_dispatch(
        [DispatchProfile("wide", 2)],
        ["smoke"],
        free_gpu_ids=(1, 4),
    )
    assert picked[0].grid_row == 1
    assert picked[0].gpu_ids == (1, 4)


def test_tp8_drain_waits_for_all_eight_gpus() -> None:
    profile = DispatchProfile("wide", 8)
    assert select_dispatch([profile], ["smoke"], free_gpu_ids=(0, 1, 2), drain_tp8=True) == ()
    picked = select_dispatch([profile], ["smoke"], free_gpu_ids=tuple(range(8)), drain_tp8=True)
    assert picked[0].gpu_ids == tuple(range(8))


def test_blank_done_key_excludes_every_dataset_for_profile() -> None:
    picked = select_dispatch(
        [DispatchProfile("recipe", 1), DispatchProfile("other", 1)],
        ["smoke", "chatbot"],
        free_gpus=1,
        completed=[("recipe", "")],
    )
    assert picked[0].profile_id == "other"


def test_shortlist_cli_uses_real_campaign_profiles_and_workload_filter(monkeypatch, capsys) -> None:
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "mi355x_dispatch",
            "--shortlist",
            "config/campaigns/mi355x_priority.csv",
            "--free-gpus",
            "8",
            "--tasks",
            "unique-prompts-smoke",
            "chatbot-multiturn",
            "agentic-code",
        ],
    )
    main()
    output = json.loads(capsys.readouterr().out)
    assert output and sum(item["tp"] for item in output) == 8
    assert output[0]["profile_id"] == "MI-004"


def test_whole_priority_plan_reaches_capacity_lower_bound(monkeypatch, capsys):
    monkeypatch.setattr(sys, "argv", ["mi355x_dispatch", "--free-gpus", "8", "--all-waves"])
    main()
    waves = json.loads(capsys.readouterr().out)
    pairs = [(job["profile_id"], job["task"]) for wave in waves for job in wave]
    assert len(set(pairs)) == len(pairs) == 49
    assert len(waves) == 26
    for wave in waves:
        assert sorted(gpu for job in wave for gpu in job["gpu_ids"]) == list(range(8))
        assert len({job["profile_id"] for job in wave}) == len(wave)
    assert ("MI-004", "agentic-code") in pairs
    assert ("MI-014", "agentic-code") not in pairs
