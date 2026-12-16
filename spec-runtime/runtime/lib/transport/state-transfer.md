[Design](../../../architecture/concepts.md) · [Restart sets](../state/restart-sets.md) · [Host offload](../state/offload.md) · [Credits](queues.md) · [Group commit](../replica/issue-protocol.md)

# Price a complete state transfer before surrendering locality

Compare a local restart, a peer restore, a dedicated prefill worker and a shared store as separate candidates. Rank each from the same observation time to the same user-visible outcome. Charge the critical path and the peak resident state at both ends. Include an exact way to recover each required recurrent group. That can mean supplying a complete checkpoint, a sufficient checkpoint and update log, a matching local copy or legal replay from an earlier boundary. An omitted group with no recovery proof invalidates the plan.

## Bandwidth break-even point

In a completely serial comparison, let B denote bytes crossing the bottleneck, r the **observed** payload rate in bytes per second, F the other exposed seconds, and T the avoided seconds of local work. Transfer improves the estimate if F + B/r < T. If T ≤ F there is no winning rate under this model. If the sender still has to compute the prompt, add its queue and compute path too. The full local prefill time can be counted as avoided only when that same work is not also on the remote critical path.

For an example with 4.5 GiB and 100 Gb/s, use 4.5 × 2³⁰ bytes and 100 × 10⁹ bits/s. The wire floor is **386.547 ms**. To beat 265 ms with no other cost requires a payload rate above a break-even threshold of approximately **145.87 Gb/s**. With 12 ms of other exposed delay, the threshold is about **152.79 Gb/s**. At the nominal 100 Gb/s line rate a 265 ms window carries about 3.085 GiB. Keep unverified workload timings out of capacity planning.

### An example that changes the decision with the same model and link

Use [Qwen3.8 group 12](../../../models/fleet/qwen.md) at TP1. Assume one byte per KV element across 16 full-attention layers, four KV heads and 256 elements per head for K and V. This is a hypothetical cache encoding. It gives 32 KiB per position, plus [146.8125 MiB](../../../models/qwen3_5/contract.md) for a single compact recurrent boundary with FP32 matrices and BF16 convolution history. Assume the source already holds the boundary. All rows send one complete recurrent boundary. Exclude metadata, additional scales, alignment, replication, retained history and packaging from sent bytes. The table counts only the payload crossing the link.

| Target boundary | Matching KV retained by receiver | KV sent | Total sent | Ideal 100 Gb/s | Illustrative 80 Gb/s + 12 ms |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 32,768 | 0 | 1,024 MiB | 1,170.8125 MiB | 98.215 ms | 134.769 ms |
| 32,768 | 30,720 | 64 MiB | 210.8125 MiB | 17.684 ms | 34.105 ms |
| 237,000 | 0 | 7,406.25 MiB | 7,553.0625 MiB | 633.597 ms | 803.996 ms |

The second row assumes retained attention KV with no matching terminal recurrence. The fixed part alone exceeds the newly transferred KV. The receiver may instead have a valid **earlier** restart at 30,720, in which case measure local replay of 2,048 positions, not all 32,768. With an illustrative 30 ms local replay, the 34.105 ms path loses. With 45 ms local replay it wins the serial estimate. Neither assumption supplies a hardware benchmark. Verify the need to produce terminal logits in both paths.

## Multi-tier restore planning and replica placement

With everything resident on one GPU and positive additive prefill costs, the deepest valid restore point minimizes remaining computation. Across GPU, host and peer tiers, a deeper match can be slower than a shorter local resume once exposed transfer time is included. Following [Premix §§4.1–4.2 and §4.6](../../../research/frontier/premix.md), evaluate each compatible position `p` on each candidate replica `r` with an explicit cold start (`p = 0`):

```text
service(r, p) = sum of exposed transfer times to r for objects required at p
              + prefill time on r from p to the prompt end

best_plan(r)  = min over eligible p of service(r, p)
route_cost(r) = backlog(r) + best_plan(r)
```

For full attention plus recurrence, scanning one matched prefix accumulates missing KV load costs and evaluates candidate checkpoints along the path. A hole in the full-attention chain ends the scan, whereas an absent intermediate recurrent snapshot does not because a deeper snapshot may still be valid; a missing sliding-window block is checked only against the trailing window required at `p`. That linear scan covers one matched path and does not bound total scheduler or multi-replica enumeration cost.

### Worked transfer-and-backlog example (60,000 tokens)

Return to a 60,000-token prompt whose 56,000-token restore point exists across the hierarchy. The following illustrative timings are chosen to expose three crossover thresholds and are checked by [check_hybrid_restore.py](../../../tests/check_hybrid_restore.py):

