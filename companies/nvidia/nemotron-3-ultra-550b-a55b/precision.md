# Nemotron 3 Ultra 550B A55B: precision and variants

**Checked 2026-12-11 UTC.** Every safetensors header of both NVIDIA repositories was read with HTTP Range requests (225 BF16 shards, 113 NVFP4 shards). In every shard, `8 + header length + tensor data` equals the Git LFS size in the pinned tree. Quantization metadata comes from the pinned NVFP4 `config.json` (`quantization_config`) and `hf_quant_config.json`. Engine behaviour comes from source inspection at vLLM `v0.35.0` (`4cc0dd4cb9`) and SGLang `v1.0.0` (`168f85b3a1`); nothing was loaded on B300.

## Variants

| Key | Repository @ revision | Stored precision | Serialized safetensors | Status |
| --- | --- | --- | ---: | --- |
| `bf16` (catalog base) | `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16@77df655d5e9f` | BF16, F32 router bias | 1,121,055,890,600 B in 225 files (1.121 TB; 1,044.06 GiB) | Publisher checkpoint; headers, config and tree verified |
| `nvfp4` (primary B300 target) | `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4@02462641f13d` | ModelOpt `MIXED_PRECISION`: NVFP4 W4A4 routed experts, FP8 W8A8 Mamba projections and shared experts, BF16 remainder, FP8 KV scales | 352,308,689,576 B in 113 files (352.3 GB; 328.11 GiB) | Publisher post-training quantized export; headers, quant maps and tree verified |
| FP8 (NVIDIA) | `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8` | — | — | **No public repository:** the Hub API returned HTTP 401 on 2026-12-11 (private, gated or absent) |

Ratio NVFP4 / BF16 tensor data: `352,284,061,280 / 1,121,049,257,984 = 0.3142` (derived).

## Tensor-level precision breakdown (NVFP4 export)

Header census, 198,887 tensors, 352,284,061,280 B of tensor data (24,628,296 B of JSON headers make up the rest of the 352,308,689,576 file bytes).

| Parameter group | Tensor count | Stored dtype / block layout | Activation / runtime contract | Tensor bytes |
| --- | ---: | --- | --- | ---: |
| Routed expert `up_proj` (48 layers × 512) | 98,304 (24,576 each of `weight`, `weight_scale`, `weight_scale_2`, `input_scale`) | `weight` U8 `(5120, 1024)` = two FP4 E2M1 values per byte (logical `5120 × 2048`); `weight_scale` F8_E4M3 `(5120, 128)` = one scale per 16 input elements; `weight_scale_2` F32 scalar (global) | NVFP4 W4A4: `config_groups.group_1` declares 4-bit float weights and input activations, `group_size` 16, `dynamic: false`; `input_scale` is one stored F32 scalar per expert projection. How the engine kernels derive per-16 activation block scales from it was not inspected | 144,955,342,848 |
| Routed expert `down_proj` (48 × 512) | 98,304 | U8 `(2048, 2560)` (logical `2048 × 5120`); F8_E4M3 `(2048, 320)`; F32 scalars | NVFP4 W4A4, group 16, static | 144,955,342,848 |
| Mamba-2 `in_proj` (48) | 144 (`weight`, `weight_scale`, `input_scale`) | F8_E4M3 `(35072, 8192)`, per-tensor F32 weight scale | FP8 W8A8, static per-tensor activation scale | 13,790,871,936 |
| Mamba-2 `out_proj` (48) | 144 | F8_E4M3 `(8192, 16384)`, per-tensor scale | FP8 W8A8 static | 6,442,451,328 |
| Shared expert `up_proj`/`down_proj` (48 each) | 288 | F8_E4M3 `(10240, 8192)` / `(8192, 10240)`, per-tensor scales | FP8 W8A8 static | 8,053,064,448 |
| Mamba-2 `conv1d` weight/bias, `A_log`, `D`, `dt_bias`, gated `norm` | 288 | BF16 | Excluded from quantization (`conv1d` in `ignore`; scan parameters unlisted) | 10,493,952 |
| Latent `fc1_latent_proj`/`fc2_latent_proj` (48 each) | 96 | BF16 `(2048, 8192)` / `(8192, 2048)` | Excluded (`ignore`) | 3,221,225,472 |
| Router `gate.weight` + `e_score_correction_bias` (48 each) | 96 | **F32** `(512, 8192)` + F32 `(512,)` | Excluded (`ignore`); F32 on disk, BF16 in the BF16 repository | 805,404,672 |
| Attention `q_proj`/`o_proj` (12 each) | 24 | BF16 `(8192, 8192)` | Excluded (`ignore`) | 3,221,225,472 |
| Attention `k_proj`/`v_proj` (12 each) + `k_scale`/`v_scale` | 48 | BF16 `(256, 8192)` + F32 `(1,)` | Weights excluded; `k_scale`/`v_scale` are static per-tensor FP8 KV-cache scales (`kv_cache_quant_algo: FP8`) | 100,663,392 |
| `backbone.embeddings`, `lm_head` | 2 | BF16 `(131072, 8192)` each | Excluded (`ignore`) | 4,294,967,296 |
| Block norms (108) + `norm_f` | 109 | BF16 `(8192,)` | — | 1,785,856 |
| MTP module (`mtp.*`) | 1,040 | **All BF16** (512 experts `up` `(5120, 2048)` + `down` `(2048, 5120)`, `eh_proj` `(8192, 16384)`, attention, shared expert, latent, gate), F32 router bias | Excluded (`mtp*` in `ignore`); loaded as an unquantized draft | 22,431,221,760 |

