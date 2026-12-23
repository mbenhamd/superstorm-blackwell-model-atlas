"""Deterministic, capacity-aware dispatch for the live MI355X campaign.

This module deliberately has no database or deployment side effects.  The
scheduler supplies the completed, failed and active keys on every tick and
uses the returned assignments to create its normal cards.  Keeping the
selection pure makes it safe to retry a scheduler tick and easy to test.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

from apps.engine.domains.campaigns.profiles import CampaignProfile

_WIDTHS = frozenset((1, 2, 4, 8))


@dataclass(frozen=True)
class DispatchProfile:
    """The scheduling fields needed from a campaign profile.

    The profile ID excludes concurrent duplicate deployments. The model key
    is the exact recipe digest used to score reuse of resident models.
    """

    profile_id: str
    tp: int
    model_key: str = ""
    priority: int = 0

    def __post_init__(self) -> None:
        if not self.profile_id.strip() or type(self.tp) is not int or self.tp not in _WIDTHS:
            raise ValueError("dispatch profile requires a non-empty ID and TP1/2/4/8")
        if type(self.priority) is not int:
            raise ValueError("dispatch profile priority must be an integer")


@dataclass(frozen=True)
class DispatchAssignment:
    profile_id: str
    task: str
    tp: int
    grid_row: int
    model_key: str
    gpu_ids: tuple[int, ...] = ()

    @property
    def key(self) -> tuple[str, str]:
        return (self.profile_id, self.task)


def _field(value: object, name: str, default: object = "") -> object:
    if isinstance(value, Mapping):
        return value.get(name, default)
    return getattr(value, name, default)


def _profile(value: DispatchProfile | CampaignProfile | Mapping[str, object]) -> DispatchProfile:
    if isinstance(value, DispatchProfile):
        return value
    identifier = str(_field(value, "profile_id", _field(value, "id", ""))).strip()
    width = _field(value, "tp", _field(value, "tensor_parallel_size", None))
    try:
        tp = int(str(width))
    except (TypeError, ValueError) as exc:
        raise ValueError(f"invalid tensor parallel size for {identifier or 'profile'}") from exc
    if not identifier or tp not in _WIDTHS:
        raise ValueError(f"invalid dispatch profile {identifier or '(empty)'}")
    model = _field(value, "model_key", _field(value, "launch_digest", ""))
    return DispatchProfile(identifier, tp, str(model), int(str(_field(value, "priority", 0))))


def _keys(values: Iterable[object]) -> set[tuple[str, str]]:
    result: set[tuple[str, str]] = set()
    for value in values:
        if isinstance(value, str):
            result.add((value, ""))
            continue
        if isinstance(value, Sequence) and not isinstance(value, (str, bytes)) and len(value) >= 2:
            profile, task = str(value[0]).strip(), str(value[1]).strip()
            if profile:
                result.add((profile, task))
            continue
        profile = str(_field(value, "profile_id", _field(value, "profile", ""))).strip()
        task = str(_field(value, "task", _field(value, "dataset", ""))).strip()
        if profile:
            result.add((profile, task))
    return result


def select_dispatch(
    profiles: Sequence[DispatchProfile | CampaignProfile | Mapping[str, object]],
    tasks: Sequence[str],
    *,
    free_gpus: int | None = None,
    free_gpu_ids: Sequence[int] | None = None,
    completed: Iterable[object] = (),
    failed: Iterable[object] = (),
    active: Iterable[object] = (),
    loaded_models: Iterable[str] = (),
    wait_cycles: Mapping[tuple[str, str], int] | None = None,
    drain_tp8: bool = False,
    eligible_tasks: Mapping[str, Sequence[str]] | None = None,
) -> tuple[DispatchAssignment, ...]:
    """Select a disjoint batch that fills the currently free GPUs.

    Maximise occupied slots, avoiding a tail of duplicate profile requests
    when possible. A profile can run at most one workload at a time. Use
    drain_tp8 to reserve the node for pending eight-GPU work.
    """
    if free_gpu_ids is not None:
        gpu_ids = tuple(free_gpu_ids)
        if len(set(gpu_ids)) != len(gpu_ids) or any(
            type(gpu) is not int or not 0 <= gpu < 8 for gpu in gpu_ids
        ):
            raise ValueError("free_gpu_ids must contain distinct GPU IDs from 0 through 7")
        if free_gpus is not None and (type(free_gpus) is not int or free_gpus != len(gpu_ids)):
            raise ValueError("free_gpus disagrees with free_gpu_ids")
        free_gpus = len(gpu_ids)
    elif type(free_gpus) is int and 0 <= free_gpus <= 8:
        gpu_ids = tuple(range(free_gpus))
    else:
        raise ValueError("free_gpus must be an integer between 0 and 8")
    names = tuple(dict.fromkeys(str(task).strip() for task in tasks if str(task).strip()))
    if not names or not free_gpus:
        return ()
    normalized = tuple(sorted((_profile(p) for p in profiles), key=lambda p: p.profile_id))
    if len({p.profile_id for p in normalized}) != len(normalized):
        raise ValueError("duplicate dispatch profile")
    done = _keys(completed) | _keys(failed)
    running = _keys(active)
    done_profiles = {profile for profile, task in done if not task}
    active_profiles = {profile for profile, _ in running}
    loaded = {str(item) for item in loaded_models}
    ages = wait_cycles or {}
    candidates: list[tuple[DispatchProfile, str]] = []
    for profile in normalized:
        for task in names:
            if eligible_tasks is not None and task not in eligible_tasks.get(
                profile.profile_id, ()
            ):
                continue
            key = (profile.profile_id, task)
            if (
                key in done
                or profile.profile_id in done_profiles
                or key in running
                or profile.profile_id in active_profiles
            ):
                continue
            candidates.append((profile, task))
    if not candidates:
        return ()
    if drain_tp8 and free_gpus < 8 and any(profile.tp == 8 for profile, _ in candidates):
        return ()
    if drain_tp8 and free_gpus == 8 and any(profile.tp == 8 for profile, _ in candidates):
        candidates = [candidate for candidate in candidates if candidate[0].tp == 8]
    task_rank = {task: index for index, task in enumerate(names)}

    # A profile with N workloads still outstanding needs N different waves.
    # Prioritise it if skipping this wave would exceed the capacity lower
    # bound. This prevents a final half-empty group even with hot models.
    counts = Counter(p.profile_id for p, _ in candidates)
    demand = sum(p.tp for p, _ in candidates)
    waves = max(max(counts.values()), (demand + free_gpus - 1) // free_gpus)
    urgent = {key for key, count in counts.items() if count == waves}

    # All datasets on one profile have the same width. Only its highest
    # priority pending dataset needs to enter the 0/1 capacity DP.
    options: dict[str, tuple[DispatchProfile, str]] = {}
    for profile, task in candidates:
        previous = options.get(profile.profile_id)
        if previous is None or ages.get((profile.profile_id, task), 0) > ages.get(
            (profile.profile_id, previous[1]), 0
        ):
            options[profile.profile_id] = (profile, task)
    states: dict[int, tuple[tuple[DispatchProfile, str], ...]] = {0: ()}
    for candidate in options.values():
        width = candidate[0].tp
        for used, chosen in tuple(states.items()):
            if used + width > free_gpus:
                continue
            new = chosen + (candidate,)
            old = states.get(used + width)
            if old is None or _score(new, loaded, ages, urgent) > _score(old, loaded, ages, urgent):
                states[used + width] = new
    used = max(states)
    chosen = states[used]
    ordered = tuple(
        sorted(chosen, key=lambda item: (-item[0].tp, item[0].profile_id, task_rank[item[1]]))
    )
    row = 0
    assignments: list[DispatchAssignment] = []
    for profile, task in ordered:
        assigned_gpus = gpu_ids[row : row + profile.tp]
        assignments.append(
            DispatchAssignment(
                profile.profile_id,
                task,
                profile.tp,
                assigned_gpus[0],
                profile.model_key,
                assigned_gpus,
            )
        )
        row += profile.tp
    return tuple(assignments)


def _score(
    chosen: tuple[tuple[DispatchProfile, str], ...],
    loaded: set[str],
    ages: Mapping[tuple[str, str], int],
    urgent: set[str],
) -> tuple[int, int, int, int, int]:
    return (
        sum(p.profile_id in urgent for p, _ in chosen),
        sum(p.model_key in loaded for p, _ in chosen),
        sum(max(0, ages.get((p.profile_id, task), 0)) for p, task in chosen),
        sum(p.priority for p, _ in chosen),
        sum(p.tp * p.tp for p, _ in chosen),
    )
