# Superstorm · Blackwell model atlas

**[72-hour vLLM & SGLang B300 and recent-models optimization audit](reports/dec-29-72h-b300-engine-optimizations.md) · December 29, 2026.** Diff-verified audit of all 536 commits (`2026-12-26T15:45Z` – `2026-12-29T15:45Z`) on `vllm` (`06d3f1292b`, +1,083 past `v0.36.0`) and `sglang` (`c7e9d28236`, +1,341 past `v1.0.1`) isolating exact `sm_103`/`sm_103a` kernels, SM100+SM103 Blackwell paths, critical correctness bugfixes, breaking `main` changes, and two brand-new models (`MiniCPMO5_5`, `Magi2BasePipeline`) under mandatory KServe. [Sillage runtime deltas](spec-runtime/research/frontier/dec29-72h-b300-deltas.md).

**[ScaleShift on NVIDIA B300 with speculative decoding](reports/scaleshift-b300-speculative-decoding.md) · December 29, 2026.** Source-verified audit of `arXiv:2612.20134v1` and `bosungan/ScaleShift@7bae98d8` plus a six-phase B300 (`sm_103a`) vLLM `v0.36.0` port and fused NVFP4 KV speculative verification plan (EAGLE/EAGLE-3, native MTP, DSpark, Qwen3.8-27B hybrid gate) framed under mandatory KServe. [Paper decomposition (arXiv:2612.20134v1)](reports/scaleshift-paper-2612.20134.md) · [Sillage formal-runtime analysis](spec-runtime/research/frontier/scaleshift.md) · [Six-test CPU reference suite](spec-runtime/tests/check_scaleshift_verify.py).

**[QVAC, QVAC Fabric and QVAC Grid on B300](reports/qvac-b300-audit.md) · December 29, 2026.** Source-verified audit and isolated C++20/Node reproductions of `tetherto/qvac`, `qvac-fabric`, `qvac-registry-vcpkg` and `qvac-grid` (`sm103/*` B300 packages) alongside mandatory KServe + vLLM (`v0.36.0`) / SGLang (`v1.0.1`) controls. [Detailed Sillage engine audit](spec-runtime/research/engines/qvac.md) · [B300 CUDA qualification](spec-runtime/runtime/providers/cuda/b300.md) · [Offline and pinned-source checks](spec-runtime/tests/check_qvac_b300.py).

**[Serving under load](spec-runtime/research/frontier/serving-under-load/README.md) · December 28, 2026.** [Explore 3,600 L40S responses](spec-runtime/research/frontier/serving-under-load/LLM-serving-explorer.html) and compare first-token time, mean latency and individual streaming pauses. The [source review](spec-runtime/research/frontier/serving-under-load/evidence.md) separates historical measurements from vLLM v0.36.0 and SGLang v1.0.1 controls under KServe.

