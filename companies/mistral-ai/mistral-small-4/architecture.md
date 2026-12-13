# Mistral Small 4: architecture

## Data flow

![Mistral Small 4 combines Pixtral vision, MLA latent KV and a routed MoE target.](architecture-flow.svg)

A request carries text, and optionally images. Text tokens pass through the Tekken tokenizer (`tekken.json`, vocabulary 131,072) and a 4,096-wide input embedding. Images enter a 24-layer Pixtral vision encoder: 1,024 hidden, 16 heads of 64, 14-pixel patches, images up to 1,540 pixels. A patch merger joins 2×2 spatial neighbours. A two-layer GELU adapter projects the merged features into the 4,096-wide text space at image-token positions (`image_token_index 10`). The text stack has 36 identical decoder layers. Each layer applies RMSNorm, MLA self-attention, RMSNorm and a Mixture-of-Experts feed-forward block. A final RMSNorm and an untied 131,072×4,096 output head produce logits. [mistral-small-4-CFG](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/config.json) [mistral-small-4-PARAMS](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/params.json)

## Multi-head Latent Attention with a 256-element latent

Multi-head Latent Attention (MLA) replaces per-head key and value tensors with a compressed latent shared by all heads. The serialized per-layer projections are:

- Query path: `wq_a` [1,024 × 4,096] compresses the hidden state to a rank-1,024 query latent with its own RMSNorm. `wq_b` [4,096 × 1,024] expands it to 32 heads × 128. Each 128-wide head has 64 position-free ("nope") dimensions and 64 rotary dimensions.
- Key/value path: `wkv_a_with_mqa` [320 × 4,096] emits a 256-element KV latent (RMSNorm `kv_a_norm` [256]) plus one 64-element rotary key shared by all heads. `wkv_b` [6,144 × 256] expands the latent to 32 heads × (64 key-nope + 128 value).
- Output: `wo` [4,096 × 4,096] maps 32 heads × 128 value dimensions back to the hidden size.

The decode cache stores only the 256-element latent and the 64-element rotary key: **320 elements per layer and token**. vLLM's MLA implementation describes two paths. For decode it applies the key half of `wkv_b` (`W_UK`) to the query and the value half (`W_UV`) to the attention output, so attention runs as multi-query attention over the 320-wide cache entry. Prefill uses the expanded per-head form. vLLM's MLA backends accept cache head sizes 320, 512 and 576. FlashInfer 0.7.6.post1 lists this model's dimensions as `smaller_mla_dimensions` (`kv_lora_rank 256`, `qk_nope 64`, `qk_rope 64`, `v 128`), separate from its `deepseek_mla_dimensions` entry (`kv_lora_rank 512`, `qk_nope 128`). Kernel consequences: [precision](precision.md#kernel-and-parallelism-constraints). [mistral-small-4-HEADERS](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/tree/7ecb947bde3885a67436a956c76681660eb32456) [mistral-small-4-VLLM-MLA-COMMON](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/attention/mla_attention.py) [mistral-small-4-FLASHINFER-076-MLA](https://raw.githubusercontent.com/flashinfer-ai/flashinfer/f0f9df2bc4f0f8115cc128a6ea15891b2cd152bd/flashinfer/mla/_utils.py)

Position handling has two parts:

- **YaRN:** RoPE θ 10,000 with factor 128 over an 8,192-token original window (128 × 8,192 = 1,048,576). β_fast is 32 and β_slow is 1. `params.json` sets `apply_scale: false`. Both engines read this as no YaRN magnitude correction. vLLM v0.35.0 maps it to `rope_type "yarn"` with `attention_factor 1.0`; the MLA layer then renames the rope type to `deepseek_llama_scaling` (because `attention_factor == 1.0`) and applies the `mscale` softmax rescale only for `deepseek_yarn`, so no rescale is applied (`deepseek_v2.py` lines 1054-1075). SGLang v1.0.0 maps it to `apply_yarn_scaling: false`, which skips the MLA softmax rescale. [mistral-small-4-VLLM-MISTRAL-CFG](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/transformers_utils/configs/mistral.py) [mistral-small-4-VLLM-DSV2](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/deepseek_v2.py) [mistral-small-4-SGLANG-DSV2](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/models/deepseek_v2.py)
- **Llama-4 query scaling:** with `llama_4_scaling` (β 0.1, original 8,192), queries are multiplied by `1 + 0.1 · ln(1 + floor(position / 8,192))`. The factor is 1.0 below position 8,192, about 1.347 at position 262,143 and about 1.485 at position 1,048,575 (derived from the vLLM implementation). [mistral-small-4-VLLM-DSV2](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/deepseek_v2.py)

