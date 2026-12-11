# Mistral Small 4: precision and variants

**Verified 2026-12-11 UTC** against `mistralai/Mistral-Small-4-119B-2603` at `7ecb947bde3885a67436a956c76681660eb32456`, `mistralai/Mistral-Small-4-119B-2603-NVFP4` at `084d6258f872f17ebb2e0cd77bed0f1d5c1c1a73`, and the Red Hat repositories listed below. Every `.safetensors` header in the two Mistral checkpoints and the EAGLE draft was read with HTTP range requests. Selected BF16 scale values were read and compared. No tensor payload was loaded into an engine.

## Variants recorded

| Variant key | Repository @ revision | Precision | Weight files (B) | Status |
| --- | --- | --- | ---: | --- |
| `fp8` | `mistralai/Mistral-Small-4-119B-2603` @ `7ecb947bde38` | Static per-tensor FP8 E4M3 text linear layers, BF16 remainder | 120,927,211,096 (native set) / 120,922,973,936 (HF set); repository total 241,850,185,032 | Publisher checkpoint; headers and configuration verified; not loaded |
| `nvfp4` | `mistralai/Mistral-Small-4-119B-2603-NVFP4` @ `084d6258f872` | compressed-tensors NVFP4 W4A4 on expert linears; BF16 attention, router, embedding, head, vision | 70,808,028,368 (native set only) | Publisher export; headers and `params.json` verified; not loaded |
| `redhat` | `RedHatAI/Mistral-Small-4-119B-2603` @ `c40904333af8` | Identical to `fp8` | 241,850,185,032 (same LFS objects as `fp8`) | Redistribution; tree compared object by object |
| `redhat-nvfp4` | `RedHatAI/Mistral-Small-4-119B-2603-NVFP4` @ `6b0ef4c746c5` | Identical to `nvfp4` | 70,808,028,368 (same LFS objects as `nvfp4`) | Redistribution; tree compared; adds `generation_config.json` |

## Tensor-level precision breakdown: `fp8` (native `consolidated-*.safetensors`, 42,741 tensors)

| Parameter group | Tensors | Stored dtype and shape | Scales and runtime contract |
| --- | ---: | --- | --- |
| Routed experts `layers.N.experts.E.{w1,w3,w2}` | 13,824 | FP8 E4M3; `w1`/`w3` [2,048 × 4,096], `w2` [4,096 × 2,048] | Each matrix carries BF16 scalar `qscale_weight` and `qscale_act` (27,648 scalars): static per-tensor weight and activation scales |
| Shared experts `layers.N.shared_experts.{w1,w3,w2}` | 108 | FP8 E4M3; same shapes | BF16 scalar weight and activation scales (216) |
| MLA projections `wq_a`, `wq_b`, `wkv_a_with_mqa`, `wkv_b`, `wo` | 180 | FP8 E4M3 | BF16 scalar weight and activation scales (360) |
| MLA latent norms `q_a_norm` [1,024], `kv_a_norm` [256]; block norms | 144 + final `norm` | BF16 | Unquantized |
| Router `layers.N.gate` [128 × 4,096] | 36 | BF16 | Unquantized |
| `tok_embeddings`, `output` [131,072 × 4,096] | 2 | BF16 | Unquantized (`lm_head` excluded in `config.json`) |
| Vision encoder (24 layers, `patch_conv`, `ln_pre`) | 218 | BF16 | Unquantized (`model.vision_tower` excluded) |
| `patch_merger`, `pre_mm_projector_norm`, `vision_language_adapter.{w_in,w_out}` | 4 | BF16 | Unquantized (`model.multi_modal_projector` excluded) |

`params.json` states `quantization {qformat_weight: fp8_e4m3, qscheme_act: TENSOR}`. `config.json` states `quant_method fp8`, `activation_scheme static` and `weight_block_size null`. Neither file sets a KV-cache quantization scheme, so the cache dtype follows the engine default unless set explicitly. [mistral-small-4-PARAMS](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/params.json) [mistral-small-4-CFG](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/config.json)

### The two serializations hold the same quantized values