| Replica and resume point | Copy time | Remaining prefill | Service | Backlog | Predicted completion |
| --- | ---: | ---: | ---: | ---: | ---: |
| A, 56K local | 0 ms | 20 ms | 20 ms | 150 ms | 170 ms |
| B, 40K local | 0 ms | 100 ms | 100 ms | 10 ms | 110 ms |
| B, 56K via host | 95 ms | 20 ms | 115 ms | 10 ms | 125 ms |
| B, 56K via peer | 35 ms | 20 ms | 55 ms | 10 ms | **65 ms** |
| B, cold (`p = 0`) | 0 ms | 300 ms | 300 ms | 10 ms | 310 ms |

1. **Local beats host when copy exceeds saved prefill.** On B without peer copies, 40K local (110 ms) beats 56K via host (125 ms) because loading costs 95 ms to save 80 ms of compute; the break-even copy time is 80 ms.
2. **Peer migration beats an overloaded owner.** Fetching 56K over a 35 ms peer path to B completes in 65 ms, saving 105 ms over waiting behind A's 150 ms backlog.
3. **Backlog shifts the winner.** Holding B fixed, if A's backlog drops below 45 ms, A local 56K wins again.

This table assumes additive transfer time without hidden overlap. A real controller must model **exposed** transfer time, update link estimates under concurrent MoE or KV traffic, and revalidate destination residency before launching copies.

