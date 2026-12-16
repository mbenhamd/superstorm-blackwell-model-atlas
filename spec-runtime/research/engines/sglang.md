# SGLang admission and overlap

## Overlap requires three ordering rules

SGLang v1.0.0 can launch a new forward before retiring the preceding result. In the overlap loop, it ingests arrivals, optionally consumes the previous result early, selects and launches a batch, queues a snapshot and processes the prior result if still pending. Delayed sampling can then use the updated grammar. The snapshot copies the request list shallowly, so it preserves membership while request objects can continue to change. [E12](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/scheduler.py#L2166-L2326) [E13](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/schedule_batch.py#L3492-L3529)

### Trace the actual dependencies

| Required order | Mechanism in the inspected source |
| --- | --- |
| Prepared inputs before device reads | The forward stream waits on work from the scheduling stream. Future-map entries relay per-row state into the following step. |
| Shared reads before the next overwrite | When the write-after-read barrier is enabled, the scheduler consumes a shared-read event and clears it. Missing publication or forced coarse mode falls back to a forward-stream wait. |
| Prior accepted tokens before the next grammar mask | A speculative path unable to overlap grammar advancement requests early processing. A compatible path can advance the pending grammar inside verification before building its mask. |

The first two rules concern storage dependencies. The third is a logical dependency. Waiting for the device cannot advance a host-side grammar. Likewise a grammar update cannot prove a device reader has retired. [E12](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/scheduler.py#L2166-L2326) [E13](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/schedule_batch.py#L3492-L3529)

### A counterexample for tool calls

One proposal contains the closing brace of an argument object. Verification rejects it and returns a comma. Advancing the parser on the draft would close the object too early even if every buffer access were correctly ordered.

**Qualification.** Start with overlap disabled, then compare coarse and fine synchronization where supported. Alternate constrained tool calls and unconstrained text. Cancel and reorder rows between batches, withhold one readiness event and force a slot to wrap. Compare committed tokens, grammar state per logical position, outstanding readers and visible chunk gaps. A fine event is valuable only if it shortens an exposed wait without permitting any stale read. Keep early-prefill handling consistent across cooperating ranks. [E12](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/scheduler.py#L2166-L2326) [E14](https://docs.sglang.io/docs/advanced_features/server_arguments)

## SGLang turns a cache hit into a reservation

Read `PrefillAdder.add_one_req` in SGLang v1.0.0 at `168f85b` together with its caller. The ordinary prefill path separates shape selection, transfer preparation and commitment. This matters when an agent returns while another request is reclaiming memory. [E09](https://github.com/sgl-project/sglang/releases/tag/v1.0.0) [E10](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/schedule_policy.py#L1894-L2260) [E11](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/scheduler.py#L4552-L4862)

### A host match makes a conditional promise

The adder checks state slots, then temporarily pins the matched prefix so its own pages cannot finance admission through eviction. It prices request rows, window needs, the allowed chunk and state slots. Sharded scratch, when required, is reserved before load-back. With the unified radix cache a further host reference protects the selected match while reclamation might evict host leaves. [E10](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/schedule_policy.py#L1894-L2260)

Suppose the cache promises 4,096 full-attention positions from host memory and the prompt has 256 new positions. The following cases exercise different paths in the source after a load returns. [E10](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/schedule_policy.py#L1894-L2260)

| Positions reported | Required interpretation |
| --- | --- |
| Missing result | Stop with OTHER before adding this row. There is no restored tuple to reprice. |
| Tuple reporting 0 | Reprice with no host hit. Recomputing 4,352 positions may require a smaller chunk or deferral. |
| 2,048 | A positive partial fulfillment violates this path's full-token contract. Treat it as an error. |
| 4,096 or more | Honor the reservation. Restoring auxiliary state may expose additional resident positions. Shrink remaining work if needed. |

A reported length can describe queued load work. Only the transfer dependency proves physical readiness.

### Why a Boolean admission result is unsafe

After committing the row, the adder can report that no more candidates fit. The caller checks whether the candidate was appended before undoing match state. Cleanup also distinguishes a session-owned recurrent slot from a newly acquired one. A wrapper that treats every stop verdict as rejection could release live state. [E10](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/schedule_policy.py#L1894-L2260) [E11](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/scheduler.py#L4552-L4862)

**Proposed contract.** Return the current row's disposition, the next-candidate decision and any outstanding transfer lease separately. Inject failure before pinning, after scratch reservation and after copy submission. Each resource must have exactly one responsible owner. Compare usable positions per byte transferred before attributing any advantage to a new cache hierarchy.

## Hybrid cache controls, eviction and routing in SGLang 1.0.0

Comparing an experimental cache manager against SGLang requires separating SGLang 0.5.23 (the baseline evaluated in [Premix](../frontier/premix.md)) from [SGLang 1.0.0 at `168f85b`](https://github.com/sgl-project/sglang/releases/tag/v1.0.0). Several cache, checkpoint, pool and eviction controls changed between those releases. Verify resolved defaults before interpreting any speedup.

- **Unified Radix Cache and copy-on-write branching.** In [Unified Radix Cache](https://www.sglang.io/blog/unified-radix-cache), a compressed token path carries component slots. Full attention requires a continuous path, sliding-window attention (SWA) can leave a tombstone where an old window page was reclaimed without invalidating deeper boundaries outside the window, and a recurrent checkpoint belongs to an exact endpoint. Candidate boundaries are tested per component and the deepest jointly accepted boundary is selected. Copy-on-write gives a branching request private mutable state.
- **HiCache partial backup.** In [HiCache](https://www.sglang.io/blog/hicache) (GPU memory, host DRAM and optional storage), a newly produced recurrent snapshot can be backed up even when the corresponding full-attention KV was already backed up. On the documented write-through path, SGLang can transfer only the missing snapshot. Unlike a joint planner, this does not by itself compare host load time against local replay cost across queued alternatives.
- **Unified memory.** The experimental `--enable-unified-memory` option ([unified memory blog](https://www.sglang.io/blog/unified-memory)) allows supported KV and state representations to draw from one physical buffer and stops eviction once the pending allocation fits. That mitigates static partition imbalance, but leaves separate the question of which future restore points to sacrifice.
- **Checkpoint placement defaults.** Version 1.0 sets `--hybrid-cache-checkpoints-level` to `2` by default, emphasizing forks and request ends with a soft per-path limit on eligible models. Level `3` retains chunk and decode-boundary capture; models mixing SWA and Mamba continue to checkpoint per chunk where window reclamation depends on that checkpoint. In [PR #49886](https://github.com/sgl-project/sglang/pull/49886) on a Qwen3.8-27B B300 probe, level `2` cut host snapshot writes from 304 to 87 at the same 0.993 continuation hit fraction, while an unexpected interior fork went from a full hit to a miss. Test both append-only turns and interior edits.

| Eviction policy in 1.0.0 | Scope and mechanism | Qualification caveat |
| --- | --- | --- |
| `lru` | General default recency order | Blind to missing recurrent prerequisites and unequal rebuild costs |
| `state_cost` ([PR #50122](https://github.com/sgl-project/sglang/pull/50122)) | Opt-in for recurrent state: aging watermark at last use plus estimated prefill to rebuild from the nearest shallower state (or scratch), updating descendant gains when an ancestor is evicted | Full KV retains recency ordering; default cost coefficients fit GLM-5.3-Flash and must be re-profiled across models and hardware |
| `joint_lru` ([PR #46827](https://github.com/sgl-project/sglang/pull/46827)) | Opt-in single recency order across eligible unified-memory full-attention leaves and SWA entries | Falls back to LRU outside the eligible unified full/SWA layout; select one policy per comparison run |

Inspect the [tagged eviction documentation](https://github.com/sgl-project/sglang/blob/v1.0.0/docs/docs/advanced_features/radix_eviction_policy.mdx) and the [Rust radix implementation](https://github.com/sgl-project/sglang/pull/49992) when pinning the build.

### GLM-5.3-Flash pool defaults and router configuration

Version 1.0 sets GLM-5.3-Flash's default `--mamba-full-memory-ratio` to `0.25` (state memory relative to full KV memory) and selects `extra_buffer_lazy` where eligible. The lazy path requires scheduling overlap, no pipeline parallelism and no prefill/decode disaggregation, so its effect cannot be assumed in disaggregated deployments. In [PR #50018](https://github.com/sgl-project/sglang/pull/50018), on a closed-loop 48-session AgentX NVFP4 workload on two B300s, revised pool defaults plus level-2 checkpoints moved the hit fraction from 0.056 to 0.887 and KV capacity from 5.89M to 8.91M tokens while lowering maximum running requests from 85 to 44. Those figures come from a different workload and metric than Premix; benchmark shorter, high-concurrency requests alongside long agent sessions before freezing a pool ratio.

The [tagged scheduler](https://github.com/sgl-project/sglang/blob/v1.0.0/python/sglang/srt/managers/schedule_policy.py) provides longest-prefix and depth-first policies alongside FCFS and can refresh waiting prefixes on eligible paths. In the separate [reorganized `sgl-router`](https://github.com/sgl-project/sglang/blob/v1.0.0/sgl-router/README.md), `power_of_two` is the default, while optional `cache_aware` prefers the longest qualifying prefix (default minimum 1,024 tokens) with optional load-based fallback; session affinity is a separate mode, and the legacy router path carries different defaults. Always record the exact router binary and policy in multi-replica trials.

**Open upstream work.** As of 16 December 2026, [PR #50233](https://github.com/sgl-project/sglang/pull/50233) proposed FlashStates unit-level eviction and miss attribution, but remained open and is not part of SGLang 1.0.0. Run the [matched single-replica protocol](../../bench/restore-study.md) and check multi-tier arithmetic with the [hybrid restore check](../../tests/check_hybrid_restore.py) before comparing against a custom eviction policy.
