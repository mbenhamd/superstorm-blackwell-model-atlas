[Fleet](../../models/fleet/README.md) · [Qualification](../../bench/fleet.md) · [Dual-device protocol](dual-device.md) · [Operation laws](../../runtime/lib/schema/fleet-primitives.md)

# Counterexamples for model loading and execution

These are acceptance specifications for a future implementation. The [metadata audit](../../models/fleet/configuration.md) checked configurations, manifests and selected headers. The arithmetic fixtures do not load or execute a model. A refusal must name the source field, layer and role when known, explain the failed precondition, and identify any eligible alternative before authorization. Once submission is possible, follow the [retirement protocol](../../runtime/lib/replica/issue-protocol.md).

## Reject a bad export before execution

1. **Same index, different shards.** Pair the index from 01 with the manifest from 02. An index-only cache key would hit. The artifact lock must reject the shard digest substitution.
2. **Different dtype, same projection.** Apply the BF16 A/B reader from 13 to 14. Reject the byte count and missing scale binding before invoking any kernel.
3. **Incomplete index.** Start 21 with the index alone. Reject the import. Reconcile all 410 additional scale entries from both headers to unique named owners, validate per-channel geometry and record a new explicit manifest. Missing, duplicate, transposed or unowned scales must still fail. Never silently add every unlisted tensor. Verify local bytes and outputs before any qualification.
4. **Mixed precision inside one stack.** Size Inkling layer 2 as if it were the packed layer 3. Reject the unsharded W13 and W2 byte estimate before allocation. Include conversion workspace and rank-specific placement in the replacement plan.

## Differential tests by checkpoint

Use a trusted reference pinned independently of either provider. Record inputs, masks, intermediate outputs and a compact diagnostic for the first differing element. Compare integer mappings, selections under defined ties, rendering and ownership exactly. Freeze tolerances for continuous values in advance. A correct final string cannot waive a divergence earlier in the path.

| Rows | Perturbation | Expected observation |
| --- | --- | --- |
| [01–03](../../models/fleet/deepseek.md) | Same text with a schema edit, reordered parallel tool returns and image placeholders. Swap only the template between artifact revisions. | Compare canonical IDs and segment boundaries to the designated revision. A stale renderer or window checkpoint cannot be reused by config equality. |
| [04](../../models/fleet/deepseek.md) | Map one source name twice, remove one declared FP8 scale, then request the prediction branch with an unresolved expert. | First two cases fail binding. Last refuses that head. Ordinary generation remains a separate, explicitly requested and qualified mode. |
| [05/06](../../models/fleet/glm.md) | Producer layer 2, permuted page tables in 3–5. Force a tool pause after an eviction and replay at a page edge. | Same logical selections, distinct reader translations and fresh-forward outputs. No sharing across artifact or authorization boundaries. |
| [07/08](../../models/fleet/glm.md) | Select a router exclusion, an expert weight and an attention output projection. Apply the other exporter's rule matcher. | Detect changed role set or scales even where packed shapes agree. Retain the signal before packing. |
| [09/10](../../models/fleet/glm.md) | Fork at 2,051 valid positions, add one, reject and replace it. Repeat with masked padding. Run a low-amplitude image block at both proposed epsilons. | Recover the three pending positions and gates, KDA state and original selection. Show the first vision disagreement. Keep that modality pending authoritative evidence. |
| [11](../../models/fleet/glm.md) | Probe expert 7 of the added prediction layer, the fused QKV exclusion and an FP8 scale with a nonunit value. | Verify the actual override, original scale sense and direct-name precedence before expansion. Test upper-only gate clipping with a negative input below −10. |
| [12](../../models/fleet/qwen.md) | Force recurrent input consumers of different precision. Quantize one input destructively or permute gated projection slices. | The still-live higher-precision consumer and each head must match independent reference values. |
| [13/14](../../models/fleet/qwen.md) | Give both exports the same unsigned payload and different scales. Force an MTP exclusion expressed in parameter versus module names. | Compare unpacked values, scale groups, coverage of draft roles and declared KV policy. No weight label sets recurrence precision. |
| [15](../../models/fleet/qwen.md) | Reset EOS inside an n-gram, permute packed requests, branch on a four-token group and inject a count into a token lane. | Restore raw suffix, local lookup convolution, GDN and partial sparse groups independently. Reject the extra lane. Compare MTP-disabled baseline and each accepted length. |
| [16/17](../../models/fleet/mistral.md) | Leave outer class and FP8 scheme fixed, exchange text subtrees without changing weight inventory. Present two shard collections. | Structural bind fails before projection. A chosen manifest reads one collection only. An explicit cap may reject a position the raw config would allow. |
| [18/19](../../models/fleet/mistral.md) | Try cut 36, cut 34 and cut 35 with stage-local execution. Drop the wrapper on 18. | First cut fails latent ownership, second selection, third passes those two constraints. Resolve a missing wrapper only by a proven format adapter. |
| [20/21](../../models/fleet/gemma.md) | Scale a lane at the 127/128 boundary, then create an outlier on TP rank 7. Use a rotated key with a non-unit learned norm. | Distinguish the group and token reductions. Verify separate transformed K and V against the raw projection and compare split and fused paths. |
| [22](../../models/fleet/kimi-inkling.md) | Generate every fourth attention layer mechanically. Change the latent projection used for routing. Add duplicate dispatch for an expert. | Catch loss of layer 93, route from the required input and combine 16 distinct routed contributions once. Rebuild a rejected depth-history version. |
| [23](../../models/fleet/kimi-inkling.md) | Vary R at fixed Q. Interrupt after KV append and before later convolutions. Put maximum logit in the padded tail. | Relative scores change only in range, restart refuses incomplete history, padded token cannot be sampled. Verify shared and routed weighting independently. |

## Three cheap tests that should fail a plausible implementation

**Missing default.** The Qwen4 [reference configuration](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/qwen4_moe/configuration_qwen4_moe.py#L149-L164) supplies defaults, including the seed and enabled top-k normalization. Test explicit versus omitted values under that pinned reference, and an explicit false override. The [router](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/qwen4_moe/modeling_qwen4_moe.py#L712-L721) with 256 equal logits gives probabilities 1/256 each. Any eight sum to 1/32 before normalization and 1 afterward. The tie rule needs a separate fixture. A defaulted effective value and its provenance belong in the resolution report.

**Shape-preserving semantic change.** On row 23, send identical one-lane values down the two branches with the [BF16 example](../../runtime/lib/schema/fleet-primitives.md). An optimization that factors the coefficient outside the whole expert block fails despite identical dimensions, logical routes and real-valued expressions. Inspect the down projection and accumulation separately.

**Loss of a completion edge.** On any plan, fuse an append with a read and move a second reader to another stream. Cancel the issue immediately after the first event. Reuse the same logical slot for a new generation before delivering the late event. The old event may discharge only its own lease. The second reader must see the old bytes. A fused kernel with no explicit output tensor still owes the state-write dependency.

## Feature coverage is conjunctive

Run positive and deliberate-refusal tests on B300 and MI355X. Include fresh forward, legal chunks, restore and cancellation for every stateful path. Add feature cells for images, audio, tools, structured output, prefix sharing, speculative mode and multi-rank execution wherever claimed. Each cell has explicit task scope, evidence and status. Unknown support must remain visible. Failing an optional cell must not permit silent input dropping or a misleading full-model pass.