The Transformers `config.json` describes the same YaRN state differently: `mscale 1.0`, `mscale_all_dim 1.0` and `rope_type "yarn"` without an `apply_scale` field. Whether the Transformers `mistral4` implementation applies a softmax rescale from `mscale_all_dim` was not inspected. The engine paths above use `params.json`.

## Mixture-of-Experts block

Every layer is sparse (`first_k_dense_replace 0`). A BF16 router [128 × 4,096] scores 128 routed experts. The four highest-scoring experts are selected (`n_group 1`, `topk_group 1`, so no group restriction), their weights are renormalized (`norm_topk_prob true`) and scaled by `routed_scaling_factor 1.0`. Each routed expert is a SiLU-gated feed-forward block (`hidden_act silu`) with 2,048 intermediate width: `w1`/`w3` [2,048 × 4,096] and `w2` [4,096 × 2,048], 25,165,824 parameters. One shared expert of the same width processes every token. Neither configuration file names the router scoring function. vLLM's and SGLang's Mistral adapters both set `scoring_func "softmax"` and `topk_method None` when they rewrite `params.json`. The `intermediate_size 12288` field is unused by the target, whose layers are all MoE. The EAGLE draft uses that width for its dense feed-forward layers. [mistral-small-4-VLLM-MISTRAL-CFG](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/transformers_utils/configs/mistral.py) [mistral-small-4-SGLANG-MISTRAL-UTILS](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/hf_transformers/mistral_utils.py)

## How the parts work together

| Stage | Weights read per token (derived) | State written per token | Parallelism consequence |
| --- | --- | --- | --- |
| Vision encoder + projector (image requests only) | 428,472,320 BF16 parameters, run once per image | None in the decode cache | Encoder cost scales with image count and resolution, not with generated tokens |
| MLA attention, 36 layers | 1,009,778,688 FP8 parameters (`wq_a`, `wq_b`, `wkv_a_with_mqa`, `wkv_b`, `wo`) | 320 latent elements per layer | `wq_a` and `wkv_a_with_mqa` are replicated across TP ranks in vLLM (`disable_tp=True`). The cache is declared as one 320-element KV head with `max_tp_shards=1`, so each rank holds the full latent cache |
| Router + shared expert, 36 layers | 18,874,368 BF16 + 905,969,664 FP8 | None | Shared expert uses column/row-parallel linears in vLLM. Routers are `GateLinear`, a `ReplicatedLinear` subclass, so they are replicated (37.7 MB) |
| Four routed experts, 36 layers | 4 × 25,165,824 × 36 = 3,623,878,656 FP8 | None | Expert weights shard under TP. vLLM's `--enable-expert-parallel` distributes whole experts instead: 128 experts / 8 GPUs = 16 per GPU (arithmetic only) |
| Output head | 536,870,912 BF16 | None | `ParallelLMHead` (vocabulary-parallel) in vLLM |

## Configuration extraction

