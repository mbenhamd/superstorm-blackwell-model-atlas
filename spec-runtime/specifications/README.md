[Design](../README.md) · [Formal project](../formal/README.md) · [Status register](../evidence/claims.yaml) · [Review](../reviews/formal-statements.md)

# Verification by engineering obligation

## Client and deployment decisions under review

| Decision | Status in this proposal | Distinguishing case |
| --- | --- | --- |
| [API-01](../adr/0002-public-api.md) and [SERVE-01](serving.md) | API choice is a hypothesis. Live eligibility remains unknown. | Keep an old alias during rollback. Reject the old generation even when a previously qualified artifact returns. |
| [BENCH-01](../rfc/0002-benchmark-admission.md) | Cross-path evidence remains unknown. | Two attempts share a deployment key but cross different gateways. Preserve both before comparing versions. |
| [FLEET-01](catalog.md) | Artifact rights and real eligibility remain unknown. | Reject a processor change even with the same base weights. |
| [POLICY-01](../adr/0003-service-policy.md) | Live authorization, accounting and isolation remain unknown. | Expiry at attachment forbids adoption. Existing readers may still own the memory. |
| [CLIENT-01](../rfc/0003-client-validation.md) | Installed result semantics remain unknown. | A truncated stream returns HTTP 200 without a usable result. |
| [VIS-01](../adr/0004-visual-generation.md) | Local image and audiovisual profiles remain unknown. | Reject a hidden hosted component, missing audio decoder or incompatible export. |
| [JOB-01](../rfc/0004-media-jobs.md) | Durable publication and complete delivery remain unknown. | Replay a stale receipt after cancellation and try to expose a partial clip. |
| [LOAD-01](service-capacity.md) | Planning hypothesis with a [limited arithmetic model](../reviews/serving-screen.md). | The normal and degraded budgets pass while the transition fails. Hold the candidate. |
| [RET-01](../adr/0005-local-retention.md) and [TRACE-01](../rfc/0005-restart-traces.md) | Local withdrawal benefit is a hypothesis. Live attribution is unknown. | A peer skips more work than the best local point. Avoid charging the local gap again. |

## Registered mathematical scope

These are the current mathematical boundaries (P0 safety and exactness obligations plus P1 scheduling and numerical contracts `POL-01`, `NUM-01`, `MOE-01`, `CTC-01`). Each row points to the controlling statement and an observable case for an implementation test. Supporting lemmas and witnesses appear under the same claim ID. A proof for one row does not certify the others.

| Engineering obligation | Checked claim | Implementation challenge |
| --- | --- | --- |
| Physical lifetime and safe KV recycling | [MEM-01, MEM-02](retirement.md) | Arm a peer before cancellation and let it start afterwards. Advance the generation and replay the old receipt. |
| Prefix identity and allocation bounds | [KV-01, KV-02](prefix.md) | Remove a required depth from one rank. Attempt to write the first byte of a sibling. |
| Withdrawal of complete dependencies | [KV-03](retention.md) | Compare equal bytes with eight versus four lost positions. Protect a shared page and remove every cold option. |
| Scheduler admission and allocator accounting | [CAP-01, CAP-02](capacity.md) | Pool two unequal budgets, fault the epoch and try to return a spent key. |
| Issue, commit and request outcome | [ISS-01, LIFE-01](issue.md) | Duplicate one prepare, delay the other rank and race cancellation with publication. |
| Speculative decoding | [DEC-01, DEC-02](correction.md) | Give a target token positive mass outside proposal support. Check both residual branches. |
| Adaptive speculation, ragged batching and payoff | [DEC-03, DEC-04, POL-01, HOST-02](adaptive-speculation.md) | Drop a sampled token and redraw (`3/4 ≠ 1/2`), accept `(0,3,1,2)` in one batch, and cross a non-unimodal NFP bucket edge. |
| Refund across all three ledgers | [BRG-01, BRG-02, REF-01](release.md) | Swap two physical ranges of equal generation, withhold one rank in a multi-range grant, or attempt clean abort after interruption. |
| Block quantization, MoE routing and greedy CTC | [NUM-01, MOE-01, CTC-01](numerics.md) | Saturate past the top FP4 level, let two ranks independently claim one expert's last slot, or drop blank state between `[A, blank]` and `[A]`. |

An unrestricted allocator still needs bounds for actual placements, fragmentation, pointer arithmetic and overlap. Prefix validity depends on the state components supplied. Eviction still requires a real last-use observation for every alias. See [SpecRuntime/Numerics](../formal/SpecRuntime/Numerics/README.md) for what remains open beyond the base P1 quantization, routing and greedy-CTC statements.

Keep each statement close to its [owning component](../architecture/skeleton.md). Add the mathematical projection here and bind it to a [registered claim](../evidence/README.md). Historical design notes retain their original scope.
