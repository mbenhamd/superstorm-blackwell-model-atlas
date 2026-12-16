[Restart lookup](prefix.md) · [Policy owner](../runtime/lib/policy/retention.md) · [Physical release](release.md) · [Evidence register](../evidence/claims.yaml)

# Which eviction loses the least reusable history?

**KV-03 · One decision on a frozen local snapshot.** Suppose a worker needs room on two GPUs. Removing an older checkpoint may destroy one restart. Removing a page shared by several checkpoints can destroy all of them. Compare the *complete sets of objects that would remain* for the requests already waiting. Count lost positions once per request and reclaimable bytes once per physical range.

## Inputs and result

A coordinator supplies a finite ordered list of proposed withdrawals, a list of byte deficits by memory coordinate, and the actual waiting request instances in scope. A coordinate names one fungible pool on one rank. Combine simultaneous demands on that pool into one deficit before calling the selector. A missing coordinate has no deficit. The selector may return only an offered withdrawal, together with its total loss. It returns no choice exactly when no offer passes.

- The physical directory assigns a unique ID to each disjoint range at its specific generation, pool and rank. Every present entry has a positive byte count, a coordinate and a flag permitting or forbidding withdrawal. A protected object is still readable. An unknown ID cannot support a restore and cannot be selected as a victim. Normalize repeated victim IDs when counting bytes.
- Each waiter supplies its cap and a list of exact alternatives. An alternative consists of a depth in input positions and the entire set of physical IDs needed together at that depth. Distinct alternatives at the same depth are allowed. The supplier must check history, media, numerical lineage, epoch, adapter, layout, policy and readiness as in [KV-01](prefix.md). The selector works on eligible local options only. It never unions pieces of different alternatives.
- A candidate must contain only known withdrawable ranges. For every coordinate, their distinct bytes must meet its deficit. Every waiter must retain an offered alternative at or below its cap. Include an explicit depth-zero option with no dependencies only when replay from the original input is legal. No implicit restart exists.
- For each waiter let b be the maximum supported depth before the withdrawal and a the maximum after it. Removal cannot increase this depth. Its loss d is the unique natural number satisfying a + d = b. Minimize the sum of d over the listed waiters. The reference implementation prefers the first tie. The mathematical guarantee permits any minimizer.

## Two queued requests distinguish equal-byte choices

A and B each have a four-position restart requiring their own final KV page and recurrent snapshot. Other necessary KV pages remain resident. Both inputs are available for full replay. The two snapshots have the same size, as do the two final pages. The one pool needs space for one snapshot and one final page.

| Withdraw together | A before → after | B before → after | Additional positions |
| --- | ---: | ---: | ---: |
| A snapshot and B page | 4 → 0 | 4 → 0 | 8 |
| A snapshot and A page | 4 → 0 | 4 → 4 | 4 |

The second choice preserves B. With no cold option for A, both choices must be refused. A shared ancestor listed twice still returns its bytes once. Any plan with a live copy on that ancestor must respect the independently supplied protection flag. A lower checkpoint can survive the removal of an unrelated snapshot even when a required KV gap invalidates several later points.

## Handoff and limits

The output ranks proposals. Only the [owner protocol](../runtime/lib/state/last-use.md) can close issuance, establish final use and return a physical range. Recheck the directory, object generations, waiter set and actual reservation before changing any binding. Rebuild the comparison on change. Charge shared pages once, even if several logical requests lose work. Reject an unrepresentable sum in fixed-width code.

This objective counts positions. It leaves out transfer time, kernel cost, arrival predictions, actual capture, queue fairness, fragmentation and the cost of constructing the offers. Restricting the menu can miss the best physical action. A changed dependency, an alias assigned two IDs or a lost guarantee about a protected reader reopens the mapping. Suspend the policy if differential testing finds a wrong continuation, an inadmissible withdrawal or a practical regression.

## Evidence for the mathematical claim

In [Retention.lean](../formal/SpecRuntime/KVCache/Retention.lean), `deepest_exact` reuses the [predecessor proof](../formal/SpecRuntime/KVCache/Prefix.lean). A positive depth needs at least one backing ID. A zero-depth alternative may also name required IDs. `removal_bound` proves that any later hit had an equal or deeper predecessor. `loss_exact` relates the computed subtraction to an exact addition witness. `distinct_mem` and `distinct_counted_once` preserve each ID exactly once. `allowed_exact` checks each supplied deficit. `select_exact` and `no_choice_iff` bind the result to the complete menu.

The [independent challenge](../reviews/retention.md) covers the statement, its premises and the control failures. Compare [the three executable views](../tests/conformance/changes/retention/README.md) on their finite domain. The [matched trial](../bench/restore-study.md) asks the separate performance question.
