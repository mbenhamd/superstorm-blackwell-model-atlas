# Nemotron 3 Super 120B A12B: architecture

Scope: configuration extraction from `config.json` at the three pinned post-trained exports (BF16 `2dc98e2afe4f`, FP8 `744b1880a379`, NVFP4 `ff433f5493e2`), a safetensors header census of every shard fetched with HTTP Range requests on 2026-12-11 UTC, and source inspection of the vLLM `v0.35.0` (`4cc0dd4cb9`) and SGLang `v1.0.0` (`168f85b3a1`) model files. Calculations below are derived from those values; none is a measurement.

## Data flow

![Nemotron 3 Super combines Mamba-2 state, LatentMoE routing and eight attention blocks.](architecture-flow.svg)

`token ids → embeddings [131072, 4096] → 88 decoder blocks (each: RMSNorm → one mixer → residual add) → final norm → lm_head [131072, 4096] (untied)`

For example, the first eight blocks follow `MEMEMEM*`. Four Mamba-2 blocks update their recurrent states, three LatentMoE blocks route tokens, and block 7 adds the first attention KV entry. The full backbone has eight such attention blocks. At BF16, each token adds `8 × 2 (K, V) × 2 heads × 128 × 2 bytes = 8,192 bytes` of attention history, before allocation overhead and excluding recurrent states and MTP.

See the [publisher configuration](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16/blob/2dc98e2afe4face0e4ce40972a915c45368bd34a/config.json) for the recorded layer dimensions and attention settings.

## Mixer positions and prediction head

Each block contains exactly one mixer, selected by one character of `hybrid_override_pattern`:

| Symbol | Mixer | Count (from the 88-character pattern) | Layer indices |
| --- | --- | ---: | --- |
| `M` | Mamba-2 selective state-space mixer | 40 | `0, 2, 4, 6, 9, 11, 13, 15, 18, 20, 22, 24, 27, 29, 31, 33, 35, 38, 40, 42, 44, 46, 49, 51, 53, 55, 57, 60, 62, 64, 66, 68, 71, 73, 75, 77, 80, 82, 84, 86` |
| `E` | LatentMoE (512 routed experts, top-22, 1 shared expert) | 40 | `1, 3, 5, 8, 10, 12, 14, 17, 19, 21, 23, 26, 28, 30, 32, 34, 37, 39, 41, 43, 45, 48, 50, 52, 54, 56, 59, 61, 63, 65, 67, 70, 72, 74, 76, 79, 81, 83, 85, 87` |
| `*` | Grouped-query attention (32 query heads, 2 KV heads, `head_dim` 128) | 8 | `7, 16, 25, 36, 47, 58, 69, 78` |

Pattern (`config.json`): `MEMEMEM*EMEMEMEM*EMEMEMEM*EMEMEMEMEM*EMEMEMEMEM*EMEMEMEMEM*EMEMEMEMEM*EMEMEMEM*EMEMEMEME`. `M` and `E` strictly alternate from layer 0 (`M`) to layer 87 (`E`); each `*` is inserted between an `M` and the following `E`, so the 9 attention-free segments hold 7, 8, 8, 10, 10, 10, 10, 8 and 9 layers. The block has no separate MLP: the `E` layers are the only feed-forward capacity, and `M` / `*` layers are pure sequence mixers.

The MTP head (`num_nextn_predict_layers: 1`, `mtp_hybrid_override_pattern: "*E"`) is serialized under `mtp.*` in every export: `mtp.layers.0` is an attention block with `enorm`, `hnorm`, `eh_proj [4096, 8192]` (an 8,192-wide input, consistent with concatenating the normalized token embedding and the normalized target hidden state; layout inferred from tensor names and shapes) and `q/k/v/o`, and `mtp.layers.1` is a 512-expert LatentMoE block with `final_layernorm`. The head has no embedding or `lm_head` of its own; both engines share the target's.

## Mechanisms

