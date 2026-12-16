[Task routes](../../../architecture/routes.md) · [Skeleton](../../../architecture/skeleton.md) · [Parent lifecycle](../flow/parent.md) · [C++ contracts](../../engineering/cpp/task-boundary.md)

# Separate what a model computes from what a client buys

A compatible input is only one part of a serving promise. A page may be passed to a multimodal decoder, a layout detector, a visual retriever or a transcription pipeline. The same bytes do not establish the same transformation, expected output or definition of success. Keep these questions separate in code and in qualification.

## What must be fixed, and when

| Contract | Author and time | Minimum contents | Must stay outside |
| --- | --- | --- | --- |
| Artifact manifest | Loader, before preparation | Immutable byte set, processor, dictionary, tokenizer, template, adapter or head, provenance and permissible use reviewed for the intended deployment | Automatic execution of repository code or an assumption that all weights under one name are interchangeable |
| `ModelSpec` | Family reader, once per semantic revision | Named inputs and output taps, typed operations and effects, attention topology, numeric obligations, logical positions and versioned state roles | Client protocol, business priority and live addresses |
| `TaskSpec` | Task author, once per approved profile | Typed ports, required taps, transforms, states, action vocabulary, expansion and flush limits, legal partial output and success predicate | Device choice, actual work counts, raw client callbacks |
| `ExecutionPlan` | Planner, per target and deployment | Verified mapping from each action to regions, allowed shape and mask classes, processor bindings, batch contract, maximum live output, state, scratch, collective and fallback obligations | Parent or tenant-specific mutable state |
| `WorkItem` | Parent owner, once for a ready action | Stage, request and generation, child path, revision, attempt, immutable input references and spans, predecessor proof, demand, due time, result bound and routing key | Permission to allocate, launch or publish |
| `StepPlan` | Replica, once per attempt to issue | Compatible members, validated row-to-owner scatter, all actual dimensions and generations, ordered group projections, leases and one permission decision | Arbitrary addition of work after sealing |
| `ResultEvent` | Parent owner, after result validation | Stream generation, monotonic event ID, channel, kind, replacement base if applicable, item or source span, owned payload, finality and diagnostic scope | A claim that all device or transport use has ended |

There are still [three device planning records](../../../architecture/concepts.md). A task describes permitted interactions with a model or several models. A work item is a candidate for admission. A result event belongs to the output path. None requires a new device compiler. A one-item, one-stage operation can run through the same owner without extra IPC.

## Five core task families and their execution owners

The [HTTP profile map](../../adapters/http/profiles.csv) separates the client operation from its execution owner. E05 ranks indexed pairs through the embedding owner. It returns a declared scalar per pair and cannot substitute for a dense vector. X01 is a composition of OCR and embedding under one parent. M04 binds precomputed acoustic codes to a generation consumer and cannot accept a waveform. Neither X01 nor M04 has a public wire binding in this proposal.

| Profile | Native progress unit | Permitted action sequence | State that must survive | Committed product |
| --- | --- | --- | --- | --- |
| [Generation](../../tasks/generation/README.md) | Valid positions and accepted IDs | Render, prefill, decode or verify, repeat to stop | K/V or hybrid state, parser, sampler, byte suffix, pending IDs | Ordered text or tool events and finish reason |
| [Embedding](../../tasks/embedding/README.md) | Original item ordinal and head | Process, encode, select or reduce, transform, scatter | Usually no session. A result arena lives until handoff. | One result for each requested item and head in its named space, or an explicit pair score |
| [Speech recognition](../../tasks/speech/README.md) | Consumed samples, produced frames and finalized segments | Process, encode, optional symbol steps, revise, flush | Signal carry, predictor, alignment and revision lineage where required | Final transcript or versioned segments with the promised timing precision |
| [OCR](../../tasks/ocr/README.md) | Page, region and layout edge | Render, detect or encode directly, expand, recognize, join, reconstruct | Transform chain, sealed membership, result slots and page order | Text or validated structure, with requested coordinates and completeness |
| [Multimodal input](../../tasks/multimodal/README.md) | Occurrence, feature row, visibility span and consumer position | Decode media, process, encode, project, insert or cross-attend, then run a consumer | Feature and position maps, optional cross memory, independent consumer state | The consuming task defines the result. A placement is not a public answer. |

The initial media module is reusable input composition. Offer image or video understanding only for a qualified task and processor. An image or clip generator has its own terminal rule, quality test and resource plan. Audio accompanying a clip does not qualify speech synthesis.

### Image and video outputs

[Image and video generation](../../tasks/visual/README.md) exercise a different output contract. The task advances a numerical schedule, retains sufficient solver and conditioning history, then seals every required pixel, frame and audio interval. The [job owner](../../../rfc/0004-media-jobs.md) separately controls durable publication, authorization and download. Use the same versioned state and finite action vocabulary. An approved update can expose a [legal yield](../policy/yield-budget.md) after execution. Each producer must now bind [what it actually consumed](../flow/handoff.md) to the expected item and transform before any public result is eligible.