| Field | `config.json` (`text_config` unless noted) | `params.json` | Value used here |
| --- | --- | --- | --- |
| Top-level architecture | `Mistral3ForConditionalGeneration`, `model_type mistral3` | (no architecture field; `vision_encoder` block present) | Engines use the Mistral-native path |
| Text model type | `mistral4` | — | MLA + MoE |
| Layers / hidden size | 36 / 4,096 | `n_layers 36`, `dim 4096` | 36 / 4,096 |
| Attention heads / KV heads | 32 / 32 | `n_heads 32`, `n_kv_heads 32` | 32 query heads. The KV-head field does not determine MLA cache size |
| MLA ranks | `q_lora_rank 1024`, `kv_lora_rank 256` | same | Cache: 256 + 64 = 320 elements per layer |
| Head dimensions | `qk_nope_head_dim 64`, `qk_rope_head_dim 64`, `qk_head_dim 128`, `v_head_dim 128`, `head_dim 128` | `qk_nope_head_dim 64`, `qk_rope_head_dim 64`, `v_head_dim 128`, `head_dim 128` (no `qk_head_dim` field) | — |
| Routed / shared experts | `n_routed_experts 128`, `n_shared_experts 1` | `moe.num_experts 128`, `moe.num_shared_experts 1` | 128 + 1 |
| Experts per token | `num_experts_per_tok 4` | `moe.num_experts_per_tok 4` | 4 |
| Expert width | `moe_intermediate_size 2048` | `moe.expert_hidden_dim 2048` | 2,048 |
| Dense FFN width | `intermediate_size 12288` | `hidden_dim 12288` | Unused by the all-MoE target (`first_k_dense_replace 0`) |
| Router grouping and scale | `n_group 1`, `topk_group 1`, `norm_topk_prob true`, `routed_scaling_factor 1.0` | `num_expert_groups 1`, `num_expert_groups_per_tok 1`, `routed_scale 1.0` | No group-limited routing |
| Vocabulary / embeddings | 131,072, `tie_word_embeddings false` | `vocab_size 131072`, `tied_embeddings false` | Untied |
| Positional limit | `max_position_embeddings 1048576` | `max_position_embeddings 1048576` | Publisher-stated context 262,144 |
| RoPE | `rope_type yarn`, θ 10,000, factor 128, original 8,192, β 32/1, `mscale 1.0`, `mscale_all_dim 1.0`, `llama_4_scaling_beta 0.1`, `rope_interleave true` | `yarn {factor 128, original 8192, beta 32, alpha 1, apply_scale false}`, `llama_4_scaling {beta 0.1, original 8192}` | See YaRN note above |
| Norm epsilon | `rms_norm_eps 1e-06` | `norm_eps 1e-06` | — |
| Vision encoder | `pixtral`, 24 layers, 1,024 hidden, 16 heads × 64, intermediate 4,096, image 1,540, patch 14 | same, plus `image_break_token_id 12`, `image_end_token_id 13`, `add_pre_mm_projector_layer_norm true` | — |
| Projector | `projector_hidden_act gelu`, `spatial_merge_size 2`, `multimodal_projector_bias false` | `mm_projector_id patch_merge`, `adapter_bias false` | — |
| Compute dtype | top-level `dtype bfloat16` | absent | Engines reading `params.json` must resolve dtype themselves (see [serving](serving.md)) |
| Quantization | `quant_method fp8`, `activation_scheme static`, `weight_block_size null`, excluded `model.vision_tower`, `model.multi_modal_projector`, `lm_head` | `quantization {qformat_weight fp8_e4m3, qscheme_act TENSOR}` | Static per-tensor FP8 |

[mistral-small-4-CFG](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/config.json) [mistral-small-4-PARAMS](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/params.json) [mistral-small-4-GENCFG](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/generation_config.json)

## Parameter census

Element counts come from every tensor header in the seven native `consolidated-*.safetensors` files (42,741 tensors). Bytes are the serialized payload.

| Component | Elements | Serialized bytes | Stored dtype |
| --- | ---: | ---: | --- |
| Routed experts (36 × 128 × 3 matrices) | 115,964,116,992 | 115,964,116,992 | FP8 E4M3 |
| Shared experts | 905,969,664 | 905,969,664 | FP8 E4M3 |
| MLA projections (`wq_a` 150,994,944; `wq_b` 150,994,944; `wkv_a_with_mqa` 47,185,920; `wkv_b` 56,623,104; `wo` 603,979,776) | 1,009,778,688 | 1,009,778,688 | FP8 E4M3 |
| Routers | 18,874,368 | 37,748,736 | BF16 |
| Layer and final norms | 345,088 | 690,176 | BF16 |
| FP8 scale scalars (`qscale_act`, `qscale_weight`) | 28,224 | 56,448 | BF16 |
| Input embedding | 536,870,912 | 1,073,741,824 | BF16 |
| Output head | 536,870,912 | 1,073,741,824 | BF16 |
| Vision encoder | 403,305,472 | 806,610,944 | BF16 |
| Patch merger, pre-projector norm, adapter | 25,166,848 | 50,333,696 | BF16 |
| **Total** | **119,401,327,168** | **120,922,788,992** | |