**Mamba-2 (`M`).** `in_proj [18560, 4096]` produces `z` (8,192), `x` (8,192), `B` and `C` (each `n_groups × ssm_state_size = 8 × 128 = 1,024`) and `dt` (128 heads): `2·8192 + 2·1024 + 128 = 18,560`. A depthwise causal `conv1d [10240, 1, 4]` (with bias) runs over the `x‖B‖C` channels (`8192 + 2048 = 10,240`), followed by the selective scan with 128 heads of `mamba_head_dim` 64 and state size 128 (`A_log`, `D`, `dt_bias` are `[128]`), a gated RMSNorm `[8192]` and `out_proj [4096, 8192]`. Decode state per layer is the last `conv_kernel − 1 = 3` conv inputs plus one `[128, 64, 128]` SSM state; it is constant in sequence length.

**LatentMoE (`E`).** The router `gate [512, 4096]` (BF16 weight) and `e_score_correction_bias [512]` (F32) score the full 4,096-wide hidden state; vLLM's loader configures `scoring_func="sigmoid"`, grouped top-k with `n_group = topk_group = 1`, `norm_topk_prob = true` and `routed_scaling_factor = 5.0`. Routed experts do not run at width 4,096: `fc1_latent_proj [1024, 4096]` projects the token to `moe_latent_size` 1,024, each of the 22 selected experts applies `up [2688, 1024] → relu² → down [1024, 2688]` (non-gated, `mlp_hidden_act: relu2`), and `fc2_latent_proj [4096, 1024]` returns to 4,096. The shared expert runs at full width (`up [5376, 4096]`, `down [4096, 5376]`). vLLM passes the latent projections to `FusedMoE` as `routed_input_transform` / `routed_output_transform`; SGLang implements the same path in `nemotron_h.py`.

**Attention (`*`).** `q [4096, 4096]`, `k`/`v [256, 4096]`, `o [4096, 4096]`, no bias. The vLLM `NemotronHAttention` module and the bundled `modeling_nemotron_h.py` apply no rotary embedding: `rope_theta: 10000` and `partial_rotary_factor: 1.0` are present in `config.json` but the inspected implementations do not read them. Position information therefore enters only through the causal Mamba-2 recurrences and convolutions (source inspection; the card does not describe the positional scheme).

## How the parts work together

- 80 of 88 layers (`M` and `E`) carry no per-token cache. Only the 8 attention layers (plus the MTP attention layer when speculation is on) grow with sequence length, which is why per-token KV is small relative to the parameter count.
- The routed expert compute per token is `22 × (2 × 2688 × 1024)` MACs at latent width, while the router, shared expert and latent projections are dense at width 4,096. Because routed experts consume 1,024-wide inputs, an expert-parallel dispatch can carry latent activations instead of 4,096-wide ones; whether each engine dispatches before or after `fc1_latent_proj` was not inspected.
- Mamba state is constant-size per request, so short requests are dominated by Mamba state and long requests by attention KV (crossover computed below).

## Configuration extraction

| Field | Value | Source |
| --- | --- | --- |
| `architectures` / `model_type` | `NemotronHForCausalLM` / `nemotron_h` | `nemotron-3-super-CFG` |
| `hidden_size`, `num_hidden_layers`, `vocab_size` | 4,096, 88, 131,072 | CFG |
| `num_attention_heads`, `num_key_value_heads`, `head_dim` | 32, 2, 128 | CFG |
| `mamba_num_heads`, `mamba_head_dim`, `n_groups`, `ssm_state_size`, `conv_kernel`, `expand`, `chunk_size` | 128, 64, 8, 128, 4, 2, 128 | CFG |
| `mamba_ssm_cache_dtype` | `float32` | CFG |
| `n_routed_experts`, `num_experts_per_tok`, `moe_latent_size`, `moe_intermediate_size` | 512, 22, 1,024, 2,688 | CFG |
| `n_shared_experts`, `moe_shared_expert_intermediate_size` | 1, 5,376 | CFG |
| `mlp_hidden_act`, `routed_scaling_factor`, `norm_topk_prob`, `n_group`, `topk_group` | `relu2`, 5.0, true, 1, 1 | CFG |
| `num_nextn_predict_layers`, `mtp_hybrid_override_pattern` | 1, `"*E"` | CFG |
| `max_position_embeddings` | 262,144 (post-trained); 1,048,576 (Base-BF16) | CFG, `nemotron-3-super-BASE-CFG` |
| `rope_theta`, `partial_rotary_factor`, `sliding_window` | 10000, 1.0 (unused by inspected code), null | CFG, `nemotron-3-super-VLLM-MODEL` |
| `tie_word_embeddings`, `dtype`, `transformers_version` | false, `bfloat16`, `4.57.6` | CFG |
| `auto_map` | `configuration_nemotron_h.NemotronHConfig`, `modeling_nemotron_h.NemotronHForCausalLM` | CFG |
| `generation_config.json` | `temperature 1.0`, `top_p 0.95`, `eos_token_id [2, 11]` | `nemotron-3-super-GENCFG` |

