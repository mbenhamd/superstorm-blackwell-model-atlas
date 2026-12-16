[Decision and status](../../../adr/0003-service-policy.md) · [Task API](task-api.md) · [Admission](../../../specifications/serving.md) · [Executable cases](../../../tests/check_cache_policy.py)

# Who can reuse a prefix, and who pays for work?

**POLICY-01 · UNKNOWN.** This proposed service policy concerns reusable intermediate state. It does not store generated answers. It does not select which model weights remain loaded. A read decision is separate from permission to publish a reusable entry, permission to deliver an answer and permission to recycle physical memory.

## Reuse requires a current decision

Start with isolated execution. Resolve the authenticated principal against a server-owned policy. Unknown or revoked service authority stops the request. Missing reuse permission only disables the affected optimization. The API has no public `cache_control` contract. HTTP response caching is separate.

| Read | Publish | Permitted behavior, subject to all other checks |
| --- | --- | --- |
| No | No | Compute privately and retire request-local state. |
| Yes | No | Adopt eligible state and keep new state private. |
| No | Yes | Compute privately. Admit newly computed state if retention policy agrees. |
| Yes | Yes | Consider both operations independently. |

A caller preference can only reduce an existing right. Enforce restrictions from the [artifact and rights review](../../../specifications/catalog.md) for all components. A caller never supplies an authoritative domain or a trusted hit count.

1. **Look up.** Match an authenticated reuse domain, authorization epoch and deployment generation. Resolve the exact weight, adapter, tokenizer, template and processor revisions, ordered media digest and placement, token IDs, positions, attention semantics, numerical mode and compatible physical encoding. A hash can locate a candidate. Validate the complete identity and [joint restart point](../../lib/state/restart-sets.md) before adoption. Treat missing identity as a miss.
2. **Attach.** Revalidate within the commit that pins the live entry and installs distinct read obligations. Require current authority and `now < min(grant_end, entry_end)`. Cap retention by the original server deadline and governing rights. A read cannot extend it. Use one authoritative clock domain for the comparison, never raw monotonic values from different hosts. Fail closed on ambiguous time, restart, version, cancellation or invalidation. The coordinator decides once at each effect and sends a common plan identity, authorization epoch and restart depth. Each rank validates its prepared state against that plan. A missing, stale or divergent acknowledgement aborts the group before issue. A rank may not shorten the prefix unilaterally.
3. **Publish.** Re-read the current publish right, request state and exact new entry identity at the visibility change. Retain only committed, complete state with a live server-bounded lifetime and a proved storage owner. Recheck the complete transitive lineage at publication. Every adopted parent must still authorize derivation under the same applicable scope and epoch. Retain all inherited restrictions and cap the child’s expiry at the earliest parent deadline, current grant end and server cap. Propagate later withdrawal to dependent entries before further adoption. If ancestry is incomplete or invalid, withhold publication or recompute independently under current rights. Do not publish provisional branches. When authorization to serve is revoked, also stop further delivery and apply the cancellation and drain contract.
4. **Invalidate.** Close new reads and publication first. Stop future launches. Revoke stale directory references and drain all applicable host, device, transfer, peer and replay uses. A timeout, duplicate receipt, eviction or policy withdrawal cannot on its own free bytes. Resolve or quarantine uncertain work. The [per-range rule](../../lib/state/last-use.md) governs physical reuse.

**Derived entry.** At time 9 a request appends one position to a reused prefix expiring at 10. The new grant ends at 100 and the server cap is 70. The derived entry must end by 10. Revoking the parent before publication prevents that publication entirely. After publication, a later withdrawal must block attachment even if only an indirect ancestor was withdrawn. The fixture walks each server-recorded parent edge and rejects a missing record or cycle. It assumes complete immutable direct edges. Recording them correctly at runtime remains unproved. A fully independent recomputation without reused parents may use the cap of 70 if all current permissions hold.

**Example.** A lookup at 9 followed by attachment at expiry 10 fails. If an earlier attachment succeeded, two readers, a copy and a replay right may remain. Two receipts for reader A do not settle reader B. The [fixture](../../../tests/check_cache_policy.py) uses a single generation and a set of unique obligations to distinguish the two outcomes. It abstracts the [lease and issue protocol](../../lib/state/lease.md), placement, memory fences and distributed revocation.

Closing a directory entry can free zero bytes. For example, an issued copy can retain the final block needed for a new plan. Preserve a [feasible completion reserve](../../lib/state/feasibility.md). Under pressure revoke unused future replay permissions, stop starting optional transfers and choose a feasible recompute plan if available. Drain or isolate all already-issued copies. Never depend on an uncompleted cancellation to free space.

## Keep entitlement separate from feasibility

