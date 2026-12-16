# Types that protect the commit boundary

These are proposed type contracts in schematic notation. They are intentionally incomplete as C++ declarations. Local owners are move-only. Tokens on a wire are identifiers, never owners. Reconstitute authority by lookup and validation inside the owning process.

```text
SeqKey       = { replica_epoch, slot, generation }
PageKey      = { replica_epoch, rank, pool, slot, generation }
LeaseId      = { replica_epoch, issue, rank, ordinal }
Reservation  = unique tentative claim on a set of LeaseId
StepPlan     = immutable record + keyed state dependencies
Accepted     = unique flight + immutable StepPlan owner
Completion   = { epoch, issue, group_plan_digest, rank, slot_gen, phase, status, data }
Commit       = ordered decision over validated completions
```

A PageKey identifies storage. Each LeaseId names one obligation, resolving to one PageKey plus owner, range and rights. Two readers require two IDs even if they read identical bytes. An issue number never repeats inside its epoch. Replanning the same logical step consumes a new number.

## Narrow the operations a caller can express

| Operation | Success | Failure and ownership |
| --- | --- | --- |
| propose(snapshot) | A choice plus expected versions. Pure, repeatable. | No state changed. The scheduler can produce a smaller candidate. |
| reserve(choice) | A unique reservation owning provisional deltas on every rank. | Stale version or shortfall. Undo reversible deltas only. Version independent safe maintenance before the next proposal. |
| seal(reservation) | Frozen bindings and preallocated completion slots. | After remote prepare, retain claims until every contacted rank confirms abort and release or the supervisor proves isolation. |
| submit(sealed) | The preinstalled owner receives the complete group status. | Clean rollback requires no escaped permission, no issued work and proof that every remote claim was released. Uncertain progress retains the preinstalled owner. |
| resolve(flight) | Committed output, cancelled output or a fault. Logical progress and physical retirement are separate. | Duplicate and stale receipts cannot change terminal counters twice. |

An ownership wrapper is useful only if all paths obey it. A moved-from owner is empty. Install the stable owner, including a retirement slot, before any work may escape. A stack unwind drops only a local reference. After authorization, unresolved work remains with the owner, even if a provider throws or a rank dies.

**Adversarial review.** Reuse a sequence slot immediately after a cancel. A late old completion may finish retiring its own lease. It must not satisfy the replacement request's receipt bitmap, generate output or reduce the new generation's reference count.
