from apps.engine.domains.campaigns.dispatch import DispatchProfile
from apps.engine.domains.campaigns.rotation import plan_rotation

TASKS = ("chatbot-multiturn", "agentic-code", "unique-prompts")
DOMAINS = {g: g // 4 for g in range(8)}


def plan(widths, missing, free=tuple(range(8)), active=(), grace=False, latest=None):
    return plan_rotation(
        [DispatchProfile(i, w) for i, w in widths.items()],
        TASKS,
        free=free,
        active=set(active),
        missing={i: TASKS if i in missing else () for i in widths},
        last_success=latest or {},
        domains=DOMAINS,
        allow_full_node_repeat=grace,
    )


def test_rotation_fills_first_pass_with_repeats_and_respects_fragmentation():
    jobs = plan({"first": 2, "repeat": 1, "inflight": 4}, {"first"}, (1, 4, 5), {"inflight"})
    assert [(j.profile_id, j.gpu_ids) for j in jobs] == [("first", (4, 5)), ("repeat", (1,))]


def test_rotation_stops_backfill_when_a_wide_job_waits():
    assert not plan({"wide": 8, "small": 1}, {"wide", "small"}, (1, 2), {"busy"})
    assert not plan({"repeat": 2}, set(), (1, 2), {"busy"})


def test_drain_pending_tp8_when_external_gpu_use_has_no_campaign_id():
    assert not plan({"wide": 8, "small": 1}, {"wide", "small"}, tuple(range(7)))


def test_first_coverage_keeps_whichever_repeats_fit_beside_it():
    for capacity, width in ((8, 4), (4, 2)):
        jobs = plan_rotation(
            [DispatchProfile("new", 1), DispatchProfile("a", width), DispatchProfile("b", width)],
            TASKS,
            free=range(capacity),
            active=set(),
            missing={"new": TASKS, "a": (), "b": ()},
            last_success={(i, t): 2 if i == "a" else 1 for i in ("a", "b") for t in TASKS},
            domains=DOMAINS,
            bypasses={},
        )
        assert [j.profile_id for j in jobs] == ["b", "new"]
        assert len({g for j in jobs for g in j.gpu_ids}) == width + 1


def test_split_tp4_leaves_a_local_tp2_on_interleaved_numa_domains():
    domains = {g: g % 2 for g in range(8)}
    wide, small = plan_rotation(
        [DispatchProfile("wide", 4), DispatchProfile("small", 2)],
        TASKS,
        free=range(6),
        active=set(),
        missing={"wide": TASKS, "small": TASKS},
        last_success={},
        domains=domains,
    )
    assert sorted(wide.gpu_ids + small.gpu_ids) == list(range(6))
    assert len({domains[g] for g in small.gpu_ids}) == 1


def test_rotation_avoids_starving_a_partial_group_while_staging():
    widths = {"wide": 8, "first": 1}
    assert plan(widths, {"first"}, grace=True)[0].profile_id == "wide"
    assert plan(widths, {"first"})[0].profile_id == "first"


def test_rotation_uses_complete_groups_with_new_work_before_repeating():
    jobs = plan({"wide": 8, "first": 4, "prior": 4}, {"first"}, grace=True)
    assert [j.profile_id for j in jobs] == ["first", "prior"]
    assert [j.gpu_ids for j in jobs] == [(0, 1, 2, 3), (4, 5, 6, 7)]


def test_rotation_repeats_age_by_device_instead_of_number_of_replicas():
    widths = {"wide": 8, **{str(i): 1 for i in range(8)}}
    latest = {(i, t): 1 if i == "wide" else 9 for i in widths for t in TASKS}
    assert plan(widths, set(), latest=latest)[0].profile_id == "wide"


def test_repeat_refills_free_devices_then_drains_for_oldest_wide_recipe():
    widths = {"wide": 8, "small": 2, "busy": 4}
    latest = {(i, t): 1 if i == "small" else 9 for i in widths for t in TASKS}
    picked = plan(widths, set(), (0, 1, 2, 3), {"busy"}, latest=latest)
    assert [j.profile_id for j in picked] == ["small"]
    latest.update({("wide", t): 0 for t in TASKS})
    assert not plan(widths, set(), (0, 1, 2, 3), {"busy"}, latest=latest)


def test_partial_pending_tp8_does_not_get_bypassed_by_old_repeats():
    widths = {"new": 8, "repeat": 2, "busy": 4}
    assert not plan(widths, {"new"}, (0, 1, 2, 3), {"busy"}, latest={("busy", TASKS[0]): 9})


def test_full_conditional_pass_packs_all_weights_and_marks_repeats() -> None:
    from scripts.mi355x_rotation import TASKS, simulate

    result = simulate()
    assert result["conditional_on_all_preflights"]
    assert result["concurrency_levels"] == [1]
    assert result["engine_options"] == ["--single-client"]
    assert result["unique_gpu_seconds"] == 92 * 3 * 360
    assert len(result["groups"]) == 12
    first = []
    for group in result["groups"]:
        assert sorted(g for job in group for g in job["gpus"]) == list(range(8))
        for job in group:
            assert len(job["recipe_sha256"]) == 64
            if len(job["gpus"]) <= 4:
                assert len({g // 4 for g in job["gpus"]}) == 1
            if not job["repeat"]:
                assert job["tasks"] == TASKS
                first.append(job)
    assert len(first) == len({job["source"] for job in first}) == 23
    assert sum(job["requires_long_preflight"] for job in first) == 20


def test_dynamic_width_reservation_counts_placements_instead_of_polling():
    from apps.engine.domains.campaigns.rotation import advance_bypasses

    profiles = [DispatchProfile("wide", 8), DispatchProfile("a", 2), DispatchProfile("b", 1)]
    missing = {"wide": TASKS, "a": TASKS, "b": TASKS}
    age: dict[str, int] = {}

    def tick(free, active):
        return plan_rotation(
            profiles,
            TASKS,
            free=free,
            active=active,
            missing=missing,
            last_success={},
            domains=DOMAINS,
            bypasses=age,
        )

    for _ in range(10):
        age = advance_bypasses(age, profiles, {"busy"}, tick((), {"busy"}))
    assert age["wide"] == 0
    a = tick((0, 3), {"busy"})
    assert [j.profile_id for j in a] == ["a"]
    age = advance_bypasses(age, profiles, {"busy"}, a)
    b = tick((6,), {"a", "busy"})
    assert [j.profile_id for j in b] == ["b"]
    age = advance_bypasses(age, profiles, {"a", "busy"}, b)
    assert age["wide"] == 2
    assert not tick((0, 1, 2, 3, 4, 5, 6), {"b"})
    assert tick(tuple(range(8)), set())[0].profile_id == "wide"


def test_dynamic_packing_matches_exhaustive_maximum_on_every_free_gpu_mask():
    from itertools import combinations

    widths = (4, 2, 2, 1, 1)
    profiles = [DispatchProfile(str(i), w) for i, w in enumerate(widths)]
    possible = {sum(s) for n in range(len(widths) + 1) for s in combinations(widths, n)}
    for mask in range(256):
        free = tuple(i for i in range(8) if mask & (1 << i))
        jobs = plan_rotation(
            profiles,
            TASKS,
            free=free,
            active={"external"},
            missing={p.profile_id: TASKS for p in profiles},
            last_success={},
            domains=DOMAINS,
            bypasses={},
        )
        devices = [g for j in jobs for g in j.gpu_ids]
        assert len(devices) == len(set(devices)) == max(n for n in possible if n <= len(free))
        assert set(devices) <= set(free)


def test_age_reservation_still_fills_residual_capacity():
    profiles = [
        DispatchProfile("aged", 2),
        DispatchProfile("large", 8),
        DispatchProfile("four", 4),
        DispatchProfile("two", 2),
    ]
    jobs = plan_rotation(
        profiles,
        TASKS,
        free=range(8),
        active=set(),
        missing={p.profile_id: TASKS for p in profiles},
        last_success={},
        domains=DOMAINS,
        bypasses={"aged": 2},
    )
    assert {j.profile_id for j in jobs} == {"aged", "four", "two"}
    assert sorted(g for j in jobs for g in j.gpu_ids) == list(range(8))


def test_residual_fill_after_reservation_cannot_reuse_running_profile():
    profiles = [DispatchProfile("aged", 2), DispatchProfile("busy", 2), DispatchProfile("small", 1)]
    jobs = plan_rotation(
        profiles,
        TASKS,
        free=(0, 1, 2, 3),
        active={"busy"},
        missing={p.profile_id: TASKS for p in profiles},
        last_success={},
        domains=DOMAINS,
        bypasses={"aged": 3},
    )
    assert {j.profile_id for j in jobs} == {"aged", "small"}


def test_dynamic_irregular_completions_cover_every_profile_without_colliding():
    from apps.engine.domains.campaigns.rotation import advance_bypasses

    profiles = [DispatchProfile(str(i), w) for i, w in enumerate([4, 2, 1, 1, 4, 8, 2, 2, 1, 1])]
    missing = {p.profile_id: list(TASKS) for p in profiles}
    busy = {}
    last = {}
    ages = {}
    for tick in range(500):
        for i, (job, finish) in list(busy.items()):
            if finish <= tick:
                del busy[i]
                if job.task in missing[i]:
                    missing[i].remove(job.task)
                last[i, job.task] = tick
        if not any(missing.values()):
            break
        ready = profiles[:4] if tick < 3 else profiles
        used = {g for job, _ in busy.values() for g in job.gpu_ids}
        free = tuple(sorted(set(range(8)) - used))
        jobs = plan_rotation(
            ready,
            TASKS,
            free=free,
            active=set(busy),
            missing=missing,
            last_success=last,
            domains=DOMAINS,
            bypasses=ages,
            allow_full_node_repeat=True,
        )
        ages = advance_bypasses(ages, ready, set(busy), jobs)
        for job in jobs:
            assert job.profile_id not in busy
            assert not used.intersection(job.gpu_ids)
            used.update(job.gpu_ids)
            busy[job.profile_id] = (job, tick + 2 + (int(job.profile_id) + tick) % 7)
    assert not any(missing.values())