The policy owner defines an envelope for each authenticated scope and operation. Bound the raw body before decoding. Reserve explicit maxima for work and output. A cached prompt consumes the same entitlement as an equivalent cold request. State reuse changes actual GPU work, not the authorized input volume.

| Task | Example workload units to bind before the trial | Hard bounds independent of quota |
| --- | --- | --- |
| Chat with or without media | Rendered input positions plus a capped output allowance | Context, images, decoded pixels, frames, tool output and response bytes |
| Embedding or encoding | Items and input sizes by head | Vector dimension, heads, row count and serialized bytes |
| Ranking | Query and passage pairs with token lengths | Candidate count and maximum pair length |
| OCR | Pages with decoded pixel budget | Page dimensions, lines, polygon count and bytes |
| Speech file or stream | Audio time in the negotiated format | Sample rate, channels, duration, frame rate and queued bytes |

Before a live upgrade, reserve a bounded session envelope. Refuse unbounded sessions. Stop accepting frames at the negotiated limit. Signal the negotiated terminal outcome after upgrade. Any future extension needs a fresh grant before accepting extra audio. Never return an HTTP status inside a live stream.

1. Apply a request bucket, a class-specific work bucket and an active-attempt limit. Define capacity, units, replenishment, clock, attempt identity and scope together. A scope spanning replicas needs one authoritative balance or disjoint partitions with a conserved total. Assigning the whole balance to each replica multiplies the burst.
2. Bound waiting by count, memory and the caller’s earlier deadline. Waiting does not reserve future credit. At dispatch, recheck current rights, time, both balances, active limits and a feasible reservation for every participating rank. Do not overcommit the progress reserve. Validate any reuse again at the actual point of effect.
3. Before any issue can escape, the owner serializes the final debit, active slot and prepared-plan decision against an attempt identity. Use the existing [group issue protocol](../../lib/replica/issue-protocol.md). A proved precommit refusal after complete rollback spends no dispatch credit. After commitment keep the debit, even on cancellation. Retain active and physical obligations until resolved or isolated. A repeated message cannot charge twice. An ambiguous issue cannot be retried as a fresh success.
4. Before output, distinguish an unsupported shape, a caller quota or caller concurrency refusal ([429](https://www.rfc-editor.org/rfc/rfc6585.html#section-4)), transient service capacity ([503](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.6.4)) and expiry. Send a retry hint only when grounded. Retry only an unexposed, provably repeatable attempt within its deadline and retry limit. Give it a new identity and run every guard again. After visible output use the negotiated terminal error or mark incomplete.

**Fictional boundary test.** A 12-unit bucket refills by 4 per second. A separate three-request bucket refills by one. Two slots are available in this class. Two chat attempts in the same class cost 3 and 8 units. After both dispatch, one work unit remains. Freeing a slot does not buy the next chat. Conversely, after one tick the work credit reaches 5, but both slots could still be held. Even with a free slot, a rank can refuse for lack of space.

## Account for missing data

For every offered cohort, publish the counts offered, refused by reason, expired, opted out, eligible, attempted, materialized and completed. Preserve failed attempts separately and reconcile retries to one logical request. Split cold and warm, direct and gateway, local and transferred, and each workload. Do not mix task units or expose input data, user identities or raw cache keys.

For cross-engine comparison fix the same offered trace, route and modality with known rendered lengths and a common processor before seeing any hits. Reconcile one disposition per offered request. Include an evidenced zero for a proved non-adoption such as a pre-issue refusal or opt-out. An unknown attempt, missing length or missing adoption is not a zero. Report coverage and withhold the affected aggregate. Do not mix page, audio or vector units into a token denominator.

Report both the offered-cohort ratio and the conditional ratio on eligible first materializations. For either population, record one pair of input and adopted positions per logical request at replica level. Never sum the same request across ranks. A hit means at least one position was actually adopted. Request fraction divides hit requests by requests. Position fraction divides summed adopted positions by summed input positions. Count measured zero as zero. For missing adoption counters show coverage and withhold the full-cohort ratios. An empty denominator has no ratio. Keep repairs and replay in separate counters.

The [prefill example](../metrics/prefill.md) gives 1/2 requests and 3,072/8,192 positions, or 50% and 37.5%. Neither answers whether anyone waited less. Report time to first useful output, queue waits for fresh arrivals, answer quality and useful completions per allocated GPU-hour. Use the [installed trial plan](../../../rfc/0003-client-validation.md) to investigate regressions. Real enforcement and observation are unresolved.

**Why the denominator matters.** Two systems see 1,000,000 positions. A adopts 400,000 out of 1,000,000 eligible positions. B adopts 350,000 out of 500,000 eligible positions. Conditional rates of 40% and 70% reverse the ordering on the offered cohort, where A has 40% and B has 35%. This is a synthetic accounting example. Neither ratio ranks service quality.