## Keep the execution vocabulary finite

A task transition receives a read-only snapshot and a validated event. It can request a bounded batch of actions, seal an expected set, wait for a named input, propose an output revision or finish. The parent applies or refuses the change transactionally. No task callback receives a device handle, a rank queue or arbitrary access to another parent's state. Expensive transforms run outside the owner loop under their own credit. Use ordinary compiled routines behind a startup-selected function table. Do not interpret a general programming language in the hot path.

| Execution pattern | Shared primitive and observable law | Cases requiring different logic |
| --- | --- | --- |
| Map one item or a packed list | Typed lengths, valid rows, offsets, masks and inverse scatter. Packing cannot leak context. | Bidirectional embedding over a whole item and causal prompt processing need distinct visibility. |
| Advance sequence state | Read version, advance by newly consumed interval, publish a private successor and retain earlier versions until resolved. | Recurrent speech may emit multiple symbols with zero input advance. Text decode may accept a pending ID without a new forward. Each action needs a finite progress bound. |
| Condition on external memory | Explicit producer, projected coordinates, consumer mask, version and read lifetime | Whisper cross-attention, interleaved image tokens and separately addressable image memory have different dependencies. |
| Reduce or select | Name the reduction axes, order class, normalization, empty behavior, valid indices and output representation. | CLS, last valid, masked mean, box suppression, top-k and late interaction cannot be substituted based on output width. |
| Expand and join | Produce a checked, bounded manifest. Schedule children separately and gather by full child identity. | Page reading order is independent of receipt order. Sparse experts execute under collective order inside an issue. The document owner cannot schedule individual experts. |
| Emit, revise, flush | Own bytes or a retained reference. Specify whether the next event appends, replaces a provisional span, finalizes a segment or terminates the parent. | Never translate a provisional edit to an append-only delta. Silence and empty detection still close explicitly. |

Keep tensor operations in `sr_math`, host transitions in task modules and scheduling facts in `sr_work`. For example, greedy CTC collapse is reusable across speech and OCR on **fixed ordered valid logits** under matching blank and collapse laws. The register of the last raw ID survives a legal chunk boundary and resets between unrelated lines. A blank advances that register. Equal labels on either side of a blank must survive as two outputs. The shared primitive returns ID provenance. Speech owns time alignment and OCR owns geometry. Moving a chunk boundary into a bidirectional encoder is a separate equivalence claim.

## BatchContract is a proof obligation

**Necessary checks.** Match or explicitly support heterogeneity for the action implementation, artifact and active adapter bindings, numerical policy, device group, graph bucket, row separation, allowed state layout, output heads, strides, and required reduction order. Check actual partitions and any indivisible image spans. Dynamic lengths need checked offsets, valid masks and bounded inverse maps. Independent parents may share a launch only where isolation is permitted. Cross-request state reuse has a stronger, separate authorization check.

**Resource test.** Resolve the selected padded shape, overlapping live inputs, workspace, temporary outputs, consumer leases, pinned host bytes and outstanding response credit. Charge the real peak per pool under the chosen schedule. A batch that fits at the input may overflow its output. Ten 512-row token embeddings at 128 channels and two bytes per element require 1,310,720 output bytes, compared with 2,560 bytes for ten pooled vectors at that width. Neither figure includes offsets, serialization or concurrent copies. A single 1 MiB return slot accepts only the pooled example unless a bounded split result is authorized.

**State test.** Use a scalar restart boundary only for producers with the same coordinate system and lineage. A speech resume point is a tuple of source coverage, feature phase, state version and transcript frontier. A document resume point includes a manifest and a set of accepted children. Neither has a meaningful minimum shared token depth. No general cache key called “prefix” should cross these boundaries.

**Actual implementation choice.** A checked variant of small host records works for the public task layer. The policy sees fixed-width demand and IDs plus bounded offsets to exceptional constraints. A provider sees already selected regions, access modes and lease-bound buffers. Keep variable-size metadata in owner-managed tables. Test a new task by proving the existing scheduler can reject an illegal batch without importing its type.

## One new family, one new format or one new task?

1. If only bytes or metadata change, update inventory, frozen fixtures and qualification identity. Reuse an existing reader only when its explicit signature still matches.
2. If the weight layout changes, edit the format reader and slice tests. A Quark export can change precision eligibility without changing the generation contract.
3. If layers or masks change, add a family recipe. Add an operation only if its law cannot be composed from current ones. Bind both providers to a reference or refuse that profile.
4. If the user-visible meaning changes, add or revise the task. Reusing the same encoder for a ranking score requires a trained or specified head, paired input formatting, a score law and independent ranking evidence.
5. If only physical execution changes, edit a provider or placement policy. A new kernel must meet the existing output and state rules. A lossy change creates a separately named profile.

A checkpoint can trigger multiple steps. The [fleet audit](../../../models/fleet/task-audit.md) supplies a concrete decision for every original artifact. The [qualification plan](../../../bench/tasks.md) adds specialist challengers without modifying the original dataset counts.
