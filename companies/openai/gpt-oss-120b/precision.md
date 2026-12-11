# gpt-oss-120b: precision and variants

**Verified 2026-12-11 UTC.** Pinned revisions: `openai/gpt-oss-120b` at `b5c939de8f754692c1647ca79fbf85e8c1e70f8a` and `RedHatAI/gpt-oss-120b` at `252afde33cb4282bb9b6db1a1a05a8be9bd0a0ae`. The pinned repository holds no BF16 copy of the expert weights; whether OpenAI distributes one elsewhere was not checked. The paper states: "We post-trained the models with quantization of the MoE weights to MXFP4 format". The card states: "All evals were performed with the same MXFP4 quantization." The two variants recorded here therefore share one precision contract. [gpt-oss-120b-PAPER](https://arxiv.org/abs/2508.10925) · [gpt-oss-120b-CARD](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/README.md)

## Repository contents at the OpenAI pin

The repository holds `195,764,040,609` B in 37 files. Three of them are weight sets with the same tensor content:

| Weight set | Files | File bytes | Tensor bytes | Consumer |
| --- | ---: | ---: | ---: | --- |
| Root Transformers checkpoint (`model-00000-of-00014.safetensors` … `model-00014-of-00014.safetensors`) | 15 | `65,248,893,184` | `65,248,815,744` (687 tensors) | Transformers, vLLM, SGLang (`model.safetensors.index.json`) |
| `original/model--0000{1..7}-of-00007.safetensors` | 7 | `65,248,869,800` | `65,248,815,744` (543 tensors; fused `qkv`) | OpenAI reference PyTorch/Triton implementations (`openai/gpt-oss`) |
| `metal/model.bin` | 1 | `65,238,253,568` | not parsed | OpenAI reference Metal implementation |

Naming quirks:

- The root shards are numbered from `00000` to `00014` under an `of-00014` suffix, so there are 15 files.
- The `original/` shards use a double hyphen (`model--`).

A KServe storage initializer that downloads the whole repository fetches about `195.76 GB`, three times the `65.25 GB` actually served. vLLM v0.35.0's own Hub download keeps only the index `weight_map` files when it fetches safetensors (which excludes `original/` and `metal/`), and its `ignore_patterns` default is `["original/**/*"]`. SGLang v1.0.0 also defaults `ignore_patterns` to `["original/**/*"]` (`configs/load_config.py:145`); its handling of `metal/` was not traced. KServe's storage-initializer filter is unknown. [gpt-oss-120b-TREE](https://huggingface.co/api/models/openai/gpt-oss-120b/tree/b5c939de8f754692c1647ca79fbf85e8c1e70f8a?recursive=true&expand=false) · [gpt-oss-120b-VLLM-LOADER](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/model_loader/weight_utils.py) · [gpt-oss-120b-SGLANG-LOADER](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/configs/load_config.py)

## Tensor-level precision breakdown (root checkpoint, safetensors headers)

| Parameter group | Tensors (per layer × 36 unless noted) | Stored dtype / layout | Runtime contract |
| --- | --- | --- | --- |
| Expert `gate_up_proj_blocks` | `[128, 5760, 90, 16]` `U8` | **MXFP4** E2M1, 2 values per byte; K = 2880 split into 90 blocks of 32 values (16 B) | Dequantized or consumed in kernel; gate/up rows interleaved |
| Expert `gate_up_proj_scales` | `[128, 5760, 90]` `U8` | **UE8M0** power-of-two scale per 32-value block | — |
| Expert `down_proj_blocks` / `down_proj_scales` | `[128, 2880, 90, 16]` / `[128, 2880, 90]` `U8` | MXFP4 / UE8M0 | — |
| Expert biases | `gate_up_proj_bias [128, 5760]`, `down_proj_bias [128, 2880]` | BF16 | Added after each expert GEMM; vLLM's TRT-LLM MXFP4 path casts them to FP32 at load (`oracle/mxfp4.py:1055-1056`) |
| Router | `weight [128, 2880]`, `bias [128]` | BF16 (`modules_to_not_convert`) | BF16 linear, top-4 |
| Attention | `q_proj [4096, 2880]`, `k_proj`/`v_proj [512, 2880]`, `o_proj [2880, 4096]`, biases, `sinks [64]` | BF16 (`modules_to_not_convert`) | BF16 GEMMs; vLLM converts sinks to FP32 for FlashInfer, SGLang uses FP32 sinks for `trtllm_mha` and BF16 otherwise |
| Embedding / unembedding | `embed_tokens [201088, 2880]`, `lm_head [201088, 2880]` (1 each) | BF16, untied | BF16 |
| Norms | `input_layernorm`, `post_attention_layernorm` `[2880]`, final `norm` | BF16 | — |

The paper gives the format as 4.25 bits per parameter. That matches `(32 × 4 + 8) / 32 = 4.25` bits: 32 E2M1 values plus one 8-bit scale. The expert storage is `57,330,892,800 + 3,583,180,800 = 60,914,073,600` B for `114,661,785,600` values. The Hub tag "8-bit" (both repositories) and the Red Hat card tag "8-bit precision" describe the `U8` container dtype, not the numerical precision.

## Red Hat redistribution (December 11, 2026)

`RedHatAI/gpt-oss-120b` at `252afde33cb4282bb9b6db1a1a05a8be9bd0a0ae` (created 2025-09-04, last modified 2026-11-29) is not a re-quantization. The table compares the complete recursive Hub trees by Git blob ID (small files) and LFS SHA-256 (large files).

| Path | OpenAI pin `b5c939de8f75` | Red Hat `252afde33cb4` |
| --- | --- | --- |
| 15 root safetensors shards, `model.safetensors.index.json` | reference | identical |
| 7 `original/` shards, `original/config.json`, `original/dtypes.json`, `original/model.safetensors.index.json` | reference | identical |
| `metal/model.bin` | reference | identical |
| `config.json`, `generation_config.json`, `chat_template.jinja`, `tokenizer.json`, `tokenizer_config.json`, `special_tokens_map.json`, `LICENSE`, `USAGE_POLICY`, `.gitattributes` | reference | identical |
| `README.md` | 7,111 B, blob `7f96ce9f08c7` | 13,849 B, blob `a04baf9b9374` |

Both trees have 39 entries (37 files and 2 directories). 36 of 37 files match by type, object ID, size and LFS object. The Red Hat README states the same result ("byte-identical repackaging … git blob-id comparison of every shared file; only the README differs"). The Red Hat card adds:

- validated-runtime metadata: `validated_on` RHOAI 2.25, RHAIIS 3.2.2 and vLLM v0.10.1.1;
- a ModelCar URI `oci://registry.redhat.io/rhelai1/modelcar-gpt-oss-120b:1.5`;
- a KServe `ServingRuntime` (`serving.kserve.io/v1alpha1`) with an `InferenceService` (`v1beta1`, `RawDeployment`, one GPU);
- Inspect evaluations dated 2026-11-29 on one B200 with a vLLM development build (`0.34.0rc1.dev1208+gce41d432f`).

The ModelCar image is referenced by tag, not digest, and its contents were not compared with the Hub revision. The Hub tag `base_model:quantized:openai/gpt-oss-120b` describes a quantization relation that the object comparison rules out. [gpt-oss-120b-RH-TREE](https://huggingface.co/api/models/RedHatAI/gpt-oss-120b/tree/252afde33cb4282bb9b6db1a1a05a8be9bd0a0ae?recursive=true&expand=false) · [gpt-oss-120b-RH-CARD](https://huggingface.co/RedHatAI/gpt-oss-120b/raw/252afde33cb4282bb9b6db1a1a05a8be9bd0a0ae/README.md)

The precision contract above therefore applies to the Red Hat repository unchanged. A result for one repository name transfers to the other only once the loaded files are confirmed to carry these object IDs.

## Kernel and parallelism constraints

### vLLM v0.35.0

- **Method.** `GptOssMxfp4Config` maps `quant_method: mxfp4` to `gpt_oss_mxfp4` for `model_type: gpt_oss`. `GptOssMxfp4MoEMethod` calls `select_mxfp4_moe_backend`.
- **Backend priority.** For gpt-oss the order is:
  1. `FLASHINFER_TRTLLM_MXFP4_BF16`
  2. `FLASHINFER_TRTLLM_MXFP4_MXFP8`
  3. AITER variants
  4. `TRITON`
  5. `FLASHINFER_CUTLASS_MXFP4_{BF16,MXFP8}`
  6. `CUTLASS_MXFP4_MXFP4`
  7. `MARLIN`, `BATCHED_MARLIN`, `HUMMING`, `XPU`, `CPU`, `EMULATION`

  The TRT-LLM experts require `is_device_capability_family(100)` and FlashInfer. `is_device_capability_family` compares `capability // 10`, so SM103 (B300) qualifies.
- **Activation precision.** Without a requested activation key, `_filter_by_activation` keeps only BF16-activation backends, so the default on B300 is W4A16 (`FLASHINFER_TRTLLM_MXFP4_BF16`). `--quantization-config.moe.activation mxfp8`, which the official recipe sets for Blackwell, makes `FLASHINFER_TRTLLM_MXFP4_MXFP8` preferred, with BF16 variants as fallbacks. `--moe-backend flashinfer_trtllm` restricts selection to the two TRT-LLM variants. DeepGEMM is excluded for this activation: the evaluation config notes that "gpt-oss cannot use `--moe-backend=deep_gemm`: it is swigluoai".
- **Padding (derived residency).** For the TRT-LLM backends `mxfp4_round_up_hidden_size_and_intermediate_size` rounds hidden 2880 → 3072 (multiple of 256) and the per-rank intermediate width up to a multiple of 128. The same oracle casts `w13_bias` and `w2_bias` to FP32 on the TRT-LLM path (`oracle/mxfp4.py:1055-1056`), and the cast tensors replace the layer parameters (`quantization/mxfp4.py:382-384`):

| TP | Per-rank intermediate (serialized → padded) | Expert blocks + scales per rank | Non-expert BF16 per rank (approx.) + padded FP32 expert biases | Total per rank |
| ---: | --- | ---: | ---: | ---: |
| 1 | 2880 → 2944 | `66,418,900,992` B (+9.0% vs `60,914,073,600`) | `4.26 GB` + biases `0.17 GB` | **`70.84 GB`** (`65.97 GiB`) |
| 2 | 1440 → 1536 | `34,653,339,648` B | `2.14 GB` + `0.11 GB` | **`36.91 GB`** |
| 4 | 720 → 768 | `17,326,669,824` B | `1.08 GB` + `0.08 GB` | **`18.50 GB`** |
| 8 | 360 → 384 | `8,663,334,912` B | `0.56 GB` + `0.07 GB` | **`9.29 GB`** |

  Formula: `36 × 128 × [2·I_p·H_p/2 + 2·I_p·H_p/32 + H_p·I_p/2 + H_p·I_p/32]` B, with `H_p = 3072`. Biases: `36 × 128 × (2·I_p + H_p) × 4` B. Non-expert rows assume attention, embedding and unembedding are split by TP while router and norms are replicated. This is an approximation of vLLM's vocabulary and QKV sharding, not a loader trace.
- **Expert width per rank.** `MLPBlock` asserts `intermediate_size % world_size == 0` (2880 divides by 1, 2, 4 and 8). Backends apply their own kernel alignment to the per-rank widths (`oracle/mxfp4.py:866-945`): the FlashInfer MoE-EP megakernel and b12x keep the exact dimensions, emulation rounds to 32, CUTLASS and DeepGEMM to 128/128, TRT-LLM and Marlin to intermediate 128 and hidden 256. TRT-LLM pads even at TP1 (2880 → 2944), where the shard is block-aligned. At TP4 (720) and TP8 (360) the unpadded shard is not even a multiple of the 32-value MXFP4 block.
- **Parallel modes.** The monolithic TRT-LLM MXFP4 experts require no all-to-all, no EPLB and `dp_size ≤ 1`. Modular TRT-LLM variants serve the DeepEP v2 path. The B200 evaluation configs include DP8 + EP (`--all2all-backend deepep_v2 --moe-backend=flashinfer_trtllm --quantization-config.moe.activation mxfp8`, `EP_DISABLE_GIN=1`), defined for `openai/gpt-oss-20b` only. Every evaluation config under `tests/evals/gpt_oss/configs/` at the tag is named `gpt-oss-20b-*`. The model lists cover B200, H100, gfx942, gfx950, Spark and XPU; there is no B300 list. [gpt-oss-120b-VLLM-MXFP4](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/fused_moe/oracle/mxfp4.py) · [gpt-oss-120b-VLLM-EVAL-CONFIGS](https://github.com/vllm-project/vllm/tree/4cc0dd4cb95e7cbe783e2532778520cfda95b914/tests/evals/gpt_oss/configs)

### SGLang v1.0.0

- **Overrides when flags are unset.**
  - On `is_sm100` (CUDA capability major 10 with CUDA ≥ 12.8, so SM103 included), `_gpt_oss_overrides` sets `attention_backend = trtllm_mha` and, with `quant_method: mxfp4`, `moe_runner_backend = flashinfer_mxfp4`.
  - It always sets `dtype = bfloat16` for MXFP4.
  - On SM90 it chooses `fa3`. CPU with AMX (`intel_amx`), XPU (`intel_xpu`) and ROCm (`aiter`) have their own choices; other devices fall back to `triton` (`model_overrides/gpt_oss.py:24-39`).
- **FlashInfer MXFP4 path.** `Mxfp4MoEMethod` selects `_fi_kernel = "trtllm_sm100"` and pads intermediate and hidden sizes to multiples of 128. Before that, `FusedMoE` rounds hidden to a multiple of 256 (2880 → 3072) for `mxfp4` with `flashinfer_mxfp4` (`fused_moe_triton/layer.py:497-505`), so SGLang's FlashInfer MXFP4 expert shapes match vLLM's TRT-LLM shapes. Its bias dtype and non-expert bytes on that path were not traced, so no SGLang per-rank total is derived. `--flashinfer-mxfp4-moe-precision` accepts `default`, `bf16` and `fp8`; `default` runs the FlashInfer TRT-LLM kernel in `mxfp4_mxfp8` mode (MXFP8 activations), and `bf16` keeps BF16 activations. **SGLang's B300 default is therefore W4A8 (MXFP8 activations), while vLLM's default is W4A16.**
- **Triton MoE runner.** With `--moe-runner-backend triton` on SM100 (the cookbook's B300 setting), the per-rank intermediate width is padded to a multiple of 64. `process_weights_after_loading` then dequantizes experts to BF16 ("Triton (bf16) MoE fallback"), so MXFP4 is a storage format only on that path. BF16 expert residency (derived): `36 × 128 × 3 × I_p × 2880 × 2 B`:

| TP | `I_p` | BF16 expert bytes per rank | vs vLLM TRT-LLM MXFP4 experts per rank |
| ---: | ---: | ---: | ---: |
| 1 | 2880 | `229,323,571,200` B (`229.32 GB`) | 3.45× |
| 2 | 1472 | `117,209,825,280` B | 3.38× |
| 4 | 768 | `61,152,952,320` B | 3.53× |
| 8 | 384 | `30,576,476,160` B (`30.58 GB`) | 3.53× |

  [gpt-oss-120b-SGLANG-OVERRIDE](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/model_overrides/gpt_oss.py) · [gpt-oss-120b-SGLANG-MXFP4](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/layers/quantization/mxfp4.py) (related file `python/sglang/srt/layers/moe/fused_moe_triton/layer.py`)

### KV cache precision

`config.json` sets no KV-cache dtype, so both engines default to the model dtype (BF16). vLLM `--kv-cache-dtype fp8` halves full-layer KV to `18,432 B/token`. vLLM's `kv_cache_dtype_skip_layers` can keep sliding-window layers unquantized. The in-tree vLLM recipe lists `--kv-cache-dtype fp8` only as a troubleshooting step ("Attention sinks dtype error on Blackwell"), not as a default. Qualify FP8 KV separately on long-context retrieval and tool-calling accuracy.
