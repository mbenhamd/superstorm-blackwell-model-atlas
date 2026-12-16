[Source layout](skeleton.md) · [Request records](../runtime/lib/schema/task-contracts.md) · [Proposed profile bindings](../bench/task-profiles.csv) · [Weight evidence](../models/fleet/configuration.md)

# Bind a task to an artifact and an executor

A device can execute a region only after the inspector has resolved **what the client expects**, **which mathematical program supplies it**, **how this export represents each required tensor** and **which executor can honor that contract**. These four decisions have separate owners. A change to one dimension must trigger validation of its dependents.

## One activation decision

| Stage and authority | Evidence passed on success | Refuse or hold when |
| --- | --- | --- |
| Task author and `sr_contract` | Versioned ports, transforms, output heads, legal cuts, maximum expansion, progress and terminal rules | An input may be discarded, a required head is absent, or a revision could overwrite a stable result |
| Inspector and family reader | A unique reader from root and nested fields, role inventory, layer schedule, state effects and output taps | Unknown mathematical fields, ambiguous signature or a missing producer |
| Artifact importer | Exactly one export dialect, immutable shard set, verified tensors, scales, tied storage, adapters, tokenizer, processors and draft identity | A selector targets the wrong object, an index omits a required key, files overlap or bytes are unverified |
| Planner and target provider | Legal regions for actual shape and numerical profile, typed bindings, temporary storage, rank schedule, restoration and output bounds | A rank lacks a required action or fallback, a reduction would change, or a live range has no owner |
| Service composition | Exact task routine, plan, worker capability, epoch and qualification evidence agree | An unreviewed route substitutes another input, silently changes precision, or inherits support from a related model |

These are proposed runtime requirements. The [manifest checks](../tests/check_configs.py) and [header checks](../tests/check_weights.py) exercise a subset of the preparation work. There is no deployable plan in this repository.

## What changes and what stays stable

| Change | Reuse candidate | Required new decision |
| --- | --- | --- |
| DeepSeek 01 → 02 | Decoder builder, index parser | Identical index bytes hide distinct published shard digests. Recheck payloads, rendering and prefix identity. |
| GLM 05 → 06, 09 → 10 | File storage after local digest verification | Matched weight manifests leave tokenizer, code, templates, adapters, numerical profile and output semantics unbound. |
| Qwen 13 → 14 | Q38 layer graph | Change selector and packing contracts. Bind MTP separately. An empty KV rule does not supply a cache precision. |
| Mistral 16 → 17 | Wrapper parser | Same wrapper and quantization subtree, different decoder. Switch between routed latent attention and dense grouped-query attention, then recompute state and resource costs. |
| Mistral 16 model → consolidated | Intended mathematical graph after equivalence tests | Change fused expert axis and source-key mapping. Never union both file sets. |
| Gemma 20 → 21 | GE graph builder | Change scale reduction and activation granularity. Hold 21 for explicit index/header reconciliation. |
| GLM Flash 09 → Kimi 22 | Recurrent operator only after checking its exact state law | Convert a zero-based schedule versus a one-based schedule. Validate the final two Kimi sparse layers after conversion. |
| Inkling 23 acoustic conditioning → ASR | Approved feature transforms, if any | No automatic route to transcription. A transcript needs its own time base, segmentation and finality contract. |

The full [family notes](../models/fleet/README.md) distinguish eleven candidate text recipes. Onboarding a new packing scheme changes the artifact decoder and placement tests. A different equation requires a new or extended mathematical operation and oracle. A new task typically changes the public contract and transition routine. Only extend scheduler input when an existing resource, dependency, legal-cut or deadline description cannot express the requirement.

## Five core contracts and one visual extension

| Example | Path wired by `sr_serve` | Earliest possible success | Non-negotiable test |
| --- | --- | --- | --- |
| G05, generation | `sr_text` → `sr_generation` | Committed tokens with correct n-gram history and stop handling | Resume without the prior IDs and check for the first divergence |
| E03, embedding | `sr_pixels` → `sr_multimodal` → `sr_embedding` on the page branch | Query and page vectors in the declared space plus the masked late-interaction score | Let padded rows win a negative late-interaction maximum |
| S02, speech | `sr_audio` → `sr_speech` | Offline CTC transcript and raw onset after final flush. Split fixed logits only. | Compare A then A with A, blank then A across a cut |
| O01, OCR | `sr_pixels` → `sr_ocr` → sealed crop jobs → ordered join | Ordered recognized lines with polygons in source coordinates, or a validated empty page | Return crops in reverse order, then omit one |
| M02, multimodal generation | `sr_pixels` and `sr_text` → `sr_multimodal` → `sr_generation` | Each requested occurrence reaches the correct position, then a committed answer | Swap two equal-size frames without changing the total length |
| I02, image generation | `sr_visual` → separate executor → protected response | PNG decoded at the specified dimensions and delivered within limits | A high-entropy image exceeds the response cap after encoding. |
| V02, joint video and audio | `sr_visual` → paired solver → two decoders → container writer | [One authorized terminal result](../rfc/0004-media-jobs.md) followed by a verified download | The first picture is visible, but an interval from the right audio channel is missing. |

The arrows describe data and ownership handoffs. They add no C++ imports between task targets. `sr_flow` owns the public outcome. `sr_replica` authorizes each prepared issue. Providers return results and final-use receipts independently. Keep the task-specific time and geometry systems outside the policy loop.

### Worked composition with two model families

For X01 a scanned page first follows O01. Freeze the validated text and source spans for that page before launching E01. A late crop from an older attempt cannot fill a new slot. Embedding sees the selected text and its provenance, never an arbitrarily reordered response list. An independently owned text buffer may outlive the raster. A view into an OCR allocation must keep that allocation charged until the last downstream read.

If a provider drops the page, reject the result. If it returns a verified zero-region page, preserve that page and its declared empty-output policy. On cancellation after the embedding grant, close publication at the parent and keep the remaining charges until final use. Test a valid release of A while B remains armed even if A and B have identical generation numbers.

## Physical identities and activation limits

A generation number alone cannot link a refund to its allocation. The [conditional release proof](../specifications/release.md) covers a single supplied binding. A vector charge must join all its liabilities. Splitting a charge is legal only if separately priced and accounted for before grant. No public API should allow a provider to increment free capacity directly.

Compare a vector held until the last obligation with independently priced keys split before grant. Require equal admission bounds, no stranded debt after partial failure, and no duplicate credit. Pass the swapped-range and missing-rank controls before measuring cost.

Keep separate keys for immutable file content, logical model semantics, request-visible behavior and compiled plans. A prefix also needs its actual input history, revisions, effective numerical policy, legal state boundary and reuse scope. A graph replay needs current address and lifetime evidence. Equality at one boundary establishes no right to reuse another.

The [profile matrix](../bench/tasks.md) contains experiment candidates, including external specialists. A new service instance must check each concrete artifact, component, topology and target separately. Neither GPU has an approved deployment in this release.