The FP8 and NVFP4 `config.json` files carry the same architecture fields; they differ from BF16 only by the `quantization_config` block (`nemotron-3-super-FP8-CFG`, `nemotron-3-super-NVFP4-CFG`). The Base-BF16 `config.json` differs from the post-trained BF16 file only in `max_position_embeddings` (1,048,576) and `transformers_version` (4.57.1).

**Custom code.** Each post-trained repository ships `configuration_nemotron_h.py` (19,822 B, SHA-256 `0fc818c1…`), `modeling_nemotron_h.py` (82,338 B, `e1cb5fc0…`) and `super_v3_reasoning_parser.py` (BF16/FP8: 1,878 B, `4e83f124…`; NVFP4: 1,909 B, `f7fc71d1…`, which adds `or not final_content.strip()` to the empty-content check). Both engines register native implementations for `NemotronHForCausalLM` (vLLM `v0.35.0` registry entry `nemotron_h`; SGLang `v1.0.0` `models/nemotron_h.py` `EntryClass`), so the repository's modeling file is not the inference path in either engine. vLLM `v0.35.0` pins `transformers >= 5.16.1, < 5.26.0` (`nemotron-3-super-VLLM-REQS`); Transformers `v5.16.1` ships a native `NemotronHConfig`. In Transformers `v5.16.1` `AutoConfig.from_pretrained` (`models/auto/configuration_auto.py`, lines 389–409), a repository with `auto_map.AutoConfig` and `trust_remote_code=True` is parsed by the repository's `configuration_nemotron_h.py` rather than the native class, because the native class lives in the `transformers.` namespace. Every official command passes `--trust-remote-code`. vLLM `v0.35.0` defines no NemotronH config class in `transformers_utils/configs`, so it uses the object `AutoConfig` returns; its model reads `config.hybrid_override_pattern` and `config.mtp_hybrid_override_pattern` (`nemotron_h.py` lines 295, 597, 603, 620; `nemotron_h_mtp.py` line 258), which the repository class sets as attributes and the native class exposes as properties (Transformers `configuration_nemotron_h.py` lines 247–258). SGLang `v1.0.0` `HfModelConfigParser.parse` first calls `AutoConfig.from_pretrained(trust_remote_code=…)` (`hf_transformers/config.py` lines 215–233), which executes the repository class, then, because `nemotron_h` is a key of `_CONFIG_REGISTRY` (`hf_transformers/common.py` lines 119–121, 165), reloads `config.json` with SGLang's own `NemotronHConfig` (`config.py` lines 294–307). Whether the repository file (written for Transformers 4.57) loads under Transformers 5.16–5.25 was not executed. The MTPv2 repository ships its own `configuration_nemotron_h.py` (13,669 B, `2b3ce37a…`), which is also executed when MTPv2 is loaded as the draft with `--trust-remote-code`.

## Parameter accounting (safetensors headers)

| Component (BF16 export) | Parameters |
| --- | ---: |
| Routed experts, backbone (40 layers × 512 experts × 5,505,024) | 112,742,891,520 |
| Mamba-2 `in_proj` / `out_proj` / other (conv, A, D, dt, norm) | 3,040,870,400 / 1,342,177,280 / 2,391,040 |
| Shared experts / latent projections / routers | 1,761,607,680 / 335,544,320 / 83,906,560 |
| Attention q/k/v/o (8 layers) | 285,212,672 |
| Embeddings / `lm_head` | 536,870,912 / 536,870,912 |
| Norms (M 163,840; E 163,840; `*` 32,768; final 4,096) | 364,544 |
| Backbone total (excluding MTP) | **120,668,707,840** |
| MTP head (routed experts 2,818,572,288 + other 123,752,960) | 2,942,325,248 |
| **Serialized total** (123,611,012,096 BF16 + 20,992 F32 router biases) | **123,611,033,088** |

