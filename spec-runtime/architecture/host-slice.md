[Home](../README.md) · [Full target graph](modules.csv) · [Source layout](skeleton.md) · [Device trial](../bench/attention-merge.md)

# From paper to C++23 with a bounded change

The standalone [retention comparison](../tests/conformance/changes/retention/README.md) adds an independent test of the state and policy boundary. Its menu contains IDs and positions, with no pointer or provider dependency. It is separate from the linked worker slice below.

**Question.** Can we change how much work a step accepts without editing attention code? Can we then change the calculation without editing the scheduling rule? The [driver](../tests/conformance/changes/pipeline.py) compiles both substitutions under [the test tree](../tests/conformance/changes/skeleton/tools/inspect/main.cpp). It checks 12 cases in all four pairings. No server, trained model, device or clock participates.

```sh
python3 -B tests/conformance/changes/pipeline.py --details
python3 -B tests/conformance/changes/pipeline.py --sanitizers
```

## Trace one step

Request A needs its next token. B starts a 192-token prompt. Each trial models one step. The CPU runs A and then B from position zero. It never resumes B from a previous step. A scalar causal example makes every answer independently computable. Paths below are relative to the test skeleton.

| When | Who decides | Record leaving the stage | Shortest rejection |
| --- | --- | --- | --- |
| Preparation | [Inspector](../tests/conformance/changes/skeleton/tools/inspect/main.cpp) calls [prepare](../tests/conformance/changes/skeleton/lib/plan/rewrite/regions.cpp) through [regions.hpp](../tests/conformance/changes/skeleton/lib/plan/rewrite/regions.hpp). | [ModelSpec](../tests/conformance/changes/skeleton/lib/schema/ops/attention.hpp) selects revision 1, width 1 and a causal mask. The [ExecutionPlan](../tests/conformance/changes/skeleton/lib/schema/layout/execution.hpp) identifies a capacity of 192 by key 1192. | Flip the mask. No plan is emitted. |
| Each step | The [command](../tests/conformance/changes/skeleton/apps/serve/main.cpp) passes a [request](../tests/conformance/changes/skeleton/lib/schema/work/step.hpp) to the [owner](../tests/conformance/changes/skeleton/lib/replica/owner.cpp) via [owner.hpp](../tests/conformance/changes/skeleton/lib/replica/owner.hpp). | The owner filters costs, capacity and pending rows. A [policy](../tests/conformance/changes/skeleton/lib/policy/choice.hpp) chooses one offer. The owner checks membership before emitting `StepPlan{1192, 7, 192, 128}`. | If even decode alone misses the budget, emit no step. |
| Before the synchronous call | [bind](../tests/conformance/changes/skeleton/lib/rank/bind.cpp) checks the expected [binding](../tests/conformance/changes/skeleton/lib/rank/bind.hpp). The [CPU driver](../tests/conformance/changes/skeleton/tests/cpu/main.cpp) invokes checked [attention](../tests/conformance/changes/attention/attention.cpp). | One value for A and 128 causal rows for B. | Send epoch 6 instead of 7 or substitute 192 for the authorized 128. No result may be printed. |

The [trace format](../tests/conformance/changes/skeleton/lib/schema/layout/trace.hpp) consumes integer arguments by value. The harness independently supplies the expected step and the actual proposal. Its three plan keys are small table indices. This comparison checks copied fields under a trusted harness. It provides no authentication, one-shot permission, real transport, live reservation or asynchronous reuse proof. See the [actual issue protocol](../runtime/lib/replica/issue-protocol.md).

## Change 1. How much of B fits?

