[Home](../README.md) · [Inputs](../architecture/requirements.md) · [Correctness](../tests/conformance/dual-device.md) · [Study design](statistics.md)

# Four P0 outcomes and two independent scorecards

The [fleet study](fleet.md) and [initial register](../models/fleet/checkpoints.csv) apply these rules to all 23 named artifacts.

The [company study](company-study.md) describes how to calibrate, screen and confirm these comparisons without committing to the proposed full grid in advance.

Evaluate the same feature contract on both devices from the start. Qualify speed separately for each vendor, model revision, precision, topology and service class. Publish failure, unsupported, unmeasured and inconclusive separately. None of the following improvement thresholds is an achieved result or a confirmed business target.

| P0 | Primary comparison | Proposed success criterion carried from RFC 001 | B300 | MI355X |
| --- | --- | --- | --- | --- |
| A · Long coding sessions | Complete qualifying 19-turn sessions per allocated GPU-hour | ≥20% improvement. Returning p95 TTFT down 20% and replay down 30% are diagnostics. Protect fresh traffic. | Open | Open |
| B · Predictable mixed load | Highest stable offered load at the same declared mix | ≥10% improvement. At matched load, proposed fresh p95 queue regression ceiling 5%. | Open | Open |
| C · Distributed MoE | Committed useful output tokens per wall second for an eight-GPU group | ≥10% improvement at fixed quality, reliability and class limits. | Open | Open |
| D · Model onboarding | Active effort and elapsed time until both devices pass | A compatible held-out revision within two engineering days, with zero scheduler edits. Compare against incumbent effort. | Open | Open |

D closes only when both receipts exist. Record actual hours and define a working day before timing. A faster B300 result cannot compensate for a missing MI355X receipt. A, B and C each compare against the strongest preselected eligible tuned control for that cell. Do not collapse failures into a weighted average.

## Freeze the service contract

- Carry forward both reported [thresholds](../architecture/requirements.md). Reconcile the [prefill numerator](../runtime/adapters/metrics/prefill.md), latency population, TTFT and error budget before pass or fail. If unresolved, publish the raw alternatives and mark certification open.
- Start at the scheduled arrival. Report dispatch lag, queue, first visible output, tool completion, chunk gaps, token intervals where measurable, completion and allocated drain. Never infer token gaps by uniformly spreading a burst without labeling that estimate.
- Define qualification on the offered cohort. A session must finish all required turns correctly before the declared deadlines and satisfy the frozen service rules. Retain all errors, timeouts, missing terminals, dropped arrivals and incomplete programs. Separate safety-mandated refusals from unexpected failures without deleting them.
- Charge wall time for the whole occupied measurement and drain interval. For varying allocation sum GPU-seconds across time, **including any dedicated draft, companion or auxiliary verifier accelerators** so asynchronous or multi-model speculation is normalized per allocated GPU-hour. Divide successful sessions by GPU-seconds/3,600. For C use committed task-relevant generated positions in successful qualifying work, counted once at the owner. Exclude padding, replay, drafts, repeated rank counts and discarded branches. Also publish raw output, task success and output length to catch verbosity gains.

## Workload, capacity and speculation parity

Run `unique-prompts`, `chatbot-multiturn`, `agentic-code` and `agentic-code-long`. Stratify cold versus warmed state. Match context distributions within validated limits. Exercise 1, 2, 4 and 8 GPU configurations where the artifact fits. Keep topology changes as explicit cells. Hold independent fresh-background arrivals fixed when perturbing agent behavior.

1. Sweep closed-loop concurrency 1, 2, 4, 8, 16, 32, 64 and 128 where feasible. Refine near the capacity boundary. Evaluate cold start separately. Fix central steady-state and drain windows in advance.
2. Define Cmax as the highest confirmed passing concurrency in a qualified stable region. Investigate holes caused by shape switches. Independently test the site's 0.8 margin at floor(0.8 × Cmax) when positive. A result below one requires a capacity decision. Do not extrapolate a passing point.
3. Recheck with scheduled open-loop arrivals, bursts and delayed tool returns. The server must sustain completion without accumulating hidden debt in queues, unfinished work, outstanding leases or deferred cleanup. Freeze tolerated slope, maximum unfinished age and recovery time in advance. Measure the load generator's own delay and reject a generator-limited run.
4. For B use offered requests per second, independent of the concurrency sweep. Report the highest confirmed stable passing load and the nearest tested failure. Do not infer the curve from a single peak.
5. For any speculative profile enforce two-stage controlled parity [F03](https://arxiv.org/abs/2610.24993) (released checkpoints remeasured inside the identical serving engine, plus shared-data parity whenever drafters are compared algorithmically), verify complete-step payoff `τ_A/τ_B > λ_step,A/λ_step,B`, report empirical Near-Free Parallelism (`N_max(ε)`) [F02](https://arxiv.org/abs/2605.30851) and net concurrent KV batch-slot loss, and gate enablement on dollars/GPU-hours per million qualifying output tokens and class tail latency (disable speculation on pools that fail to clear the predeclared net margin). Include an adversarial acceptance-collapse probe (`ADSD` [F18](https://arxiv.org/abs/2607.21804)) and non-English / low-resource latency slices ([F19](https://arxiv.org/abs/2510.02128), [F20](https://arxiv.org/abs/2605.30580)) so gains on English or code cannot conceal hidden tail regressions.

Use the [session factorial](agent-study.md), [MoE controls](moe-study.md), [onboarding classification](../models/onboarding.md) and [attempt ledger and statistical decision rule](statistics.md).

## Distinguish the three decisions

The installed concurrency ladder is a screen. Reconcile its observed thresholds, failure counters and sample populations under the [benchmark procedure](../rfc/0002-benchmark-admission.md). The 0.8 concurrency check above is a separate experiment from reserving a fraction of an offered rate. Do not silently apply both factors to one result.

The [deployment screen](../specifications/service-capacity.md) uses whole-service rate bounds for a specific topology and failure scenario. Even a passing screen requires a target-load replay. Only a separate operational review can authorize rollout.
