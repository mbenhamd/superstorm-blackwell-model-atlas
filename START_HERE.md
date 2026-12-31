# Technical scope and repository navigation

**72-hour vLLM & SGLang B300 and recent-models audit (December 29, 2026).** Start with the [72-hour engine optimization audit](reports/dec-29-72h-b300-engine-optimizations.md) for diff-verified `sm_103`/`sm_103a` kernels, SM100+SM103 Blackwell paths, critical correctness fixes (MLA+DCP RoPE `#64520`, KDA `mb_tma` barrier `#62155`, NVFP4 MoE fixes), breaking `main` migrations (SGLang CUDA ≥ 13.0 / `cutlass` SM10x removal `#61563`, DSA CLI `#61564`; vLLM Kimi K3 MXFP4 auto-flip `#68731`, Mistral 5 Rust frontend refusal `#77178`/`#78712`), and brand-new models (`MiniCPMO5_5`, `Magi2BasePipeline`), then read the [Sillage runtime-contract deltas](spec-runtime/research/frontier/dec29-72h-b300-deltas.md). All 536 commits are `main`-only (`0` in `v0.36.0`/`v1.0.1`).

**ScaleShift on B300 with speculative decoding (December 29, 2026).** Start with the [B300 implementation plan and two-pass audit](reports/scaleshift-b300-speculative-decoding.md) and the [complete paper decomposition (arXiv:2612.20134v1)](reports/scaleshift-paper-2612.20134.md) for `bosungan/ScaleShift@7bae98d8`, vLLM `v0.36.0` string registration, fused NVFP4 multi-token tile packing (`36 / 108 / 144 / 288 GiB` Qwen3.8-27B traffic & 8 TB/s HBM floors) and mandatory KServe controls, then read the [Sillage contract analysis](spec-runtime/research/frontier/scaleshift.md) and run [check_scaleshift_verify.py](spec-runtime/tests/check_scaleshift_verify.py).

**QVAC Fabric & QVAC Grid on B300 (December 29, 2026).** Start with the [B300 synthesis](reports/qvac-b300-audit.md) for SM103 vs SM120 packaging, CUTLASS FP4 gaps, QVAC Grid's `sm103/*` B300 packages and mandatory KServe controls, then read the [C++/CUDA engine audit](spec-runtime/research/engines/qvac.md) and run [check_qvac_b300.py](spec-runtime/tests/check_qvac_b300.py) for the offline and pinned-source CPU checks.

**Streaming latency.** Start with the [Sillage case study](spec-runtime/research/frontier/serving-under-load/README.md) for a request-level comparison, the [original PDF](spec-runtime/research/frontier/serving-under-load/LLM-serving-runtime-report.pdf) for the survey and [corrections and pinned links](spec-runtime/research/frontier/serving-under-load/evidence.md) for its evidence. Download the [offline HTML](spec-runtime/research/frontier/serving-under-load/LLM-serving-explorer.html) to vary both deadlines and export the results.

**Running the framework.** A normal clone or pull includes [llm-inference-benchmark](llm-inference-benchmark/README.md). Older references to the “execution repository” refer to this directory. Run framework commands from there. The [edition check](llm-inference-benchmark/docs/edition-reproduction.md) uses the atlas Git history.

