[Catalog](catalog.md) · [Fleet](../../../models/fleet/README.md) · [Precision binding](../artifact/precision-map.md) · [Tests](../../../tests/conformance/model-import.md)

# Reusable primitives that survive the 23 checkpoints

An operation is a versioned mathematical effect. The provider chooses how many launches it requires. A family recipe binds parameters and connects effects. A provider can implement several effects in one launch if the observable values, dependencies, numerical contract and refusal behavior survive. This expands the [catalog](catalog.md). The names below may change before ABI review.

## Where to split a primitive

Give an operation its own version when a different oracle or state transition is needed. Use a typed parameter for a difference within one proven law. Use a new provider variant for a different tile, packing or algorithm with the same tested semantics. A change to numerical semantics requires an explicit numerical variant even if the operation name stays the same.

| Semantic boundary | Required inputs → outputs and effects | Cases that defeat a shortcut |
| --- | --- | --- |
| Causal lookup | Canonical token IDs, segment breaks, hash or table law, effective offsets and raw suffix → lookup rows, next raw suffix and delayed features | [01–04](../../../models/fleet/deepseek.md) and [15](../../../models/fleet/qwen.md) can prefetch addresses, but reset, history lengths and mixing are different. Do not recover from embeddings alone. |
| Residual mixing | Ordered input streams, layer/branch identity, mixing coefficients, accumulation and normalization law → branch input, updated streams or depth history | GLM Flash and DeepSeek hyperconnections versus Kimi depth reads. Matching hidden size does not permit discarding older contributors. |
| Project and branch | Input view, independent scale domains, shared source role and adapter slices → ordered raw outputs and separate transformed readers | [20/21](../../../models/fleet/gemma.md) can share the raw K calculation. They cannot equate rotated K with normalized V. [23](../../../models/fleet/kimi-inkling.md) projects relative bias features independently from Q. |
| Position and score | Absolute and segment positions, head mapping, rotation type, fraction, bias and log scaling, score precision, mask → valid scores | Mistral flags are convention-dependent. Inkling uses a learned distance bias. Gemma selects head geometry and rotation by layer. |
| History append | Immutable prefix and private destination version, valid mask and logical positions → written ranges and completion event | Local ring wrap, compressed stream, shared producer and ordinary full append differ. Padding cannot advance a write pointer. |
| Form index keys | Per-position features, pooling law, valid group boundary and partial accumulator → completed keys, next partial and its absolute start | [09–11](../../../models/fleet/glm.md) use learned gates. [15](../../../models/fleet/qwen.md) requires its own mean, normalization and rotary rule. A four-position grouping alone identifies neither. |
| Score and select | Query, eligible key domain, score law, ordered tie policy and selection budget → logical source IDs, valid count and source coordinate system | A group ID, an expanded token ID, a page offset and a valid count need different types. In [18/19](../../../models/fleet/mistral.md) reuse of history does not authorize reuse of selection. |
| Attend and reduce | Query, visible position list or predicate, KV/latent representation, value transform, grouped-head law and empty-row behavior → outputs and optional normalization summary | A latent cache can be expanded temporarily or read by a fused path. Both owe a declared softmax domain and a separately priced workspace. |
| Causal convolution | Exact input being filtered, dilation, width, mask, segment boundary and immutable prior tail → outputs and versioned next tail | Inkling stores four independent histories. Qwen's delayed lookup state cannot stand in for its recurrent input history. |
| Recurrent update | Initial matrix version, per-head shapes, decay/gate law, reduction and state dtype, valid row order → outputs and resumable boundaries | GDN and KDA share version handling. Require separate transition laws. Accepting two out of four proposals must restore all constituent histories after two. |
| Route and combine | Scores, selection bias, group limit, tie rule, contribution normalization, shared path, application point and accumulation dtype → logical dispatch and ordered result | Routed versus shared contributions can use different rounding even inside [one Inkling layer](../../../models/fleet/kimi-inkling.md). |
| Predict and verify | Committed state, independent draft head dependencies, prefix-safe proposal law, grammar, RNG and stop condition → committed length and private state to release | Draft width, proposed positions, valid verification rows and committed output are four separate counts. Keep ordinary decoding selectable. |

**Cross-cutting execution primitives.** A copy, pack, conversion, gather, exchange, reduce or collective has explicit source and destination layouts, rank group, byte limits, access rights and waits. A remote logical ID is never a receiving rank's pointer. Distinguish a mathematical mask from launch padding. Link both to [last use](../state/last-use.md) and [the flight owner](identity.md).

## Worked composition · four positions and a fork

At a valid prefix of 2,051, represent the pooled prefix by 512 completed groups plus three pending positions. Run two candidates from the same immutable prefix. One appends the next valid position, the other supplies only padding. With a selection budget of 512, the first must score 513 completed groups and retain at most 512. The second still has 512 completed groups and a three-position tail. No new state on the first branch may mutate the second. Reject the first append, retry it with a different token, permute physical pages and require the same result as a fresh forward.

For a **synthetic** pooling oracle, take four scalar inputs 0, 0, 0 and 8. Equal weighting yields 2. A softmax over gate logits 0, 0, 0 and ln 9 gives 6. This is a pre-normalization check. Later normalization can hide the error. Compare the pooled vector before normalization and, in a real head, after position encoding. Both implementations can reuse the same versioned group boundary machinery. They require separate reducer contracts.

A grouped selector should expose **logical** IDs tagged with the producer layer, query position, segment, branch generation and score-law ID. The consuming layer validates its own history coverage, expands groups in the model's specified order, includes visible tail positions and maps to physical offsets. If a valid selected position is absent, replan recovery. Silently filling with zero or using the next candidate changes the model.

## Worked composition · a fusion that changes the answer

In the inspected Inkling reference the [routed branch](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/inkling/modeling_inkling.py#L331-L341) multiplies the projected output by its selected weight. The [shared branch](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/inkling/modeling_inkling.py#L399-L410) weights the activation before the down projection and sums results in FP32 before casting. [GLM Flash](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/glm5_next/modeling_glm5_next.py#L129-L140) also places the routed weight after the down projection. A model-wide `scale_before_down` switch cannot describe Inkling.

Use one nonzero lane. Let B round to BF16, nearest with ties to even, after each multiply. Choose x = w = 1.0625 and γ = 0.75.

| Evaluation | Rounded intermediate | Final result |
| --- | ---: | ---: |
| Shared-style B(B(xγ)w) | 0.796875 | 0.84765625 |
| Routed-style B(B(xw)γ) | 1.125 | 0.84375 |

Both formulas agree in real arithmetic. The difference is 0.00390625 under the stated rounding model. This deterministic fixture checks the chosen numerical contract. It does not claim that every device kernel rounds twice. A fused implementation using a different accumulation strategy must declare it and pass the associated oracle. Repeat with a quantizer between the multiplies and with cancellation between opposite-signed expert outputs.

## Acceptance of a new primitive

Provide the formula or reference revision, effective constants and order, units and allowed dimensions, per-branch effects, valid mask, static and dynamic scales, alias and temporary bounds, one minimal valid and invalid fixture, failure semantics and the names of the reference and fast implementations. Reference execution can be slow. A provider that cannot satisfy the fallback must reject that feature. The scheduler sees version availability, resource cost and progress, never the model-specific formula.
