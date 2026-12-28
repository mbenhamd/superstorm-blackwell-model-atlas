[Research index](README.md) · [Deadline policy](../../runtime/lib/policy/deadlines.md) · [Metric definitions](../../runtime/adapters/metrics/prefill.md) · [Session decisions](agent.md)

# How much prefill can the next decode afford?

[VelServe analysis and counterexamples](velserve.md) · [Rescore public request traces](serving-under-load/README.md) · [Offline latency explorer](serving-under-load/LLM-serving-explorer.html) · [SLOWeave and VelServe metric definitions](serving-under-load/evidence.md)

**P0 B · Decision proposal · 15 December 2026.** Keep a fixed-budget baseline. Test an adaptive schedule that prices complete legal batches, reserves delivery time and measures the number of streams exposed to a slow step. Treat 19 ms and 26 ms as separate service classes. The original service table explicitly associates p95 with 26 ms. Freeze the population, percentile convention, clock and 19 ms contract before comparing capacity.

## Start with one replica on one server

The [local AIPC study](sillage-local.md) keeps prompt processing and generation on the same GPU group. [VelServe, Figure 9 and Table C.1](https://arxiv.org/html/2611.18392v1) isolates prompt order and per-iteration budget on a single H100 NVL. Its separate Appendix K experiment uses four prefill and four decode GPUs in one PCIe server. Neither InfiniBand nor a prefill/decode split is a prerequisite for the local policy. Check the actual gap between server emissions before interpreting delays seen through Conduit.

**28 December update.** [Rechecking VelServe](velserve.md) recovers the 1.54 requests/s Qwen p99 crossing from adjacent loads. The paper gives conflicting Qwen and V2 worst-gap capacities in Tables D.1 and D.2. Keep those values unresolved. [Try the scoring convention](serving-under-load/LLM-serving-explorer.html#bundles) on independent client logs before choosing a service metric.

## Audit the proposed budget

The blueprint's single-device estimate assumes 27.5 decimal GB of weights, 32 KiB of KV per token, 32 sequences of 64,000 positions and 6.4 decimal TB/s effective bandwidth. With those inputs, KV traffic is `32 × 64,000 × 32,768 = 67,108,864,000` bytes. Reading each byte once would take 4.297 + 10.486 = **14.783 ms**, leaving **4.217 ms** to 19 ms. The proposed 14.45 ms mixes units and uses a different weight time. This arithmetic assumes the byte counts and achieved bandwidth. It validates no model manifest, measured latency percentile or CPU budget. Measure actual memory traffic, operator overlap, collective tails and client delivery per target.

[Sarathi-Serve v3, §§4.3 and 5.1](https://arxiv.org/pdf/2403.02310) reports a case where 257 prefill tokens took 32% longer than 256. Its up-to-3.7× capacity result concerns Yi-34B on two A100s. Its up-to-5.6× result concerns Falcon-180B with pipeline parallelism. The evaluations used profiled token budgets. Neither a fixed 8% safety margin nor universal 64/128-token rounding follows. With 31 prompt tokens remaining, rounding a 31-token allowance down to 64-token multiples makes zero progress forever. Include a measured remainder path and charge any physical padding without advancing logical positions.

Add the [recurrent traffic sensitivity](../../bench/evidence/sensitivity.md) and [joint schedule fixture](../../runtime/lib/policy/joint-step.md) before deriving the time budget.

## What newer research adds

| Study and scope | Transferable idea and boundary |
| --- | --- |
| [SLOWeave, September 2026](https://arxiv.org/abs/2609.07883) evaluates an event-driven simulator and iteration-level GPU runtime across chat, mixed, long-context and bursty workloads. | Uses O(log n) search over a monotone iteration-cost model to pick the largest prefill chunk finishing before the earliest active decode deadline (proved optimal for immediate prefill progress when decode-only fits and the predictor is accurate). Under a 25 ms TPOT target, goodput rose 39% on mixed and 38% on long-context over the best fixed chunk (3.3× and 2.4× at 10 ms). Non-monotone graph switches or MoE routing spikes still defeat binary search. |
| [VelServe, November 2026, §III and appendices A and C](https://arxiv.org/abs/2611.18392) · [colocated setup](https://arxiv.org/html/2611.18392v1#A3.T1) · [order and budget ablation](https://arxiv.org/html/2611.18392v1#S4.F9) | Size the margin from observed iteration residuals. The main mixed run uses one H100 NVL, 75% short prompts, 20% at 8k–32k and 5% at 64k–120k. The headline rule couples prompt-scaled TTFT with each request's p99 gap ≤150 ms at 90% attainment. DeepSeek-V4-Flash uses a sliced router and 64 of 256 routed experts. The residual bound assumes stationarity within a reference load. |
| [Unison, December 2026, §§4–5.1](https://arxiv.org/abs/2612.16457) · [paper text](https://arxiv.cnoctave.top/pdf/2612.16457) | Bound bytes already in flight when allocating bandwidth to replica startup. Four BurstGPT windows with deliberately shaped links test interference. In disaggregated Llama runs, joint attainment rose from 84.22% to 93.70% against strict inference priority while TPOT attainment fell from 100% to 98.55%. Explicitly protect each local class when testing concurrent restores or scale-out. |

[Reservoir's cumulative deadline](https://arxiv.org/html/2612.10091v1) belongs in a separate arm when earlier fast tokens can legally buy later slack. Preserve raw delivery gaps even there.

## A counterexample for the calibrator

Take a window of 20 decode steps. Nineteen steps deliver one eligible gap each at 12 ms. A synchronized return puts 32 eligible gaps on the remaining step at 30 ms. Under nearest-rank p95 the unweighted step sample gives 12 ms. The client gap sample gives 30 ms, since 32 of 51 gaps are late. The same step durations with the widths reversed yield just 1 late gap in 609. This fixture assumes one emitted token per participating stream and no delivery skew. It exposes a sampling error even with perfect step timers.

For a pooled gap contract, weight observed overruns by affected gaps per class. For a request-level percentile, reconstruct each response first and weight requests according to the agreed rule. Separately count stalled streams, cancellations, incomplete work and the longest client silence. Multi-token bursts require actual emission timestamps. A step count cannot reconstruct them.

## Proposed experiment

1. **Estimate complete time.** At each decision derive remaining time from each active row's applicable deadline and current clock. Reserve downstream delivery exactly once. Predict elapsed time through commit for the entire candidate batch, including exposed copies, communication and host stalls. Fit a one-sided residual margin on held-out blocks by vendor, graph, context distribution, request count, prefill offsets and concurrent transfers. Check coverage on later blocks and on selected actions. Sparse or shifted strata fall back to a qualified conservative plan.
2. **Compare legal shapes.** Include decode-only, partial tails, measured graph boundaries and adjacent shapes. Enumerate when timing is nonmonotone. Reject candidates violating any resource reservation or active deadline estimate. Prefer the most useful prompt progress within the oldest eligible request's service allowance. If decode alone is infeasible, pause admission, reduce optional work and expose overload. Bound the oldest waiting prompt's age and report breaches.
3. **Isolate the gain.** Cross a tuned static budget, the proposed 0.92 rule, a step-weighted margin and a class-aware margin with identical waiting order. Then vary order independently. Replay bursts at equal mean rate, clustered long prompts, one slow rank, concurrent host restores and startup transfers. Repeat with speculation off and on. Compare against tuned vLLM and SGLang using the same traffic and instrumentation.

Promote only at a higher [confirmed stable offered load](../../bench/QUALIFICATION.md) with passing class limits, fresh-queue guardrails and bounded backlog. Recompute the full load selection on [paired trial blocks](../../bench/statistics.md). If a step-weighted rule matches the class-aware policy within a prespecified equivalence band on both the clustered and dispersed tests, keep the simpler controller. Qualify B300 and MI355X independently.
