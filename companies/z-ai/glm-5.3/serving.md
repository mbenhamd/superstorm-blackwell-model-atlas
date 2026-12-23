# GLM 5.3: serving and optimization on B300

**MI355X · December 23.** [KServe comparisons and evidence limits](../glm-5.4/serving.md#glm-53-and-flash). Compare FP8 TP8 on vLLM and SGLang. The separate vLLM v0.31.0 pair tests AMD Quark MXFP4 experts with FP8 attention against native FP8.

## December 9, 2026 engine review (vLLM v0.35.0 / SGLang v1.0.0)

**vLLM `v0.35.0` (`4cc0dd4cb9`; OCI image rebuilt from `e16080dbff`, CUDA 13.2.1).** v0.35.0 retains Glm5NextForConditionalGeneration / Glm5NextMTPModel in registry.py on Python 3.14 / CUDA 13.2.1 / FlashInfer 0.7.6.post1 with Blackwell flashinfer_nvlink_one_sided all2all default. B300 runtime execution and FP8/NVFP4 accuracy parity remain unmeasured.

**SGLang `v1.0.0` (`168f85b3a1`).** v1.0.0 retains Glm5NextForConditionalGeneration in glm5_next.py. The catalog recipe's --reasoning-parser glm45 and --tool-call-parser glm47 both remain valid in v1.0.0 (only legacy --tool-call-parser glm45 was removed under #51074). Admin endpoints require --admin-api-key. Keep prior FP8/DCP8 caution until FlashInfer issue #6389 is verified resolved in the deployed build.

**KServe summary.** Use official block-FP8 TP8, DCP1 and target-only on KServe as the reference. Compare vLLM’s Inferact and SGLang’s RadixArk NVFP4 recipes. Keep RedHat and NVIDIA exports as separate accuracy and loader probes. Prior November 20 and earlier engine sections below are retained as historical baselines; no B300 benchmark was executed here. [December 9 refresh](../../../reports/dec-2026-engine-and-model-refresh.md)

## November 20 engine and benchmark review

**vLLM v0.34.0.** The v0.34 sparse-MLA prefill path can shard query tokens under TP for eligible large prefill batches (default threshold 1,024 tokens). DCP, PCP and HiSparse exclude this path. The dense MQA indexer defaults to FP32 logits. `indexer_logits_dtype` can select BF16 there. The separate sparse MQA logits path computes BF16. The recipe’s NVFP4 entry is Inferact, whose expert-only ModelOpt metadata differs from the RedHat compressed-tensors and NVIDIA mixed exports. [release recipe](https://raw.githubusercontent.com/vllm-project/vllm/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/recipes/models/zai-org/GLM-5.3.yaml) [prefill sharding PR](https://github.com/vllm-project/vllm/pull/63956) [indexer precision PR](https://github.com/vllm-project/vllm/pull/64580) [release attention configuration](https://raw.githubusercontent.com/vllm-project/vllm/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/config/attention.py) [Release indexer](https://raw.githubusercontent.com/vllm-project/vllm/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/layers/sparse_attn_indexer.py)

The 1,024-token threshold applies to scheduled prefill tokens after decode tokens in a step. At least one prefill sequence must also extend beyond the checkpoint’s 2,048-entry index top-k, and the split must assign tokens to every TP rank. Full graph capture for mixed batches excludes this path. A batch of short independent prompts can meet the token threshold and still skip sharding. Record the executed path for both prompt mixes. [Release attention eligibility](https://raw.githubusercontent.com/vllm-project/vllm/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/model_executor/layers/attention/sparse_mla_attention.py) [Release step split](https://raw.githubusercontent.com/vllm-project/vllm/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/v1/attention/ops/shardq.py) [Publisher configuration](https://huggingface.co/zai-org/GLM-5.3/raw/ba32f8c19c8738e2c57c71798c601d477a7bf844/config.json)

PR #63956’s C1 serving comparison used the **NVIDIA** NVFP4 export at TP4 on four B300s. At 1,000,000 input tokens and 256 output tokens, server TTFT fell from 162.55 to 62.04 s. The measured version used an 8,192-token sharding threshold, a 16,384-token batch budget and an earlier implementation. Its throughput includes input and output tokens. The release recipe selects Inferact for NVFP4, so both the measured build and export matter when comparing results. [Upstream timing and protocol](https://api.github.com/repos/vllm-project/vllm/pulls/63956) [Tagged recipe](https://raw.githubusercontent.com/vllm-project/vllm/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/recipes/models/zai-org/GLM-5.3.yaml)

**SGLang v0.5.23 and development source.** The v0.5.23 cookbook selects RadixArk’s ModelOpt expert-only NVFP4. Its B300 TP8 low-latency cell couples five EAGLE steps/six draft tokens to a cap of 16 requests. The throughput cell couples attention DP8 to two steps/three draft tokens and a cap of 256. Keep TP8 DCP1 as the control. At TP8/DCP8 the kernel receives 64 query heads. Issue #6389 reports corrupt outputs and log-sum-exp values on B300 with FP8 queries and KV at FlashInfer 0.7.0.post1. SGLang v0.5.23 pins 0.7.2. Its selector retains the 64-head path and names the same fused-attention binary package and checksum. Keep that FP8/DCP8 path excluded pending a numerical comparison on the deployed binary. This restriction follows the attention dtype across weight exports. [release cookbook](https://raw.githubusercontent.com/sgl-project/sglang/297e54fd105e974cdf401e5b4d20253a22c16f90/docs/src/snippets/configs/zai-org/glm-5.3.jsx) [main cookbook](https://raw.githubusercontent.com/sgl-project/sglang/9fc0e2a6ba197f19f00165327adbb7c48cdf8281/docs/src/snippets/configs/zai-org/glm-5.3.jsx) [FlashInfer issue 6389](https://github.com/flashinfer-ai/flashinfer/issues/6389) [SGLang dependency pin](https://raw.githubusercontent.com/sgl-project/sglang/297e54fd105e974cdf401e5b4d20253a22c16f90/python/pyproject.toml) [FlashInfer artifact identity](https://raw.githubusercontent.com/flashinfer-ai/flashinfer/d84335d8c54e0c8f9f7e22faa15c7e34a58abf94/flashinfer/artifacts.py) [0.7.2 selector](https://raw.githubusercontent.com/flashinfer-ai/flashinfer/d84335d8c54e0c8f9f7e22faa15c7e34a58abf94/include/flashinfer/trtllm/fmha/fmhaKernels.cuh)

The tagged vLLM recipe selects the native `glm5_next` tokenizer mode with the Rust frontend. Record the matched Rust binary, compare rendered prompt IDs against the model template and check reasoning and tool-call extraction before interpreting the endpoint measurements. [Tagged recipe](https://raw.githubusercontent.com/vllm-project/vllm/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/recipes/models/zai-org/GLM-5.3.yaml)

**B300 comparison under KServe.** Measure cold 32K and 128K prefills with target-only TP8/DCP1, a fixed chunk limit and the same indexer path and logits precision. Record p95 TTFT, executed sparse kernel and uncached input tokens/s. Compare NVFP4 exports using the same token IDs, KV dtype, reasoning budget and tool-scoring rubric. Test RadixArk MTP depth at one fixed running-request cap before changing attention DP. The installed KServe integration and the serving image digest are inputs to this comparison. No run on the reference node was performed.

## November 6 stable releases: vLLM v0.33.0 and SGLang v0.5.23

The latest stable releases are vLLM v0.33.0 (commit `4ba787ec9959e566d3b587a796dff07673324da5`; the GitHub release object carries tag name `v0.33.0rc3`) and SGLang v0.5.23 (commit `297e54fd105e974cdf401e5b4d20253a22c16f90`). KServe upstream v0.21.0 is unchanged; the installed version remains unknown. This review covers release notes, selected source and publisher recipes at the release commits. No image or B300 workload was executed, and every performance figure quoted is an upstream claim. Full reviews: [vLLM v0.33.0](../../../reports/vllm-v033-upgrade.md), [SGLang v0.5.23](../../../reports/sglang-v0523-upgrade.md).

**Identity.** November 6 Hub head recheck: 4 of 4 concrete variants equal retained pins (README/configuration not re-downloaded).

**vLLM v0.33.0.** Scale calculation is skipped in `concat_and_cache_mla` (#62102; PR claims 1.2-3.0% better TPOT on B300, not reproduced) and per-token-group quant is added (#60927). Lookahead block hashes are on by default for MTP prefix caching (#61589) and switch off automatically with any KV connector: re-baseline prefix-cache hit rates. [V033-RELEASE](https://api.github.com/repos/vllm-project/vllm/releases/tags/v0.33.0rc3)

**SGLang v0.5.23.** FlashInfer #6389 remains open and `dsa_dcp.py` is byte-identical to v0.5.22, so keep the FP8 DCP8 exclusion. New: DSA top-k overflow/exactness fixes (#37625, #37941) and a token-first sparse-attention output layout fix for the `tilelang`/`triton` DSA sub-backends (#46424; numerics unchanged), `--dcp-replicate-q-proj` for block-FP8 (#46359), GLM DSA/MTP with PD and CPU HiCache (#42973), and Python chat-template rendering for GLM-5.3 and GLM-5.3-Flash (#45154): re-baseline chat rendering. Generic ModelOpt NVFP4 MoE fixes (#45289 replacing #44858, #45386; routing scale #44901, #44904) can apply to the ModelOpt exports (`Inferact/GLM-5.3-NVFP4`, `quant_method: modelopt`; additional `nvidia/GLM-5.3-NVFP4`, ModelOpt `MIXED_PRECISION`), depending on the resolved MoE runner and all-to-all path (inference; no GLM-specific release-note item); the RedHat compressed-tensors export does not use the ModelOpt loader. Rerun correctness on each ModelOpt arm before throughput. [S0523-PR46424](https://api.github.com/repos/sgl-project/sglang/pulls/46424), [S0523-PR45289](https://api.github.com/repos/sgl-project/sglang/pulls/45289), [S0523-PR45386](https://api.github.com/repos/sgl-project/sglang/pulls/45386), [S0523-RELEASE](https://api.github.com/repos/sgl-project/sglang/releases/tags/v0.5.23), [S0523-FLASHINFER-6389](https://api.github.com/repos/flashinfer-ai/flashinfer/issues/6389), [S0523-DSA-DCP](https://raw.githubusercontent.com/sgl-project/sglang/297e54fd105e974cdf401e5b4d20253a22c16f90/python/sglang/srt/layers/attention/dsa/dsa_dcp.py), [S0523-DSA-DCP-V0522](https://raw.githubusercontent.com/sgl-project/sglang/baa9befa381511cd4d56f83980951e5a45fffc6d/python/sglang/srt/layers/attention/dsa/dsa_dcp.py)

## October 26 stable release recheck

The latest stable releases are unchanged: vLLM v0.32.0 and SGLang v0.5.22. This selected-source recheck retains the exact model/export revisions and the existing KServe requirement. It does not requalify historical launch arrays or an installed image.

**vLLM v0.32.0:** The flagship auto-KV hook selects FP8 E4M3 on CUDA family 10, including B300, independent of target weight precision. Hold explicit KV precision constant when comparing exports or releases; this hook does not cover GLM Flash. [SP32-SRC-vllm-model_executor-models-config-py](https://raw.githubusercontent.com/vllm-project/vllm/5df63a7203cdb9328d824a27b682e77c7b9928be/vllm/model_executor/models/config.py)

**SGLang v0.5.22:** Keep TP8/DCP1 as the target-only control; DCP2/4 and native MTP are separate candidates. The FP8 64-head sparse-MLA corruption report remains open, so FP8/DCP8 stays excluded pending an artifact-specific fix. DCP rejects HiSparse, HiCache and P/D. [S0522-S-DSA-OVERRIDE](https://raw.githubusercontent.com/sgl-project/sglang/baa9befa381511cd4d56f83980951e5a45fffc6d/python/sglang/srt/arg_groups/model_overrides/deepseek_v2.py) [S0522-S-DCP](https://raw.githubusercontent.com/sgl-project/sglang/baa9befa381511cd4d56f83980951e5a45fffc6d/python/sglang/srt/layers/attention/dsa/dsa_dcp.py) [S0522-S-FI6389](https://api.github.com/repos/flashinfer-ai/flashinfer/issues/6389)

[Publisher/export README snapshots](README.md#hugging-face-readme-snapshots) · [Stable/main/nightly identities](../../../reports/nightly-readiness.md#october-26-catalog-wide-recheck). The dated detailed comparisons below retain their original evidence scope.

## October 26 optimization and benchmark priorities

Official FP8 TP8 versus two independent TP4 groups; compare an exact NVFP4 export only with matched cache precision and quality. Retain the FP8/DCP8 corruption exclusion. The [benchmark decision criteria](../../../reports/optimization.md#benchmark-decisions-and-measurement-contract) define common controls and quality gates. These are proposed experiments in the execution repository, not measured results.

**merged development source; absent from v0.5.22 ancestry.** SGLang 45154 adds a Python renderer for GLM-5.3 family templates and avoids repeated Jinja/tool-result work. Selection checks both architecture and checkpoint template; architecture alone is insufficient.

**Comparison:** On one compatible post-merge build, compare the pinned checkpoint Jinja template explicitly supplied as a file with the built-in Python renderer. Keep parser/reasoning choices, tokenizer, CPU allocation, serialized histories and GPU engine settings fixed. Require byte-identical prompts and token IDs before measuring CPU render/tokenize time and gateway-visible tails. The flagship is text-only; image workloads are inapplicable.

**Measure and decide:** render/tokenize CPU time and queue delay; TTFT/first-visible-answer p50/p95/p99 with adequate sample counts; tool-result order, escaped arguments and reasoning-retention fidelity; whole coding-task wall time and success. Reject on any prompt/tokenization or parser regression; CPU gain disappears at the KServe route; higher tail latency or task failure rate.

**Evidence limit:** PR microbenchmarks and B200 checks are publisher evidence. Renderer acceleration is not an equivalent whole-request or B300 acceleration. Merge commit ca473ef3 is outside stable ancestry; development wheel inclusion is not established. [O26-GLM-TEMPLATE](https://api.github.com/repos/sgl-project/sglang/pulls/45154) [O26-GLM-TEMPLATE-SOURCE](https://raw.githubusercontent.com/sgl-project/sglang/ca473ef3e437461241de0f3f966406b3a5bd403b/python/sglang/srt/parser/python_chat_template.py) [O26-GLM-TEMPLATE-MANAGER](https://raw.githubusercontent.com/sgl-project/sglang/ca473ef3e437461241de0f3f966406b3a5bd403b/python/sglang/srt/parser/template_manager.py) [O26-GLM-TEMPLATE-ANCESTRY](https://api.github.com/repos/sgl-project/sglang/compare/v0.5.22...ca473ef3e437461241de0f3f966406b3a5bd403b?per_page=1)

Do not replace the DSA sparse-MLA path with ordinary FA4. The fresh template candidate addresses host preprocessing and does not remove the separate sparse-cache/DCP restriction. [S0522-S-FI6389](https://api.github.com/repos/flashinfer-ai/flashinfer/issues/6389)

## SGLang v0.5.22 review — October 19

Official FP8 TP8 target-only DCP1 control, then DCP2 and native MTP5/1/6; optional DCP4. Hold FP8 DCP8 pending a verified sparse-kernel fix.

Read the [release comparison and model-specific argument fragments](../../../reports/sglang-v0522-upgrade.md) and `sglang_v0522_b300_review` in the [catalog](../../../catalog/models.json) for changes, exclusions and proposed experiments. The review compares release source with v0.5.21; it does not qualify an engine image or measure B300 performance. Existing configuration records retain their original scope.

Key constraints: FP8 TP8/DCP8 reaches reported64-query-head B300 sparse-kernel corruption; DCP2/4 gather16/32. Release chunks rows only. Issue author expects affected artifact inFlashInfer0.7.1; not reproduced here. DCP requires supported Blackwell TRT-LLM route and attentionTP divisibility; excludes CP/HiSparse/HiCache/PD/unified memory/pooled index/tree draft.

[S0522-S-DCP](https://raw.githubusercontent.com/sgl-project/sglang/baa9befa381511cd4d56f83980951e5a45fffc6d/python/sglang/srt/layers/attention/dsa/dsa_dcp.py) [S0522-S-DSA-OVERRIDE](https://raw.githubusercontent.com/sgl-project/sglang/baa9befa381511cd4d56f83980951e5a45fffc6d/python/sglang/srt/arg_groups/model_overrides/deepseek_v2.py) [S0522-S-DCP-DOC](https://raw.githubusercontent.com/sgl-project/sglang/baa9befa381511cd4d56f83980951e5a45fffc6d/docs/docs/advanced_features/dcp.mdx)

## vLLM v0.32.0 update (October 18)

Explicit KV-matched v0.31/v0.32 control; then BF16 versus FP8 KV at TP8 and independent TP4 KServe groups. GlmMoeDsa auto KV selects FP8 on CUDA family10 including B300, independent of target weight precision.

Explicit FP8 profiles already chose FP8; do not count default change as new savings. GLM Flash does not inherit this hook. See the [v0.32 B300 source review and experiment priorities](../../../reports/vllm-v032-upgrade.md) and `vllm_v032_b300_review` in the [model catalog](../../../catalog/models.json). The version-specific analysis below retains its original scope; no runtime result or launch-array migration is implied.

**Status: unbenchmarked local recommendations.** The upstream recipes are evidence of documented support, not a benchmark of the target B300 node.

## B300 / vLLM v0.31.0 priority (October 17)

Official FP8 TP8 reference versus two independent TP4 KServe replicas. Compare RedHat or Inferact NVFP4 at TP4; native MTP 1/3/5 separately.

Match KV precision before attributing differences to the exporter. NVFP4 TP2 is only a memory probe; approximately 232 GB serialized weights/rank precede cache/workspace. DSA requires its sparse MLA path, not ordinary FA4. These are selected-source candidates inside mandatory KServe, with no engine execution or measured B300 winner. [glm-5.3-CARD](https://huggingface.co/zai-org/GLM-5.3/raw/ba32f8c19c8738e2c57c71798c601d477a7bf844/README.md) [glm-5.3-NV](https://huggingface.co/RedHatAI/GLM-5.3-NVFP4/raw/c8917e4258572c405575855ff53effe58c17a38e/README.md) [Q31-CAT-GLM-5-3-RECIPE-YAML](https://raw.githubusercontent.com/vllm-project/recipes/d5fc1f55cee70f4e1944f2dd4f7569cb8276ad94/models/zai-org/GLM-5.3.yaml) [Q31-CAT-V031-VLLM-MODELS-DEEPSEEK-V32-NVIDIA-MTP-PY](https://raw.githubusercontent.com/vllm-project/vllm/db9527a46873454610df6dbedf79a36d6bf1a7f6/vllm/models/deepseek_v32/nvidia/mtp.py)

## Engine and topology

Begin with the official FP8 checkpoint at TP8 and a deliberately capped 64K application context on each engine. Align effective KV precision, parsers, template and workload before interpreting an engine difference. The publisher BF16 checkpoint at TP8 is a useful separately qualified reference: its 1.507 TB serialized payload fits within the reference node's aggregate capacity, but actual load, cache and graph headroom remain gates. Casting FP8 weights is not this reference.

Compare TP4 for a specific NVFP4 export against TP8. Two independent TP4 replicas, with either FP8 or a qualified NVFP4 export, remain candidates: they duplicate weights across the node and divide cache capacity between services, and each process must fit its workload on a disjoint GPU group. NVIDIA/SGLang versus RedHat/vLLM changes exporter and engine together; it is a service-configuration comparison, not evidence that either engine is faster.

MTP is optional. Add it after the non-speculative baseline is qualified; five proposals are a documented latency candidate, not a model requirement or a measured optimum. In the current SGLang cookbook, the reasoning parser resolves to `glm45` and the tool-call parser to `glm47`; the latter parses the newer `<tool_call>/<arg_key>/<arg_value>` format. Parsers produce structured reasoning/tool fields; they do not enable generation or MTP. [TOPG-GLM-SGLANG](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5.3)

The official vLLM recipe contains inconsistent historical minimum-version labels. The lock file records the current release and inspected main separately rather than pretending that the recipe proves one exact minimum supported version.

[glm-5.3-VR](https://recipes.vllm.ai/zai-org/GLM-5.3) [glm-5.3-GR](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5.3) [glm-5.3-CARD](https://huggingface.co/zai-org/GLM-5.3/raw/ba32f8c19c8738e2c57c71798c601d477a7bf844/README.md) [HW](https://docs.nvidia.com/dgx/dgxb300-user-guide/introduction-to-dgxb300.html)

## Exact recipe boundaries, rechecked 2026-10-16

These are **published settings**, not qualified commands or new launch configurations. Stable releases observed today are vLLM 0.31.0 and SGLang 0.5.21; neither a release number nor a mutable `latest` tag proves that a particular export works. Pin the selected image digest, dependencies and model snapshot before running. [RR-GLM-VLLM-RELEASE](https://github.com/vllm-project/vllm/releases/tag/v0.31.0) [RR-GLM-SGLANG-RELEASE](https://github.com/sgl-project/sglang/releases/tag/v0.5.21)

| Artifact and source | Settings the source actually documents | Qualification boundary |
| --- | --- | --- |
| Official FP8; [TOPG-GLM-VLLM](https://recipes.vllm.ai/zai-org/GLM-5.3) | TP8, FP8 KV, `glm47` for both reasoning and tool parsing, automatic tool choice and MTP five proposals. Its full-1M B200 example sets `--max-num-seqs 32`. | Target-only is a control made by removing MTP. Native FP8 with EP, 1M context and 128 sequences is an adaptation, not this published recipe; the EP example belongs to Inferact NVFP4. The page's 0.28 installation and 0.29 badge conflict. |
| NVIDIA NVFP4 at `e3b8f9f2fad29727dfa95e766c5cac18ea1414bf`; [TOPG-GLM-NVIDIA-CARD](https://huggingface.co/nvidia/GLM-5.3-NVFP4/raw/e3b8f9f2fad29727dfa95e766c5cac18ea1414bf/README.md) | SGLang `--tp-size 8 --context-length 400000 --quantization modelopt_fp4 --tool-call-parser glm47 --reasoning-parser glm45 --trust-remote-code --mem-fraction-static 0.90`; source uses `lmsysorg/sglang:latest` and `transformers>=5.3.0`. | Uncatalogued candidate. No immutable engine image is supplied, and the shell block has a stray trailing quote. Its quality evaluation spans two four-GPU B300 nodes. The command does not explicitly select FP8 KV or NEXTN/MTP; adding those changes the configuration. |
| RedHat NVFP4; [pinned card](https://huggingface.co/RedHatAI/GLM-5.3-NVFP4/raw/c8917e4258572c405575855ff53effe58c17a38e/README.md) | vLLM TP4, `fp8_e4m3` KV, `glm45` reasoning, string chat content, trusted remote code and MTP five proposals. | The card does not configure automatic tool choice. Qualify the tool path separately, and remove speculation for the target-only control. |
| Inferact NVFP4; [vLLM recipe](https://recipes.vllm.ai/zai-org/GLM-5.3) | TP8 plus expert parallelism, FP8 E4M3 KV, `glm47` reasoning/tool parsers and automatic tool choice. | Its pinned artifact is resolved; ModelOpt loader, calibration and quality still need independent qualification. |

For SGLang DSA, retain the documented `sgl-kernel` indexer top-k backend unless another backend is specifically qualified. The current cookbook selects FP8 KV and TRT-LLM DSA on Blackwell. Native MTP uses `EAGLE` with low-latency settings 5 steps / top-k 1 / 6 draft tokens, or balanced 1/1/2; these counts are not interchangeable with vLLM's `num_speculative_tokens=5`. Record the effective backend and natural acceptance. [glm-5.3-GR](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5.3)

The 400K NVIDIA evaluation limit and 1,048,576-token model limit describe different scopes. Changing a context flag does not create cache memory, and reducing the number of scheduled sequences does not prove that even one maximum-length request fits. Long prompts, generated reasoning and tool history all use the request's context budget.

## Reasoning contract

Z.ai's hosted API supports `thinking.type: enabled` only and explicitly warns that `disabled` requests fail. The pinned local template unconditionally opens `<think>` when adding a generation prompt, accepts `low`/`high` effort and maps other values to `max`; it does not read `thinking` or `enable_thinking`. This establishes the template behavior, not that every local engine rejects the same JSON field as the hosted API. `clear_thinking` changes retained reasoning history, not whether the new response starts with reasoning. [TOPG-GLM-API](https://docs.z.ai/guides/llm/glm-5.3) [TOPG-GLM-TEMPLATE](https://huggingface.co/zai-org/GLM-5.3/raw/ba32f8c19c8738e2c57c71798c601d477a7bf844/chat_template.jinja)

## Optimization questions

Compare FP8 TP8; NVFP4 TP4; NVFP4 TP8; two isolated TP4 replicas; and MTP off versus 1/3/5 proposals. Report total node goodput, not only one replica’s tokens/second. Verify the same reasoning effort and retained conversation fields. The pinned publisher template defaults to `reasoning_effort=max` and `clear_thinking=false`; the publisher recommends explicitly enabling `clear_thinking` for chat. Treat those choices as workload settings, not performance-free toggles.

Capture actual GPU memory, compute capability, peer topology and software versions before interpreting a layout. Record model/export revision, image digest, effective cache dtype and selected kernels together.

The included FP8 vLLM profile explicitly selects FP8 KV, while the NVFP4 profile leaves KV selection to the engine. Record the effective cache dtype and align it through a validated setting before attributing differences to weight precision; otherwise treat cache precision as a separate experimental variable.

## Remaining uncertainty

Actual per-rank load and cache capacity on this node; exporter-specific quality under the application prompts; inclusion of required fixes in the selected image; and the workload crossover between vLLM and SGLang remain unmeasured. The 743B/753B accounting is now reconciled. See [architecture](architecture.md) for the pinned metadata calculation.
