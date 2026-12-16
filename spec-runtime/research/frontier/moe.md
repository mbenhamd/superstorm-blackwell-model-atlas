[Research index](README.md) · [Expert traffic](../../runtime/collectives/fabric.md) · [Study](../../bench/moe-study.md)

# Can the next ready tile beat a preselected MoE schedule?

Research proposal · 15 December 2026 · Single node, EP8. No local speedups established.

The [existing selector](../../runtime/collectives/fabric.md) chooses a plan before launch using prior skew. That decision cannot see a late sender in the current layer. Retain the immutable transport, layout, collective order and memory bound. Investigate whether a rank can change **which ready work it executes next** without another host decision or a new message protocol.

## Four results worth separating

| Evidence | Comparison | Limit on transfer |
| --- | --- | --- |
| [One-sided EP, November 2026, tables 4 and A.6](https://arxiv.org/pdf/2611.13188v1) | On eight B300s at 128 tokens per rank, SENTINEL with Prims-TS takes 183.3 µs against MegaMoE at 188.7 µs for balanced DeepSeek-V4.1-Flash. With Zipf exponent one, 233.8 versus 221.1 µs reverses the order. | Layer span averaged over ranks and iterations. Input quantization excluded. A 5.4 µs gain can vanish in a policy round trip. |
| [GC-MoE v2, December 2026, §§4–5 and table 4](https://arxiv.org/pdf/2611.04222v2) | With EP8 and one shared expert, GLM-5.2 at one token per rank falls from 68.789 µs with DeepGEMM 2.8.2 Mega MoE to 53.657 µs with GC-MoE 0.6.2. At 128 it falls from 149.792 to 130.200 µs. | Maximum of rank medians across warm replay windows. FP8 activations, FP4 routed and FP8 shared weights. Routing, input quantization and staging excluded. Keep the device SKU unassigned unless independently established. |
| [Weave, November 2026](https://arxiv.org/abs/2611.27765) | Combines SM+warp spatial splits, temporal warp role switching (handing output scatter to idle communication warps) and a launch-time fused routing cost model. Under EP8 over DeepGEMM-MegaMoE, reports 1.30× geomean (up to 1.97×) on SM103 and 1.24× (up to 1.72×) on SM90; under EP16 on CDNA3, 1.44× geomean (up to 2.87×) over RCCL+AITER and 1.67× over vLLM. | MoE layer microbenchmarks. The CDNA3 EP16 result does not qualify `gfx950` EP8. Validate routing overhead, register pressure, determinism and full-step SLO goodput from the actual binary. |
| [KOSMOS, November 2026](https://arxiv.org/abs/2611.07477) | Self-scheduling persistent kernels with consumer-demand-ordered workgroup queues fusing TP+SP collectives with GEMMs and expert layers with no scheduler or cost model. On MI350X/MI355X Megatron-LM end-to-end **training**, reports 1.10–1.28× (BF16) and 1.10–1.25× (MXFP8) TP+SP, and 1.29–1.83× over DeepEP on DeepSeek-V3 and Qwen3-235B proxies. | **Training-only evaluation** with no streaming inference serving data. Borrow the readiness-queue hypothesis only; small inference batches may provide too few ready tiles to recover queue overhead. |

These preprints use different boundaries and baselines. Their ratios cannot be compounded. GC-MoE removes synchronization and isolates resources, Weave changes the split from routing statistics, and KOSMOS follows observed readiness. Those mechanisms need separate controls.

## A bounded experiment that distinguishes the mechanisms

Use a synthetic GLM-shaped fixture with H=6,144, I=2,048, 256 experts, top eight and one shared branch. Preserve identical assignments, scores and order for all variants. Establish BF16 correctness on both vendors. Compare each reduced-precision arm only with a matched reference using identical scale grouping, rounding and accumulator policy. Include the deployment model separately after its artifact contract closes.

At 128 rows per rank the mean is 32 assignments per expert. Consider two uniform rank loads of 1,024 assignments each. In one, 32 experts receive 32 rows each. In the other, eight receive 128 rows each. With a 64-row tile the first needs 32 tiles and half the padded positions are idle. The second needs 16 full tiles. Both can arise with one routed expert per destination per token and the same remote byte matrix. A selector keyed solely by sender count, rank skew and bytes cannot discriminate them. The hot set also changes weight reuse. Rotate expert IDs across trials and report cold and warm runs separately.

1. **Fixed control.** Tune staged dispatch, grouped GEMMs and combine, then fixed fusion. Freeze the strongest eligible fixed schedule on calibration traces. Include the historical selector as another control.
2. **Ready-order only.** Keep producer resources fixed. Track destination counts, data-ready events and completed output contributions separately. A published count reserves a span. It never authorizes reading a payload. Enqueue only complete tiles, or a terminal masked tile after all its senders close. Prioritize a tile that finishes the last pending contribution of an old local row. Use age to prevent starvation. Track counters and metadata costs.
3. **Limited role switching.** Reserve enough resident producers for forward progress. Allow spare workers to process another ready tile after their send queue drains. Never let a consumer wait for a producer that cannot become resident. If that invariant cannot be proved on a target, run separate kernels with explicit completion dependencies. Compare to step 2 to separate load balancing from simple queue ordering.

Keep rank-major capacity, expanded work and partial results bounded as in the [dispatch ledger](../../runtime/collectives/fabric.md). Tag slots by epoch, layer and replay generation. Publish data and scales before signaling with target-qualified inter-device release and acquire semantics. Require acknowledgments before recycling. Empty sources explicitly close. Capture every logical expert contribution once and fold in canonical order when deterministic output is required. A late rank, stale tag, full queue, canceled row or repeated graph replay must leave no duplicate or missing contribution. Fail the epoch on lost progress.

## Vendor experiments and stop rule

**B300.** Compare [DeepEP](https://github.com/deepseek-ai/DeepEP) plus grouped computation, eligible MegaMoE, a fixed dispatch partition and the two queue variants. Test whether a fixed producer partition starves the final projection at high occupancy. Measure idle producer SM time from last send to final combined output, shared-branch stretch, register and shared-memory pressure. Check both NVSwitch paths under concurrent traffic. Exclude unsupported library/model combinations explicitly.

**MI355X.** Compare [MoRI](https://github.com/ROCm/mori) with AITER, RCCL with matched grouping, then fixed and flexible workgroups on the same buffers. Rotate the busiest sender pair on the direct mesh. Measure the slowest directed transfer, occupancy, LDS stalls, queue atomics and remaining compute after the final arrival. Expected failure mode is that extra consumers stall on the same peer while taking registers from productive waves.

**Decision proposed for preregistration.** Test rows per rank 1, 8, 32, 128 and 256, uniform, skewed, abrupt hot-set rotation and one delayed sender. Use held-out traces. Log paired per-step maxima across ranks, then compute quantiles across steps. Include routing, staging, quantization, shared work, queue setup and final reduction. Repeat with the paper timing windows only for replication. Publish additional scratch bytes, failed trials and confidence intervals over independent paired runs.

Promote per vendor and bucket only if the lower 95% confidence bound on paired p95 layer-time reduction exceeds 5% against the best frozen eligible control, correctness passes and measured SLO-constrained goodput improves without worsening returning-turn latency. Treat 5% as a proposed engineering threshold. If scheduling only improves the staged microbenchmark, retain the simpler fixed plan.
