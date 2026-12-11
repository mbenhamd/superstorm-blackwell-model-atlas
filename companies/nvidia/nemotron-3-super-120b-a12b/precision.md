# Nemotron 3 Super 120B A12B: precision and variants

**Verified 2026-12-11 UTC** from `config.json`, `hf_quant_config.json`, `model.safetensors.index.json` and the safetensors header of every shard (HTTP Range requests on `/resolve/<sha>/`; 50 + 26 + 17 + 1 files, every file satisfying `8 + header_length + tensor_bytes = file_size`). Tensor values were not read; no checkpoint was loaded on B300.

All three post-trained exports are NVIDIA publications of the same model. The FP8 and NVFP4 repositories name ModelOpt as `producer`. Their `config.json` files equal the BF16 file once `quantization_config` is removed; `tokenizer.json` (LFS `623c3456…`), `tokenizer_config.json` and `chat_template.jinja` (SHA-256 `575fb74f…`) have the same object IDs in all three repositories; and after removing `weight_scale`, `weight_scale_2`, `input_scale`, `k_scale` and `v_scale` tensors, the FP8 and NVFP4 headers contain exactly the 42,683 tensor names of the BF16 export. The cards do not describe the quantization procedure (calibration data, post-training quantization or quantization-aware training).

## Tensor-level precision breakdown

### BF16 (`nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16@2dc98e2afe4f`)

42,683 tensors in 50 shards; tensor data 247,222,108,160 B (equal to the index `total_size`). Every tensor is BF16 except the 41 `e_score_correction_bias [512]` router biases (40 backbone + 1 MTP), which are F32 (20,992 values, 83,968 B). The index `total_parameters` (123,611,012,096) and the Hub API `safetensors.total` count only the BF16 elements; the header total including F32 is 123,611,033,088.

### FP8 (`nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8@744b1880a379`)

`hf_quant_config.json`: producer ModelOpt `0.41.0`, `quant_algo: FP8`, `kv_cache_quant_algo: FP8`, 130 `exclude_modules`. `config.json` repeats this as `quantization_config` (`quant_method: modelopt`, `config_groups.group_0` static 8-bit float weights and input activations on `Linear`, the same 130-entry `ignore` list, `kv_cache_scheme` static 8-bit float).

| Module class (backbone) | Storage | Modules | Weight bytes | Scales |
| --- | --- | ---: | ---: | --- |
| Routed experts `up` / `down` | `F8_E4M3` | 20,480 / 20,480 | 56,371,445,760 each | per-tensor F32 `weight_scale` + static `input_scale` |
| Mamba-2 `in_proj` / `out_proj` | `F8_E4M3` | 40 / 40 | 3,040,870,400 / 1,342,177,280 | per-tensor F32 |
| Shared expert `up` / `down` | `F8_E4M3` | 40 / 40 | 880,803,840 each | per-tensor F32 |
| Latent `fc1` / `fc2` projections | BF16 | 40 / 40 | 335,544,320 each | none (excluded) |
| Attention `q` / `k` / `v` / `o` | BF16 | 8 each | 268,435,456 / 16,777,216 / 16,777,216 / 268,435,456 | `k_scale`, `v_scale` F32 scalars for the FP8 KV cache |
| Router `gate` | BF16 (+ F32 bias) | 40 | 167,854,080 | none |
| `conv1d`, `A_log`, `D`, `dt_bias`, norms, embeddings, `lm_head` | BF16 | — | 2,152,994,816 | none |
| MTP head (`mtp.*`, 1,039 weight modules) | BF16 (+ F32 bias) | — | 5,884,651,520 | `k_scale`/`v_scale` for `mtp.layers.0` |

Totals: 124,941 tensors in 26 shards; tensor data 128,334,890,312 B (index `total_size`); weights 118,887,546,880 B `F8_E4M3` + 9,446,930,432 B BF16 + 83,968 B F32; scales 329,032 B (164,480 `input_scale` + 164,480 `weight_scale` + 36 `k_scale` + 36 `v_scale`, all F32 scalars). The exclude list consists of the 40 `conv1d` modules, the 80 latent projections, one wildcard per attention layer (`backbone.layers.7.*`, `16*`, `25*`, `36*`, `47*`, `58*`, `69*`, `78*`), `lm_head` and `mtp*`. Every `F8_E4M3` linear is per-tensor static W8A8; there are no block or channel scales.

### NVFP4 (`nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4@ff433f5493e2`)

`hf_quant_config.json`: producer ModelOpt `0.43.0.dev63+g449e700f9`, `quant_algo: MIXED_PRECISION`, `kv_cache_quant_algo: FP8`, and a `quantized_layers` map with 41,100 entries (identical in `config.json` `quantization_config`, which also carries two `config_groups` and an empty `ignore` list). Entries: 40,961 `{"quant_algo": "NVFP4", "group_size": 16}` and 139 `{"quant_algo": "FP8"}`. In `config.json`, `config_groups.group_1` declares 4-bit float weights and input activations with `group_size` 16 and `dynamic: false` for the 40,961 NVFP4 targets, and `group_0` declares static 8-bit float weights and input activations for the 139 FP8 targets. Modules absent from the map are unquantized BF16. The checkpoint is therefore not uniform NVFP4: NVFP4 covers the routed experts plus one shared-expert projection, while FP8 and BF16 are chosen per layer for the dense projections.

