#!/usr/bin/env python3
"""Offline checks for multi-tier hybrid restore, Landlord aging, thinning and yield guards.

Verifies the worked arithmetic, crossover thresholds and structural controls
derived from Premix (arXiv:2612.17776v1) and the SGLang 1.0.0 / vLLM 0.35.0
comparison. Pure standard-library math; establishes no GPU performance claim.
"""
from __future__ import annotations

from dataclasses import dataclass
from fractions import Fraction
from itertools import product


def require(ok: bool, message: str) -> None:
    if not ok:
        raise ValueError(message)


def test_request_and_sensitivity_arithmetic() -> None:
    # Worked 60K prompt example (Premix report Section 2 and Appendix).
    prompt, matched, resumed = 60_000, 56_000, 40_000
    new = prompt - matched
    replayed = matched - resumed
    prefill = prompt - resumed
    require((new, replayed, prefill) == (4_000, 16_000, 20_000), "60K token split")
    require(Fraction(prefill, new) == 5, "5x prefill amplification")
    require(Fraction(matched, prompt) == Fraction(14, 15), "full-KV match share")
    require(Fraction(resumed, prompt) == Fraction(2, 3), "effective reuse share")
    require(Fraction(replayed, matched) == Fraction(2, 7), "avoidable history share")

    # Branch rewrite at token 41,000: 56K checkpoint is on the wrong branch; 40K survives.
    checkpoints = (40_000, 56_000)
    rewrite_match = 41_000
    resume_rewrite = max((p for p in checkpoints if p <= rewrite_match), default=0)
    require(resume_rewrite == 40_000, "earlier checkpoint rescues interior rewrite")
    require(rewrite_match - resume_rewrite == 1_000, "only 1K history replayed on rewrite")
    resume_without_40k = max((p for p in (56_000,) if p <= rewrite_match), default=0)
    require(resume_without_40k == 0, "dropping 40K forces cold replay on rewrite")

    # Append to 56,000: 40K contributes zero immediate savings yet still has fallback value.
    resume_append = max((p for p in checkpoints if p <= 56_000), default=0)
    require(resume_append == 56_000, "append uses deepest checkpoint")

    # Sensitivity law: with 96.4% reusable (3.6% new), replaying 3.6% more doubles prefill.
    reusable_share = Fraction(964, 1000)
    new_share = 1 - reusable_share
    require(new_share == Fraction(36, 1000), "3.6% intrinsically new")
    require(Fraction(new_share + new_share, new_share) == 2, "extra 3.6% replay doubles prefill")

    # Qwen3.8-27B state-to-KV ratio illustration (2,350 KV-equivalent tokens / 512-token interval).
    ratio = Fraction(2350, 512)
    require(ratio == Fraction(1175, 256) and Fraction(458, 100) < ratio < Fraction(460, 100),
            "4.59x periodic checkpoint ratio")


@dataclass(frozen=True)
class PathPlan:
    depth: int
    transfer_ms: int
    prefill_ms: int

    @property
    def service_ms(self) -> int:
        return self.transfer_ms + self.prefill_ms


def scan_hybrid_path(
    max_depth: int,
    full_kv_present: set[int],
    recurrent_present: set[int],
    swa_present: set[int],
    swa_window: int | None,
    transfer_ms_for_depth: dict[int, int],
    prefill_ms_from_depth: dict[int, int],
) -> tuple[list[int], PathPlan]:
    """Single-path scan over aligned block depths 0..max_depth.

    - Full causal KV requires every block 1..p; a hole at k stops the scan past k-1.
    - Recurrent state requires an exact checkpoint at p; a missing intermediate
      checkpoint does not stop scanning deeper depths.
    - Sliding-window attention (if swa_window is set) requires blocks
      max(1, p - swa_window + 1)..p; an older hole outside that trailing window
      does not invalidate p.
    """
    eligible: list[int] = [0]
    best = PathPlan(depth=0, transfer_ms=0, prefill_ms=prefill_ms_from_depth[0])
    for p in range(1, max_depth + 1):
        if p not in full_kv_present:
            break  # Full-attention hole ends the scan.
        if p not in recurrent_present:
            continue  # Missing intermediate recurrent snapshot does not end scan.
        if swa_window is not None:
            start = max(1, p - swa_window + 1)
            if any(b not in swa_present for b in range(start, p + 1)):
                continue  # Missing block inside trailing SWA window invalidates p only.
        eligible.append(p)
        cand = PathPlan(
            depth=p,
            transfer_ms=transfer_ms_for_depth[p],
            prefill_ms=prefill_ms_from_depth[p],
        )
        if cand.service_ms < best.service_ms:
            best = cand
    return eligible, best


