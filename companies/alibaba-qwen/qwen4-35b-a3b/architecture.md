# Qwen4 35B A3B: architecture

## Data flow

Text/image/video inputs → 27-layer ViT (`patch_size: 16`, `spatial_merge_size: 2`, `temporal_patch_size: 2`, `out_hidden_size: 2,048`) where media are present + token embeddings (`vocab_size: 248,320`) → 10 groups of **three Gated DeltaNet (GDN) + MoE layers** followed by **one Qwen Sparse Attention (QSA) + MoE layer** (40 layers total) → output logits. Four gated residual streams (`hc_count: 4`, `hc_lowrank: 256`) span the backbone. A 20B-parameter Per-Layer Embedding (PLE) N-gram table injects lexical features at the second decoder block (one-based `ple_layer_ids: [2]`, zero-based index `1`). A 1-layer hybrid `full_attention` MTP head (`858.6M` / `0.86B` unique serialized `mtp.*` parameters — `1.72 GB` BF16 / `0.91 GB` FP8; summarized by the publisher as `"2B MTP"` including shared `embed_tokens` + `lm_head`) is bundled for speculative decoding, with `RadixArk/Qwen4-35B-A3B-Dflash2` available as an external 5-layer block-diffusion alternative.

## How do PLE host offload, 3:1 GDN/QSA and native NVFP4 KV fit 1M context on one GPU?

![Qwen4 35B A3B repeats three Gated DeltaNet layers and one Qwen Sparse Attention layer ten times across 40 layers, offloads its 20B PLE N-gram table to host RAM while keeping ~39.7 GB of FP8 backbone and MTP weights on one GPU, holds fixed-size GDN states alongside QAT-trained NVFP4 QSA KV caches at 5.625 KiB per token, and bundles a 1-layer hybrid MTP head.](architecture-flow.svg)

Qwen4 35B A3B shrinks Qwen3.8 Flash Next's hybrid topology from 48 layers (`hidden_size: 2,560`, 512 experts, 51B PLE) to **40 layers** (`hidden_size: 2,048`, 256 experts, 20B PLE) while extending native positional embeddings to **1,048,576 tokens** and training the QSA KV cache natively for **NVFP4** quantization. Three architectural boundaries govern its single-GPU memory budget. [Pinned model card](https://huggingface.co/Qwen/Qwen4-35B-A3B/raw/c93e56b88723044caa5fb44d752795e41f7a0cc8/README.md) · [Pinned configuration](https://huggingface.co/Qwen/Qwen4-35B-A3B/raw/c93e56b88723044caa5fb44d752795e41f7a0cc8/config.json).

