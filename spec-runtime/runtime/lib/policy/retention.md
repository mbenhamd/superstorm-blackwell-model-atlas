# Checkpoint retention and eviction

## First local decision for 0.9.6

Start with the [withdrawal decision](../../../adr/0005-local-retention.md). For one fixed queue and directory, index which complete alternatives require each physical ID. To assess a proposed withdrawal, mark those alternatives unavailable. For each affected waiter find its next surviving depth once. Sum the losses and compare only feasible sets. Rebuild on every revision change. The [reference selector](../../../specifications/retention.md) scans all supplied alternatives. An optimized inverse index must agree with it, including holes and substitutes.

**Bound the search.** The experiment can offer at most eight singletons and their 28 pairs, plus one explicit eligible subtree. Keep both original and constrained policy arms on the same menu when isolating ranking. Include a no-op if there is no deficit. Do not truncate a subtree in the middle of a dependency. Count directory entries, proposal construction, rejected candidates, rescans and measured scheduler time. A limit on the number of offers does not bound the number of affected waiters. Defer on an incomplete search unless another independently validated policy can serve.

A withdrawal must pass every rank and pool. One extra active reader can make the winning plan inadmissible. Mark the range protected, preserve the current generation and re-evaluate after [last use](../state/last-use.md). Present the winning set to the [reservation owner](../state/reservation.md) as advice. Run the [known-queue test](../../../tests/conformance/changes/retention/README.md) before comparing it with recent [engine policies](../../../research/frontier/premix.md).

## Other research directions

The following earlier alternatives study future arrivals. They are outside the first selector, the Lean statement and the proposed measured comparison.

### Jointly value state and admission

HiState exploits an asymmetry. A resume may consume the entire attention prefix but only one recurrent snapshot. Its Qwen3.5-9B study used one H100, 96 GiB of pinned host memory and 150 GiB of disk with at most 24 live GPU sessions. Test this against equal storage budgets. Charge the write bandwidth of every saved snapshot even if no request reads it. [S09](https://arxiv.org/abs/2610.41508)

### Historical expected-delay alternative

At a tool pause estimate joint return-time and overlap bins conditional on current idle age, tool class and recent branch depth. Include no return within the horizon. Treat trace endings as censored. Shrink sparse classes toward a pooled prior. Do not multiply independent return and overlap estimates when long tools also rewrite the prompt.

For each feasible action set A, estimate the expected reduction in **sum of request delays** over a short horizon relative to ordinary eviction. Compute baseline total delay minus candidate total delay for each identical scenario, including a common terminal cost for unfinished work. Weight the difference by its probability. Include replay, transfer, queueing, capture and migration only once. Use critical-path differences in milliseconds. Concurrent copies contribute only the time they expose. This objective is a surrogate for completed sessions and can fail under heavy tails.

### Shared pages change the choice

Suppose two idle branches share 60 MiB plus 20 MiB private each. An unrelated branch occupies 65 MiB. A fresh request needs 60 MiB freed. Illustratively, each sibling has a 30% chance of needing 20 ms of extra recovery. The third branch has a 70% chance of needing 20 ms. Assume additive delay and a cheap shared restore.

| Evict | Bytes released | Expected delay cost |
| --- | --- | --- |
| Either sibling alone | 20 MiB | 6 ms |
| Both siblings | 100 MiB | 12 ms combined |
| Unrelated branch | 65 MiB | 14 ms |

Greedy loss per immediately freed byte chooses the unrelated branch. Enumerating the sibling pair saves 2 ms in this example. If a reader still pins the ancestor, both siblings free just 40 MiB and become infeasible.

Test singletons and all pairs among eight candidates, 36 sets. Add a bounded subtree candidate. Three other siblings sharing 60 MiB plus 20 MiB private each can release 120 MiB together for 12 ms at 4 ms apiece. No pair releases 60 MiB. The original 36-set search may instead choose a 14 ms victim. Compare against all 255 nonempty subsets offline. If no bounded choice fits, use a proven feasible fallback or refuse admission. Count unique reclaimable bytes per rank after leases and pending copies. Reject alternatives exceeding pinned-memory, transfer, scratch or deadline limits. Recheck generations before committing. Measure the opportunity lost by this search cap on small exhaustive traces.

## An oracle for checkpoint placement

Marconi identifies reusable branch points and end states. Sparse Prefix Caching derives placement from observed overlap depths. Its prototype timings cover a representative layer group on RTX 2080 Super and exclude checkpoint capture. The optimization is a useful diagnostic even when those timings cannot predict deployment performance. [S07](https://arxiv.org/html/2411.19379v1) [S08](https://arxiv.org/html/2605.05219v1)

### Exact restricted problem

Consider one retained path with full KV resident. Positions 1 through N are legal aligned boundaries. Position 0 is free. Let p[t] be the next overlap probability at t given a return, including zero overlap. Let c(i,t) be calibrated replay time from checkpoint i through t. Assume equal snapshot sizes, a fixed tier, and that the deepest eligible checkpoint is cheapest.

For consecutive retained boundaries i and j, the expected cost for overlaps in [i,j) is W(i,j). Define F(k,i) as the remaining weighted cost starting at i with at most k more snapshots. Index N+1 denotes the end, never a stored state.

```text
W(i,j) = sum over i <= t < j of p[t] times c(i,t)
F(0,i) = W(i,N+1)
F(k,i) = min of W(i,N+1) and
         W(i,j) + F(k-1,j) over i < j <= N
```

The first subsequent checkpoint partitions the remaining depths, giving the recurrence. Precompute row sums in O(N²), then use O(kN²) transitions offline. This conservative version accepts general measured replay costs. With linear token cost the paper exploits monotone slopes to solve this in O(kN). [S08](https://arxiv.org/html/2605.05219v1)

**Example.** In units of 1,024 positions, suppose depths 2, 5 and 8 have probabilities 0.50, 0.35 and 0.15. With linear replay, one snapshot at 2, 5 or 8 saves 2.0, 2.5 or 1.2 units in expectation. A terminal-only policy misses the best placement.

Use the gap between this oracle and cheap online policies to decide if additional complexity merits investigation. For mixed tiers a deeper checkpoint can be slower to retrieve. For shared paths, snapshots compete across branches. Both conditions break the decomposition. A fair comparison must include capture latency, displaced pages and the probability that a snapshot survives until reuse.
