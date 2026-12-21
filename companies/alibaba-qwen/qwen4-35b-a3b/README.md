# Qwen4 35B A3B

[December 21 dispatch, precision and SGLang HIP checks](../../../reports/mi355x-checkpoints.md#engine-and-runtime-checks)

**December 20, 2026.** The [MI355X comparison](../../../amd/inference/mi355x.md) crosses two engines with two independent 4-bit checkpoints at TP1. Match the exact AMD Quark or Red Hat compressed-tensors revision before attributing an effect to the runtime. NVIDIA NVFP4 requires its own loader and kernel evidence.

**December 9, 2026 review.** Alibaba Qwen released `Qwen/Qwen4-35B-A3B` and `Qwen/Qwen4-35B-A3B-FP8` on December 4, 2026 under Apache-2.0 (with an MTP-head speed update on December 7 leaving main weights unchanged). The architecture brings Qwen3.8 Flash Next's hybrid **3:1 Gated DeltaNet (GDN) + Qwen Sparse Attention (QSA)** + **PLE N-gram embedding** design down to a **single-GPU TP1** footprint (`~39.7 GB` GPU-resident + `~20.5 GB` host-RAM PLE in FP8) while adding **native 1,048,576 context** and a **QAT-trained native NVFP4 KV cache** (~3.56× smaller than BF16 KV). Crucially, `Qwen4MoeForConditionalGeneration` is **absent from both stable vLLM v0.35.0 and stable SGLang v1.0.0** as of December 9: vLLM support is merged on **`main`** (PR `#71659`, commit `937ab3837e`, and `vllm/vllm-openai:qwen4`), while SGLang support remains in **open PR `#55182`** (head `0603a611f8`, updated `2026-12-09T15:56Z`) and `lmsysorg/sglang:qwen4`. All deployment recommendations require KServe. [Serving decisions](serving.md).

**As of 2026-12-09.** Publisher language-model accounting: `35B` main (`3B` activated) + `20B` n-gram embedding + `2B` MTP (`858.6M` / `0.86B` unique serialized `mtp.*` parameters; publisher's rounded `2B` reflects shared `embed_tokens` + `lm_head`; `56,823,261,843` total safetensors parameters); 40 layers = `10 × (3 GDN + 1 QSA)`; 256 routed experts (top-8) + 1 shared; 4-branch gated residual (`hc_count=4`, `hc_lowrank=256`); 27-layer ViT (image + long video).

[Architecture](architecture.md) · [Precision and variants](precision.md) · [Serving decisions](serving.md) · [Sources](sources.md) · [Model catalog](../../../catalog/models.json)

## Architecture and serving implications

Qwen4 35B A3B separates **GPU-resident backbone weights** (`~39.7 GB` FP8 / `~72.7 GB` BF16), **host-RAM offloaded PLE lexical weights** (`~20.5 GB` FP8 / `~41 GB` BF16), **fixed-size GDN recurrent state** (`60 MiB` FP32 or `30 MiB` BF16 per slot across 30 layers), and **compressed NVFP4 QSA KV history** (`5.625 KiB/token` ideal across 10 QSA layers, vs `20 KiB/token` in BF16, plus FP8 compressed indexer cache). On an 8×B300 node, each GPU holds a full FP8 or BF16 `TP1` replica—making **host RAM sizing across 8 KServe replicas** (`8 × 20.5 GB = 164 GB` if unshared, or shared host pool if supported) and **engine release-channel alignment** the primary operational gates. See [architecture](architecture.md), [precision](precision.md) and [serving](serving.md).

## Practical identity

| Property | Value |
| --- | --- |
| Exact base repository | `Qwen/Qwen4-35B-A3B` (BF16) · `Qwen/Qwen4-35B-A3B-FP8` (official FP8) · `RadixArk/Qwen4-35B-A3B-NVFP4` (community ModelOpt NVFP4) |
| Native positional limit | 1,048,576 tokens |
| Initial TP candidates | KServe `TP1` (up to 8 independent replicas on 8×B300) on pinned vLLM `main` / `vllm/vllm-openai:qwen4` (FP8 + NVFP4 KV + FP8 indexer + MTP3/IndexShare); SGLang day-0 image `lmsysorg/sglang:qwen4` / PR `#55182` comparator |
| Base / FP8 revision pins | BF16: `c93e56b88723044caa5fb44d752795e41f7a0cc8` · FP8: `96ea0a8503cae69ab63ba4710bce595e50d2998e` |
| License scope | Apache-2.0 across BF16, official FP8, RadixArk NVFP4 and RadixArk DFlash2 |
| Verification level | Publisher cards, `config.json`, file trees, quantization maps, engine registries and PR states verified on 2026-12-09 UTC; no weight load or B300 execution |
| AA Intelligence Index v5.0.2 (third-party) | **`24.715`** (`24.714610711491`, single evaluated variant `Qwen4 35B A3B (Xhigh)`, release date `2026-12-04`): Briefcase Elo `1485.08`, AutomationBench `57.89%`, GDP.pdf `15.60%`, FrontierCode 2.0 `16.06%`, Terminal-Bench 4.1 `21.21%`, TB-Science `5.24%`, CritPt v2 Hard `13.50%`, Omniscience acc `18.93%` / non-hallucination `79.56%`, HLE-Diamond `11.10%` (reconstructed `24.709`, residual `+0.005`). Not reproduced and not tied to a specific precision export. [AA breakdown](../../../reports/intelligence-index.md#december-9-additions-full-v502-component-breakdown) · [AA page](https://artificialanalysis.ai/models/qwen4-35b-a3b) |

## The most important unresolved checks

- **Stable release lag on both engines:** neither vLLM `v0.35.0` nor SGLang `v1.0.0` registers `Qwen4MoeForConditionalGeneration`. Production KServe deployment requires either digest-pinned day-0 images (`vllm/vllm-openai:qwen4` `sha256:63a160da...` or `lmsysorg/sglang:qwen4` `sha256:a574b8c4...`) or waiting for the next minor vLLM release (milestone unset on PR `#71659`) / post-PR `#55182` SGLang release.
- **Tokenizer contract (`--trust-remote-code`):** Qwen4 ships a reference `tiktoken`-based tokenizer/processor (`tokenization_qwen4.py`) that separates control tokens at the ID level; falling back to `tokenizer-compat/` Jinja templates can emit different token IDs for identical formatted text. Also reconcile API parameter naming (`reasoning_effort="none"` in vLLM vs `"off"` in the Qwen4 card).
- **NVFP4 KV cache quality & host PLE sharing across 8 replicas:** verify long-context accuracy with `--kv-cache-dtype nvfp4` + `--attention-config.indexer_kv_dtype fp8` against BF16 KV, and measure host RAM consumption and PCIe/NUMA lookup latency when 8 KServe `TP1` replicas share one node.
- **First-start FlashInfer JIT timeout:** vLLM's recipe documents >600s initial startup due to FlashInfer JIT compilation (`VLLM_ENGINE_READY_TIMEOUT_S=3600` or preloading kernels via `flashinfer download-kernels`); size KServe `startupProbe` timeouts accordingly.

[Return to repository index](../../../README.md)

## Hugging Face README snapshots

Fetched byte-identically on 2026-12-09 UTC at immutable revisions.

| Artifact | Local README | Pinned upstream README |
| --- | --- | --- |
| Publisher BF16 target: `Qwen/Qwen4-35B-A3B` | [README](huggingface/README.md) | [c93e56b88723](https://huggingface.co/Qwen/Qwen4-35B-A3B/blob/c93e56b88723044caa5fb44d752795e41f7a0cc8/README.md) |
| Official FP8 export: `Qwen/Qwen4-35B-A3B-FP8` | [README-FP8](huggingface/README-FP8.md) | [96ea0a8503ca](https://huggingface.co/Qwen/Qwen4-35B-A3B-FP8/blob/96ea0a8503cae69ab63ba4710bce595e50d2998e/README.md) |
| Community NVFP4 export: `RadixArk/Qwen4-35B-A3B-NVFP4` | [README-RADIXARK-NVFP4](huggingface/README-RADIXARK-NVFP4.md) | [b5e5f103d041](https://huggingface.co/RadixArk/Qwen4-35B-A3B-NVFP4/blob/b5e5f103d0413640b83981af5b9cb932fd0e6d53/README.md) |

Revision, retrieval time and SHA-256 digests are recorded in [sources.json](../../../evidence/sources.json) and the [model catalog](../../../catalog/models.json).