By stored dtype: U8 257,698,037,760 B; F8_E4M3 60,498,640,896 B (28,286,386,176 FP8 weights + 32,212,254,720 NVFP4 block scales); BF16 33,281,581,056 B; F32 805,801,568 B.

Derived storage density of a routed expert: `(5,242,880 + 655,360 + 8) × 2` B per 20,971,520 weights = **4.50 bits per weight** (4-bit E2M1 plus one 8-bit scale per 16 weights, plus two F32 scalars per matrix).

### Quantization metadata

- `quant_method: modelopt`, `quant_algo: MIXED_PRECISION`, producer `modelopt 1.0.0` (both files).
- `config_groups.group_0`: FP8 (8-bit float, static weights and inputs), **192 targets** = 48 `in_proj` + 48 `out_proj` + 48 shared `up_proj` + 48 shared `down_proj`.
- `config_groups.group_1`: FP4 (4-bit float, `group_size` 16, static weights and inputs), **49,152 targets** = 24,576 `up_proj` + 24,576 `down_proj` routed experts in the backbone.
- `quantized_layers`: 49,344 entries (`NVFP4` 49,152, `FP8` 192); identical between `config.json` and `hf_quant_config.json`. These two maps are why the NVFP4 `config.json` is 6,943,049 B and `hf_quant_config.json` is 7,395,603 B.
- `ignore` / `exclude_modules`: 243 entries: `backbone.embeddings` 1, `conv1d` 48, `fc1_latent_proj` 48, `fc2_latent_proj` 48, `gate` 48, `q_proj`/`k_proj`/`v_proj`/`o_proj` 12 each, `lm_head` 1, `mtp*` 1.
- `kv_cache_scheme`: `{dynamic: false, num_bits: 8, type: float}`; `hf_quant_config.json` `kv_cache_quant_algo: FP8`.

### Per-shard `model-000NN-of-00113.json` files

The NVFP4 repository contains 113 extra JSON files (20,772,586 B in total), one per shard. Each is a partial safetensors index, `{metadata.total_size, weight_map}`, that lists only the tensors stored in the matching shard. The union of their `weight_map`s equals the global `model.safetensors.index.json` map exactly (198,887 tensors, no duplicate, every entry pointing at its own shard), and their `total_size` values sum to 352,284,061,280 B, the global index `total_size`. They carry no tensor or quantization information beyond the global `model.safetensors.index.json` (19,967,455 B, Git LFS object `41951cc6…`) (derived from the census). Whether any engine loader reads them was not traced.

### Parameter counting conventions

