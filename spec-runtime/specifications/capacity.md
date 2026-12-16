[Design](../README.md) · [Reservation owner](../runtime/lib/state/reservation.md) · [Formal model](../formal/SpecRuntime/Scheduler/Capacity.lean) · [Progress requirements](../runtime/lib/state/feasibility.md)

# Scheduler capacity in one replica epoch

**Scope.** The replica owner accounts for each grant once across all ranks and pools. A resource coordinate can identify a rank's HBM in bytes, a pinned pool in bytes or a queue in slots. Amounts in different coordinates never offset one another. Each theorem covers arbitrary resource types and every finite legal trace. The [claim register](../evidence/claims.yaml) controls the evidence status.

| Claim | Lean declaration | Exact obligation |
| --- | --- | --- |
| CAP-01 | `SpecRuntime.Scheduler.capacity` | From an empty ledger with fixed budgets, no claim exists at or above the next key. For every coordinate, free plus all outstanding claims equals capacity, and both terms individually stay within capacity. |
| CAP-02 | `SpecRuntime.Scheduler.noSecondRefund` | After a refund at key i and any finite legal suffix, every proposed second refund at i is impossible, even with a different reason. |

## Transition contract

`Step` is the authorization relation. The functions that compute a debit and credit are ordinary mathematical functions and can also describe an illegal update. Only a transition accepted by the relation counts. A rejected request leaves no ledger change.

1. **Grant.** Check the complete demand vector against the owner's current free vector while the epoch is open. Install the entire vector at a fresh natural-number key, subtract each demand and advance the key. An implementation must version-check stale proposals before this point.
2. **Fault.** Freeze admission for the rest of the epoch. Leave every claim and free amount unchanged. The supporting theorem `quarantine` proves that every later state blocks new grants, even after drain.
3. **Refund.** Require the issued key and its active claim. Derive the returned amount from the stored vector. Clear the entry and credit that amount atomically. External evidence must certify a clean abort, final use or isolation of all charged ranges. A frozen epoch accepts final use or isolation only. Cancellation and timeout grant no refund.

`charged` sums live claims below the issue counter independently of the free counters. Induction shows how appending a grant adds one exact term and clearing an arbitrary earlier claim removes exactly its stored term. The fit guard prevents natural-number subtraction from hiding a deficit. Cleared keys stay below the counter and absent from the ledger. This proves single consumption even for a zero-sized claim, where accounting equality alone could miss a duplicate.

## Controls that distinguish the rules

**Wrong admission.** In `pooledCounterexample`, ranks have 156 and 80 MiB available. One replay demands 112 MiB on each. A pooled check approves 224 ≤ 236. An unguarded debit would leave the second rank with zero free and 112 MiB charged against 80. The model rejects the grant. These are illustrative inputs from the [reservation example](../runtime/lib/state/reservation.md).

**Reachability.** In `drainTrace` the same starting budget accepts 72 MiB on each rank at key 0. Final use returns that vector. A new grant of the same size uses key 1. A fault leaves rank 1 with eight MiB free and 72 charged. Isolation returns key 1, restoring its 80 MiB. A stale refund of key 0 cannot clear key 1. This is a feasible accounting trace under the declared assumptions. The implementation must separately check alignment, fragmentation and a joint progress path.

## Assumptions and outstanding obligations

- **One atomic owner.** Each successful vector mutation has a single serialization point. The proof does not establish lock-free, concurrent or distributed implementation correctness. No machine counter may wrap. The local key numbers accepted grants only. Bind each to a unique epoch, issue and plan, including when rejected attempts leave gaps in the issue sequence.
- **Complete cost.** The charged amounts already account for overlapping temporaries, shared physical aliases, in-flight copies, output, emergency credits and retained allocations. Aliases count once in physical bytes and separately for every use obligation. Omission of a byte or reader can invalidate the physical interpretation while the accounting theorem still holds.
- **Validated evidence.** A receipt label is an assumption about the matching [issue](../runtime/lib/replica/issue-protocol.md) and [last consumer](../runtime/lib/state/last-use.md). The scheduler proof does not validate devices, callbacks or the underlying completion evidence. Starting a new epoch requires independently established isolation or an explicit carry-forward of old liabilities.
- **Separate progress gate.** The model checks simultaneous scalar budgets per coordinate. It does not construct an aligned allocation, a legal completion order or a latency bound. Replay the [two-pool deadlock](../runtime/lib/state/feasibility.md) against any implementation claiming that fit alone suffices.
- **Reopen the proof** before permitting partial refunds, key recycling, concurrent mutation, compaction that changes a live charge or admission after an epoch fault. Until then retain the whole charge or defer. Compare every debit and return against an independent slow ledger, including a duplicate return after a fresh grant and a fault between ranks.