**MI355X results · December 29, 2026.** [Revision 5](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/tag/mi355x-results-2026-12-29-r5) covers 173 recipes and 38 measured checkpoint revisions. A Git pull updates the [restore instructions](reports/mi355x-checkpoints.md#reading-the-results-on-another-computer) and the pinned checksums. Download [PostgreSQL](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/download/mi355x-results-2026-12-29-r5/mi355x.dump) or [SQLite](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/download/mi355x-results-2026-12-29-r5/mi355x.sqlite) separately. The full bundle adds the YAML manifests and four generation-v7 imports.

**Importing the catalog.** Start with [parameter definitions and identity checks](reports/parameter-accounting.md). Keep the 26 release records, 34 reviewed MI355X weight pins and 178 serving references as distinct collections. Match by repository and full revision before associating an experiment.

The [model directory](README.md#model-families) has 26 release records. The B300 console covers 21. The 18 illustrated Academy lessons retain their December 12 scope. KServe is the deployment layer for vLLM and SGLang.

## December 23 GLM review

Use the [GLM-5.4 census](companies/z-ai/glm-5.4/README.md) for the distinction between target, draft and repeated execution. The [MI355X comparison](companies/z-ai/glm-5.4/serving.md) covers 22 vLLM and SGLang candidates for three releases. Resolve `glm-54` in `glm_december_23.models` in the [lock](evidence/upstreams.lock.json). It has no row in the December 21 archive.

## December 21 release directory

[Muse Glimmer 1.5 30B](companies/meta/muse-glimmer-1.5-30b/README.md) · [NemoChonk Nano 95B A7B Preview](companies/mistral-ai/nemochonk-nano-95b-a7b-preview/README.md) · [NemoChonk Flash 422B A24B Preview](companies/mistral-ai/nemochonk-flash-422b-a24b-preview/README.md)

Start with the [serving comparison](reports/december-21-serving.md). In [models.json](catalog/models.json), match `models[].mi355x_checkpoint_keys` to `mi355x_checkpoints.records[].key`. Then use the record’s full repository, revision and exact configuration IDs. This separates three DeepSeek Flash generations, the original and 1.5 Glimmer targets, and the two NemoChonk widths. A missing configuration leaves the checkpoint available for lookup.

## Retrieval map

For AMD, start with the [checkpoint and runtime index](reports/mi355x-checkpoints.md), the [December 21 comparison guide](amd/inference/mi355x.md) and the separate `mi355x_checkpoints.records` collection in [models.json](catalog/models.json). Follow each exact revision to its configuration IDs and the `mi355x_december_review` and `mi355x_december_21` sections of the [artifact lock](evidence/upstreams.lock.json). Pair the guide with the [CUDA & ROCm kernel engineering handbook](kernels/README.md) for `gfx950` LDS/MFMA/AITER/dispatch mechanics, and filter the configuration catalog on `hardware_platform == "amd-mi355x"`.

For a guided reading in French, open [Superstorm Académie](frontend-academie/README.md). Its figures, layer maps, worked examples and paper notes refer to the same evidence registry as the technical reports.

| Analysis area | Entry point | Information to extract |
| --- | --- | --- |
| Scope and uncertainty | [LIMITATIONS](LIMITATIONS.md) | Unmeasured quantities, missing node inventory and unresolved compatibility |
| Hardware | [B300 reference](hardware/B300-8GPU.md) | Capacity units, compute capability, interconnect and software compatibility |
| AMD Accelerator Cloud | [MI355X platform guide](amd/README.md) | SSH and compute access, ROCm device visibility, AIM and vLLM profiles, and comparable inference measurements |
| Model identity | [Model catalog](catalog/models.json), [family index](README.md#model-families) | Exact target/export/draft, architecture, revision and source IDs |
| Model mechanisms | [Illustrated architectures for the fourteen December 9 models](reports/comparison.md#follow-one-more-token-through-two-models), then each family's `precision.md` and `serving.md` | Trace a query, identify its history or recurrent state, and distinguish the weights selected for its feed-forward computation. |
| Cross-model analysis | [Comparison](reports/comparison.md), [memory accounting](reports/memory-math.md) | Component counts, cache/state scaling and placement assumptions |
| GPU execution | [Precision and kernels](reports/precision-and-kernels.md), [attention and FA4](reports/attention-and-fa4.md), [CUDA & ROCm kernel engineering handbook](kernels/README.md) | Storage versus arithmetic precision, SM103 vs CDNA4 microarchitecture, memory/TMA/LDS, compiler/DSL stack, GEMM/attention/MoE/SSM kernels, KV-cache systems, OpenShift/KServe/llm-d integration and profiling |
| Routing and scheduling | [Follow one request to the GPU](frameworks/DECISION.md#from-the-service-endpoint-to-the-next-gpu-operation), [NVIDIA Dynamo](frameworks/dynamo/ARCHITECTURE.md) | Worker selection, per-iteration scheduling budgets, prefix reuse and the KV transfer required by a separate decode worker |
| Runtime and platform | [vLLM](frameworks/vllm/SOURCE_REVIEW.md), [SGLang](frameworks/sglang/SOURCE_REVIEW.md), [KServe](frameworks/kserve/ARCHITECTURE.md), [Sillage formal runtime (`spec-runtime`)](spec-runtime/README.md) | Inspected implementation paths, version boundaries, Lean 4.24.0 contracts, hybrid-cache retention, C++23 ABI/safeguards and integration requirements |
| Optimization | [Workload analysis](reports/optimization.md), [engine comparison](frameworks/DECISION.md) | Bottleneck hypothesis, tradeoffs, rejection conditions and unresolved measurements |
| Benchmark interpretation and UI | [GuideLLM/vLLM insights](reports/benchmark-insights.md) | Versioned metric definitions, native versus derived SLOs, diagnostic evidence, comparison controls and component rationale; no measured results |
| Third-party model quality | [AA Intelligence Index](reports/intelligence-index.md), [index catalog](catalog/aa-intelligence-index.json) | Current **v5.0.2** (and historical v5.0 / v5.0.1) composites per effort variant, component scores, null-coverage reasons and applicability limits; not tied to catalog revisions or exports |
| Workload datasets | [Agentic Bash coding](workloads/agentic-bash-coding/README.md) | Dataset/harness selection, no-HF route, live-versus-replay design and manifest checklist; no execution |
| Configuration | [Reference explanation](reports/configuration-reference.md), [configuration catalog](catalog/configurations.json) | Historical argument snapshots and their evidence/status; these are untested references |
| Evidence and revisions | [Evidence conventions](evidence/README.md), [source registry](evidence/sources.json), [upstream identities](evidence/upstreams.lock.json), [release/main/nightly analysis](reports/nightly-readiness.md) | Supporting artifact, retrieval date, immutable identity and scope of verification |
| Definitions and corrections | [Glossary](GLOSSARY.md), [report review](reports/report-review.md) | Terminology, corrected claims and remaining discrepancies |

Resolve each cited source ID through `sources[ID]` in `evidence/sources.json`. Catalogs support discovery; the cited primary artifact establishes what a claim actually supports. A historical configuration can retain an older source identity after a family report gains newer findings. For B300/vLLM v0.31, read `vllm_v031_b300_review` first, then filter configurations by `reference_scope`; [catalog interpretation and lookup examples](reports/configuration-reference.md#choosing-a-record-for-analysis) explain the distinction.

**December 11, 2026 entry points.** Four families were added: [Nemotron 3 Super 120B A12B](companies/nvidia/nemotron-3-super-120b-a12b/README.md), [Nemotron 3 Ultra 550B A55B](companies/nvidia/nemotron-3-ultra-550b-a55b/README.md), [gpt-oss-120b](companies/openai/gpt-oss-120b/README.md) and [Mistral Small 4](companies/mistral-ai/mistral-small-4/README.md). Their records carry `latest_stable_review` against vLLM v0.35.0 and SGLang v1.0.0 like the other families. Each family's `sources.md` lists its pinned artifacts, and the [limits page](LIMITATIONS.md) lists what remains unverified.

**December 9, 2026 entry points.** Read each model's `latest_stable_review` (and each configuration's `latest_release_recheck`) for the December 9 **vLLM v0.35.0** (`4cc0dd4cb9`) and **SGLang v1.0.0** (`168f85b3a1`) assessments, and read the [December 9 engine and model refresh](reports/dec-2026-engine-and-model-refresh.md) for **KServe v0.21.0** (`v0.22.0-rc0` prerelease), **NVIDIA Dynamo v1.7.1**, **[Inkling 2 Mini](companies/thinking-machines/inkling-2-mini/README.md)**, **[Qwen4 35B A3B](companies/alibaba-qwen/qwen4-35b-a3b/README.md)**, and AA **v5.0.2** across all 26 tracked releases. That report distinguishes stable release tags from `main` commits, open PRs (`#55182`) and day-0 images, and flags SGLang v1.0.0's strict rejection of deprecated `0.5.x` CLI flags/env vars and vLLM v0.35.0's CUDA 13.2.1 baseline.

**November 20 entry points (historical baseline).** Prior vLLM v0.34.0 and SGLang v0.5.23 reviews are preserved in `prior_stable_reviews` and `prior_release_rechecks`, alongside the [vLLM v0.34.0 release review](reports/vllm-v034-upgrade.md) and [SGLang channel review](reports/sglang-2026-11-20.md). Historical parameters retain their original build, model and draft identities. Consult the [recipe and measurement guidance](reports/benchmark-insights.md#measuring-the-effect-of-an-nvfp4-recipe) before comparing throughput or quality.

**October 26 entry points (historical):** the vLLM v0.32.0 / SGLang v0.5.22 selected-source assessment, then held in `latest_stable_review`, is now the October 26 entry of `prior_stable_reviews`. The 40 configurations of that date received a `latest_release_recheck` describing applicability and required reconciliation while retaining their original arguments and source SHA; those records are now in `prior_release_rechecks`. Each family overview links its unmodified Hugging Face README snapshots; `huggingface_readme` records their source IDs, immutable revisions, local paths and checksums. The [October 26 channel observation](reports/nightly-readiness.md#october-26-catalog-wide-recheck) separates stable releases, branch tips and published development wheels at that date.

## System boundaries

For the October 26 optimization follow-up, read [priorities and benchmark decisions](reports/optimization.md#october-26-priorities) and each model's `optimization_review`. These identify stable controls, merged development-source candidates, open PR experiments, measurement definitions and rejection conditions. They extend the source assessment without qualifying a serving build or changing historical argument arrays.

For SGLang **v0.5.22**, use the [October 19 release comparison](reports/sglang-v0522-upgrade.md) and `sglang_v0522_b300_review` in each model record. These cover argument migration, exact model/backend restrictions and proposed experiments under KServe. In particular, independent replica DP and attention DP now have distinct spellings; release inclusion must be checked separately from a PR's merge date.

For the October 18 release, start with the [vLLM v0.32 comparison](reports/vllm-v032-upgrade.md) and each model's `vllm_v032_b300_review`. The older `vllm_v031_b300_review` provides the baseline. A newer analysis does not change the release identity of an existing argument record.

| Component | Defines | Required distinction |
| --- | --- | --- |
| Architecture | Layer operations, attention, experts, recurrent state, multimodal and output paths | Architectural capability does not establish engine support |
| Checkpoint and input artifacts | Trained tensors, quantization metadata, tokenizer, processor and chat template | A derivative or changed template can have a different compatibility contract |
| vLLM / SGLang | Scheduling, cache/state allocation, model loading and kernel dispatch | A registered model class does not establish support for every export or feature combination |
| CUDA / kernel libraries | GPU operations for supported targets, shapes, layouts and dtypes | Hardware capability and library presence do not establish actual runtime dispatch |
| KServe | Kubernetes serving resources, lifecycle, rollout and routing integration | Installed resource kinds and runtime templates must be identified separately from engine flags |

**KServe is a deployment requirement.** The installed version, resource kind and integration remain unknown. Its lifecycle and routing responsibilities are distinct from numerical model execution. [KS](https://kserve.github.io/website/docs/intro) [KSRT](https://kserve.github.io/website/docs/model-serving/generative-inference/overview) [KSLLM](https://kserve.github.io/website/docs/model-serving/generative-inference/llmisvc/llmisvc-overview)

## Execution and resource model

Tokenization and chat serialization produce model input IDs; embeddings and any applicable multimodal encoder produce input representations. Decoder layers update those representations, and the output head and sampler produce continuation tokens. The exact operations and input protocol are model-specific. [qwen3.8-27b-CARD](https://huggingface.co/Qwen/Qwen3.8-27B/raw/1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0/README.md) [gemma-4-31b-it-CFG](https://huggingface.co/google/gemma-4-31B-it/raw/842da3794eaa0b77d5f08bae87a17459d91ff475/config.json) [mistral-medium-3.5-CFG](https://huggingface.co/mistralai/Mistral-Medium-3.5-128B/raw/22b2b868a15677cfa6061277ed2f653d1349a9ab/config.json)

**Prefill** processes uncached input tokens and initializes or extends attention/recurrent state. **Decode** extends the sequence using retained state; speculative execution additionally proposes and verifies multiple tokens. Their compute, memory and scheduling costs depend on architecture, sequence length, batch size and implementation. [Workload analysis](reports/optimization.md).

Dense feed-forward layers execute without selecting a subset of experts. MoE routing selects experts per token. Unselected expert weights still require storage; GPU residency depends on the placement and offload path. **Active-parameter counts describe selected computation under a stated counting convention; stored tensor bytes and placement determine weight residency.** Shared experts and other model components require separate accounting. [kimi-k3-CARD](https://huggingface.co/moonshotai/Kimi-K3/blob/f831ab66814297da540d832a5235f8e904f29d06/README.md) [glm-5.3-flash-CARD](https://huggingface.co/zai-org/GLM-5.3-Flash/raw/46a050bec13002ad29ee795c16e61cf4fa3c4a9c/README.md)

Memory accounting must include target and draft weights, quantization metadata, attention history/indexes, recurrent/convolution state, activations, graph and kernel workspaces, communication buffers and allocator overhead. Recurrent-state snapshots for prefix reuse or speculative rollback can exceed the storage of a single state matrix. Each component has its own sharding and lifetime rules. [Memory accounting](reports/memory-math.md), [Qwen hybrid state](companies/alibaba-qwen/qwen3.8-27b/architecture.md), [Kimi draft/state allocation](companies/moonshot-ai/kimi-k3/dspark.md).

Weight, activation, KV/history, indexer, recurrent-state and draft precision are separate choices. BF16 and FP8 specify value formats; NVFP4 and MXFP4 additionally use distinct block-scaling layouts. Mixed exports require tensor-level accounting and compatible loader/kernel paths. A checkpoint label alone does not identify attention arithmetic or cache precision. [Precision and kernels](reports/precision-and-kernels.md), [NV4](https://developer.nvidia.com/blog/introducing-nvfp4-for-efficient-and-accurate-low-precision-inference/), [CUDNN](https://docs.nvidia.com/deeplearning/cudnn/latest/operations/BlockScaling.html).

## Analysis and justification procedure

1. **Define applicability.** Identify model/export/draft revisions, engine version or commit, hardware allocation, KServe integration and workload. Mark missing inputs explicitly.
2. **Trace the mechanism.** Connect the architecture to stored tensors, request state, precision, sharding and the inspected execution path. Keep prefill, decode and speculative verification costs distinct.
3. **Recheck the evidence.** Follow the source ID to the primary artifact and verify the supporting passage, configuration field or implementation. Apply the [two-pass review procedure](evidence/README.md#two-pass-claim-review); two repeated descriptions of one publisher result are not independent corroboration.
4. **Derive the tradeoff.** State the expected bottleneck, the proposed change, its costs and the conditions under which it would help or fail. Show units, formulas and per-rank assumptions for calculations.
5. **Bound the conclusion.** Label publisher statements, source observations, calculations and untested candidates separately. A recommendation must identify the evidence still needed to establish runtime correctness, quality or performance.

For a new task involving current support, refresh the relevant upstream releases, main commits, model revisions and development artifacts before using historical findings. The repository's research date does not establish current runtime support. The framework is included in this checkout. The atlas contains no reproduced B300 serving results.