The Hub API reports `560,524,603,928` parameters for the NVFP4 repository (`U8` 515,396,075,520, `F8_E4M3` 28,286,386,176, `BF16` 16,640,790,528, `F32` 201,351,704). This count doubles U8 bytes (two FP4 values per byte) and excludes the 32,212,254,720 NVFP4 block scales and 98,688 F32 quantization scalars. It equals the BF16 header element count (560,524,603,904) plus the 24 F32 `k_scale`/`v_scale` scalars (derived). For the BF16 repository, the Hub API's per-dtype breakdown lists BF16 560,524,578,816 and F32 25,088; its `total` field and the index `total_parameters` are 560,524,578,816, so they omit the 25,088 F32 router-bias elements. Hub parameter metadata is per repository, not a property of the shard bytes: the byte-identical RedHatAI and unsloth NVFP4 mirrors report totals of 302,826,566,168 (U8 257,698,037,760, not doubled) and 335,038,821,080 (F8_E4M3 60,498,640,896, block scales included; F32 201,351,896). The header census is the reference count.

## Precision contract vs card prose

The card's model-design paragraph states that "The majority of linear layers use NVFP4 for weights, activations, and gradients, while select layers (including latent projections, MTP layers, QKV/attention projections, and embeddings) are maintained in BF16 or MXFP8 for training stability." This describes the NVFP4 *pre-training* recipe. The released checkpoints differ from it:

- The BF16 repository stores every weight in BF16 (router bias F32).
- The NVFP4 repository is a ModelOpt post-training export that uses **NVFP4 only for routed experts**, **per-tensor FP8 (not MXFP8)** for Mamba projections and shared experts, and BF16 for latent projections, attention, embeddings, `lm_head` and MTP. No MXFP8 (E8M0 block-32) tensor exists in either export (header census).
- The NVFP4 card states that "All deployment snippets below default to port 8000, with chunked prefill, NVFP4 KV caching, and MTP (5 speculative tokens) enabled", while every vLLM command in it passes `--kv-cache-dtype fp8` and the export declares FP8 KV scales. This atlas treats the KV format as **FP8**. The card text is recorded as a contradiction.

The publisher's BF16-vs-NVFP4 table (same card) reports small deltas in both directions, e.g. SWE-Bench Verified 70.7 vs 69.5, Terminal Bench 2.1 56.4 vs 53.9, GPQA 87.0 vs 87.9, RULER 1M 94.7 vs 94.0 (publisher benchmark; harness and serving settings not reproduced).

## BF16 repository

51,023 tensors; BF16 everywhere except 49 F32 `e_score_correction_bias` tensors (25,088 elements). Routed experts 1,030,792,151,040 B, Mamba-2 40,477,138,944 B, shared experts 16,106,127,360 B, MTP 22,431,221,760 B. The 48 backbone router `gate.weight` tensors take 402,653,184 B in BF16 here and 805,306,368 B in F32 in the NVFP4 export. No KV-cache scale tensors are stored. With `--kv-cache-dtype fp8` on the BF16 checkpoint (as the vLLM recipe sets), the scale source is the engine's default path, which was not traced for this report; accuracy is unmeasured.

## Third-party and related artifacts (pinned 2026-12-11)

