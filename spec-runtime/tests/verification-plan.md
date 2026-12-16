[Home](../README.md) · [Numerical suite](conformance/dual-device.md)

# Verification by failure mode

The [extension checks](conformance/extensions.md) exercise selected import boundaries, processor coverage, copy and alias retirement, the proposed C offer, cache geometry and scheduling resolution on the host. A failing check blocks that particular design assumption. Passing these fixtures does not qualify execution on an accelerator.

Use the deterministic simulation design to make fault order reproducible. It supplements the device lanes.

The following lanes are proposed for a later implementation. They keep “tested” from meaning only “compiled”. Each output must identify the exact change, test input, build and target. Skipping an ineligible path is visible separately from a pass.

| Lane | Smallest useful case | Required artifact and disposition |
| --- | --- | --- |
| Dependency boundary | Link pure scheduling and each provider independently. Compile ABI records in C and C++. | Include and linkage audit, ABI size and offset table. Reject cross-provider leakage. |
| Ownership | One page, two readers, delayed completion and a reused slot | Slow ledger trace reconciles live leases, generations, cache hold and one final release. |
| Concurrency | Capacity two, two publishers, one consumer, stopped output and a lost peer | Atomic proof, perturbed trace and progress under independent supervisor. Missing observations lead to quarantine. |
| Planner | Small DAG with aliased buffers, explicit conversion, residual reader and two possible cuts | Exhaustive feasible placements compared with selected plan and charged peak. |
| Provider | Real shape, one over the boundary, an empty participant and a forced unsupported alignment | Actual symbol, launch count, verified fallback, final-use evidence and differential output on each device. |
| Distributed | TP2 unequal values, EP8 skew, graph miss on one rank and uncertain ticket | Matched global order, no duplicate contribution, every rank retired or isolated. |
| Platform | Partial artifact, stale route, disconnect after a tool fragment, saturated queue and rollback | Admission state, captured event order, visible output uniqueness, bounded shutdown and immutable attempt. |
| Performance | Synchronized pilot, held-out load and long soak crossing repeated model and plan reloads | Paired scorecard, retention high water, throughput, tails and confirmed steady-state memory behavior. |

## Host reference check

Run the [memory contract fixture](conformance/memory.md) before extending the proposed ownership lane. It checks transfers, reconstructed views, bounded refusal, delayed readers and a finite retirement model. Preserve the native provider, race and soak obligations above.

## Memory conservation in a soak

Tag allocations by pool, owner, generation, size and retained capacity. Distinguish logical live bytes, reserved-but-idle bytes, unreachable fragmentation, mapped file pages, asynchronous staging, driver pools and quarantined memory. Record before warmup, after each repeated workload cycle and after draining to the same quiescent state.

At each quiescent point reconcile outstanding IDs with intentional persistent holds. An identifiable graph cache can explain a step up. It cannot justify growth without a declared cap. Alternate short and long histories, cancellations and expired plans. Re-run after evicting every optional cache. A shrinking free extent with stable total bytes is a fragmentation signal. A growing unresolved ledger is a progress failure even if resident bytes are flat.

## Promotion and withdrawal

Require independent reference agreement and failure handling on both vendors for a shared semantic feature. Gate the implementation of a vendor-specific path on that target with the same reference plus a fallback drill. Record hardware coverage, driver and toolchain per path. Changes in any dependency that can alter layout, arithmetic, synchronization or capture reopen the relevant lanes. Keep the last qualified plan selectable for new work. Drain or isolate old obligations before changing bindings.

## Release evidence for optimized C++

Use a small, fully instrumentable host provider that can delay or reorder completions. Keep real CUDA and HIP conformance runs separate. Exercise the same production ownership and queue code through both paths. A simulated completion validates host transitions only.

### Three independent checks