[SLOWeave](https://arxiv.org/abs/2609.07883) searches a monotone duration model for the largest chunk before the earliest decode deadline. [VelServe](https://arxiv.org/abs/2611.18392) estimates headroom from observed slow iterations. Here the deadline and safety margin are fixed **inputs**. We enumerate a small finite set instead of fitting a predictor. These are isolated ideas from the papers.

| B tokens added | 0 | 64 | 128 | 192 |
| --- | ---: | ---: | ---: | ---: |
| Assumed cost of the whole step, ms | 2 | 4 | 7 | 10 |
| Eligible with 9 ms left and 1 ms reserved | Yes | Yes | Yes | No |

Link [fixed.cpp](../tests/conformance/changes/skeleton/lib/policy/fixed.cpp) for at most 64 here, or [deadlines.cpp](../tests/conformance/changes/skeleton/lib/policy/deadlines.cpp) for the largest eligible chunk, 128. With a 3 ms reserve only 64 fit alongside A. A missing cost excludes the shape. Decode alone must be feasible even if a mixed shape would fit. The driver checks this conservative fallback rule with 90 μs available, 91 μs for decode alone and 20 μs for mixed execution. A short tail below 64 has a separate price.

**Counterexample.** Supply 2, 4, 9 and 7 ms with the same 8 ms budget. Stopping at the first rejection would miss 192. The scan selects it. This input deliberately violates the monotonicity assumption. It says nothing about the frequency of such inversions on a GPU.

### Where to run the same intervention upstream

| Fixed source snapshot | Existing decision | Smallest experiment to try |
| --- | --- | --- |
| vLLM 0.35.0 | [Scheduler.schedule](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L796-L811) can raise the per-request threshold to a fair budget share. Both [running](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L846-L865) and [waiting](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L1406-L1421) paths cap work. | Compute the same additional deadline limit for eligible prefill rows on both paths. Preserve decode, alignment, memory and draft accounting. Explicitly defer zero-sized prefill before any positive-size assertion. |
| SGLang 1.0.0 | [DynamicChunkSizer](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/scheduler_components/dynamic_chunk_sizer.py#L37-L54) uses a profiled model in [eligible pipeline configurations](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/scheduler.py#L1469-L1487). The [scheduler](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/scheduler.py#L4646-L4672) passes a chunk size to [PrefillAdder](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/schedule_policy.py#L2110-L2134). | Apply the additional cap in the appropriate budget units. Preserve mixed decode charges, replay, page alignment and state slots. Check new and continued prompts separately with and without dynamic sizing. |
| Sillage CPU slice | `owner.cpp` exposes only eligible offers. `choose` sees tokens and cost. | Relink one object, check the unchanged owner and replay the same cases. No implementation effort or speed advantage follows from this smaller example. |

Run tuned existing configurations first. Then compare each extension on the same recorded inputs, using the [controlled study](../bench/change-cost.md). The upstream edits above are proposed experiments. No upstream source has been patched.

## Change 2. How is attention reduced?

[FlashInfer's cascade method](https://flashinfer.ai/2024/02/02/cascade-inference.html) combines partial softmax states. The [reference](../tests/conformance/changes/attention/dense.cpp) stores visible scores. The [alternative](../tests/conformance/changes/attention/divided.cpp) combines a maximum, a weight sum and a weighted numerator. Before adding two states, rescale both numerators and both weight sums to the larger maximum. The [public input](../tests/conformance/changes/attention/attention.hpp) stays the same.

For A the raw weights are 1, 1, 6 and the values 2, 6, 12. The two partitions have means 4 and 12 with weights 2 and 6. The result is `(2 × 4 + 6 × 12) / 8 = 10`. Averaging the means returns 8. B has equal scores, so every causal row is a running arithmetic mean. All four links must match these independent calculations to absolute tolerance `2e-11` on the listed cases.

**Why a shared error can escape.** The two reductions call the same score routine. In a separate [analytic regression](../tests/conformance/changes/attention/tests.cpp) the terms `2^20, 5e-11, −2^20` sum to `5e-11`. Naive double addition returns zero. With values ±64, the expected result is `64 tanh(5e-11 / (2√3))`. The host helper now compensates the dot product. The example requires no extra precision from `long double` and makes no universal accuracy claim.

## Why these boundaries matter

| New information from a paper | First thing to change | What forces a larger revision |
| --- | --- | --- |
| Different ordering of already valid offers | Policy object. Replay identical offers. | New predictor inputs or an additional resource require changes to the measured profile and owner. |
| Faster reduction with the same visible rows | Candidate implementation behind the checked operation. Replay the independent oracle. | New scratch space, layouts or effects require another execution plan and fresh resource checks. |
| New visibility mask or recurrent state | Reader, mathematical reference and state contract. | Regenerate incompatible plans and restart identities. An old cached prefix cannot acquire new semantics. |
| A persistent device program, as in [MPK](https://www.usenix.org/conference/osdi26/presentation/cheng) | Isolate one region in a qualified backend. Compare ordinary launches, a graph, fusion and persistence separately. | Recheck synchronization, scratch, preemption, progress and completion on each device. Use the existing implementation on unsupported shapes. |

**Build boundary.** The driver checks direct quoted includes and the compiler's local dependency list against [the manifest](modules.csv). A forced include of the numerical schema into the policy must fail this check. `tests/cpu` is a harness with explicit access to layout, rank and the reference. The sibling `attention` directory is the test reference. Neither is a production target. A header test cannot detect all semantic coupling. The five binaries share the unmodified objects listed by `--details`.

**Lifetime.** Command arguments are parsed before return. Keys, values and output vectors stay with the caller through each synchronous evaluation. Ranges, spans and callbacks never cross a thread or device boundary. The harness buffers all rows before publishing a result, and a rejected step has no side effect on model state. There is no physical KV allocation in this experiment.

**Before deployment.** Compare useful work per allocated GPU-hour at the same answer quality and client deadlines. Count missed and dropped work. Keep [Conduit and direct service observations](../runtime/adapters/routing/compatibility.md) separate. Require [device evidence](../bench/attention-merge.md) for each backend. If the extension meets the target with less ownership, retain it.
