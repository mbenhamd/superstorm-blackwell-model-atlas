[Design](../../../architecture/routes.md) · [Engine and paper review](../../../research/engines/multimodal.md) · [Fleet](../../../models/fleet/README.md) · [Common primitives](../../lib/schema/fleet-primitives.md)

# Compile the media placement before admitting the prompt

**Decision proposal.** Represent multimodal input as ordered occurrences with explicit source rows, decoder positions and attention visibility. Start with exact image insertion on [Gemma 4 rows 20 and 21](../../../models/fleet/gemma.md), then exercise mixed images and video on [Qwen row 12](../../../models/fleet/qwen.md). Use a separate cross-attention model to challenge the interface. These are conformance targets. Neither device has been qualified here.

Keep the response type independent of the media. A page may feed generation, transcription of printed text, a structured extraction or pooling. The same image tower can feed these tasks **only through a declared output tap**. A pooled visual embedding, the projector output consumed by a language model and a generated caption each require their own oracle.

## Add a model without a scheduler branch

These locations describe proposed source ownership within the [build boundaries](../../../architecture/skeleton.md). The records below are fields of the existing [three plans](../../../architecture/concepts.md).

| Proposed home | What the contributor supplies | Check before the next stage |
| --- | --- | --- |
| `adapters/media/` and `processors/vision/` | The adapter validates and decodes bounded inputs. The processor applies declared orientation, color conversion, timestamps, frame selection and resampling. Preserve occurrence order even if reads finish out of order. | Bound compressed bytes, decoded pixels, duration, frame count and scratch before expansion. Verify a rotated non-square image and a variable-rate clip. |
| `tasks/multimodal/` | Assemble a placement from verified occurrence and grid records. Expose compatible feature references and required cuts to generation, retrieval or OCR. | Verify each required occurrence exactly once, including duplicate content with distinct roles. |
| `models/{family}/` | Versioned processor and tokenizer assets, template, exact resize and padding arithmetic, channel statistics, placeholder rules, encoder graph, selected layers, merge order, projector, position and mask laws in `ModelSpec` | Match the publisher's processor on rendered IDs, pixels or patches, grids, selected frame times and valid-row counts. Check tower and connector weights separately from text quantization. |
| `lib/schema/` and `lib/plan/` | Typed operations and shape bounds. Lower into guarded regions, legal cuts, scratch limits and output layouts in `ExecutionPlan`. | Demonstrate a split reference for each proposed fusion. Bound intermediate tensors before enqueue. |
| `lib/policy/` and `lib/replica/` | Schedule ready dependencies, reserve bytes, rows and communication, seal occurrence maps and leases in `StepPlan` | Reject inconsistent counts, unsupported masks, missing providers or an indivisible span larger than every admitted bucket. |
| `providers/{cuda,hip}/` | Encoder, projector, scatter, cross attention, mask and capture implementations | Replay the same fixtures on B300 and MI355X. Qualify performance independently. |

