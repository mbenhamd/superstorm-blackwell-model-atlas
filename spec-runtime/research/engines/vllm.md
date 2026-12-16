# vLLM scheduling, allocation and overlap

## vLLM ranks work before assigning memory

The vLLM v0.35.0 source at `4cc0dd4` exposes two scheduling decisions that a decode-first description obscures. The running loop grants work to active requests, including unfinished prefills. A separate pass chooses which waiting requests get a chance at admission. Reproduce both decisions before comparing implementations. [E01](https://github.com/vllm-project/vllm/releases/tag/v0.35.0) [E02](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L735-L1075)

### A running request can consume several budgets

For a running row, `Scheduler.schedule` starts with known tokens including drafts, adds outstanding output placeholders and subtracts the optimistic computed count. It caps the result by prefill policy, scheduled-token allowance, input allowance less drafting space, and context headroom. Alignment or lookahead constraints can reduce the grant to zero. A zero grant can let a later row proceed. When the allocator fails, a potential preemption victim whose blocks cannot yet be freed may provide no immediate relief. [E02](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L735-L1075)

### A waiting request can win the wrong race

With first-come scheduling, prefix caching and an enabled admission window, the reorder pass checks utilization. It sorts eligible untouched waiting slots by descending cached length, breaking ties by position. Its cache probe takes no references. A candidate still needs a fresh feasibility check. This path can be skipped after preemption or when prefills are deferred. [E02](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L735-L1075) [E03](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/kv_cache_manager.py#L264-L691) [E04](https://docs.vllm.ai/en/v0.35.0/configuration/engine_args/)

| Illustrative candidates | Cached | Uncached |
| --- | --- | --- |
| A, 100,000 positions | 80,000 | 20,000 |
| B, 8,000 positions | 7,936 | 64 |

A ranks first within that waiting window. Requests already holding KV may precede the reordered window. B needs less new work. Serving B first might improve time to first token, but evicting A could cause expensive replay. A shorter queue window bounds the work of one scan. Repeated arrivals can still bypass an old miss across many scans.

**Decisive control.** Use the documented scheduler-class hook to compare arrival order, the tuned window and a deadline-aware policy with a cumulative bypass cap. Hold kernels and memory policy fixed. Measure probe CPU time, bytes actually evicted, oldest eligible miss and both classes' latency. If this change captures the gain, the result supports a scheduling extension. [E04](https://docs.vllm.ai/en/v0.35.0/configuration/engine_args/)

## The cost of scheduling ahead

In vLLM v0.35.0 the scheduler advances computed and in-flight counts when issuing a step. Its async variant adds output placeholders for non-partial-prefill rows. On return, result processing maps worker rows by request identity and corrects optimistic progress for rejected drafts. These counters represent different facts about one sequence. [E02](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L735-L1075) [E06](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/async_scheduler.py#L18-L59) [E07](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L2465-L2539)

### Work through a rejected draft

Begin with zero placeholders, no earlier outstanding work and `num_sampled_tokens_per_step = 1`. Issue one autoregressive step with three draft tokens, one pending sampled token to feed back, no stop and an initial materialized length of 100. Verification processes four input positions. The first draft succeeds, the next fails and the model returns the accepted token plus its replacement for the failed draft. [E06](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/async_scheduler.py#L18-L59) [E07](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L2465-L2539)

| Boundary | Computed count | Output placeholders |
| --- | --- | --- |
| After submission | 104 | 4 |
| After two rejected drafts are removed | 102 | 2 |
| After two returned tokens are accounted for | 102 | 0 |

The pending input and accepted draft now have state. The corrected token has been sampled but still needs to enter the next forward. A cache entry claiming 103 materialized positions would expose a fictitious state.

### Preemption changes which corrections are legal

A preemption resets counters and marks outstanding work stale. vLLM can wait for deliverable stale output before resuming, or suppress that output when its old positions cannot safely be delivered. A late rejection must never subtract from a reset counter. With overlapping batches and a consuming KV connector, a separate step fence can delay physical block return because a transfer writer may run independently. [E07](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L2465-L2539) [E08](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L3362-L3404)

**Required experiment.** Preempt just before the result and race a cache load against the old page. Record step, epoch, sequence generation, attempted positions, published token IDs and physical retirement. Require single delivery, no counter underflow and no overlapping writer. Compare shallow and deeper lookahead using the supported runner. Measure exposed host gaps against wasted rows after cancellation and pages waiting for retirement. [E01](https://github.com/vllm-project/vllm/releases/tag/v0.35.0) [E04](https://docs.vllm.ai/en/v0.35.0/configuration/engine_args/)

## Three different prices for one cache hit

A request can consume compute time, new physical pages and a reservation for future work in different proportions. The distinction is observable in vLLM v0.35.0. In the DSV41 bounded sliding-window replay path, participating groups declare the common length `prefix_replay_tokens`. If a transfer restores every required window group, the rewind can disappear. A hit shorter than or equal to the required rewind is discarded when the window is missing. This is a specific execution path. [E05](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L1183-L1538)

### Derive the charge before comparing hit rates

For a synchronous hit of 8,192 positions, assume a 512-position missing window, 1,024 new positions, sufficient alignment and no speculative padding. Rewind to 7,680. A first grant of 768 positions in this sequence contains 512 replayed positions and 256 new ones. The scheduler debits 768 work positions and passes only 256 as tokens beyond the adopted hit to the allocator. The latter must still account for adopted blocks, state groups and rounding. Neither number is the incremental physical byte cost. [E03](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/kv_cache_manager.py#L264-L691) [E05](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L1183-L1538)

| Control | What it constrains |
| --- | --- |
| Full-input fit | Checks the known sequence under the admission cap. A future maximum output remains a separate policy choice. |
| Current allocation | Includes lookahead when appropriate. For a qualifying waiting or preempted request with work already scheduled, a watermark can further reduce available space. |
| Asynchronous import | Can hold pages before any forward work. The scheduler accounts for other pending prefill reservations and speculative step headroom. It defers lookahead allocation for the load itself. |

The allocator can also remove safely skipped blocks before a later refusal. Revert the rejected work’s provisional claims, preserve independent retirements and invalidate pre-maintenance snapshots. [E03](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/kv_cache_manager.py#L264-L691)

These controls have separate predicates. Applying a single headroom percentage obscures which one stopped admission. [E03](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/kv_cache_manager.py#L264-L691) [E05](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L1183-L1538)

**Design test.** Sweep hit lengths of one aligned block below, at and above the replay window. Repeat with the required window transferred. Reconcile scheduled positions, actual writes per group, transient pins, outstanding import reservations and recovery after transfer failure. Fit a separate estimate for each. If equal hits predict equal total cost within measurement error, retain a simpler selector. The new worker still needs separate resource accounting for correctness.

## Hybrid cache controls, eviction and offloading in vLLM 0.35.0

When comparing against the vLLM 0.34.0 baseline reported in [Premix](../frontier/premix.md), pin [vLLM 0.35.0 at `4cc0dd4`](https://github.com/vllm-project/vllm/releases/tag/v0.35.0) and inspect the resolved cache-group configuration. Even vLLM 0.34.0 used a shared LRU free queue across groups ([0.34 hybrid manager](https://docs.vllm.ai/en/v0.34.0/design/hybrid_kv_cache_manager/), [0.35 hybrid manager](https://docs.vllm.ai/en/v0.35.0/design/hybrid_kv_cache_manager/)); "independent eviction" refers to selecting individual victims without pricing the dependent restore closures they invalidate, not necessarily separate free queues.

- **Local fixed-point matching.** [`KVCacheCoordinator.find_longest_cache_hit`](https://docs.vllm.ai/en/v0.35.0/api/vllm/v1/core/kv_cache_coordinator/) shrinks the trial prefix monotonically until all cache groups agree on a common legal boundary, handling missing recurrent snapshots and sliding-window gaps. It determines the deepest locally available prefix only; comparing a shorter local prefix against a deeper host or peer restore requires pricing transfer plus remaining prefill separately ([state transfer](../../runtime/lib/transport/state-transfer.md)).
- **Three distinct checkpoint controls.** Sparse retention and cache-aware admission were already documented in [vLLM 0.34.0](https://docs.vllm.ai/en/v0.34.0/cli/serve/); 0.35.0 removed `--mamba-cache-mode` and broadened mid-block resume, decode-boundary retention and prefill state export ([0.35 CLI](https://docs.vllm.ai/en/v0.35.0/cli/serve/), [automatic prefix caching](https://docs.vllm.ai/en/v0.35.0/features/automatic_prefix_caching/)). Keep these three flags distinct:

| vLLM 0.35.0 option | Actual effect |
| --- | --- |
| `--prefix-match-unit` | Granularity for prefix keys on compatible cache groups; does not by itself create extra recurrent snapshots |
| `--prefix-cache-retention-interval` | `0` (default) retains semantic checkpoints; supported positive multiples of the scheduler block size add periodic retention; `None` requests dense retention |
| `--enable-mamba-shared-prefix-checkpoint` | Off by default; enables extra junction checkpoints where supported with prefix caching and a match unit finer than the Mamba block size |

- **Three-priority shared free queue.** With Mamba prefix caching active, the shared free queue orders victims as: (1) uncached free blocks, (2) deprioritized cached blocks in FIFO order (which retain their hashes and remain reusable until overwritten) and (3) normal cached blocks in LRU order. Advancing a turn keeps the immediately preceding state at normal priority for one-turn rollback, protects recognized shared junctions and forks, and deprioritizes older superseded states. Deprioritization changes GPU victim order only; it is not physical GPU-to-host demotion. In [PR #69626](https://github.com/vllm-project/vllm/pull/69626), across 15 AgentX cache-manager replays with GB200 layouts (including Qwen3.8-Flash-Next and Nemotron), this policy reduced recomputed tokens by 2.70–13.73%, while immediately deprioritizing the prior turn regressed in 9 of 15 configurations. Those replay numbers cannot be arithmetically subtracted from Premix's disaggregated throughput ratios.
- **CPU offloading and event limits.** The native `OffloadingConnector` ([offloading guide](https://docs.vllm.ai/en/v0.35.0/features/kv_offloading_usage/)) restores retained hybrid checkpoints from CPU memory, including supported prompt tails between full-attention boundaries (with compatible match units and one block per chunk). Its CPU-tier eviction defaults to LRU and supports ARC or custom plugins; a custom CPU eviction plugin does not alter GPU victim selection, checkpoint capture, admission or replica routing. As a starting host-tier diagnostic, `vllm:kv_offload_cpu_chunk_evictions_total` split by `ever_used` highlights unused CPU chunks, but does not by itself diagnose all missing recurrent states. On the 0.35.0 event path, self-describing events cover selected cache groups, while sliding-window and chunked-local groups retain placeholder limitations ([routing events](../../runtime/adapters/routing/cache-events.md)).
- **Admission and data-parallel balancing.** `--cache-aware-admission-window` defaults to `0` (when enabled, default utilization threshold `0.5`); partially computed or blocked work acts as a reordering barrier, unlike Premix's chunk-boundary replay yielding under a predicted max-TTFT guard. Documented [internal data-parallel balancing](https://docs.vllm.ai/en/v0.35.0/serving/data_parallel_deployment/) uses running and waiting queues; prefix- or restore-cost-aware placement requires external routing.

**Open upstream work.** As of 16 December 2026, [PR #73790](https://github.com/vllm-project/vllm/pull/73790) proposed an index of complete checkpoints and shared block dependencies, but remained open and is not part of vLLM 0.35.0. Reconcile local replay attribution against the [restore study](../../bench/restore-study.md) and [hybrid restore checks](../../tests/check_hybrid_restore.py).