Three parameter totals describe the same weights:

- Native set: 119,401,327,168 elements.
- HF index metadata: `total_parameters` 119,401,317,952. The HF serialization fuses each expert's `w1`/`w3` scales into one `gate_up_proj` scale, which accounts for 4,608 experts × 2 = 9,216 fewer elements.
- Hub API: 119,401,317,376. The API omits the 576 zero-dimensional scale tensors of the HF files (36 layers × 16).

Active parameters per text token (derived):

- Layer weights: 1,009,778,688 (attention) + 18,874,368 (router) + 905,969,664 (shared expert) + 3,623,878,656 (four routed experts) + 340,992 (norms) = 5,558,842,368.
- Adding the final norm and output head gives **6,095,717,376**. Adding the input-embedding matrix gives 6,632,588,288. A token reads one embedding row, not the whole matrix.
- The publisher's "6.5B activated per token" (card body) and "A6B" (card title) match neither convention exactly. The card does not state its counting rule.

[mistral-small-4-HEADERS](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/tree/7ecb947bde3885a67436a956c76681660eb32456) [mistral-small-4-HF-INDEX](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/model.safetensors.index.json) [mistral-small-4-API](https://huggingface.co/api/models/mistralai/Mistral-Small-4-119B-2603) [mistral-small-4-CARD](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/README.md)

## Memory and performance consequences

**Weights (derived).** One FP8 serialization is 120,922,788,992 B of tensor payload: 120.92 GB, or 112.62 GiB. The two serializations in the repository are alternatives; summing them (241.85 GB) describes download and storage, not resident memory. Per-GPU weight bytes under tensor parallelism assume the vLLM sharding observed in source:

- Sharded 1/TP: routed and shared experts, `wq_b`, `wkv_b`, `wo`, embedding (`VocabParallelEmbedding`), output head (`ParallelLMHead`) and the vision encoder (vLLM `mm_encoder_tp_mode` default `"weights"` splits encoder weights across TP ranks).
- Replicated: `wq_a` and `wkv_a_with_mqa`, the adapter `w_in` and `w_out` (`ReplicatedLinear`, `pixtral.py` lines 1427, 1434), patch merger, norms, scale scalars and the routers (`GateLinear`, a `ReplicatedLinear` subclass, `gate_linear.py` line 26). Together these are 287,009,920 B. [mistral-small-4-VLLM-PIXTRAL](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/pixtral.py) [mistral-small-4-VLLM-GATE-LINEAR](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/fused_moe/router/gate_linear.py) In `DeepseekV2MLAAttention` (`q_lora_rank` set), vLLM fuses `wq_a` and `wkv_a_with_mqa` into `DeepSeekV2FusedQkvAProjLinear`, a `MergedColumnParallelLinear` built with `disable_tp=True`.
- In the same class `q_b_proj` is a `ColumnParallelLinear` (or its DCP variant), `kv_b_proj` a `ColumnParallelLinear` and `o_proj` a `RowParallelLinear`.

Shares below use the 288 GB nominal HBM per B300 recorded in the atlas [B300 reference](../../../hardware/B300-8GPU.md).

| TP | FP8 weights per GPU | NVFP4 weights per GPU (official export) | Share of 288 GB (FP8 / NVFP4) |
| ---: | ---: | ---: | ---: |
| 1 | 120.92 GB (112.62 GiB) | 70.80 GB (65.94 GiB) | 42.0 % / 24.6 % |
| 2 | 60.60 GB (56.44 GiB) | 35.64 GB (33.20 GiB) | 21.0 % / 12.4 % |
| 4 | 30.45 GB (28.36 GiB) | 18.06 GB (16.82 GiB) | 10.6 % / 6.3 % |
| 8 | 15.37 GB (14.31 GiB) | 9.27 GB (8.64 GiB) | 5.3 % / 3.2 % |

**KV cache per token (derived).** 36 layers × (256 + 64) elements = 11,520 elements per token:

- BF16 cache: **23,040 B per token** (22.5 KiB).
- An FP8 latent cache, an unmeasured option, would be 11,520 B per token plus engine scale metadata.
- A conventional cache with 32 KV heads of 128-wide keys and 128-wide values would hold 36 × 32 × 256 × 2 = 589,824 B per token, 25.6× larger.
- The EAGLE draft adds 2 layers × 320 × 2 = 1,280 B per token while speculation is active.

**Worked example (derived, BF16 cache, before allocator block rounding).**

| Sequence length | KV bytes per sequence | GB | GiB |
| ---: | ---: | ---: | ---: |
| 65,536 | 1,509,949,440 | 1.51 | 1.41 |
| 262,144 (publisher context) | 6,039,797,760 | 6.04 | 5.63 |
| 1,048,576 (positional limit) | 24,159,191,040 | 24.16 | 22.50 |

vLLM's MLA layer sets its cache head size to `kv_lora_rank + qk_rope_head_dim` (320) and declares the cache with `num_kv_heads=1, max_tp_shards=1` (`mla_attention.py` lines 505, 1728-1736). vLLM documents decode context parallelism (DCP, `decode_context_parallel_size`) as the option that shards the decode KV cache across ranks. Without DCP, every TP rank therefore stores the full latent cache for every sequence of its replica, so TP does not divide cache bytes. The latent projection is also part of the fused, non-sharded `DeepSeekV2FusedQkvAProjLinear` (`disable_tp=True`). [mistral-small-4-VLLM-MLA-COMMON](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/attention/mla_attention.py) This is source inspection, not a measured allocation. Take a 0.90 memory fraction of the 288 GB nominal capacity ([B300 reference](../../../hardware/B300-8GPU.md)) as an accounting illustration that ignores activations, CUDA graphs and workspace. One TP1 FP8 replica then leaves about 138.3 GB for cache, about 6.0M tokens or 22 full 262,144-token sequences. Eight such replicas hold about 48.0M distinct tokens. Four TP2 replicas hold about 34.5M (8.62M each), and one TP8 replica holds about 10.6M. DCP (`--decode-context-parallel-size`; `FlashInferMLAImpl.supports_dcp = True` in v0.35.0) is a separate unmeasured option. [mistral-small-4-VLLM-DSV2](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/deepseek_v2.py) [mistral-small-4-VLLM-PARALLEL-CFG](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/config/parallel.py) [mistral-small-4-VLLM-FI-MLA](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/attention/backends/mla/flashinfer_mla.py)

**Weight traffic per decode step (derived; lower bound only).** At batch 1, a step reads about 6.65 GB of FP8 checkpoint weights: attention, router, shared expert, four experts and the output head. At the "up to 8 TB/s" HBM bandwidth per B300 that the atlas hardware page records ([B300 reference](../../../hardware/B300-8GPU.md)), that bounds TP1 decode at no less than about 0.83 ms per token, before KV reads, kernel efficiency and launch overhead. The NVFP4 export reads about 5.68 GB per step. Its routed experts shrink to 0.5625× of FP8 bytes (a 4-bit payload plus one FP8 scale per 16 elements), but its attention projections stay BF16 (2.02 GB against 1.01 GB in FP8). With more concurrent tokens, more distinct experts are read per layer and step. Under uniform routing, an assumption not established for this model, the expected count is 128 × (1 − (1 − 4/128)^B): about 51 experts at B = 16 and about 111 at B = 64. Near B ≈ 256, a step reads nearly all 115.96 GB of FP8 routed-expert bytes. Throughput gains from batching therefore come from amortizing expert reads across tokens.

## What this report does not establish

- No B300 load, accuracy, latency, throughput or memory measurement. The figures above are arithmetic from serialized headers and configuration.
- The router scoring function is assigned by engine adapters, not by the checkpoint configuration. Agreement with the training-time router was not verified.
- The exact counting rule behind the publisher's "6.5B activated".
- Long-context quality between 262,144 and 1,048,576 positions.
- Behaviour of the Transformers `mistral4` implementation (YaRN rescale, HF-format loading). Neither engine uses that path.