- The HF set (`model-0000{1,2,3}-of-00003.safetensors`, 1,485 tensors) fuses experts per layer: `mlp.experts.gate_up_proj` [128, 4,096, 4,096] and `mlp.experts.down_proj` [128, 4,096, 2,048] in FP8, with `*_scale_inv` [128, 1, 1] and `*_activation_scale` [128] in BF16.
- In layers 0 and 35, for all 128 experts:
  - the native `w1` and `w3` weight scales are equal to each other and to the HF `gate_up_proj_scale_inv`;
  - the native `w1` and `w3` activation scales are equal to each other and to `gate_up_proj_activation_scale`;
  - the native `w2` scales equal the HF `down_proj` scales.
- In layers 0, 17 and 35, each HF `*_activation_scale` vector holds one distinct value across all 128 experts. These sampled layers therefore use one static input scale per projection type and layer.
- The FP8 payloads of the two sets were not compared byte for byte.
- Payload totals: the native index `total_size` is 120,922,788,992 B, the HF index 120,922,770,560 B. The 18,432 B difference is the 9,216 BF16 scale scalars that the HF set stores once per fused `gate_up` pair.

[mistral-small-4-HEADERS](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/tree/7ecb947bde3885a67436a956c76681660eb32456) [mistral-small-4-NATIVE-INDEX](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/consolidated.safetensors.index.json) [mistral-small-4-HF-INDEX](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/model.safetensors.index.json)

## Tensor-level precision breakdown: `nvfp4` (native set, 13 files, 56,313 tensors)

`params.json` carries a compressed-tensors `quantization_config` (format `nvfp4-pack-quantized`, version 0.13.0). Its single config group is named `NVFP4A16`, but the group's contents specify 4-bit activations as well:

- Weights: FP4 (`num_bits 4`, `type float`), `strategy tensor_group`, `group_size 16`, symmetric, static, `scale_dtype torch.float8_e4m3fn`.
- Input activations: FP4, `tensor_group`, `group_size 16`, symmetric, `dynamic: "local"`.

vLLM v0.35.0 selects `CompressedTensorsW4A4Fp4` whenever both weights and inputs match its NVFP4 test. It selects `CompressedTensorsW4A4Fp4(use_a16=True)` only when input quantization is absent. Under vLLM's rule this export is therefore **W4A4**, and the group name does not describe it. [mistral-small-4-NVFP4-PARAMS](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603-NVFP4/raw/084d6258f872f17ebb2e0cd77bed0f1d5c1c1a73/params.json) [mistral-small-4-VLLM-CT](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/quantization/compressed_tensors/compressed_tensors.py)

| Parameter group | Tensors | Stored representation | Bytes |
| --- | ---: | --- | ---: |
| Routed-expert payloads (`weight_packed`) | 13,824 | U8 packed FP4: `w1`/`w3` [2,048 × 2,048], `w2` [4,096 × 1,024] | 57,982,058,496 |
| Routed-expert group scales (`weight_scale`) | 13,824 | FP8 E4M3: [2,048 × 256] / [4,096 × 128] (one per 16 input elements) | 7,247,757,312 |
| Routed-expert global scales (`weight_global_scale`, `input_global_scale`) | 27,648 | F32 [1] | 110,592 |
| Shared experts (payload, group scales) | 216 | U8 packed FP4 + FP8 E4M3, same shapes | 509,607,936 |
| Shared-expert global scales | 216 | `weight_global_scale` F32 [1]; `input_global_scale` **BF16** [1] | 648 |
| MLA projections (all five) | 180 | **BF16** (ignore patterns `re:.*attention.*`, `re:.*kv_a_proj_with_mqa$`, `re:.*q_a_proj$`) | 2,019,557,376 |
| Routers, norms, final norm | 181 | BF16 (`re:.*gate$` ignored) | 38,438,912 |
| Embedding, output head | 2 | BF16 (`model.embed_tokens`, `lm_head` ignored) | 2,147,483,648 |
| Vision encoder, patch merger, adapter | 222 | BF16 (`re:vision_encoder.*`, `re:patch_merger.*`, `re:vision_language_adapter.*` ignored) | 856,944,640 |
| **Total payload** | **56,313** | | **70,801,959,560** |

Consequences (derived):