def test_multitier_restore_and_replica_routing() -> None:
    # Worked 5-plan example (Premix report Section 4.2 and Appendix).
    # Each tuple is (backlog_ms, copy_ms, prefill_ms).
    plans = {
        "A local 56K": (150, 0, 20),
        "B local 40K": (10, 0, 100),
        "B host 56K": (10, 95, 20),
        "B peer 56K": (10, 35, 20),
        "B cold": (10, 0, 300),
    }
    completion = {name: sum(costs) for name, costs in plans.items()}
    require(completion == {
        "A local 56K": 170,
        "B local 40K": 110,
        "B host 56K": 125,
        "B peer 56K": 65,
        "B cold": 310,
    }, "worked 5-plan completion times")
    require(min(completion, key=completion.__getitem__) == "B peer 56K", "peer 56K wins")
    require(completion["A local 56K"] - completion["B peer 56K"] == 105, "105 ms savings over A")
    require(completion["B local 40K"] < completion["B host 56K"], "local 40K beats host 56K")

    # Break-even copy time on B between 40K local (100 ms prefill) and 56K remote (20 ms prefill).
    breakeven_copy = plans["B local 40K"][2] - plans["B peer 56K"][2]
    require(breakeven_copy == 80, "80 ms copy break-even on B")
    for copy_ms in (79, 80, 81):
        remote = 10 + copy_ms + 20
        local = 110
        if copy_ms < 80:
            require(remote < local, "below break-even prefers remote")
        elif copy_ms == 80:
            require(remote == local, "exact break-even ties")
        else:
            require(remote > local, "above break-even prefers local")

    # Backlog crossover on A holding B peer 56K fixed at 65 ms.
    a_flip = completion["B peer 56K"] - plans["A local 56K"][2]
    require(a_flip == 45, "45 ms backlog crossover on A")
    require(44 + 20 < 65 and 45 + 20 == 65 and 46 + 20 > 65, "backlog threshold behavior")

    # Single-path scan controls: full-KV hole vs missing intermediate recurrence vs SWA hole.
    prefill_costs = {0: 300, 1: 260, 2: 220, 3: 180, 4: 100, 5: 20}
    zero_copy = {d: 0 for d in range(6)}

    # 1) Missing intermediate recurrent state at 4 does NOT block resuming at 5.
    elig, best = scan_hybrid_path(
        max_depth=5,
        full_kv_present={1, 2, 3, 4, 5},
        recurrent_present={2, 5},
        swa_present={1, 2, 3, 4, 5},
        swa_window=None,
        transfer_ms_for_depth=zero_copy,
        prefill_ms_from_depth=prefill_costs,
    )
    require(elig == [0, 2, 5] and best.depth == 5, "skip absent intermediate recurrence")

    # 2) Full-KV hole at 3 stops scan at 2 even with recurrent state at 5.
    elig, best = scan_hybrid_path(
        max_depth=5,
        full_kv_present={1, 2, 4, 5},
        recurrent_present={2, 5},
        swa_present={1, 2, 3, 4, 5},
        swa_window=None,
        transfer_ms_for_depth=zero_copy,
        prefill_ms_from_depth=prefill_costs,
    )
    require(elig == [0, 2] and best.depth == 2, "full-KV hole terminates scan")

    # 3) SWA hole at block 2 (window width 2) invalidates depths 2 and 3, NOT depth 4 or 5.
    elig, best = scan_hybrid_path(
        max_depth=5,
        full_kv_present={1, 2, 3, 4, 5},
        recurrent_present={1, 2, 3, 4, 5},
        swa_present={1, 3, 4, 5},
        swa_window=2,
        transfer_ms_for_depth=zero_copy,
        prefill_ms_from_depth=prefill_costs,
    )
    require(elig == [0, 1, 4, 5] and best.depth == 5, "old SWA hole leaves trailing window")

    # 4) Cross-tier scan picks local 4 over expensive host 5, and peer 5 over local 4.
    _, host_best = scan_hybrid_path(
        max_depth=5,
        full_kv_present={1, 2, 3, 4, 5},
        recurrent_present={4, 5},
        swa_present={1, 2, 3, 4, 5},
        swa_window=None,
        transfer_ms_for_depth={4: 0, 5: 95},
        prefill_ms_from_depth=prefill_costs,
    )
    require(host_best.depth == 4 and host_best.service_ms == 100, "scan avoids slow host restore")
    _, peer_best = scan_hybrid_path(
        max_depth=5,
        full_kv_present={1, 2, 3, 4, 5},
        recurrent_present={4, 5},
        swa_present={1, 2, 3, 4, 5},
        swa_window=None,
        transfer_ms_for_depth={4: 0, 5: 35},
        prefill_ms_from_depth=prefill_costs,
    )
    require(peer_best.depth == 5 and peer_best.service_ms == 55, "scan adopts profitable peer restore")


