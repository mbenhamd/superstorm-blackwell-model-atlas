[Design index](../INDEX.md) · [Claim register](../evidence/claims.yaml) · [Lean source](../formal/SpecRuntime/Memory/Retirement.lean) · [Rank protocol](../runtime/lib/replica/issue-protocol.md)

# SPEC · Retirement of a physical range

**Scope.** One range, one serialized release owner, any type of lease IDs with decidable equality, any finite number of transitions. Each alias must charge the same physical range. A copy has a separate destination ledger. Apply the [handoff rules](../runtime/lib/flow/handoff.md) to identify the ranges first.

| Claim | Classification | Checked statement in `SpecRuntime.Memory` |
| --- | --- | --- |
| MEM-01 | PROVEN | `retirement_safe` proves that every authorized but unstarted or active read has a pending charge in every reachable state. A reusable range has no such reads at any generation. |
| MEM-02 | PROVEN | `no_grant_after_close` proves that once a generation is closed, no continuation can grant a ticket for that generation, even after reissue. |

The claims cover the transition system below. Both use the pinned toolchain and its standard library. The transitive axiom sets are `propext` and `Quot.sound` for MEM-01, and `propext` for MEM-02. The same two claims leave implementation conformance open.

## Protocol and proof

A ticket pairs a natural-number generation with an ID unique to one lease in that generation. The owner tracks pending debt. A separate semantic history tracks the stage of each possible read. Retirement inspects only closure and current-generation debt. It never consults the history to decide whether hardware is idle.

| Accepted transition | Required observation and effect |
| --- | --- |
| Register | While issuing, reserve a fresh current ticket. Set its debt before permission can escape. |
| Grant or withdraw | Grant an ungranted reservation only while issuing. Alternatively, withdraw the ungranted reservation and permanently spend that ticket. |
| Start, finish, receive | A grant may start even while draining. Actual final use permits a finished stage. Only its matching current receipt can consume the pending debt. |
| Close | End new registrations and permissions. Existing reservations, grants and actual reads survive. |
| Retire | Draining plus an empty current ledger permits reuse. A missing receipt leaves the claim charged. |
| Reissue | Advance the generation by one before admitting any new lease. Old ticket history persists in the model. |

**MEM-01.** The inductive invariant `covered` includes the intervals before grant and between physical completion and receipt. Each tracked ticket is pending, current and outside the reusable phase. Consequently the retirement test also excludes outstanding readers from prior generations. `grant_precharged` and `start_precharged` inspect the predecessor state. `debt_origin` and `grant_registered` give an existential path through earlier registration of that ticket to the same state. The path relation does not retain an event log for audit.

**MEM-02.** A generation is closed when older than the current one or when current and no longer issuing. `stays_closed` preserves this fact. `no_start_after_retire` excludes even a previously authorized launch on the retired generation in any later reachable state. `stale_receipt` excludes wrong generations. `receipt_once` prevents later registration, receipt or start with the same spent key.

## Counterexample and positive controls

- **Missing reader.** Register R, grant R, close. A faulty check that forgets R now sees every other debt clear. R may still start. The Lean witness `forgotten_reader` establishes this reachable state, the blocked real ledger check and the legal late start. Client cancellation alone may not even close every grant source.
- **Arbitrary fan-out.** `arm_many` reaches simultaneous outstanding grants for any list of distinct IDs. Different reads by the same consumer require different IDs.
- **Successful reuse.** `recycle_witness` continues the delayed start through final use, receipt, retirement, reissue and a new grant under generation one. The old receipt cannot discharge that grant. This is a possibility proof, without fairness or an eventual-release guarantee.

## Obligations outside the proof

**UNKNOWN.** No refinement yet connects C++ or GPU execution to the model. Prove complete mediation of host callbacks, replay permissions, peer operations, cache holds and physical aliases. Establish correct last-use ordering for every truthful finish signal, uniqueness across restart and counter rollover, and serialized accounting. A timeout supplies none of these. Ambiguous grants remain charged until resolved. Isolation recovery, writers, range overlap, bounded storage for old identities, weak memory and liveness require separate arguments.

Keep the [bounded event orders](../runtime/lib/state/last-use.md) and [host checks](../tests/conformance/memory.md) as independent controls. Reopen this decision if a provider can initiate an unregistered read, discharge two consumers with one receipt, resurrect a spent ID or issue a write before the modeled retirement. Disable that reuse path pending a corrected model and implementation evidence.
