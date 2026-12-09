# Kimi K3: serving and optimization on B300

## December 9, 2026 engine review (vLLM v0.35.0 / SGLang v1.0.0)

**vLLM `v0.35.0` (`4cc0dd4cb9`; OCI image rebuilt from `e16080dbff`, CUDA 13.2.1).** v0.35.0 retains KimiK3ForConditionalGeneration, KimiLinearForCausalLM, and KimiK3MTPModel in registry.py on Python 3.14 / CUDA 13.2.1 / FlashInfer 0.7.6.post1, and enables copy-engine NVLink PP transport and flashinfer_nvlink_one_sided all2all by default on Blackwell. B300 runtime qualification remains unexecuted.

**SGLang `v1.0.0` (`168f85b3a1`).** v1.0.0 retains KimiK3ForConditionalGeneration in kimi_k3.py while introducing strict rejection of unsupported/deprecated 0.5.x flags, --admin-api-key for admin endpoints, sgl-router 0.1.0, and opt-in flash-attn-4. Verify image tag provenance (lmsysorg/sglang:v1.0.0 vs v1.0.0-runtime) before B300 qualification.

**KServe summary.** Use native MXFP4 TP8 target-only as the KServe control. Compare the vLLM RedHat compressed-tensors NVFP4 recipe and the SGLang NVIDIA ModelOpt NVFP4 recipe with the same inputs, caches and request limits. The concrete RedHat FP8-BLOCK weights exceed this node’s advertised HBM. Prior November 20 and earlier engine sections below are retained as historical baselines; no B300 benchmark was executed here. [December 9 refresh](../../../reports/dec-2026-engine-and-model-refresh.md)

## November 20 engine and benchmark review

