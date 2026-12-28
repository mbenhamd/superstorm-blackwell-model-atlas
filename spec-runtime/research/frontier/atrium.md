[B300 development plan](b300-kv.md) · [Session retention](agent.md) · [UnifiedSparse](unifiedsparse.md) · [Restore study](../../bench/restore-study.md)

# Atrium and the value of the handoff copy

**28 December 2026 · P0 A · Research.** [Li, Ma et al., Atrium](https://arxiv.org/abs/2612.38356), v1 submitted 23 December, title page dated 24 December · [Paper](https://arxiv.org/pdf/2612.38356v1) · [One turn in Figure 8](https://arxiv.org/pdf/2612.38356v1#page=28).

**Count the distinct history that can actually resume.** In a split deployment, prefill (P) already sends the prompt’s key/value state to decode (D). Treat that received copy as the primary cached copy. At completion keep the pages where they are, then move them only under pressure. This removes a separate write into a shared store from the request path. The original handoff, future restores, metadata and later demotions still consume resources. A colocated engine may have no mandatory handoff to exploit.

## When does one more percentage point matter?

[Appendix E](https://arxiv.org/pdf/2612.38356v1#page=38) uses a closed loop. Let a turn have input length L, recomputed input U and output O. For λ completed turns/s over G GPUs, reported throughput is `λ × E[L+O] / G`, **including cached input**. Token hit rate is `h = 1 − E[U]/E[L]`. If prefill sustains C newly computed tokens/s across its workers, a necessary budget is `λ × E[U] ≤ C`. At fixed mix the implied throughput ceiling is `C × E[L+O] / (G × (1−h) × E[L])`. It ceases to be informative at a perfect hit rate. Decode capacity, read latency and the number of sessions still bound throughput.

[§6.5](https://arxiv.org/pdf/2612.38356v1#page=19) gives a revealing case. At 1,700 sessions the measured hit rate is 95.18%, the policy-specific oracle is 95.78% and infinite capacity gives 96.89%. The oracle applies the same eviction policy to a single store of the available capacity on that stream. It has no foreknowledge of future turns.

| Calculation from rounded rates | Value | Meaning at fixed prompt mix |
| --- | ---: | --- |
| 95.18 / 95.78 | 99.37% | Fraction of the oracle’s hit rate achieved |
| 4.82 / 4.22 | 1.142× | **14.2% more prompt work** than at the oracle hit rate |
| 4.82 / 3.11 | 1.550× | Miss work relative to unlimited retention |
| 269,338 / 0.82 | ≈328,461 | Implied total tokens/s/GPU ceiling at the measured hit rate using the rounded paper fraction |

These are arithmetic sensitivities. Changing admission can also change the prompt mix and achieved C. [Proposition 3](https://arxiv.org/pdf/2612.38356v1#page=39) prices a suffix as `U × (α + β × (L − U/2))` GPU-seconds. Here α is a per-token cost and β the additional cost per context position. Two equally long suffixes can therefore take different times. This is also why [VelServe](velserve.md) includes chunk offset in its step model. Under the paper’s stationarity and scaling assumptions, the number of sessions before reuse degrades scales with distinct capacity divided by working-set bytes per session. A branch-heavy workload changes both the bytes and the chances of resuming. Measure reuse distance in **distinct evictable bytes** and uncached work by session class.

## Follow ownership through a turn

| Transition in [Figures 3 and 8](https://arxiv.org/pdf/2612.38356v1#page=28) and [Table 4](https://arxiv.org/pdf/2612.38356v1#page=30) | What can go wrong |
| --- | --- |
| ADMIT returns a tentative PLAN. ACQUIRE resolves the longest contiguous prefix still available and leases its current sources. | A plan can outlive a copy. Charge only a usable, layout-compatible prefix when computing saved work. A gap cuts the chain. |
| The prefill mover posts layer reads ahead of compute. LANDED reports the last layer. The engine computes the missing suffix. | A slow layer can stall progress even if mean bandwidth looks adequate. Record first-layer startup and the worst rank’s exposed wait. |
| PREFILL records the new blocks. The engine transfers KV. CLAIM makes decode’s received copy primary. Either notification can arrive first. CTX_FREE releases prefill’s working copy. | A duplicated message must not mint another primary. During transfer, two physical allocations can hold only one distinct block. |
| GEN_DONE leaves state at rest. Under pressure a move creates a new primary, or an intact secondary becomes primary by relabeling. | A secondary occupies reclaimable space only until overwritten. A directory restart loses the pool view. Resume from the engine’s valid inputs if the chain is gone. |

**Which bytes form a reusable unit?** [Appendix B](https://arxiv.org/pdf/2612.38356v1#page=29) ties an end position to everything needed to restart there. Full-attention blocks must form a prefix. A window of W tokens with rewind R retains W+R before the end. A recurrent layer needs the state at a compatible position. A fork that falls outside the saved ends can force replay even with many full-attention pages present. Test a branch immediately before and after the rewind limit against [restart sets](../../runtime/lib/state/restart-sets.md).

**Which unit should leave?** [§4.6](https://arxiv.org/pdf/2612.38356v1#page=12) ranks a unit by `R(age) × avoided prefill time / bytes`. R is the share of observed reuses with a longer idle interval. It is an empirical survival share among observed returns. Never-returning sessions and censoring matter when estimating future reuse. The 1,700-session configuration uses learned return density by chain length and age. Test recency, value alone and the age-aware rule separately. Price exposed restore and displacement costs before using this as an admission score.

## Where the interconnect matters

[§4.4–4.5](https://arxiv.org/pdf/2612.38356v1#page=11) favor demotion to the local host over C2C on the studied platform, then direct transfer to available prefill-node host memory. The policy avoids host-to-host shuffling. A host below 2% free parks victims in spare prefill HBM until 4% is free. Prefill can discard parked units to accommodate its own work. An NVLink path shared with decode collectives can be more expensive than a slower link.

For layer payload b and effective path bandwidth B, `b/B ≤ layer compute time` gives a steady-state opportunity for overlap. It assumes adequate lookahead, no launch starvation and sufficient staging space. At 1,600 sessions the [estimated P99 demand](https://arxiv.org/pdf/2612.38356v1#page=19) is 55–72 GB/s per prefill GPU versus 93–97 GB/s per rail. The estimate charges every cached token as a NIC read. The paper reports a read/compute ratio of 0.68–0.89 at p99. Its [general description](https://arxiv.org/pdf/2612.38356v1#page=11) gives 5 GB/s per GPU for paced demotions while the [SGLang configuration](https://arxiv.org/pdf/2612.38356v1#page=31) specifies 8 MiB slices capped at 30 GB/s per decode rank. Neither is a B300 default.

**A specific correctness gap.** For active decode pages, Atrium allows an engine free to race a read and validates a counter after landing. The [checksum experiment](https://arxiv.org/pdf/2612.38356v1#page=32) saw 839,021 matching read-backs per stage and **no overlap with a retract**. That leaves the race unexercised. In the local [lease](../../runtime/lib/state/lease.md) and [last-use](../../runtime/lib/state/last-use.md) model, issue a peer read of generation g, cancel, retract, request reuse for g+1 and delay completion of g. Reject stale publication. Keep the affected ranges charged until every old access is ordered or finished, or the work is isolated. A timeout or epoch mismatch alone cannot authorize physical reuse.

## Three different comparisons

[AgentX protocol](https://arxiv.org/pdf/2612.38356v1#page=16) uses one-hour scored windows, recorded think times and a 300 s idle cap. The paper’s “P90 per-user speed” is the output rate **met or exceeded by nine in ten requests**. Higher is better. TTFT is time to first token, where lower is better.

| Paper comparison | Reported results | What it establishes |
| --- | --- | --- |
| [SGLang, Table 5](https://arxiv.org/pdf/2612.38356v1#page=31), GLM-5.2, NVFP4 weights and draft head on Vera Rubin NVL72 | 36 GPUs (20 P, 16 D), 1,700 sessions with Atrium, 269,338 total tokens/s/GPU, 152.3 per user, p90 TTFT 3.71 s. Without it, 44 GPUs, 1,248 sessions, 160,731, 207.8 and 14.2 s. | 1.68× at different peaks. Both rows are single runs. The 36-GPU control has 896 sessions and reaches 149,119. No fixed-speed comparison follows from these rows. |
| [TensorRT-LLM, Figure 5](https://arxiv.org/pdf/2612.38356v1#page=17), Muse Spark on GB300 NVL72 | 115,728 vs Mooncake’s 78,098 at 87.5 vs 147.4 tokens/s per user. At 218.3 vs 218.4 the totals are 77,972 vs 73,173. | The peak ratio is 1.48×. At nearly equal user speed the gain is **6.56%**. The curves converge around 400 tokens/s per user. GPU counts vary along the curves. |
| [Controlled arms](https://arxiv.org/pdf/2612.38356v1#page=37) and [Table 12](https://arxiv.org/pdf/2612.38356v1#page=38), Muse Spark, FP8 KV, 32-token pages, 16 P + 16 D across eight GB300 nodes | Full host memory, best point per seed within p90 TTFT ≤10 s. Means over three seeds are 64.5k for private cache, 87.5k for shared and 113.3k for Atrium. Per-user rates are 132, 112 and 90. | **29.5% over shared** with an explicit TTFT constraint. Shared uses the same directory and data plane. Benchmark-tuned shared reaches 97.7k on one seed. User speed remains unmatched. |

Do not extrapolate the last row to a fixed offered load. At 600 GiB host per node and 756 sessions, [Table 13](https://arxiv.org/pdf/2612.38356v1#page=39) shows the base Atrium arm missing the 10 s threshold in two of three seeds. Separately, the benchmark-tuned version **without** the prefill tier misses in all three. Record timeouts, landing policy and load sweep along with maxima. The paper’s historical dashboard comparison also labels a GLM-5.3 entry beside GLM-5.2 runs. That row cannot isolate a cache effect.

## Public code boundary

[§5](https://arxiv.org/pdf/2612.38356v1#page=14) describes a common core with a 6,713-line SGLang plugin and a separate TensorRT-LLM adapter. The [NIXL transfer library](https://github.com/ai-dynamo/nixl/tree/8e8ecbffa4b2238e07e8e3c4cd7aa714b7431691) and [InferenceX benchmark project](https://github.com/SemiAnalysisAI/InferenceX/tree/3aaeaa10d71ebf308435013ee8a91caf0d02ff65) are related public projects. Neither pin identifies the paper’s build. No standalone author release of the Atrium directory and adapters was located in the paper or repository searches on 28 December. Reproduction needs that revision, the engine patch or plugin, workload subset and launch configuration.

For [B300 development](b300-kv.md), test deduplication and idle retention before remote active-page reads. Under KServe compare eligible SGLang and vLLM controls separately. Verify actual links, concurrent copy interference and replica lifecycle. Evidence in `evidence/sources.json` includes `SR28-ATR-PDF`, `SR28-INF-README` and `SR28-NIXL-README`.
