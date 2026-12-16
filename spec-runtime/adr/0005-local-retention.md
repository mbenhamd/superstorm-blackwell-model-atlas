[Overview](../README.md) · [Mathematical contract](../specifications/retention.md) · [Research](../research/frontier/premix.md) · [Observation protocol](../rfc/0005-restart-traces.md)

# ADR 0005 · Compare the history lost by a set of withdrawals

**RET-01 · HYPOTHESIS · Proposed for 0.9.6.** Start with one local replica. When an allocation would displace cached objects, compare complete withdrawal sets using only the requests already waiting. Preserve eligibility and the existing owner protocol. Try a small extension in the stronger compatible engine before investing in a separate worker.

## Why this decision

A snapshot at depth eight can replace a snapshot at four when all eight attention pages survive. Both may still require page three. Separate recency scores do not reveal which continuations a joint withdrawal destroys. [Premix](https://arxiv.org/html/2612.17776v1#S3) asks which dependencies remain together and what recovery would cost. Our first question is narrower. If two admissible withdrawals make room on every constrained GPU, which one causes fewer prompt positions to be processed again by this queue?

**KV-03** answers that question on a finite menu. It does not choose the menu or prove a latency benefit. A candidate minimizing positions might delay a short request, choose an expensive attention shape, or cost more to find than the work it saves. The [benchmark protocol](../bench/restore-study.md) records those failure modes.

## Alternatives considered

| Approach | What it buys | Reason to retain or reject it |
| --- | --- | --- |
| Existing vLLM or SGLang settings | Supported behavior without a new owner or allocator | Keep if the tuned path meets the need. Preserve rollback, branch hits and comparable memory limits. |
| Local menu with exact dependency sets | Inspectable loss per waiting request and per-pool eligibility | First extension to test. Compare with the same offers and no change of kernels or placement. |
| Full multi-tier recovery planner | Joint transfer, queue and replica decisions | Revisit only when exposed reloads or routing explain a material share of the remaining delay. A local count cannot choose a remote copy. |

## Ownership and rollback

1. **State** provides complete, ready alternatives and physical keys at one revision. Include cold execution only with the original input and appropriate authority. One object may support several waiters. An active lease makes it ineligible for removal.
2. **Policy** ranks a bounded set. It may discard an invalid candidate but cannot create a checkpoint or release memory. Return no choice on exhaustion. Preserve a deterministic tie order and the full comparison record.
3. **Replica** revalidates the queue, bindings, versions and reservation under the existing mutation owner. The [last-use protocol](../runtime/lib/state/last-use.md) governs physical reuse. No prepared or running reader is evicted to satisfy a score.

Stop on any wrong continuation, ownership violation, uncontrolled arithmetic, increased failures or breach of the fresh-request limits. With no measurable improvement after charging CPU search and extra capture, turn the policy off and retain the compatible incumbent. No release or API decision follows from this proposal.