**[LLM inference benchmark](llm-inference-benchmark/README.md)** · The engine, API, scheduler, web console and PostgreSQL import tools are included in this checkout. Run `cd llm-inference-benchmark` and follow the [quick start](llm-inference-benchmark/README.md#quick-start).

**MI355X results · December 29, 2026.** [Revision 5](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/tag/mi355x-results-2026-12-29-r5) covers 173 recipes and 38 measured checkpoint revisions. A Git pull updates the [restore instructions](reports/mi355x-checkpoints.md#reading-the-results-on-another-computer) and the pinned checksums. Download [PostgreSQL](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/download/mi355x-results-2026-12-29-r5/mi355x.dump) or [SQLite](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/download/mi355x-results-2026-12-29-r5/mi355x.sqlite) separately. The full bundle adds the YAML manifests and four generation-v7 imports.

**Comparing parameter counts** · [Publisher sizes, active paths and checkpoint totals](reports/parameter-accounting.md). All 26 entries explain their accounting. Twenty-two have a family size and 16 have a separately reported active count.

The atlas indexes **26 model and release records**, including 21 with B300 references. The MI355X index maps 34 distinct weight revisions to their model records. Use the architecture reports for memory and precision questions, and the platform-specific references for KServe runtime choices.

**GLM · December 23, 2026.** [GLM-5.4](companies/z-ai/glm-5.4/README.md) stores 78 decoder layers and executes 106 target slots. [Compare 22 MI355X candidates](companies/z-ai/glm-5.4/serving.md) for GLM-5.4, GLM 5.3 and Flash under KServe. The new references carry no measurement or ranking.

**New release guides** · [Muse Glimmer 1.5 30B](companies/meta/muse-glimmer-1.5-30b/README.md) · [NemoChonk Nano 95B A7B Preview](companies/mistral-ai/nemochonk-nano-95b-a7b-preview/README.md) · [NemoChonk Flash 422B A24B Preview](companies/mistral-ai/nemochonk-flash-422b-a24b-preview/README.md)

| Release | What changed | Where to start |
|---|---|---|
| Muse Glimmer 1.5 | 1,048,576 text positions, revised image coordinates and video compression | [Eight official repositories](companies/meta/muse-glimmer-1.5-30b/precision.md) · [Stable versus development engines](companies/meta/muse-glimmer-1.5-30b/serving.md) |
| NemoChonk Nano | 40 decoder blocks, 95.2B total and 6.7B active by publisher report | [Expert packing](companies/mistral-ai/nemochonk-nano-95b-a7b-preview/precision.md) · [TP1 on B300, TP2 on MI355X](companies/mistral-ai/nemochonk-nano-95b-a7b-preview/serving.md) |
| NemoChonk Flash | 52 decoder blocks, 422.1B total and 24.1B active by publisher report | [Architecture](companies/mistral-ai/nemochonk-flash-422b-a24b-preview/architecture.md) · [TP4 and MTP3 controls](companies/mistral-ai/nemochonk-flash-422b-a24b-preview/serving.md) |

The listed widths identify starting configurations. Compare [release and engine coverage](reports/december-21-serving.md) before choosing a build.

**MI355X.** The [December 23 checkpoint index](reports/mi355x-checkpoints.md) describes 34 revisions by publisher, weight format, context and engine reference. The [December 29 results](reports/mi355x-checkpoints.md#which-runtimes-are-in-the-database) cover a wider set. Match the repository and full revision before using the [KServe qualification guide](amd/inference/mi355x.md). The [model directory](#model-families) includes checkpoints with AMD-only coverage.

[Superstorm Académie](frontend-academie/README.md) is the illustrated French companion. Follow an image to a detection, a prompt to its next token, a Git revision to a KServe service, or a container image from IBM Cloud Container Registry to an OpenShift worker. Two further paths trace a request through vLLM, SGLang and NVIDIA Dynamo and an operation from model tensors to a GPU kernel. Each lesson and paper includes a step-by-step illustrated example.

The **December 12, 2026** [Academy update](frontend-academie/README.md) covers the eighteen model families in its December 12 curriculum. The new diagrams trace attention windows in gpt-oss-120b, latent KV in Mistral Small 4 and the distinct block schedules of Nemotron 3 Super and Ultra. The [upstream record](evidence/upstreams.lock.json) tracks configuration comparisons and separates stable releases from development channels.

Two illustrated French learning paths cover self-supervised vision (MAE, DINOv2 and DINOv3) and graph inference (ONNX Runtime on NVIDIA and Intel hardware, including TensorRT and OpenVINO). The original paper dossiers link controlled comparisons to the corresponding PDF pages. [French lesson guide](frontend-academie/README.md#préentraînement-visuel-et-inférence-onnx).

The Academy also covers learned Engram tables, GGUF inference with llama.cpp, Qualcomm NPU graph execution with QNN, and inter-node transfers using NVIDIA InfiniBand and GPUDirect RDMA. [French lesson guide](frontend-academie/README.md#explorer-les-tables-les-moteurs-locaux-et-les-interconnexions).

The **December 13, 2026** GPU systems & kernel engineering expansion adds a 15-page [CUDA & ROCm kernel handbook](kernels/README.md) (Blackwell `SM103` vs AMD CDNA4 `gfx950`, memory/TMA/LDS, PTX/AMDGCN, GEMM/FA4/MLA/NSA/MoE/SSM, KV-cache systems, OpenShift/KServe/`llm-d` dispatch, and profiling) paired with two French Academy paths (`Ingénierie des noyaux CUDA & ROCm` and `Architectures KV & service distribué`), dedicated FlashInfer, NSA and vAttention lessons, eight annotated paper dossiers (FA3, FA4, DeepSeek-V2 MLA, Mamba-2 SSD, Mooncake, FlashInfer, NSA, vAttention) with published result charts, and interactive visual laboratories (FlashInfer `plan()`/`run()` & BSR cascade, SMEM/LDS XOR swizzling, TMA/LDS pipeline, MoE/TBO overlap, NSA sparsity, vAttention CUDA VMM, and log-log Roofline/KV/NIXL). [French kernel & KV guide](frontend-academie/README.md#noyaux-gpu-cuda-rocm-flashinfer-et-cache-kv).

The **December 16, 2026** formal inference runtime design ([Sillage · `spec-runtime`](spec-runtime/README.md)) adds C++23 worker contracts, Lean 4.24.0 verified invariants (109 locked theorems plus candidate hybrid-restore and ABI-interop proofs in [`spec-runtime/tests/hybrid_formal/`](spec-runtime/tests/hybrid_formal/README.md)), Premix / SGLang 1.0.0 / vLLM 0.35.0 hybrid-cache comparisons, primary-source deep research audits ([`deep-research-2026.md`](spec-runtime/research/frontier/deep-research-2026.md)), vLLM/SGLang CI & agentic safeguards ([`ci-agentic-safeguards.md`](spec-runtime/research/engines/ci-agentic-safeguards.md)), and formal C++23 checker blueprints ([`formal-checkers.md`](spec-runtime/runtime/engineering/cpp/formal-checkers.md)).

The chapter “Notions du manuscrit” connects structured detection, experimental comparisons, federated optimization and confidentiality. Its lessons give the physical page and Typst passage in the November 12 thesis alongside public references and worked examples.

**Infrastructure requirement: KServe is mandatory.** All deployment guidance assumes the existing KServe platform, with vLLM or SGLang providing inference.

The [retrieval map](START_HERE.md) connects each model to its configurations, sources and [limits of the evidence](LIMITATIONS.md). On **December 9, 2026 (re-verified 17:51 UTC)**, the upstream stable releases are **vLLM v0.35.0** (`4cc0dd4cb9`, Python 3.14 / CUDA 13.2.1), **SGLang v1.0.0** (`168f85b3a1`, strict CLI/env validation), **KServe v0.21.0** (`v0.22.0-rc0` prerelease) and **NVIDIA Dynamo v1.7.1**. This refresh adds **Inkling 2 Mini** (native in stable vLLM v0.35.0; merged on SGLang `main`, absent from `v1.0.0`) and **Qwen4 35B A3B** (merged on vLLM `main` PR `#71659`; open SGLang PR `#55182` `0603a611f8`; absent from both stable tags), updates all 14 catalog families to **vLLM v0.35.0 / SGLang v1.0.0** reviews (including **Kimi K3.1 Pro** graduating into both stable releases), and refreshes all 26 tracked releases (76 variants) to **Artificial Analysis Intelligence Index v5.0.2**. The installed KServe version and runtime integration remain unknown. [December 9 engine & model refresh](reports/dec-2026-engine-and-model-refresh.md) · [Release and development channels](reports/nightly-readiness.md#december-9-release-and-channel-observation-re-verified-1751z).

**December 11, 2026 additions.** Four families are added: [Nemotron 3 Super 120B A12B](companies/nvidia/nemotron-3-super-120b-a12b/README.md) and [Nemotron 3 Ultra 550B A55B](companies/nvidia/nemotron-3-ultra-550b-a55b/README.md) (NVIDIA), [gpt-oss-120b](companies/openai/gpt-oss-120b/README.md) (OpenAI) and [Mistral Small 4](companies/mistral-ai/mistral-small-4/README.md) (Mistral AI). Each was reviewed against pinned Hub revisions, complete safetensors headers and the vLLM v0.35.0 and SGLang v1.0.0 source trees; none was loaded or measured on B300. The same update adds two catalog variants, the Red Hat [Gemma 4 31B IT FP8-dynamic](companies/google/gemma-4-31b-it/precision.md#red-hat-fp8-dynamic-added-december-11-2026) export and the Red Hat [Inkling 2 Mini](companies/thinking-machines/inkling-2-mini/precision.md#red-hat-redistribution-december-11-2026) redistribution, rechecks the Red Hat Kimi K3.1 Pro DSpark draft pin, and records Artificial Analysis v5.0.2 for the new releases and for three new Qwen4 35B A3B variants ([AA coverage](reports/intelligence-index.md)).

For prior-release history, read the November 20 [vLLM v0.34.0 upgrade review](reports/vllm-v034-upgrade.md) and the [SGLang stable and development comparison](reports/sglang-2026-11-20.md). The [precision review](reports/precision-and-kernels.md#nvfp4-export-recipes-and-engine-dispatch) covers export recipes. The [benchmark guide](reports/benchmark-insights.md#measuring-the-effect-of-an-nvfp4-recipe) identifies the controls needed to attribute a change to the recipe, engine or workload. The atlas contains no measured B300 engine ranking.

The November 20 claim review reconciles the 284B and 304B DeepSeek 0731 headlines and corrects two NVIDIA NVFP4 index sizes using complete shard headers. It also checks all 74 AA effort variants. The remaining deployment questions concern the installed KServe command and probes, per-rank HBM, natural draft acceptance and quality at the intended load. [Memory accounting](reports/memory-math.md) · [AA coverage](reports/intelligence-index.md) · [Open measurements](LIMITATIONS.md).

## Hardware → model → precision → engine

Choose the [workload and quality comparison](reports/optimization.md#nvfp4-comparisons-on-eight-b300-gpus) before choosing a topology. Each family’s serving page and catalog review identify candidate configurations, engine constraints and remaining measurements. Earlier [memory](reports/memory-math.md) and [attention/FA4](reports/attention-and-fa4.md) analyses retain their original eight-family scope. The [cross-model comparison](reports/comparison.md) covers the fourteen families present on December 9; the four December 11 families are documented on their own pages.

| Area | Read |
| --- | --- |
| AMD MI355X | [ROCm, 34 reviewed checkpoint revisions and 72 engine references for coding and shared serving](amd/inference/mi355x.md) |
| Hardware | [B300 memory, topology and bandwidth](hardware/B300-8GPU.md) |
| Architecture | [Follow the next token through seven pairs of models](reports/comparison.md#follow-one-more-token-through-two-models). Each linked report includes an annotated diagram and a worked example. |
| Memory | [Weights, KV, recurrent state and workspaces](reports/memory-math.md) |
| Quantization | [NVFP4, MXFP4, FP8 and actual kernel execution](reports/precision-and-kernels.md) |
| GPU Kernels & Systems (CUDA + ROCm) | [15-page deep-dive kernel engineering handbook](kernels/README.md): Blackwell SM103 vs CDNA4 `gfx950`, memory/TMA/LDS, PTX/AMDGCN, GEMM/FA4/MLA/NSA/MoE/SSM, KV-cache systems, OpenShift/KServe/llm-d dispatch and profiling |
| Formal Runtime Design (`spec-runtime`) | [Sillage C++23 & Lean 4.24.0 worker specification](spec-runtime/README.md): formal KV-cache/retirement/speculation/MoE/CTC proofs, hybrid restore checks, C11/C++23 ABI interop, vLLM/SGLang CI & agentic safeguards and formal checkers |
| Attention | [FlashAttention, FA4, FP8 arithmetic, paging and model-specific sparsity](reports/attention-and-fa4.md) |
| Engines | [vLLM](frameworks/vllm/SOURCE_REVIEW.md), [SGLang](frameworks/sglang/SOURCE_REVIEW.md), [selection tradeoffs](frameworks/DECISION.md) |
| Request routing and execution | [Trace a request from endpoint to GPU](frameworks/DECISION.md#from-the-service-endpoint-to-the-next-gpu-operation), [NVIDIA Dynamo routing and KV transfer](frameworks/dynamo/ARCHITECTURE.md) |
| Deployment layer | [KServe architecture and integration limits](frameworks/kserve/ARCHITECTURE.md) |
| Optimization | [Unique prompts, multi-turn chat and coding agents](reports/optimization.md) |
| Benchmark insights | [GuideLLM/vLLM measurements, diagnostic insights and dashboard layout](reports/benchmark-insights.md) |
| Model quality (third-party) | [Artificial Analysis Intelligence Index v5.0 / v5.0.1 / v5.0.2 for catalog and frontier models](reports/intelligence-index.md) |
| Workload datasets | [Bash-only agentic coding](workloads/agentic-bash-coding/README.md) |
| Configuration | [Source-derived parameter reference](reports/configuration-reference.md) |
| Recent changes | [December 9 refresh (vLLM v0.35.0, SGLang v1.0.0, Inkling 2 Mini, Qwen4 35B A3B)](reports/dec-2026-engine-and-model-refresh.md) · [Stable, main and nightly](reports/nightly-readiness.md) |
| vLLM v0.34 (November review) | [Release support, engine changes and candidate comparisons](reports/vllm-v034-upgrade.md) |
| SGLang November 20 | [Stable versus development changes and recipes](reports/sglang-2026-11-20.md) |
| vLLM v0.33 | [Release changes, migration and per-family elements on B300](reports/vllm-v033-upgrade.md) |
| SGLang v0.5.23 (November review) | [Release changes, migration, DeepSeek/GLM/Qwen elements and exclusions](reports/sglang-v0523-upgrade.md) |
| vLLM v0.32 | [Release changes, applicability and next B300 experiments](reports/vllm-v032-upgrade.md) |
| SGLang v0.5.22 | [Release changes, argument migration, per-model experiments and exclusions](reports/sglang-v0522-upgrade.md) |
| Report corrections | [Verified findings from the supplied report](reports/report-review.md) |

## Model families

The December 9 and 11 rows retain their historical scores and scope. GLM-5.4 and the seven December 21 records below have no new Artificial Analysis score assigned here. A score for an earlier model or effort setting cannot establish quality on a newer checkpoint. [Score provenance](reports/intelligence-index.md)

| Company | Model | Main systems question | [AA Intelligence Index v5.0.2](reports/intelligence-index.md) |
| --- | --- | --- | --- |
| Moonshot | [Kimi K3](companies/moonshot-ai/kimi-k3/README.md) | Huge expert residency, KDA/MLA state, mixed quantization and engine-specific drafts | 17.419 (Low); Max unscored |
| Moonshot | [Kimi K3.1 Pro](companies/moonshot-ai/kimi-k3.1-pro/README.md) | K3 plus a DSA indexer on the 24 MLA layers; graduated into both vLLM v0.35.0 and SGLang v1.0.0 | 46.554 (Max) |
| Z.ai | [GLM-5.4](companies/z-ai/glm-5.4/README.md) | Looped decoder, dual-bank sparse attention and [eight-GPU MXFP8 candidates](companies/z-ai/glm-5.4/serving.md) | Unscored here |
| Z.ai | [GLM 5.3](companies/z-ai/glm-5.3/README.md) | Sparse MLA/indexer, exporter differences, MTP; catalog SGLang recipe (`--reasoning-parser glm45 --tool-call-parser glm47`) remains valid on v1.0.0 | 31.552 (Max) |
| Z.ai | [GLM 5.3 Flash](companies/z-ai/glm-5.3-flash/README.md) | KDA plus sparse MLA, mixed draft precision; vLLM v0.35.0 enables `latency_specialized` by default on GB300 | 27.743 (Max) |
| DeepSeek | [V4 Flash 0731](companies/deepseek/deepseek-v4-flash-0731/README.md) | Compressed history, exact July-31 serialization and bundled DSpark | none published |
| DeepSeek | [V4.1 Flash 1017](companies/deepseek/deepseek-v4.1-flash-1017/README.md) | Encoder-decoder compressed KV, Engram host memory, vision and DSpark; SGLang v1.0.0 highlights GB300 PD & B300 prefix gains | 32.404 (Max) |
| Qwen | [3.8 27B](companies/alibaba-qwen/qwen3.8-27b/README.md) | Dense hybrid state, TP1 replication and template fidelity | 20.107 (Xhigh) |
| Qwen | [3.8 Flash Next](companies/alibaba-qwen/qwen3.8-flash-next/README.md) | PLE/ngram placement, sparse attention and MTP; vLLM v0.35.0 adds Blackwell FP8 QSA; SGLang v1.0.0 removes `SGLANG_Q35MF_*` | 28.474 (reasoning) |
| Google | [Gemma 4 31B IT](companies/google/gemma-4-31b-it/README.md) | Local/global attention, tool quality and shared-cache drafting | 4.384 (reasoning) |
| Mistral | [Medium 3.5](companies/mistral-ai/mistral-medium-3.5/README.md) | Dense FP8 residency, full-history KV and EAGLE | 4.645 (High) |
| Mistral | [Large 4](companies/mistral-ai/mistral-large-4/README.md) | ~1T MoE residency: FP8 TP8 / NVFP4 TP4 probe; supported in vLLM v0.35.0, still absent from SGLang v1.0.0 | 26.125 (High) |
| Meta | [Muse Glimmer 30B](companies/meta/muse-glimmer-30b/README.md) | Dense 30B with two KV heads: TP1 replication, small global-layer cache, separate DFlash drafter | 6.310 (High) |
| Thinking Machines | [Inkling 2 Mini](companies/thinking-machines/inkling-2-mini/README.md) | Looped 24→48 MoE (18.78 GiB native NVFP4/MXFP8), 48 per-pass KV/conv caches, bundled DSpark; stable in vLLM v0.35.0, `main`/image in SGLang (`EP=TP`) | 20.132 (reasoning) |
| Qwen | [Qwen4 35B A3B](companies/alibaba-qwen/qwen4-35b-a3b/README.md) | 3:1 GDN/QSA + 20B host-offloaded PLE + QAT NVFP4 KV on TP1 (1M native ctx); day-0 on vLLM `main` PR `#71659` & SGLang open PR `#55182` (`0603a611f8`) | 24.715 (Xhigh) |
| NVIDIA | [Nemotron 3 Super 120B A12B](companies/nvidia/nemotron-3-super-120b-a12b/README.md) | Hybrid Mamba-2 / LatentMoE / attention (512 experts, top-22): FP32 SSM state, FP8 or NVFP4 TP1 replication, bundled MTP (vLLM's draft does not inherit `--revision`) and a separate MTPv2 head | none published (AA: deprecated) |
| NVIDIA | [Nemotron 3 Ultra 550B A55B](companies/nvidia/nemotron-3-ultra-550b-a55b/README.md) | 560.5B hybrid Mamba-2 / LatentMoE / GQA: NVFP4 TP4 + EP residency, FP32 Mamba state per request, bundled MTP (k=5); BF16 only at TP8 | 11.759 (reasoning) |
| OpenAI | [gpt-oss-120b](companies/openai/gpt-oss-120b/README.md) | Native MXFP4 experts with BF16 versus MXFP8 activations, 128-token sliding window with learned sinks, Harmony parsing, TP1 replication and EAGLE3 | 3.820 (High) |
| Mistral | [Small 4](companies/mistral-ai/mistral-small-4/README.md) | MLA (320-element cache per layer) + 128-expert MoE with Pixtral vision: Mistral-native load format, FP8 TP1 versus TP2, official NVFP4, EAGLE | 4.297 (reasoning) |
| Meta | [Muse Glimmer 1.5 30B](companies/meta/muse-glimmer-1.5-30b/README.md) | 52 text layers, 39 local and 13 global. Updated image positions, video compression and separate DFlash2 assistants. | Unassigned |
| Mistral | [NemoChonk Nano 95B A7B Preview](companies/mistral-ai/nemochonk-nano-95b-a7b-preview/README.md) | Mistral 5 Nano Preview with 32 GDP and eight sparse mixers, 28 latent MoE sublayers and a 768-wide expert input. | Unassigned |
| Mistral | [NemoChonk Flash 422B A24B Preview](companies/mistral-ai/nemochonk-flash-422b-a24b-preview/README.md) | Mistral 5 Flash Preview with 40 GDP and 12 sparse mixers, 36 latent MoE sublayers and a 1,536-wide expert input. | Unassigned |
| Amazon | [Ergo](companies/amazon/ergo/README.md) | 64 layers, alternating local and global attention at a 3 to 1 ratio. MXFP4 experts and an optional external DSpark draft. | Unassigned |
| Thinking Machines | [Inkling · LightSeek MXFP4](companies/thinking-machines/inkling/README.md) | LightSeek export of the original Inkling model with 66 layers, 55 local attention layers and Quark routed experts. | Unassigned |
| DeepSeek | [DeepSeek V4.1 Flash 1214](companies/deepseek/deepseek-v4.1-flash-1214/README.md) | December Flash checkpoint with compressed attention, Engram layers and an embedded speculative path. | Unassigned |
| DeepSeek | [DeepSeek V4.1 Flash · September](companies/deepseek/deepseek-v4.1-flash-0909/README.md) | Historical Flash checkpoint with 40 target layers and a separate AMD Quark derivative. | Unassigned |

The original eighteen family directories link **95 revision-pinned Hugging Face README snapshots** covering the earlier set of 67 concrete exports and the additional artifacts recorded at that time. The 18 newly linked MI355X variants use pinned source links. Their source IDs, retrieval times and SHA-256 hashes are recorded in the existing registry and catalogs. Upstream relative assets are not mirrored; each copy has a pinned upstream viewing link in the family overview.

[GLOSSARY](GLOSSARY.md) explains the terminology. The [model catalog](catalog/models.json) and [configuration catalog](catalog/configurations.json) hold the consolidated machine-readable records. Where present, read `latest_stable_review` with its date and `huggingface_readme` for card provenance. For GLM-5.4, use the linked sources and `glm_december_23` in the artifact lock.

## Scope

The atlas contains research and reference knowledge alongside the benchmark framework. Keep execution code and tests in `llm-inference-benchmark/`. Private campaign state and raw results stay outside Git. Sanitized snapshots are available as release assets.

Source-derived configurations are **not measured B300 winners**. The actual OEM node inventory, exact engine image and workload determine usable capacity and performance. KServe manages services; vLLM and SGLang execute inference.

The [evidence register](evidence/README.md) retains primary links, retrieval dates and immutable model/source identities. Authored content uses [LICENSE](LICENSE); upstream code and model artifacts retain their own terms.