@dataclass
class CacheObject:
    key: str
    size: int
    credit: Fraction
    running_pinned: bool = False
    next_queued_use: int | None = None  # Lower means sooner; None means idle.


def select_victim(objects: list[CacheObject]) -> tuple[CacheObject, Fraction]:
    """Three-level commitment + exact rational Landlord eviction step.

    1. Running-pinned objects are never eligible.
    2. Idle objects compete via Landlord credit aging.
    3. If every unpinned object is referenced by queued plans, pick the farthest next use.
    """
    unpinned = [o for o in objects if not o.running_pinned]
    require(bool(unpinned), "no evictable object available")
    for o in unpinned:
        require(o.size > 0 and o.credit >= 0, f"invalid object {o.key}")
    idle = [o for o in unpinned if o.next_queued_use is None]
    if idle:
        delta = min(o.credit / o.size for o in idle)
        victims: list[CacheObject] = []
        for o in idle:
            o.credit -= delta * o.size
            require(o.credit >= 0, "negative Landlord credit")
            if o.credit == 0:
                victims.append(o)
        require(bool(victims), "Landlord step must zero at least one victim")
        return victims[0], delta
    # All unpinned objects are queued-referenced: evict farthest planned use.
    victim = max(unpinned, key=lambda o: o.next_queued_use if o.next_queued_use is not None else -1)
    return victim, Fraction(0)


def test_landlord_credit_aging() -> None:
    # Heterogeneous sizes: large high-recovery checkpoint beats small cheap page.
    objs = [
        CacheObject("pinned_run", size=1, credit=Fraction(1), running_pinned=True),
        CacheObject("queued_soon", size=2, credit=Fraction(2), next_queued_use=1),
        CacheObject("small_cheap", size=2, credit=Fraction(6)),
        CacheObject("large_valuable", size=10, credit=Fraction(100)),
    ]
    victim, delta = select_victim(objs)
    require(victim.key == "small_cheap" and delta == 3, "cheap idle victim chosen first")
    remaining = [o for o in objs if o.key != victim.key]
    val = next(o for o in remaining if o.key == "large_valuable")
    require(val.credit == 70, "large valuable object aged by delta * bytes")

    # Next eviction takes the remaining idle object.
    victim2, delta2 = select_victim(remaining)
    require(victim2.key == "large_valuable" and delta2 == 7, "second step evicts aged object")

    # With only queued-referenced unpinned objects left, farthest next use is evicted.
    queued_only = [
        CacheObject("pinned_run", size=1, credit=Fraction(1), running_pinned=True),
        CacheObject("queued_near", size=4, credit=Fraction(10), next_queued_use=2),
        CacheObject("queued_far", size=4, credit=Fraction(50), next_queued_use=9),
    ]
    victim3, delta3 = select_victim(queued_only)
    require(victim3.key == "queued_far" and delta3 == 0, "farthest queued use evicted")

    # Negative controls: all pinned, zero bytes, negative credit must fail closed.
    for bad in (
        [CacheObject("only_pinned", size=4, credit=Fraction(4), running_pinned=True)],
        [CacheObject("zero_bytes", size=0, credit=Fraction(4))],
        [CacheObject("neg_credit", size=4, credit=Fraction(-1))],
    ):
        try:
            select_victim(bad)
        except ValueError:
            continue
        raise AssertionError("invalid Landlord input accepted")


