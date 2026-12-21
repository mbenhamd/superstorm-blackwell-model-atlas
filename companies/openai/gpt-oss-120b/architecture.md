# gpt-oss-120b: architecture

## Data flow

![gpt-oss-120b alternates sliding and full attention, routes four experts, and preserves Harmony output.](architecture-flow.svg)

Harmony-rendered token IDs (`o200k_harmony`, `vocab_size: 201,088`) → BF16 token embedding `[201088, 2880]` → 36 pre-norm decoder layers. In each layer: RMSNorm → grouped-query attention (64 query heads, 8 KV heads, `head_dim 64`, biased Q/K/V/O projections, YaRN RoPE, one learned sink logit per query head; banded window of 128 tokens on even layers, full causal on odd layers) → residual add → RMSNorm → router (`[128, 2880]` + bias) → top-4 experts, softmax over the 4 selected logits → per expert: MXFP4 `gate_up_proj` (`[5760, 2880]`, gate and up rows interleaved) + bias → clamped SwiGLU (`α = 1.702`, `swiglu_limit = 7.0`, up term `+1`) → MXFP4 `down_proj` (`[2880, 2880]`) + bias → routing-weighted sum → residual add. After the last layer: RMSNorm → untied BF16 unembedding `[201088, 2880]` → logits → Harmony token stream (`<|channel|>analysis|commentary|final`, terminated by `<|return|>` or `<|call|>`).

