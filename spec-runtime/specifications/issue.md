[Design](../README.md) · [Issue protocol](../runtime/lib/replica/issue-protocol.md) · [Parent lifecycle](../runtime/lib/flow/parent.md) · [Lean model](../formal/SpecRuntime/Distributed/Issue.lean) · [Claim register](../evidence/claims.yaml)

# Grant, commit, refusal and cancellation for one request

**Scope.** One surviving owner handles a single-stage request with one sealed plan and one attempt. The model accepts any finite sequence of observations and control attempts. The rank set is `Fin (n + 1)` for arbitrary natural n. Excluding the empty group matters. An empty set would make “every rank has returned” true before permission escaped. The distributed and lifecycle claims share a transition function so they face the same race.

| Claim | Lean declaration | Exact obligation |
| --- | --- | --- |
| ISS-01 | `SpecRuntime.Distributed.issueSafety` | Publication implies a grant and a matching prepare, ticket and result for each rank. Refusal implies completed clean abort, no grant and a matching no-use acknowledgement from every rank. |
| ISS-01 | `SpecRuntime.Distributed.grantIrreversible` | From a prefix with an accepted grant, every continuation retains it and excludes begin-abort, clean abort and refusal. |
| ISS-01 | `SpecRuntime.Distributed.zeroWorkUnresolved` | If one rank reports zero work after its ticket, every continuation excludes commit and clean abort. Failure or cancellation can still resolve the public outcome. |
| ISS-01 | `SpecRuntime.Distributed.authentic` | Each accepted event occurs in the input history and passes the modeled identity predicate. This is input provenance, with no guarantee of sender authenticity. |
| ISS-01 | `SpecRuntime.Distributed.staleKeysExcluded` | If any of the four original plan fields differs, none of the five rank evidence types at that key occurs in the accepted ledger. The statement spells out the original fields independently of the matching function. |
| LIFE-01 | `SpecRuntime.Distributed.terminalSafety` | The terminal history has length at most one. Every extension preserves an existing terminal. If the owner observes cancellation with no terminal yet, all later histories retain cancellation alone. |

## How to read the transition

`replay` folds a chronological input from an empty ledger. The accepted event list is stored newest first. Projecting it through `outcome` yields the entire terminal history. A single mutable status could hide two publications. This list would expose both. Rejected observations leave the decision ledger unchanged.

- The owner has sent prepare to **every** participant before the trace begins. A rank receipt carries its rank plus epoch, issue, plan digest and slot generation. Exact duplicates stutter. A stale key fails before advancing its phase. Local control events such as grant, commit and cancel are already routed to this request.
- A grant requires every matched preparation, an open terminal channel and no abort in progress. This is the point of possible issue, before any rank receives a ticket. Tickets can arrive after cancellation when already authorized. Only a ticketed rank may return a result or report zero work.
- Commit checks all matched results. It has no separate grant check. Induction on the ledger links each result to a ticket, each ticket to a grant, and that grant to all preparations. A local zero excludes the corresponding result.
- Starting an abort blocks later grants. All ranks receive an abort request, even those with delayed prepare responses. Acknowledgements certify no submission and removal of provisional rights. Clean abort waits for all of them. Refusal is a separate terminal attempt. A prior cancellation remains the winner while abort bookkeeping proceeds.
- Cancellation, publication, refusal and failure compete at the same owner. No terminal decision certifies that a physical allocation can be returned. Keep the [last-use proof](../runtime/lib/state/last-use.md) and [refund conditions](capacity.md) separate.

## Short distinguishing traces

Each example below has a checked two-rank witness in `SpecRuntime.Distributed.Witness`.

| Fixture | Perturbation | Expected observation |
| --- | --- | --- |
| `race` | After both results, attempt commit then cancel. Reverse the last two events. | Exactly publication in the first case, exactly cancellation in the second. |
| `grantOnly` | Attempt abort, all no-use acknowledgements, clean and refuse immediately after grant, before any ticket. | The permission survives. No abort or terminal decision is accepted. |
| `delayedAfterCancel` | Cancel immediately after grant, then deliver a ticket and result for rank zero. | The result is recorded. Cancellation remains the only terminal. |
| `cleanRefusal` | One prepare reply, abort, one abort acknowledgement, clean and refuse. Retry the last two decisions after the missing acknowledgement. | First attempts stutter. Refusal succeeds only on the retry. |
| `duplicateCounterexample` | After both tickets, count two copies of rank zero's result. | A count-only rule passes with no rank-one result. The real commit attempt fails. |
| `staleGeneration` | Deliver rank one's result with the wrong generation, then retry with the correct generation. | Only the latter enables publication. |
| `localRollbackCounterexample` | Both ranks have tickets. Rank zero reports no work. | The broken local test permits rollback while rank one can still use the resource. The group retains its grant and can report failure. |

## Why an independent key check matters

The stale-result example alone misses a weaker validator. Remove the slot-generation comparison from `matchesPlan`, retaining the epoch, issue and digest comparisons. The stale result still lacks its corresponding ticket. Even a spurious stale ticket and result cannot supply the specific fresh result required by commit. Yet a stale preparation could enter the ledger. The field-level `staleKeysExcluded` obligation catches that change even when a statement phrased solely in terms of `matchesPlan` still holds.

For a mutation check, feed each independently changed copy to `lean -DwarningAsError=true --stdin`. Retain the original statements and proofs. Omitting the slot comparison leaves unsolved goals in the field-level theorem. Accepting commit on rank zero alone contradicts `duplicateCounterexample`. Allowing begin-abort after grant contradicts `grantOnly`. Removing the terminal guard contradicts `race`. Rejection of these mutations tests these particular controls only.

## Assumptions and outstanding obligations

The model assumes serialized observations, no counter reuse, immutable plan binding, reliable classification of the incoming receipt and an owner that survives. The plan key abstracts the exact ordered projections. A result means a validated output for the whole required rank contribution. Control events have no explicit request key. Validate their routing before the transition. The theorem does not validate queue transport, authentication, shape checks, result bytes or memory ordering.

A conflicting payload under the same phase and key is unrepresentable here. A result followed by zero work for that same ticket is ignored by the filtered decision model. The real receiver must detect conflicts, escalate under the [issue protocol](../runtime/lib/replica/issue-protocol.md) and preserve outstanding obligations. The absence of that fault path in this model is a verification gap. A lost acknowledgement can block forever. There is no liveness, crash recovery, exact network delivery, multi-child composition or C++ conformance claim.

Before extending the theorem to a new owner or retry policy, compare accepted events and public output after every prefix with an independently instrumented implementation. Replay the [issue orders](../tests/conformance/issue-orders.md), conflicting duplicate, delayed rank, stale epoch and cancellation immediately before and after the first delegated grant. Reopen this decision if any grant can escape before the owner's linearization point or two workers can publish for a single parent.