Repeat the artifact review when the template, processor defaults or encoder changes. [Row 12](https://huggingface.co/Qwen/Qwen3.8-27B-FP8/blob/10b09acb2fdc08d52017d17c1e3d42845fba3f4f/config.json) and [row 15](https://huggingface.co/Qwen/Qwen4-35B-A3B-FP8/blob/fd5053e6541c4ea28b49c71a7a631c6ee4750cdb/config.json) both declare a 16-pixel patch, temporal patch size two, two-by-two spatial merge and a 1,152-wide visual tower. Their projected widths are **5,120 and 2,048**. Identical pixel dimensions and token IDs cannot certify reuse across the projector. A shared preprocessing result still requires identical processor evidence.

## What the primitives mean

| Operation | Typed inputs and observable result | Invalid shortcut |
| --- | --- | --- |
| Patch and group | Valid pixels or samples, grid, padding, temporal grouping and ordering yield encoder rows with item-local coordinates and validity | Treat padded frames as new evidence or flatten before applying the merge permutation |
| Encode and project | Independent item segments, tower mask, selected hidden layers and connector weights yield ordered rows or several layer-specific views | Let packed examples see one another or assume the final encoder layer is always the selected tap |
| Expand and place | Rendered IDs plus explicit source occurrences yield decoder IDs, role tags, immutable slot intervals and row gathers | Replace timestamp, separator or literal user text matching a marker ID |
| Assign positions | Grid, role runs, position law and incoming cursor yield each axis per row and the cursor for continuation | Use the number of KV entries as the rotary cursor |
| Resolve visibility | Per-layer causal or window predicate plus same-group exceptions or source intervals yield the allowed query-key pairs and empty-row law | Apply an image exception to all layers, all images, or every modality |
| Bind cross memory | Separate source segments and per-layer projections yield read-only K/V leases and a query-to-source visibility map | Advance decoder self-history by the encoder row count |

Every occurrence has a request-local ordinal and one or more ordered subspans. Repeating an image twice can produce one feature allocation and two placements. For insertion, store a bit per expanded slot and the count `P(i)` of set bits strictly before slot `i`. A decoder interval `[a,b)` consumes feature indices `[P(a),P(b))` in the ordered gather. Validate source bounds, width, row counts, exclusive destinations and coverage. Keep the permutation from sorted encoder batches back to logical occurrences. Preserve all text embeddings at unset bits.

## Worked case A · one photo and two video grids

Use the [Qwen3.5-family position rule](https://github.com/huggingface/transformers/blob/049d2bf1220747b6d39e2a978b9f5fe0defa1dca/src/transformers/models/qwen3_5/modeling_qwen3_5.py#L1433-L1490) as a candidate oracle for row 12. This **synthetic post-processor fixture** fixes text run lengths, including delimiters and separately tokenized timestamps. Real text lengths must come from the pinned tokenizer. A photo grid `(1,4,6)` and a video grid `(2,4,4)` use temporal, height and width order. The temporal dimension already counts patch groups. Split the video into timestamp-separated grids. Apply spatial merge 2, without pruning.

| Run | Decoder slots | Gathered feature rows | Incoming → outgoing position cursor |
| --- | --- | --- | --- |
| Text and image start | [0,3) | none | 0 → 3 |
| Photo, 2 × 3 | [3,9) | [0,6) | 3 → 6 |
| Text and time | [9,14) | none | 6 → 11 |
| Video group 0, 2 × 2 | [14,18) | [6,10) | 11 → 13 |
| Delimiters and time | [18,22) | none | 13 → 17 |
| Video group 1, 2 × 2 | [22,26) | [10,14) | 17 → 19 |
| Text | [26,28) | none | 19 → 21 |

For a single grid starting at `p`, emit triples `(p,p+r,p+c)` in row-major order. Advance by the larger merged side. Text consumes one per slot on each axis. The final photo row is `(3,4,5)`. The next generated position starts at **21** despite 28 decoder slots. Persist the signed delta **−7** with the correct state boundary. A transposed photo preserves count and delta but changes the coordinate sequence. Test both. A prefix ending after slot 17 has cursor 13 and delta −5, so reusing the final delta there also fails.

**Analytical check performed.** Enumerating all 435 half-open intervals including the empty ones matched prefix counts against direct selection from the 14 feature destinations. Of 406 nonempty intervals, 331 contain both text and media. For instance `[7,16)` spans nine decoder slots yet consumes just four feature rows `[4,8)`. The enumeration validates indexing only. It grants no permission to split a particular attention group.

## Worked case B · an illegal image split

[Row 20](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-block/blob/ac255bc2920563b4b0b43da9fa87347505973b31/config.json) and [row 21](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-dynamic/blob/9840c96b882fde8a2bfa8f12dcf72912603e7202/config.json) have a 16-pixel patch, pooling factor three and default budget 280. With [resizing disabled](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/gemma4_mm.py#L437-L466), height 96 and width 144 give 54 patches, **six** soft tokens and eight decoder slots including the two delimiters. Reject width 145 in this mode. The learned text and vision behavior must still be checked with the actual checkpoint.

Consider an isolated attention fixture beginning with the start delimiter followed by six image rows and an end delimiter. Use equal scores, value 1 at the last image row and 0 elsewhere. Under the [sliding-layer group exception](https://github.com/huggingface/transformers/blob/049d2bf1220747b6d39e2a978b9f5fe0defa1dca/src/transformers/models/gemma4/modeling_gemma4.py#L2126-L2145), the first image query sees the start and all six rows. Its answer is **1/7**. The full causal layer answers **0**. Splitting after image row three and treating the first chunk as causal also gives zero, and no later append repairs its earlier activation.

Reserve the complete six-row group before launch. A cache offering only its first three rows is unusable by the initial implementation. Retreat to the preceding complete [restart boundary](../../lib/state/restart-sets.md) and replay the group. Larger implementations may tile the kernel if every query sees the complete allowed set before downstream computation. A scheduler cut and a kernel tile have different proof obligations.

## Worked case C · a separate visual memory

Use [Mllama's processor](https://github.com/huggingface/transformers/blob/049d2bf1220747b6d39e2a978b9f5fe0defa1dca/src/transformers/models/mllama/processing_mllama.py#L56-L79) as a structural control outside the fleet. For seven decoder IDs with image markers at 1, 2 and 5, visibility intervals by image are `[1,5)`, `[2,5)` and `[5,7)`. At decoder row 3, expose the valid tiles of the first **two** images. At row 5 expose only the third. Keep padded tiles invisible. Probe row 0 using the reference's all-masked behavior, including the gated residual path. Test extending the conversation with a new image and verify earlier source ownership and decoder masks separately. No fleet support follows from this control.

## Residency, cancellation and release

- **Cache in stages.** Namespace by authorized sharing domain. Key processor output by content digest, transform version and resolved arguments including sampled times. Key projected features additionally by tower and adapter weights, selected layers, projector, numerical mode and layout. Cross K/V adds layer projection identity. Decoder reuse additionally binds the prior prefix, ordered placements, roles, positions, visible groups and all recurrent state. A changed question preceding an image can keep its independent visual features while invalidating all downstream self K/V.
- **Schedule in stages.** Reserve decoded host bytes, valid and padded patch work, encoder scratch and destination feature bytes before dispatch. Gate prefill on actual readiness and charge expanded slots and decoder state separately. Bound the outstanding bytes held by completed encoders, reserve service for ongoing decode and age waiting media jobs. If the head item cannot fit even in an empty legal batch, refuse it before queueing. Co-location is the baseline. Price remote transfer and destination waits before splitting devices.
- **Retire by reader.** Canceling one occurrence removes only its demand. A coalesced producer can still have other waiters. Retain every reader lease until its final fence, including remote transfer and scatter. Release insertion features after their final consumer unless explicitly cached. Cross-memory readers can remain through decode. Follow the [issue protocol](../../lib/replica/issue-protocol.md) on partial submission.
- **Prove both providers.** Compare exact frame indices, tags, maps, triples and masks before comparing floating-point intermediate activations and logits under the agreed envelope. Change aspect ratio while keeping row count constant during graph replay. Exercise mixed text-only and media batches, empty local encoder work, repeated images, swapped arrival order, a cancelled waiter and a missing projector. Check the effective mask in the selected kernel on each device. Count every semantic decline. The [source review](../../../research/engines/multimodal.md) supplies the observed failure modes and experimental controls.