- Expert bytes fall to 0.5625× of FP8: half a byte per weight plus one FP8 scale per 16 weights.
- Attention projections double relative to the FP8 export, because the export keeps them in BF16 (2.02 GB against 1.01 GB).
- The shared-expert `input_global_scale` is BF16 while the routed-expert one is F32. The export is internally inconsistent here, and engine handling of the BF16 global scale was not traced.
- `kv_cache_scheme` is null: the export defines no KV-cache quantization.
- The NVFP4 card publishes no accuracy comparison against FP8. Its launch command uses `--attention-backend TRITON_MLA` at TP2.

[mistral-small-4-NVFP4-HEADERS](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603-NVFP4/tree/084d6258f872f17ebb2e0cd77bed0f1d5c1c1a73) [mistral-small-4-NVFP4-CARD](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603-NVFP4/raw/084d6258f872f17ebb2e0cd77bed0f1d5c1c1a73/README.md)

The two size statements about this export disagree with each other and with the headers. The SGLang cookbook says "NVFP4 (~60 GB)". The vLLM recipe says "~72 GB raw" and `vram_minimum_gb: 72`. The headers give 70,801,959,560 B of payload (70.80 GB, 65.94 GiB). [mistral-small-4-SGLANG-COOKBOOK](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/docs/cookbook/autoregressive/Mistral/Mistral-Small-4.mdx) [mistral-small-4-VLLM-RECIPE](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/recipes/models/mistralai/Mistral-Small-4-119B-2603.yaml)

## Red Hat redistributions (December 11, 2026)

The complete Hub trees were compared by Git/LFS object ID:

- **`RedHatAI/Mistral-Small-4-119B-2603` @ `c40904333af866e11f410f729d83e1035f248222`** (created 2026-03-27) matches `mistralai/Mistral-Small-4-119B-2603` @ `7ecb947bde38` on every path except `README.md`: all 10 safetensors files, both indexes, `config.json`, `params.json`, `generation_config.json`, `tekken.json`, `tokenizer.json`, `tokenizer_config.json`, `chat_template.jinja`, `SYSTEM_PROMPT.txt`, `processor_config.json` and the card images. Its README front matter adds `default-chat-template-kwargs: '{"reasoning_effort": high}'` and `required_cli_args: ['--reasoning-parser mistral']`. Its body states validation on "vLLM 0.18.0", "RHAIIS 3.4" and "RHOAI 3.4", gives a ModelCar storage URI (`oci://registry.redhat.io/rhai/modelcar-mistral-small-4-119b-2603:3.0`), and recommends the image `mistralllm/vllm-ms4:latest`. None of these statements was verified here. The registry image was not inspected.
- **`RedHatAI/Mistral-Small-4-119B-2603-NVFP4` @ `6b0ef4c746c5672817e6ac6f6a56cceae9af7195`** (created 2026-03-27) matches `mistralai/Mistral-Small-4-119B-2603-NVFP4` @ `084d6258f872` on all 13 safetensors files, the index, `params.json`, tokenizer files and chat template. `README.md` differs, and the redistribution adds `generation_config.json` (`max_length 1048576`, `pad_token_id 11`). Its README states the same Red Hat validation and ModelCar claims (`...-nvfp4:3.0`). It still describes SGLang support as "WIP" with a link to PR `#20708`, which merged on 2026-03-18.

