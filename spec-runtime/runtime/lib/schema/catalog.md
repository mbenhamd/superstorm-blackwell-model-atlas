[Home](../../../README.md) · [Operation effects](effects.md) · [Tensor mapping](tensor-view.md)

# The primitive registration contract

Use [fleet-specific primitives and falsifiers](fleet-primitives.md) to test whether these operations are granular enough. Follow a [real sparse selection](regions.md) through planning, fusion and rejection.

Make the smallest reusable unit a **versioned mathematical operation with explicit effects**. Kernel boundaries can combine or split these operations. The proposed names below convey scope and carry no binary stability promise.

| Family | Semantics that must survive lowering | Required negative test |
| --- | --- | --- |
| `linear`, `grouped_linear`, `norm` | Logical axes, reduction order class, epsilon placement, accumulation, scale and saturation, residual readers | Partial last scale group and a second reader of the residual |
| `position`, `kv_append`, `attention` | Query and key positions, partial rotation, GQA head mapping, masks, windows, soft cap, empty rows and attention scaling | Cross a page and window boundary in one chunk and permute the batch |
| `conv_update`, `delta_update` | Input history length, state precision, valid positions, reset, initial state and output boundary | Accept only the first proposal of a three-position update |
| `route`, `dispatch`, `expert`, `combine` | Bias for selection versus weight, tie rule, logical IDs, shared branch, duplicate and padding semantics | One hot expert and an empty destination with multiple experts per source row |
| `reduce`, `exchange`, `copy`, `convert` | Group, order, counts, layout changes, visibility, numeric reduction class and memory-space ownership | Lost peer, incompatible scales, capturing only part of a group |
| `logits_process`, `draw`, `verify` | Ordering of penalties and filters, allowed tokens, EOS, RNG range, residual distribution and accepted prefix | All tokens masked, ties, expired grammar state and duplicate retry |
| `pool`, `project`, `late_score` | Per-item valid spans, selected readout, normalization axis, dimensions and score direction | Let padding win a negative maximum or score a query against the wrong embedding space |
| `frame_encode`, `ctc_merge`, `transduce` | Sampling clock, overlaps, right context, carried label or predictor, blank and duration rules | A blank immediately before a chunk cut must affect the next label |
| `warp`, `place`, `scatter` | Ordered occurrences, coordinate transforms, valid coverage and consumer slot | Reorder equal-size images or reassemble crops by arrival |
| `detect`, `suppress`, `readout` | Polygon space, score ties, mask and output owner | Distinguish a valid empty page from a lost detector result |

These are operation contracts. The [task routines](task-contracts.md) decide which transforms, outputs and revisions count as success. The planner may fuse several operations while retaining an observable reference boundary.

## Worked operation contract for causal append

Inputs are positions for each valid row, Q with Hq heads, K and V with Hkv heads, an immutable history and exclusive private append slots. For grouped query attention in this variant Hq is divisible by Hkv. Query head h uses KV head floor(h / (Hq / Hkv)). The caller supplies already transformed Q and K. A contiguous history of length p followed by m new tokens produces row i attending keys 0 through p+i inclusive. A window of W total positions clips the start to max(0, p+i−W+1). Other masks require a different explicit predicate.

**Exact fixture.** Take p=3, m=2, all scores equal and scalar values 1, 2, 3, 4, 5. Full causal means are 2.5 and 3. With W=3 they are 3 and 4. A top-left causal implementation would produce 1 and 1.5 in the first case. Test physical pages in reverse order, one padded row, and a distinct sequence sharing the first page. Padded writes are forbidden. This fixture detects a mask origin error even when every shape passes.

A fused implementation may append private K and V and emit attention results in one call. It must declare when the next operation can read the append and when input buffers can retire. Publication remains the coordinator's decision. A split implementation has the same contract with explicit intermediate dependencies.

The [split-attention example](../../../bench/attention-merge.md) exercises the same query across two partitions. Record axis order and log base when partition summaries cross the implementation boundary. Its host tests narrow the next comparison and leave the device contract open.

## Extension review

Require an independent reference, legal and illegal shapes, numerical class, input and output layouts, alias and temporary proofs, dependency record, refusal behavior, differential tests on both providers and a measured fallback. Put only true semantic changes into a new operation version. Adding a faster tile size does not change model identity.
