[Design](../../../architecture/routes.md) · [OCR engines and papers](../../../research/engines/ocr.md) · [Tensor views](../../lib/schema/tensor-view.md) · [Issue ordering](../../../tests/conformance/issue-orders.md)

# From a scanned page to an ordered document

**Decision proposed for review.** Make the unit of success the document requested by the caller. A page may need zero, one or hundreds of model invocations. Its result has a coordinate system, completeness and provenance. The document may still require table continuation and reading order after all its pages finish. Start with a bounded page window, one owner of the document ledger, and three explicit task profiles. All examples are design fixtures. None qualifies an OCR checkpoint for deployment.

## Three profiles and the work each can promise

| Declared profile | Example control and stages | A successful result |
| --- | --- | --- |
| Localized lines | [PP-OCRv5 mobile detector](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det/blob/0d63e78e2b680928f6b1747d76a08db6e645efb7/config.json), polygon extraction, rectification, optional orientation, width-batched [recognizer](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec/tree/682f20538d8c086cb2128e5cfac775e6c4904e85), greedy CTC | Line transcription, source polygon, explicit order rule, recognition score type, accepted and rejected counts. No fabricated character boxes. |
| Structured document | PP-DocLayoutV4, bounded crops, [PaddleOCR-VL-1.8](https://huggingface.co/PaddlePaddle/PaddleOCR-VL-1.8/blob/104b2c073daf3dd0fa96d2f1eca46c5002f0e6f5/config.json) recognition by block type, structure validation, document reconstruction | Typed blocks with polygon and page references, reading order, table cells and continuation links within the requested scope. Preserve figure references and footnotes under the selected policy. |
| Whole-page transcription | [OvisOCR2](https://huggingface.co/ATH-MaaS/OvisOCR2/blob/a402051c75d5ef8461bae3bd6ebb623511d28237/config.json) page image, vision encoder, projected sequence, bounded autoregressive decode and parse | Ordered page content with page provenance. Require a separate verified grounding capability before offering polygons. |

A caller requests a profile, page range, output format and completeness rule. Bind every model, dictionary, renderer, preprocessing rule, prompt, output grammar, threshold and assembly policy to an immutable task revision. A machine-readable record of pages and blocks is canonical. Markdown and plain text are projections with explicit loss rules. A replacement that suppresses footnotes or turns an unreadable number into a model guess changes the result contract. See the [upstream defaults](../../../research/engines/ocr.md).

A concrete reuse test comes from the OvisOCR2 configuration above. It declares `Qwen3_5ForConditionalGeneration`, a 768-wide visual tower, 16-pixel patches and a 1,024-wide projection. Attempt a verified Qwen family import and the [shared media placement path](../multimodal/README.md) before introducing any OCR-specific model class. Keep page prompting, structural interpretation and document assembly under the task. The architecture string alone does not establish support.

## Proposed C++23 ownership

These are proposed source locations. Keep the high-fanout control logic off the rank. Keep document types out of the device ABI.

| Proposed path | Owns | Change that belongs here |
| --- | --- | --- |
| `adapters/ocr/input.cpp` | Page selection, image or PDF policy, renderer revision, source digest, declared limits, ingress cancellation | Preserve media box, crop box, user units, raster DPI, origin, rotation and page number through rendering. Define a separate native-text path if needed. |
| `tasks/ocr/profile.cpp` | `TaskSpec`, legal stages, bounded expansions, quality and terminal conditions | Add a verified math-block recognizer or disallow implicit fallback to plain text. |
| `tasks/ocr/geometry.cpp` | Frame chain, polygon clipping, crop manifests, spatial provenance | Introduce a verified camera correction or a tile-overlap rule. |
| `tasks/ocr/document.cpp` | Document-specific prerequisites, page and region identities, order and completion predicates. The generic parent ledger enforces attempts and publication. | Bound one document's outstanding crops, replacement attempts and unfinished page window. |
| `tasks/ocr/assemble.cpp` | Validated table structure, relation graph, adjacent-page joins and projections | Change heading hierarchy or continuation policy with a new revision. |
| `models/ppocr/` and `models/paddleocr_vl/` | Pure `ModelSpec` builders, tensor roles, dictionary or image grid law, output head and model-specific numerical semantics | Add an exporter by mapping weights to verified [roles](../../lib/artifact/weight-walker.md). A changed blank index or patch merger needs a new semantic revision. |
| `lib/plan/`, `lib/policy/`, `lib/replica/`, `lib/rank/` | Prepared `ExecutionPlan`, compatible scheduling, permission for a sealed `StepPlan`, device issue and last-use evidence | Select a valid width bucket or packed vision shape using typed demands. Keep reading order outside all four. |
| `providers/cuda/` and `providers/hip/` | Qualified operator implementations and fused regions | Replace resize plus normalization or the packed vision path under the same externally visible contracts. |

For a first vertical slice, use ordinary value records and concrete functions. The following signatures are illustrative internal interfaces. The methods run on the document owner. Each operation either commits all validated changes to the ledger or leaves it unchanged.

```cpp
struct ChildKey {
    RequestId parent;
    Generation generation;
    StageId stage;
    PageRegionPath path;
    Revision revision;
    Attempt attempt;
};

class Document {
public:
    [[nodiscard]] std::expected<void, Fault>
    seal(DocumentPageKey, RegionManifest&&);

    [[nodiscard]] std::expected<WorkItem, Fault>
    ready(ChildKey);

    [[nodiscard]] std::expected<void, Fault>
    bind_attempt(ChildKey, IssueId);

    [[nodiscard]] std::expected<Disposition, Fault>
    accept(ChildKey, IssueId, OwnedOutput&&);

    [[nodiscard]] std::expected<std::optional<ResultEvent>, Fault>
    next_committed();
};
```

`DocumentPageKey` binds parent ID, generation and source page ordinal. The rank's physical page has a separate identity. `ready` creates a candidate before batching. After the replica reserves resources, bind every child to the proposed issue before any launch can escape. On refusal, close that binding with its issue, then use a fresh attempt. Only the replica can authorize. `PageRegionPath` names source page, tile if needed and canonical region ordinal with bounded depth. The revision covers stage inputs and the sealed manifest. Validate a result against both current key and issued work. An accepted result owns its storage or copies into a precharged result arena before queuing. A stale completion is discarded logically and still routed to its own issue for resource retirement. An error path returns unused reservation credit once. No callback captures a borrowed crop view beyond the lifetime of its lease.

## The document graph and its two joins

```mermaid
flowchart TD
    R[Render page] --> L[Locate blocks]
    R --> P[Decode whole page]
    L --> M[Seal region manifest]
    M --> T[Recognize lines]
    M --> V[Decode structured regions]
    M --> E[Record empty or skipped regions]
    T --> J[Join page by child key]
    V --> J
    E --> J
    P --> J
    J --> D[Resolve document relations]
    D --> O[Commit ordered output]
```

Only the branches declared in the profile run. A whole-page profile seals one page child. A detector returns a bounded proposal set. Resolve tile overlaps in page coordinates before assigning ordinals, with an explicit same-class overlap rule, confidence tie break and stable source index. Combining fragments requires a separate rule from suppressing duplicates. A line repeated on two pages is two occurrences even when crop bytes are identical.

1. **Open.** Resolve the page interval and record every expected page before issuing work. Check compressed size, decoded dimensions, stride, expanded bytes, page count, rendering time and output limits. Rasterize in a bounded worker. Defer distant pages. Reserve enough progress capacity for one admitted page to finish, including result storage.
2. **Seal.** Stage detector candidates in a capped buffer with overflow evidence. Validate geometry, apply versioned filtering and record every accepted, suppressed or unsupported proposal and reason. Seal the exact child set and a completion bitmap. A valid zero-proposal page yields a detected-empty status. A failed detector or exceeded cap cannot take that branch.
3. **Dispatch.** A ready `WorkItem` consumes a per-document credit and a global resource reservation. Admit small waves and schedule compatible crops across pages. Keep the parent raster or an owned copy until its last crop read. If one crop exceeds every approved bucket, return a typed failure. Never shrink it silently.
4. **Join page.** The first valid completion of the active attempt fills exactly one slot. A duplicate cannot decrement the outstanding count again. An expired attempt loses publication rights before retry. A retry requires a fresh issue, independent capacity and safe inputs. Retain the old claims until retirement or proved isolation. An uncertain launch can quarantine the entire group. A conflicting duplicate raises a fault. A timeout explicitly records unresolved children. Stop producing new work on cancellation, revoke descendants and drain device use independently.
5. **Join document.** Resolve sibling precedence with a stable tie break. Detect cycles, dangling references, impossible row spans and missing pages. Require an explicit ambiguous-order result or fail under strict policy. A cross-page table stores source block IDs for each segment. For global hierarchy, hold final output until the full relation pass. For page-only output, emit only the contiguous committed prefix through `ResultEvent`.

**Reordering test.** Page 7 has a line A and table B, page 8 has line C, page 9 is detected empty. Return C, A, duplicate A, an expired B attempt and then the valid replacement B. Before the last arrival only one slot on page 7 is filled. In page mode emit 7, 8, 9 in that order. In document mode wait for the table-continuation check. Remove B's valid return and expire the document. Strict mode fails. An explicitly partial profile must list B as missing on page 7 and preserve 8 and 9 with their original page numbers. Charge the held pages to the reorder buffer throughout. Reserve room for the oldest unfinished page so a full buffer cannot strand it.

## Primitive boundaries and batch compatibility

| Operation and type | Invariant to test | Admission driver |
| --- | --- | --- |
| DB probability map → polygons | Pin mask comparison, contour ordering, box score, expansion, min side, rounding and clipping. Reject overflow before a truncated candidate list looks complete. | Map dimensions, contour count, vertices and host scratch |
| Crop or warp → image view plus frame map | Record transform direction, sampling grid, interpolation, border, channel order, pad value and valid extent. A singular or non-finite map is an error. | Source lease, destination shape, row pitch, warp workspace |
| Line image → CTC scores → symbols | Bind model, dictionary, blank, timestep law, confidence reducer, direction and spaces. Compare each width to its reference preprocessing. | Physical padded width, valid steps per row, vocabulary, logits scratch |
| Region image → packed vision sequence → prompt span | Preserve per-image attention boundaries, grid orientation, projected length and position resets. | Pixels, patches, largest segment, projected tokens and temporary buffers |
| Prompt → bounded structured output | Use the [shared decode contract](../../lib/replica/decode-contract.md). Retain table structure tokens, enforce grammar and distinguish truncation from successful parse. | Decoder state, prompt and output caps, stop rule and parsed bytes |

`BatchContract` requires the same legal model revision, numerical envelope, operator layout, state mode and valid shape family. Keep an explicit inverse permutation to child keys. Policies may vary per row only if every affected operation can honor them independently. A shared vision pass can feed separate table and prose decoder batches. Keep them separate whenever special-token handling is batch-wide. Distinguish the encoder's patch budget from the decoder's token budget. [Packed example](../../../research/engines/ocr.md)

A page count alone bounds none of these resources. Reserve host and device bytes separately with checked sums over live allocations, including rendered surfaces, detector maps, padded crops, decoder state, workspaces, queued results and overlap. Count each shared allocation once with all readers. A wave returns compute slots after its issue, while a late reader can still pin its inputs. Keep CPU assembly runnable independently of GPU credits. When credits are exhausted, stop opening pages before holding a worker that the oldest page needs.

## Checked fixture for a rotated page

This synthetic fixture uses continuous **pixel edges**, width before height, origin at top left and y increasing down. Rectangles are half-open. Boundary vertices may lie exactly at the exclusive edge. Sampling at pixel centers requires a separate half-pixel convention. All steps below operate on geometry.

| Frame | Forward rule | Valid extent |
| --- | --- | --- |
| Source raster | `(x,y)` | 1200 × 1600 |
| Quarter turn clockwise | `(1600 − y, x)` | 1600 × 1200 |
| Detector input | Half scale, then add `(20,30)` | Content from `(20,30)` to `(820,630)` inside 840 × 660 |
| Region | Subtract detector-space crop origin `(120,430)` | 400 × 100 |
| Recognition | Multiply both axes by `12/25`, pad only at right | 192 × 48 valid in 256 × 48 |

For a recognition vertex `(u,v)`, the inverse is `x = 800 + 25v/6`, `y = 1400 − 25u/6`. The quad `(12,6) (108,6) (108,42) (12,42)` maps in order to `(825,1350) (825,950) (975,950) (975,1350)`. A box entirely in `[192,256)` is padding and cannot yield evidence of page text. Clip a partially intersecting polygon in its valid frame first and report clipping. Preserve vertices through rotation. Convert to an enclosing integer rectangle only at a consumer that requires it.

An exact rational arithmetic check of the inverse followed by the forward chain returned the starting vertex for **9,457 of 9,457** integer edge pairs, with `u = 0…192` and `v = 0…48`. This checks the coordinate law. A provider still has to match sampled pixel values on checkerboards and fine strokes. A nonlinear dewarp needs a stored inverse mapping and an approximation bound along curved edges before claiming localized output.

**Second check.** For a profile with seven valid CTC timesteps, the padded row `A A blank A B B blank X` yields `AAB`. Selected zero-based indices are 0, 3 and 4. Selected probabilities 0.90, 0.70 and 0.95 yield mean 0.85. Removing blanks before collapsing runs loses the second A. Reading the padded eighth step appends X. The selected mean is a recognizer statistic, never a calibrated probability that the document is correct. The valid length must come from the verified model rule. A family that decodes the full padded output requires its own reference.

## Release evidence

Run the same cases on B300 and MI355X. Use independent CPU geometry and CTC references, exact page and child identities, and fixed task-level quality margins. Compare detector maps around thresholds, final polygon matching, character and word error by script, exact identifiers, missing and invented text, table structure and cell content, formula fidelity, reading order and page continuation. Include empty, sideways, skewed, mixed-direction, handwritten and dense documents, interrupted runs and near-cap inputs. Check both raw blocks and rendered output.

Time upload to first committed page and final document separately. Publish successful quality-qualified pages and documents per second, tail latency by page count, rejection and partial rates, peak pinned and device bytes, CPU queueing, wasted padding, old-attempt work and cost per accepted page. A failed or partial document stays in the offered denominator. Report rendering-inclusive and pre-rendered runs separately. A win on either GPU requires comparable outputs and no unapproved degradation for co-resident text, speech or embedding traffic.
