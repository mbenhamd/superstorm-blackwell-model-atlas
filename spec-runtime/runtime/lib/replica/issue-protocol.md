# Every issue has two independent outcomes

For a composite service, the coordinator's client-terminal role belongs to the [parent owner](../flow/parent.md). Individual replica coordinators own only their group issues and local phase results. For a single-stage request one owner can perform both roles.

The ordering contract below takes precedence over examples elsewhere. An epoch identifies one incarnation of the cooperating replica. Allocate a never-reused issue number within that epoch for every new plan attempt, including a refused attempt. Do not equate the client's ordinal, scheduling iteration and issue number. Drain before any counter wraps.

| Observer | Identity | Authority |
| --- | --- | --- |
| Coordinator | Epoch, issue, immutable plan fingerprint | Sole owner of launch permission, committed tokens, published prefixes and request-terminal outcome. |
| Rank | Epoch, issue, rank, slot generation | Owns physical bindings, peer visibility checks, permitted submissions and every final-use fence. |
| Control ledger | Epoch, issue, rank, slot generation, phase | One entry per prepare, result and retirement phase. Accept exactly one matching message per entry. A conflicting duplicate is a protocol failure. |
| Lease ledger | Epoch, issue, rank, ordinal | Resolves to a range, rights and a storage generation. Two readers of one page own two independent obligations. Cache holds outside a request have their own owner IDs. |

## Resolve the ambiguous cuts

1. **Prepare.** Install a stable in-flight owner before entering any fallible submit path. Reserve credits on all participants. A prefetch issued earlier has its own issue and final-use proof. Prepare alone cannot authorize an execution kernel.
2. **Authorize.** After validating each rank’s specific plan, shape and bounds against one group digest covering the ordered rank descriptors and shared transport schedule, mark the group potentially issued **before** sending the first launch ticket. A rank deduplicates tickets by the same identity and refuses a changed payload.
3. **Observe.** Distinguish an output-ready receipt from retirement. A result carrying an old epoch, wrong plan or mismatched slot cannot satisfy the current ledger. Out-of-order retirement cannot destroy unread result metadata.
4. **Resolve.** Commit only once in sequence order after required outputs are validated. Cancellation winning before this point suppresses output. Any late fault after externally visible output fails the affected service without replaying what was already delivered.
5. **Retire.** Return the physical binding only when the final-use proof holds for every consumer. If peer visibility or device progress is unknown, stop admission and quarantine the epoch until the supervisor proves isolation.

## Clean abort before permission escapes

On a preauthorization refusal, close the issue and abort every rank sent prepare, including those whose replies are pending. A rank remembers the closed issue for the rest of the epoch and rejects any delayed prepare or ticket, drops provisional bindings and acknowledges that no work was submitted. Retain every unresolved claim until acknowledged or isolated. A timeout alone cannot release a claim. Use a reserved control path for the abort and its receipt. A compact closed-issue watermark is legal only for a contiguous closed prefix with separately tracked gaps.

A clean refusal requires proof that no permission escaped and no work was submitted for that issue. Roll back the reversible claims only after the release proof. Independent safe cache maintenance may remain and must advance the snapshot version. Even a documented zero-work reply by one rank cannot clear the whole group after authorization.
