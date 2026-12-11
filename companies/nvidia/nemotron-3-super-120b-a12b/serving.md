# Nemotron 3 Super 120B A12B: serving decisions on 8×B300 under KServe

**Reviewed 2026-12-11 UTC.** KServe is the mandatory deployment layer; its installed version, resource kind and runtime integration are unknown. Engine statements below come from source inspection at vLLM `v0.35.0` (`4cc0dd4cb9`) and SGLang `v1.0.0` (`168f85b3a1`), the publisher cards at the pinned revisions, the vLLM recipe pages and the SGLang cookbook page retrieved on 2026-12-11. Recipe renderings and the cookbook are unversioned web pages (response hashes in the source registry), not artifacts of the engine tags. Nothing was executed on B300; every configuration is a candidate with `tested_on_target: false`.

## Engine support matrix

| Item | vLLM `v0.35.0` (stable) | SGLang `v1.0.0` (stable) |
| --- | --- | --- |
| Target architecture | `NemotronHForCausalLM` → `nemotron_h` registered; class implements `IsHybrid`, `SupportsPP`, `SupportsQuant`, `MixtureOfExperts`, `SupportsEagle`/`SupportsEagle3` | `models/nemotron_h.py` `EntryClass` = `NemotronHForCausalLM`, `NemotronHPuzzleForCausalLM` |
| BF16 | Unquantized path | Unquantized path |
| FP8 export (`quant_algo: FP8`) | `ModelOptFp8Config`; routed experts `ModelOptFp8MoEMethod`; KV scales via `ModelOptKVCacheMethod` | Auto-detected as `modelopt_fp8` from `config.json` `quantization_config` |
| NVFP4 export (`MIXED_PRECISION`) | `ModelOptMixedPrecisionConfig` (`modelopt_mixed`), per-prefix lookup in `quantized_layers` | Auto-detected as `modelopt_mixed`; the `nemotron_h_nvfp4_layout.py` phase layout is opt-in (`SGLANG_OPT_SM120_NVFP4_PHASE_LAYOUT`, default `False`); the SM120 prefill paths in `nemotron_h.py` require `is_sm120()` (capability 12.0) and are disabled on SM103 by source |
| Built-in MTP head | `--speculative-config '{"method":"mtp",...}'` maps `nemotron_h` with `num_nextn_predict_layers > 0` to `NemotronHMTPModel`; `NemotronHMultiTokenPredictor` asserts exactly one MTP layer, its `forward` takes no step index, and embeddings and `lm_head` come from the target (`has_own_embed_tokens = False`, `has_own_lm_head = False`); without `"model"`, `MTPSpeculatorConfig.default_model` returns the target repository and copies its quantization (`mtp/config.py` lines 42–55), but the draft revision comes only from the speculative config's `"revision"` | `NemotronHForCausalLMMTP` (`models/nemotron_h_mtp.py`); a draft config with `NemotronHForCausalLM` is rewritten to `NemotronHForCausalLMMTP`. `NemotronHForCausalLM` is not in the list for which `_handle_eagle_family` sets the draft path to the target (`speculative_hook.py` lines 1313–1350), and that hook rejects no unset path; the draft worker then falls back to the target path and revision (`tp_worker.py` lines 471–485, `model_config.py` lines 1089–1092; static reading, not executed) |
| Separate MTPv2 head | `"model"` / `"revision"` keys of `--speculative-config`; `get_draft_quant_config` builds the draft quantization from the draft model config; with `"model"` set, `MTPSpeculatorConfig.default_model` (which copies the target repository and quantization for the built-in head) is not used, and `_get_quantization_config` returns `None` because the MTPv2 config has no quantization, so the draft loads as BF16 (source inspection; not executed) | `--speculative-draft-model-path` / `--speculative-draft-model-revision`; standalone checkpoints without `lm_head` share the target head |
| Mamba SSM cache dtype | `--mamba-ssm-cache-dtype` (`auto` → `float32` from `config.json`) | `--mamba-ssm-dtype` (applied by setting `SGLANG_MAMBA_SSM_DTYPE`, `arg_groups/serving_hook.py` lines 345–346; precedence env > `config.mamba_ssm_dtype` > `float32`, `configs/mamba_utils.py` lines 70–103; this config names the field `mamba_ssm_cache_dtype`, so the default `float32` applies; conv state `bfloat16` via `SGLANG_MAMBA_CONV_DTYPE`) |
| Prefix caching with Mamba | On by default; `mamba_block_size = block_size`; attention block raised to cover one Mamba page (≈ 8,312 tokens at TP1, FP8 KV, `float32` SSM; derived) | `NemotronHForCausalLM` is in `_MAMBA_RADIX_CACHE_ARCHS` and `_MAMBA_EXTRA_BUFFER_ARCHS`; `--mamba-radix-cache-strategy auto` resolves to `extra_buffer` when the overlap schedule or paging is on and the linear-attention backend is Triton, else `no_buffer` (which disables the overlap schedule) |
| Reasoning parser | `nemotron_v3` registered (`NemotronV3Parser`, swaps reasoning into content when `enable_thinking=False` or `force_nonempty_content=True` and content is empty) | `nemotron_3` → `Nemotron3Detector` |
| Tool parser | `qwen3_coder` registered | `qwen3_coder` in `TOOL_CALL_PARSER_NAMES` |
| Card flags not defined at the tag | `--swap-space` (no definition in `engine/arg_utils.py` or `config/cache.py`) | `--disable-piecewise-cuda-graph` (the string `piecewise` occurs in no `arg_groups` field file and not in `server_args.py`; not in `REMOVED_FLAGS`); the card's `--tp` resolves to `--tp-size` by argparse prefix matching (`prepare_server_args`, `server_args.py` lines 777–794; static reading, not executed); candidates use the explicit `--tp-size`. Under the same `parse_args` call an unknown flag is an error (static reading, not executed) |

