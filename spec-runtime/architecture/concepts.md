[Source layout](skeleton.md) · [Task boundaries](routes.md)

# Runtime concepts and permitted changes

| Concept | Stable meaning | What is free to change |
| --- | --- | --- |
| Recipe | A verified reader produces one `ModelSpec` with versioned formulas, state, tensor roles, position and output laws. | Family construction, wrapper, declared aliases, exporter mapping and offline tooling. Distinct artifact identity persists. |
| Primitive | A mathematical transformation with typed inputs, outputs, effects and a reference. | Its implementation can be split, fused or represented directly as a region when its observable effects are preserved. |
| Region | A legal replacement of a particular set of operations inside `ExecutionPlan`. Bind versions, layouts, capacity, external readers and dependency order. | Library, DSL, vendor, tile, direct dispatch and graph mode within a qualified candidate. |
| Boundary | A consistent cut with enough state, lineage and coverage for the next action. Use [0,b) for groups sharing one coordinate. Otherwise track input, transform, output and revision state separately. | Radix or hash lookup, checkpoint placement, page sizes, replay and source tier. |
| Issue | A sealed `StepPlan` with ordered rank projections, live row generations, leases and one permission decision. | Packet encoding and transport. A different plan requires a different issue. |
| Receipt | Evidence for one phase, owner and generation. A validated result can advance logical state. Final-use evidence can return storage. | Relative arrival time, notification channel, polling and batching. |

There are still only three main work records. A region is part of the execution plan. Boundary witnesses are versioned state metadata. A receipt belongs to a ledger. They are not independent compilers, services or public plugin systems.

## Three representations of work

The [task contract](../runtime/lib/schema/task-contracts.md) defines how a parent can use a sequence of plans, including stateless work and fan-out. A StepPlan only includes sequence handles, random draws and prefix state when the selected action requires them.

The [state and time extension](../runtime/lib/plan/lifetimes.md) adds explicit version lifetimes and partial recovery contracts to these records.

A request-independent model description is insufficient to launch a step. Compiling a new graph after every scheduling choice is also too expensive to assume. Separate the three records below. A field belongs in the earliest record where it is invariant.

| Record | Bound once for | Contains and excludes |
| --- | --- | --- |
| `ModelSpec` | A verified semantic revision | Tensor roles, axes, transformations, operation versions, state groups, position rules, numerical obligations and output conventions. Excludes GPU addresses and rank-local strides. |
| `ExecutionPlan` | A target, topology, shape family and policy envelope | Shard mapping, legal kernels and fallback set, layout versions, memory bounds, graph requirements, dependency DAG and ordered collective templates. Excludes request identities. |
| `StepPlan` | One epoch and scheduling step | Plan fingerprint, row generations, counts, positions, state bundle handles, effective shape, RNG ranges, lease IDs, transport sequence and dependencies. Immutable until retirement. |

### A field that looks static but is not

FlashInfer's decode planning distinguishes actual rows from padded work, and records split-KV and work-buffer offsets. Its graph-enabled split path can size work by a grid bound. The version inspected is pinned through the source link. [A02](https://github.com/flashinfer-ai/flashinfer/blob/411ae3d4083e5a7009dc3761b8433275048c04cc/include/flashinfer/attention/scheduler.cuh#L378-L503)

Suppose the observed batch contains 32 rows, but a selected split path reserves 128 work rows. For 32 query heads, head width 128 and FP32 partial outputs plus one FP32 scalar per head, the two temporary arrays alone require 128 × 32 × (128 + 1) × 4 = **2,113,536 bytes**. Using 32 instead budgets 528,384 bytes. Add indexing and alignment costs before admission.

Resolve legal shape families offline. Query or derive exact workspace bounds per bucket before admission. A plan authorizes only the promised maxima. Changing page geometry, mask semantics, split strategy or workspace requirements invalidates the relevant plan. A shape outside every qualified bucket is a planning failure until an explicitly qualified eager variant fits.
