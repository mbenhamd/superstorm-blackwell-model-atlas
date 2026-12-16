[Home](../../README.md) · [Onboarding](../../models/onboarding.md) · [Release scorecard](../../bench/QUALIFICATION.md)

# Correctness is a two-provider contract

For every common feature run an independent small reference, the approved model implementation, B300 and MI355X on the same fixtures. Compare each provider to the reference first. A shared import error can make two devices agree on the wrong answer. Each advertised path needs positive, negative, fallback and restart cases. If only one device has an optimization, the other still needs a qualified path for the claimed semantics.

## Required observations

| Layer | Paired controls | Failure evidence |
| --- | --- | --- |
| Input and weights | Byte-exact rendering, token IDs, positions, EOS, tool schema, decoded scales and inverse tensor maps | Unexpected key, swapped head, truncated context or wrong shard origin |
| Operations | Dense high-precision reference on tiny shapes, irregular extents, page edges, partial tiles, empty rows and extreme logits | Wrong mask origin, alias, invalid nonfinite, saturation error or effects on padding |
| Persistent state | One pass versus every legal chunk split. Fresh, warm, repaired, restored, forked and rolled back. | Wrong state at the first differing layer or reuse beyond a shared boundary |
| Execution | Eager versus graph, permuted batches, one and several ranks, forced provider refusal, empty participants | Changed logical order, wrong combine weights, lost consumer or stale pointer binding |
| Sampling | Teacher forcing before divergence, clear-margin greedy, ties, grammar, filtering, speculative rejection and bonus token | Biased distribution, skipped RNG range, stale grammar or wrong terminal ID |
| Session | Complete code task, real tool responses, streamed deltas, split UTF-8, edit and restart | Malformed call, invalid stop, missing usage when required, double delivery or lost cancellation |

## Derive a tolerance, then freeze it

For each operation, dtype, accumulation and length regime, compare candidate x to a trusted value y with **|x−y| ≤ a + r|y|**. Choose a and r from documented numerical reasoning and an independent calibration set. Freeze them before the held-out comparison. Report worst offending coordinate, maximum, error quantiles, signed bias, norm and count outside tolerance. For near-zero reference use the absolute term. Declare any legitimate masked infinity explicitly. Unexpected NaN or infinity fails. Compile the checker under strict floating-point semantics.

For finite logits with a uniform elementwise error bound ε, a reference top-two gap strictly greater than 2ε guarantees the winning ID is unchanged. For example, 0.008 exceeds twice 0.003. A 0.004 gap does not. Diagnose ties with the declared ordering and the earlier activations. Do not waive unexplained mismatches. Router top-k has the same boundary issue at ranks k and k+1, and contribution weights need their own comparison.

For stochastic decoding enumerate small exact distributions, then test held-out seeds using a predeclared discrepancy and simultaneous uncertainty bound. Separate same-algorithm replay from distributional equivalence. A single shared seed across different sampling algorithms need not generate the same transcript. Check long branching histories for cumulative drift.

## Evidence required for a changed precision

First verify the exact byte interpretation against the approved quantized reference. Then separately evaluate loss versus the approved quality baseline using paired complete tasks, an agreed noninferiority margin and a lower confidence bound. A negative decision at either stage blocks speed claims for that mode. Keep BF16, FP8, NVFP4, MXFP4 and compressed state as distinct modes whenever semantics differ. No universal model-score tolerance is assumed.