Active parameters per token (derived; the card states "12B active" without defining the convention): routed `40 × 22 × 5,505,024 = 4,844,421,120`; adding the non-routed backbone parameters other than embeddings and `lm_head` (`6,852,074,496`) gives `11,696,495,616`; adding `lm_head` (`536,870,912`) gives `12,233,366,528`; also counting the full embedding table gives `12,770,237,440`. The card's "12B" is consistent with the first two conventions after rounding, not with the embedding-inclusive count. MTP activates a further 244,863,488 per draft step (`22 × 5,505,024` routed + 123,752,960 non-routed).

## Memory and performance consequences

**Weights (header census, tensor data bytes; GB = 10⁹ B, GiB = 2³⁰ B).**

| Export | Target backbone (no MTP) | Built-in MTP | Total tensor data | Shard files |
| --- | ---: | ---: | ---: | ---: |
| BF16 | 241,337,456,640 B (241.34 GB / 224.76 GiB) | 5,884,651,520 B | 247,222,108,160 B | 50 files, 247,227,650,480 B (230.25 GiB) |
| FP8 | 122,450,238,784 B (122.45 GB / 114.04 GiB) | 5,884,651,528 B | 128,334,890,312 B | 26 files, 128,350,001,680 B (119.54 GiB) |
| NVFP4 | 74,412,678,304 B (74.41 GB / 69.30 GiB) | 5,884,651,520 B | 80,297,329,824 B | 17 files, 80,317,948,856 B (74.80 GiB) |

vLLM's target loader maps `mtp.*` to `None` (the MTP head is skipped unless speculative decoding instantiates `NemotronHMTP`); SGLang's `load_weights(is_mtp=False)` also skips it. Relative to 288 GB nominal per B300 GPU, a TP1 replica holds 25.8–27.9% (NVFP4, without/with the MTP head) or 42.5–44.6% (FP8) of HBM in weights; BF16 at TP1 would hold 83.8–85.8%, which is why the publisher's B300 note uses TP2 for BF16.

**Attention KV per token.** `bytes/token = layers × 2 (K and V) × num_kv_heads × head_dim × bytes_per_element`.

- BF16 KV: `8 × 2 × 2 × 128 × 2 = 8,192 B` (8 KiB) per token; FP8 KV: `4,096 B` per token.
- MTP attention layer when speculation is enabled: `+1,024 B` (BF16) or `+512 B` (FP8) per token.
- At 262,144 tokens: 2 GiB (BF16) or 1 GiB (FP8). At 1,048,576 tokens: 8 GiB or 4 GiB. These are whole-model totals before tensor-parallel sharding; at TP ≤ 2 they divide by TP, at TP > 2 the 2 KV heads are replicated (vLLM `num_kv_heads = max(1, 2 // tp)`), so each rank holds `1/2` of the total.

**Mamba state per request (independent of length).** `conv = (expand·hidden + 2·n_groups·state) × (conv_kernel − 1) × bytes = 10,240 × 3 × 2 B = 61,440 B` per layer (BF16 conv state); `ssm = mamba_num_heads × mamba_head_dim × ssm_state_size × bytes = 128 × 64 × 128 × 4 B = 4,194,304 B` per layer at `float32` (2,097,152 B at `float16`).

- `float32` SSM: `40 × (4,194,304 + 61,440) = 170,229,760 B` (162.35 MiB) per request.
- `float16` SSM: `40 × (2,097,152 + 61,440) = 86,343,680 B` (82.34 MiB) per request.
- Both shard by TP (heads `128/TP`, conv channels `10,240/TP`; `n_groups = 8` divides every TP up to 8). Speculative decoding enlarges the conv state to `conv_kernel − 1 + k` columns in vLLM (`mamba2_state_shape(..., num_spec)`), e.g. `+61,440 B` per layer at `k = 3`.
- KV and Mamba state are equal at `170,229,760 / 4,096 = 41,560` tokens (FP8 KV, `float32` SSM). Below that length, the fixed Mamba state is the larger per-request cost.

