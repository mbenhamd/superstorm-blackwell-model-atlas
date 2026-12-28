[B300 experiments](b300-kv.md) · [Session retention](agent.md) · [Atrium](atrium.md) · [Step scheduling](velserve.md) · [Recalculate the comparisons](../../tests/check_kv_pooling.py)

# When a prefix cache stops recovering

**28 December 2026 · P0 A and B · Research.** [Valse, Samani and Jannesari, Prefix-Cache Thrashing](https://arxiv.org/abs/2612.29390), v2, 21 December (first posted 17 December) · [Paper](https://arxiv.org/pdf/2612.29390v2) · [Code and processed data at 8c5f5c7](https://github.com/AkshatValse/prefix-cache-thrashing/blob/8c5f5c7fbfcc2dc28caab9967c435c966eed1704/README.md).

**Measure two recoveries separately.** After a burst, the queue can shrink for hours while almost every returning prompt is recomputed. In [§4.2](https://arxiv.org/pdf/2612.29390v2#page=5), cutting arrivals to 0.95 of the reference rate drained backlog in six of six default runs. Hits returned in only one by the end. On replay at 0.80, five of five backlogs shrank and hits returned in one. Reopening a gate on queue slope alone can feed fresh sessions into a still-cold cache.

## How a returning turn can already be doomed at send time

A tool call leaves idle key/value state (KV). Other sessions arrive, reserve space and finish. Their newer entries displace older ones. A returning turn waits behind that work, then misses, adding prefill work and extending the wait for the next return. Keeping more active sessions can **reduce** completed sessions per second.

In the paper’s keep mode, a finished session leaves its entry until eviction. Suppose all outstanding requests ahead of a return belong to other sessions. Each must enter before it under greedy first-come, first-served (FCFS) admission. If the returning entry survives, all their newer contexts must also fit. [Equation 2](https://arxiv.org/pdf/2612.29390v2#page=3) therefore gives a sufficient miss test at send time. With minimum size 2,100 tokens and a 300,000-token pool, 142 other outstanding requests plus the return need at least 300,300 tokens. With 141 the lower bound is 298,200. **No conclusion about a hit follows in the second case.** Larger actual entries or later eviction can still lose it.

[Theorem 1](https://arxiv.org/pdf/2612.29390v2#page=3) assumes Poisson session arrivals, bounded turns, a single outstanding request per session, nonshrinking reservations, oldest idle eviction, and fixed aggregate busy speed in its main form. For turn survival probability `Gₖ` and all-miss work `cₖ`, mean cold work per session is `Σ Gₖ cₖ`. Divide busy speed by this quantity for the critical arrival rate. Below it the system spends positive time empty. Above it a deep enough fluctuation can make every subsequent return miss, sustaining positive drift. Repeated opportunities give the almost-sure result. Equality is open. The paper also treats immediate freeing of finished entries with a different argument.

The proof supplies no time to failure. At 2.5× reference load, five 300k runs lost reuse within 2,200–11,200 s. The same arrivals at 600k survived the eight-hour observation window [§4.1](https://arxiv.org/pdf/2612.29390v2#page=4). Those are censored times. Closed populations, reordered queues, partial sharing and preemptive re-entry need their own arguments. A permanent common prefix changes the cold-work baseline. In particular, [VelServe’s shortest-prefill order](velserve.md) can bypass earlier work, invalidating the simple FCFS certificate.

## A cap protects sessions across tool calls

[Theorem 2 and Table 3](https://arxiv.org/pdf/2612.29390v2#page=6) give a **sufficient** rate for a calibrated model with completion notifications and exponential tool waits. The time budget per session is hot work plus a bound on miss work plus an idle allowance for times when every active session waits for tools. A cap must leave space for the smallest completed context beside the other maximum-size contexts. A very small gate wastes server time. A large one can lose the working set.

At 300k tokens, processor sharing with cap 7 certifies a hit floor of 0.995 and repeated gate emptying below 1.239× reference. The broader unit-rate guarantee is 1.067×. At 1.65×, even cap 8 cannot keep up in that model. A high hit share and a growing external queue can coexist. The experimental cap 20 and the model certificate answer different questions.

[Table 6](https://arxiv.org/pdf/2612.29390v2#page=12) defines the default as Qwen2.5-7B-Instruct on one 80 GB A100 PCIe, SGLang 0.5.22, 300k tokens. Cache-off turn throughput at 32 closed-loop sessions divided by mean turns gives 0.07153 sessions/s. Deep-queue throughput was estimated separately. The empirical hit threshold is **over half** the prompt served from cache. Collapse uses fewer than 20% follow-up hits over the last 3,000 s. The high-hit classification uses over 80% **all-turn** hits and under 20 mean outstanding plus gated over the last 300 s. Neither is Atrium’s token-weighted hit ratio.

At 1.65×, [Table 4](https://arxiv.org/pdf/2612.29390v2#page=6) reports 379.8 on-time completions with an entry cap, 485.2 with between-turn parking and 584.5 with shedding at 20, across four seeds. Shedding refused 24.6%. The entry cap raised p95 first reply to 803 s versus 184 s uncontrolled, even as uncontrolled on-time completions fell to 65. The [140 s deadline](https://arxiv.org/pdf/2612.29390v2#page=2) is twice the no-burst p95 at this load. It includes gate wait and excludes tool time. A willingness to wait, a hard deadline and a refusal budget lead to different choices.

## Rechecking the two public datasets

Latency and deadline fractions below are medians of seed summaries, recalculated from the authors’ CSVs. Counts are totals. The base cohort arrived in seconds [3,000, 7,000). There is no independent GPU replay or access here to individual event timestamps.

**Host memory.** [Table 21](https://arxiv.org/pdf/2612.29390v2#page=21) and the [32-run CSV](https://github.com/AkshatValse/prefix-cache-thrashing/blob/8c5f5c7fbfcc2dc28caab9967c435c966eed1704/reproduce/analysis/hicache/hicache_per_run.csv) cover one A40 48 GB, Qwen2.5-7B-Instruct, 300k GPU tokens, 1.65× reference, four seeds per cell. SGLang HiCache adds 32 GiB of write-through host storage. All cohort sessions finished. Times include admission.

| Burst and gate | GPU only, median / p95 seconds | GPU + host, median / p95 seconds | High-hit runs, GPU / with host |
| --- | ---: | ---: | ---: |
| None | 88.7 / 425 | 88.5 / 422 | 4 / 4 |
| 60 extra sessions | 1,843.5 / 4,519 | 89.1 / 422 | 0 / 4 |
| 200 extra sessions | 2,376.9 / 5,129 | 2,225.8 / 4,970 | 0 / 0 |
| 200 extra, cap 24 | 110.7 / 500 | 95.1 / 440 | 4 / 4 |

The [README overview](https://github.com/AkshatValse/prefix-cache-thrashing/blob/8c5f5c7fbfcc2dc28caab9967c435c966eed1704/README.md#overview) groups two different comparisons. **23.41×** is the median latency ratio for adding cap 24 **within HiCache** (2,225.805 / 95.065). Holding cap 24 constant, the GPU-only to HiCache ratio is **1.16×** (110.705 / 95.065). The share waiting over one second does fall by **4.48×** at equal cap (14.455% / 3.23%). For the 60-session burst without a gate, host memory alone gives 20.69×. This distinction changes which intervention to try first.

**Routing.** [Figure 5 and Table 5](https://arxiv.org/pdf/2612.29390v2#page=7) and the [fleet CSV](https://github.com/AkshatValse/prefix-cache-thrashing/blob/8c5f5c7fbfcc2dc28caab9967c435c966eed1704/reproduce/analysis/fleet_cost/cohorts.csv) cover four A100 replicas with 400 extra coding sessions aimed at one, 1.35× reference per replica, three seeds. Each policy below has 13,642 matched base arrivals across seeds. End-to-end time starts at scheduled arrival and includes tools and the gate. Lower and upper quantile bounds charge unfinished sessions elapsed time or infinity.

| Policy | Median seconds | Done by 300 / 1,200 s | p95 seconds | Unfinished across seeds |
| --- | ---: | ---: | ---: | ---: |
| Sticky (S4) | 48.64 | **84.1%** / 92.9% | 1,923–2,201 | 480 |
| Escape (E4) | 283.48 | 52.4% / 81.7% | ≥2,802 | 773 |
| Escape + 32 slots per replica (EC4) | **44.64** | 78.1% / **95.8%** | **1,133** | 0 |

Uncapped escape spread the loss of reuse. All 792 successful moves in those runs missed. Routing and gate eligibility change together, so the 6.35× median ratio cannot identify the cost of a single migration. Sticky wins the short deadline. Capped escape wins the longer deadline and p95. A global cap and least-outstanding routing each have just one run in this comparison.

## What the repository implements

**Engine discrepancy.** The [README](https://github.com/AkshatValse/prefix-cache-thrashing/blob/8c5f5c7fbfcc2dc28caab9967c435c966eed1704/README.md#L19) lists vLLM 0.30.0. [Appendix A.3](https://arxiv.org/pdf/2612.29390v2#page=11) and the [launcher's version check](https://github.com/AkshatValse/prefix-cache-thrashing/blob/8c5f5c7fbfcc2dc28caab9967c435c966eed1704/slurm/engine_vllm.sh#L42-L46) both identify 0.32.0. Use 0.32.0 for the paper comparison pending the original image digest. The paper also records SGLang waiting-prefix refresh, which the simulator omits.

| Pinned source | Behavior to preserve or challenge |
| --- | --- |
| [Simulation driver](https://github.com/AkshatValse/prefix-cache-thrashing/blob/8c5f5c7fbfcc2dc28caab9967c435c966eed1704/src/prefixmeta/sim.py#L74-L107), [engine assumptions](https://github.com/AkshatValse/prefix-cache-thrashing/blob/8c5f5c7fbfcc2dc28caab9967c435c966eed1704/src/prefixmeta/engine.py#L15-L57), [victim choice](https://github.com/AkshatValse/prefix-cache-thrashing/blob/8c5f5c7fbfcc2dc28caab9967c435c966eed1704/src/prefixmeta/eviction.py#L50-L93) | The simulator can evict idle state while a return waits. It simplifies radix eviction to whole sessions, and earlier admissions can remove later candidates in the same pass. Compare against page-level matches and engine touches before transferring a cap. |
| [Fluid curve](https://github.com/AkshatValse/prefix-cache-thrashing/blob/8c5f5c7fbfcc2dc28caab9967c435c966eed1704/src/prefixmeta/fluid.py#L120-L209) | Fitted throughput curves, roots and burst distances are numerical diagnostics. The sample-path proof has explicit queue assumptions. A fitted unstable root alone cannot establish permanence. |
| [SessionGate](https://github.com/AkshatValse/prefix-cache-thrashing/blob/8c5f5c7fbfcc2dc28caab9967c435c966eed1704/src/agentload/gate.py#L128-L225) | New sessions acquire a slot. Lowering a cap sheds excess slots by attrition. At a tool boundary an excess holder can relinquish its slot and queue to resume. Resumes precede new waiters. Cancellation after a grant hands the slot on. |
| [Router](https://github.com/AkshatValse/prefix-cache-thrashing/blob/8c5f5c7fbfcc2dc28caab9967c435c966eed1704/src/agentload/router.py#L52-L131), [client move](https://github.com/AkshatValse/prefix-cache-thrashing/blob/8c5f5c7fbfcc2dc28caab9967c435c966eed1704/src/agentload/client.py#L715-L738) | Wait estimate is outstanding prompt tokens divided by cache-off token rate. Escape needs both a relative and an absolute advantage. The client filters by immediately available destinations and moves the slot without an await. Distributed replicas would need a reservation and failure recovery. A slot transfer carries no KV. |

**Recheck.** In an isolated Python 3.12 environment at the linked revision, using [pinned requirements](https://github.com/AkshatValse/prefix-cache-thrashing/blob/8c5f5c7fbfcc2dc28caab9967c435c966eed1704/requirements.txt) plus scikit-learn 1.6.1, the selected eviction, fluid, fleet router, rescue and fleet gate modules gave **113 passed, four skipped**. The historical comparison in [the rescue tests](https://github.com/AkshatValse/prefix-cache-thrashing/blob/8c5f5c7fbfcc2dc28caab9967c435c966eed1704/tests/test_agentload_gate_rescue.py#L30-L44) needs Git object `4d2bba2`, absent from the fetched history. The tests exercise host logic and mocks. They do not validate device behavior.

From `spec-runtime/`, run `python3 tests/check_kv_pooling.py --thrashing /path/to/prefix-cache-thrashing` against the pinned checkout for the CSV calculations. Without that option the [checker](../../tests/check_kv_pooling.py) runs offline examples only.

For a [B300 trial](b300-kv.md), first compare uncapped, entry-capped and between-turn policies on identical open arrivals including a recovery cut. Hold cache bytes and routing fixed. Add host storage as a second factor. Keep delayed, refused, cancelled and unfinished arrivals in the original cohort. Track gate age and completion by deadline alongside uncached prefill tokens and reuse on admitted work.

Evidence in `evidence/sources.json` includes `SR28-THR-PDF`, `SR28-THR-HEAD`, `SR28-THR-FLEET` and `SR28-THR-HOST`. The code snapshot predates v2 by a day. Comparisons above use the identified files and tables.