The vLLM v0.35.0 recipe lists the Red Hat NVFP4 repository as variant `redhat_nvfp4`. Once the loaded file hashes are confirmed, results from either repository name apply to the other. [mistral-small-4-REDHAT-TREE](https://huggingface.co/api/models/RedHatAI/Mistral-Small-4-119B-2603/tree/c40904333af866e11f410f729d83e1035f248222?recursive=true&expand=false) [mistral-small-4-REDHAT-NVFP4-TREE](https://huggingface.co/api/models/RedHatAI/Mistral-Small-4-119B-2603-NVFP4/tree/6b0ef4c746c5672817e6ac6f6a56cceae9af7195?recursive=true&expand=false)

## Speculative drafters

| Artifact @ revision | Format | Pairing with the target | Engine registration at the stable tags |
| --- | --- | --- | --- |
| `mistralai/Mistral-Small-4-119B-2603-eagle` @ `452014facb0b` (publisher) | Mistral-native `params.json` + one `consolidated.safetensors` (391,695,220 B; 60 tensors, 391,666,210 parameters). Two layers with the target's MLA shapes, a dense FFN (`w1`/`w3` [12,288 × 4,096], `w2` [4,096 × 12,288]) and `eagle_linear` [4,096 × 8,192]. All linears static FP8 with BF16 scalar scales | `dim 4096`, `vocab_size 131072`, MLA ranks and head dimensions equal the target. `tekken.json` LFS object `b1272b95…` equals the target's. No embedding or output head tensor (shared with the target) | vLLM v0.35.0: for an MLA config with `moe` null, `_remap_mistral_mla_args` synthesizes a MoE block with `num_experts 1`, `num_shared_experts 1`, `first_k_dense_replace` = layer count (all layers dense) and `expert_hidden_dim` = `intermediate_size`. The adapter then maps it to `MistralLarge3ForCausalLM`, and `speculative.py` rewrites that to `EagleMistralLarge3ForCausalLM` (registered). SGLang v1.0.0: `mistral_utils.py` maps a dense MLA config to `MistralLarge3ForCausalLMEagle` only when the path contains `eagle` |
| `RedHatAI/Mistral-Small-4-119B-2603-speculator.dspark` @ `1dcfc8a0c2ce` | Speculators format: `DSparkDraftModel`, five `qwen3`-type sliding-window (2,048) layers, hidden 4,096, BF16, `model.safetensors` 4,563,519,194 B. The repository also holds `optimizer_state_dict.pt` (2,416,166,961 B) and `scheduler_state_dict.pt` training-state files, which serving does not need | `aux_hidden_state_layer_ids [2, 18, 33]`, `block_size 8`, `draft_vocab_size 131072`, verifier `mistralai/Mistral-Small-4-119B-2603`, 7 speculative tokens | vLLM v0.35.0 registers `Qwen3DSparkModel`, and `speculative.py` rewrites `DSparkDraftModel` + `qwen3` to it. `PixtralForConditionalGeneration` implements the auxiliary-hidden-state interface. The speculators-config conversion for this repository was not traced end to end |
| `RedHatAI/Mistral-Small-4-119B-2603.dflash` @ `71650b5580ab` | Speculators format: `DFlashDraftModel`, same layer configuration, BF16, `model.safetensors` 4,429,292,376 B | Same auxiliary layers, block size and verifier | vLLM v0.35.0 registers `DFlashDraftModel` → `DFlashQwen3ForCausalLM`. Conversion path not traced |

Drafter publisher statements, not reproduced:

- The Red Hat cards report per-position acceptance on their own datasets. DSpark: average accepted length 3.89 (HumanEval), 5.16 (math_reasoning) and 2.37-2.91 on the other seven datasets. DFlash: 3.759, 4.982 and 2.392-2.801 on the same seven.
- The cards name validation hardware B200 (DSpark) and H100 (DFlash). Their deployment commands use `--tensor-parallel-size 4`.
- The DSpark card says it was warm-started from the DFlash checkpoint.
- The DFlash card installs vLLM from `refs/pull/41880/head` and serves with `--tensor-parallel-size 4 --max-model-len 16384`. Support for this artifact in the v0.35.0 release was not established beyond the registry entry.

[mistral-small-4-EAGLE-PARAMS](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603-eagle/raw/452014facb0bf9f50076ac85507694cb11b38edf/params.json) [mistral-small-4-EAGLE-HEADERS](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603-eagle/tree/452014facb0bf9f50076ac85507694cb11b38edf) [mistral-small-4-REDHAT-DSPARK-CFG](https://huggingface.co/RedHatAI/Mistral-Small-4-119B-2603-speculator.dspark/raw/1dcfc8a0c2cef296881de0b0752f383ae6d2a07f/config.json) [mistral-small-4-REDHAT-DFLASH-CFG](https://huggingface.co/RedHatAI/Mistral-Small-4-119B-2603.dflash/raw/71650b5580abdc97a5e0bf0b02e93a9a4105d5de/config.json) [D09-VLLM-V035-REG](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/registry.py)

## Other Hub artifacts (not catalogued)

Searched 2026-12-11 with the Hub API (`search=Mistral-Small-4` and `search=Mistral-Small-4-119B`, `limit=200`; `author=` `mistralai`, `RedHatAI`, `nvidia`, `unsloth`, `Inferact` and `RadixArk` with `search=Small-4`). The 200-entry response may be truncated. `author=mistralai` returned exactly the three publisher repositories catalogued here:

- **No NVIDIA export.** `author=nvidia&search=Small-4` returned none, and `api/models/nvidia/Mistral-Small-4-119B-2603-NVFP4` returned HTTP 401. No public NVIDIA repository was found.
- **Other formats.** Numerous GGUF, MLX and AWQ re-quantizations and derivative fine-tunes exist (for example `unsloth/Mistral-Small-4-119B-2603-GGUF`, `mlx-community/Mistral-Small-4-119B-2603-4bit`, `cyankiwi/Mistral-Small-4-119B-2603-AWQ-4bit`). They are not catalogued: they are not the publisher's or a major engine vendor's serving exports, and none was inspected.
- **Leanstral.** `mistralai/Leanstral-2603` (`3725fd3caf15`) exists. The SGLang cookbook calls it "same architecture". It is a separate model, not a variant of this family, and its configuration was not inspected.

[mistral-small-4-HUB-SEARCH](https://huggingface.co/api/models?search=Mistral-Small-4&limit=200&sort=downloads)

## Kernel and parallelism constraints

- **Attention backends on B300 (SM103), vLLM v0.35.0 (source inspection):**
  - `FLASH_ATTN_MLA.supports_compute_capability` returns `capability.major == 9`, so the card's FP8 flag `--attention-backend FLASH_ATTN_MLA` does not apply to B300.
  - The SM10x MLA priority order begins `FLASHINFER_MLA`, `TOKENSPEED_MLA`, `CUTLASS_MLA`.
  - `FLASHINFER_MLA` requires `qk_nope_head_dim` ∈ {64, 128, 192}, which 64 satisfies. Its trtllm-gen decode head check (`num_heads % min(num_heads, tile)`) passes for 32, 16, 8 and 4 heads per rank, which covers TP1, TP2, TP4 and TP8.
  - `CUTLASS_MLA` fixes `D_latent = 512` and therefore does not match a 256-element latent.
  - `TRITON_MLA` (the NVFP4 card's choice) reports support for every compute capability.
  - The pinned FlashInfer `0.7.6.post1` (`f0f9df2bc4f0`) lists `smaller_mla_dimensions` (`kv_lora_rank 256`, `qk_rope 64`, `qk_nope 64`, `v 128`) as a supported MLA shape.
- **Attention backends on B300, SGLang v1.0.0 (source inspection):**
  - When no attention backend is given, the DeepSeek-V2 override registered for `PixtralForConditionalGeneration` and `MistralLarge3ForCausalLM` sets `attention_backend trtllm_mla` if `get_platform().is_sm100` is true (lines 198-206). `is_sm100` maps to `is_sm100_supported()` (`runtime_context.py` line 1852), which tests compute-capability major 10 and CUDA ≥ 12.8 (`utils/device.py` lines 281-291, 319-322). SM103 has major 10, so the default is `trtllm_mla` on B300. Whether `trtllm_mla` supports `kv_lora_rank 256` was not verified. The candidates here pass `flashinfer` explicitly. [mistral-small-4-SGLANG-DSV2-OVERRIDE](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/model_overrides/deepseek_v2.py) [mistral-small-4-SGLANG-RUNTIME-CONTEXT](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/runtime_context.py) [mistral-small-4-SGLANG-DEVICE](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/utils/device.py)
  - The cookbook appends `--attention-backend flashinfer` for B300 only and gives no reason.
  - SGLang pins `flashinfer_python[cu13]==0.7.4`, whose `mla/_utils.py` also lists `smaller_mla_dimensions`.
- **Static FP8 scales:** each linear has one weight scale and one activation scale. The scales do not depend on the TP partition, so TP1, TP2, TP4 and TP8 all slice weights without requantization. The sampled layers carry one activation scale shared by all experts, so an engine that keeps one input scale per fused MoE layer loses nothing on those layers. Layers other than 0, 17 and 35 were not checked.
- **NVFP4 group scales:** groups of 16 run along the input dimension (4,096 for `w1`/`w3`, 2,048 for `w2`). A `w2` TP split leaves 2,048 / TP input columns per rank, which is divisible by 16 for TP ≤ 128. Kernel tile constraints for the NVFP4 MoE path on SM103 were not inspected.
- **MLA and TP:** 32 heads split evenly at TP1–TP8. The latent cache is not divided by TP (see [architecture](architecture.md#memory-and-performance-consequences)).