**Hit rate alone hides migration waste.** In [Premix §6.3](https://arxiv.org/html/2612.17776v1#S6.SS3) (evaluated on B200 intra-node PCIe/NVLink/shared-host deployments), round-robin routing lost **34% throughput** even though peer migration kept the effective hit fraction within one percentage point of full Premix, because migration traffic tripled. In the same ablation series, strict prefix affinity cost 20%, removing migration cost 36% and removing the shared host pool cost 48%. Those intra-node results do not establish cross-node ownership, failure semantics or MI355X/B300 transfer crossovers; calibrate peer and host links on each target node first.

## What the actual transports promise

| Candidate | Checked upstream evidence | What to probe |
| --- | --- | --- |
| Direct NIXL | [v1.3.0](https://github.com/ai-dynamo/nixl/blob/v1.3.0/README.md#L168-L179) and [v1.5.0](https://github.com/ai-dynamo/nixl/blob/v1.5.0/README.md#L169-L188) describe ROCm-enabled UCX as the primary AMD GPU memory path and explicitly list the LIBFABRIC plugin as disabled on ROCm. | Query the actual built plugins. Verify local and remote memory kinds, NIC affinity, peer path, registration, staging, alignment and visibility. Do not equate host-side detection with successful GPU transport. |
| Mooncake Transfer Engine and Store | The [performance section](https://github.com/kvcache-ai/Mooncake/blob/5bd74bcbf1d1f709100702f56001a4da7194cd0e/README.md#L116-L121) reports up to 190 GB/s for Transfer Engine with 40 GB over 8×400 Gb/s RoCE. The [integration list](https://github.com/kvcache-ai/Mooncake/blob/5bd74bcbf1d1f709100702f56001a4da7194cd0e/README.md#L277-L285) includes ROCm ATOM. | Benchmark transport separately from Store lookup, eviction, producer publication, fanout and restoration. One 100 Gb/s link has a 12.5 GB/s line-rate ceiling before overhead. |
| Remote prefill HBM for cold sparse rows | [UnifiedKV, sections 4–6](https://arxiv.org/html/2612.15197v1) pairs prefill and decode GPUs within NVLink domains. Its main study uses 32 H20-3e GPUs, vLLM 0.25.0, a 25 ms ITL objective and Mistral Large 4 in NVFP4 among the models. | Test direct peer reads, bounded staging and full page promotion separately. Compare against keeping all eight GPUs in one unified worker. Neither a 100 Gb/s network nor the supplied Mistral FP8 and AMD Quark exports are that experiment. |
| Live migration | [GDNShift abstract](https://arxiv.org/abs/2611.26153) reports that the ranking of KV options in its hybrid Qwen3.5-0.8B comparisons depends on GDN transfer in 51 of 90 configurations. The [vLLM ReplaySSM RFC](https://github.com/vllm-project/vllm/issues/74253) discusses separating local replay rings from transferable pages. | Pair choices jointly. A design proposal cannot establish that the installed connector transports an arbitrary ring. Start with a sealed committed checkpoint, then test bounded exact catch-up. |

## Separate three operations that can carry identical bytes

| Operation | Source role | Destination requirement |
| --- | --- | --- |
| Restore an immutable prefix | Keeps its own writer rights for unrelated suffixes. Leases the shared generation until final reads. | Validated read-only generation and independent private branch. No session ownership transfer. |
| Prefill to decode | Produces a committed boundary and hands off a precise next action. | Identify whether prefill produced logits, sampled a first token, or emitted it. A sampled token may still require forward execution. Never double-sample, double-emit or skip it. |
| Migrate active generation | Continues as sole writer while copying the base. Seals committed catch-up at an agreed sequence number before fencing. | Acknowledge contiguous coverage, prove old-writer fencing and acquire the next epoch before executing or emitting. A timeout alone grants no authority. |

**Transfer manifest.** Bind the source and destination epochs and unique transfer generation, approved sharing scope, semantic and numerical fingerprints, exact input digest through b, ordered rank maps, next action, committed and visible output counters and the operation kind. For each required role record logical coverage and version, owner, byte layout, scale and transform IDs, inverse test, transport mode, source and destination generations, byte bounds, checks and completion obligations. For every handoff of continuation authority, including a committed first token before any visible bytes, carry sampler and grammar state, RNG draw position, stop state, pending token and idempotent output cursor. Do not send live pointers, physical page IDs as logical positions, or private speculative state.

### A safe sequence for one failed handoff

1. **Reserve.** The coordinator prices both live generations, destination staging, final destination bytes, source readers, registration, protocol credits and explicit fallback. Leave the old owner intact. Refuse before transport if any rank lacks resources.
2. **Seal and issue.** Hold a source lease before any version can be evicted. Wait for producer visibility before reading it. Install the transfer owner and receipts first. Authorize each bounded copy wave under its own [issue](../replica/issue-protocol.md) or an already authorized sealed group plan before posting. Track each role separately. [NIXL posting and status](https://github.com/ai-dynamo/nixl/blob/v1.5.0/src/api/cpp/nixl.h#L334-L355) and [notification handling](https://github.com/ai-dynamo/nixl/blob/v1.5.0/src/api/cpp/nixl.h#L448-L477) are distinct. A standalone notification cannot prove transfer or consumption.
3. **Inject a failure.** On rank 3 let KV finish while the convolution tail is still in flight. Evict the logical source entry, request cancellation, deliver a duplicate KV receipt and delay the tail. The source copy lease still prohibits physical reuse. No complete destination boundary exists. [SGLang #57694](https://github.com/sgl-project/sglang/issues/57694) supplies an upstream report of a backup racing row reuse. Keep this as a test even if a later build resolves it.
4. **Reconcile.** The [NIXL release contract](https://github.com/ai-dynamo/nixl/blob/v1.5.0/src/api/cpp/nixl.h#L379-L388) allows an error when a transfer cannot be aborted. Hold the original and new bindings until each remaining read, write and registration is known complete or isolated. A stale completion may retire its own lease only. Quarantine uncertain ranges. If authority was already fenced, recover through the epoch protocol before allowing any writer.
5. **Publish on success only.** Require transport completion, destination device visibility and validated logical coverage, including inverse mapping or approved transformation, for every required rank. Revalidate the lineage. For a transfer of continuation authority, fence the prior writer and hand off the output cursor exactly once in the same authority transition. Publish the new joint generation only after that transition succeeds. If the outcome is uncertain, block both writers until ownership is reconciled. If a valid earlier restart is cheaper, issue it under a new reservation.

## The experiment that could make this complexity worthwhile

Trace render completion, decision, source queue and preparation, copy start and end, first consumer readiness, last required readiness, destination queue, first visible token, next visible gap and both owners' retirement. For serial copies on one congested link sum the bytes sharing that link. For concurrent independent paths use the critical path to the relevant consumer, with measured stalls and contention. Do not subtract overlapping work twice. A prefill server can emit the first token quickly while leaving a long stall before token two.

Start with homogeneous B300↔B300 and MI355X↔MI355X profiles, verified separately. Cross-target transfer needs compatible state semantics and tested conversion even when both transports are healthy. Compare no transfer, direct per-group restore, packed same-lifetime groups and the store under identical traces. Add a sparse fetch experiment for [18/19](../../../models/fleet/mistral.md) only if the target placement fits. Keep the 19-turn workload, cold traffic, expert communication and failed attempts in the denominator. Stop if transfer lowers a kernel or queue metric but worsens the [company scorecard](../../../bench/QUALIFICATION.md), or if restart equivalence cannot be shown.
