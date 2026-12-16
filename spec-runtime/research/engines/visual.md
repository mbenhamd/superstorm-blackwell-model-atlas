[Visual task](../../runtime/tasks/visual/README.md) · [Cross-engine review](task-systems.md) · [Qualification](../../bench/tasks.md) · [Profiles](../../bench/visual-profiles.csv)

# When can an image interrupt a video?

**Evidence review · 15 December 2026.** A long diffusion job can yield between complete numerical updates. Whether this helps an arriving request depends on the [time until a legal boundary](../../runtime/lib/policy/yield-budget.md), how many updates have already been submitted, which resources remain occupied and which placement is feasible afterward. Start by instrumenting an existing executor. A shared pause method on every engine would hide crucial differences.

## What the experiments actually measure

[GenServe v2, sections 6.1–6.4 and Tables 5–8](https://arxiv.org/html/2604.04335v2) evaluates SD3.5 Medium and Wan2.2 5B on one PCIe server with eight RTX PRO 6000 Blackwell cards. It synthesizes 100-request image and video traces. Its deadline formula scales each request’s offline latency. This supports an experiment within visual workloads. Extrapolating to our text or live speech service would change the experiment.

| Claim under review | Evidence and consequence |
| --- | --- |
| Overall gain up to 44% | Table 5, balanced, 24 requests per minute, scale 1, skewed sizes, shows 43% for shortest remaining time first and 62% for GenServe. That is 19 percentage points or about 44% relative. Uniform sizes give 71% and 79%. Figure 15 compares separate GPU partitions on another set of trials. Keep the denominators separate. |
| A solver cuts image wait from 4.6 to 0.2 seconds | Section 6.3 compares adding the solver **after** enabling preemption. Preemption alone improves overall deadline attainment from 20% to 39% while video falls from 20% to 10%. A pooled score can reward starvation. Report each class. |
| A video can be interrupted in under 1 ms | Table 7 gives 0.868 ms to **resume** at sequence parallel degree eight and a listed 781.15 ms base step. A job arriving just after launch could wait most of that step on a serialized lane. Table 6 separately reports solver maxima up to 1.9 ms. Time request arrival through first productive launch. |
| Save only 9.23 MB | The proposed BF16 volume is 9,676,800 bytes or 9.23 MiB. Table 8 gives **27.2 MB** in the authors’ units for a different 81-frame, 720p, degree-one state with FP32 latent and mask plus BF16 embeddings. The leader keeps it resident. Neither value budgets a different solver or a host migration. |
| Any group can cheaply grow to eight devices | The study pre-creates communication groups, retains state on the leader and reports changes on fewer than 0.4% of denoising steps. Challenge that assumption with a busy destination, sharded state and a missing member. Require an admissible fixed-group fallback. |

The paper's motivation supports testing head-of-line blocking. Treat the proposed 20× step ratio and fixed 3 s and 60 s targets as scenario inputs until calibrated. Do not infer a step latency ratio from a ratio of floating-point operation counts.

## What a credible baseline already offers

| Inspected source | Mechanism worth retaining | Test before replacing it |
| --- | --- | --- |
| [vLLM-Omni execution modes](https://github.com/vllm-project/vllm-omni/blob/7031b9cec7d223763fabc92d4cd7885263612533/docs/user_guide/diffusion/execution_modes.md#L72-L115) and [StepScheduler](https://github.com/vllm-project/vllm-omni/blob/7031b9cec7d223763fabc92d4cd7885263612533/vllm_omni/diffusion/sched/step_scheduler.py#L123-L174) | Step execution and experimental continuous batching already exist for specific pipelines, including Qwen-Image. Scheduling checks compatibility of initial and later phases. Missing per-request output can terminate that request. | Under one supported pipeline compare serial, request batch and step batch, then cancel one row. Record the resolved backend. Qwen-Image only tests the mechanism if the two target models lack support. |
| [SGLang diffusion admission](https://github.com/sgl-project/sglang/blob/c768541c5ee6416d2b78910661538c9c92ba4693/python/sglang/multimodal_gen/runtime/managers/dynamic_batch_admission.py#L215-L254) | Rules can constrain batch count and estimated cost by model, resolution, device capacity and offload. In this routine an unmatched request falls back to the configured count limit. | Compare tuned rules against actual peak accounting with equal input counts but unequal output counts or overlapping decoder storage. A failed comparison identifies a specific missing resource constraint. |
| [FastVideo denoising loop](https://github.com/hao-ai-lab/FastVideo/blob/4c41c999980f4597d768342d5be3dd7dcd5d25b9/fastvideo/pipelines/stages/denoising.py#L305-L326) and [update path](https://github.com/hao-ai-lab/FastVideo/blob/4c41c999980f4597d768342d5be3dd7dcd5d25b9/fastvideo/pipelines/stages/denoising.py#L484-L537) | The inspected forward call owns a loop over timesteps. A solver step can run in FP32, followed by a model-specific finish step. Optional trajectory recording retains latents. | First add a bounded return after the complete update in a controlled fork if the selected path needs it. Compare with the unmodified phase. This loop alone cannot establish that all FastVideo deployments are uninterruptible. |
| [xDiT sections 3–5, Fig. 18](https://arxiv.org/html/2411.01738v1) | Pipeline partitioning can reduce replicated parameters. Its eight-device Flux.1 example reports 32% and 36% of the sequence-parallel memory at 1024 and 2048 pixels. The study covers L40 and A100 systems. PipeFusion uses some previous-step context. | Those are backbone memory comparisons. Measure total live bytes, extra patch state and changes to generated output. Compare exact fixed sequence parallelism first. Reject an unqualified change in activation age. |
| [TridentServe sections 4–8](https://arxiv.org/html/2510.02838v1) | Model placement and per-request stage dispatch can be separated. Encoder, denoiser and decoder have different resource curves. | Reserve a decoder queue and compare same-rank execution against a remote decoder. Include handoff, queue, copy, peak overlap and failed requests. A whole-pipeline speedup cannot identify which boundary helped. |
| [TeaCache Table 1 and §4](https://arxiv.org/html/2411.19108v1) | The 4.41× result compares a cache policy with the full 150-step Open-Sora-Plan run at 65 frames and 512² on A800 hardware. The corresponding VBench score changes from 80.39 to 80.32. | Retain full evaluation as the reference. Recalibrate on a disjoint prompt set for each pipeline. Compare fewer solver evaluations at the same time budget. Check rapid motion, scene changes and stale features after resumption. |

These observations support three independent capabilities. A pipeline may expose an update boundary, admit compatible rows together, or support restoration under another placement. Require separate evidence for each. Avoid marketing a speed advantage based solely on a C++ host.

## A counterexample for the placement solver

[GenServe §4.4](https://arxiv.org/html/2604.04335v2#S4.SS4) presents a GPU budget recurrence with concrete, non-overlapping placements. A literal implementation retaining one winner per count can discard the future optimum. Consider two GPUs and two groups. Each group can be skipped. Suppose degree-one choices have the same unit of positive slack, giving the same secondary score under equation 7. A prior residency restriction allows B only on GPU 0 in this synthetic placement test.

| Choice | Occupied GPU | Recoverable jobs | Secondary utility |
| --- | --- | --- | --- |
| A1 | 0 | 1 | 1/2 |
| A2 | 1 | 1 | 1/2 |
| B1 | 0 | 1 | 1/2 |

After A, breaking the tie in favor of GPU 0 and retaining only A1 for count one makes B1 impossible, even though A2 plus B1 recovers two jobs. This challenges an implementation of the recurrence. The paper’s code would need an independent audit to establish an actual defect.

On a single eight-GPU node, enumerate all 256 occupancy masks as a small reference. For each group, emit a skip or one candidate disjoint from the current mask. Retain the best lexicographic score per resulting mask **only when** all later costs and legality depend solely on that mask and the group index. Under shared memory, paused owners, directed links or distinct decoder time windows, retain the extra state or validate small cases by exhaustive search. For example, A2 could occupy GPU 1 but pin its snapshot on GPU 0. B1 on GPU 0 may now exceed capacity even with a disjoint compute mask. Check both cases before using a shortcut.

## Experiment that can end the project early

Freeze the [two visual controls](../../bench/visual-profiles.csv) and [existing workload protections](../../bench/QUALIFICATION.md). For each vendor use the same total GPU allocation, prompt and seed pairs, output contract and arrival blocks. Compare in order.

1. Tune separate pools and a cheap whole-request dispatcher. Include idle time, startup and all failed attempts.
2. On eligible workers, add one outstanding denoising update per request, resident snapshots and fixed groups. Charge the lost overlap of shallower queues. Compare against the same workers without yielding.
3. Add deadline-based candidate selection. Challenge the count-only shortcut above. Record missed deadlines by class, deferred video age, time to boundary and residual prediction error.
4. Only then test group resizing or a separate VAE worker, one factor at a time. Include event waits, weight residency, layout transforms, graph preparation and failed handoffs.

Keep dedicated pools whenever the end-to-end gain disappears, another protected class loses its agreed service level, output comparisons fail or the incumbent extension matches the result within the predeclared uncertainty margin. A native component is justified only by a specific remaining gap. The [visual contract](../../runtime/tasks/visual/README.md) identifies two candidates that can be tested independently of a new scheduler.
