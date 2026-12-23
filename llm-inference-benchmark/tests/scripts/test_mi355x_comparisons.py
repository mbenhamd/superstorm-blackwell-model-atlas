import hashlib
from dataclasses import replace
from pathlib import Path

import pytest
import yaml

from apps.engine.constants import DATASETS_SETTINGS_PATH
from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml
from apps.engine.domains.campaigns.launch import launch_sha256
from apps.engine.domains.campaigns.profiles import load_campaign_profile, workload_issues
from scripts.mi355x_comparisons import PAIRS, archive, check_pair, lab_yaml, prepare, select_peers
from scripts.mi355x_rotation import TASKS


def test_matched_profiles_keep_the_weight_width_and_three_workloads(tmp_path: Path):
    models = prepare(tmp_path / "long.csv")
    registry = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    assert len(models) == len({p.launch_digest for p in models.values()}) == 34
    assert len({(p.repo, p.revision) for p in models.values()}) == 23
    assert len(PAIRS) == len(set(PAIRS.values())) == 11
    for other, source in PAIRS.items():
        a, b = models[other], models[source]
        assert a.tp == b.tp and a.context_cap == b.context_cap and a.engine != b.engine
        assert (a.repo, a.revision) == (b.repo, b.revision)
    for p in models.values():
        if p.scope == "context opt-in":
            assert not p.ready and replace(p, status="ready").single_client
        assert not any(workload_issues(p, t, registry[t]) for t in TASKS)
        content = lab_yaml(p)
        d = yaml.safe_load(content)
        assert (
            launch_sha256(d["repo"], d["revision"], d["image"], d["command"], d["args"], d["env"])
            == p.launch_digest
        )
        assert d["campaign_recipe_sha256"] == p.launch_digest
        assert archive(tmp_path, p.launch_digest, content) == hashlib.sha256(content).hexdigest()
        archive(tmp_path, p.launch_digest, content)
        with pytest.raises(ValueError, match="changed"):
            archive(tmp_path, p.launch_digest, content + b"\n")


def test_challenger_rejects_mismatched_axes_and_unpinned_yaml():
    a, b = load_campaign_profile("MI-026"), load_campaign_profile("MI-027")
    check_pair(a, b)
    for drift in (replace(b, revision="f" * 40), replace(b, tp=2), replace(b, context_cap=8192), a):
        with pytest.raises(ValueError, match="incompatible"):
            check_pair(a, drift)
    with pytest.raises(ValueError, match="immutable"):
        lab_yaml(replace(a, image="example:latest"))


def test_pair_admission_prefers_new_data_then_older_repeat_and_preserves_active():
    ids = ["MI-026", "MI-027", "MI-008"]
    a, b, c = ids
    age = {a: 5, b: 1}
    assert select_peers(ids, set(), {a: TASKS, b: TASKS}, age) == [a, c]
    assert select_peers(ids, set(), {a: [], b: TASKS}, age) == [b, c]
    assert select_peers(ids, {a}, {a: [], b: TASKS}, age) == [a, c]
    assert select_peers(ids, set(), {a: [], b: []}, age) == [b, c]
    assert select_peers(ids, set(), {a: [], b: []}, {b: 7, a: 6}) == [a, c]
    assert select_peers([b, c], set(), {b: TASKS}, age) == [b, c]
