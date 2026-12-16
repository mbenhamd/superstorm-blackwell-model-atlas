[Home](../../README.md) · [Scheduling sensitivity](../../runtime/lib/policy/yield-budget.md) · [Integer cases](yields.csv) · [Review decisions](../../tests/conformance/failures.md)

# Evidence from finite checks

## Mixed workload checks

The [mixed workload study](../../runtime/lib/policy/mixed-work.md) covers 3,780 synthetic cases in [35 summary rows](mixed-tasks.csv) and a second [arrival uncertainty check](arrival-window.csv) across 756 families. The [speech CTC comparison](../../runtime/tasks/speech/README.md) and [C++ interface check](../../runtime/engineering/cpp/task-boundary.md) identify a reusable operation. The [OCR geometry](../../runtime/tasks/ocr/README.md), [media intervals](../../runtime/tasks/multimodal/README.md), [retrieval ordering](../../runtime/tasks/embedding/README.md) and [generation boundaries](../../runtime/tasks/generation/README.md) retain independent tests for each task. The [module graph](../../architecture/skeleton.md) describes the checked import constraints.

## State, scheduling and issue checks

| Question and method | Reproduced scope | What the case cannot establish |
| --- | --- | --- |
| [Restart intersection](../../runtime/lib/state/restart-sets.md) | 20,480 states, including 4,206 invalid one-pass choices. Check with literal sets or bit masks. | Production reuse frequency or the cheapest restart |
| [Row encoding](../../runtime/lib/rank/persistent-rows.md) · [CSV](row-traffic.csv) | 504 settings, 240 favor delta on non-reset steps under the stated costs | Time, bus bandwidth or contention |
| [Rank offers](../../runtime/collectives/group-step.md) · [CSV](rank-modes.csv) | 65,536 assignments, 258 unanimous local decisions | How frequently a fleet will disagree |
| [Reuse timing](../../tests/conformance/issue-orders.md) · [CSV](issue-orders.csv) | 1,280 collective orders within the 2,112 local-completion orders. Check by enumerating eligible next events or filtering permutations after authorization. | Crashes, lost receipts or distributed liveness |
| [Sparse membership](../../runtime/lib/schema/regions.md) · [CSV](group-visibility.csv) | 20 score and length combinations, four address cases each | Numerical agreement of the learned model |
| [Decode](../../runtime/lib/replica/decode-contract.md) | 225 fixed-prefix probability pairs and 1,296 masked reduction cases | Adaptive stopping, actual draft quality or achieved throughput |
| [Adaptive speculation policy](../../runtime/lib/policy/joint-step.md) · [CSV](speculation-tradeoffs.csv) · [Checker](../../tests/check_speculation_policy.py) · [C++23 fixture](../../tests/conformance/speculation_contracts.cpp) | 16 NFP/bucket rows, 1,125 `F_{t-1}` history-gate vs. 150 token-filtered pairs (107 biased), ADSD circuit breaker, `Qwen3.8-27B` draft-KV slot ledger, quantization compression, equal-GPU normalization, ragged-batch offsets and C++23 ownership/refund controls | Measured B300/MI355X step latencies, kernel NFP tiles or trained drafter acceptance |
| [Dependencies](../../architecture/skeleton.md) · [CSV](../../architecture/modules.csv) | 49 base and 54 expanded targets. Reject 22 illegal imports and eight equal-size substitutions. | Actual compiler or linker dependencies |
| [C++ permit](../../runtime/engineering/cpp/permit.md) | One accepted translation unit and six deliberate compilation failures | Device safety or runtime uniqueness |

## Allocation and lifetime controls

The [quantitative audit](sensitivity.md) adds 160 baseline calculations across its first three tables plus the `Qwen3.8-27B` draft-KV slot table and the 16-row NFP/ADSD trade-off table. This page preserves the original 985-case checks.

These tables are exact enumerations under small stated assumptions. They are included so a reviewer can challenge the proposed invariant without a GPU. Counts in these tables are not incident rates.

## Allocation

In [resource-orders.csv](resource-orders.csv) each row is one labeled state. The first eight columns give two current holdings and two remaining maximum needs per resource across requests A and B. For each pool j, free capacity equals 2 − held(A,j) − held(B,j). Exclude negative free capacity and any single request whose holdings plus need exceed two.

For each eligible state, `local_ok` means that, in each pool, at least one request can obtain its remaining need. The identity can differ by pool. `joint_ok` means one request satisfies both coordinates at once. Finishing that request releases all its current holdings and enables the other under the per-request bound.

To reproduce the table, take all eight fields independently from 0, 1 and 2, apply the exclusions, derive the two free fields and compare both predicates. There should be 961 unique tuples, 900 locally accepted and 850 jointly accepted. Filter local=1 and joint=0 for the 50 counterexamples. Interpret this result under the [restricted progress model](../../runtime/lib/state/feasibility.md).

## Retirement

The [expanded order table](memory-orders.csv) adds an independent host callback and replay binding, then tests a known transfer-before-compute dependency. Reproduce the baseline and extended models with the [host check](../../tests/conformance/memory.md). Count each scenario separately because their sets of legal orders overlap.

In [last-use.csv](last-use.csv) each order permutes X for cancellation, G for final compute read, D for final DMA read and P for final peer read. Positions are one-based. The naive release position is the later of X and G. The unprotected users are D or P following that position. The joined rule always uses position four. Exactly 12 of 24 orders leave a reader behind under the naive rule. No joined order does in this model.

The [complete lifetime argument](../../runtime/lib/state/last-use.md) also requires revoking any future replay use. These tables omit pending writers, cache holds, duplicate delivery, unknown hardware state and host language ordering. Use [the integrated restart test](../../tests/conformance/cancel-restart.md) for a wider set of cases.