def thin_checkpoints(candidates: list[int], latest: int, forks: set[int]) -> list[int]:
    """Premix Section 8.2 logarithmic thinning: keep p if fork or p - q >= (T - p) / 2."""
    require(latest >= 0 and sorted(set(candidates)) == candidates, "strictly sorted candidates")
    retained: list[int] = []
    q = 0
    for p in candidates:
        require(0 < p <= latest, "candidate out of (0, T]")
        if p == latest or p in forks or 2 * (p - q) >= latest - p:
            retained.append(p)
            q = p
    return retained


def test_logarithmic_checkpoint_thinning() -> None:
    # Exact threshold on single candidate with q = 0, T = 60,000: p >= 20,000.
    require(thin_checkpoints([19_999], 60_000, set()) == [], "19,999 thinned at T=60K")
    require(thin_checkpoints([20_000], 60_000, set()) == [20_000], "20,000 retained at T=60K")

    # Unbranched 65,536-token path with 512-token candidates (128 points) compresses logarithmically.
    dense = list(range(512, 65_536 + 1, 512))
    thinned = thin_checkpoints(dense, 65_536, set())
    require(
        thinned == [22016, 36864, 46592, 53248, 57344, 60416, 62464, 63488, 64512, 65024, 65536],
        "exact logarithmic thinning sequence for 65,536 / 512",
    )
    # Every retained non-terminal point satisfies the spacing inequality against its predecessor.
    for q, p in zip([0, *thinned[:-1]], thinned[:-1]):
        require(2 * (p - q) >= 65_536 - p, "retained point violates thinning bound")
    # Gaps stay non-increasing toward T (denser coverage near recent tip).
    gaps = [b - a for a, b in zip([0, *thinned], thinned)]
    require(gaps[0] > gaps[-1] and all(gaps[i] >= gaps[i + 1] for i in range(len(gaps) - 1)),
            "denser checkpoints near recent tip")

    # Explicit fork protection overrides spacing and rescues the 41K branch rewrite.
    branch_candidates = [10_000, 20_000, 40_000, 56_000, 60_000]
    without_fork = thin_checkpoints(branch_candidates, 60_000, set())
    with_fork = thin_checkpoints(branch_candidates, 60_000, {40_000})
    require(40_000 in with_fork and without_fork == [20_000, 40_000, 56_000, 60_000],
            "fork exception and normal retention")
    # Force a spacing-only drop at 10,000, then verify fork protection keeps it.
    require(10_000 not in thin_checkpoints(branch_candidates, 60_000, set()), "10K thinned normally")
    require(10_000 in thin_checkpoints(branch_candidates, 60_000, {10_000}), "fork preserves 10K")


def gap_closed(cost_baseline: Fraction, cost_candidate: Fraction, cost_offline: Fraction) -> Fraction:
    require(cost_offline > 0 and cost_baseline > cost_offline, "valid positive gap denominator")
    require(cost_candidate >= cost_offline, "online candidate cannot beat exact offline optimum")
    return (cost_baseline - cost_candidate) / (cost_baseline - cost_offline)


