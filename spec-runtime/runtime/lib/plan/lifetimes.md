[Home](../../../README.md) · [Plan records](../../../architecture/concepts.md) · [Compiler evidence](../../../research/frontier/compilation.md)

# Represent state and time without exposing the GPU

Consider a cache organized around full KV, latent attention, local windows and recurrence. Those are useful examples for importer tests. A closed list of four implementations would put a new branch in the common scheduler whenever a model adds an indexer, shares selected positions across layers, or changes how it can resume.

## Extend the three existing records

| Record | Add to the contract | Who proves it |
| --- | --- | --- |
| `ModelSpec` | Groups with logical axes, append or update semantics, positions, readers, dependencies, valid restart boundaries, mutation rights, exactness and numerical equivalence constraints | Model importer against independent reference |
| `ExecutionPlan` | For each group, legal physical encodings, placement, materialization or reconstruction, actual byte and alignment functions, conversion cost, certified program order and capacity for concurrent versions | Planner and providers before admitting the shape |
| `StepPlan` | Immutable read and private write versions, intended output boundary, per-rank claims, required waits, copy and graph epochs, commit evidence and retirement joins | State owner and group coordinator before launch |

Policy consumes a bounded set of feasible restore alternatives with price, version and deadline. It need not understand KDA, MLA or a provider's cache format. A candidate can be refused, repriced or reduced. A later provider cannot silently reinterpret its meaning.

## Six operations a state group must describe

| Question | Required result |
| --- | --- |
| What can I resume? | Given identity and desired boundary, return a valid certificate and all source dependencies, or the reason for replay. A cached interval alone does not establish a boundary. |
| What will it cost? | Return per-rank permanent and temporary peaks by phase, applicable extents, extra readers and copy obligations. Keep expected time separate from hard capacity. |
| How can I branch? | Produce immutable source references and exclusive destination ranges or verified copy-on-write. Never mutate the shared base. |
| How can I advance? | Define logical input and output positions for append, ring overwrite, recurrent update, sparse selection or reconstruction. Inactive rows advance nothing. |
| Which prefix can commit? | For every accepted length, return a materialized boundary or an explicit bounded recovery plan. Publish only one validated history across all required groups. |
| When can I release? | Return a join of all device and host uses, including index consumers, cross-rank visibility, pending DMA and graph revocation. Failed proof retains the obligation. |

## Worked dependency calculation

Suppose a provider can start a step at tick 0 and the next at tick 3 in a periodic illustrative schedule. One scratch version remains live for five ticks because a peer consumes its tail. With half-open live intervals [0,5), [3,8), [6,11), two versions suffice. A copy path extending the lifetime to seven ticks makes three simultaneously live at tick 6. For 48 MiB per version that is 96 versus 144 MiB. A workspace declared once for every graph bucket can still be undersized at runtime.

For fixed period P and fixed lifetime D the ideal slot count is ceil(D/P). When final-use times vary, that number is a sizing estimate. The real control uses a finite number of slots and returns backpressure if the required version has not retired. Cross-stream order is a dependency relation. Two unordered uses must be treated as potentially concurrent even if a profiler normally shows them separated.

## Admission test with real architecture families

- **[Gemma](../../../models/gemma4/contract.md).** Keep one projection dependency and distinct transformed K and V consumers. A transformed single-source variant is a separately qualified lowering. A dropped local ring makes the old prefix incomplete until reconstructed.
- **[Qwen](../../../models/qwen3_5/contract.md).** A speculative prefix can end inside a recurrence. Model both convolution and matrix state. The accepted version may require explicit reconstruction before another row borrows it.
- **[GLM and Kimi](../../../models/portfolio.md).** A latent cache can exist while its indexer, last partial pooling group or shared selection record is missing. Bind all consumers to the same selection version. Keep valid selection counts separate from physical padding.
- **Opaque provider.** A device with static buffers and blocking execution must express the same effects without exposing GPU pointers, streams or a virtual memory API. A legal fallback can complete synchronously and still satisfy the release protocol.

Reject a plan containing a write without exclusivity, an unresolved read, an unbounded allocation, a cyclic wait or a missing rollback length. Leave final execution authorization with the [issue owner](../replica/issue-protocol.md). The [compiler comparison](../../../research/frontier/compilation.md) tests whether generating code for this plan is worth maintaining.

## Concrete `StateGroup` descriptor boundary

Following [InferGen](https://arxiv.org/abs/2612.18018) and [TimelyRT](https://arxiv.org/abs/2612.14413) ([audit](../../../research/frontier/deep-research-2026.md)), keep the host scheduler agnostic to layer math by reducing every state group to a compact descriptor carrying: (1) stable `state_id` and producer-keyed identity (preventing duplicate history banks when distinct heads share one projection), (2) retention kind (`TruncatableHistory` for paged full/latent/windowed KV versus `RecurrentSnapshot` for fixed-size recurrent/convolution boundaries), (3) element byte width and logical coordinate stride, and (4) explicit joint prefix recoverability bounds. Kernels receive agnostic `(PhysicalPageId, Offset)` tuples mapped by the state owner and never conflate logical token positions with physical page indices.
