# Reconcile prefill with visible progress

Treat the reported 1,300 and 2,600 tokens/s thresholds as unresolved until the platform identifies the existing numerator and clock. A warm prompt can report a large logical rate with little new compute. Summing per-request durations can also count the same batched interval many times.

## Three counters for a controlled replay

For each request, classify every prompt position once at first materialization. Count exact positions adopted without computation, matching positions that require replay and newly computed suffix positions. Keep failed attempts, repeated preemptions and group-specific repair work in separate counters. One repaired layer does not cost one full-model token. Aggregate once per replica, never once per tensor-parallel rank.

Consider two simultaneous requests of 4,096 positions each. One adopts 3,072 positions. The other starts cold. Both finish prefill over the same two-second isolated interval, with no replay or retries.

| Calculation | Result |
| --- | --- |
| Logical prompt positions per wall second | 8,192 divided by 2 gives 4,096. |
| Newly computed positions per wall second | 5,120 divided by 2 gives 2,560. |
| Incorrectly sum both request durations | Dividing 5,120 by 4 gives 1,280. |

The same observation appears to pass both thresholds, only the lower threshold or neither. Validate the installed exporter with this fixture. vLLM 0.35.0 documents separate new-KV and prefill-time histograms. They do not by themselves identify concurrent overlap. During mixed traffic, report wall-time contribution and isolated operator cost separately. [P14](https://docs.vllm.ai/en/v0.35.0/usage/metrics/)

## Preserve missing measurements

GuideLLM reports zero cached tokens as a measured miss and excludes absent cache counts from hit-rate statistics. Log coverage and both per-request and position-weighted ratios. Missing usage can cause token goodput to fall back to streaming iterations. Require independent authoritative counts before comparing multi-token bursts. [P15](https://vllm-project.github.io/guidellm/stable/guides/metrics/)

GuideLLM's documented `tpot_ms` SLO evaluates ITL excluding the first token. A single-token response is unevaluable under that rule. Preserve raw completion and stall times. Four tokens delivered together after a 70 ms pause can hide the pause in an average. Report the visible gap separately and freeze the exact class-level p95 definition before judging 19 or 26 ms. Only 26 ms is explicitly identified as p95 in the supplied table. [P16](https://vllm-project.github.io/guidellm/stable/guides/service_level_objectives/)

## Comparing different eligibility rules

The [accounting contract](../http/cache-policy.md) distinguishes the offered cohort from each engine’s eligible subset. Capture first materialization once, preserve evidence of known non-adoption and show missing counter coverage. The [executable rate reversal](../../../tests/check_cache_policy.py) compares 400,000 and 350,000 adopted positions across equal million-position workloads.

## Explain an individual replay

The [attempt schema](../../../rfc/0005-restart-traces.md) distinguishes a compatible history, its legal cap, the best captured alternative, remaining global and local choices, and the actual skipped forward. Compare the observed first-pass counter with the depth selected at the same revision. Report a remote advantage separately from total replay. Use the [standalone reader](../../../tests/check_restart_trace.py) on complete records only, then reconcile them against the full [trial cohort](../../../bench/restore-study.md).
