[Mixed traffic](latency.md) · [Local study in French](sillage-local.md) · [Offline explorer](serving-under-load/LLM-serving-explorer.html#bundles) · [Arithmetic checks](../../tests/check_velserve.py)

# VelServe and the cost of one slow decode step

**28 December 2026 · P0 B · Research note.** [Datta et al., VelServe, v1, 13 November 2026](https://arxiv.org/abs/2611.18392) · [22-page paper](https://arxiv.org/pdf/2611.18392v1) · [Algorithms B.1 and B.2](https://arxiv.org/pdf/2611.18392v1#page=12)

**Test two decisions together on a single replica.** Reserve time for unexpectedly slow steps, then decide which prompts get the remaining capacity. A smaller chunk protects active readers but can leave new arrivals waiting. Prioritizing short prompts helps first tokens but leaves a whole batch exposed to the next slow step. Before changing either rule, locate the delay at the worker, gateway or client.

The strongest reason to track long prompts separately comes from [Table I.2](https://arxiv.org/html/2611.18392v1#A9.T2). In a 40-minute Qwen3-8B run at 1 request/s, the authors report **96.6% joint attainment overall and 66.4% for prompts of 64k tokens or more**. Of the latter, 19.1% timed out. Their pooled p99 token gap was just 127 ms. A service can clear the overall target while a third of its long requests fail. Keep the oldest waiting prompt and per-class timeouts on the scorecard.

[Sizing the step](#how-to-choose-the-next-chunk) · [Calibration window](#can-the-tail-be-estimated-from-the-available-history) · [Rescoring streams](#can-a-scoring-choice-change-the-decision) · [Cache reuse](#what-changes-when-a-prompt-returns) · [Split serving](#when-separating-prefill-and-decode-still-stalls) · [Engine controls](#which-existing-controls-should-sillage-beat)

## What the capacity figures measure

The [client and protocol](https://arxiv.org/html/2611.18392v1#A3) count each arrival once. Time to first token (TTFT) must be at most `max(1 s, 3 × idle prefill time for the full prompt)` and the same request’s p99 time between tokens (TBT) must be at most 150 ms. Failures and 300 s timeouts miss. The reported rate is the first downward crossing of 90% joint attainment, interpolated across offered loads. Pooling requests across seeds gives more weight to seeds with more arrivals.

| Mixed workload, requests/s at 90% | VelServe, p99 | Medha, p99 | Ratio from printed rates | VelServe, every gap ≤150 ms, Tables D.1 / D.2 |
| --- | ---: | ---: | ---: | ---: |
| Qwen3-8B | 1.54 | 0.65 | 2.37× | **1.50 / 1.08** |
| DeepSeek-V2-Lite | ≥3.00 | 0.67 | ≥4.47× (truncated) | **0.48 / 1.89** |
| DeepSeek-V4-Flash, sliced router | 1.29 | 0.44 | 2.93× | 1.29 / 1.29 |

**Audit of [D.1](https://arxiv.org/html/2611.18392v1#A4.T1) and [D.2](https://arxiv.org/html/2611.18392v1#A4.T2).** D.2 specifies the same runs, 3× scale and a 1 s floor in its first column. The PDF and HTML both show the conflict between the two tables. [Figure D.4](https://arxiv.org/html/2611.18392v1#A4.F4) labels 1 request/s as 0.67× and 2.08× capacity respectively, consistent with D.1. The figure is from the same authors. Keep both readings pending per-rate logs, scoring code and a mapping of rerun cells. The V2 p99 result is censored at the grid ceiling. The paper conservatively reports ≥4.4×.

**One crossing can be checked.** [Table H.1](https://arxiv.org/html/2611.18392v1#A8.T1) gives Qwen 96.4% at 1.4 and 87.3% at 1.6 requests/s. Linear interpolation gives `1.4 + 0.2 × (96.4 − 90)/(96.4 − 87.3) = 1.5407`. [Figure 7](https://arxiv.org/html/2611.18392v1#S3.F7) recovers above 90% later. The four loads in [Figure 9](https://arxiv.org/html/2611.18392v1#S4.F9) skip 1.6. A passing bar at 1.8 cannot establish a continuously passing range. Retest both sides of the dip with fresh blocks.

**Limits of the comparison.** [Table C.1](https://arxiv.org/html/2611.18392v1#A3.T1) uses one 94 GB H100 NVL at 400 W, vLLM 0.30.0 V1, asynchronous scheduling and graph capture through 2,304 tokens. Mixed uses Poisson arrivals, 75% short prompts, 20% at 8k–32k and 5% at 64k–120k, with 64–512 output tokens. Rates ascend in 120 s windows after a 90 s warm-up. Two seeds are typical, three for the main V4 comparisons. Early-stopped higher rates count as zero. Of 13 selected reruns, three cells changed. Shared stalls correlate requests, so uncertainty across independent runs matters.

Qwen used YaRN. Single-GPU V4 used only experts 0–63 out of 256 with a restricted router and fixed output lengths. Exact deployment artifacts, precision parity and equivalent output quality remain open. The [comparators](https://arxiv.org/html/2611.18392v1#A12) include policy ports and a single-replica Medha implementation. SPF runs inside vLLM. This experiment cannot rank native SGLang against vLLM.

**Finishing sooner is a separate outcome.** On Mixed V2-Lite at 1 request/s, [Table E.2](https://arxiv.org/html/2611.18392v1#A5.T2) gives median / p99 completion times of 3.7 / 19 s for VelServe and 2.5 / 12 s for vLLM. These percentiles cover completions only and average over seeds. The shares of all arrivals meeting the paper’s first-and-last-token deadlines are 100% and 89% respectively. Include both views when deciding whether smoother delivery is worth a longer wait for the full answer.

## How to choose the next chunk

[Equation 1](https://arxiv.org/pdf/2611.18392v1#page=2) prices a step as `a + cp·p + cd·b + g·Σ(chunk length × starting offset)` plus a residual. Here `p` counts new prefill positions and `b` active decodes. A chunk late in a long context can cost more than an equal first chunk. Measure elapsed time through the slowest participating rank.

| When | Decision in [Appendix B](https://arxiv.org/pdf/2611.18392v1#page=12) | What to log or challenge |
| --- | --- | --- |
| Every 500 steps | Refit costs with Huber loss over 8,000 steps using an offline prior. Rank residuals from up to 200,000 decode-bearing steps. | Separate prediction error from stalls that already break the smallest feasible step. Record these misses even when removed from the adjustable margin. |
| At recalibration | Use a high-water reference for decode count and chunk offset. The cutoff for unavoidable stalls uses a separate decaying reference. Reduce the budget immediately. Raise it after two consecutive proposals above 105% of the current value. | Detect a change of graph, context mix or contention. A margin learned under a different policy describes different batches. |
| Before admission | Rank feasible prompts by remaining uncached work, then prompts that would miss even if served alone, in arrival order. Yield at chunk boundaries. Charge active decodes first and admit up to six chunks. | Revalidate usable state and record age at each bypass. With no active decode the planner allows the engine maximum. Inject fresh arrivals during this large first step. |
| Before dispatch | Admit the largest legal prefill satisfying `predicted step + margin Q + delivery δ ≤ gap limit`. Use a simple token count only when context and decode-price tests pass. | Verify monotonicity before bisection. At graph discontinuities enumerate nearby shapes. A decode-only overrun requires overload handling. |

**Worked pricing example, synthetic.** Assume a 150 ms limit, 5 ms delivery, 48 ms margin, 10 ms fixed cost, 0.25 ms per prefill position and 0.75 ms per decode, with no offset cost. The available budget is 348 prefill equivalents. Sixteen decodes consume 48, leaving **300** positions. Counting them at one each admits 332 and costs **158 ms** with reserves. [Appendix A](https://arxiv.org/html/2611.18392v1#A1) checks context inflation ≤1.25 at the reference offset and decode pricing error ≤5% of the gap limit. A negligible offset term alone cannot justify equal prices.

**Which component matters?** In [Figure 9](https://arxiv.org/html/2611.18392v1#S4.F9), changing only prompt order or only the budget reaches at most 66% on the selected Qwen loads. Combining them clears 90% on all four. This motivates a two-by-two trial. Shortest-first minimizes the sum of TTFTs in the paper’s model with fixed decode trajectory and linear, context-independent costs. In a real queue, completing a prefill adds a new decoder and changes later budgets. The argument does not guarantee timely service for long prompts.

On Qwen at 1 request/s [Table III](https://arxiv.org/html/2611.18392v1#S4.T3) reports 47.6% with a frozen 9.4 ms margin, 83.1% with 29.3 ms from another mix and 99.6% with live calibration. Yet a tuned 60 ms margin closely tracks V4 at the sampled loads in H.1. [Appendix G](https://arxiv.org/html/2611.18392v1#A7) finds several preemptive orders competitive. Its text reports V2 dropping from 99% to 84% with token pricing at 0.75 requests/s under p99. Figure G.1 uses the stricter maximum. Test a tuned fixed margin and earliest-deadline order before attributing gains to adaptation or shortest-first specifically.

## Can the tail be estimated from the available history?

For a tolerated count `k` of late gaps, Markov's inequality gives `Pr(late count > k) ≤ E[late count]/(k+1)`. The paper allocates fraction β of the miss budget to streaming. [Equation 2](https://arxiv.org/pdf/2611.18392v1#page=4) targets `η = β(1 − α)(k+1)/mean output length`. The colocated controller uses **α = 99%, β = 0.5 and k = 0** even when the evaluation scores p99 at 90% attainment.

| Assumed mean output | Target overruns per million | Expected exceedances in 200,000 steps at that rate | Samples needed to release the initial margin floor, 3/η |
| --- | ---: | ---: | ---: |
| 300 | 16.67 | 3.33 | 180,000 |
| 512 | 9.77 | 1.95 | 307,200 |

**Derived consequence.** With a sustained mean above 333⅓ tokens, Algorithm B.1's 200,000-step window cannot meet the floor-release condition at these settings. The margin can still rise above the initial floor. An oversized starting value can persist. The 512-token mean is an illustrative stress case.

The argument uses linearity of expectation, so independence across steps is unnecessary. It assumes stationary residuals within the reference load and needs coverage on steps **as seen by streams**. For one-token steps, compare the ordinary fraction of slow steps with `Σ(active streams × slow indicator) / Σ(active streams)` per class. [One wide overrun](latency.md#a-counterexample-for-the-calibrator) can affect 32 of 51 gaps. Also count misses per response. Bursts can concentrate the same number of late tokens into very different numbers of failed requests. Algorithm B.1 adds the unavoidable-stall fraction to the exceedance rate used to pick Q. The original bound needs a separate check on total exposure after this adjustment. In [Appendix G](https://arxiv.org/pdf/2611.18392v1#page=16) the authors trace 7.6% misses in a longer trial to one unabsorbable stall.

## Can a scoring choice change the decision?

**Yes, on independent logs.** The [offline explorer](serving-under-load/LLM-serving-explorer.html#bundles) has a **Bundled tokens** preset. Select the historical TensorRT-LLM run at eight clients, 1,024 nominal input and 256 output tokens, on one L40S. Every request met the illustrative 2 s first-token limit. The following scores use the same [public arrivals](https://github.com/michalwojdylak/llm-inference-benchmarks/tree/721f035ebe317b2c7bfc6d90944d2b5cfc4292a3/aiperf-workspace/results_matched) and a 150 ms streaming limit.

| Streaming rule | Passing requests | At least 270 of 300? |
| --- | ---: | --- |
| Mean interval per output token | 300 | Yes |
| Linear p99 of measured chunk gaps per request | 239 | No |
| Linear p99 assuming extra tokens in a chunk arrive simultaneously | 282 | Yes |
| Longest measured chunk gap | 26 | No |

[Appendix C](https://arxiv.org/pdf/2611.18392v1#page=13) counts co-delivered tokens with zero gaps. [AIPerf 0.11.0](https://github.com/ai-dynamo/aiperf/blob/38687855e98044fcf12ee48c6794128f10b6780b/src/aiperf/metrics/types/inter_chunk_latency_metric.py#L48-L68) measures content chunks. If every chunk contains at least one whole token and every token belongs to exactly one chunk, a response with L tokens and g observed gaps needs `L − 1 − g` zeros. The sorted percentile requires only the count. Here 76,500 potential token gaps minus 60,762 observed intervals gives 15,738 assumed zeros over 164 streams. **37 of the 282 passes still contain a pause over one second.**

Across all 12 runs the same assumption adds 48,148 zeros to 741 streams and changes 92 p99 streaming verdicts at 150 ms before applying any first-token filter. A partial text fragment, a non-content token or a different tokenizer can break the mapping. Preserve measured silences and capture token IDs grouped by actual emission when possible. The L40S runs lack the paper's idle baseline and open-loop traffic. This tests metric sensitivity only.

**The percentile convention matters too.** [Section III-F](https://arxiv.org/html/2611.18392v1#S3.SS6) budgets six late gaps for 600 output tokens. For 599 gaps the zero-based p99 index is 592.02. With 593 gaps of 20 ms and six of 182 ms, the lower rank gives 20 ms and [linear interpolation](https://numpy.org/doc/2.5/reference/generated/numpy.quantile.html) gives 23.24 ms. Make the same six pauses 8 seconds each and the lower rank still gives 20 ms while linear p99 reaches **179.6 ms**. A count alone cannot guarantee a pass under interpolation. Verify the client implementation before using the paper's allowance for admission.

## What changes when a prompt returns?

Check whether the return can still use its prefix at admission. [Prefix-cache thrashing](prefix-thrashing.md) explains why an unbounded queue can erase reuse. [Atrium](atrium.md) distinguishes a directory match from a successful read. Both affect how much work the step planner must budget.

[Table J.1](https://arxiv.org/html/2611.18392v1#A10.T1) uses a **maximum** gap of 150 ms. In its multi-turn test, all systems use prefix caching. The distinction is whether queue priority accounts for that cache.

| Sessions/s at 90% | Full prompt for priority | Cache-aware sizing | Cache-aware, forced token counts |
| --- | ---: | ---: | ---: |
| Qwen3-8B | 0.060 | 0.184 | 0.161 |
| DeepSeek-V2-Lite | 0.093 | 0.276 | 0.070 |
| V4-Flash, sliced | ≥0.130 | 0.112 | Untested |

Cache-aware **time** estimates help V2 here. Counting uncached positions alone even trails the cache-blind control. On V4, the blind run passes through the top of the grid. The separate V4 agent replay favors aware sizing at 1.295 versus 0.821 **requests/s**. A benefit on that trace cannot establish a win in sessions/s.

For [Sillage's returning request](sillage-local.md), a 60k prompt can match 56k positions but restart only at 40k. A token-based queue would rank its apparent 4k suffix ahead of a fresh 8k prompt. Charging 16k of replay reverses that order. Then price each position by its offset, include restore time and check the oldest request's service allowance. Use the same full-prompt deadline in both arms. Cross this decision with [retention](../../bench/restore-study.md) at fixed arrivals to separate less work from better scheduling.

## When separating prefill and decode still stalls

In [Appendix K](https://arxiv.org/html/2611.18392v1#A11), eight RTX PRO 6000 GPUs share a PCIe node, four per phase, with the full V4-Flash model and NIXL transfers. A newly admitted stream still needs the last prompt token processed. In that implementation the mixed step loses the decode-only graph and launches about 60 times as many kernels. Expert-parallel synchronization makes the slow rank visible to all four decode ranks. First measure graph replay, kernel counts and rank timing around admissions.

VelServe groups ready admissions across ranks. [Table K.2](https://arxiv.org/html/2611.18392v1#A11.T2) rounds a recent median spacing of 2.15 s up to 4 s. Urgent first-token deadlines allow earlier openings. An observed join of at most 148 ms disables the gate for this 150 ms target. These controls trade first-token delay for fewer interruptions. Urgent openings break the simple exposure argument.

| [Table K.1](https://arxiv.org/html/2611.18392v1#A11.T1), separate comparisons | Joint attainment | TTFT attainment | Median TTFT |
| --- | ---: | ---: | ---: |
| 1,200 requests at 1/s, vLLM → VelServe | 15.6% → 35.1% | 74.6% → 75.1% | 2.38 → 3.25 s |
| 300 requests, gate off → on, same warm servers | 14.7% → 44.7% | 75.3% → 71.7% | 2.57 → 3.64 s |

The first result is **+19.5 percentage points** or 2.25× attainment at one load. Neither arm reached 90%. The second is a single ordered pair. Repeat with randomized order and charge both GPU pools. If joins already fit, remove the wait. If one pause fails the service, also test eliminating the mixed step itself.

**Which misses could the gate fix?** From the main VelServe row, 75.1% passed TTFT, 45.3% passed TBT and 35.1% passed both. Subtract the intersection. About 40.0% missed streaming alone, 10.2% missed first token alone and 14.7% missed both. Even eliminating every streaming miss at unchanged TTFT would cap attainment at **75.1%**. To reach 90% at this load, first-token attainment must also improve by at least 14.9 points. Check prefill capacity and queue age before spending another round tuning the gate alone.

## Which existing controls should Sillage beat?

Start on the required KServe route with one colocated replica. Capture its installed version, resource kind, runtime, image digest and buffering. These remain unknown. The [upstream release and development records](serving-under-load/evidence.md#what-to-pin-for-a-rerun) are separate references. Source inspection on 28 December establishes the following controls.

| Stable engine and code | Comparison to qualify | Failure to watch |
| --- | --- | --- |
| vLLM 0.36.0 [effective cap](https://github.com/vllm-project/vllm/blob/770a0d5eab903ce8c34f7fd24334cb190dabae94/vllm/v1/core/sched/scheduler.py#L3487-L3497) and [cache window](https://github.com/vllm-project/vllm/blob/770a0d5eab903ce8c34f7fd24334cb190dabae94/vllm/config/scheduler.py#L277-L295) | Compare a tuned fixed chunk cap with adaptive fair share, then vary cache-aware FCFS look-ahead independently. | With 8,192 budget, four eligible requests and a 512 cap, the adaptive floor raises it to 2,048. A lone request bypasses the cap. Neither value accounts for residual latency. |
| SGLang 1.0.1 [planner](https://github.com/sgl-project/sglang/blob/48602b700b00aab999a28a1925c8012bec4c604a/python/sglang/srt/managers/schedule_policies/planner.py#L93-L111), [work](https://github.com/sgl-project/sglang/blob/48602b700b00aab999a28a1925c8012bec4c604a/python/sglang/srt/managers/schedule_policies/rankers/base.py#L42-L49) and [ranker](https://github.com/sgl-project/sglang/blob/48602b700b00aab999a28a1925c8012bec4c604a/python/sglang/srt/managers/schedule_policies/rankers/shortest_prefill.py#L43-L70) | Hold prefix caching on. Compare FCFS with experimental shortest-prefill-first, then vary aging. [Active chunk reservation](https://github.com/sgl-project/sglang/blob/48602b700b00aab999a28a1925c8012bec4c604a/python/sglang/srt/managers/schedule_policies/planner.py#L502-L537) accounts for page rounding and replay. | The work estimate credits matched or staged prefixes. Aging counts prefill tokens processed while waiting. A long decode-only interval may add no aging credit. Record elapsed wait separately. |
| vLLM 0.36.0 [DP prefill controls](https://github.com/vllm-project/vllm/blob/770a0d5eab903ce8c34f7fd24334cb190dabae94/vllm/config/scheduler.py#L244-L275) and [hold decision](https://github.com/vllm-project/vllm/blob/770a0d5eab903ce8c34f7fd24334cb190dabae94/vllm/v1/core/sched/dp_prefill_hold.py#L405-L454) | For eligible MoE data-parallel configurations compare ordinary admission, fixed step cadence and cost-based coordinated holds separately. | The hold adds a per-step CPU reduction. Its maximum wait applies to each hold. A multi-chunk prompt can wait repeatedly. This mechanism prices coordinated prefill and needs its own test against decode joins. |

**Smallest informative trial.** On each device separately, freeze model and tokenizer revisions, precision, KV capacity, quality tests, route and request trace. Start with speculation off. Measure decode-only, then inject cold prompts and synchronized warm returns. Pair fixed versus fitted margins with baseline versus age-bounded short-work order. Instrument scheduled arrival, first visible output, each client chunk, corresponding server emissions, active width, graph, residual, replay, oldest wait and terminal status. If the delay starts after emission, examine gateway buffering first. If decode alone misses, stop optional prefill and test lower admission.

Select settings on calibration traffic. Confirm on [fresh paired blocks](../../bench/statistics.md), reserving long prompts and fresh requests as separate classes. The [P0 B proposal](../../bench/QUALIFICATION.md) asks for ≥10% higher stable offered load and at most 5% regression in fresh p95 queue time, alongside class limits and stable backlog. Keep the simpler policy if it matches. The paper reports infeasibility at 100 ms in [Appendix D](https://arxiv.org/html/2611.18392v1#A4). Its results cannot certify 19 or 26 ms, or qualify B300 or MI355X.

## Recheck the analysis

From `spec-runtime/` run the following without network access.

```sh
python3 -B tests/check_velserve.py
python3 -B tests/check_serving_explorer.py
```

[Replay the original 25 files](serving-under-load/README.md#reproduce-the-arithmetic) to recalculate every padded percentile. The first script checks arithmetic from printed values and synthetic counterexamples. The second checks the separate L40S dataset. Neither runs VelServe. This is a two-pass self-review of v1 and selected release code. Appendix C describes a planned release. No linked scheduler, scorer or per-rate request logs were located for an independent reproduction. The atlas records the paper under `SR28-VEL` and the checked source revisions in `evidence/upstreams.lock.json`.