**Prefix-caching block size (vLLM).** With prefix caching on (vLLM default), `MambaModelConfig` sets `mamba_block_size = block_size`, and `Platform._align_hybrid_block_size` raises the attention block so that one attention page covers one Mamba page: `block_size ≥ align × ceil(mamba_page / (align × attn_page_per_token))`. At TP1, FP8 KV and `float32` SSM: `4,255,744 / 512 = 8,312` tokens, rounded up to the kernel alignment (8,320 for 16- or 64-token alignment). With `float16` SSM: ≈ 4,216 tokens; with BF16 KV and `float32` SSM: ≈ 4,156 tokens. At the default `--prefix-match-unit` (unset: `hash_block_size` is the GCD of the group block sizes, `kv_cache_utils.py` lines 930–950) and `prefix_cache_retention_interval: 0`, hits are block-granular and Mamba checkpoints are kept at the prompt tail and the latest replay boundary (`config/cache.py` lines 289–295, 318–322). Shared-prefix junction checkpoints require `--enable-mamba-shared-prefix-checkpoint` together with a `--prefix-match-unit` smaller than the Mamba block; setting `--prefix-match-unit` to a divisor of the block size enables sub-block hits for aligned Mamba states (`partial_hash_hits_enabled`, lines 824–856; `config/cache.py` lines 204–218). Derived from source and not executed; the logged value at startup is the authority.

**Worked example (upper bound, NVFP4, TP1, one B300).** With the cards' `--gpu-memory-utilization 0.9` (vLLM `v0.35.0` default when the flag is unset: `1.0` with the extensible KV cache, `0.92` otherwise, `config/cache.py` lines 186, 230–231, 493–499; which mode applies to this hybrid model was not traced): `0.9 × 288 GB = 259.2 GB`; minus 74.41 GB target weights leaves ≈ 184.8 GB before activations, CUDA graphs and allocator overhead (unmeasured). A 262,144-token request needs `1.074 GB` FP8 KV + `0.170 GB` `float32` Mamba state = `1.244 GB`, so at most ≈ 148 such requests fit; at 8,192 tokens each request needs `0.034 + 0.170 = 0.204 GB`. The same arithmetic for FP8 TP1 leaves ≈ 136.8 GB (≤ 109 full-length requests). These are capacity ceilings, not throughput predictions.

**Decode bytes per step (bandwidth floor, batch 1).** Weight bytes read for one token ≈ non-routed weight bytes including `lm_head` and excluding the embedding table (the embedding gather reads one row) + `40 × 22 ×` per-expert bytes: BF16 ≈ 24.47 GB, FP8 ≈ 13.48 GB, NVFP4 ≈ 12.65 GB. NVFP4 reads only ≈ 6% fewer bytes than FP8 at batch 1 because its non-routed Mamba projections are partly BF16 (9.92 GB vs 8.63 GB for FP8 non-routed bytes including the 1.07 GB `lm_head`; see [precision](precision.md)); its advantage grows with batch size, where routed experts (63.42 GB NVFP4 vs 112.74 GB FP8) dominate. At the 8 TB/s per-GPU reference bandwidth the FP8 and NVFP4 figures correspond to ≈ 1.69 ms and ≈ 1.58 ms per decode step at TP1 as a lower bound (derived; excludes KV/state reads, activations and kernel efficiency).

## What this report does not establish

- No weight load, kernel dispatch, accuracy, latency or throughput result on B300.
- Whether contexts above 262,144 tokens (the `config.json` limit, overridable with `VLLM_ALLOW_LONG_MAX_MODEL_LEN=1` or `SGLANG_ALLOW_OVERWRITE_LONGER_CONTEXT_LEN=1`) keep the quality the card reports (RULER @ 1M 91.75 for BF16, publisher claim).
- The exact vLLM block size, Mamba cache slot count and CUDA-graph memory chosen at startup.
- Whether the absent positional encoding in attention layers interacts with any engine-side context-parallel or sliding-window feature; the inspected configuration sets `sliding_window: null`.
- Router behaviour under load (expert-load skew), which determines how much of the 112.74 GB FP8 / 63.42 GB NVFP4 routed weight volume is read per batched decode step.