| Build or test | Failure it must expose |
| --- | --- |
| ASan plus selected UBSan checks | Drive a one-past-logical-end access inside a reserved slab. Add poisoned regions or checked views because an allocator may still own the address. Test misalignment and narrowing separately. Clang's undefined group omits unsigned overflow and implicit conversions. [H15](https://clang.llvm.org/docs/AddressSanitizer.html) [H16](https://clang.llvm.org/docs/UndefinedBehaviorSanitizer.html) |
| TSan host build | Instrument both producer and consumer, including the test provider. Pause between construction and publish and between final read and recycle. Non-instrumented libraries can mask races. If available, probe TSan adaptive delay and run a perturbed lane separately. [H17](https://clang.llvm.org/docs/ThreadSanitizer.html) |
| Bounded interleavings | Enumerate two slots, three records, one cancel, a late duplicate and restart. Compare with a sequential owner model. Assert exactly one terminal decision, credit conservation, no stale output and eventual reclamation given progress or explicit quarantine on failure. |

A schedule explorer that only interleaves whole host operations cannot validate weak-memory ordering. Review each atomic proof independently. In an isolated weak-memory model, replace the consumer's release with a relaxed store and require the checker to expose the race at slot reuse.

### Freeze the floating-point contract

Compare a documented `-O2` control with one change at a time, including `-O3`, link-time optimization and profile-guided optimization. Train on representative traffic and hold out bursts, overload and long contexts. Inspect code size and generated instructions for changed hot regions.

GCC's `-ffast-math` enables finite-value assumptions. A validator compiled that way can undermine its own nonfinite checks. Keep validation, sampling and reference comparisons under explicit strict semantics. Test NaN, infinity and near-tied logits against the final linked binary, including after cross-module optimization. [H18](https://gcc.gnu.org/onlinedocs/gcc/Optimize-Options.html)

## Deterministic simulation for the runtime

The blueprint's strongest reliability idea is controllable time. [FoundationDB, SIGMOD 2021, §4](https://www.foundationdb.org/files/fdb-paper.pdf) makes nondeterministic inputs explicit in a simulated environment. For this runtime, a fake GPU returning immediate success is insufficient. Scheduling, timers, transfer completion, output consumption, peer visibility and restarts must all be controllable.

### Define the boundary

The future simulator should exercise the real policy and state transitions with replaceable clock, random streams, provider, transport, storage and output sink. A separate reference model tracks logical histories, live access rights and resource counts without optimized lookup or batching. Give the simulator a small finite resource budget. It may delay operations that are unordered. It cannot violate a declared dependency merely to produce a dramatic failure.

Each trace stores a build and configuration digest, event-model revision, starting inventory, initial request identities, logical-time increments, random algorithm and streams, tie order, injected faults, all external responses and the executed transition sequence. Keep the minimized sequence with the seed. A seed alone cannot reproduce changed code, an unmodeled system call, a CPU data race or an actual driver failure.

### Adversarial fixture

| Tick | Controlled event | Invariant to inspect |
| --- | --- | --- |
| 0 | A tool pause leaves a shared ancestor and two private tails. A DMA read starts. | A retention preference can expire. A physical reader remains charged. |
| 1 | The timer expires as a return arrives through a stale routing hint. | Try both orders. The worker establishes a fresh recovery boundary or replays. |
| 2 | A speculative batch verifies three positions, accepts one and observes client cancellation. | Try cancel before and after commit. No unaccepted state or grammar transition is visible. |
| 3 | One rank refuses another prepared plan. Delay a peer's positive prepare. | Close the issue. No spending of its provisional capacity before abort acknowledgements or isolation. |
| 4 | An old graph still names a proposed VMM conversion extent. Finish DMA first. | Physical reuse remains blocked until bindings and all remaining readers are resolved. |
| 5 | Pause the output writer, fill transport with duplicate receipts, then lose the coordinator. | Independent supervision can withdraw readiness and isolate the group. Client delivery may remain unknown. |

Use a separate fixture for an already-authorized partial launch. A clean abort is illegal in that branch. Keep sequence generations, group digest and phase visible in the trace.

### Evidence that matters

Exhaust small schedules first and compare with the two [finite checks](../bench/evidence/README.md). Randomized runs then expand queue capacity, persistence, deadlines and shape combinations. Report transition and fault-pair coverage, repeatability, maximum resources, distinct failing traces and minimized cases. Seed a known violation in the *model*, such as releasing after the last write but before a reader, and ensure the oracle catches it.

A million indistinguishable seeds offer weak coverage. Run separate weak-memory, sanitizer, device, end-to-end fault and soak tests. Track steady-state retained memory at equivalent quiescent points, explicit caps and leaked obligations. A healthy hot cache can grow during warmup. A flat resident graph can conceal a growing unresolved ledger.

## Preproduction contract checks

Use the [offline entry point](../tools/check.py) for the repository. The Python-only suite exercises [serving bindings](check_serving.py) and [decisions on synthetic observations](check_qualification.py). The full gate adds compiled host controls and Lean replay. The [pinned benchmark exercise](check_benchmark_bridge.py) is optional and separate. None sends traffic.

For the deployment protocol, test a stale discovery, incomplete stream, ambiguous alias and changed gateway. A candidate may proceed to a replay only when its required phases are present and each retained record is scoped and healthy. Try shrinking the trial history, raising the reserve, relabeling a transition, dropping interrupted requests and returning stale receipts. Apply the [decision contract](../specifications/service-capacity.md) and [admission contract](../specifications/serving.md) at their own boundaries.

## Contract examples in the 0.9.2 proposal

Run the [publisher metadata join](check_catalog.py), [decoded results](check_task_results.py) and [policy examples](check_cache_policy.py) through `python3 tools/check.py quick`. The full driver repeats these cases. As negative controls, change a bound response schema, a rights decision or an expiry boundary in an isolated copy. The affected check must reject it. These cases do not start a client or service.

## Image and audiovisual service checks proposed for 0.9.3

Both offline suites check the [profile and route joins](check_visual_profiles.py) and [serialized examples](check_visual_jobs.py). Repeat the optional `python3 tests/check_visual_profiles.py --online` to compare four public metadata records and two pipeline descriptions. It fetches no weights. Run `python3 tests/check_media_files.py` with local FFmpeg and ffprobe for actual temporary PNG and MP4 fixtures. A skip leaves codec verification outstanding.

Test a fixed high-entropy response against the real ingress limits. At a separate video endpoint, preserve per-frame presentation timestamps and sample continuity across both tracks, including at the first and last boundaries. Inject a missing final frame, a gap compensated later, a duplicated dispatch and a read through grant expiry. Inspect distinct upload, execution, decode, download and cleanup records. The [service trial](../bench/visual-serving.md) needs actual client, gateway, hardware, quality and recovery runs before publication.

## Local withdrawal and replay attribution

Run the [three-way retention comparison](conformance/changes/retention/README.md) before editing a selector. The [first-forward check](check_restart_trace.py) separates a lost checkpoint from a missed capture while holding the final observed skip count fixed. Both leave the [live trace](../rfc/0005-restart-traces.md) and each vendor path unqualified.