1. **Repeat 3 GDN + 1 QSA ten times with 4 residual streams.** Thirty layers update fixed-size Gated DeltaNet recurrent matrices (`16` key heads, `32` value heads, dimension `128`, causal conv width `4`). Only ten layers—zero-based indices `3, 7, 11, …, 39`—retain growing KV history (`2` KV heads, `head_dim: 256`, `64`-dim partial mRoPE) and run QSA sparse microblock selection (`4`-token blocks, `512` blocks = `2,048`-token budget via a `4Q/1KV` `128`-dim indexer). Every layer selects `8` of `256` routed experts plus `1` shared expert (`intermediate_size: 512`).
2. **Offload the 20B PLE table to host RAM.** At zero-based layer `1` (`ple_layer_ids: [2]`), eight bigram and eight trigram hash heads look up `16 × 128 = 2,048` lexical features (`ngram_vocab_size_base: 10,000,000`, `ple_conv_kernel_size: 4`). Because lookup is sparse per token, vLLM and SGLang offload this ~20B table to CPU RAM by default (`~20.5 GB` in FP8 or `~41 GB` in BF16), leaving only `~39.7 GB` (FP8) or `~72.7 GB` (BF16) of GPU-resident weights on a single B300. [vLLM Qwen4-35B-A3B recipe](https://recipes.vllm.ai/Qwen/Qwen4-35B-A3B.md) · [SGLang Qwen4-35B-A3B cookbook](https://docs.sglang.io/cookbook/autoregressive/Qwen/Qwen4-35B-A3B.md).
3. **Compress QSA KV history with QAT-trained NVFP4.** Across the 10 backbone QSA layers, ordinary BF16 KV consumes `10 × 2 × 2 × 256 × 2 = 20,480 B/token` (`20 KiB/token`, or `20 GiB` at 1M tokens). Because Qwen4 35B A3B is trained with quantization-aware training for NVFP4 KV (`4.5` ideal bits/element including E4M3 group-16 scales), main 10-layer QSA KV drops by `3.56×` to `5,760 B/token` (`5.625 KiB/token`, `~5.63 GiB` at 1M tokens) alongside vLLM's scale-free plain-E4M3 FP8 compressed indexer cache (`10 × 128 / 4 = 320 B/token` = `320 MiB` at 1M tokens; `5.94 GiB` raw combined), while the 30 GDN layers remain length-independent at `60 MiB` (FP32) or `30 MiB` (BF16) per slot. When built-in MTP (`mtp.layer_types: ["full_attention"]`) is active, an 11th QSA NVFP4 KV layer (`+576 B/token` = `+0.5625 GiB`) and 11th FP8 indexer (`+32 B/token` = `+32 MiB`) raise raw 11-layer QSA+indexer payload to **`6.53 GiB`** at 1M tokens; vLLM's Day-0 blog headlines **`8 GiB` of NVFP4 cache per 1M-token context** once practical runtime overhead (MTP QSA, indexer, `QSARawKeyCache` circular buffers, GDN prefix-cache state checkpoints, and hybrid KV pool block alignment) is accounted for.

## How the parts work together

Compared to Qwen3.8 Flash Next (`48` layers, `512` experts top-10, `262,144` native context), Qwen4 35B A3B cuts both weight footprint (by roughly 3×) and per-token active parameters (`3B` main active vs `6B`) while keeping the same four-layer rhythm (`3 GDN + 1 QSA`), the same 4-branch gated residual (`hc_count: 4`, reduced bottleneck rank `256` vs `320`), and the same 27-layer ViT architecture (with `out_hidden_size: 2,048` matching the narrower text backbone).

Two runtime interactions distinguish Qwen4 35B A3B from ordinary MoE models:
- **Reference `tiktoken` tokenizer (`--trust-remote-code`):** the publisher supplies `tokenization_qwen4.py` + `encoding_qwen4.py` + `tiktoken.model`, separating special control tokens (including `</think>`) at the token-ID level. Using the fallback Jinja template in `tokenizer-compat/` can silently alter token IDs and degrade quality or break reasoning/tool parsing.
- **Built-in hybrid MTP vs external DFlash2:** the checkpoint embeds 1 hybrid `full_attention` MTP layer (updated `2026-12-07` in the pinned HF revision) supporting `index_share_for_mtp_iteration=true` in vLLM (`3` speculative tokens) and `NEXTN` in SGLang. Alternatively, SGLang supports `RadixArk/Qwen4-35B-A3B-Dflash2` (5 sliding-window `W=2,048` layers, `block_size=8`, tapping target layers `[19, 23, 27, 31, 35]`).

## Configuration extraction

This is a **selected, normalized projection** of `Qwen/Qwen4-35B-A3B` at `c93e56b88723044caa5fb44d752795e41f7a0cc8`.

| Property | Value |
| --- | --- |
| architecture_class | `Qwen4MoeForConditionalGeneration` |
| model_type / text_model_type | `qwen4_moe` / `qwen4_moe_text` |
| layers | `40` (`30` `linear_attention` GDN + `10` `full_attention` QSA, `full_attention_interval: 4`) |
| hidden_size | `2048` |
| attention_heads / kv_heads | `16` / `2` |
| head_dim / rotary_dim | `256` / `64` (`partial_rotary_factor: 0.25`, mRoPE `[11, 11, 10]`, `rope_theta: 10,000,000`) |
| output_gate_type | `sigmoid` |
| indexer (QSA) | `4` Q / `1` KV head, `head_dim: 128`, `compress_ratio: 4`, `budget: 2048` (`512` blocks) |
| GDN (linear attention) | `16` K heads, `32` V heads, `head_dim: 128`, `conv_kernel_dim: 4`, `mamba_ssm_dtype: float32` |
| routed_experts / per_token / shared | `256` / `8` / `1` (`moe_intermediate_size: 512`, `shared_expert_intermediate_size: 512`) |
| gated residual (`hc`) | `hc_count: 4`, `hc_lowrank: 256` |
| PLE n-gram embedding | `ple_layer_ids: [2]` (index `1`), `ngram_size: 3`, `heads_per_ngram: 8`, `ple_embed_dim: 2048`, `ngram_vocab_size_base: 10,000,000`, `split_ngram_parts: 128`, `ple_conv_kernel_size: 4` |
| mtp_layers | `1` (`hybrid: true`, `layer_types: ["full_attention"]`, `rope_theta: 10,000,000`) |
| max_position_embeddings | `1048576` (native) |
| vocab_size | `248320` (`tie_word_embeddings: false`) |
| vision_config | `27` layers, `hidden_size: 1152`, `intermediate_size: 4304`, `16` heads, `patch_size: 16`, `spatial_merge_size: 2`, `temporal_patch_size: 2`, `out_hidden_size: 2048` |

Source: [qwen4-35b-a3b-CFG](https://huggingface.co/Qwen/Qwen4-35B-A3B/raw/c93e56b88723044caa5fb44d752795e41f7a0cc8/config.json) and [qwen4-35b-a3b-CARD](https://huggingface.co/Qwen/Qwen4-35B-A3B/raw/c93e56b88723044caa5fb44d752795e41f7a0cc8/README.md).

## Memory and performance consequences

- **Total serialized vs GPU-resident weights:** HF lists `56,823,261,843` total parameters (`113.65 GB` / `105.84 GiB` in BF16; `60.17 GB` / `56.03 GiB` in official FP8; `46.88 GB` / `43.66 GiB` in RadixArk NVFP4). With default PLE CPU offload, vLLM reports **`~39.7 GB` GPU-resident + `~20.5 GB` host RAM (FP8)** and **`~72.7 GB` GPU-resident + `~41 GB` host RAM (BF16)**.
- **Multi-replica host RAM budget on 8×B300:** running 8 independent `TP1` KServe pods on one node multiplies unshared host-RAM PLE copies to **`~164 GB` (FP8)** or **`~328 GB` (BF16)** before OS/allocator headroom—requiring either sufficient host memory or verified cross-engine shared PLE pools (`vLLM v0.35.0+` NVLink/RDMA/SHM pools when supported on the Qwen4 build).
- **Request-state scaling:** 30 GDN layers require `30 × 32 × 128 × 128 × 4 B = 60.0 MiB` per FP32 state slot (`30.0 MiB` in BF16) plus conv buffers and prefix-cache snapshots. The 10 backbone QSA layers grow at `20.0 KiB/token` in BF16 (`~5.625 KiB/token` ideal in QAT-trained NVFP4, or `5.63 GiB` at 1M) plus vLLM's plain scale-free FP8 compressed indexer (`320 B/token` = `320 MiB` at 1M; `5.94 GiB` combined, rising to `6.53 GiB` raw with the 11th MTP QSA+indexer layer active, vs vLLM's `8 GiB/1M` runtime allocation headline including GDN prefix-cache checkpoints and hybrid block alignment).

## What this report does not establish

All memory splits and KV ratios are calculated from `config.json` and upstream recipe statements. Neither B300 throughput, NVFP4-KV long-context accuracy retention, MTP vs DFlash2 acceptance rate, nor host-RAM PLE latency across 8 concurrent KServe replicas has been measured locally.
