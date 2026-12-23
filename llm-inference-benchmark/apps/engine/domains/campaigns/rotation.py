"""Plan a measured campaign across one eight-device node.

The caller supplies only verified, available recipes. A deployment runs its
missing datasets sequentially, then releases its devices. A repeat may fill
gaps, but it must not displace first coverage indefinitely.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import replace
from functools import cache
from itertools import combinations

from apps.engine.domains.campaigns.dispatch import (
    DispatchAssignment,
    DispatchProfile,
    select_dispatch,
)


def _locality(
    jobs: tuple[DispatchAssignment, ...], free: Sequence[int], domains: Mapping[int, int]
) -> tuple[DispatchAssignment, ...]:
    """Allocate wider jobs first, leaving intact NUMA groups for later jobs."""
    if any(g not in domains for g in free):
        raise ValueError("missing GPU NUMA mapping")

    @cache
    def spans(index: int, available: tuple[int, ...]) -> tuple[int, ...]:
        # Compare wider jobs first. Each free GPU subset is solved once,
        # and the trailing TP1 jobs always fit in a single domain each.
        if index == len(jobs) or jobs[index].tp == 1:
            return ()
        return min(
            (len({domains[g] for g in group}),)
            + spans(index + 1, tuple(g for g in available if g not in group))
            for group in combinations(available, jobs[index].tp)
        )

    remaining = tuple(sorted(free))
    placed = []
    for index, job in enumerate(jobs):

        def score(
            group: tuple[int, ...],
            next_index: int = index + 1,
            available: tuple[int, ...] = remaining,
        ) -> tuple[int, tuple[int, ...], int, tuple[int, ...]]:
            used = {domains[g] for g in group}
            tail = spans(next_index, tuple(g for g in available if g not in group))
            return len(used), tail, sum(domains[g] in used for g in available), group

        group = min(combinations(remaining, job.tp), key=score)
        remaining = tuple(g for g in remaining if g not in group)
        placed.append(replace(job, grid_row=group[0], gpu_ids=group))
    return tuple(placed)


def plan_rotation(
    profiles: Sequence[DispatchProfile],
    tasks: Sequence[str],
    *,
    free: Sequence[int],
    active: set[str],
    missing: Mapping[str, Sequence[str]],
    last_success: Mapping[tuple[str, str], int],
    domains: Mapping[int, int],
    allow_full_node_repeat: bool = False,
    bypasses: Mapping[str, int] | None = None,
) -> tuple[DispatchAssignment, ...]:
    """Choose one disjoint group from the currently free GPUs.

    With a live bypass counter, smaller work may start twice while a wider
    job waits. After that, reserve its width until it fits. A counter advances
    only on a real placement and never on a poll. Without counters the
    conservative policy drains immediately for a pending TP8 deployment.

    A bounded staging grace period can allow a full-node repeat if the only
    alternative is a partial first pass. The caller expires that permission.
    When only repetitions remain, allow short backfills until a wider
    deployment is due. Reconsider the wider placement after the pool drains.
    """
    if not tasks or len(set(tasks)) != len(tasks):
        raise ValueError("distinct campaign tasks required")
    if any(
        p.profile_id not in missing or not set(missing[p.profile_id]) <= set(tasks)
        for p in profiles
    ):
        raise ValueError("every profile needs an explicit subset of missing tasks")
    waiting = [p for p in profiles if p.profile_id not in active]
    unseen = [p for p in waiting if missing[p.profile_id]]
    target = max(
        unseen or waiting,
        key=lambda p: (
            (bypasses or {}).get(p.profile_id, 0),
            -min(last_success.get((p.profile_id, t), 0) for t in tasks),
            p.tp,
            p.profile_id,
        ),
        default=None,
    )
    reserve = (
        target
        if (target and bypasses is not None and bypasses.get(target.profile_id, 0) >= 2)
        else None
    )
    # If capacity is fragmented, let two actual backfills start before
    # draining. Limit each such job to one workload in the controller.
    first = select_dispatch(
        profiles,
        tasks,
        free_gpu_ids=free,
        active=active,
        eligible_tasks=missing,
        drain_tp8=bypasses is None or len(free) == 8,
    )
    if reserve and reserve.tp > len(free):
        return ()
    if bypasses is None and len(free) < 8 and any(p.tp == 8 for p in unseen):
        return ()
    if not first and active and bypasses is None:
        if unseen or not last_success or target is None or target.tp > len(free):
            return ()
    if reserve:
        # Keep a fit for the aged job even when it would lose a packing tie.
        group = select_dispatch(
            [reserve],
            tasks,
            free_gpu_ids=free,
            eligible_tasks={reserve.profile_id: missing[reserve.profile_id] or tasks},
            wait_cycles={
                (reserve.profile_id, t): max(last_success.values(), default=0)
                - last_success.get((reserve.profile_id, t), 0)
                for t in tasks
            },
        )
        rest = plan_rotation(
            [p for p in waiting if p.profile_id != reserve.profile_id],
            tasks,
            free=tuple(g for g in free if g not in group[0].gpu_ids),
            active=set(),
            missing=missing,
            last_success=last_success,
            domains=domains,
            # The aged job already has its reservation. Fill the remainder
            # without initiating a second drain for a different TP8.
            bypasses={},
        )
        return _locality(tuple(sorted(group + rest, key=lambda j: -j.tp)), free, domains)
    if sum(j.tp for j in first) == len(free):
        return _locality(first, free, domains)
    # Restrict each recipe to one representative task for capacity scoring.
    # This avoids giving a repeat an urgency bonus for its already measured tasks.
    latest = max(last_success.values(), default=0)
    eligible = {}
    age = {}
    for p in profiles:
        i = p.profile_id
        pending = missing[i]
        t = pending[0] if pending else min(tasks, key=lambda task: last_success.get((i, task), 0))
        eligible[i] = (t,)
        age[i, t] = p.tp * (
            latest - last_success.get((i, t), 0) + (latest + 1) * int(bool(pending)) * 9
        )
    packed = select_dispatch(
        profiles, tasks, free_gpu_ids=free, active=active, eligible_tasks=eligible, wait_cycles=age
    )
    if first and not any(missing[j.profile_id] for j in packed):
        if not allow_full_node_repeat or sum(j.tp for j in packed) < 8:
            # The fullest batch would displace all new work. Keep first
            # coverage and still use the remaining capacity for repeats.
            used = {g for j in first for g in j.gpu_ids}
            repeats = select_dispatch(
                [p for p in waiting if not missing[p.profile_id]],
                tasks,
                free_gpu_ids=tuple(g for g in free if g not in used),
                eligible_tasks=eligible,
                wait_cycles=age,
            )
            packed = tuple(sorted(first + repeats, key=lambda j: -j.tp))
    return _locality(packed, free, domains)


def advance_bypasses(
    previous: Mapping[str, int],
    profiles: Sequence[DispatchProfile],
    active: set[str],
    launched: Sequence[DispatchAssignment],
) -> dict[str, int]:
    """Record actual opportunities missed by eligible, non-running jobs."""
    selected = {j.profile_id for j in launched}
    return {
        p.profile_id: previous.get(p.profile_id, 0) + int(bool(launched))
        for p in profiles
        if p.profile_id not in active and p.profile_id not in selected
    }
