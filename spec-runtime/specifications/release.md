[Scope map](README.md) · [Lean source](../formal/SpecRuntime/Lifecycle/Release.lean) · [Independent challenge](../reviews/formal-statements.md) · [Claims](../evidence/claims.yaml)

# When can the owner refund one physical range?

**BRG-01 · PROVEN for one conditional transition. BRG-02 · PROVEN for a closed multi-range, multi-rank joint transition system.** For a single supplied `Release`, `SpecRuntime.Lifecycle.refund_safe` joins [issue](issue.md), [retirement](retirement.md) and [capacity](capacity.md). To close its single-range and generation-only substitution gaps mathematically, `SpecRuntime.Lifecycle.Joint.jointInvariant` and `jointRefundSafe` ([JointRelease.lean](../formal/SpecRuntime/Lifecycle/JointRelease.lean)) place all physical allocations, scheduler capacity, frozen nonempty `OwnerRecord`s, interrupted-submission flags and distributed issue logs inside one closed `JointStep` relation with no unbound refund bypass. **REF-01 · UNKNOWN** remains open for whether actual C++, CUDA and HIP implementations refine this joint model.

## Why conservation is insufficient

Suppose a single unit of free space backs a read. Debit the unit. Register the read, grant it and delay its start. Accept a scheduler refund labeled clean abort without consulting the reader record. Free capacity is one again and the sum of held claims is zero. The reader can still start. `independentLedgers` constructs exactly the incompatible end states. A conservation check would accept this history.

## Proof interface

| Supplied premise | What the proof derives |
| --- | --- |
| A sealed plan, rank, input history and matching binding key. The slot generation equals this range's generation. | The planned generation matches the memory state being retired. |
| A clean marker for a clean-abort receipt, or the rank's matching ticket for final use. The isolation case is empty. | Clean abort excludes grant. A final-use ticket implies grant. The ticket alone supplies no completion evidence. |
| A reachable range and a valid retirement transition. | The resulting state has no outstanding reader. No future legal path grants or starts a ticket of the retired generation. |
| A path from empty capacity to the supplied prior ledger and a legal refund for the binding's charge. | Free plus charged equals the budget at every coordinate afterwards. No extension can refund that key again. |

`releaseWitness` supplies both a clean route and a route with permission, cancellation, delayed start after closure, finish, receipt and retirement. The histories are separate inputs. No theorem here serializes the whole system or constructs a receipt from an untrusted message.

## What must remain charged

Consider allocations A and B on the same rank, both with generation zero. A retires. B has an outstanding grant. A proof about A still holds when B exists. Anyone looking up a refund using generation alone could incorrectly pass A's evidence for B. Run the independent [same-generation substitution](../reviews/formal-statements.md) to reproduce this gap.

The one-range interpretation requires that this key pay only for this physical range and its coextensive resources. A vector key covering another rank or additional non-coextensive storage requires a join over **every** obligation. Releasing one rank gives no evidence about the other.

| Required implementation test | Expected result |
| --- | --- |
| Substitute a retired range with the same generation for a live allocation. | Reject before credit. Preserve the original live charge. |
| Debit a two-rank vector and retire only the first rank. | Keep the vector held. If splitting is required, price and prove independent keys before issue. |
| Cancel after ticket, deliver the last receipt twice, then reuse the slot. | No early credit, one valid credit, no effect on the new generation. |
| Lose the owner, or report isolation without a proof that further use is impossible. | Quarantine. The modeled refund has no isolation branch. |

## Multi-range, multi-rank owner-bound transition system (`BRG-02`)

[JointRelease.lean](../formal/SpecRuntime/Lifecycle/JointRelease.lean) implements the closed joint transition system specified above:

1. **Frozen owner binding and per-charge issue isolation.** `JointStep.enroll` installs a nonempty `OwnerRecord` atomically at debit time, indexing every obligation by explicit physical `AllocationId` (`rank`, `allocId`, structural `byteStart`/`byteLen` tags) and plan-bound `Distributed.Key` (`epoch`, `issue`, `digest`, `slotGeneration`), requiring every bound allocation to be live in `.issuing` at that generation. Distributed issue logs are keyed per charge (`issueLog : Nat → List Event`) so distinct plans on concurrent charges cannot leak `.grant` or `.beginAbort`.
2. **Derived retirement and no-bypass refund.** `JointStep.memStep` logs `(alloc, generation)` into `retiredLog` solely when an actual `Memory.Step .retire` executes. `JointStep.refund` is the sole transition that clears any live claim (`jointRefundSafe`), leaving every other charge and record untouched, requiring every bound obligation to be retired and routed cleanly in that charge's own issue log, preventing clean-abort discharge after `JointStep.interrupt`, conserving per-coordinate capacity, and blocking any second refund.
3. **Isolated negative controls and positive witness.** Every negative control populates full distributed routes and live claims so its target guard is the sole blocker: `swappedSameGenRefused` retires range A (`allocId = 100`, `gen = 0`) while charge `0` binds armed range B (`allocId = 200`, `gen = 0`) with valid `.finalUse` tickets; `missingRankRefused` retires rank `0` alone on a two-rank charge with valid `.finalUse` tickets on both ranks; `interruptedCleanAbortRefused` exhibits a pre-interrupt state where `.cleanAbort` IS enabled (witnessing clean-abort reachability) and steps `JointStep.interrupt 0` to block it; `jointReleaseWitness` executes two distinct plans (`planA` on charge `0` across two ranks with delayed start after closure, and `planB` on charge `1`), discharging charge `0` while preserving charge `1` and its empty `planB` issue log.

**Remaining runtime boundary (`REF-01`).** [speculation_contracts.cpp](../tests/conformance/speculation_contracts.cpp) mirrors both negative substitution controls (plus concurrent serialized multi-rank receipt delivery) in a host C++23 fixture (`HOST-02`). Full C++/CUDA/HIP refinement, crash recovery across coordinator death, authenticated sender identity and device-side last-use ordering remain outside Lean and keep `REF-01` at `UNKNOWN`.
