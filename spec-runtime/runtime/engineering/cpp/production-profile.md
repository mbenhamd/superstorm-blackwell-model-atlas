[Home](../../../README.md) · [Toolchain](toolchain.md) · [Ownership](../../lib/state/lease.md) · [Release evidence](../../../tests/verification-plan.md)

# Writing and reviewing native code

Use the [slab ownership cases](slab-ownership.md) to review move-only objects and lease retention.

Use the following as a proposed engineering standard for the future repository. It defines what belongs in a diff, what can change independently and which evidence makes optimization safe. The repository currently contains design records only.

Start a memory change with the [repository instructions](../../../AGENTS.md), then follow the [worked lifetime cases](memory-management.md) and [run the host checks](../../../tests/conformance/memory.md).

## Public types and private machinery

| Decision | Default | Evidence for an exception |
| --- | --- | --- |
| Identity and units | Different types for positions, token counts, byte extents, offsets, generations and ranks. No implicit narrowing or arithmetic across units. | A checked conversion at a named serialization or operator boundary, with maximum and overflow fixtures. |
| Ownership | Unique owner for mappings, registrations, staging, streams and event generations. Immutable shared data can have several consumers with independent obligations. | Shared ownership needs an acyclic lifetime graph, a specified finalizer context and an explanation of what happens on shutdown. |
| Borrow | Use a validated span or view for synchronous access. Queued work holds an owner or a stable ID plus range and epoch. | Prove lifetime until the final asynchronous consumer, including relocation and cancellation. |
| Dispatch | Use ordinary value types in policy and coarse provider calls at rank boundaries. Keep templates and intrinsics close to the computation. | Specialize measured hot paths. Report compilation time, binary size, spills, instruction-cache effects and end-to-end benefit. |
| Allocation | Pre-size control structures by negotiated capacity. Reserve a bounded scratch budget per live slot. Keep failure reporting possible at capacity. | A dynamically growing structure requires a measured maximum, explicit refusal path and proof that no escaped address can move. |
| Error | Typed expected result for synchronous rejection. Retained flight plus outcome state after possible submission. Nonthrowing cleanup and C boundary. | A terminating invariant failure needs an explicit isolation scope. It cannot be the ordinary response to pressure or malformed input. |

## Keep unsafe operations searchable

Put pointer arithmetic, object lifetime transitions, allocation, alignment assumptions, atomics, compiler intrinsics, FFI callbacks, native handles and assembly in named low-level modules. For each local exception identify the checked precondition, owner, extent, synchronization edge, permitted aliases, traceable failure and fallback. Prohibit blanket warning suppressions in first-party targets. Reject API changes that return views to owner temporaries.

A useful hot-path interface accepts a validated record and a bounded destination. It reports either a filled count and stable ownership or a typed shortfall with no exposed partial result. The inner vector loop can rely on a dominating alignment and tail proof. Repeat checks at any new trust or lifetime boundary. A checked host descriptor still cannot establish a device stream dependency.

## Review a change in three passes

1. **Semantics.** Establish the smallest independent reference and failing case. Identify every observable write, state transition and numerical assumption. Name the owner on each return and unwind path. Test refusal halfway through resource acquisition.
2. **Lifetime and progress.** Draw the last host and device uses. Check allocation, aliasing, generation, replay, callback reentry, cancellation, peer loss and shutdown. Require separate proof of publication and recycling. Test in tiny queues and under a paused consumer.
3. **Performance.** Show an annotated trace and useful-work denominator. Compare release binaries with the same correct math. Measure memory high water, host p99, GPU gaps and task quality. A hot loop that shifts expense to packing or recovery needs an end-to-end comparison.

Use the [change template](../../../CONTRIBUTING.md) to keep unresolved risks visible. C++23, sanitizer builds, hardening and review reduce specific risks. None proves memory safety for future code.

## A professional change to the hot path

An optimization proposal should let the next engineer reproduce the slow case, see who owns every byte and remove the optimization without changing public semantics. Use this review pattern for host, CUDA and HIP changes.

### Example proposal for row packing

A large request object currently supplies a few hot fields to every candidate scan. Propose a compact, separately owned array of current length, earliest deadline and readiness flags. Keep the stable sequence handle as an indirection to cold metadata. Construct an independent immutable snapshot for the issue. Never store a view into a vector that the next scheduling step mutates.

| Review question | Required answer before promotion |
| --- | --- |
| Who writes and who reads? | The coordinator alone updates the mutable source. The rank reads the frozen binding. The slot owner outlives asynchronous consumers. |
| What did the optimization add? | Include repacking, dirty-index maintenance, relocations, increased memory while two issues coexist and handling rejected proposals. |
| Why can it run faster? | Compare cycles per inspected row, cache misses and the queue-to-ready span. Then measure exposed GPU idle time and mixed client tails. |
| How can it fail? | Reuse a slot, change generation during a retry, cancel with a partial upload, force overflow at maximum batch and compare the selected rows with an independent scalar reference. |
| What is the rollback? | Select the qualified previous layout at plan construction. Drain existing plans before reinterpreting any buffer. |

### Review conventions

Keep invariant checks beside constructors and transitions. Use explicit token, byte, position and page units. Narrow conversions only after checking representability. Mark error-bearing results as `[[nodiscard]]`. Expect destructor and release operations to be nonthrowing. Separate a bounded diagnostic ID from human-readable formatting. Record which errors permit retry, which reject the request and which quarantine the replica.

Forbid unconditional `noexcept` around fallible allocation or third-party calls unless termination is the chosen, documented outcome. A noexcept callback must catch and translate any recoverable failure before it crosses the boundary. Centralize low-level arithmetic and intrinsics in a small set of provider files with scalar reference tests. Keep one target-specific optimization per evidence record.
