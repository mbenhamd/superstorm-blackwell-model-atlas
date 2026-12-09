# Inkling 2 Mini: architecture

## Data flow

Text/image inputs → 23-layer ViT (`native_patch_size: 20`, `adapter_merge_size: 2`) where images are present + token embeddings (`vocab_size: 201,024`) → 6-layer prelude (`0–5`) → 12-layer looped core (`6–17`, executed **3 passes** with shared weights, rank-64 cross-pass gated messages, and separate per-pass KV + short-conv caches) → 6-layer coda (`18–23`) → unembedding (`final_logit_softcapping: 30.0`). Every physical layer routes top-8 of 128 MoE experts (`0` shared) and applies block attention residuals (`n_layers_per_attn_res_block: 6`) and causal depthwise short convolutions (`sconv_kernel_size: 4`). A bundled 3-layer DSpark draft head captures AttnRes partial-block inputs entering zero-based logical visits `[5, 23, 41]` plus the post-final-norm output at sentinel `48`.

## Why do 24 physical layers execute 48 logical visits and 48 caches?

![Inkling 2 Mini splits 24 physical layers into a 6-layer prelude, a 12-layer core repeated three times with rank-64 gated cross-pass feedback and separate per-pass KV and convolution caches, and a 6-layer coda, producing 48 logical layer visits and tapping logical positions 5, 23, 41 and 48 for its 3-layer DSpark draft.](architecture-flow.svg)

