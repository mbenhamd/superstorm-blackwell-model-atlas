[Design](../architecture/routes.md) · [Task profiles](task-profiles.csv) · [Original fleet register](../models/fleet/checkpoints.csv) · [Study design](company-study.md)

# Qualify a product capability, then optimize its execution

The [28 core profiles](task-profiles.csv) and [four visual cases](visual-profiles.csv) are test obligations. Correctness is required on both vendors for a shared release. Measure performance independently. Preserve each attempt and failure for the concrete checkpoint, profile and vendor. The [fleet register](../models/fleet/checkpoints.csv) holds the 46 checkpoint-device status pairs separately.

## How to interpret a task binding

Read a profile as a test obligation. For each requested profile, choose one concrete artifact and reference per external component, establish the exact ordered input, verify all selected heads and compare the resulting output on B300 and MI355X independently. Reject unresolved cases before admission. A group row does not confer support on any member.

- `checkpoint_ids` identifies candidates by two-digit fleet IDs. G01–11 partition all 23 exactly once for a text-input investigation. Other occurrences are separate modality tests. `external` selects a non-fleet fixture. `composed` inherits concrete identities from its named subprofiles.
- `owner_chain` lists cooperating task routines on the branch under test. The service calls them through data contracts. It does not create direct imports between tasks. Multimodal placement precedes the output-producing consumer. E03 uses it on the page branch. O02 runs layout before per-region placement and OCR. E05 belongs to embedding and returns a pair score. X01 freezes O01 text order and span provenance before E01. Only the parent publishes the public outcome.
- `reader_targets` names proposed inspector readers. Each binding still requires the matched operation graph, source tensors, processors, layout, numerical rules and reference traces. `native_candidate` means a native mapping is worth testing. `specialist_reference` starts with a separate worker. S04 has no approved TDT reader. O02 lists only a candidate VL reader, leaving layout unresolved. `composed` requires all stages plus the handoff contract.
- `missing_contract` names the first distinguishing blocker. It does not replace the full qualification checklist. A pass never transfers across input combinations, tasks, exports, topology or devices.

The two `service_candidate` rows in the visual table have proposed bindings and separate [public revisions](../models/fleet/visual-revisions.csv). Test them on specialist executors before considering native preparation. Their `external` marker keeps the original 23-row text inventory unchanged.

### Execution boundary

When an executor runs out of process, record the parent grant, receiving epoch, bounded input and output obligations, then hand off. Require evidence for each consumed occurrence, valid result and final use. If the receiver cannot prove final use of a shared allocation, use a qualified independent copy with an observable end of the source read, or refuse that route. A copy does not establish that the receiver ran the requested transform. A lost acknowledgement leaves the delegated charge unresolved. Client cancellation cannot return it.

## A reproducible comparison

1. **Resolve.** Record the approved source and revision, weight and auxiliary hashes, processor, reference code, task revision, output head, modality combination, input limits, numeric contract, model and dependency licenses and approved deployment use. An open-source runtime does not make all weights or codecs unrestricted. Mark missing permission or missing bytes as unresolved and keep those cells out of production.
2. **Establish the product.** Write a tiny human-verifiable case, an independent reference trace, a boundary case and a refusal. Compare input transformation, model intermediates, output and transition history. A matching final answer can hide a wrong span, token mask, scale or zero-padding rule.
3. **Run controls.** Use the most relevant qualified specialist plus the strongest eligible general engine, then an incumbent extension or thin composition. Capture the effective implementation, process count, clocks, topology, CPU quota, NUMA, preprocessing threads, isolation, memory, failed starts and fallback. Unsupported means a coverage gap, never zero throughput.
4. **Hold quality fixed.** Choose non-inferiority margins before confirmation for each task and important slice. Pair inputs within blocks, separate development data and resample at the independent unit. Report uncertainty, missing results, retries and failure rates. Validate exact discrete identities and compare numeric values under a declared profile. A GPU-specific gain cannot clear a missing correctness lane.
5. **Account for the whole system.** Preserve open-loop arrival traces, user think time and streaming cadence. Calibrate direct and gateway paths separately. Include rendering, codecs, queueing, cold starts, warmup, transfer, final serialization and drain. Charge all allocated accelerator-hours including idle dedicated pools. Track CPU-hours and service cost separately. Compare the same useful output and real service constraints.

