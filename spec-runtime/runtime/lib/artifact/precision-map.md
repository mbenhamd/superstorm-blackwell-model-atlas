[Weights](weight-bytes.md) · [Configuration evidence](../../../models/fleet/configuration.md) · [Operation contracts](../schema/fleet-primitives.md) · [Engine trace](../../../research/engines/model-dispatch.md)

# Bind precision to the logical tensor before packing

**Why this matters.** The 23 configurations have three observed values of `quant_method` and 18 distinct quantization objects. Two identical quantization objects can apply to different tensors. Conversely, different exporter namespaces can describe the same primitive. Neither the checkpoint filename nor a single model-wide enum is sufficient to choose a kernel.

## The report a loader must produce

For each role preserve the original source path, file and interval, the logical operator input, and the final provider view. Boundaries in the table are independent. Treat a null setting as a field whose meaning must be resolved from the exporter contract. Keep absence, a declared empty map and a locally chosen default distinguishable.

| Record | Content | Failure mode |
| --- | --- | --- |
| Source role | Component, logical layer, attention role or logical expert, matrix part, tensor or auxiliary scale, source axes and offsets | An MTP expert or vision projection accidentally inherits a backbone rule |
| Encoded value | Exact float format and exceptional values, container type, signedness, bit and nibble order, padding and transpose | E2M1 payload interpreted as ordinary int4, or byte scales decoded as generic floats |
| Scale field | Mathematical equation, direct multiplier vs divisor, storage type and shape, axis names, group origin, rounding, saturation and zero rule | A rename to `weight_scale_inv` computes an unintended reciprocal |
| Runtime activation | Evaluated axes and timing of scale reduction, available precision views, quantization and accumulation order, residual output dtype | One consumer overwrites the BF16 input needed by a neighbor |
| State and communication | Append and restore representation, recurrent matrix and short history dtype, transfer format, reduction precision and draft state | FP8 weights silently force FP8 history. A changed wire format becomes an unexplained accuracy change. |
| Provider packing | Source and destination layout IDs, transforms, rank split, replicated scales, tail lanes, alignment and inverse test | A rank boundary cuts a scale domain or an expert permutation changes the score association |

## Resolve intent once

1. **Enumerate real names.** Pick the artifact's container dialect. Recover the pre-fusion logical module tree and typed role IDs. Trace a fused source slice to every logical input and back. Preserve old and new names for diagnostics. A source may be tied or copied intentionally.
2. **Interpret the exporter in its own namespace.** Expand exact names, patterns, type selectors and exclusions with the semantics of the pinned exporter. Record positive selectors too. [Qwen4](../../../models/fleet/qwen.md) names an n-gram embedding explicitly. Its declaration is easy to miss if only `Linear` is enumerated. There is no generic last-match rule across publishers.
3. **Map to logical slices, once.** Where an installed adapter must translate the rule first, prove the same set of logical slices results. Test the direct fused name and its children. Diagnose divergent matches, duplicate transforms and unmatched mandatory rules. Preserve intentional optional misses with reasons and version.
4. **Bind the numerical contract.** Join each covered role to payload, scales, effective activation and accumulator. Compare the inventory to the independently constructed reference, including ignored and optional branches. A known shape alone cannot resolve a missing scale or ambiguous exporter.
5. **Choose sharding and fusion together.** Check scale boundaries against the rank cut and orientation. For unequal group layouts use separate segments with independent decoding, a proven compatible multi-input kernel, or separate projections. Do not silently recalibrate. Repacking identical values and re-quantization require different test evidence.
6. **Create a reversible pack report.** Record consumed byte ranges, duplicated padding, initialized lanes, expected raw element count, and maximum intermediate residency while host bytes and local packs coexist. On each rank invert each lossless mapping against source bytes before accepting the pack cache. For a lossy conversion save the pre-conversion reference and a new numerical and quality result.

## Concrete stress cases

| Cases | What the supplied exports force us to resolve |
| --- | --- |
| [01–04](../../../models/fleet/deepseek.md) | The first three declare FP8 with `expert_dtype=fp4`. Row 04 has 195 exclusions and 226 explicit overrides. Assert nonzero coverage of the intended attention paths and bind draft experts separately. |
| [05–11](../../../models/fleet/glm.md) | Row 07 has six ignore entries. Row 08 has 439 layer overrides. Row 11 has 924 overrides including named MTP projections. A shorter rule list says nothing about total bytes converted. |
| [12–15](../../../models/fleet/qwen.md) | Row 13 declares a KV scheme, 14 has an empty KV map. Resolve stored weights, recurrent state and cache independently. Test one activation consumed at two precisions. |
| [16–19](../../../models/fleet/mistral.md) | 16 and 17 both use static FP8 without a block size field value. The 404 explicit FP8 rules on 19 must be joined to actual modules before inferring which matrices are MXFP4. |
| [20–21](../../../models/fleet/gemma.md) | One scale per token and one per token per 128 inputs differ across a TP cut. Run the boundary and outlier tests before selecting fused kernels. |
| [22–23](../../../models/fleet/kimi-inkling.md) | On 22 the quantization object is nested. Absence of an activation recipe in that object cannot prove how the QAT model ran. Row 23 uses another exporter with explicit exceptions. Check expert 0 and the final expert of every layer before sampling the rest. |

## Physical arithmetic to put in the loader test suite

Use a synthetic output-major matrix of 3 rows × 65 inputs, two four-bit values per byte, low nibble first, zero padding per row, one byte of scale per consecutive 32 inputs. One row requires 33 value bytes and three scale bytes. The entire payload needs 99 + 9 = **108 bytes**. Rounding just once over 195 values would give 98 value bytes. If a target also pads every row to 96 inputs the layout instead requires 144 + 9 = **153 bytes**. This is a layout fixture, independent of any actual exporter.

Now partition inputs at logical channel 33. Group 1 covers [32,64) and is needed on both ranks. The first element on the second rank is the high nibble of the byte shared with channel 32. An offset-only view starting at that byte as low-first is wrong. Either repack using global logical indices and duplicate the original scale, support an explicit origin and lane offset with proven legal accesses, or reject the cut. Assert inverse round-trip for channels 31, 32, 33, 63 and 64, including a nonzero sentinel in every legal boundary lane.

**An executable comparison would report** the full resolved slice map as a stable digest plus a human-readable first difference. A launch using an online conversion counts separately even if the original repository ID is unchanged. Record the effective recipe as well as requested flags. [Qwen4 on AMD](https://recipes.vllm.ai/Qwen/Qwen4-35B-A3B) is a real case where an FP8 checkpoint can execute MXFP4 routed experts.
