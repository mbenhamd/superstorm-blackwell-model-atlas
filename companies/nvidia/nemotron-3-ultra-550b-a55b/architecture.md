# Nemotron 3 Ultra 550B A55B: architecture

**Checked 2026-12-11 UTC** against `config.json` and safetensors headers of `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16@77df655d5e9f` and `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4@02462641f13d`, and against the vLLM `v0.35.0` (`4cc0dd4cb9`) and SGLang `v1.0.0` (`168f85b3a1`) model loaders. Labels: **configuration** (pinned `config.json`), **header** (safetensors header census), **source** (engine code at the pinned commit), **publisher** (model card prose), **derived** (arithmetic shown here).

## Data flow

![Nemotron 3 Ultra combines Mamba-2, LatentMoE and twelve attention blocks.](architecture-flow.svg)

1. `backbone.embeddings` maps a token from a 131,072-entry vocabulary to an 8,192-wide BF16 hidden state.
2. The hidden state passes through **108 single-mixer blocks**. Each block is a pre-norm (`backbone.layers.N.norm`, RMSNorm, ε = 1e-5) followed by exactly one mixer and a residual add. The mixer type comes from `layers_block_type`: **48 Mamba-2**, **48 LatentMoE** and **12 GQA attention** blocks (configuration).
3. A Mamba-2 block projects 8,192 → 35,072 (`in_proj`: gate `z` 16,384 + `xBC` 18,432 + `dt` 256), runs a width-4 causal depthwise convolution over `xBC` (18,432 channels), runs the selective state-space scan over 256 heads × 64 head-dim with 8 B/C groups and state size 128, applies a gated RMSNorm (16,384) and projects 16,384 → 8,192 (`out_proj`) (configuration + header shapes).
4. A LatentMoE block computes router logits from the full 8,192-wide state (`gate`, 512 outputs, sigmoid scoring plus `e_score_correction_bias`), selects **22 of 512** routed experts, projects the state 8,192 → 2,048 (`fc1_latent_proj`), runs each selected expert in the 2,048-wide latent space (`up_proj` 2,048 → 5,120, squared-ReLU `relu2`, `down_proj` 5,120 → 2,048, no gate matrix), projects the weighted expert sum back 2,048 → 8,192 (`fc2_latent_proj`) and adds one always-on shared expert that operates at full width (8,192 → 10,240 → 8,192, `relu2`) (configuration + header shapes + source).
5. An attention block uses 64 query heads and 2 KV heads of dimension 128 (`q_proj`/`o_proj` 8,192 × 8,192, `k_proj`/`v_proj` 256 × 8,192). `sliding_window` is `null`, so every attention layer is global (configuration).
6. `backbone.norm_f` and an untied `lm_head` (131,072 × 8,192) produce logits.
7. **MTP:** one `mtp` module (`num_nextn_predict_layers: 1`) holds two blocks, `mtp_layers_block_type: ["attention", "moe"]`. It concatenates the normalized token embedding (`enorm`) and the normalized previous hidden state (`hnorm`), in that order (vLLM `nemotron_h_mtp.py:113–120`, SGLang `nemotron_h_mtp.py:96–102`), projects 16,384 → 8,192 (`eh_proj`), and runs one attention block and one LatentMoE block with its own 512 experts (configuration + header). vLLM's `NemotronHMTP` takes `embed_tokens` and `lm_head` from the target (`nemotron_h_mtp.py:262–311, 385–446`). SGLang's `NemotronHForCausalLMMTP` takes the embedding from the target and keeps its own head only when a standalone MTP checkpoint ships `lm_head.*` (`nemotron_h_mtp.py:231–278, 332–413`); the bundled `mtp.*` tensors contain no `lm_head` (header) (source). The card describes MTP as "a shared-weight design across prediction heads" that "supports more stable autoregressive drafting at longer draft lengths" (publisher). With `num_nextn_predict_layers: 1`, drafting more than one token reapplies this single module autoregressively (derived).

