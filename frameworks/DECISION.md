# vLLM, SGLang and KServe: justified roles

**December 23, 2026.** [GLM on MI355X](../companies/z-ai/glm-5.4/serving.md) compares vLLM and SGLang behind the same KServe route. For GLM-5.4 the vLLM TP1/DP8/EP8 layout and SGLang TP8 layouts each request eight GPUs. Match external load and prompt budgets before comparing them. The [release and image checks](../reports/mi355x-checkpoints.md#engine-and-runtime-checks) separate upstream versions from the installed control plane.

**December 21, 2026.** [Glimmer 1.5 and Mistral 5 engine comparison](../reports/december-21-serving.md) distinguishes stable releases, merged code, model-specific images and the open NemoChonk ROCm ports. [Muse Glimmer 1.5 30B](../companies/meta/muse-glimmer-1.5-30b/README.md) · [NemoChonk Nano 95B A7B Preview](../companies/mistral-ai/nemochonk-nano-95b-a7b-preview/README.md) · [NemoChonk Flash 422B A24B Preview](../companies/mistral-ai/nemochonk-flash-422b-a24b-preview/README.md)


**MI355X, December 21, 2026.** See the [release and dispatch checks](../reports/mi355x-checkpoints.md#engine-and-runtime-checks). The [comparison guide](../amd/inference/mi355x.md) separates KServe admission from engine capability. Resolve the deployed resource kind, runtime, device mapping, model mount and rendered arguments before comparing endpoints. Record queueing at ingress and inside the engine separately. Keep replicas fixed during a controlled comparison, then test cold start, scaling and a sustained arrival rate. A direct engine check establishes only the path exercised. Native ATOM remains a laboratory control. A vLLM plugin needs independent checks inside the rendered KServe pod.

The upstream release endpoints selected [vLLM 0.35.0](https://github.com/vllm-project/vllm/releases/tag/v0.35.0), [SGLang 1.0.0](https://github.com/sgl-project/sglang/releases/tag/v1.0.0) and [KServe 0.21.0](https://github.com/kserve/kserve/releases/tag/v0.21.0). The [SGLang 1.0.1 tag](https://github.com/sgl-project/sglang/tree/48602b700b00aab999a28a1925c8012bec4c604a) and ROCm image are separate observations. For Ergo, inspect the gfx950 override before choosing an image. The [December lock](../evidence/upstreams.lock.json) records default branches, dated images, release commits and source-only proposals separately.

**December 9, 2026.** Upstream stable engines are now **vLLM v0.35.0** (`4cc0dd4cb9`, CUDA 13.2.1, Python 3.14 default) and **SGLang v1.0.0** (`168f85b3a1`, strict rejection of deprecated `0.5.x` flags, `--admin-api-key`, `sgl-router 0.1.0`), with **KServe v0.21.0** (`v0.22.0-rc0` prerelease) and **NVIDIA Dynamo v1.7.1**. Under mandatory KServe:
- **Inkling 2 Mini:** vLLM `v0.35.0` is the first stable release supporting target + DSpark natively; SGLang requires `main` (PR `#51926`) or `lmsysorg/sglang:inkling-2-mini` with `EP = TP`.
- **Qwen4 35B A3B:** both stable tags exclude `Qwen4MoeForConditionalGeneration`; vLLM `main` (PR `#71659` / `vllm/vllm-openai:qwen4`) is the merged day-0 path while SGLang remains in open PR `#55182` / `lmsysorg/sglang:qwen4`.
- **Kimi K3.1 Pro & GLM 5.3 Flash:** both vLLM `v0.35.0` and SGLang `v1.0.0` now include `KimiK31ForConditionalGeneration` in stable releases (verify exact OCI image commits and host driver before promoting); for **GLM 5.3 Flash**, vLLM `v0.35.0` defaults to `latency_specialized` on GB300 and requires the Rust preprocessing path for multimodal inputs (`#67237`), while SGLang `v1.0.0` changes defaults to `--mamba-full-memory-ratio 0.25` and `--mamba-radix-cache-strategy extra_buffer_lazy` (`#50018`). For **Mistral Large 4**, vLLM `v0.35.0` serves FP8/NVFP4 stably while SGLang support is merged on `main` via PR `#47271` (`1a44597600`) and remains absent from `v1.0.0`. See [December 9 refresh](../reports/dec-2026-engine-and-model-refresh.md).

**November 20, 2026 (historical baseline).** At that release boundary, vLLM v0.34.0 was the first released engine candidate for Mistral Large 4's FP8 and NVFP4 exports, SGLang v0.5.23 lacked the Large 4 model path, and Kimi K3.1 Pro then required separately identified development builds on both engines (before graduating into vLLM v0.35.0 and SGLang v1.0.0 on December 9). For other families, check the exact export, loader, cache dtype and proposed feature combination before comparing engines. The [vLLM v0.34.0 upgrade](../reports/vllm-v034-upgrade.md) and [SGLang November 20 channel review](../reports/sglang-2026-11-20.md) cover the twelve families tracked at that date. No local KServe runtime or B300 result was assessed.

**October 26 recheck (historical):** latest stable identities were then vLLM v0.32.0, SGLang v0.5.22 and KServe v0.21.0. That selected-source assessment is retained as the October 26 entry of each October family's `prior_stable_reviews` in the [model catalog](../catalog/models.json) and in the dated sections of each family serving page. [All catalog model/export README snapshots](../README.md#model-families) are pinned and locally available. The [October 26 channel record](../reports/nightly-readiness.md#october-26-catalog-wide-recheck) keeps the development artifacts of that date separate; unchanged versions do not establish a measured engine winner.

The [October 19 SGLang v0.5.22 review](../reports/sglang-v0522-upgrade.md) updates the SGLang side of the comparison across all eight families. Use it alongside [vLLM v0.32](../reports/vllm-v032-upgrade.md); neither source review establishes a measured engine winner. KServe remains required.

**October 18 release context:** vLLM v0.32.0 is the latest observed release. The [B300 upgrade comparison](../reports/vllm-v032-upgrade.md) supplies version-specific priorities across the catalog; v0.31 remains the controlled baseline. No measured engine ranking or KServe deployment compatibility is inferred from the changelog.

## Decision

**KServe is mandatory in the user's existing infrastructure.** Choose **vLLM or SGLang as the execution engine within KServe**. Begin with a single-node colocated prefill/decode service and select the engine per exact artifact. Introduce disaggregation when measured queueing and transfer economics justify it. [KS](https://kserve.github.io/website/docs/intro) [KSRT](https://kserve.github.io/website/docs/model-serving/generative-inference/overview) [KSLLM](https://kserve.github.io/website/docs/model-serving/generative-inference/llmisvc/llmisvc-overview)

On MI355X the lab comparison also includes native ATOM and vLLM with the ATOM plugin. The latter keeps vLLM scheduling and changes the model implementation. Confirm the selected backend before attributing a result to ATOM. The production integration remains KServe with vLLM or SGLang. [AMD runtime and model qualifications](../amd/inference/mi355x.md)

## From the service endpoint to the next GPU operation

**December 7, 2026.** A request reaches an endpoint that serves the model. In this infrastructure KServe manages the declared service. The installed resource, gateway, controllers and engine image determine the actual network path. If NVIDIA Dynamo is part of that installation, its frontend and router can direct work to engine workers. The engine then has its own scheduling decision to make. This separates service reconciliation, worker selection, token scheduling and execution on a device. [KServe control plane](https://kserve.github.io/website/docs/concepts/architecture/control-plane) · [Dynamo request flow at v1.7.1](https://github.com/ai-dynamo/dynamo/blob/c3420db28514c60335e7bb1dc514f084bf2c51c3/docs/fern/pages/developer-guide/knowledge-base/concepts/system-architecture/architecture.md).

| Question for one request | How to follow it |
| --- | --- |
| Which worker should receive this prompt? | A router can use worker load and the prefix blocks it expects each worker to hold. Check the route and subsequent cache hits on the chosen worker. The worker must still admit the request. [NVIDIA Dynamo](dynamo/ARCHITECTURE.md) |
| Which positions will run in this iteration? | In vLLM V1, follow the request from the API into EngineCore, inspect the scheduler's token and sequence budgets, then follow the work passed to the executor. A newly admitted prompt can span several steps. [vLLM](vllm/SOURCE_REVIEW.md) |
| What can a second request reuse? | In the SGLang radix-cache path, token IDs and their cache context establish the reusable prefix. Follow the branch to its resident KV locations, then the remaining suffix into the next batch. Tokenization and detokenization are separate from that GPU work. [SGLang](sglang/SOURCE_REVIEW.md) |
| What crosses the link between prefill and decode? | The router passes backend-specific transfer metadata. Compatible workers exchange the required state. Metadata, payload, synchronization and subsequent decoding can be observed separately. [Dynamo disaggregated serving](https://github.com/ai-dynamo/dynamo/blob/c3420db28514c60335e7bb1dc514f084bf2c51c3/docs/fern/pages/developer-guide/knowledge-base/concepts/system-architecture/disaggregated-serving.md) |
| Which GPU code actually ran? | Record the model operation, input shape, data types, device, selected backend and a trace of a representative step. One operator can cause several launches. Fusion can combine several operators in one kernel. Kernel duration and time to first token have different start and end events. [Precision and kernels](../reports/precision-and-kernels.md) |

**Worked handoff.** Consider one dense causal decoder with 16 layers, eight KV heads per layer, head dimension 128 and separate BF16 keys and values. Across all layers, one position accounts for `16 × 8 × 128 × 2 × 2 = 65,536` bytes of KV. Worker A receives 13 positions and already has eight compatible positions in full blocks. It computes five new positions. If worker B starts empty and needs the full prompt state, the logical KV payload is **13 × 64 KiB = 832 KiB**. A transfer of only the five new positions would suffice under a different assumption in which B already holds the other eight. Real transfers may include extra data or padding and may overlap other work. [Automatic prefix caching](https://github.com/vllm-project/vllm/blob/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/docs/features/automatic_prefix_caching.md) · [Dynamo handoff](dynamo/ARCHITECTURE.md).

**Release scope (December 7 trace context).** At the December 7 Academy execution trace, the independently released engines were vLLM 0.34.0 (superseded by v0.35.0 on December 8) and SGLang 1.0.0. Dynamo 1.7.1's CUDA image build defaults still pin vLLM **0.33.0** and SGLang **0.5.23**. Read the correct engine revision for the worker image being examined. The image digest, GPU kernel trace and KServe integration for the installed system are still unknown. [Dynamo build inputs](https://github.com/ai-dynamo/dynamo/blob/c3420db28514c60335e7bb1dc514f084bf2c51c3/container/context.yaml) · [vLLM v0.35.0 release](https://github.com/vllm-project/vllm/releases/tag/v0.35.0) · [SGLang v1.0.0 release](https://github.com/sgl-project/sglang/releases/tag/v1.0.0).

## Reading a local execution trace

For a GGUF file, inspect the tensor descriptors and model metadata to establish what is stored. In llama.cpp, inspect the loaded backend, per-layer placement, KV buffers and the execution graph to establish what ran. The release examined in the Academy can place an output layer on the GPU as part of the layer budget. Whether a fused operation is eligible is decided separately. In the mobile example, ONNX Runtime can delegate a supported subgraph to Qualcomm's QNN execution provider, which invokes a selected backend such as HTP. Model format, graph assignment and observed execution answer separate questions. [GGUF specification](https://github.com/ggml-org/ggml/blob/4b326040f9303c302abf1ab9703261be2286b167/docs/gguf.md) · [llama.cpp layer placement](https://github.com/ggml-org/llama.cpp/blob/1579b02545274244eb159d204218d8dfab37baf0/src/llama-model.cpp) · [llama.cpp fused-operation selection](https://github.com/ggml-org/llama.cpp/blob/1579b02545274244eb159d204218d8dfab37baf0/src/llama-context.cpp) · [QNN execution provider v2.8.0](https://github.com/onnxruntime/onnxruntime-qnn/blob/v2.8.0/docs/execution_providers/QNN-ExecutionProvider.md).

The Academy's GGUF example was run locally with CPU and Metal. Its QNN examples describe an execution contract and calculations for a stated target. Cluster deployment in this atlas continues to assume KServe with vLLM or SGLang. [French exercises](../frontend-academie/README.md#explorer-les-tables-les-moteurs-locaux-et-les-interconnexions).

## Why vLLM is a strong first path here


The inspected registry resolves model classes to implementation modules, including `vllm.models.*` namespaces for several newer architectures. Its Kimi DSpark implementation exposes model-specific MLA, draft quantization, hidden-state projection and fused reductions. Official recipes cover the requested families, and Mistral recommends vLLM while also documenting SGLang. These are compatibility and reproducibility reasons, not measured engine rankings. [VREG](https://github.com/vllm-project/vllm/blob/f8460ef23659afd69046a81529ec2295e4c3f686/vllm/model_executor/models/registry.py) [VDS](https://github.com/vllm-project/vllm/blob/f8460ef23659afd69046a81529ec2295e4c3f686/vllm/models/kimi_k3/nvidia/dspark_mla.py) [mistral-medium-3.5-CARD](https://huggingface.co/mistralai/Mistral-Medium-3.5-128B/blob/22b2b868a15677cfa6061277ed2f653d1349a9ab/README.md)

The NVIDIA Flash Next mixed export has a TP8 reference and its MTP loader fix is included in v0.31.0. Kimi's release source also contains selected mixed-precision fixes despite open historical PRs; its old publisher patch is not a drop-in for the refactored release. Exact image/export integration remains a separate question. See [Flash Next's release review](../companies/alibaba-qwen/qwen3.8-flash-next/serving.md) and [Kimi's corrected compatibility analysis](../companies/moonshot-ai/kimi-k3/precision.md).

## Why SGLang is a strong first path here

Its model-specific cookbooks make recurrent-state allocation, cache hierarchy and speculative strategy explicit. Beginning with the October v0.5.21 baseline (and carried forward through v1.0.0), SGLang includes hybrid-model and Kimi correctness/performance work, the merged Kimi mixed NVFP4/FP8 compatibility fix, and multiple quantized GEMM pathways. These justify a first compatibility trial for Kimi NVFP4 and a serious comparison for GLM Flash and Qwen hybrid models. They do not substitute for B300 workload measurements. [GREL](https://github.com/sgl-project/sglang/releases/tag/v0.5.21) [GQUANT](https://github.com/sgl-project/sglang/blob/877be2974aa151a984e52822c028276c2b1e9303/python/sglang/srt/layers/quantization/modelopt_quant.py) [KIMIPR](https://github.com/sgl-project/sglang/pull/35077) [glm-5.3-flash-GR](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5.3-Flash) [qwen3.8-27b-GR](https://docs.sglang.io/cookbook/autoregressive/Qwen/Qwen3.8-27B)

SGLang also has exact-artifact evidence for DeepSeek 0731 TP4 and NVIDIA Flash Next NVFP4 TP1. The latter’s B300 recipe cell is explicitly marked `verified: false`, and its PR reports no new GPU measurements. Documented configurations remain candidates until the target hardware and workload are tested. [deepseek-v4-flash-0731-CARD](https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash-0731/blob/7872f01b1d1fe23eabc4c98b48bffcef5a386062/README.md) [qwen3.8-flash-next-GPR](https://github.com/sgl-project/sglang/pull/41046) [qwen3.8-flash-next-GR-SOURCE](https://raw.githubusercontent.com/sgl-project/sglang/a1eb691ab51bc461378b2fcca8991883add4f1b5/docs/src/snippets/configs/Qwen/qwen3.8-flash-next.jsx)

The inspected SGLang registry can discover an architecture through package entry classes, log an import error, or append a Transformers fallback during normalization. This makes the resolved implementation and import logs important evidence. A registry match alone is weaker than a successful exact-artifact load with verified kernels. [GREG](https://github.com/sgl-project/sglang/blob/877be2974aa151a984e52822c028276c2b1e9303/python/sglang/srt/models/registry.py)

## What KServe contributes

KServe supplies the required deployment and lifecycle layer. Its LLMInferenceService path adds composable LLM configuration, specialized scheduling, distributed workloads and prefill/decode orchestration. Engine precision and kernels remain separate configuration decisions. [KS](https://kserve.github.io/website/docs/intro) [KSLLM](https://kserve.github.io/website/docs/model-serving/generative-inference/llmisvc/llmisvc-overview) [KSCFG](https://kserve.github.io/website/docs/model-serving/generative-inference/llmisvc/llmisvc-configuration)

Match the integration to the existing cluster's resource kind and installed version. A custom-container InferenceService and an LLMInferenceService runtime are separate KServe paths; requiring KServe does not determine which is installed. For advanced vLLM/llm-d routing and transfer, use the compatible LLMInferenceService configuration. An SGLang integration must explicitly preserve its command, ports, readiness, metrics, transfer and cache semantics.

The refreshed [KServe source review](kserve/ARCHITECTURE.md) separates stable capabilities from newer master templates and controller changes. An SGLang runtime template, where present, establishes a particular integration path; prefill/decode transfer, routing metrics and scaling still need their own version-specific qualification.

## Decision matrix (October 8-family baseline; see December 9 bullets above for newer families)

| Requirement | Preferred initial route | Promotion condition |
| --- | --- | --- |
| Exact Kimi NVIDIA NVFP4 compatibility | SGLang with merged mixed-format path | Load, SiTU/scale checks, target-only quality |
| Exact NVIDIA Flash Next NVFP4 | vLLM TP8 baseline; SGLang TP1 documented candidate | Correct mixed MTP/PLE handling and B300 validation in the installed image |
| Mistral producer alignment | vLLM TP8 baseline; SGLang documented comparator | Corrected config, tokenizer and vision validated |
| Qwen/Gemma smaller-model fleet | Either, TP1 baseline | Better node goodput at equal quality/latency |
| Hybrid pool tuning | Benchmark both | Boot-log accounting and cancellation correctness |
| Basic Kubernetes service | Custom-container InferenceService | Server-side schema dry run and readiness test |
| Advanced prefill/decode or cluster routing | Version-matched LLM orchestration | Correct state transfer and measured crossover |

The KServe requirement is fixed; engine, topology and integration recommendations remain conditional. Actual measurements are intentionally absent until run on the target hardware.

## FP8 with FA4: compare the actual execution paths

The October 16 source recheck does not support treating “FP8 + FA4” as one interchangeable configuration across engines.

| Question | vLLM 0.31.0 / selected main | SGLang 0.5.21 / selected main |
| --- | --- | --- |
| Does an FP8 checkpoint select FP8 attention? | No; runtime attention operands and cache settings determine that path | No; checkpoint precision and attention/cache support remain separate |
| Ordinary FP8 KV with generic FA4 on B300 | Eligible BF16 activation/output path quantizes Q and uses FP8 Q/K/V; head geometry and feature restrictions apply | Complete ordinary MHA/GQA FA4 prefill with FP8 KV is not established: the inspected prefill conversion differs from decode, and the documentation marks this combination unsupported |
| Can prefill and decode use different implementations? | Yes, selected backends can dispatch phases internally; the CLI is not a description of every kernel call | Explicit prefill/decode controls exist, but the pair must share a supported cache layout, dtype and page size |
| Is installing standalone FA4 sufficient? | No; the inspected generic route uses vLLM's pinned fork | No; engine integration and its vendored implementation determine supported features |
| Does a generic FA4 override apply to all eight October families (or all 18 catalog families)? | No; sparse MLA, QSA, compressed and recurrent paths have model-specific selection | No; DSA, QSA, compressed and recurrent paths likewise have their own contracts |

The detailed [vLLM trace](vllm/SOURCE_REVIEW.md) and [SGLang trace](sglang/SOURCE_REVIEW.md) provide immutable source links and the exact exclusions. An FP8 checkpoint with a compatible higher precision attention/cache path remains a distinct candidate; native FP8 attention is an additional choice. Select by exact model path, numerical requirements and supported phase pairing before assigning a performance preference. The [workload guide](../reports/optimization.md#when-fp8-plus-fa4-is-a-useful-candidate) explains where each mechanism can help without asserting an unmeasured engine ranking.

## Optimization reasoning

The [optimization guide](../reports/optimization.md) connects engine mechanisms to unique prompts, multi-turn chat and coding agents. The source reviews above explain the recent changes, affected code paths and exclusions. Execution and results belong in the separate implementation repository.

A newer nightly can contain a useful correctness fix and still regress another workload. A kernel can exist before a model calls it. Keep exact export, engine and workload applicability with every recommendation.