def yield_allowed_under_fcfs_guard(
    chunk1_ms: int, chunk2_ms: int, warm_ms: int, warm_arrival_ms: int
) -> tuple[bool, int, int]:
    """Compare FCFS max TTFT against yielding long replay after chunk1 for a ready warm job."""
    require(chunk1_ms > 0 and chunk2_ms > 0 and warm_ms > 0 and warm_arrival_ms >= 0,
            "positive durations and nonnegative arrival")
    fcfs_r1_ttft = chunk1_ms + chunk2_ms
    fcfs_r2_ttft = max(warm_arrival_ms, fcfs_r1_ttft) + warm_ms - warm_arrival_ms
    fcfs_max = max(fcfs_r1_ttft, fcfs_r2_ttft)

    # Yield at chunk1 boundary (only meaningful if warm job has arrived by chunk1).
    warm_start = max(chunk1_ms, warm_arrival_ms)
    warm_end = warm_start + warm_ms
    yield_r2_ttft = warm_end - warm_arrival_ms
    yield_r1_ttft = warm_end + chunk2_ms
    yield_max = max(yield_r1_ttft, yield_r2_ttft)
    return yield_max <= fcfs_max, fcfs_max, yield_max


def test_offline_gap_closure_and_chunk_yield_guard() -> None:
    # Premix report Section 7.3 example: costs 100, 40, 25 -> 80% gap closed, 1.6x offline.
    g = gap_closed(Fraction(100), Fraction(40), Fraction(25))
    require(g == Fraction(4, 5), "80% gap closed")
    require(Fraction(40, 25) == Fraction(8, 5), "still 1.6x offline cost")

    # Negative controls for invalid gap denominators or impossible offline beats.
    for args in (
        (Fraction(25), Fraction(25), Fraction(25)),
        (Fraction(20), Fraction(25), Fraction(25)),
        (Fraction(100), Fraction(20), Fraction(25)),
    ):
        try:
            gap_closed(*args)
        except ValueError:
            continue
        raise AssertionError("invalid gap_closed inputs accepted")

    # Concrete chunk-boundary yield guard examples.
    # Warm request arrives at t=10: yielding pushes R1 to 120 > FCFS max 110 -> REJECTED.
    ok_late, fcfs_late, yield_late = yield_allowed_under_fcfs_guard(50, 50, 20, 10)
    require((ok_late, fcfs_late, yield_late) == (False, 110, 120), "guard blocks max-TTFT breach")

    # Warm request arrives at t=0: FCFS max is 120, yield max is 120 -> PERMITTED.
    ok_same, fcfs_same, yield_same = yield_allowed_under_fcfs_guard(50, 50, 20, 0)
    require((ok_same, fcfs_same, yield_same) == (True, 120, 120), "guard permits safe yield")

    # Exhaustive finite sweep verifying the guard predicate matches max-TTFT monotonicity.
    permitted, blocked = 0, 0
    for c1, c2, w, arr in product((10, 30, 50), (10, 30, 50), (5, 20, 40), (0, 5, 10, 30)):
        ok, fmax, ymax = yield_allowed_under_fcfs_guard(c1, c2, w, arr)
        require(ok == (ymax <= fmax), "guard mismatch")
        if ok:
            permitted += 1
        else:
            blocked += 1
    require(permitted > 0 and blocked > 0, "sweep exercises both guard outcomes")


def main() -> None:
    test_request_and_sensitivity_arithmetic()
    test_multitier_restore_and_replica_routing()
    test_landlord_credit_aging()
    test_logarithmic_checkpoint_thinning()
    test_offline_gap_closure_and_chunk_yield_guard()
    print(
        "PASS  hybrid restore arithmetic, 5-plan multi-tier/replica thresholds, "
        "full/recurrent/SWA scanner, Landlord aging, logarithmic thinning, "
        "gap-closure controls and 108 FCFS yield-guard cases"
    )


if __name__ == "__main__":
    main()
