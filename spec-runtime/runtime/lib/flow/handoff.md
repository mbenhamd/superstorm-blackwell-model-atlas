[Parent lifecycle](parent.md) · [Task contracts](../schema/task-contracts.md) · [Last use](../state/last-use.md) · [Receipt fixture](../../../tests/conformance/transfer_contracts.cpp) · [Design review](../../../architecture/execution.md)

# Pass a result between stages without losing its meaning or its owner

**Decision.** Define the result first. Select a shared read, materialized copy or independent computation when binding the producer to each consumer. Keep the processing record, ownership transfer and public result separate. A single tensor pointer, progress counter and preemption flag in the report's ticket cannot answer all three questions.

## 1. Check what actually reached the model

The [inspected Qwen3-VL-Embedding script](https://huggingface.co/Qwen/Qwen3-VL-Embedding-2B/blob/5d57766937d093eb57ad6317c145e59e1c2833ac/scripts/qwen3_vl_embedding.py#L435-L465) has an exception branch in `_preprocess_inputs` that clears media and renders placeholder text. A single requested image can leave a one-row text input. A vector length check alone would miss this substitution if the rest of the path succeeds. The scope is that script and branch. No deployed service behavior was measured.

Keep the following evidence in the owning stage record. Carry a checked ID through `WorkItem` and bind its immutable projection at issue. Use the existing [placement and visibility contract](../../tasks/multimodal/README.md).

| Phase | Evidence | Refuse or isolate when |
| --- | --- | --- |
| At intake | Parent, item, role, requested input mode, ordered occurrences, source digest or immutable source generation, authorized sharing scope, allowed transforms and truncation | A required source is missing, a text-only fallback was never requested or an occurrence is outside the profile |
| After preprocessing | For each occurrence, actual source consumed, transform version, selected frames or page coordinates, shape, valid row ranges, placeholders and inverse map | Any source became a sentinel, a crop was lost or a row range points outside the approved output |
| At binding | Versioned producer receipt, exact consumed regions, destination item and ordinal, attention relation and position transform, task and space IDs | The kernel received another item's feature rows or omitted an input. An input may fan out only under an explicit rule. |
| At publication | Verified full chain, eligible terminal status, correct head and result count, fresh attempt and inverse scatter | A cancelled or superseded attempt arrives, the input set differs or the output is partial under an atomic vector profile |

Evidence must originate from the actual transform and binding paths. Echoing the request metadata is insufficient. Verify controlled reference cases by changing a single image, replacing it with a distinct crop, reordering duplicate inputs, dropping the processor output and comparing actual feature rows with independent reference taps. For an opaque specialist unable to attest consumption, require a validated wrapper or keep this stricter capability unavailable. A matching digest does not prove that a defective kernel used its input.

**Bounded example.** Three required positions have source identifiers A, A, B and consecutive three-row ranges. Repeat a six-entry alphabet containing the correct three tuples and three bad ones zero through four times. Of 1,555 traces, 216 have length three and only one matches exactly. That is 215 false accepts under a count-only check for this artificial set. The [test](../../../tests/check_extensions.py) compares independent field checks against literal equality. Apply a verified inverse permutation before this check. Equal A payloads may share feature computation while retaining two occurrence IDs. Real profiles may use ragged or empty ranges with their own explicit rules.

If a packed processor fails without identifying the affected item, invalidate all dependent associations in that invocation. Charge any bounded split-and-retry as new attempts. Do not retry an already exposed result. On a scan-to-index request, preserve a finalized page event where the profile permits it, suppress the bad vector, and let the indexing application decide how to handle the absent record. An explicit text query carries its own role, modality and coverage record. It can share the same space ID with visual results only under a [qualified paired profile](../../tasks/embedding/README.md). Never substitute it for a failed image.

## 2. Choose a transfer with a progress guarantee

| Candidate | Eligibility before permission | Cost or failure the planner must price |
| --- | --- | --- |
| Read from existing storage | Same interpretation, accessible location, approved layout, immutable source through the last consumer, closed future write rights and legal ordering | A tiny slice can retain a full page, decoder surface or graph binding. Cross-process use needs tested import and validity in that process. |
| Copy into owned storage | Source pinned through transfer, exact range validated, destination precharged, ready evidence before reads, equivalent transformation | Temporary simultaneous residency and traffic. A queued copy can delay a critical collective. Price the link and destination reader separately. |
| Recompute | Approved replay, immutable inputs retained, quality and deterministic requirements met, bounded compute and scratch | Can require original media or a fresh model pass. Reject after the replay source is gone. |
| Decline or isolate | No option preserves semantics, reachable progress or capacity | Use bounded backpressure, a qualified specialist or a named failure before issue. |

**Why a copy can improve progress.** Assume a 64 MiB decoder surface and a separate 4 MiB output pool. A reader needs one 4 MiB crop until tick ten in either plan, with the original ready at tick zero. The next page needs the sole surface at tick two. If the read aliases the surface, reuse waits until tick ten. If copying finishes at tick one with all other uses closed, the surface is free by tick two. For this one crop, retained source-plus-output occupancy through tick ten is 640 versus 64 + 40 = 104 MiB·ticks. Copying raises the instantaneous peak from 64 to 68 MiB, before any new page. This advantage disappears if the original still has another long-lived reader. A shared capacity of only 64 MiB also makes the proposed copy infeasible. Track occupancy, peak, exposed delay and copied bytes independently.

## 3. Prove retirement on each physical range

In the [single-threaded host example](../../../tests/conformance/transfer_contracts.cpp) one operation has been issued. Each consumer is already authorized. All events are observed once in arbitrary order subject to W before D before H and W before P. These are guaranteed delivery edges for this fixture. A transport without ordered delivery must buffer and reconcile evidence. It cannot infer an earlier event from arrival order alone.

| Observation | Meaning |
| --- | --- |
| X | Parent cancels and the owners close all new ordinary grants. Previously delegated actions remain charged. |
| W | Producer has finished writing the source. |
| D | Copy finished reading the source and writing its distinct destination, or a shared read was made visible. |
| P | An independent peer has finished reading the original. |
| H | The last downstream reader has finished. It reads the copy or the original according to binding. |
| R | A separate replay right on the original has been revoked. Any earlier replay has drained. |

| Physical claim | Necessary observations, including implied predecessors | Earliest release |
| --- | --- | --- |
| Copied path, source | X W D P R | May precede H. Keep the old issue record so H can still retire the destination. |
| Copied path, destination | X W D H | May precede P or R. It owns no replay grant here. |
| Aliased path, one allocation | X W D P H R | No second allocation exists. Both logical names refer to the same bytes. |

**Witness W D P R X H.** Reassigning the original at X is legal after the copy. Doing so after a shared read was made visible overwrites bytes H still needs. Looking up H using only the source slot's current generation also loses the outstanding copied destination. Resolve it by immutable issue key. Reject a receipt delivered to a new issue, accept it once on the old one and keep the new issue unaffected. If future access remains open after client cancellation, X has not occurred in this model.

There are 90 valid orders. The four events W, D, P, H have three legal internal orders. Insert X and R in the other two positions in either order. The copy rule would release an aliased source early in 40 orders. Releasing it on X alone fails in 75. In 35 orders the separate destination can retire first. The remaining 15 end in X and both can retire then. These counts describe the finite case, without a probability model.

## Where the change goes

Use `sr_contract` for input obligations, `sr_pixels` or `sr_audio` for actual transformation evidence, `sr_plan` for legal transfer alternatives and `sr_flow` for expected membership and public completion. The replica verifies the concrete choice before granting. The rank stores local bindings and per-consumer last-use evidence. Cache grants, hardware surfaces, staging memory and external ownership need additional claims when present. The [issue protocol](../replica/issue-protocol.md) remains authoritative on refusal and ambiguous submission. A producer may emit many pieces under finite credits. Give each piece its own interval, one-shot receipt, destination and final use. One boolean streaming flag cannot describe a late or repeated piece.
