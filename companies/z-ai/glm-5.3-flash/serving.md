# GLM 5.3 Flash: serving and optimization on B300

**MI355X · December 23.** [KServe comparisons and evidence limits](../glm-5.4/serving.md#glm-53-and-flash). Compare FP8 TP4 with MTP5 on vLLM and EAGLE at five steps on SGLang. Check [logical page size](../glm-5.4/serving.md#flash-page-size-on-rocm) and hybrid state rollback. The SGLang MXFP4 selector names OneNexus. The [AMD Quark references](../glm-5.4/serving.md#amd-quark-flash) require a separate source mount.

## December 9, 2026 engine review (vLLM v0.35.0 / SGLang v1.0.0)

**vLLM `v0.35.0` (`4cc0dd4cb9`; OCI image rebuilt from `e16080dbff`, CUDA 13.2.1).** v0.35.0 retains Glm5NextForConditionalGeneration / Glm5NextMTPModel and brings major Blackwell defaults: latency_specialized enabled by default on GB300 (+27.0% publisher-reported E2E throughput, #63102, #67099) and unused MTP post-attention row skipping (+4.2% E2E throughput, #67104). Local B300 KServe measurement remains required. Note vLLM v0.35.0 breaking change #67237 requires the Rust preprocessing path for multimodal GLM-5.3-Flash inputs.

**SGLang `v1.0.0` (`168f85b3a1`).** v1.0.0 retains Glm5NextForConditionalGeneration in glm5_next.py with strict 1.0 flag validation, --admin-api-key, and sgl-router 0.1.0, and changes defaults to --hybrid-cache-checkpoints-level 2 (#49886) and --mamba-full-memory-ratio 0.25 / --mamba-radix-cache-strategy extra_buffer_lazy (#50018). Note only legacy --tool-call-parser glm45 was removed (--reasoning-parser glm45 and --tool-call-parser glm47 remain valid).

**KServe summary.** Compare native FP8 on two TP4 groups against one TP8 group under KServe. Compare RedHat, RadixArk and NVIDIA NVFP4 exports at the same topology before changing state precision, MTP or expert parallelism. Prior November 20 and earlier engine sections below are retained as historical baselines; no B300 benchmark was executed here. [December 9 refresh](../../../reports/dec-2026-engine-and-model-refresh.md)

## November 20 engine and benchmark review

**vLLM v0.34.0.** The v0.34 FP8 MegaMoE path fuses routed/shared experts and expert dispatch/combine for official block-FP8 with TP1, DP and EP. The reported 1.6× compares four B200 GPUs at concurrency 96 against generic DEP4 with MTP acceptance fixed at 3.61. The NVFP4 variant selected in the recipe is RedHat’s distinct compressed-tensors export. [release recipe](https://raw.githubusercontent.com/vllm-project/vllm/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/recipes/models/zai-org/GLM-5.3-Flash.yaml) [FP8 MegaMoE measurements](https://github.com/vllm-project/vllm/pull/60895)

The choice of baseline changes the size of the MegaMoE gain. On the PR’s one-hour AgentX replay at concurrency 96, the same four B200s produced 3,332 output tokens/s with MegaMoE, 2,063 with generic DEP4 and 3,152 with TP4. That is **61.5% over generic DEP4 and 5.7% over TP4**. Mean inter-token latency was 19.5, 45.6 and 18.3 ms respectively. Each arm ran once on a patched nightly, with five proposals and synthetic acceptance length 3.61. Compare both layouts and observed cache hits before assigning a gain to the fused kernel on B300. [Upstream three-arm comparison](https://api.github.com/repos/vllm-project/vllm/pulls/60895)

**SGLang v0.5.23 and development source.** Both the v0.5.23 and main cookbooks map separate B300 NVFP4 options to NVIDIA and RadixArk, using TP8, FP8 E4M3 KV, TRT-LLM DSA and flashinfer_trtllm MoE. The low-latency cell adds native MTP through EAGLE (five steps, top-k one, six draft tokens). Upstream marks the quoted cells verified only for the selected graph/cache/transport combination. RedHat uses a different representation. [release cookbook](https://raw.githubusercontent.com/sgl-project/sglang/297e54fd105e974cdf401e5b4d20253a22c16f90/docs/src/snippets/configs/zai-org/glm-5.3-flash.jsx) [main cookbook](https://raw.githubusercontent.com/sgl-project/sglang/9fc0e2a6ba197f19f00165327adbb7c48cdf8281/docs/src/snippets/configs/zai-org/glm-5.3-flash.jsx)

The tagged vLLM recipe selects the native `glm5_next` tokenizer mode with the Rust frontend. Record the matched Rust binary, compare rendered prompt IDs against the model template and check reasoning and tool-call extraction before interpreting the endpoint measurements. [Tagged recipe](https://raw.githubusercontent.com/vllm-project/vllm/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/recipes/models/zai-org/GLM-5.3-Flash.yaml)

**B300 comparison under KServe.** First compare generic DEP4 with FP8 MegaMoE DEP4 for official FP8 at fixed offered load and KServe group count. Keep speculation off, then repeat with natural MTP acceptance. At TP8 compare each NVFP4 export to official FP8 at fixed KV/recurrent dtypes and image patch counts. Record routed and shared-expert dispatch, peak state, output goodput at p95 TTFT/ITL limits and multimodal/tool accuracy. The installed KServe integration and the serving image digest are inputs to this comparison. No run on the reference node was performed.

## November 6 stable releases: vLLM v0.33.0 and SGLang v0.5.23

The latest stable releases are vLLM v0.33.0 (commit `4ba787ec9959e566d3b587a796dff07673324da5`; the GitHub release object carries tag name `v0.33.0rc3`) and SGLang v0.5.23 (commit `297e54fd105e974cdf401e5b4d20253a22c16f90`). KServe upstream v0.21.0 is unchanged; the installed version remains unknown. This review covers release notes, selected source and publisher recipes at the release commits. No image or B300 workload was executed, and every performance figure quoted is an upstream claim. Full reviews: [vLLM v0.33.0](../../../reports/vllm-v033-upgrade.md), [SGLang v0.5.23](../../../reports/sglang-v0523-upgrade.md).

**Identity.** November 6 Hub head recheck: 2 of 3 concrete variants equal retained pins (README/configuration not re-downloaded). RedHatAI/GLM-5.3-Flash-NVFP4 head moved to fbad79c0 (2026-10-27, "Create LICENSE"); only LICENSE was added (MIT, Z.AI text). Weights, configuration and README unchanged: the retained pin still identifies the serving artifact.

**vLLM v0.33.0.** **Default KV cache becomes FP8** (#61228; PR claims 9.8% higher end-to-end throughput): an unchanged command line now produces a different cache format, so set `--kv-cache-dtype` explicitly in both arms of a release comparison. mHC TileLang decode kernels on Blackwell (#62745). `--mamba-cache-mode` has no effect (#60043). [V033-RELEASE](https://api.github.com/repos/vllm-project/vllm/releases/tags/v0.33.0rc3)

**SGLang v0.5.23.** Interleave-CP breakable prefill graph with DFlash2 (#43182, #43774), NextN layer dropped from the KDA state pool (#44098) and a Python chat template (#45154). The ModelOpt NVFP4 clamp fix #45386 was checked upstream on `nvidia/GLM-5.3-Flash-NVFP4`, which is not an atlas pin; the atlas RedHat NVFP4 export is compressed-tensors and does not use the ModelOpt loader, so that fix is not evidence for it. [S0523-PR45386](https://api.github.com/repos/sgl-project/sglang/pulls/45386) FlashInfer CUTLASS MoE autotune now covers prefill sizes (#43363): longer first startup unless tuning persists or `--disable-flashinfer-autotune` is set. [S0523-RELEASE](https://api.github.com/repos/sgl-project/sglang/releases/tags/v0.5.23)

## October 26 stable release recheck

The latest stable releases are unchanged: vLLM v0.32.0 and SGLang v0.5.22. This selected-source recheck retains the exact model/export revisions and the existing KServe requirement. It does not requalify historical launch arrays or an installed image.

**vLLM v0.32.0:** The KDA layer honors mamba_ssm_cache_dtype. Compare explicit FP32/BF16 recurrent state independently of weight and KV precision; reduced state storage does not establish long-context or speculative-rollback quality. [SP32-SRC-vllm-models-glm5next-common-kda-py](https://raw.githubusercontent.com/vllm-project/vllm/5df63a7203cdb9328d824a27b682e77c7b9928be/vllm/models/glm5next/common/kda.py)

**SGLang v0.5.22:** Retain the official FP8 TP4 control and separate native-MTP comparison. KDA dispatch remains conditional; the pooled index_kpool > 1 guard rejects flagship DCP. External DFlash is a distinct artifact and license scope. [S0522-S-KDA](https://raw.githubusercontent.com/sgl-project/sglang/baa9befa381511cd4d56f83980951e5a45fffc6d/python/sglang/srt/layers/attention/linear/kda_backend.py) [S0522-S-DSA-OVERRIDE](https://raw.githubusercontent.com/sgl-project/sglang/baa9befa381511cd4d56f83980951e5a45fffc6d/python/sglang/srt/arg_groups/model_overrides/deepseek_v2.py)

[Publisher/export README snapshots](README.md#hugging-face-readme-snapshots) · [Stable/main/nightly identities](../../../reports/nightly-readiness.md#october-26-catalog-wide-recheck). The dated detailed comparisons below retain their original evidence scope.

## October 26 optimization and benchmark priorities

Official FP8 TP4 versus TP8, then two independent TP4 groups versus one TP8 group inside the eight-GPU budget; qualify native MTP separately. The [benchmark decision criteria](../../../reports/optimization.md#benchmark-decisions-and-measurement-contract) define common controls and quality gates. These are proposed experiments in the execution repository, not measured results.

**merged development source; absent from v0.5.22 ancestry.** SGLang 45154 adds a Python renderer for GLM-5.3 family templates and avoids repeated Jinja/tool-result work. Selection checks both architecture and checkpoint template; architecture alone is insufficient.

**Comparison:** On one compatible post-merge build, compare the pinned checkpoint Jinja template explicitly supplied as a file with the built-in Python renderer. Keep parser/reasoning choices, tokenizer, CPU allocation, serialized histories and GPU engine settings fixed. Require byte-identical prompts and token IDs before measuring CPU render/tokenize time and gateway-visible tails. Include image histories and media sentinels for Flash.

**Measure and decide:** render/tokenize CPU time and queue delay; TTFT/first-visible-answer p50/p95/p99 with adequate sample counts; tool-result order, escaped arguments and reasoning-retention fidelity; whole coding-task wall time and success. Reject on any prompt/tokenization or parser regression; CPU gain disappears at the KServe route; higher tail latency or task failure rate.

**Evidence limit:** PR microbenchmarks and B200 checks are publisher evidence. Renderer acceleration is not an equivalent whole-request or B300 acceleration. Merge commit ca473ef3 is outside stable ancestry; development wheel inclusion is not established. [O26-GLM-TEMPLATE](https://api.github.com/repos/sgl-project/sglang/pulls/45154) [O26-GLM-TEMPLATE-SOURCE](https://raw.githubusercontent.com/sgl-project/sglang/ca473ef3e437461241de0f3f966406b3a5bd403b/python/sglang/srt/parser/python_chat_template.py) [O26-GLM-TEMPLATE-MANAGER](https://raw.githubusercontent.com/sgl-project/sglang/ca473ef3e437461241de0f3f966406b3a5bd403b/python/sglang/srt/parser/template_manager.py) [O26-GLM-TEMPLATE-ANCESTRY](https://api.github.com/repos/sgl-project/sglang/compare/v0.5.22...ca473ef3e437461241de0f3f966406b3a5bd403b?per_page=1)

Keep recurrent-state, sparse-index and draft precision visible when comparing MTP; a changed effective backend makes this a configuration comparison rather than an isolated drafting effect. [S0522-S-KDA](https://raw.githubusercontent.com/sgl-project/sglang/baa9befa381511cd4d56f83980951e5a45fffc6d/python/sglang/srt/layers/attention/linear/kda_backend.py)

## SGLang v0.5.22 review — October 19

Official FP8 TP4: explicit prefill graph/KDA controls across releases, then native MTP5/1/6. Compare two TP4 KServe groups against one TP8; external DFlash and long-prefill CP are separate arms. The DFlash2 candidate declares CC-BY-NC-ND-4.0; see [artifact terms](precision.md#external-dflash2-artifact-terms).

Read the [release comparison and model-specific argument fragments](../../../reports/sglang-v0522-upgrade.md) and `sglang_v0522_b300_review` in the [catalog](../../../catalog/models.json) for changes, exclusions and proposed experiments. The review compares release source with v0.5.21; it does not qualify an engine image or measure B300 performance. Existing configuration records retain their original scope.

Key constraints: Pooled index_kpool4 rejects flagship DCP. Prefill CP must equalTP; excludes DCP/LayerSplit/mixed chunks/PD/external DFlash and forces prefill graphs disabled. KDA FlashInfer requires safe gate/checkpoint alignment; CuTe verify has BF16-input/FP32-state/head128/conv4/linear-chain gates and fallbacks.

[S0522-R-GRAPH](https://raw.githubusercontent.com/sgl-project/sglang/baa9befa381511cd4d56f83980951e5a45fffc6d/python/sglang/srt/arg_groups/cuda_graph_hook.py) [S0522-S-GLM-SPEC-DEFAULT](https://raw.githubusercontent.com/sgl-project/sglang/baa9befa381511cd4d56f83980951e5a45fffc6d/python/sglang/srt/arg_groups/glm5_next_hook.py) [S0522-S-KDA](https://raw.githubusercontent.com/sgl-project/sglang/baa9befa381511cd4d56f83980951e5a45fffc6d/python/sglang/srt/layers/attention/linear/kda_backend.py)

## vLLM v0.32.0 update (October 18)

Fixed TP4 target-only: FP32 versus newly honored BF16 KDA state; then DCP1/2/4 with interleave4, PCP1 and resolved `FLASHINFER_MLA_SPARSE` on B300. The NoPE-512 path is rejected by `FLASHMLA_SPARSE` on SM10x. KDA layer and model cache specification honor mamba_ssm_cache_dtype; auto stays FP32.

BF16 halves recurrent-state tensors and their recurrent checkpoint/rollback buffers; convolution and other memory do not necessarily shrink. Long-context/rollback quality must pass. See the [v0.32 B300 source review and experiment priorities](../../../reports/vllm-v032-upgrade.md) and `vllm_v032_b300_review` in the [model catalog](../../../catalog/models.json). The version-specific analysis below retains its original scope; no runtime result or launch-array migration is implied.

**Status: unbenchmarked local recommendations.** The upstream recipes are evidence of documented support, not a benchmark of the target B300 node.

## B300 / vLLM v0.31.0 priority (October 17)

Official FP8: two TP4 KServe replicas versus one TP8 group. Investigate FP8 TP2 ×4 replicas, then RedHat mixed NVFP4 TP1 ×8 if runtime memory/kernels permit; MTP separately.

These narrower layouts are hypotheses. FP8 payload about 328 GB excludes TP1 full residency; mixed payload about 198 GB makes TP1 plausible, not guaranteed. Preserve NVFP4 main experts and FP8 MTP experts. These are selected-source candidates inside mandatory KServe, with no engine execution or measured B300 winner. [glm-5.3-flash-INDEX](https://huggingface.co/zai-org/GLM-5.3-Flash/resolve/46a050bec13002ad29ee795c16e61cf4fa3c4a9c/model.safetensors.index.json) [glm-5.3-flash-NV-INDEX](https://huggingface.co/RedHatAI/GLM-5.3-Flash-NVFP4/resolve/18d55bfd5a2194887738da73753975c9d3842f46/model.safetensors.index.json) [glm-5.3-flash-NV-CFG](https://huggingface.co/RedHatAI/GLM-5.3-Flash-NVFP4/raw/18d55bfd5a2194887738da73753975c9d3842f46/config.json) [Q31-CAT-V031-VLLM-MODELS-GLM5NEXT-COMMON-MTP-PY](https://raw.githubusercontent.com/vllm-project/vllm/db9527a46873454610df6dbedf79a36d6bf1a7f6/vllm/models/glm5next/common/mtp.py)

## Engine and topology

Use one TP4 target-only process as a starting candidate, then compare a second independent TP4 replica against a TP8 process. TP4 is a workload hypothesis, not a demonstrated optimum or minimum. SGLang’s Blackwell cookbook selects FlashInfer TRT-LLM MoE; vLLM provides an explicit TP4 FP8 recipe and an optional TP4-prefill plus TP4-decode layout.

First determine whether prefill interference warrants prefill/decode separation. The vLLM recipe requires matching KDA convolution-state layout, KV layout and speculative depth on both sides. A KV-only copy that omits recurrent state is not a correct migration. SGLang documents its PD route as a preview with dummy-weight mechanical checks only; it lacks real-weight load/accuracy qualification, and its current documented PD path does not start with speculative decoding. Keep speculation off and both roles at the same TP size for that separate probe.

The vLLM Flash recipe still contains historical integration/version guidance and differing FlashInfer minimums (0.6.17 in prerequisites versus 0.6.18 in troubleshooting). Released vLLM 0.31.0 instead pins both `flashinfer-python` and `flashinfer-cubin` to **0.7.0.post1** in its CUDA requirements. Preserve the selected engine's dependency set and image digest; installing a loose historical minimum into another image does not establish compatibility. [TOPG-FLASH-VLLM](https://recipes.vllm.ai/zai-org/GLM-5.3-Flash) [TOPG-VLLM-CUDA](https://raw.githubusercontent.com/vllm-project/vllm/db9527a46873454610df6dbedf79a36d6bf1a7f6/requirements/cuda.txt)

For structured responses, the current SGLang recipe resolves the reasoning parser to `glm45` and the tool-call parser to `glm47`; vLLM's current recipe uses `glm47` for both. These settings govern reasoning and tool extraction. A client accepting raw text has a different contract; the parser spelling is not a universal prerequisite for generating tokens. Verify the returned fields on the pinned image. [TOPG-FLASH-SGLANG](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5.3-Flash) [TOPG-FLASH-VLLM](https://recipes.vllm.ai/zai-org/GLM-5.3-Flash)

Parser selection is separate from thinking control. Z.ai's hosted Flash API documents `thinking.type: enabled` as its only supported value. The pinned publisher template always opens `<think>` for a new generation, maps `low`/`high` to those efforts and other values to `max`, and defaults `clear_thinking` to false. It consumes neither `thinking:false` nor `enable_thinking:false`; the cookbook's proposed `thinking:false` toggle therefore has no effect in this template. Hosted-API validation and local-engine handling of unsupported request fields must not be conflated. [TOPG-FLASH-API](https://docs.z.ai/guides/vlm/glm-5.3-flash) [TOPG-FLASH-TEMPLATE](https://huggingface.co/zai-org/GLM-5.3-Flash/raw/46a050bec13002ad29ee795c16e61cf4fa3c4a9c/chat_template.jinja)

`clear_thinking` controls earlier reasoning retained in the prompt. The publisher card recommends true for chat, while the hosted Flash API page recommends false. Keep this source difference explicit with the selected conversation policy; neither setting disables new reasoning. [glm-5.3-flash-CARD](https://huggingface.co/zai-org/GLM-5.3-Flash/raw/46a050bec13002ad29ee795c16e61cf4fa3c4a9c/README.md) [TOPG-FLASH-API](https://docs.z.ai/guides/vlm/glm-5.3-flash)

MTP is optional and separate from reasoning. The cookbook starts its latency profile at 5/1/6 and its throughput profile with speculation off. Use natural acceptance when comparing them: a speculative latency gain can become a throughput loss when verification competes with a large batch. [TOPG-FLASH-SGLANG](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5.3-Flash)

[glm-5.3-flash-VR](https://recipes.vllm.ai/zai-org/GLM-5.3-Flash) [glm-5.3-flash-GR](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5.3-Flash) [glm-5.3-flash-CARD](https://huggingface.co/zai-org/GLM-5.3-Flash/raw/46a050bec13002ad29ee795c16e61cf4fa3c4a9c/README.md) [HW](https://docs.nvidia.com/dgx/dgxb300-user-guide/introduction-to-dgxb300.html)

## Build and exporter-specific settings

At the October 16 review, the SGLang cookbook required a build containing Flash support, described as **0.5.20 or later**; the stable release observed then was 0.5.21. The October 19 v0.5.22 review above supersedes that release observation. The October 16 review used vLLM 0.31.0 and found older special-image guidance in the cookbook; the v0.32 comparison above has a separate source basis. Keep a stable build comparison and a separately pinned candidate build if required fixes are missing. No release or nightly container was executed here. [glm-5.3-flash-GR](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5.3-Flash) [GREL](https://github.com/sgl-project/sglang/releases/tag/v0.5.21) [VREL](https://github.com/vllm-project/vllm/releases/tag/v0.31.0)

The RedHat card's target-only recipe uses `vllm/vllm-openai:glm53-flash`, TP4, `--no-enable-flashinfer-autotune`, `--tool-call-parser glm47`, `--enable-auto-tool-choice` and **`--reasoning-parser glm45`**. Its MTP example additionally sets five speculative tokens, `--disable-custom-all-reduce`, expandable CUDA allocations and `--gpu-memory-utilization 0.85`. It does not prescribe 0.88. These are source settings for that export/image tag, not universal options for current vLLM. Resolve the tag to a digest and inspect dependency versions before proposing an executable replacement; the stored probe does not certify this special image. [glm-5.3-flash-NV](https://huggingface.co/RedHatAI/GLM-5.3-Flash-NVFP4/raw/18d55bfd5a2194887738da73753975c9d3842f46/README.md)

That RedHat parser recipe differs from the current vLLM official-FP8 recipe's `glm47` reasoning parser. Keep the parser choice with its exact artifact/build provenance, then test raw output, separated reasoning and tool arguments. Neither spelling should be silently copied across all builds.

Native speculation is documented in both engines. SGLang's `--speculative-algorithm EAGLE` serves the checkpoint's own MTP layer; the cookbook says upstream folds the older `NEXTN` spelling into `EAGLE`. Its 5/1/6 settings mean steps/top-k/draft tokens. vLLM specifies `{"method":"mtp","num_speculative_tokens":5}`. The external DFlash2 checkpoint is a distinct experiment requiring separate target/draft identities. For the RedHat export, independently verify the FP8 MTP expert group and state rollback before drawing a conclusion about NVFP4-plus-MTP quality. [TOPG-FLASH-SGLANG](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5.3-Flash) [TOPG-FLASH-VLLM](https://recipes.vllm.ai/zai-org/GLM-5.3-Flash)

## Optimization questions

Compare target-only operation (omit speculation flags) with 1/3/5 draft steps; TP4 versus TP8; independent replicas versus 4+4 disaggregation; the supported KV/backend pairs (FP8 + TRT-LLM DSA versus BF16 + TileLang DSA in SGLang CUDA); controlled KDA pool sizes. Add multi-image and long multi-turn tests with cancellation, context-cache reuse and state rollback.

Capture actual GPU memory, compute capability, peer topology and software versions before interpreting a layout. Record model/export revision, image digest, effective cache dtype and selected kernels together.

## Remaining uncertainty

The November 20 review distinguishes all three NVFP4 exports by their main-model and MTP storage. Loader peaks, draft acceptance, multimodal quality and the KDA/KV allocation that best serves the workload remain unmeasured. [Export comparison and tensor headers](precision.md#november-20-export-contracts)