| Repository @ revision | What the files contain | Relationship to the NVIDIA pins |
| --- | --- | --- |
| `RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4@7731ba7845f6` | Same NVFP4 export | All 113 shard LFS objects, index and `config.json` identical to the NVIDIA NVFP4 pin; only `README.md` and `accuracy_plot.png` differ |
| `RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16@4668c743e6a1` | Same BF16 checkpoint | All 225 shards identical; only `README.md` differs |
| `unsloth/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4@20b8a588b475` | Same NVFP4 shards | 113 shards and index identical; `config.json` differs (10,793,633 B LFS object, not inspected), plus `README.md`, `accuracy_plot.png`, `.gitattributes` |
| `unsloth/NVIDIA-Nemotron-3-Ultra-550B-A55B@06bf391046bb` | Same BF16 shards | 225 shards identical; `README.md` and `accuracy_plot.png` differ |
| `RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-dynamic@0d08e59f6a3b` | compressed-tensors FP8: every `Linear` (including attention, latent projections, MTP experts) FP8 E4M3 with per-channel BF16 weight scales; activations dynamic per-token; `ignore`: router gates, embeddings, `lm_head`, `conv1d`, norms, biases; no KV scheme | Derivative of the BF16 pin. 225 shards, 563,264,089,680 B; header census: 558,165,393,408 FP8 elements, 2,542,725,632 BF16 (including scales), 25,088 F32 |
| `RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-block@75b691c14f99` | **Byte-identical to FP8-dynamic**: all 225 shard LFS objects, index and `config.json` match | README claims "FP8 per-block quantization" (and shows an `FP8_BLOCK` recipe) but also lists "Weight quantization: FP8 (per-channel)"; the stored scales are per-channel `(N, 1)`. License metadata says `nvidia-open-model-license`, while FP8-dynamic and the base say OpenMDW-1.1 |
| `RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-quantized.w4a16@1913f70d9144` | Hub API parameter totals: I32 558,165,393,408, BF16 2,359,185,408, F32 25,088; tags `int4`, `w4a16`, `compressed-tensors`; license metadata `nvidia-open-model-license` | Derivative of the BF16 pin. Not inspected beyond Hub metadata (no configuration, header or kernel-path check) |
| `RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-speculator.dflash@f9e73643a2dc` | DFlash draft (`DFlashDraftModel`, 5 Qwen3-style sliding-window layers, block size 8, 32,000-token draft vocabulary, target hidden states from layers 7/47/88), 2,858,517,760 BF16 parameters (Hub total 2,858,680,832 includes 32,000 I64 and 131,072 BOOL buffer elements); 5,717,429,200 B | Trained against the RedHat FP8-dynamic verifier; Apache-2.0; candidate drafter (see [serving](serving.md#speculative-decoding)) |
| `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-Base-BF16@9f5b80e48458` | Base BF16 checkpoint, 225 shards; Hub parameter totals BF16 560,524,578,816 + F32 25,088 | Not a serving target here; the tree has no `chat_template.jinja` |
| `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-GenRM@03c50a66b14e` | BF16, 225 shards, same Hub parameter totals as the base; tagged `genrm` and `reward-model` | Not a serving target here |

Hub search (four queries, 2026-12-11T09:39Z) returned 152 distinct repository IDs in total; 80 of them match the case-insensitive name filter `nemotron[-_. ]?3[-_. ]?(labs[-_. ]?)?ultra` (search results change over time; most of the other 72 IDs are `Llama-3_1-Nemotron-Ultra-253B` derivatives and UltraLong models). Six are under `nvidia`: BF16, NVFP4, Base-BF16, GenRM, `Nemotron-3-Labs-Ultra-Math-SFT` and `Nemotron-3-Labs-Ultra-Math-RL` (the last two not inspected). There is no NVIDIA FP8 export (the `-FP8` repository ID returns HTTP 401 "Invalid username or password.") and no separate NVIDIA MTP or EAGLE head: MTP weights are bundled (`mtp.*`) in both NVIDIA checkpoints. The remaining IDs are RedHatAI and unsloth repositories (above), GGUF, MLX, community NVFP4/W4A16/INT2 conversions, abliterated derivatives, fine-tunes and re-uploads; none is cited or recommended.

## Kernel and parallelism constraints

- **vLLM `v0.35.0` quantization path (source):** `ModelOptMixedPrecisionConfig.override_quantization_method` returns `modelopt_mixed` when the extracted `quant_algo` is `MIXED_PRECISION` (`modelopt.py:2192–2197`). It dispatches per layer to FP8 or NVFP4 linear methods and to `ModelOptNvFp4FusedMoE` for routed experts, maps excluded layers to `UnquantizedLinearMethod`, and attaches `ModelOptKVCacheMethod` to attention when a KV-cache algorithm is present. The draft model receives its quantization config through `get_draft_quant_config`; `mtp*` is excluded, so MTP experts run unquantized BF16.
- **Router dtype in vLLM (source):** `GateLinear(out_dtype=float32, force_fp32_compute=True)` stores parameters in FP32 only when no specialized router kernel is available. On CUDA SM90 or the SM100 family the parameters use the model dtype (`gate_linear.py:79–97`; `params_dtype=None` resolves to `torch.get_default_dtype()` in `linear.py:295–296`). `is_device_capability_family(100)` matches any 10.x device (`platforms/interface.py:599–610`), so B300 (SM103) is included. `ReplicatedLinear.weight_loader` calls `copy_weight_` (`linear.py:415–423`), which is a plain `dst.copy_(src)` for float formats (`model_executor/utils.py:84–106`). The F32 `gate.weight` on disk is therefore converted to BF16 at load, and the router GEMM produces FP32 logits. `(8192, 512)` is not in `FP32_SUPPORTED_SHAPES`. The on-disk F32 router precision is therefore not preserved on B300 in vLLM.
- **SGLang `v1.0.0` quantization path (source):** `ModelOptMixedPrecisionConfig` accepts only `quant_algo: MIXED_PRECISION` with a non-empty `quantized_layers` map (`modelopt_quant.py:900–907`) and holds FP8, MXFP8, block-FP8, NVFP4 and NVFP4-A16 sub-configs (`:836–841`). The export declares `quant_method: modelopt`. `ModelConfig._parse_quant_hf_config` sends that value to `_parse_modelopt_quant_config` (`configs/model_config.py:1913–1927`), which returns `quant_method: modelopt_mixed` for `MIXED_PRECISION` when any `quantized_layers` entry has `quant_algo` `NVFP4` or `W4A16_NVFP4` (`:2024–2050`); here 49,152 entries do. `modelopt_mixed` is the name `ModelOptMixedPrecisionConfig.get_name()` returns (`modelopt_quant.py:852–854`). The quantization registry maps that name to the class (`layers/quantization/__init__.py:74`, `"modelopt_mixed": ModelOptMixedPrecisionConfig`). The docstring of its `convert_block_fp8_experts_to_nvfp4` method (`modelopt_quant.py:1059–1064`) states that "an explicit `modelopt_fp4` draft does this for the BF16 MTP experts of NVFP4 checkpoints", i.e. quantizes them to NVFP4 while they load. The draft quantization is selected with `--speculative-draft-model-quantization` (`fields/spec.py:241`). That changes draft numerics and is not used in the candidates here.
- **SGLang NVFP4 phase layout (source):** `nemotron_h_nvfp4_layout.py` (opt-in `SGLANG_OPT_SM120_NVFP4_PHASE_LAYOUT`, SM120) requires FC2 expert stacks of exactly `(512, 1024, 1344)` U8 and raises "Incompatible NVFP4 FC2 weight layout" otherwise. Ultra's per-layer FC2 stack is `(512, 2048, 2560)`, so this layout targets another NemotronH model and does not apply (derived).
- **TP sharding of NVFP4 experts (derived):** at TP4 each expert's intermediate dimension 5,120 splits to 1,280 (80 groups of 16); at TP8 to 640 (40 groups). With expert parallelism (`--enable-expert-parallel`, or SGLang `--ep-size` equal to TP) each rank holds 128 (EP4) or 64 (EP8) whole experts. The SGLang cookbook states that this model supports only `ep_size == 1` or `ep_size == tp_size`.
- **KV heads (source):** 2 KV heads force replication beyond TP2 (each rank keeps one head; TP must be even).
- **Mamba groups (configuration + source):** vLLM's `MambaMixer2` requires `n_groups % tp_size == 0` or `n_groups == 1` (`mamba_mixer2.py:327`); `n_groups: 8` admits TP 1, 2, 4 and 8. Heads 256 and `conv_dim` 18,432 divide evenly at TP4 and TP8.
- **Mamba state precision options (source):** vLLM `--mamba-ssm-cache-dtype` defaults to the config's `float32` for this architecture ("Only `float32` is known to have no accuracy issues by default", `model_executor/models/config.py:1369–1394`); the conv state resolves to the model dtype (BF16) for `mamba_cache_dtype: auto` (`model_executor/layers/mamba/mamba_utils.py:95–106`; `utils/torch_utils.py:441–452`). Stochastic rounding with the triton backend requires the SM100 family, otherwise `--mamba-backend flashinfer` (`config/mamba.py:124–133`). SGLang exposes `--mamba-ssm-dtype` (`fields/exec_.py:552`), which the serving hook copies into `SGLANG_MAMBA_SSM_DTYPE` (`arg_groups/serving_hook.py:345–346`). Without it, `mamba2_state_dtype` reads a config attribute named `mamba_ssm_dtype` and otherwise defaults to FP32 (`configs/mamba_utils.py:47–106`). The Ultra config names its key `mamba_ssm_cache_dtype`, so SGLang uses its own FP32 default, which coincides with the config value. The conv state defaults to BF16 (`SGLANG_MAMBA_CONV_DTYPE`, `environ.py:1949`). SGLang stochastic rounding requires `--mamba-ssm-dtype float16` (`arg_groups/mamba_hook.py:30–33`).

[Return to model overview](README.md) · [Architecture](architecture.md) · [Serving](serving.md) · [Sources](sources.md)
