[Home](../README.md) · [Source skeleton](skeleton.md) · [Host evidence](../tests/conformance/extensions.md) · [Roadmap](../ROADMAP.md)

# Which parts of a unified runtime should we own?

**Design decision, 15 December 2026.** Own the contracts for correct inputs, legal progress, resource accounting and one public outcome. Bind the fastest qualified executor for each job. Keep a C++23 host, an offline inspector and supervised vendor-specific ranks as the reference design. Let a specialist serve a whole operation if it can meet the same contract. The first reason to replace it should be a reproducible failure, measured exposed delay or excessive integration work on another model.

Three questions govern an action. Which work may be combined? Which state must survive the next decision? Who can still read each allocation? Apply the [task binding rules](routes.md) before authorization.

## Execution policy

| Decision | Why | What would change it |
| --- | --- | --- |
| **Require evidence that every required input reached the bound head.** | The [E04 helper](../research/engines/specialist-review.md) can fall back to text after a media failure. Valid shape and norm cannot identify that substitution. | A fused path may elide internal records only if an equivalent, independently tested projection survives per item. |
| **Price aliases, copies and recomputation per edge.** | A small crop can pin an entire decoder surface. Copying can release the source sooner. Retirement depends on the chosen representation. | Prefer sharing where the [measured lifetime and pressure](../runtime/lib/flow/handoff.md) beat all equivalent routes. |
| **Authorize a particular legal cut.** | A transcript can have revision debt. A denoiser may need prior solver outputs. A graph may cover the next cut. | Permit new cuts only after comparing resumed state, terminal output, residual wait and resource progress with uninterrupted execution. |
| **Keep one coordinator per replica and a process per rank initially.** | The [CPU study](../bench/process-topology.md) motivates measuring dispatch skew and queue waits. Placement and admission can change both without enlarging the failure domain. | Try threads within a replica after a controlled transport comparison. Include failure isolation and restart cost. |
| **Keep explicit pages and independent fixed-state pools.** | The [fork calculation](../research/engines/vmm.md) exposes both internal fragmentation and private tail traffic. Long unique prefill is a better first VMM test than a deep prefix hit. | Select by qualified region and layout, with actual mapping cost, bytes, valid restart depth and fallback. |
| **Plan separate image and video generation services.** | Qwen-Image and MiniMax H3 require separate output and resource contracts. Neither is required by the 23 checkpoints. | Promote a [visual profile](../runtime/tasks/visual/README.md) only after independent demand, quality, availability and two-device correctness evidence. |

## One traceable transition per action

Keep the existing [record owners](../runtime/lib/schema/task-contracts.md). Give each prepared action a finite set of alternatives. Policy sees the projected resource and time data. Only the task interprets what was consumed and whether another action is required. A policy cannot grant a new degree of parallelism just because an idle GPU appeared.

| Proposed field | Binding on the execution path | First rejecting case |
| --- | --- | --- |
| `engine_kind` | `TaskSpec` names the required effect. `ExecutionPlan` binds it to a region or external operation and versioned capability proof. | A Whisper encoder and embedding encoder agree on hidden dimension and differ in visibility. |
| `completed_steps_or_tokens` | Typed progress in the task state, including consumed input, committed output and revision or solver position. Expose bounded work separately. | A transducer emits a symbol without consuming another frame. An OCR page contains no text. |
| `remaining_steps_or_tokens` | Exact, upper bound and forecast remain distinct. Indicate the source and uncertainty of the cost. | A fixed denoise count still has a mandatory decoder. Predicted EOS never waives output capacity. |
| `deadline` and `qos` | Public outcome and deadline at intake, concrete remaining budget for the next visible event, oldest ready time and all outstanding service. | A partial transcript is timely while finalization is overdue. A process-local steady clock cannot be exchanged as a portable timestamp without a clock contract. |
| `persistent_state` | Role-indexed versions under separate leases, producer proof and verified ranges. `StepPlan` binds the actual group and slot generations. | One latent matches two different solver histories. A cropped alias has no independent backing to release. |
| `preemptible` and `max_sp` | Qualified cut, permitted residency and restore variants, real rank sets, placement and transfer schedule. Absence of proof leaves the action indivisible. | A graph contains four updates. A solver needs GPU 0 for two nominally compatible assignments. |
| `stream_chunks` | Bounded piece IDs, ordered intervals, end and gap rules, immutable delivery generation, output credits and last-use receipts. | A duplicate byte range would complete an otherwise incomplete page. |

### What one action looks like under load

A page request wants an embedding from a page image, while another request needs OCR. Assume an approved same-scope reuse policy. The processor decodes once into surface S. A retrieval consumer needs its own crop and resize. OCR needs two line crops after a layout pass. Charge S until each direct reader is finished or the required crop has been materialized in a separately charged destination. Preserve both inverse maps. Never reuse a hidden activation by matching tensor width.

```mermaid
flowchart TD
    R["Two admitted requests"] --> P["Decode and verify occurrences"]
    P --> L["Layout and seal line IDs"]
    P --> E["Bind retrieval crop"]
    E --> V["Verify head and vector"]
    L --> C["Copy two crops"]
    C --> O["Recognize and order lines"]
    V --> A["Retrieval owner resolves"]
    O --> B["Document owner resolves"]
    E --> S["Close and retire surface reads"]
    C --> S
    L --> S
    P --> S
```

Assume E's crop is a direct read through inference. A cancellation after its grant can suppress the vector while OCR continues. Surface S cannot return until the direct reader and all other uses have ended. If E instead copies the crop, its destination has a separate retirement clock. A later host response need not retain the surface. The [90-order experiment](../runtime/lib/flow/handoff.md) shows precisely where a copy rule applied to an alias can corrupt the next job.

## What to build versus what to compare

1. **Smallest next engineering change.** Extend the E01 acceptance test with an E04 media failure and an O01 co-reader, using existing workers, a bounded adapter and the same parent records. Keep G01–03 running in parallel. Compare correct ordered results, bytes retained after cancellation, and extra work on the next checkpoint. Avoid installing a new storage stack or network gateway for this proof.
2. **Measure exposed waits on the existing service.** Run the [process study](../bench/process-topology.md), a [staged versus direct load](../runtime/lib/artifact/transfer-paths.md) and the [fork test](../runtime/lib/state/mapping.md) independently. Carry identical inputs, model distributions, output and arrival measures across both paths. Preserve installed and best eligible competitor results separately.
3. **Implement one justified native region at a time.** Use the [provider boundary](../runtime/providers/binary-contract.md) when independently compiled. A rank-local library call can remain private. Compare a qualified library, the smallest change to the incumbent and a new kernel on identical numerical obligations. Document when the incumbent wins.
4. **Only then experiment with shared device placement.** Evaluate a [whole-step guard](../runtime/lib/policy/yield-budget.md) before an optimizer. Test at boundaries and between clock bins. A violated protected SLO returns the affected profile to dedicated placement.

The [host checks](../tests/conformance/extensions.md) exercise bounded examples. No measurement here establishes a production win.
