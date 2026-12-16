[Task contracts](../schema/task-contracts.md) · [Issue protocol](../replica/issue-protocol.md) · [Review](../../../architecture/task-tradeoffs.md) · [Service surface](../../adapters/http/task-api.md)

# One public request may own many independent issues

The parent answers **what the client is still owed**. A replica answers **which work its ranks may issue and commit locally**. A rank answers **when each resource can be released**. On a single-step request the same service loop can perform the first two roles. For every parent, including one using specialist pools, permit at most one terminal decision. Eventual completion also needs a surviving authority, progress and an enforceable timeout or recovery path.

## Identity and events

| Key | Identity and invariant |
| --- | --- |
| Parent | Service incarnation, request ID, generation and pinned task profile. Keep the access domain, output limits, deadline and channel policies immutable. |
| Child | Parent, stage and logical item path such as page and region, input revision, attempt. Retries change the attempt. A later source revision changes the expected output. |
| Issue binding | Child → replica epoch, issue and row projection, destination buffer generation and result contract. One batch can contain unrelated parents. One child may require several serial actions under separate bindings. |
| Expected slot | Parent, stage, path, input revision and output head. Record the active attempt and required result parts. Count a resolved slot once. Distinct input items with equal content retain different slots. |
| Published event | Parent, channel, event number, kind, declared source interval, result revision and optional replacement base. Retain the delivery cursor separately from the semantic frontier. |
| Leases | Each live input, output or transfer has an owner, bounds, rights, generation and independent final-use obligations. A cancelled logical slot can still have readers. |

On receipt validate the binding, revision, attempt, payload bounds and expected result type before consuming credit or advancing a slot. An identical duplicate is idempotent. A conflicting duplicate is an error. A stale event cannot satisfy a new slot. Still account for and retire its own resources. Separate external request IDs from internal incarnation IDs.

## Bounded transitions

```mermaid
stateDiagram-v2
    [*] --> Open
    Open --> Ready : inputs validated
    Ready --> InFlight : group authorized
    InFlight --> Ready : more legal work
    InFlight --> Waiting : more input needed
    Waiting --> Ready : input or flush
    InFlight --> Complete : all required slots resolved
    Open --> Closed : refused
    Waiting --> Closed : cancel or fault
    Ready --> Closed : cancel or fault
    InFlight --> Closed : cancel or fault
    Complete --> Closed : terminal recorded
    Closed --> [*] : retire ledger
```

This diagram projects a single active path. Sibling actions can be in flight while other children wait. The owner tracks counts and sealed sets, not a single exclusive enum for all descendants. Completion requires closed input where applicable, final expansion manifests, every required result, no unresolved failure, required flushes and authorization to publish. A successful empty set is distinct from an absent manifest. A closed owner rejects new work while existing obligations drain. The diagram does not model recovery after loss of the owner.

1. **Open.** Validate the task, quota, bounded source and minimum known downstream work. Prepare credits for control traffic and at least one legal way to make progress or terminate. For unknown numbers of children, reserve a bounded manifest and a route to complete at least one wave. Large payloads live in owned storage.
2. **Advance.** A task callback validates a transition and proposes a finite list of actions. Apply the transition as one parent mutation. Work items are ready candidates. Establish the association with the tentative local issue before permission, under an ordered handoff. A failed prepare returns the claim only under the [abort rules](../replica/issue-protocol.md).
3. **Cancel versus launch.** Within one process, serialize the last parent eligibility check with the permission transition. For a remote specialist, first record a bounded delegated grant at the parent, including credit and the receiving epoch. Treat it as potentially in flight before sending. The receiving group retains its own launch authority. A racing cancel prohibits new grants and suppresses future publication. Do not promise that an already delegated action cannot start after cancellation. Reconcile or quarantine an unacknowledged grant. Avoid overlapping retries for the same slot by default.
4. **Consume.** A rank result can satisfy a local projection before delivery to the parent. Copy into a precharged result arena or transfer the lease to an acknowledged consumer. Never hold a GPU reservation for an unbounded client write. Defer new admission before exhausting staging. A stopped output channel must still allow retirement, failure and cancellation.
5. **Close.** Record exactly one parent outcome while the owner survives. The last visible channel may still be draining. If the owner dies after possible exposure, mark delivery unknown. Without durable client acknowledgements and recovery, neither process isolation nor a unique key alone gives exactly-once network delivery.

## Verify the producer and select the physical transfer

At each cross-stage join validate the [actual occurrence and range map](handoff.md). A logically complete item may still have a live copy or alias. Keep the issue record until every physical claim resolves, even if the original slot was independently returned and reassigned. The [transfer fixture](../../../tests/conformance/extensions.md) distinguishes those orders.

## A document that feeds retrieval

This fixture is relevant to a research workspace. Keep business logic such as indexing and citation presentation outside the device runtime. Compose two declared tasks with a bounded parent when the client explicitly requests both. The retrieval input might be the page image, extracted text or both. Preserve distinct provenance.

| Event | Required owner decision | Failure it detects |
| --- | --- | --- |
| Page 0 seals an empty region list, page 1 seals regions A and B | Page 0 completes as blank. Page 1 expects exactly the two identities. | Waiting forever for a nonexistent word or treating an unfinished page as blank |
| B returns first and its receipt is redelivered | Accept one B. Hold the page join. | Using a decrementing counter with no slot identity |
| A's old issue fails before authorization. After release proof a new attempt succeeds. A stale receipt arrives. | Only the new attempt fills A. Validate old phase and investigate any claimed unauthorized execution independently. | Mixing versions or evicting the replacement buffer |
| The reader asks for page embeddings over the reconstructed text | Freeze reading order, normalized text and source spans. Bind a documented empty-input policy for page 0. | Encoding completion order instead of page order, or inventing a zero vector |
| The client cancels after encoding begins and a vector shares a batch with a different parent | Suppress only the cancelled items. Preserve other outputs and all outstanding reads. Per-profile page events already committed remain visible. | Cancelling an entire unrelated batch or returning cancelled data |

For a combined service compare three cases. A pure page-image retrieval path can start independently of OCR. A text branch must wait for the corresponding finalized text. A visual QA branch can reuse decoded source pixels only under an identical transform and authorized scope. Equality of tensor width is insufficient for sharing a tower, projector, vector or attention state. Trace both the cost saved and the longer lifetime introduced by a second reader.

## Reserve in units the system can lose

A hypothetical four-page window of 2,480 × 3,508 RGB8 pages holds 104,398,080 bytes before pitch and copies. An additional page-sized FP32 RGB intermediate requires four times the bytes of a single RGB8 page. Count the simultaneous ranges in the correct pools. Retain decoded sources until the last downstream read or use a paid rematerialization path. A detector cap on region count cannot substitute for either byte bound. Exercise a slow client, an oversized single region, a missing result and a cancellation with a late DMA fence on both vendors.
