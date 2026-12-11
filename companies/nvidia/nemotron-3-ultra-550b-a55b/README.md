# Nemotron 3 Ultra 550B A55B

**December 11, 2026 review.** NVIDIA published `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16` and `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4` on the Hugging Face Hub. The card gives the release date as June 4, 2026; the Hub `createdAt` is 2026-06-03 for both repositories, and both were last modified on 2026-08-24. The license is OpenMDW-1.1. The model is a `NemotronHForCausalLM` hybrid of 108 single-mixer blocks: 48 Mamba-2, 48 LatentMoE (512 routed experts, top-22, plus one shared expert) and 12 GQA attention blocks with 2 KV heads. It also carries one bundled MTP module. The pinned BF16 checkpoint (`77df655d5e9f`) serializes 1,121,055,890,600 B in 225 shards. The pinned NVFP4 export (`02462641f13d`) serializes 352,308,689,576 B in 113 shards. Stable **vLLM v0.35.0** (`4cc0dd4cb9`) and **SGLang v1.0.0** (`168f85b3a1`) both register the target and its MTP draft. The publisher commands target older engine images and need the translations recorded in [serving](serving.md#translation-of-publisher-commands-to-the-stable-releases). All deployment candidates assume the mandatory KServe platform. No B300 execution has been performed.

**As of 2026-12-11.** 549.3B backbone parameters + 11.2B MTP (560.5B stored); 54.99B active per token (excluding the input embedding lookup); configured context 262,144 tokens (card: "up to 1M" with an engine override); 12 KiB/token logical BF16 KV; 389 MiB/request FP32 Mamba-2 state.

[Architecture](architecture.md) · [Precision and variants](precision.md) · [Serving decisions](serving.md) · [Sources](sources.md) · [Model catalog](../../../catalog/models.json)

## Architecture and serving implications

Nemotron 3 Ultra separates **weight residency** from **sequence state**.

- **Weights.** Routed experts hold 515.4B of the 560.5B stored parameters. The NVFP4 export stores them at 4.5 bits per weight (FP4 E2M1 plus one FP8 E4M3 scale per 16 values). It keeps Mamba-2 projections and shared experts in per-tensor FP8, and attention, latent projections, embeddings, `lm_head` and the whole MTP module in BF16. Weights therefore occupy 44.4 GB per rank at TP8 or 85.1 GB per rank at TP4 (target only, vLLM accounting), against 288 GB nominal per B300.
- **Sequence state.** Only 12 layers keep a KV cache, with 2 KV heads, so logical KV is 12,288 B/token in BF16 (6,144 B in FP8). The 48 Mamba-2 layers keep a fixed 8.5 MB state per layer per request. At TP > 2 each rank still stores one full KV head.
- **Placement.** The primary candidate is two KServe replicas of NVFP4 on vLLM `v0.35.0` at TP4 with expert parallelism, which follows the publisher's NVFP4 command. Comparators: one TP8 NVFP4 replica (lower per-rank traffic, the vLLM recipe's NVFP4 launch), SGLang `v1.0.0` at TP4/EP4, and a BF16 TP8 replica as the accuracy reference.

See [architecture](architecture.md), [precision](precision.md) and [serving](serving.md).

## Practical identity

| Property | Value |
| --- | --- |
| Catalog base repository | `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16` |
| Primary B300 serving artifact | `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4` (ModelOpt 1.0.0 `MIXED_PRECISION`) |
| Base revision pin | `77df655d5e9f8362164ed14dd8b48f8bce657498` |
| NVFP4 revision pin | `02462641f13d3af838b904f48195b9bb8a1e4ebc` |
| Architecture class | `NemotronHForCausalLM` (`model_type: nemotron_h`), MTP draft `NemotronHMTPModel` (vLLM) / `NemotronHForCausalLMMTP` (SGLang) |
| Configured positional limit | 262,144 tokens (`max_position_embeddings`, `tokenizer_config.model_max_length`); 1,048,576 via `VLLM_ALLOW_LONG_MAX_MODEL_LEN=1` or `SGLANG_ALLOW_OVERWRITE_LONGER_CONTEXT_LEN=1` per the cards (not reproduced) |
| Initial TP candidates | NVFP4: vLLM `v0.35.0` TP4 + EP (2 replicas on 8×B300), TP8 comparator, SGLang `v1.0.0` TP4/EP4; BF16: TP8 only (TP4 exceeds the 0.90 × 288 GB budget) |
| FP8 | No public NVIDIA FP8 repository (Hub API HTTP 401 on 2026-12-11); third-party `RedHatAI/...-FP8-dynamic` exists (compressed-tensors per-channel FP8) |
| License scope | OpenMDW-1.1 (card front matter and Hub `license_name`) |
| Verification level | Cards, `config.json`, quantization maps, complete safetensors header census, file trees and engine sources at pinned commits checked on 2026-12-11 UTC; no weight load or B300 execution |
| AA Intelligence Index | v5.0.2, captured 2026-12-11: Nemotron 3 Ultra 550B A55B (Reasoning) 11.759 (exact 11.7592726308177); the only AA variant. AA links the BF16 repository and records no revision, precision or engine; the score does not transfer to the NVFP4 export. [AA record](../../../catalog/aa-intelligence-index.json) (`nemotron-3-ultra-550b-a55b-AA-V502`) |

