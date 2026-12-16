[Compiler](../../../architecture/model-compiler.md) · [GLM](../../../models/fleet/glm.md) · [Mistral](../../../models/fleet/mistral.md) · [Expert placement](../../providers/expert-shapes.md)

# Which layer boundaries may cross ranks?

**Proposal.** Compute the exact dependencies that cross a candidate pipeline cut. Model transfer of a short-lived list of token IDs separately from replication of a growing history. This produces materially different decisions for GLM 5.3 and Mistral Large 4 using the same planning code.

We evaluated the public maps under two dependencies, producing [148 boundary records](../../../bench/evidence/layer-cuts.csv) and [18 placements](../../../bench/evidence/stage-plans.csv). This is a feasibility study. It says nothing about whether pipeline parallelism beats tensor or expert parallelism on an eight-GPU node.

## Reproduce the two maps

For GLM 05–08 use the [backbone selection rule](../../../models/fleet/glm.md). Layer i owns its own latent. For 18–19 use [the Mistral source map](../../../models/fleet/mistral.md) from `kv_source_layers`. In both, a `full` indexer starts a new selection at its own layer. A `shared` entry reads the most recent full producer. Require a producer before every reader. No draft or multimodal subgraph is included.

A cut b places layers 0 through b−1 on the left and b onward on the right. For each kind of dependency, collect the **distinct** source layers earlier than b used by at least one layer at or after b. With local-only execution both sets must be empty. With selection transport only the latent set must be empty. With both, charge each set at each cut the payload crosses. These two examples have at most one source of each kind crossing any one cut. The general representation is a set.

| Backbone | Interior cuts | Local on both axes | Allow selection transfer | Consequence |
| --- | ---: | ---: | ---: | --- |
| GLM 5.3 | 77 | 20 | 77 | A balanced cut before layer 39 needs a selection list from layer 38. |
| Mistral Large 4 | 71 | 25 | 35 | The last consumer of layer 35 is 71. Every cut from 36 through 71 crosses that source. |

Inspect three neighboring cuts in the Large graph. At 35 both sets are empty. At 36 the latent from 35 crosses. At 37 the selection from 36 must also cross. A single shared-layer flag cannot represent the three cases.

## Minimize an explicit proxy before introducing a cost model

For two, four or eight nonempty contiguous stages, minimize the largest number of layers in a stage. Break ties by fewer latent crossings, then fewer selection crossings, then smaller sum of squared stage depths, then the lexicographically earliest sequence of cuts. The transfer modes are proposals. Existing engines can reject them. The CSV represents a boundary by the first layer on its right.

| Backbone and stages | Local only | Send selection IDs | Also forward latent state |
| --- | --- | --- | --- |
| GLM · 2 | 38 / 40 | 39 / 39 | 39 / 39 |
| GLM · 4 | 18 / 20 / 20 / 20 | Same | Same |
| GLM · 8 | Maximum 12 | Maximum 10 with three selection crossings | Same |
| Large · 2 | 35 / 37 | Same | 36 / 36 |
| Large · 4 | 11 / 12 / 12 / 37 | Same | 18 / 18 / 18 / 18 |
| Large · 8 | Maximum 37 | Same | Maximum 9 with four latent and three selection crossings |

To reproduce, increase a proposed depth cap from ceil(layers / stages) until a path exists. At fixed cap, keep the best additive tie-break tuple at each (stages placed, last cut). Extend by every nonempty fitting next segment whose boundary is permitted, adding crossing counts and squared segment depth. Include the last segment ending at the backbone depth without a final transfer. Retaining a single candidate before fixing the maximum can eliminate a later tie winner. Sweep caps first.

## Do not ship the depth proxy

The GLM two-stage case saves one layer on the longest stage in the proxy, for up to 2,048 distinct 32-bit IDs per full selection per query. At 32 queries that is **256 KiB** before counts and packet overhead. If the receiver's page order differs, transfer stable logical positions with source layer, query, mask, generation and valid count. Never send physical page IDs as if they were portable.

For Large, consider one explicit alternative. Mirror layer 35's new latent rows at the consuming stages. If the representation were 512 one-byte channels, the initial 237,000-position mirror would cost **121,344,000 bytes per added copy** before scales. Appending 32 valid positions then costs 16,384 value bytes per link for that step. This transfers one history increment and retains a copy. Remote reads on demand instead pay for the selected rows each time. Model initialization, migration, eviction and retry separately. The source must retain its leased version through the final transfer fence. A partially updated mirror cannot be a restart point.

**Production experiment.** Replace depth with measured phase-specific region time, communication, graph padding, residual transfers, draft inputs and rank-local peaks. Include all hidden dependencies, scale descriptors, backing owners, immutable generations and partial versions. Re-evaluate the legal cuts. Compare local placement, ID transport, full mirror, TP-only and TP+EP at fixed total GPUs and numerical settings. Test page permutation, missing messages, cancellation and repeated IDs. Reject the extra transport if its effect disappears on the slowest rank, increases visible gaps, consumes the capacity needed for sessions or defeats failure recovery.
