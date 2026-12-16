[Home](README.md) · [Index](INDEX.md) · [Review decisions](tests/conformance/failures.md)

# Work packages and decision points

## First decision for Sillage

For the [local cache experiment](bench/restore-study.md), start by identifying where usable history disappears. The [finite comparison](specifications/retention.md) can test a withdrawal on the waiting set. Only after charging that search and confirming client-visible results should the team consider tiers or routing.

Start with two independent controls. Use G02 for text on one exact export of GLM-5.3-Flash if both incumbent engines support it. Use a specialist for E01 to challenge the assumption that every service consumes a token stream. Defer a three-engine comparison when there is no shared artifact. An unsupported profile is a finding, never a zero throughput score.

1. Reproduce the [existing benchmark](rfc/0002-benchmark-admission.md) against each compatible control. Freeze an input, an expected response and a negative case. Verify a complete client response with and without the gateway.
2. Instrument both controls and try a [single extension](bench/engine-controls.md) first. If a separate worker is still justified, build the [smallest worker slice](architecture/skeleton.md). Use one request owner, one issued step at a time and a correct eager path. A single-device pilot supplies feedback only. Require B300 and MI355X correctness before sharing a release.
3. Test one change at a time against the strongest preselected control. For returning conversations, hold model, workload, cache preparation, node allocation and tool behavior fixed. Compare useful sessions per allocated GPU-hour. Investigate quality drift before tuning.
4. Proceed only if the [predeclared criteria](bench/QUALIFICATION.md) hold on fresh paired trials. If a smaller change to an incumbent meets the need, stop the independent worker effort. Before any service rollout require a [failure replay](specifications/service-capacity.md) and a verified rollback.

All four P0 tracks remain active in the [company study](bench/company-study.md). The [mathematical models](specifications/README.md) cover abstract obligations. Physical refinement (REF-01) and device qualification (PERF-02) remain open. The [numerical scope](formal/SpecRuntime/Numerics/README.md) lists the missing hardware evidence.

## Milestones and exit criteria

Use the [new decisions](architecture/execution.md) alongside the four parallel tracks below. These are engineering proposals with exit criteria. The initial comparison needs no new production service.

| Increment | First controlled change | Evidence and stopping rule |
| --- | --- | --- |
| 1 · Accept one result | Run E01 through a qualified specialist. Add E04 with a failed image, two identical media occurrences and a correct text query. Pair with the [O01 co-reader](runtime/lib/flow/handoff.md). | Capture the exact head, input coverage and release history. A substituted result or stuck reader blocks the profile. A correct adapter is an acceptable outcome. |
| 2 · Attribute an exposed wait | Replay G01–03 on the installed and tuned controls. Separate CPU placement, dispatch and collective time using the [process study](bench/process-topology.md). | Reject a topology change if placement fixes the loss or unrelated replicas lose isolation. No VMM, codec or process change in the control run. |
| 3 · Eliminate one copy or recompute | Choose one path from [prefix sharing](runtime/lib/state/mapping.md), [loader](runtime/lib/artifact/transfer-paths.md) or the [speech and OCR controls](research/engines/specialist-review.md). Compare it in isolation. | Keep an equal-semantics route available. Reverse a memory improvement that loses required progress or worsens qualified service at the same offered mix. |
| 4 · Image and video service | Test [I02 and V02](bench/visual-serving.md) on dedicated executors. Prove complete delivery, cancellation and retention. Keep I01 and V01 as controls for pause and restoration. | Require all output and [yield](runtime/lib/policy/yield-budget.md) obligations. Keep synthesis isolated when it harms protected traffic. This research cannot delay a required P0 test. |

For every step maintain separate B300 and MI355X logs. Pin references and software before comparing. Collect correctness evidence on both before offering a shared capability. Freeze numerical tolerances and operating targets before measuring the candidate. A high-throughput result at one site cannot authorize the other.

## Prove task independence in parallel

