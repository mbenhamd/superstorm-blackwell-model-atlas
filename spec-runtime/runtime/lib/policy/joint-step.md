[Home](../../../README.md) · [Cost audit](../../../bench/evidence/sensitivity.md) · [Sampling](../../../research/frontier/verification.md) · [Finite policy checks](../../../tests/check_speculation_policy.py)

# Choose prefill and verification together

The sequential baseline selects a prefill allowance from a linear time budget, then varies draft depth. Both choices consume the same execution buckets, temporary state, output capacity and time. Consider their joint cost without moving device ownership into the policy.

## Two bounded counterexamples anyone can check

### 1 · Mixed prefill and draft coupling

Two active rows A and B have conditional probabilities 0.85 and 0.25 of accepting each successive proposal given all earlier accepts. Use these constants only for this fixture. Choose draft depths a and b from 0 to 3, and fresh prompt work p from 0, 2, 4 or 6 positions. Each decode row needs one mandatory position. Assume no stop or length limit. A verified row advances one token plus the accepted draft prefix.

- Expected decoded progress is the sum of 0.85ⁱ for i=0…a and 0.25ʲ for j=0…b.
- M = 2+a+b+p logical rows. Pad to the next multiple of four inclusive. This synthetic provider offers buckets 4, 8, 12 and 16 costing 4, 6, 9 and 13 time units. Add max(a,b) for sequential draft rounds. A real plan uses separate query, KV, routing and topology dimensions.
- Allow at most four tentative records, a duration no greater than ten units and at least two fresh positions because the oldest request exhausted its bypass allowance. Among eligible choices maximize expected decode progress divided by duration. Give larger p preference on ties.

Exactly 23 of the [64 rows](../../../bench/evidence/mixed-step.csv) qualify. These costs are invented to test a rule, with no conversion to milliseconds.

| Condition | Best (a, b, p) | Logical → padded | Time | Expected decode per unit |
| --- | --- | --- | ---: | ---: |
| Ignore the fresh obligation and set p=0 | (1, 1, 0) | 4 → 4 | 5 | 0.620000 |
| Require p≥2 | (0, 0, 2) | 4 → 4 | 4 | 0.500000 |
| Require p≥4 | (2, 0, 4) | 8 → 8 | 8 | 0.446563 |
| Require p≥6 | (0, 0, 6) | 8 → 8 | 6 | 0.333333 |

More mandatory prefill can make some drafting worthwhile again. With p=4, adding two proposals to A uses otherwise idle rows in bucket eight. With p=6, the next proposal forces bucket twelve. If the bucket-eight cost falls from 6 to 5, (3,1,2) reaches about 0.555 per unit, beating the former p≥2 winner. Reprofile before transferring a policy to a different target.

### 2 · Non-unimodal NFP buckets defeat greedy early stopping and `τ` maximization

Because real GPU kernels step across discrete Near-Free Parallelism (NFP) tiles, MoE padding quanta and static CUDA/HIP Graph buckets [F02](https://arxiv.org/abs/2605.30851), step throughput is not unimodal. The 16-row fixture [speculation-tradeoffs.csv](../../../bench/evidence/speculation-tradeoffs.csv) (`B=16`, buckets 16/32/64/128 costing 10/11/16/23 units, semi-AR draft cost `1.0 + 0.2K` for `K >= 1`, decaying per-position survival `(0.85, 0.80, 0.75, 0.60, 0.45, 0.30, 0.20)`) illustrates three distinct failures verified by [check_speculation_policy.py](../../../tests/check_speculation_policy.py):

- **Greedy unimodal early stopping** (DSpark §3.2 [F04](https://arxiv.org/abs/2607.05147)) halts at `K=1` (`0.151639` tok/unit) because crossing from bucket 32 to bucket 64 causes `K=2` to dip to `0.145402`, missing the bucket-filling global optimum at `K=3` (`0.172727`, `+13.91%`).
- **Maximizing mean accepted length (`τ`)** selects `K=7` (`τ=3.533` vs. `3.040`) and regresses step throughput by `19.47%` (`0.139105`) because it violates the complete-step payoff rule `τ_A/τ_B > λ_step,A/λ_step,B` [F03](https://arxiv.org/abs/2610.24993).
- **Acceptance collapse** (`(0.20, 0.15, 0.10, ...)`, modeling adversarial prompts or OOD drift [F18](https://arxiv.org/abs/2607.21804)) makes `K=0` (`0.100000`) strictly dominate every `K >= 1` (`0.098361` down to `0.048556`).

## Proposed runtime procedure

1. Start with a feasible ordinary decode plan (`K=0`), the oldest entitled fresh chunk and legal restore boundaries. If that cannot fit, use the [overload decision](deadlines.md). Never silently reset a fairness debt.
2. Enumerate the unpadded control, **all** neighboring measured NFP/graph-bucket edges within the active deadline (never relying on unimodal greedy stopping), a remainder chunk and bounded draft allocations. Evaluate candidates by complete-step throughput `τ / λ_step` under per-row decaying prefix survival. Keep a prefix for every selected row. For exact stochastic draws freeze draft source and width from strictly prior committed history (`F_{t-1}`-measurable) per the [selection law](../../../research/frontier/verification.md).
3. Intersect estimates with hard bounds. The reservation charges physical scratch, full tentative state, **draft-side KV and graph-pool slots**, real receipt counts and worst-case authorized output. Verify the group deadline using the measured critical path including outstanding restore and delivery. Predictions can rank candidates. They cannot grant storage.
4. Apply a **per-stream acceptance-collapse circuit breaker** strictly conditioned on prior committed rounds (`F_{t-1}`): if a stream's sliding-window realized acceptance falls below the current bucket's break-even floor (from ADSD attacks [F18](https://arxiv.org/abs/2607.21804) or multilingual/domain drift [F19](https://arxiv.org/abs/2510.02128) [F20](https://arxiv.org/abs/2605.30580)), shed that stream to `K=0` (or eligible zero-cost suffix/n-gram matching) with hysteresis cooldown and exclude it from updating shared calibration tables so healthy peers stay unaffected.
5. Compare the conservative predicted improvement against decision overhead and uncertainty. Use the fixed safe control on unseen shapes, during drift or when the gap is too small. Record why a winning candidate was excluded. Reprice stale choices at [reservation](../state/reservation.md).
6. Calibrate prefix survival from uncensored verification where possible. A pruned suffix reveals no acceptance label. Use controlled exploration on approved replay traces to detect policy-induced selection bias. Maintain distinct curves for grammar state, semantic block (such as AgentSpec tool vs. thought spans), language/workload and precision. Test position-wise hybrid routing between suffix/n-gram and neural drafters ([F01](https://arxiv.org/abs/2601.11580)) only with zero CPU-GPU sync and without running both drafters unconditionally.

## What could overturn this design?

Compare a fixed budget, independent prefill and draft decisions, greedy unimodal early stopping, a discrete bucket-edge joint selector, and exhaustive small-instance selection under the same plan library. Report useful output, session completion, fresh delays, visible gaps, decision microseconds, missed deadlines, lost KV slots and lost opportunity against the oracle. If simple bucket rounding matches the fitted model or additional search costs more than its savings, retain the simpler rule. Do not optimize the synthetic one-step ratio or raw `τ` as the company's objective.