See the [publisher configuration](https://huggingface.co/openai/gpt-oss-120b/blob/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/config.json) for the recorded layer dimensions and attention settings.

## Why does a 128-token window halve long-context KV without shortening context?

gpt-oss-120b alternates two attention types layer by layer (`layer_types`: index 0 `sliding_attention`, index 1 `full_attention`, and so on through index 35). The 18 sliding layers attend to a band of 128 tokens. The 18 full layers attend to the whole prefix. The paper states that "attention blocks alternate between banded window and fully dense patterns […], where the bandwidth is 128 tokens", and that YaRN extends "the context length of dense layers to 131,072 tokens". [gpt-oss-120b-CFG](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/config.json) · [gpt-oss-120b-PAPER](https://arxiv.org/abs/2508.10925)

1. **Bounded state on even layers.** A sliding layer needs K/V for at most the last 128 positions, whatever the request length. vLLM v0.35.0 passes `sliding_window = config.sliding_window if layer_idx % 2 == 0 else None` to each attention layer, and its KV-cache interface assigns `SlidingWindowManager` to windowed layers and `FullAttentionManager` to the others. SGLang v1.0.0 lists `GptOssForCausalLM` in `SWA_SINK_ARCHS`, so it uses the hybrid SWA memory pool unless `--disable-hybrid-swa-memory` is set. SGLang stores the window as `sliding_window - 1 = 127`, an off-by-one convention for the same 128-token band. [gpt-oss-120b-VLLM-MODEL](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/gpt_oss.py) · [gpt-oss-120b-SGLANG-MODEL](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/models/gpt_oss.py)
2. **Unbounded state on odd layers.** Long-range retrieval passes only through the 18 full layers. They carry all per-token KV growth beyond 128 tokens.
3. **Attention sinks.** Each layer stores `sinks` `[64]` (BF16). The paper states that "each attention head has a learned bias in the denominator of the softmax", which "enables the attention mechanism to pay no attention to any tokens". A kernel without sink support cannot compute this layer exactly. Engine backend selection therefore filters on sink capability (see [serving](serving.md#engine-support-matrix)).
4. **Sparse expert compute.** Each token activates 4 of 128 experts per layer. Per layer, the selected experts hold `4 × (3 × 2880 × 2880) = 99,532,800` MXFP4 weight parameters, plus `34,560` BF16 bias parameters, out of `3,185,049,600` stored expert parameters.

## Configuration extraction

This is a **selected, normalized projection** of `openai/gpt-oss-120b` at `b5c939de8f754692c1647ca79fbf85e8c1e70f8a`. The `original/config.json` values (reference-implementation names) agree with the Transformers values where both exist.

| Property | `config.json` value | `original/config.json` value |
| --- | --- | --- |
| architecture_class / model_type | `GptOssForCausalLM` / `gpt_oss` | — |
| layers | `36` | `num_hidden_layers: 36` |
| layer_types | even indices `sliding_attention` (18), odd indices `full_attention` (18) | — (the reference code sets the window on even layer indices: `self.sliding_window = config.sliding_window if layer_idx % 2 == 0 else 0`, `gpt_oss/torch/model.py:188` at `277020131d52`) |
| sliding_window | `128` | `128` |
| hidden_size | `2880` | `2880` |
| attention_heads / kv_heads / head_dim | `64` / `8` / `64` (query width 4,096; KV width 512) | `64` / `8` / `64` |
| attention_bias | `true` | — |
| routed experts / experts per token / shared experts | `num_local_experts: 128` / `num_experts_per_tok: 4` (also `experts_per_token: 4`) / none | `num_experts: 128` / `experts_per_token: 4` |
| expert intermediate_size | `2880` | `2880` |
| hidden_act / swiglu_limit | `silu` / `7.0` | `swiglu_limit: 7.0` |
| RoPE | `rope_theta: 150000`; `rope_scaling: {rope_type: yarn, factor: 32.0, original_max_position_embeddings: 4096, beta_fast: 32.0, beta_slow: 1.0, truncate: false}` | `rope_theta: 150000`, `rope_scaling_factor: 32.0`, `rope_ntk_beta: 32`, `rope_ntk_alpha: 1`, `initial_context_length: 4096` |
| max_position_embeddings | `131072` | — |
| vocab_size / tie_word_embeddings | `201088` / `false` | `201088` |
| rms_norm_eps | `1e-05` | — |
| quantization_config | `quant_method: mxfp4`; `modules_to_not_convert: [model.layers.*.self_attn, model.layers.*.mlp.router, model.embed_tokens, lm_head]` | `dtypes.json`: 399 BF16, 72 `FP4`, 72 `UE8` tensors |
| eos / pad / bos | `config.json` `eos_token_id: 200002` (`<|return|>`), `pad_token_id: 199999`; `generation_config.json` `eos_token_id: [200002, 199999, 200012]`, `bos_token_id: 199998` | — |
| router_aux_loss_coef | `0.9` (training only) | — |

Sources: [gpt-oss-120b-CFG](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/config.json), [gpt-oss-120b-ORIG-CFG](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/original/config.json), [gpt-oss-120b-GENCFG](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/generation_config.json), [gpt-oss-120b-GITHUB](https://github.com/openai/gpt-oss/blob/277020131d524f06bed5f66b694a92ed7f6e5224/README.md) (related file `gpt_oss/torch/model.py`).

The expert activation is the form implemented by vLLM v0.35.0 `SwigluOAIAndMul` (`activation.py:477-493`): `gate = clamp(g, max=limit)`, `up = clamp(u, -limit, limit)`, `out = gate · σ(α · gate) · (up + 1)`. It defaults to `alpha = 1.702`, `limit = 7.0`, reads gate and up from interleaved columns (`x[..., ::2]`, `x[..., 1::2]`) and returns `(up + 1) · glu`. vLLM's MXFP4 method passes `gemm1_alpha=1.702`, `gemm1_beta=1.0` and `swiglu_limit=7.0` to the MoE quantization config for every MXFP4 backend (`quantization/mxfp4.py:437-439`). SGLang v1.0.0 sets `gemm1_alpha = getattr(config, "hidden_act_alpha", 1.702)`; `config.json` has no `hidden_act_alpha`, so the value is 1.702. The paper's footnote calls the SwiGLU "unconventional, including clamping and a residual connection". [gpt-oss-120b-VLLM-MODEL](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/gpt_oss.py) (its `activation_url` covers `layers/activation.py`) · [gpt-oss-120b-VLLM-MXFP4](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/fused_moe/oracle/mxfp4.py) (related file `vllm/model_executor/layers/quantization/mxfp4.py`)

## Harmony response format

The card says: "Both models were trained on our harmony response format and should only be used with the harmony format as it will not work correctly otherwise." The pinned `chat_template.jinja` (16,738 B) renders Harmony directly:

- It accepts `reasoning_effort` (default `"medium"`), `builtin_tools` and `model_identity` (default "You are ChatGPT, a large language model trained by OpenAI.").
- The system message contains `Knowledge cutoff: 2024-06` and the list of valid channels.
- Previous assistant turns are rendered without `thinking` (template comment: "CoT is dropped during all previous turns"). An assistant turn that made a tool call keeps its `analysis` text until a later assistant message without a tool call exists, as paper §2.5.1 describes. A final assistant turn rendered without a generation prompt (the training case) keeps its `thinking` (template lines 273-315).

Special tokens in the pinned tokenizer are `<|startoftext|>` 199998, `<|endoftext|>` 199999, `<|return|>` 200002, `<|constrain|>` 200003, `<|channel|>` 200005, `<|start|>` 200006, `<|end|>` 200007, `<|message|>` 200008 and `<|call|>` 200012. `config.json` lists only `<|return|>` as EOS. `generation_config.json` adds `<|endoftext|>` and `<|call|>`. vLLM v0.35.0 loads `generation_config.json` from the model path by default (`generation_config = "auto"`, `config/model.py:377`) and adds its EOS IDs other than the tokenizer EOS to each request's `stop_token_ids` (`v1/engine/input_processor.py:77, 533-536`; `sampling_params.py:825-838`). `<|call|>` and `<|endoftext|>` therefore stop generation alongside `<|return|>` only when `generation_config.json` is present in the served model directory. vLLM's behaviour without the file and SGLang's stop-token handling were not traced. [gpt-oss-120b-CHAT-TEMPLATE](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/chat_template.jinja) · [gpt-oss-120b-VLLM-STOP](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/config/model.py)

Parser consequences are covered in [serving](serving.md#harmony-parsers-and-api-surface).

## Parameter accounting

Values from the safetensors headers of the root shards (`687` tensors). The `original/` tree (543 tensors, fused `qkv`) gives the same totals.

| Group | Parameters (logical) | Stored bytes | Source |
| --- | ---: | ---: | --- |
| Routed expert weights (MXFP4 values) | `114,661,785,600` | `57,330,892,800` (packed `uint8`, 2 values/B) | headers |
| Routed expert scales (UE8M0, 1 per 32 values) | — | `3,583,180,800` | headers |
| Routed expert biases | `39,813,120` | `79,626,240` (BF16) | headers |
| Router weights + biases | `13,275,648` | `26,551,296` | headers |
| Attention (Q/K/V/O + biases + sinks) | `955,805,184` (`26,550,144` per layer) | `1,911,610,368` | headers |
| Embedding | `579,133,440` | `1,158,266,880` | headers |
| Unembedding | `579,133,440` | `1,158,266,880` | headers |
| RMSNorm weights | `210,240` | `420,480` | headers |
| **Total** | **`116,829,156,672`** | **`65,248,815,744`** (= index `total_size`) | derived |

- **Paper Table 1** gives MLP `114.71B` (= experts + expert biases + router, `114,714,874,368`), Attention `0.96B`, Embed + Unembed `1.16B`, Active `5.13B`, Total `116.83B`, Checkpoint `60.8GiB`. All reproduce from the headers.
- **Active parameters (derived).** `36 × 4 × (24,883,200 + 8,640) + 13,275,648 + 955,805,184 + 210,240 + 579,133,440 = 5,132,849,472`. That is 4 experts per layer (weights + biases), the router, attention, norms and unembedding. The paper counts unembedding as active and the embedding as not.
- **Hub parameter count.** The Hub API reports `BF16: 2,167,371,072` and `U8: 114,661,785,600`, total `116,829,156,672`. The U8 figure equals the logical FP4 count (twice the `57,330,892,800` packed bytes) and excludes the `3,583,180,800` scale bytes. The Hub count covers one tree, not `original/` as well.
- **Card rounding.** The card's "117B parameters with 5.1B active" rounds 116.83B and 5.13B.

## Memory and performance consequences

- **Serialized weight residency.** `65,248,815,744` B of tensor data = `65.25 GB` = `60.77 GiB` (`÷ 2^30`). Root shard files add `77,440` B of headers (`65,248,893,184` B on disk). On one 288 GB B300 GPU (`268.22 GiB`), the serialized weights use 22.7% of nominal HBM. Engine padding raises this (see [precision](precision.md#kernel-and-parallelism-constraints)).
- **KV cache per layer per token (derived, BF16).** `2 (K, V) × 8 KV heads × 64 head_dim × 2 B = 2,048 B`.
  - Full layers: `18 × 2,048 = 36,864 B/token` (36 KiB/token), unbounded.
  - Sliding layers: `18 × 2,048 × min(L, 128)` B per sequence, capped at `4,718,592 B` (4.5 MiB).
  - Total per sequence of length `L`: `36,864·L + 36,864·min(L, 128)` B, before block rounding and allocator overhead.

| Sequence length `L` | BF16 KV (bytes) | BF16 KV (GiB) | FP8 KV (GiB) | If all 36 layers were full (BF16 GiB) |
| ---: | ---: | ---: | ---: | ---: |
| 8,192 | `306,708,480` | `0.286` | `0.143` | `0.563` |
| 32,768 | `1,212,678,144` | `1.129` | `0.565` | `2.25` |
| 65,536 | `2,420,637,696` | `2.254` | `1.127` | `4.5` |
| 131,072 | `4,836,556,800` | `4.504` | `2.252` | `9.0` |

- **KV sharding.** With 8 KV heads, TP ≤ 8 shards KV heads without replication. Per rank, full-layer KV is `36,864 / TP` B/token, and TP8 leaves one KV head per rank. TP > 8 would replicate KV heads; that is not applicable to one 8-GPU node.
- **Capacity illustration (derived, TP1, vLLM MXFP4 path).** Assume a 0.90 memory fraction: `0.90 × 288 GB = 259.2 GB`. `CacheConfig.gpu_memory_utilization` is `None` when unset, and v0.35.0 resolves it to 1.0 when the extensible KV cache is active (the CUDA default) and 0.92 otherwise (`config/cache.py:186, 230-231, 492-499`). 0.90 is a deliberate, conservative assumption. Subtract the padded weights with FP32 expert biases (`70.84 GB`), leaving `188.36 GB` before activations, CUDA graphs and workspaces. That holds about `5.11 M` tokens of full-layer BF16 KV (`188.36e9 / 36,864`), or about 39 sequences of 131,072 tokens. FP8 KV doubles both. This is an upper bound and not a measurement. [gpt-oss-120b-VLLM-KV](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/attention/attention.py) (related file `vllm/config/cache.py`)
- **Decode weight traffic (derived lower bound, batch 1, TP1, serialized layout).**
  - 4 experts × 36 layers × `13,236,480` B (blocks + scales + biases) = `1,906,053,120` B.
  - Add attention `1,911,610,368` B, unembedding `1,158,266,880` B and router + norms `26,971,776` B, for about `5.00 GB` read per decode step.
  - At the 8 TB/s HBM bandwidth listed for B300, that sets a floor of about `0.63 ms` per step from weight reads alone, excluding KV reads, padding, kernel efficiency and synchronization.
  - Attention plus unembedding (`3.07 GB`) exceed the selected expert bytes (`1.91 GB`), so BF16 non-expert weights dominate single-stream decode traffic.

## What this report does not establish

These figures come from `config.json`, both indexes, the safetensors headers, the paper and engine source at pinned commits. Nothing here measures B300 decode latency, sink-kernel numerical agreement across FlashInfer TRT-LLM, FlashAttention 4 and Triton, accuracy at different activation precisions (BF16 vs MXFP8), prefix-cache hit rates across the two cache groups, or long-context quality beyond the paper's evaluations.