Inkling 2 Mini decouples stored parameters from execution depth through a fixed three-pass loop over its middle twelve layers (`loop_config: core_start=6, core_end=18, num_passes=3, gate_rank=64, is_varloop=false`). Every token enters the same 24 physical weight blocks, yet traverses **48 logical layers** before producing output logits. [Pinned configuration](https://huggingface.co/thinkingmachines/Inkling-2-Mini/raw/fcd43a4241eb71e9f56f5f4d4bb125438cc613d9/config.json) · [vLLM Inkling 2 Mini serving guide](https://recipes.vllm.ai/thinkingmachines/Inkling-2-Mini.md).

1. **Split the 24 physical layers into three stages.** Layers `0–5` form the prelude (run once, with global attention at layer `5` and sliding window `W=1,024` at `0–4`). Layers `6–17` form the loop core (10 sliding + 2 global layers at `11` and `17`). Layers `18–23` form the coda (run once, with global attention at layer `23` and sliding window at `18–22`).
2. **Unroll three core passes with per-pass memory.** Each pass reuses the exact same expert and attention weights in layers `6–17`, so stored model bytes remain ~18.78 GiB (`26.4B` parameters). From pass 2 onward, every core sublayer input merges a message from the previous pass's two attention-residual blocks through a rank-64 gated controller. Crucially, each pass maintains its **own** KV cache and short-convolution state, giving `6 + 3×12 + 6 = 48` logical cache slots (`8` global + `40` sliding) and `~5.4B` effective active parameters per token (`3.4B` base active + ~`1.0B` per extra pass). [Publisher model card](https://huggingface.co/thinkingmachines/Inkling-2-Mini/raw/fcd43a4241eb71e9f56f5f4d4bb125438cc613d9/README.md) · [SGLang Inkling 2 Mini cookbook](https://docs.sglang.io/cookbook/autoregressive/ThinkingMachines/Inkling-2-Mini.md).
3. **Tap four logical checkpoints for DSpark.** The bundled 3-layer DSpark drafter (`mtp.safetensors`, `block_size: 8`, `markov_rank: 256`, `target_layer_ids: [5, 23, 41, 48]`) captures the **AttnRes partial-block inputs** entering zero-based logical visits `5` (before prelude global layer 5), `23` (before pass-2 global layer 11), and `41` (before pass-3 global layer 17), plus sentinel `48` for the post-final-norm output after coda visit `47`—so speculative drafting observes representations immediately before three global-attention layers across loop iterations plus the final output without running a separate target model.

## How the parts work together

Each of the 24 physical layers pairs relative-bias gated GQA (`24` query heads, `8` KV heads, `head_dim: 128`, attention gate and sink) with depthwise short convolutions (`sconv_kernel_size: 4`), block attention residuals (`n_layers_per_attn_res_block: 6`), and a fine-grained MoE FFN (`128` routed experts, `top-8` active, `intermediate_size: 1,152`, `0` shared experts, `route_scale: 8.0`, `mlp_gate_softcap: 4.0`, `mlp_up_softcap: 25.0`).

Because the 12 core layers execute three times, decode latency at batch size 1 resembles a 48-layer model (matching Inkling 2 Small's 48 visits) even though the resident weight footprint is only 24 physical layers (~18.78 GiB). This creates a sharp distinction between **capacity planning** (weights easily fit on one B300 GPU) and **per-token decode work** (48 sequential visits of MoE routing, attention, and residual gating).

The `config.json` sets `is_varloop: false`, meaning this checkpoint is trained for 3 passes. SGLang's cookbook documents `--inkling2-loop-num-passes` and `--inkling2-loop-share-cache` for variable-loop experiments, noting that altering pass count changes accuracy and disables DSpark at startup. Treat 3 passes with unshared per-pass KV caches as the canonical serving baseline.

## Configuration extraction

This is a **selected, normalized projection** of `thinkingmachines/Inkling-2-Mini` at `fcd43a4241eb71e9f56f5f4d4bb125438cc613d9`.

| Property | Value |
| --- | --- |
| architecture_class | `Inkling2LoopForConditionalGeneration` |
| model_type | `inkling2_loop` |
| layers (physical) | `24` (`6` prelude + `12` core + `6` coda) |
| logical_layer_visits | `48` (`6 + 3×12 + 6`) |
| loop_core_range | `[6, 18)` (`12` layers × `3` passes, `gate_rank: 64`, `is_varloop: false`) |
| sliding_attention_layers (physical / logical) | `20` physical (`local_layer_ids`) / `40` logical (`W=1,024`) |
| full_attention_layers (physical / logical) | `4` physical (`[5, 11, 17, 23]`) / `8` logical |
| hidden_size | `2304` |
| attention_heads | `24` |
| kv_heads | `8` |
| head_dim | `128` |
| sliding_window | `1024` |
| sconv_kernel_size | `4` |
| n_layers_per_attn_res_block | `6` |
| routed_experts | `128` |
| experts_per_token | `8` |
| shared_experts | `0` |
| moe_intermediate_size | `1152` |
| final_logit_softcapping | `30.0` |
| max_position_embeddings (`model_max_length`) | `1048576` |
| vocab_size (padded / unpadded) | `201024` / `200058` |
| vision_layers | `23` (`hidden_size: 1024`, `16` heads, `native_patch_size: 20`, `adapter_merge_size: 2`) |
| mtp_layers (bundled DSpark) | `3` (`local_layer_ids: [0, 2]`, `block_size: 8`, `target_layer_ids: [5, 23, 41, 48]`) |

Source: [inkling-2-mini-CFG](https://huggingface.co/thinkingmachines/Inkling-2-Mini/raw/fcd43a4241eb71e9f56f5f4d4bb125438cc613d9/config.json) and [inkling-2-mini-CARD](https://huggingface.co/thinkingmachines/Inkling-2-Mini/raw/fcd43a4241eb71e9f56f5f4d4bb125438cc613d9/README.md).

## Memory and performance consequences

- **Serialized weight residency:** `20,161,820,584` B (`18.78 GiB`) total across `model-00001-of-00001.safetensors` (`19.53 GB`) and `mtp.safetensors` (`635.8 MB`). On one 288 GB B300 GPU (`TP1`), weights occupy roughly 7% of nominal HBM before activations, CUDA graphs and workspaces.
- **Logical KV cache math (BF16, 2 B/element):** each layer stores `2 × 8 × 128 × 2 = 4,096 B/token` (`4 KiB/token`). Across **8 logical global layers**, unbounded KV grows at **`32,768 B/token` (`32 KiB/token`)**—twice the `16,384 B/token` one would calculate from counting only the 4 physical global layers. Across **40 logical sliding layers** (`W=1,024`), bounded sliding KV caps at `40 × 4,096 × 1,024 = 167,772,160 B` (`160.0 MiB` per request). At the configured 1M limit (`1,048,576` tokens), one request's unshared BF16 KV cache equals **`32.16 GiB`** (`32 GiB` global + `160 MiB` sliding), before DSpark KV/states, 48 short-conv states, and page fragmentation.
- **Effective active compute:** `3.4B` unique parameters are activated across one physical pass; repeating the 12-layer core three times raises effective active compute to ~`5.4B` parameters per token (`~1.0B` per extra pass).

## What this report does not establish

These calculations derive from `config.json`, `hf_quant_config.json`, and upstream recipes. Actual B300 per-token decode latency, DSpark acceptance length, prefix-cache hit behavior across the 48 cache groups, and multi-replica KServe throughput remain unmeasured here.