| Pair of owners | Shared proof | First refusal |
| --- | --- | --- |
| Core and retrieval | E01 succeeds with no persistent sequence state and user item order survives rebatching | An embedding request triggers sampling or a cache page |
| Speech and OCR | S02 and O01 share only the fixed-label CTC law, independently retain sample or geometry provenance | A blank crossing or line reset changes output |
| Generation and media | G01 and M02 exercise separate admitted profiles with one eligible backbone | Attention changes after a disallowed cut |
| Deployment and controls | Specialist pools and thin composition are costed before introducing native paths | A speed claim excludes processor time or the second device |

Use the [profile matrix](bench/task-profiles.csv) and [qualification gates](bench/tasks.md) with the four existing tracks. Include the [parent lifecycle](runtime/lib/flow/parent.md) at integration. The [scheduler exercise](runtime/lib/policy/mixed-work.md) is a starting counterexample for co-location.

## Common preparation

Freeze the site-specific [requirements](architecture/requirements.md) and resolve the metric definitions. Select approved dense, hybrid and sparse artifacts plus one unseen compatible revision. Confirm that each target has an independent reference, admissible memory envelope and failure path. Record deployed and candidate competitor configurations separately. Preserve the existing measurement keys and introduce an immutable [attempt identity](bench/statistics.md).

## Parallel tracks

| Track | First decisive investigation | Next dependency | Result that stops a particular approach |
| --- | --- | --- | --- |
| A · Session state | Reconstruct exact eligible resume points from edited, returning and abandoned histories. Compare contiguous replay, sticky routing, timed retention and a small offline oracle. | Per-group lineage, alias-aware ledger and task-level causal replay | Bound on recoverable cost is too small, or extra copies reduce qualifying sessions. Keep contiguous replay. |
| B · Mixed service | Replay the existing waiting-window and overlap choices with cold arrivals under decode pressure. Measure exposed slack and group skew. | Delivery clocks, group credit model and monotonic control progress | A tuned scheduler extension meets both class objectives and freshness limits. Keep that option in the comparison. |
| C · Distributed MoE | Derive useful, allocated and expansion rows under controlled expert maps. Measure collective share of the exposed critical path. | Validated model routing, rank ordering, real topology and actual kernel receipts | An ideal exchange cannot deliver the target. Move effort to expert compute or placement. |
| D · Onboarding | Independently classify a held-out revision and attempt its semantic mapping on paper. Identify every change outside the recipe. | Operator contracts and paired target fixtures | A compatible revision needs a scheduler branch. Find the missing schema or ownership abstraction before growing the catalog. |

## Shared decision points

1. **Can the opportunity survive a tuned control?** Record what existing extensions can express, which measurements are still missing and the minimum unaddressed gain. This is the build-versus-extend decision.
2. **Can a narrow end-to-end slice enforce the contract?** The future slice starts with an approved dense fixture on both targets, one issue, eager execution and forced refusal. Drive branching state and adversarial distributed cases in parallel. Require [verification by failure mode](tests/verification-plan.md) before broadening fast paths.
3. **Can the proposed boundaries survive hybrid and sparse workloads?** Exercise [hybrid state](runtime/lib/state/repair.md), [eight-rank ordering](runtime/lib/rank/ordering.md), [onboarding](models/onboarding.md), gateway backpressure and recovery. Remove any silent fallback.
4. **Which optimizations survive attribution?** Fund only changes with measurable exposed headroom. Rerun each in its integrated path, including cold starts, memory displacement, queueing and quality.
5. **Is there a releasable pair of targets?** Publish two scorecards, all failed attempts, coverage gaps and a rollback drill. A missing P0, unresolved quality floor or unverified common operation remains open.

## Decisions intentionally left to evidence

The actual service objectives, eligible model variants and compiler images come from the deployment owners. Exposed critical paths determine the transport strategy, issue depth, graph families and any assembly investment. A public benchmark or a static architecture diagram cannot decide them.