TensorRT-LLM commands on the cards are outside the atlas deployment scope (KServe with vLLM or SGLang).

## Translation of publisher commands to the stable releases

| Card / recipe instruction | Status at the pinned engine commit | Candidate treatment |
| --- | --- | --- |
| vLLM `--swap-space 0` (all three cards) | Not defined in vLLM `v0.35.0` | Omitted |
| vLLM `--enable-expert-parallel` (BF16 TP8, FP8 TP4) | Defined; the cards' B200/B300 notes remove it (BF16 TP2, FP8 TP1) | Omitted |
| vLLM `--reasoning-parser-plugin …/super_v3_reasoning_parser.py --reasoning-parser super_v3` (NVFP4 card) | `--reasoning-parser-plugin` defined; plugin import not executed | Replaced by built-in `nemotron_v3`, which the BF16/FP8 cards and the vLLM recipe use |
| vLLM `--mamba-ssm-cache-dtype float16` (NVFP4 card) vs `float32` (BF16/FP8 cards; vLLM recipe DGX Spark/RTX examples) | Both values defined; vLLM documents `float32` as the only value "known to have no accuracy issues by default" | `float32` baseline; `float16` as a separate candidate |
| vLLM `--kv-cache-dtype fp8` | Defined; FP8/NVFP4 exports carry `k_scale`/`v_scale` for the 8 backbone attention layers; the BF16 export carries none | Kept for all variants |
| vLLM recipe B300 renderings: BF16 `--tensor-parallel-size 8`; FP8 and NVFP4 `--tensor-parallel-size 1`; NVFP4 without `--kv-cache-dtype fp8` | Recipe default strategy `single_node_tp`; the BF16 card's B300 note says TP2 | BF16 TP2 per the card; FP8/NVFP4 TP1 |
| vLLM recipe `spec_decoding`: `{"method":"mtp","num_speculative_tokens":3}` | `method`, `num_speculative_tokens`, `model`, `revision` are `SpeculativeConfig` fields; the draft `ModelConfig` takes `revision` from the speculative config, not from `--revision` (`v1/worker/gpu/spec_decode/speculator_config.py` line 250) | Built-in head adds `"revision"` with the target pin (the rendering has none); MTPv2 adds `model` and `revision` |
| SGLang `--quantization modelopt_fp4` (NVFP4 card) | Resolves to `modelopt_mixed` through the override loop (see [precision](precision.md#kernel-and-parallelism-constraints)) | Omitted |
| SGLang `--tp N --ep N` | `--tp` resolves to `--tp-size` by argparse prefix matching (static reading, not executed); `--ep` is a declared alias of `ep_size` | Explicit `--tp-size 1` (EP not set at TP1) |
| SGLang `--kv-cache-dtype fp8_e4m3` (cookbook tip) | `fp8_e4m3` in `BUILT_IN_KV_CACHE_DTYPES` | Kept for FP8 and NVFP4 |
| Long context: `VLLM_ALLOW_LONG_MAX_MODEL_LEN=1 --max-model-len 1048576`; `SGLANG_ALLOW_OVERWRITE_LONGER_CONTEXT_LEN=1 --context-length 1048576` | Both environment variables defined | Not in the baselines; `config.json` limit 262,144 retained |

## Topology and optimization rationale

**Mechanism.** 80 of 88 layers keep no per-token cache; per-token KV is 4,096 B (FP8) over 8 attention layers; each request carries a fixed 170,229,760 B `float32` Mamba state ([architecture](architecture.md#memory-and-performance-consequences)). The 2 KV heads shard only up to TP2.

**Implementation.** On one 8×B300 node:

| Candidate topology | Replicas | Weights per GPU (tensor data) | Rationale | Cost |
| --- | ---: | --- | --- | --- |
| FP8, TP1 | 8 | 122.45 GB target (+ 5.88 GB BF16 MTP when speculating) | Card: "The FP8 checkpoint fits on a single GPU" (B200/B300); no collectives; per-tensor static W8A8 | 1.78× the routed-expert bytes of NVFP4 (112.74 GB vs 63.42 GB) |
| NVFP4, TP1 | 8 | 74.41 GB target (+ 5.88 GB MTP) | Smallest footprint; ≈ 185 GB headroom per GPU before activations at the cards' `--gpu-memory-utilization 0.9` (derived; see the note below the table) | Mixed NVFP4/FP8/BF16 kernels; NVFP4 dispatch on SM103 unverified |
| BF16, TP2 | 4 | ≈ 120.7 GB per GPU if evenly split (derived) | Card B200/B300 note; unquantized reference for quality comparison | Collectives in every layer; half the replica count |

`--gpu-memory-utilization`: the cards pass `0.9` (written for vLLM 0.18.1/0.20.0). In vLLM `v0.35.0` the unset default is `1.0` with the extensible KV cache and `0.92` otherwise (`config/cache.py` lines 186, 230–231, 493–499), and the docstring advises leaving it unset with the extensible KV cache unless something needs memory vLLM does not measure; a lower value takes memory from the KV cache. Which mode applies to this hybrid model was not traced. Only the card-derived `nvfp4.vllm.fp16-ssm` candidate keeps `0.9`; the other vLLM candidates leave the flag unset.

**Constraints.**
- TP above 2 replicates KV heads, so TP4/TP8 spend HBM on duplicated KV and add collectives without reducing KV per rank below `1/2` of the total.
- The MTP head and MTPv2 are stored in BF16 in every repository (FP8 exclude list contains `mtp*`; NVFP4 `quantized_layers` contains no `mtp.*` entry; MTPv2 has no `quantization_config`). For the built-in head with the FP8 target, vLLM splits the `mtp*` exclusion into `mtp` and `mtp.*` (`modelopt.py` lines 305–324), the draft mapper only strips `language_model.` (`nemotron_h_mtp.py` line 349), and the draft layers are built under the prefix `mtp.layers.N` (lines 277, 379–383), so `is_layer_excluded` matches and the draft linears load unquantized while attention keeps `ModelOptKVCacheMethod` (`modelopt.py` lines 270–281; source inspection, not executed). A draft step at batch 1 reads `247,506,944 B` (MTP tensors other than routed experts) `+ 22 × 11,010,048 B` (routed experts) `= 489,728,000 B ≈ 0.49 GB`, plus the shared `1,073,741,824 B` BF16 `lm_head` (derived from the BF16 headers; the MTPv2 tensors have the same shapes and dtypes), against ≈ 13.5 GB (FP8) or ≈ 12.6 GB (NVFP4) for a target step.
- With prefix caching, vLLM aligns the attention and Mamba blocks to one Mamba page (≈ 8,320 tokens derived). At the default `--prefix-match-unit` (unset) and `prefix_cache_retention_interval: 0`, hits are block-granular and Mamba checkpoints are kept at the prompt tail and the latest replay boundary. Shared-prefix junction checkpoints require `--enable-mamba-shared-prefix-checkpoint` together with a `--prefix-match-unit` smaller than the Mamba block. Setting `--prefix-match-unit` to a divisor of the block size enables sub-block hits (`kv_cache_utils.partial_hash_hits_enabled`); not executed.
- MTPv2 is documented for a maximum context of 262,144 tokens; the post-trained `config.json` uses the same limit.

**Optimization rationale.**
1. Start from target-only TP1 FP8 and NVFP4 replicas to isolate quantized-kernel behaviour and Mamba-state dtype effects.
2. Add the built-in MTP head (`num_speculative_tokens: 3`, the recipe value), then MTPv2. The MTPv2 card reports mean acceptance length 3.45 (built-in) → 4.31 (MTPv2) on the SPEED-Bench qualitative split at draft length 7, temperature 0 (publisher claim; the card names vLLM and "NVIDIA Hopper and Blackwell GPUs" in its Inference section and does not state the target precision used). Acceptance per FP8 or NVFP4 target is not published.
3. Compare `float32` and `float16` SSM state on NVFP4: `float16` halves the SSM part of the per-request Mamba state (`40 × 128 × 64 × 128 × 2 B = 83,886,080 B` saved) at an accuracy risk that vLLM's source comment flags. vLLM also defines `--enable-mamba-cache-stochastic-rounding`, which requires `--mamba-ssm-cache-dtype float16` and, with the Triton Mamba backend, `is_device_capability_family(100)`, which accepts any compute capability 10.x and therefore SM103 (source inspection; not executed); no stochastic-rounding candidate is listed.
4. Use BF16 TP2 only as the quality anchor.

**Evidence.** Card deployment sections (`nemotron-3-super-CARD`, `-FP8-CARD`, `-NVFP4-CARD`), MTPv2 card (`nemotron-3-super-MTPV2-CARD`), vLLM recipe B300 renderings (`nemotron-3-super-VLLM-RECIPE-B300`), SGLang cookbook (`nemotron-3-super-SGLANG-COOKBOOK`) and the engine source IDs listed in [sources](sources.md).

## Guardrails under KServe

- Pin the model revision (`--revision`), the draft revision (`"revision"` in `--speculative-config`, also for the built-in head, whose draft config is otherwise resolved at the repository's default branch; `--speculative-draft-model-revision` in SGLang) and the engine image by digest.
- `--trust-remote-code` makes Transformers execute the repository's `configuration_nemotron_h.py`; serve from a snapshot at the pinned revision so the executed code matches the reviewed file hashes. MTPv2 ships its own `configuration_nemotron_h.py` (13,669 B, `2b3ce37a…`), which is also executed when it is loaded as the draft.
- Confirm that the KServe runtime passes the `--speculative-config` JSON as one argument without re-quoting.
- Apply generation limits at the gateway: the chat template enables reasoning by default (`enable_thinking`), and clients can pass `chat_template_kwargs` (`enable_thinking`, `low_effort`, `force_nonempty_content`) per the card.
- Recommended sampling per the cards and `generation_config.json`: `temperature 1.0`, `top_p 0.95`.
- Do not apply results from one repository to another without matching file hashes: the NVFP4 repository ships a different `super_v3_reasoning_parser.py`.

## Missing measurements

Load success and resolved kernels for each export on SM103 (FP8 per-tensor GEMM and MoE, NVFP4 grouped GEMM, mixed FP8/BF16 Mamba projections); vLLM startup values for block size and Mamba cache slots; accuracy of FP8 and NVFP4 against BF16 TP2 on a fixed suite at `float32` and `float16` SSM state; MTP and MTPv2 acceptance length and end-to-end latency per target precision and draft length; prefix-cache hit rate at the aligned block size on multi-turn traffic; SGLang MTP with the Mamba radix cache (`extra_buffer`) and overlap schedule on this model; KServe cold-start time; behaviour above 262,144 tokens.

[Return to the model overview](README.md)