The 262,144-token limit is the `config.json` value. Per-request logical FP8 KV at 262,144 tokens is 1.50 GiB (BF16: 3.00 GiB), plus 389.06 MiB of FP32 Mamba-2 state, before allocator overhead, prefix-cache checkpoints or MTP buffers. [nemotron-3-ultra-CFG](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16/raw/77df655d5e9f8362164ed14dd8b48f8bce657498/config.json)

## The most important unresolved checks

- **NVFP4 load and kernel dispatch on SM103 in vLLM `v0.35.0`.** Check `modelopt_mixed` dispatch (NVFP4 `ModelOptNvFp4FusedMoE` for experts, FP8 per-tensor linear for Mamba/shared), FP8 KV with the stored scales, and the load-time cast of the router weight, stored F32 in the NVFP4 export, to BF16 parameters.
- **MTP acceptance and net gain.** The card's `k = 5` (vLLM) and 6 draft tokens (SGLang) come without B300 acceptance data. The BF16 MTP draft reads ≈ 4 GB per draft step at batch 1.
- **MTP draft revision.** In vLLM `v0.35.0` the draft takes `revision` from `--speculative-config`, not from `--revision`, so the vLLM MTP candidates set it to the target pin. In SGLang `v1.0.0` the draft falls back to `--revision` when no draft path is given. Both readings come from source inspection, not a run ([serving](serving.md#speculative-decoding)).
- **SGLang `v1.0.0` command translation.** The card flags `--mamba-scheduler-strategy`, `--disable-piecewise-cuda-graph` and reasoning parser `nemotron_v3` are not defined in `v1.0.0`. Validate the translated array (`--mamba-radix-cache-strategy extra_buffer`, `--reasoning-parser nemotron_3`) in the pinned image, and confirm from the startup log that EAGLE loads the bundled `mtp.*` weights at the pinned revision without `--speculative-draft-model-path`.
- **Mamba state precision.** Compare FP32 SSM (config/recipe default) with the card's FP16 SSM plus stochastic rounding and the FlashInfer backend, for accuracy and speed.
- **1M context.** Accuracy, prefill time and memory at 1,048,576 tokens under FP8 KV have not been measured.

[Return to repository index](../../../README.md)

## Hugging Face README snapshot

The snapshots below were fetched on 2026-12-11 UTC at immutable revisions. Original relative links, publisher benchmarks and launch commands retain their upstream scope. Each local file's Git blob ID equals the README blob ID in the pinned Hub tree.

| Artifact | Local README | Pinned upstream README |
| --- | --- | --- |
| Publisher BF16 checkpoint (catalog base): `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16` | [README](huggingface/README.md) | [77df655d5e9f](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16/blob/77df655d5e9f8362164ed14dd8b48f8bce657498/README.md) |
| Publisher NVFP4 export: `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4` | [README](huggingface/nvfp4/README.md) | [02462641f13d](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4/blob/02462641f13d3af838b904f48195b9bb8a1e4ebc/README.md) |
| Third-party DFlash drafter: `RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-speculator.dflash` | [README](huggingface/additional/RedHatAI--NVIDIA-Nemotron-3-Ultra-550B-A55B-speculator.dflash/README.md) | [f9e73643a2dc](https://huggingface.co/RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-speculator.dflash/blob/f9e73643a2dc14d8879be5a55d8426deb12a2904/README.md) |
| Third-party FP8 export: `RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-dynamic` | [README](huggingface/additional/RedHatAI--NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-dynamic/README.md) | [0d08e59f6a3b](https://huggingface.co/RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-dynamic/blob/0d08e59f6a3b4512f4694cb9780bdf667c2078e8/README.md) |
| Third-party FP8 repository with identical weights: `RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-block` | [README](huggingface/additional/RedHatAI--NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-block/README.md) | [75b691c14f99](https://huggingface.co/RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-block/blob/75b691c14f99b51a8018e62ffff43b2c36a4582e/README.md) |

The BF16 README uses CRLF line endings upstream; the snapshot keeps them. Revisions, retrieval times and SHA-256 values (BF16 `8ac2780e2662ac579b68f2a228f566839f8b1608ac39ee6bde29f2580a08dcec`, NVFP4 `2e751d64dc5cc49f9fe2ab3ba675721c9e4934b0c255ec9a0a39c75e3ca10e4c`) are recorded in [sources.json](../../../evidence/sources.json) and the [model catalog](../../../catalog/models.json).