| Workload | Credible control | Quality and correctness | Latency and useful work |
| --- | --- | --- | --- |
| G01–11 generation | Tuned vLLM and SGLang, the installed stack, one feasible extension | Exact renderer and stop policy, valid state on return, workflow success, blocked invalid tool calls | Original [four P0 tracks](QUALIFICATION.md), correct sessions per allocated GPU-hour and visible client gaps |
| E01–05 representation and ranking | HF Text Embeddings Inference where supported, vLLM pooling, SGLang and publisher code | Head-specific vector checks and rank ordering. Paired nDCG@k and Recall@k on relevant queries. Exact search before testing an approximate index. Separate query and passage distributions. | Requests and original items per second under an end-to-end delay limit. Return bytes, useful versus padded tokens and first/last item latency. |
| S01–04 speech | Matched Whisper path, sherpa-onnx or publisher runner for a supported acoustic architecture | Word or character error by language, proper names and numbers, endpoint and timestamp error, silence insertions, stability and no finalized retractions | Time to first useful partial, finalization lag from end of utterance, age of unconsumed audio, real-time factor and sustained concurrent streams |
| O01–03 OCR | Matched PaddleOCR stack, direct page VLM and an alternative document pipeline | Per-script character error, missed or invented text, polygon matching, reading order, table cells, formulas, footnotes and page joins | Time to first committed page and final document. Quality-qualified pages and documents per hour, CPU rendering and peak decoded bytes. |
| M01–04 multimodal | Reference processor and forward, relevant vLLM and SGLang paths | Exact grid, frame selection, placement and visibility. Compare image-only, text-only and interleaved controls. Validate task quality after preprocessing equivalence. | Processing and encoder wait, transfer, first visible answer, mixed-load tail and feature reuse by identity |
| X01 document retrieval | Independent OCR and embedding calls with stable IDs versus bounded composition | Same extracted spans and index space, source-page correctness of retrieved evidence, query quality on held-out documents | Per-document time to usable vectors and cost per correct retrieval. Include empty pages, failure propagation and duplicate items. |
| I02 image and V02 audiovisual generation | [Specialist controls, vLLM-Omni and SGLang Diffusion](visual-serving.md) | Compare complete validated images or downloaded clips per allocated GPU-hour. I01 and V01 stay separate numerical controls. |

**Candidate workload slices.** In addition to the company's approved material, use public speech with transcripts, scanned and digitally rendered documents, retrieval queries with judgments, and media questions with independently known answers. Confirm dataset versions, licenses, train/test boundaries and grounding before naming a score. Split by speaker, complete source document, retrieval topic or complete conversation. Never place crops or turns from one parent on both sides of tuning and confirmation. Include French and English where a model actually declares support. Keep English-only controls out of the bilingual claim. Add domain examples such as names, mathematical notation, citations and broken scan layouts.

## Deployment trial with a stopping rule

| Arm | Why run it | What would overturn it |
| --- | --- | --- |
| Separate specialist pools | Establish clean baselines and operational fault isolation | Persistent underutilization after right-sizing or excessive queueing at a specific boundary |
| Shared parent service with existing workers | Test compatibility, cancellation, output association and byte limits with little new GPU code | The adapter adds measurable avoidable work, or an executor cannot expose state or private memory required by a correct contract |
| Native region or worker | Close one documented capability gap or recurring cost in an instrumented path | Benefit disappears after preprocessing, startup, quality, retries, deployment or both-device maintenance |
| Colocated queues on a GPU | Reduce idle reservations at equal quality and deadlines | A late speech or text deadline, starvation of large documents or lower aggregate useful work under the declared mix |

Run the [mixed-work counterexample](../runtime/lib/policy/mixed-work.md) before tuning a shared lane. Measure true item widths, nonpreemptible regions and arrival uncertainty on both devices. Compare an isolated service, simple EDF, age-based queues and guarded dispatch under the same allocated capacity. Include attacks on assumptions such as a late chunk, an unusually dense page, a delayed transfer, a cold model load and one hot expert. Publish separate curves by workload and GPU. A weighted business objective requires observed traffic weights and approved penalties.

**Stop before promoting a new runtime** if a simpler qualified extension meets the same goals with less upkeep. Preserve the [incumbent comparison](architecture-duel.md) as a live option. Keep the 19 ms population and prefill definition unresolved until confirmed for text. An inter-token target cannot substitute for stable speech, document or retrieval latency.