See the [publisher configuration](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16/blob/77df655d5e9f8362164ed14dd8b48f8bce657498/config.json) for the recorded layer dimensions and attention settings.

## Why does a 550B-parameter model carry only 12 KiB of KV per token?

Only 12 of 108 blocks are attention blocks, and they use 2 KV heads. The other 96 blocks keep either no sequence state (MoE) or a fixed-size recurrent state (Mamba-2). The pattern string (`M` Mamba-2, `E` LatentMoE, `*` attention) is:

```text
MEMEMEM*EMEMEM*EMEMEMEM*EMEMEMEM*EMEMEM*EMEMEMEM*EMEMEMEM*EMEMEM*EMEMEMEM*EMEMEMEM*EMEMEM*EMEMEMEM*EMEMEMEME
```

Attention sits at layer indices `7, 14, 23, 32, 39, 48, 57, 64, 73, 82, 89, 98`. Layers 0–99 are four repetitions of the 25-layer unit `MEMEMEM*EMEMEM*EMEMEMEM*E` (11 Mamba-2, 11 LatentMoE, 3 attention), and layers 100–107 are `MEMEMEME`, so the last nine layers (99–107) contain no attention. Every attention block is preceded by a Mamba-2 block and followed by a LatentMoE block.

Neither engine applies a rotary embedding in the NemotronH attention module: the vLLM `NemotronHAttention` and the SGLang `nemotron_h.py` attention contain no rotary call, although `config.json` carries `rope_theta: 10000` and `partial_rotary_factor: 1.0` (source). Attention therefore carries no explicit position encoding in either serving implementation; order information reaches it through the causal mask and the hidden states produced by the preceding causal Mamba-2 blocks (derived from source). The context limit is not a RoPE scaling limit; it is set by `max_position_embeddings: 262144` and engine length guards (see [Context](#context-limit)).

## How the parts work together

- **LatentMoE moves expert compute into a 4× narrower space.** Routing uses the full 8,192-wide state, while the 22 selected experts operate on a 2,048-wide latent. One routed expert holds `2 × 2,048 × 5,120 = 20,971,520` parameters; at full width the same intermediate size would need 83,886,080. The two latent projections (16.8M parameters each per layer) are shared by all selected experts of a token (derived).
- **Router semantics:** sigmoid scores with a per-expert correction bias, `n_group: 1`, `topk_group: 1` (so grouped top-k degenerates to plain top-22), `norm_topk_prob: true`, then `routed_scaling_factor: 5.0` applied to the routed output (`RoutedScaleMode.OUTPUT` in vLLM) (configuration + source).
- **Mamba-2 state is fixed per request.** Its size depends on heads, head dimension and state size, not on sequence length (see [memory](#memory-and-performance-consequences)). `chunk_size: 128` is the configured scan chunk length; the prefill and decode kernel paths were not inspected for this report (not verified).
- **MTP reuses the target's output head.** In vLLM the target model maps `mtp.*` weights to `None` (`hf_to_vllm_mapper`), so the target skips them, and `NemotronHMTP` loads them as a separate draft model. When `num_nextn_predict_layers > 0`, `vllm/config/speculative.py` rewrites the draft config to `model_type: nemotron_h_mtp`, architecture `NemotronHMTPModel` (source).

## Configuration extraction

| Field | Value | Basis |
| --- | --- | --- |
| Architecture / `model_type` | `NemotronHForCausalLM` / `nemotron_h` | configuration (both repositories) |
| Blocks | 108: 48 `mamba`, 48 `moe`, 12 `attention` | configuration (`layers_block_type`) |
| Hidden size / vocabulary | 8,192 / 131,072 (untied `lm_head`) | configuration |
| Attention | 64 query heads, 2 KV heads, head dim 128, no bias, global (no sliding window) | configuration |
| Mamba-2 | 256 heads × 64 head-dim, `n_groups` 8, `ssm_state_size` 128, `conv_kernel` 4, `expand` 2, `chunk_size` 128, conv bias on, projection bias off | configuration |
| Mamba state dtype hint | `mamba_ssm_cache_dtype: float32` | configuration |
| `time_step_limit` | `[0.0, {"__float__": "Infinity"}]` (transformers tagged-float encoding) in the NVFP4 `config.json` only; absent from the BF16 `config.json` (transformers default `(0.0, inf)`) | configuration + source |
| Routed experts | 512, top-22, `moe_intermediate_size` 5,120, `moe_latent_size` 2,048, `relu2`, no gate matrix | configuration + header |
| Shared expert | 1, intermediate 10,240, `relu2`, full width | configuration + header |
| Router | sigmoid + `e_score_correction_bias`, `n_group` 1, `topk_group` 1, `norm_topk_prob` true, `routed_scaling_factor` 5.0 | configuration + source |
| MTP | `num_nextn_predict_layers` 1, `mtp_layers_block_type` `["attention","moe"]` | configuration |
| Position limit | `max_position_embeddings` 262,144; cards: "To use up to 1M, set …" | configuration vs publisher |
| Generation defaults | `temperature` 1.0, `top_p` 0.95, `do_sample` true, `eos_token_id` [2, 11] | `generation_config.json` |
| Weight dtype | `bfloat16` | configuration |
| `transformers_version` | 4.57.6 (BF16) / 5.3.0 (NVFP4) | configuration |

vLLM `v0.35.0` imports `NemotronHConfig` from transformers (`nemotron_h.py:26`) and pins `transformers >= 5.16.1, < 5.26.0` (`requirements/common.txt:11`). At transformers `v5.16.1`:

- `NemotronHConfig` passes `layers_block_type` and `mtp_layers_block_type` through `remap_legacy_layer_types` (`configuration_nemotron_h.py:168,185`), which maps `mamba` → `linear_attention` and `attention` → `full_attention` (`configuration_utils.py:92–101`).
- `hybrid_override_pattern` is a derived property (`configuration_nemotron_h.py:247–266`). vLLM reads it (`nemotron_h.py:295,597`).
- The default `time_step_limit` is `(0.0, inf)` (`configuration_nemotron_h.py:116`), The NVFP4 file stores `[0.0, {"__float__": "Infinity"}]`, which transformers `v5.16.1` decodes to `[0.0, inf]` when the file is loaded (`configuration_utils.py:59–60, 945–951, 979–996`), so it equals the BF16 file's implicit default. SGLang's own `NemotronHConfig` subclasses `PretrainedConfig` (`configs/nemotron_h.py:23, 49`).
- Three keys present in both `config.json` files are not fields of the v5.16.1 dataclass: `norm_eps`, `partial_rotary_factor` and `rope_theta`. They are carried as extra attributes. The engine attention modules apply no rotary embedding (above).

SGLang `v1.0.0` uses its own `NemotronHConfig` (`configs/nemotron_h.py:49`), which accepts `mamba`/`attention` and the transformers ≥ 5.13 aliases (source).

## Parameter accounting

Header census of all 225 BF16 shards: `560,524,603,904` elements, of which `560,524,578,816` are BF16 and `25,088` are F32 (`e_score_correction_bias`: 48 × 512 backbone + 512 MTP). The Hub API's per-dtype breakdown lists BF16 560,524,578,816 and F32 25,088. Its `total` field and the index `total_parameters` are 560,524,578,816, so they omit the 25,088 F32 router-bias elements (header vs Hub API).

| Component | Elements | Share |
| --- | ---: | ---: |
| Routed experts (48 layers × 512) | 515,396,075,520 | 91.95% |
| Mamba-2 (48 layers) | 20,238,569,472 | 3.61% |
| MTP module (all tensors) | 11,215,610,368 | 2.00% |
| Shared experts (48) | 8,053,063,680 | 1.44% |
| Attention (12 layers) | 1,660,944,384 | 0.30% |
| Latent projections (96) | 1,610,612,736 | 0.29% |
| Embedding / `lm_head` | 1,073,741,824 each | 0.19% each |
| Router weights + biases | 201,351,168 | 0.04% |
| Block norms + `norm_f` | 892,928 | <0.01% |

Derived counts:

- **Backbone without MTP:** `560,524,603,904 − 11,215,610,368 = 549,308,993,536` (the card's "550B").
- **Active per token, backbone, excluding the input embedding lookup:** routed `48 × 22 × 20,971,520 = 22,145,925,120` + Mamba 20,238,569,472 + shared 8,053,063,680 + attention 1,660,944,384 + latent 1,610,612,736 + router 201,351,168 + `lm_head` 1,073,741,824 + norms 892,928 = **`54,985,101,312`** (the card's "55B"). Including the embedding row table gives `56,058,843,136`.
- **Active per MTP draft step (excluding the shared embedding and `lm_head`):** routed `22 × 20,971,520 = 461,373,440` + shared 167,772,160 + latent 33,554,432 + gate 4,194,304 + attention 138,412,032 + `eh_proj` 134,217,728 + norms ≈ **`939.6M`**.

## Memory and performance consequences

### KV cache (derived)

Per token per attention layer: `2 (K,V) × kv_heads × head_dim × bytes`.

| Quantity | BF16 KV | FP8 KV |
| --- | ---: | ---: |
| Per attention layer, logical | `2 × 2 × 128 × 2 = 1,024` B | 512 B |
| 12 target layers, logical | **12,288 B/token** (12 KiB) | 6,144 B/token |
| MTP attention layer, logical | 1,024 B/token | 512 B/token |
| 262,144 tokens, target, logical | 3,221,225,472 B (3.00 GiB) | 1,610,612,736 B (1.50 GiB) |
| 1,048,576 tokens, target, logical | 12,884,901,888 B (12.00 GiB) | 6,442,450,944 B (6.00 GiB) |

With tensor parallelism above 2, the 2 KV heads cannot be split further. vLLM's `NemotronHAttention` sets `num_kv_heads = max(1, 2 // tp_size)` and, for `tp_size > 2`, asserts `tp_size % 2 == 0`, so each rank stores one full KV head: **6,144 B/token/rank (BF16) or 3,072 B/token/rank (FP8)** for the 12 target layers at both TP4 and TP8. Aggregate KV storage is therefore 2× the logical figure at TP4 and 4× at TP8 (source + derived).

### Mamba-2 state per request (derived)

`conv_dim = expand × hidden + 2 × n_groups × ssm_state_size = 16,384 + 2 × 8 × 128 = 18,432`.

| Quantity | Formula | Bytes |
| --- | --- | ---: |
| SSM state per layer, FP32 (config default) | `256 × 64 × 128 × 4` | 8,388,608 (8 MiB) |
| Conv state per layer, BF16 (see note) | `18,432 × (4 − 1) × 2` | 110,592 |
| Per request, 48 layers, FP32 SSM | `48 × (8,388,608 + 110,592)` | **407,961,600 (389.06 MiB)** |
| Per request, 48 layers, FP16 SSM (card flag) | `48 × (4,194,304 + 110,592)` | 206,635,008 (197.06 MiB) |
| Per rank, TP4, FP32 SSM | `48 × (64 × 64 × 128 × 4 + 4,608 × 3 × 2)` | 101,990,400 |
| Per rank, TP8, FP32 SSM | `48 × (32 × 64 × 128 × 4 + 2,304 × 3 × 2)` | 50,995,200 (48.63 MiB) |

Conv-state dtype note: vLLM's `mamba_cache_dtype` defaults to `auto`, "inferred from the model config" (`config/cache.py:310–313`), and resolves to the model dtype: `_mamba_state_dtype` computes `conv_state_dtype = get_kv_cache_torch_dtype(mamba_cache_dtype, model_dtype)` (`model_executor/layers/mamba/mamba_utils.py:95–106`), and `"auto"` returns the model dtype (`utils/torch_utils.py:441–452`). Both pinned configs declare `dtype: bfloat16`, so the conv state is BF16. SGLang's conv dtype defaults to BF16 (`SGLANG_MAMBA_CONV_DTYPE`, `environ.py:1949`). The SSM dtype resolves to FP32 in both engines: vLLM reads `mamba_ssm_cache_dtype` from the HF config (`model_executor/models/config.py:1369–1394`); SGLang falls back to FP32 because it looks for `mamba_ssm_dtype`, a key the Ultra config does not have (`configs/mamba_utils.py:47–106`).

vLLM `mamba2_state_shape` allocates the convolution state as `(conv_dim / tp, conv_kernel − 1 + num_speculative_tokens)`. With MTP `k = 5`, the per-rank conv state grows to `4,608 × 8 × 2 = 73,728` B (TP4) or `2,304 × 8 × 2 = 36,864` B (TP8) per layer (source + derived). Mamba prefix-cache checkpoints (vLLM prefix caching on hybrid models; SGLang `--mamba-radix-cache-strategy extra_buffer`) and speculative state copies add further per-request state that this report does not quantify.

### Worked example: one 262,144-token request on NVFP4, FP8 KV, FP32 SSM, MTP `k = 5`, TP4 (derived)

- Target KV: `3,072 × 262,144 = 805,306,368` B per rank.
- MTP attention KV: `256 × 262,144 = 67,108,864` B per rank (one KV head, FP8).
- Mamba-2: `48 × (2,097,152 + 73,728) = 104,202,240` B per rank.
- Total: **976,617,472 B (≈ 0.98 GB) per rank**. At 1,048,576 tokens the same request needs `3,221,225,472 + 268,435,456 + 104,202,240 = 3,593,863,168` B (≈ 3.59 GB) per rank.

Sixteen concurrent full-length 262,144-token sequences (the card's `--max-num-seqs 16`) need ≈ 15.6 GB per rank in this accounting, against ≈ 168 GB left per rank after NVFP4 weights at a 0.90 fraction of 288 GB (see [serving](serving.md#weight-residency-on-8b300)). Cache capacity is not the binding constraint for this model on B300 at the card's concurrency; per-token compute, weight traffic and communication are.

### Per-token weight traffic and compute (derived, batch 1, NVFP4 export)

Bytes read per decoded token at batch 1 (every active weight read once; router resident in BF16 as vLLM loads it on SM100-family devices):

| Component | Bytes/token |
| --- | ---: |
| 22 routed experts × 48 layers (NVFP4 + scales: 11,796,496 B per expert) | 12,457,099,776 |
| Mamba-2 `in_proj` + `out_proj` (FP8) + conv/norm/scalars (BF16) | 20,243,817,216 |
| Shared experts (FP8) + per-tensor F32 scales (192 × 4 B) | 8,053,064,448 |
| Attention (BF16) | 3,321,888,768 |
| Latent projections (BF16) | 3,221,225,472 |
| `lm_head` (BF16) | 2,147,483,648 |
| Router (BF16 resident) + biases | 402,751,488 |
| Norms | 1,785,856 |
| **Total** | **49,849,116,672 (≈ 49.85 GB)** |

At batch 1 the FP8 Mamba projections and shared experts (≈ 28.3 GB) are read more heavily than the NVFP4 routed experts actually touched (≈ 12.5 GB). Latent projections, router and one KV head are replicated on every rank in vLLM (`ReplicatedLinear`/`GateLinear`), so the per-rank share is `sharded / TP + replicated`: **15.21 GB/token at TP4 + EP4** (mean over ranks; with expert parallelism the 22 routed experts of a token fall on ranks as the router selects them, so the most-loaded rank reads more at batch 1) and **9.44 GB/token at TP8** without EP (exact: every rank reads 1/8 of each active expert). Replicated tensors are 24% of per-rank traffic at TP4 and 39% at TP8, so doubling TP from 4 to 8 lowers per-rank weight traffic by 38%, not 50%. At the 8 TB/s published B300 bandwidth these figures correspond to 1.90 ms (TP4) and 1.18 ms (TP8) of HBM read time per decode step at batch 1; they are lower bounds that exclude communication, kernel efficiency and KV reads, not latency predictions. The TP4 + EP4 figure inherits the mean-over-ranks averaging above.

Weight FLOPs per token are `2 × 54,985,101,312 ≈ 1.10 × 10^11`. Attention-score FLOPs per token are `12 layers × 64 heads × 4 × 128 × L = 393,216 × L`: `1.03 × 10^11` at L = 262,144 and `4.12 × 10^11` at L = 1,048,576. Beyond about 280K tokens of context, attention-score work per decoded token exceeds weight work (derived).

An MTP draft step reads ≈ 4.03 GB at batch 1 (22 BF16 experts 922,746,880 B + attention, shared expert, latent, gate, `eh_proj` and the shared 2.15 GB `lm_head`), 8.1% of a target step. Five draft steps add ≈ 20.1 GB per verification cycle, about 40% of one target step's weight traffic (derived; ignores kernel and batching effects).

### Context limit

`config.json` sets `max_position_embeddings: 262144`. Both cards say the context "defaults to 256k above" and give a 1M opt-in (BF16 card: "Context length defaults to 256k above. To use up to 1M, set …"; NVFP4 card: "Defaults to 256k above. To use up to 1M, set …"), and the vLLM recipe (`long_context`: "Raise the context window from the default 256K to the model's full 1M tokens") describe 1M as an opt-in override (`VLLM_ALLOW_LONG_MAX_MODEL_LEN=1` with `--max-model-len 1048576`, or `SGLANG_ALLOW_OVERWRITE_LONGER_CONTEXT_LEN=1` with `--context-length 1048576`). Both variables exist at the pinned engine commits (source). The publisher reports RULER 1M 94.7 (BF16) and 94.0 (NVFP4) (publisher benchmark). This atlas records 262,144 as the configured context and 1,048,576 as a publisher-supported override that has not been reproduced.

## Contradictions recorded

- **Context:** configured 262,144 vs cards and recipe "up to 1M" / "full 1M tokens" (resolved as an override, above).
- **BF16 vs NVFP4 `config.json`:** identical architecture fields; the NVFP4 file adds `time_step_limit: [0.0, {"__float__": "Infinity"}]` (decoded to `[0.0, inf]` by transformers `v5.16.1`, `configuration_utils.py:59–60, 945–951, 979–996`) and `quantization_config`, and records `transformers_version` 5.3.0 instead of 4.57.6. `(0.0, inf)` is the transformers `v5.16.1` default (`configuration_nemotron_h.py:116`), so the two files resolve to the same value; runtime equivalence was not tested.
- **Parameter totals:** Hub API `total` field and index `total_parameters` `560,524,578,816` vs header census `560,524,603,904`; the difference is exactly the 25,088 F32 router-bias elements, which the Hub API's per-dtype breakdown does list (F32 25,088).
- **Release date:** card "June 4, 2026" vs Hub `createdAt` 2026-06-03T14:50:04Z (BF16) and 14:54:33Z (NVFP4); the cause of the one-day difference is not established.

## What this report does not establish

- No B300 execution: no measured throughput, latency, memory peak, MTP acceptance or accuracy.
- The NVIDIA technical report linked from the card was not inspected; architectural mechanisms here come from `config.json`, headers and engine code.
- Exact activation, CUDA-graph, workspace and prefix-cache state overheads in either engine.
- Accuracy at 1,048,576 tokens on B300 with FP8 KV and FP16 or FP32 Mamba state.

[Return to model overview](README.md) · [Precision](precision.md) · [Serving](serving.md) · [Sources](sources.md)