| Module class (backbone) | NVFP4 | FP8 (per-tensor) | BF16 | Bytes (weights + scales) |
| --- | --- | --- | --- | ---: |
| Routed experts `up` (20,480) | all: U8 `[2688, 512]` + F8 block scales `[2688, 64]` | — | — | 31,709,102,080 |
| Routed experts `down` (20,480) | all: U8 `[1024, 1344]` + F8 block scales `[1024, 168]` | — | — | 31,709,102,080 |
| Mamba-2 `in_proj` (40) | — | 28 | 12: layers 22, 24, 33, 35, 38, 42, 44, 46, 64, 75, 77, 80 | 3,953,131,744 |
| Mamba-2 `out_proj` (40) | — | 29 | 11: layers 6, 15, 20, 22, 24, 27, 29, 31, 33, 35, 46 | 1,711,276,264 |
| Shared expert `up` (40) | — | 39 | 1: layer 41 | 902,824,248 |
| Shared expert `down` (40) | 1: layer 1 (U8 `[4096, 2688]` + scales `[4096, 336]`) | 37 | 2: layers 8, 76 | 915,210,544 |
| Latent `fc1` (40) / `fc2` (40) | — | 3 (layers 1, 3, 5) / 1 (layer 3) | 37 / 39 | 322,961,432 / 331,350,024 |
| Attention `o_proj` (8) | — | 2 (layers 69, 78) | 6 | 234,881,040 |
| Attention `q`/`k`/`v` (with KV scales), router (with F32 bias), `conv1d`, `A_log`/`D`/`dt_bias`, norms, embeddings, `lm_head` | — | — | all | 2,622,838,848 |
| MTP head (`mtp.*`) | — | — | all | 5,884,651,520 |

Each NVFP4 weight stores two FP4 (E2M1) values per `U8` byte (vLLM `modelopt.py` documents the ModelOpt NVFP4 layout as "two e2m1 values per byte"), one `F8_E4M3` scale per 16 values along the input dimension (`[2688, 512]` bytes = 1,024 values per row, `[2688, 64]` scales = 1,024 / 16), one F32 `weight_scale_2` per tensor and one static F32 `input_scale` per tensor. Storage per routed expert is 3,096,592 B against 5,505,040 B in FP8: `3,096,592 × 8 / 5,505,024 = 4.50` bits per weight including block scales.

Totals: 165,860 tensors in 17 shards; tensor data 80,297,329,824 B (index `total_size`). Weights: 56,382,455,808 B `U8` (112,764,911,616 FP4 values) + 12,041,107,456 B BF16 + 4,825,546,752 B `F8_E4M3` + 83,968 B F32. Scales: 7,047,806,976 B `F8_E4M3` block scales + 163,844 B `weight_scale_2` + 164,400 B `input_scale` + 556 B FP8 `weight_scale` + 32 B `k_scale` + 32 B `v_scale`. Logical parameters (FP4 values counted once) = 123,611,033,088, identical to BF16.

FP8 KV-cache scales exist only for the 8 backbone attention layers; unlike the FP8 export, `mtp.layers.0` has no `k_scale` / `v_scale`. How vLLM or SGLang scale the FP8 KV cache of that draft layer when no scale is present was not traced in source, and its numerical effect was not measured.

### Separate MTPv2 head (`nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2@c929f8a55d05`)

One `model.safetensors` (5,884,780,728 B; 129,200 B header; 5,884,651,520 B tensor data) with 1,040 tensors whose names, shapes and dtypes equal the BF16 export's `mtp.*` tensors: BF16 except one F32 `e_score_correction_bias [512]`. Its `config.json` is byte-identical to the BF16 target's (SHA-256 `699f34f0…`), carries no `quantization_config`, and its `auto_map` references a `modeling_nemotron_h.py` that the repository does not contain. The card states "Number of MTP Head Parameters: 3B" (header count 2,942,325,248) and lists the BF16, FP8 and NVFP4 targets as compatible.

## Contradictions and convention differences

