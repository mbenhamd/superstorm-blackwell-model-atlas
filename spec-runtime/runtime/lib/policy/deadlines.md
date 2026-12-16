# Choose a deadline before choosing a chunk

For coupled decisions see the [joint prefill and verification fixture](joint-step.md) and the [stream-weighted latency counterexample](../../../research/frontier/latency.md).

Reservoir borrows time saved by earlier decode iterations. In its four A100 replica experiment with Qwen2.5-7B, the targets were 2.5 seconds to first token, a 50 ms mean interval at each response prefix and a 100 ms gap cap. At 85% load it reported 2.35 versus 1.96 qualifying requests/s per replica for a per-token variant. Jitter was reported separately from goodput. This does not establish a win under the brief's 19 or 26 ms limits. [S10](https://arxiv.org/html/2612.10091v1)

## Different contracts require different budgets

For a prefix-mean target D, first emission t0 and m completed intervals, the next emission is due by t0 + (m+1)D. Limit this by last emission plus allowed gap J. A strict per-gap requirement uses the latter alone. Neither rule represents a p95 statistic over completed requests. Keep the online control rule separate from the release metric. [S10](https://arxiv.org/html/2612.10091v1)

Consider four intervals of 15 ms already completed, D = 19 ms and J = 26 ms as independent illustrative inputs. They do not combine the platform’s two service classes. The mean allows another 35 ms, the gap cap allows 26 ms, and a strict 19 ms gap would allow just 19 ms. Eligibility changes without changing any kernel.

## Proposed selection rule

Take the earliest applicable deadline across active rows, subtract elapsed time and a delivery allowance, then compare candidate step durations. Estimate a conservative residual quantile from held-out prediction errors conditioned on context, batch, graph bucket, replay and transfer state. Validate coverage under bursts. Enumerate legal shapes when kernel switches make time nonmonotone.

Across steps, debit bypassed work in estimated service milliseconds against a bounded allowance for the oldest eligible cold request. When exhausted, reserve its next feasible chunk before other waiting rows. Fairway's own bound applies within a step and assumes sufficient capacity. A separate wall-clock limit must trigger relief or explicit overload. If decode alone exceeds budget, stop new admission, shed speculative work (shedding caller-tagged workflow-speculative branches before token-level speculation on non-speculative P0 requests) and record the miss. A duration estimate cannot guarantee progress without a feasible resource reservation. [S11](https://arxiv.org/html/2611.02082v1)

## Multi-SLO speculation and the expected-acceptance tail risk

When co-batching heterogeneous latency classes (such as the 19 ms low-latency and 26 ms classic profiles), [AdaServe](https://arxiv.org/abs/2501.12162) [F11](https://arxiv.org/abs/2501.12162) decouples uniform-width drafting from per-request verification selection so static CUDA/HIP Graphs remain reusable across mixed SLOs. Borrow the uniform-width capture invariant, but do not substitute expected path acceptance `E[acc(T_i)]` for a hard per-step gap guard: under calibration drift, bursty variance or ADSD collapse [F18](https://arxiv.org/abs/2607.21804), expected acceptance can remain nominally compliant while realized client gaps breach the 19 ms or 26 ms tails. Always gate multi-SLO speculation on measured client-visible gaps, per-bucket residual quantiles and the `F_{t-1}` acceptance circuit breaker in [joint-step.md](joint-step.md).

## Chunk-boundary yielding and predicted-TTFT guards for long replays

When a returning prompt triggers a large historical replay (or awaits a host/peer transfer), serving it strictly non-preemptively under FCFS can head-of-line block warm requests whose reusable history is already ready. [Premix §4.5](../../../research/frontier/premix.md) combines three controls:

1. **Skip non-ready transfers.** Requests waiting on host or peer loads do not stall ready batches; prefetch runs in anticipated service order while preceding batches execute.
2. **Yield at chunk boundaries.** A request performing an expensive replay may yield at a chunk boundary to ready warm-cache requests, preserving its recurrent state at that boundary so resuming does not repeat the completed chunk. Unlike [vLLM's `--cache-aware-admission-window`](../../../research/engines/vllm.md) (which uses partially computed or blocked work as a reordering barrier), chunk-boundary yielding requires checkpoint retention across the yield.
3. **Guard deferrals against predicted FCFS max-TTFT.** Compute the predicted maximum TTFT under FCFS ordering for the current waiting set, and permit a deferral only if the reordered schedule's predicted maximum TTFT stays within that FCFS reference (verified in [check_hybrid_restore.py](../../../tests/check_hybrid_restore.py)).

In [Premix §6.3](https://arxiv.org/html/2612.17776v1#S6.SS3), reverting to pure FCFS cut throughput by **41%** in its scheduling ablation, while the combined planning, eviction and ordering step reported median latency below **0.42 ms** and P99 below **1.4 ms** up to 953 live requests (covering the scheduling step alone). Keep the scope explicit: an FCFS guard constrains **predicted** completion times. Estimator drift, unexpected PCIe/NVLink contention or a stalled transfer can still cause real TTFT violations, so retain the independent oldest-waiting-request bypass cap and measure realized client tails separately.
