[Qualification](../bench/QUALIFICATION.md) · [Experiment design](../bench/statistics.md) · [Benchmark integration](../rfc/0002-benchmark-admission.md) · [Allocator capacity](capacity.md)

# Screen a deployment for a load and failure replay

**LOAD-01 · HYPOTHESIS.** A demand scenario checked against conservative whole-service observations can select configurations worth replaying. **PERF-02 remains UNKNOWN.** Neither a forecast nor an arithmetic screen demonstrates that a deployment meets its objectives. CAP-01 accounts for instantaneous resource charges in an allocator. It makes no prediction about arrival rates or tail latency.

## Estimate the incoming work

Choose one deployment, client path, task mix, day type and forecast horizon. Compute arrivals from scheduled requests before retries. Preserve attempted retries as a separate source of work. Use aggregate counts, lengths, input modalities, cache locality and service classes. For an example scenario, take the 95th percentile of one-minute rates over four comparable weeks and apply a justified launch uplift. Document missing windows, outages and seasonal or product changes. The fraction of minutes exceeding the percentile depends on the estimator, ties and sample. If every minute averages 25 requests/s, none exceeds 25. This statistic cannot bound one-second bursts.

Keep low, central and stress scenarios. Fit on earlier windows only. Backtest on later untouched windows against the same weekday and time from the previous week. Report absolute error, signed bias, missed peaks, interval coverage and drift by task. If the training period lacks the planned mix, use labeled scenarios and collect evidence before relying on a point estimate.

## Match the whole deployment

A scope binds the workload and revision, client path, service objectives, device and model identities, candidate topology, failure scenario, retry policy and source of the rate. Each phase has the expected live set for that scenario. Preserve the distinction between requested, allocated and observed hardware. For every candidate and failure placement, require the following observations.

| Phase | Test | Reject or mark incomplete when |
| --- | --- | --- |
| Normal | Replay scheduled arrivals at the intended rate, then bursts, with the declared distribution of lengths and cache states. | The generator falls behind, the queue grows persistently, or the effective fleet differs. |
| Transition | Lose one replica under load, including its in-flight work, routing delay, shared resource contention and retries. | A retry storm, hidden loss, stale publication or a missed recovery deadline violates the declared limits. |
| Degraded | Hold the remaining service under the same arrival profile. Drain, then restore and verify the service. | Latency, error, quality, unfinished age, recovery or backlog limits fail. |

Predeclare warmup, observation, recovery and drain windows, the error budget, percentile populations, queue-slope tolerance, maximum unfinished age and recovery deadline. Preserve all trials. Compute client percentiles from the applicable service observations. Averaging replica percentiles or scaling a single-replica run cannot replace a test of the actual configuration.

## Exact planning arithmetic

Use a positive reference rate `R` and observed whole-service rate bounds `L` in milli-requests per second. Growth `g` is nonnegative, reserve `r` lies in [0, 10000), both in basis points. The reserve is a fraction of observed capacity. For each required observation compare the following integer products without rounding.

```text
R × (10000 + g) ≤ L × (10000 − r)
```

First reconcile the preregistered attempt IDs and before/after live sets with the observed failure drill. A malformed scope or unit is invalid. With valid identities, any explicit unhealthy trial blocks selection even if its rate is missing. A known shortfall remains insufficient even if another bound is missing. In the absence of a known failure, missing observations make the result incomplete. A ledger that fails identity or membership reconciliation cannot supply a screen. The target must fit **all** retained observations across normal service, loss transition and degraded operation. The [Lean screen](../formal/SpecRuntime/Qualification/Screen.lean) checks this limited calculation. Its [host examples](../tests/check_qualification.py) include a transition-only failure and an adverse repeated trial. Rate provenance, valid scope keys, complete histories, clock integrity, native arithmetic overflow and future behavior remain external obligations.

| Synthetic case | Deployed | Degraded service | After 20% reserve | Demand from 25 req/s and +28% |
| --- | --- | --- | --- | --- |
| A | 3 replicas × 2 GPUs | 35 req/s | 28 req/s | 32 req/s exceeds this budget by 4 |
| B | 4 replicas × 2 GPUs | 46 req/s | 36.8 req/s | This phase has 4.8 req/s left |

These independent hypothetical rates cover only the degraded phase. B is worth testing. Both cases still lack real evidence. If B handles only 35 req/s during the transition, its degraded steady state cannot rescue it. If the one-second burst changes batching, even a lower offered load might fail. Qualify the exact target in a separate open-loop replay.

## Stop and reverse

Withdraw a recommendation on a material mix or version change, an untested failure mode, poor backtest coverage or a missed guardrail. Refit or use explicit stress scenarios and repeat the experiment. Keep the previous service until the operator verifies cutover and recovery. No result here changes a device or serving status.