**vLLM v0.34.0.** The v0.34 recipe selects RedHatAI/Kimi-K3-NVFP4 for NVFP4 and RedHatAI/Kimi-K3-speculator.dspark for the default optional draft (eight proposals, probabilistic drafting, block rejection). The opt-in KIMI_K3_KV_BALANCED_MLA backend splits each request’s MLA history by length. Its gates include BF16 input, FP8 KV and SM10.x. The PR’s decode attention comparison used GB300, with end-to-end AgentX results on different parallel layouts. [release recipe](https://raw.githubusercontent.com/vllm-project/vllm/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/recipes/models/moonshotai/Kimi-K3.yaml) [KV-balanced MLA PR](https://github.com/vllm-project/vllm/pull/63638)

**SGLang v0.5.23 and development source.** v0.5.23 and main select the NVIDIA ModelOpt mixed export for the NVFP4 option with flashinfer_trtllm and an export-specific development image. The native route uses different expert handling. Preserve SiTU and exporter-specific scale finalization when testing NVIDIA, and pin the image and kernel dependencies. [release cookbook](https://raw.githubusercontent.com/sgl-project/sglang/297e54fd105e974cdf401e5b4d20253a22c16f90/docs/src/snippets/configs/moonshotai/kimi-k3.jsx) [main cookbook](https://raw.githubusercontent.com/sgl-project/sglang/9fc0e2a6ba197f19f00165327adbb7c48cdf8281/docs/src/snippets/configs/moonshotai/kimi-k3.jsx)

The KV-balanced backend changes decode only. History lengths can differ within a batch. Decode queries must have uniform lengths, and the kernel takes packed FP8 queries over 576-value cache rows. The dispatch checks the shape and request limit and raises on an unsupported step. Record the split-KV workspace logged at model initialization when comparing admission capacity. The GB300 AgentX PR also reports a latency tradeoff. For 3 prefill workers and 1 decode worker at concurrency 336, throughput/GPU rose 7.8% while p90 TTFT rose from 5.82 to 9.69 s. Both arms used the native MXFP4 target, four synthetic DSpark proposals and disaggregated serving. [Release backend](https://raw.githubusercontent.com/vllm-project/vllm/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/models/kimi_k3/nvidia/kv_balanced_mla/backend.py) [Decode checks](https://raw.githubusercontent.com/vllm-project/vllm/62d4bc3c7e33b1b6c906e233e6af2d3506c482ca/vllm/models/kimi_k3/nvidia/kv_balanced_mla/decode.py) [Upstream comparison](https://api.github.com/repos/vllm-project/vllm/pulls/63638)

**B300 comparison under KServe.** At the same native TP8, KV dtype, block size and input/output token totals, compare standard MLA with KV-balanced MLA on mixed-length concurrent agent sessions and on length-bucketed requests. Collect p95 inter-token latency, per-rank attention time, output goodput and real draft acceptance. Check tool-call streaming and long-history retrieval before attributing a gain to load balancing. The installed KServe integration and the serving image digest are inputs to this comparison. No run on the reference node was performed.

## November 6 stable releases: vLLM v0.33.0 and SGLang v0.5.23

The latest stable releases are vLLM v0.33.0 (commit `4ba787ec9959e566d3b587a796dff07673324da5`; the GitHub release object carries tag name `v0.33.0rc3`) and SGLang v0.5.23 (commit `297e54fd105e974cdf401e5b4d20253a22c16f90`). KServe upstream v0.21.0 is unchanged; the installed version remains unknown. This review covers release notes, selected source and publisher recipes at the release commits. No image or B300 workload was executed, and every performance figure quoted is an upstream claim. Full reviews: [vLLM v0.33.0](../../../reports/vllm-v033-upgrade.md), [SGLang v0.5.23](../../../reports/sglang-v0523-upgrade.md).

**Identity.** November 6 Hub head recheck: 2 of 2 concrete variants (native `moonshotai/Kimi-K3`, NVIDIA `nvidia/Kimi-K3-NVFP4`) equal retained pins; the catalog `fp8` entry is a placeholder with no Hub artifact and was not checked (README/configuration not re-downloaded).

**vLLM v0.33.0.** Release adds KDA RecoverSSM CuTe verify/commit kernels on SM10x and moves verify records out of the KV cache so KV connectors work (#63045). `--mamba-cache-mode` is deprecated with no effect (#60043): remove it rather than treat it as a control. The GB300 specialized decode (#61867) gate was not inspected for B300. Images are CUDA 13.0 only. [V033-RELEASE](https://api.github.com/repos/vllm-project/vllm/releases/tags/v0.33.0rc3)

**SGLang v0.5.23.** Unified-cache external linker for FULL + MAMBA MLA models (#44977) and image cache identity (#43043). Kimi/KDA items #46464 and #46465 are SM107-only and do not apply to SM103. The release note does not tie its generic ModelOpt NVFP4 MoE fixes (#45289 replacing #44858; TRT-LLM clamps #45386; routing scale #44901, #44904) to Kimi K3; upstream validation used Qwen3-30B-A3B-NVFP4, `nvidia/GLM-5.3-Flash-NVFP4` and DeepSeek-V4/V4.1 routing. Their effect on `nvidia/Kimi-K3-NVFP4` (`modelopt_mixed`) is an inference that depends on the resolved MoE runner and all-to-all path: rerun correctness before throughput. [S0523-RELEASE](https://api.github.com/repos/sgl-project/sglang/releases/tags/v0.5.23), [S0523-PR45289](https://api.github.com/repos/sgl-project/sglang/pulls/45289), [S0523-PR45386](https://api.github.com/repos/sgl-project/sglang/pulls/45386), [S0523-PR44901](https://api.github.com/repos/sgl-project/sglang/pulls/44901), [S0523-PR44904](https://api.github.com/repos/sgl-project/sglang/pulls/44904)

## October 26 stable release recheck

The latest stable releases are unchanged: vLLM v0.32.0 and SGLang v0.5.22. This selected-source recheck retains the exact model/export revisions and the existing KServe requirement. It does not requalify historical launch arrays or an installed image.

**vLLM v0.32.0:** Native MXFP4 TP8 remains the release comparison candidate. Packed speculative KDA requires SM10x, eligible head geometry, BF16 inputs/convolution state, 1–7 proposals and RecoverSSM disabled. NVIDIA mixed NVFP4 remains a separate loader/image probe. [V032-KM-KDA](https://raw.githubusercontent.com/vllm-project/vllm/5df63a7203cdb9328d824a27b682e77c7b9928be/vllm/models/kimi_k3/nvidia/kda.py) [V032-KM-MODEL](https://raw.githubusercontent.com/vllm-project/vllm/5df63a7203cdb9328d824a27b682e77c7b9928be/vllm/models/kimi_k3/nvidia/model.py)

**SGLang v0.5.22:** Retain native TP8 and separate NVIDIA mixed-export comparisons. DCP plus DSpark requires static ragged verification and the supported decode path; the override disables symmetric memory. Pin the engine-specific RadixArk draft separately. [S0522-K-KIMI-OVERRIDES](https://raw.githubusercontent.com/sgl-project/sglang/baa9befa381511cd4d56f83980951e5a45fffc6d/python/sglang/srt/arg_groups/model_overrides/kimi_k3.py)

[Publisher/export README snapshots](README.md#hugging-face-readme-snapshots) · [Stable/main/nightly identities](../../../reports/nightly-readiness.md#october-26-catalog-wide-recheck). The dated detailed comparisons below retain their original evidence scope.

## October 26 optimization and benchmark priorities

Native MXFP4 TP8 target-only through KServe; qualify the matching engine-specific DSpark draft separately. Keep NVIDIA mixed export in its own integration comparison. The [benchmark decision criteria](../../../reports/optimization.md#benchmark-decisions-and-measurement-contract) define common controls and quality gates. These are proposed experiments in the execution repository, not measured results.

**unmerged PR-head experiment.** vLLM PR 63611 removes small-batch prefetch/release work from the latency_specialized decoder. Its result depends on batch size, history and speculation.

**Comparison:** First retain a stable TP8 control. For causal patch attribution, compare a compatible parent with only the inspected PR-head changes, holding artifact, sampler, cache and topology fixed. Measure target-only batches 1/2/4/8 separately from DSpark; TP16 is outside this node.

**Measure and decide:** decode-step latency and end-to-end TTFT/E2E; CPU/GPU phase time; peak HBM; long-context retrieval and tool quality; draft accepted length and verification cost when enabled. Reject on unsupported artifact/backend dispatch; quality below the predeclared margin; tail latency worsens at the intended offered load.

**Evidence limit:** Open draft PR, not a published stable or nightly feature. Author tables use one run per build/cell and incomplete quality controls; no speedup or MRCR score is adopted as a B300 prediction. [O26-KIMI-DECODE](https://api.github.com/repos/vllm-project/vllm/pulls/63611) [V032-KM-KDA](https://raw.githubusercontent.com/vllm-project/vllm/5df63a7203cdb9328d824a27b682e77c7b9928be/vllm/models/kimi_k3/nvidia/kda.py)

Adaptive DSpark has a separate unmerged rank-consensus correctness proposal (vLLM 62769). Its reported MI355X/V4.1 fault scenario motivates checking collective progress and rank-consistent proposal budgets if this mode is used; it does not establish a Kimi/B300 defect or a DeepSeek-0731 DCP recipe. [O26-DSPARK-CONSENSUS](https://api.github.com/repos/vllm-project/vllm/pulls/62769)

## SGLang v0.5.22 review — October 19

KServe + SGLang 0.5.22, one TP8 target-only group at the retained native MXFP4 pin; compare the retained NVIDIA mixed NVFP4 artifact with explicit flashinfer_trtllm separately. Attach pinned RadixArk DSpark only after each target-only control. No all-FP8 target is established.

Read the [release comparison and model-specific argument fragments](../../../reports/sglang-v0522-upgrade.md) and `sglang_v0522_b300_review` in the [catalog](../../../catalog/models.json) for changes, exclusions and proposed experiments. The review compares release source with v0.5.21; it does not qualify an engine image or measure B300 performance. Existing configuration records retain their original scope.

Key constraints: DCP+DSPARK requires SGLANG_RAGGED_VERIFY_MODE=static. Compact/cap-accept rejected. Existing Kimi hook pins nv_cutedsl verify unless explicitly set and defaults BF16 KDA decode to triton; these are retained behavior, not new0.5.22 features. FlashInfer KDA checkpoint interval positive and divisible by32; no two-batch overlap or FULL prefill CUDA graph. Disabled/breakable graph is accepted; a single-token prefill path can fall back.

[kimi-k3-CFG](https://huggingface.co/moonshotai/Kimi-K3/raw/f831ab66814297da540d832a5235f8e904f29d06/config.json) [S0522-K-NV-CARD](https://huggingface.co/nvidia/Kimi-K3-NVFP4/raw/b2428a0b83a8b712ff2e1a8448a103d4175341f1/README.md) [kimi-k3-DRAFT-SG-CFG](https://huggingface.co/RadixArk/Kimi-K3-DSpark/raw/3c5bac301d9cf392706189d82ed947feca6c2f0f/config.json)

## vLLM v0.32.0 update (October 18)

Native MXFP4 TP8 plus pinned Inferact DSpark: compare native versus FlashInfer packed speculative KDA at fixed proposal depth and state dtype. Conditional automatic packed speculative KDA; fused K/V pack on the DCP prefill path.

SM10x, callable packed kernel, supported local heads, dimension128/conv4, BF16 input/conv, bounded gate and SD layout; RecoverSSM disabled. Mixed prefill/decode falls back. See the [v0.32 B300 source review and experiment priorities](../../../reports/vllm-v032-upgrade.md) and `vllm_v032_b300_review` in the [model catalog](../../../catalog/models.json). The version-specific analysis below retains its original scope; no runtime result or launch-array migration is implied.

**Status: unbenchmarked candidates, rechecked 2026-10-16 (UTC).** The upstream recipes document serving paths; none was run on this node.

## B300 / vLLM v0.31.0 priority (October 17)

Native MXFP4 TP8; one eight-GPU KServe model group. Compare external Inferact DSpark for latency; native TP8+EP/MegaMoE for batching.

NVIDIA mixed is integration-unqualified, not proven blocked by open PRs. Old publisher patch imports removed classes; do not apply unchanged. New latency_specialized decoder is outside v0.31. Native MegaMoE is not interchangeable with NVFP4 kernels. These are selected-source candidates inside mandatory KServe, with no engine execution or measured B300 winner. [RR-KD-VLLM-KIMI-MODEL](https://raw.githubusercontent.com/vllm-project/vllm/db9527a46873454610df6dbedf79a36d6bf1a7f6/vllm/models/kimi_k3/nvidia/model.py) [Q31-CAT-V031-VLLM-MODELS-KIMI-K3-NVIDIA-KDA-PY](https://raw.githubusercontent.com/vllm-project/vllm/db9527a46873454610df6dbedf79a36d6bf1a7f6/vllm/models/kimi_k3/nvidia/kda.py) [Q31-CAT-KIMI-NV-SITECUSTOMIZE-PY](https://huggingface.co/nvidia/Kimi-K3-NVFP4/raw/b2428a0b83a8b712ff2e1a8448a103d4175341f1/runtime_patches/sitecustomize.py) [Q31-CAT-KIMI-SPECIALIZED-COMPARE-JSON](https://api.github.com/repos/vllm-project/vllm/compare/v0.31.0...49cb2bbf71cfd36ee5aa33d1e184b1cddff55294)

## Engine and topology

Start with a single eight-GPU target. For native K3, compare SGLang TP8 at 64K context against vLLM’s model-specific recipe. For the NVIDIA derivative, prefer the SGLang mixed-format path as the initial compatibility candidate, with the FlashInfer TRT-LLM MoE runner required by its recipe. Its published DCP8 setup differs from the plain TP8 target-only control. The cookbook disables symmetric memory under DCP; choose a documented topology before combining flags.

Establish target-only correctness first. Then attach the engine-specific drafter: Inferact’s MLA-native DSpark is documented for vLLM, while the RadixArk drafter is documented in the SGLang path. Tokenizer, hidden-state feature selection, target revision, drafter revision, KV precision, and speculative state rollback are one compatibility unit.

The claim that K3 has no documented DSpark or DFlash pair is incorrect. The base config has no native MTP stack, but these **external** artifacts exist:

| Draft candidate | Immutable revision | Documented applicability |
| --- | --- | --- |
| `Inferact/Kimi-K3-DSpark` | `cf6b8244620e7ea4b0651d214f28e89eac75bed6` | vLLM DSpark; five MLA layers and target features `[2, 23, 47, 71, 89]` |
| `RadixArk/Kimi-K3-DSpark` | `3c5bac301d9cf392706189d82ed947feca6c2f0f` | SGLang DSpark; five full-attention layers and features `[7, 23, 51, 67, 83]`; NVIDIA also documents it with its mixed export |
| `modal-labs/Kimi-K3-DFlash` | `c192d15a43407bf758b5ae0880d5c72052fef1de` | SGLang with native K3; six sliding-attention layers and features `[19, 37, 54, 66, 78, 90]`; default recommendation is block 8 although config/example use 16 |

These are documented family pairings, not locally verified target/draft/build tuples. DFlash's card reports generic training data without tools or agent traces; that makes tool-heavy acceptance an open question. The cookbook limits its DFlash recipes to Blackwell without pipeline parallelism or DP attention. Its native-K3 example does not establish equal behavior on NVIDIA's different export. [Inferact config](https://huggingface.co/Inferact/Kimi-K3-DSpark/raw/cf6b8244620e7ea4b0651d214f28e89eac75bed6/config.json), [RadixArk config](https://huggingface.co/RadixArk/Kimi-K3-DSpark/raw/3c5bac301d9cf392706189d82ed947feca6c2f0f/config.json), [DFlash card](https://huggingface.co/modal-labs/Kimi-K3-DFlash/raw/c192d15a43407bf758b5ae0880d5c72052fef1de/README.md), [DFlash config](https://huggingface.co/modal-labs/Kimi-K3-DFlash/raw/c192d15a43407bf758b5ae0880d5c72052fef1de/config.json).

Compare separate target-only and DSpark runs with natural acceptance. The SGLang cookbook marks some B300 rows as verified and other layouts as extrapolations; its simulated-acceptance results are capacity/performance experiments, not observed application acceptance. The published Inferact peak figure is not a measurement of the target eight-B300 node, and its written hardware count and TP degree need clarification; see the [DSpark audit](dspark.md).

[kimi-k3-VR](https://recipes.vllm.ai/moonshotai/Kimi-K3) [kimi-k3-GR](https://docs.sglang.io/cookbook/autoregressive/Moonshotai/Kimi-K3) [kimi-k3-CARD](https://huggingface.co/moonshotai/Kimi-K3/blob/f831ab66814297da540d832a5235f8e904f29d06/README.md) [HW](https://docs.nvidia.com/dgx/dgxb300-user-guide/introduction-to-dgxb300.html)

NVIDIA also publishes a vLLM route using a bundled runtime patch. Its existence prevents a blanket claim that this derivative is unsupported by vLLM; it does not validate a generic unpatched vLLM launch. The [precision report](precision.md) records the patch and still-open upstream PRs.

## Keep the export and recipe together

| Publisher route | Required distinction |
| --- | --- |
| NVIDIA mixed export, vLLM | Bundled patch; `modelopt_mixed`; `flashinfer_trtllm`; TP8, FP8 KV, memory utilization 0.90, context 196,608 and maximum 32 sequences |
| NVIDIA mixed export, SGLang | `flashinfer_trtllm`; config selects mixed quantization without a CLI quantization override; published recipe uses TP8/DCP8 with external RadixArk DSpark block 7 |
| Native MXFP4, vLLM MegaMoE | Separate native-format path requiring expert parallelism and the model's SiTU constants; its backend is not interchangeable with the NVIDIA path |

The proposed NVIDIA launch with `--quantization modelopt`, `deep_gemm_mega_moe`, expert-parallel all-to-all and memory utilization 0.93 is not the publisher-validated combination. Likewise, `modelopt_fp4` plus EP8 does not reproduce the mixed-export SGLang recipe. SGLang's stable mixed-config dispatcher identifies `modelopt_mixed`; DCP8 splits the attention history and is a different choice from EP8. The mutable development image is a historical recipe identity, not a release or digest pin. [NVIDIA recipe](https://huggingface.co/nvidia/Kimi-K3-NVFP4/blob/b2428a0b83a8b712ff2e1a8448a103d4175341f1/README.md), [stable SGLang mixed dispatcher](https://raw.githubusercontent.com/sgl-project/sglang/e00930c5489053f26d86b179cee0d087f846acbb/python/sglang/srt/layers/quantization/modelopt_quant.py), [native vLLM caller](https://raw.githubusercontent.com/vllm-project/vllm/9a16d43ef0413b0a2a222e7f5baa4498c291ae5b/vllm/models/kimi_k3/nvidia/model.py).

NVIDIA reports `fastsafetensors` brought its validated 8×B300 startup **to about 18 minutes**. That does not mean an 18-minute reduction, faster token generation, or the same cold-download time on another storage system. [Publisher loading observation](https://huggingface.co/nvidia/Kimi-K3-NVFP4/blob/b2428a0b83a8b712ff2e1a8448a103d4175341f1/README.md).

## Scope of the published AgentX figures

InferenceX reports **4,051 total tokens/s/GPU at 100 tokens/s/user** and **6,083 at 50** for its August 16, 2026 B300 frontier. Its API identifies P90 interactivity, one eight-GPU node, TP8/DCP8, EP1 and concurrency 1–70; it labels the runs as Mooncake DRAM offload with a reported 2,249 GB host allocation. Requests have varying conversation lengths. [Publisher summary](https://inferencex.semianalysis.com/run/kimi-k3-on-b300), [rows and workload metrics](https://inferencex.semianalysis.com/api/v1/benchmarks?model=Kimi-K3), [chart scope](https://inferencex.semianalysis.com/api/v1/views/inference?model=Kimi-K3&gpus=b300&sequence=agentic&metric=tpPerGpu&best=false&allPoints=true).

The retrieved server log identifies **native MXFP4**, FlashInfer TRT-LLM MXFP4/MXFP8, `TOKENSPEED_MLA`, FP8 KV, a 1,048,576-token cap, and image build `5894fdf98`. Its Mooncake connector also prints `enable_offload=False`, which conflicts with the API's offload labels; the effective host-offload behavior remains unresolved. DSpark proposes seven tokens with **synthetic acceptance length 3.84**; target and tokenizer revisions are unset. This cannot qualify the NVIDIA export or natural draft acceptance. [Published server-log excerpt](https://inferencex.semianalysis.com/api/v1/server-log?id=439935&file=results%2Fserver.log&offset=0&limit=28000).

Throughput includes input plus output tokens, with extensive prefix reuse. For example, concurrency eight records 5,180 total but only **40.63 generated tokens/s/GPU**. The two headline thresholds are frontier values rather than raw concurrency rows. Dividing them by per-user output speed does not yield a concurrent-user count. These remain externally reported results, with no local reproduction or immutable target/build qualification. [Underlying metrics](https://inferencex.semianalysis.com/api/v1/benchmarks?model=Kimi-K3).

A generic native command containing only TP8, memory utilization `0.86` and a 131,072-token cap is a load hypothesis, not an evidence-backed stable recommendation. The cap and memory fraction are tuning choices. The selected build must execute KDA, gated MLA, Attention Residuals and SiTU with the checkpoint's `4.0/25.0` constants, and use the `kimi_k3` reasoning/tool parsers for chat. The current vLLM recipe pairs FP8 KV with an MLA prefill backend and `use_prefill_query_quantization`; its Blackwell route names `TOKENSPEED_MLA`. Changing those settings needs its own qualification. The vLLM 0.31.0 baseline contains native K3 source, but this does not establish end-to-end NVIDIA mixed-export qualification; the old publisher patch cannot be assumed compatible with this release. [vLLM recipe](https://recipes.vllm.ai/moonshotai/Kimi-K3), [release source](https://raw.githubusercontent.com/vllm-project/vllm/db9527a46873454610df6dbedf79a36d6bf1a7f6/vllm/models/kimi_k3/nvidia/model.py).

## Optimization questions

Sweep target-only versus 3/5/7-token drafting on real coding and multi-turn agent prompts. Measure accepted tokens, total emitted tokens, draft overhead, target verification cost, state-pool ceiling, TTFT and p95 token latency. Compare context 16K/64K/128K before attempting 1M. Test cancellation and resumption with non-empty speculative state.

Start with one scored prompt at concurrency 1, a three-turn chat retaining the full assistant reasoning/tool messages, and a small executable coding task. Repeat cold, with prefix reuse, and after cancellation. Then compare native target-only against the mixed export and each matching drafter separately. Keep topology, effort and output budget fixed; a DCP/ReplaySSM/draft combination cannot isolate a draft-only gain. Record time to a correct final answer as well as token speed. These are experiment ideas for an external runner, not completed results.

For any external experiment, record the actual GPU memory, topology, model/draft revisions, image digest and effective backends before comparing results.

## Remaining uncertainty

Exact B300 SXM6-AC OEM topology; all-FP8 artifact availability; exact installed-image ancestry of mixed-format fixes; maximum safe long-context concurrency; native-versus-NVFP4 quality for the target tool/language distribution; actual DSpark acceptance for the target workload.