- **Training precision vs export precision.** The cards state that "the majority of linear layers use NVFP4 for weights, activations, and gradients, while select layers (including latent projections, MTP layers, QKV/attention projections, and embeddings) are maintained in BF16 or MXFP8 for training stability." That sentence describes pre-training. No published export contains MXFP8 tensors; the NVFP4 export keeps latent projections, MTP, QKV and embeddings in BF16 or per-tensor FP8.
- **Parameter-count conventions.** NVFP4: the Hub API lists `U8: 112,764,911,616` (FP4 values, i.e. twice the byte count) yet a `total` of 67,228,556,288, which equals the index `total_parameters` and counts `U8` bytes, BF16 and FP8 weights but not block scales or F32. FP8: the Hub API total 123,611,012,096 excludes F32. MTPv2: the index `total_size` (5,884,780,728) equals the file size including the header instead of the tensor-data size (5,884,651,520).
- **Benchmark tables.** The FP8 and NVFP4 cards compare BF16/FP8/NVFP4 (e.g. MMLU-Pro 83.73/83.63/83.33, IFBench 72.58/72.32/73.30) while the BF16 card lists BF16 IFBench as 72.56 and MMLU-ProX 79.36 (BF16 column of the FP8/NVFP4 cards: 79.35); the long-context rows use different suites (BF16 card: RULER @ 256k 96.30; FP8/NVFP4 cards: RULER-500 @ 256k 96.60). These are publisher claims at the pinned revisions; none was reproduced.
- **Reasoning-parser plugin.** The NVFP4 `super_v3_reasoning_parser.py` differs from the BF16/FP8 copy (it treats whitespace-only final content as empty).

## Kernel and parallelism constraints

- **vLLM `v0.35.0`.** FP8 resolves to `ModelOptFp8Config` (`quant_algo: FP8`); its ignore list is translated with the model's `hf_to_vllm_mapper` (`backbone → model`, q/k/v stacked into `qkv_proj`). Routed experts use `ModelOptFp8MoEMethod`; the KV cache uses `ModelOptKVCacheMethod` with the checkpoint `k_scale`/`v_scale`. NVFP4 resolves to `ModelOptMixedPrecisionConfig` (`modelopt_mixed`), which looks up each prefix in `quantized_layers` (after the same name mapping) and dispatches to FP8, NVFP4, W4A16-NVFP4 or MXFP8 methods; unlisted layers get `UnquantizedLinearMethod`. Which NVFP4 GEMM / grouped-GEMM backend vLLM selects on SM103 (compute capability 10.3) was not executed.
- **SGLang `v1.0.0`.** `ModelConfig._parse_modelopt_quant_config` maps `quant_algo: FP8` to `modelopt_fp8` and a `MIXED_PRECISION` map containing NVFP4 entries to `modelopt_mixed`. In registry order (`layers/quantization/__init__.py` lines 65–94), methods without their own override return `None` (`base_config.py` lines 211–219), the shared ModelOpt override used by `modelopt`, `modelopt_fp8` and `modelopt_fp4` returns `None` for a parsed `quant_method` of `modelopt_mixed` (`base_config.py` lines 223–253), and `ModelOptMixedPrecisionConfig.override_quantization_method` returns `modelopt_mixed` (`modelopt_quant.py` lines 845–850); the loop then sets `quantization = "modelopt_mixed"` (`configs/model_config.py` lines 2286–2296). The card's `--quantization modelopt_fp4` therefore resolves to `modelopt_mixed` (source inspection; not executed; the startup log is the authority). The `nemotron_h_nvfp4_layout.py` phase layout is opt-in (`SGLANG_OPT_SM120_NVFP4_PHASE_LAYOUT`, default `False`, `environ.py` line 1421) and imports `sm120_nvfp4_moe` kernels. The prefill-overlap path (`nemotron_h.py` line 373) and `supports_hybrid_prefill_graph` (lines 852–853) require `is_sm120()`, which is `torch.cuda.get_device_capability() == (12, 0)` (`utils/device.py` lines 355–358), so both are disabled on B300 (SM103) by source.
- **Tensor parallelism.** 32 query heads, 128 Mamba heads, `n_groups` 8, the 1,024-wide latent and the expert intermediate 2,688 divide every TP up to 8 (`2688 / 8 = 336 = 21 × 16`, so NVFP4 group-16 blocks stay whole along the sharded input dimension of `down`). The 2 KV heads shard only up to TP2; TP4 and TP8 replicate them.
- **Expert parallelism.** 512 experts divide EP 2, 4 and 8 (256, 128, 64 per rank).
- **Mamba SSM state dtype.** `config.json` sets `mamba_ssm_cache_dtype: float32`; vLLM's `NemotronHForCausalLMConfig` resolves `auto` to that value and documents that "only `float32` is known to have no accuracy issues by default". The NVFP4 card's vLLM commands set `float16` (BF16/FP8 vLLM commands: `float32`); the TRT-LLM recipes in all three cards set `float16`, the FP8 and NVFP4 ones with stochastic rounding (`mamba_ssm_philox_rounds: 5`). In vLLM `v0.35.0`, stochastic rounding requires `--mamba-ssm-cache-dtype float16` and, with the Triton backend, `is_device_capability_family(100)`, which accepts any compute capability 10.x (`platforms/interface.py` lines 599–610), so SM103 qualifies although the error text says "compute capability 10.0". In SGLang `v1.0.0`, `--enable-mamba-cache-stochastic-rounding` requires `--mamba-ssm-dtype float16` and, with the Triton backend, an `is_sm100` platform check (`runtime_context.py` line 1852 → `utils/device.py` lines 318–322: compute-capability major 10 with CUDA ≥ 12.8), so SM103 qualifies (source inspection; not executed).

[Return to the model overview](README.md)
