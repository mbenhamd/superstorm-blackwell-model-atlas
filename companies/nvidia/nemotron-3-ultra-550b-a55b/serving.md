# Nemotron 3 Ultra 550B A55B: serving decisions on 8×B300 under KServe

**Checked 2026-12-11 UTC.** All deployment recommendations assume the mandatory KServe platform; the installed KServe version, resource kind and runtime integration are unknown. The latest stable releases were rechecked the same day: vLLM `v0.35.0` (published 2026-12-08), SGLang `v1.0.0` (2026-12-04, tag object `c7703591a5` → commit `168f85b3a1`), and KServe `v0.21.0` (`v0.22.0-rc1`, published 2026-12-09, is a prerelease). No B300 run was executed for this report. Every configuration below is a **candidate** with `tested_on_target: false`.

## Engine support matrix

| Engine / channel | Observed identity | NemotronH status at the pinned commit | Practical status on 8×B300 under KServe |
| --- | --- | --- | --- |
| **vLLM `v0.35.0`** | Tag commit `4cc0dd4cb9`; image `vllm/vllm-openai:v0.35.0@sha256:626d4b15…` | `NemotronHForCausalLM` → `nemotron_h.py` (`registry.py:184`); `NemotronHMTPModel` → `nemotron_h_mtp.py` (`registry.py:762`). LatentMoE (`ReplicatedLinear` latent projections, non-gated `relu2` experts, sigmoid router with correction bias), `modelopt_mixed` quantization, FP8 KV scales, MTP draft and both parsers (`nemotron_v3`, `qwen3_coder`) are present in source | **Primary candidate** for both checkpoints. Every engine flag in the cards' vLLM commands and the recipe was found in `engine/arg_utils.py` or `entrypoints/common/cli_args.py` at `v0.35.0` (lines in the fragment notes; `--host`/`--port` are `FrontendArgs` fields, `cli_args.py:303,305`). The card's `"method": "nemotron_h_mtp"` is accepted but rewritten to `"mtp"` with a deprecation log (`config/speculative.py:1506–1510`). The `pass_config.fuse_allreduce_rms` key inside the multi-node `--compilation-config` was not checked |
| **SGLang `v1.0.0`** | Tag commit `168f85b3a1`; image index `lmsysorg/sglang:v1.0.0@sha256:02dea624…`. The image index was updated on 2026-12-01, before the release publication; its embedded SGLang commit was not verified against `168f85b3a1` (`D09-SGLANG-V100-IMG`) | `nemotron_h.py` (`EntryClass = [NemotronHForCausalLM, NemotronHPuzzleForCausalLM]`), `nemotron_h_mtp.py` (`NemotronHForCausalLMMTP`), `configs/nemotron_h.py` reading `layers_block_type`/`mtp_layers_block_type`; `ModelOptMixedPrecisionConfig` for `MIXED_PRECISION`; `NemotronHForCausalLM` listed in the Mamba radix-cache, `extra_buffer` and FlashInfer all-reduce-fusion sets (`arg_groups/overrides.py:391, 429, 1084`) | **Challenger candidate.** The SGLang cookbook at the `v1.0.0` tag lists NVFP4 on B300 at TP4 and TP8 and BF16 on B300 at TP8 as verified tuples. The card commands (written for `v0.5.12.post1`/`v0.5.13`) contain flags that `v1.0.0` does not define; use the translation below |
| vLLM `main` / SGLang `main` | vLLM `main` `61fffbc9c8` (2026-12-11T09:42Z); SGLang `main` `349b33f8eb` (2026-12-11T09:59Z) | Model code not inspected on `main` | Not needed: both stable releases contain the model. The SGLang cookbook on `main` (blob `36f9e71e`, unchanged between `2bff9ed863` and `349b33f8eb`) differs from the tag only by a `modalities: [text]` front-matter line (commit `ae39f65932`, 2026-12-02) |

TensorRT-LLM `1.3.0rc17` is documented in both cards. It is outside the KServe + vLLM/SGLang scope of this atlas and is not evaluated here.

## Weight residency on 8×B300

Per-rank residency = `sharded bytes / TP + replicated bytes`. Sharded in vLLM (source):

- routed experts (`FusedMoE`, TP-split or EP-distributed), including the MTP experts;
- Mamba-2 `in_proj`/`conv1d` (`MergedColumnParallelLinear`), `A`/`D`/`dt_bias` and `out_proj` (`RowParallelLinear`) (`mamba_mixer2.py:356–369, 491–508`);
- shared experts (`ColumnParallelLinear`/`RowParallelLinear`, `nemotron_h.py:112–120`);
- `qkv_proj`/`o_proj` (`nemotron_h.py:463–472`);
- embedding and `lm_head` (vocab-parallel);
- MTP `eh_proj` (`ColumnParallelLinear`).

MambaMixer2 requires `n_groups % tp_size == 0` or `n_groups == 1` (`mamba_mixer2.py:327`), so `n_groups: 8` admits TP 1, 2, 4 or 8. Replicated: latent projections (`ReplicatedLinear`), router (`GateLinear`), block norms, quantization scalars, and one of the two KV heads per rank. The router is counted at its BF16 resident size, since vLLM casts it to the model dtype on SM90/SM100-family devices (see [precision](precision.md#kernel-and-parallelism-constraints)). Budget reference: 288 GB nominal per GPU (`hardware/B300-8GPU.md`); `0.90 × 288 GB = 259.2 GB` (nominal 288 GB; device-reported total not observed). vLLM defines `--gpu-memory-utilization` as "the fraction of GPU memory to be used for the model executor" (`config/cache.py:220–222`); the device-reported total on B300 was not measured.

| Checkpoint, scope | TP | Per-rank weights | Left at 0.90 × 288 GB | Replicas per node |
| --- | ---: | ---: | ---: | ---: |
| NVFP4, target only | 8 | 44,391,909,984 B (44.39 GB) | 214.81 GB | 1 |
| NVFP4, + MTP | 8 | 47,265,092,192 B (47.27 GB) | 211.93 GB | 1 |
| NVFP4, target only | 4 | 85,107,330,656 B (85.11 GB) | 174.09 GB | 2 |
| NVFP4, + MTP | 4 | 90,773,919,328 B (90.77 GB) | 168.43 GB | 2 |
| NVFP4, + MTP | 2 | 177,791,573,600 B (177.79 GB) | 81.41 GB | 4 (arithmetic only; no published or cookbook-verified TP2 tuple) |
| BF16, + MTP | 8 | 143,410,727,936 B (143.41 GB) | 115.79 GB | 1 |
| BF16, + MTP | 4 | 283,065,585,664 B (283.07 GB) | **−23.87 GB** | rejected (exceeds the budget; 4.93 GB under nominal capacity) |
| RedHat FP8-dynamic, + MTP (third party) | 8 | ≈ 72.23 GB (scale placement approximated; third-party checkpoint) | 186.97 GB | 1 |
| RedHat FP8-dynamic, + MTP (third party) | 4 | ≈ 142.37 GB (scale placement approximated; third-party checkpoint) | 116.83 GB | 2 |

Derivation for NVFP4 + MTP at TP4: sharded 348,070,617,088 B / 4 = 87,017,654,272; replicated 3,701,739,104 B (latent projections 3,288,334,336 including MTP; router weights 411,041,792 BF16 including MTP; router biases 100,352; norms 1,867,776; quantization scalars 394,848); KV-head half 54,525,952 B. Sum 90,773,919,328 B. The F32 on-disk router would add 402,653,184 B per rank if an engine kept it in FP32. Excluded: CUDA graphs, activations, workspaces, NCCL buffers, KV/Mamba cache.

## Topology and optimization rationale

- **Mechanism → implementation.** 92% of parameters are routed experts, and the NVFP4 export stores them at 4.5 bits per weight. With the remaining tensors in FP8/BF16, total weights are 352.3 GB instead of 1,121 GB. KV state is 3,072 B/token/rank in FP8 and Mamba-2 state ≈ 0.10 GB/request/rank at TP4 (see [architecture](architecture.md#memory-and-performance-consequences)), so after weights a TP4 rank keeps ≈ 168 GB for cache and runtime at a 0.90 fraction.
- **Primary KServe layout: NVFP4, vLLM `v0.35.0`, two TP4 replicas with expert parallelism.**
  - The NVFP4 card's single-node command is TP4 with `--enable-expert-parallel`, and the SGLang cookbook lists NVFP4 B300 TP4 as verified. The vLLM recipe marks only `b200` as verified hardware.
  - Two independent 4-GPU replicas give two scheduling domains instead of one, and each replica's collectives span 4 ranks instead of 8.
  - The replicated latent projections and router make TP8 less efficient per rank. Per-rank weight traffic at batch 1 falls only from 15.21 GB/token (TP4 + EP4; mean over ranks, the most-loaded rank reads more at batch 1 because the router places the 22 active experts) to 9.44 GB/token (TP8 without EP), 38% (derived).
- **Latency comparator: NVFP4, one TP8 replica.** The vLLM recipe's NVFP4 launch uses `--tensor-parallel-size 8`, and the SGLang cookbook lists NVFP4 B300 TP8 as a verified tuple. Compare it with 2 × TP4 at equal offered load, measuring time to first token, inter-token latency and goodput.
- **Accuracy reference: BF16, one TP8 replica.** BF16 fits only at TP8 on one node. Use it to measure the NVFP4 accuracy delta on the target workload; the publisher's own BF16-vs-NVFP4 table is not a substitute.
- **Mamba state precision.** Start from the recipe and the engine default: FP32 SSM state, triton backend. Treat the card's FP16 SSM state with FlashInfer and stochastic rounding (`--mamba-ssm-cache-dtype float16 --mamba-backend flashinfer --enable-mamba-cache-stochastic-rounding --mamba-cache-philox-rounds 5`) as a second step. The variant halves the SSM state (8 MiB → 4 MiB per layer per request, logical). Any speed benefit of the FlashInfer path is unmeasured. Its cost is a precision change that vLLM's own default comment flags ("Only `float32` is known to have no accuracy issues by default").
- **KV format.** FP8: `--kv-cache-dtype fp8` in vLLM, `fp8_e4m3` in SGLang. The export declares `kv_cache_quant_algo: FP8` and stores per-layer `k_scale`/`v_scale`; vLLM attaches `ModelOptKVCacheMethod` to attention when a KV algorithm is present (`ModelOptMixedPrecisionConfig.get_quant_method`, `modelopt.py:2413–2421`; class at `:210`). The SGLang scale-loading path was not traced. Do not use the NVFP4 card's "NVFP4 KV caching" sentence as a basis for an NVFP4 KV configuration: the export ships FP8 KV scales only.
- **Context.** Keep `--max-model-len 262144` (configured limit). Treat 1,048,576 tokens (`VLLM_ALLOW_LONG_MAX_MODEL_LEN=1`) as a separate qualification: accuracy, prefill time and attention-score FLOPs (≈ 3.7× the weight FLOPs per decoded token at 1M, derived) have not been measured.

### Speculative decoding

- **Bundled MTP (native).**
  - vLLM: `--speculative-config '{"method":"mtp","num_speculative_tokens":5,"revision":"<target pin>"}'`. The recipe has `method` and `num_speculative_tokens`; the candidates add `revision`. The card's `nemotron_h_mtp` spelling maps to the same path.
  - vLLM draft revision (source inspection only, not executed): with `method` `mtp` and no `model`, `MTPSpeculatorConfig.default_model` returns `target.model_weights or target.model` (`v1/worker/gpu/spec_decode/mtp/config.py:43–55`), so the draft defaults to the target repository. Its revision is not copied: `create_speculative_config` adds only `target_model_config` and `target_parallel_config` to the JSON (`engine/arg_utils.py:2143–2181`), and the draft `ModelConfig` is built with `revision=spec.revision` (`v1/worker/gpu/spec_decode/speculator_config.py:250`; MTP inherits that `configure` through `EagleSpeculatorConfig`, `eagle/config.py:34`). `SpeculativeConfig.revision` defaults to `None`, "the default version" (`config/speculative.py:519–521`). Without the key, the draft would resolve from the default branch, not the pin. Each vLLM MTP candidate therefore sets `revision` to its own target pin: `02462641f13d3af838b904f48195b9bb8a1e4ebc` (NVFP4) or `77df655d5e9f8362164ed14dd8b48f8bce657498` (BF16).
  - SGLang: `--speculative-algorithm EAGLE --speculative-num-steps 5 --speculative-eagle-topk 1 --speculative-num-draft-tokens 6`, as in the NVFP4 card and the cookbook generator. The BF16 card uses 5 draft tokens.
  - SGLang draft resolution (source inspection only, not executed):
    - The draft worker calls `ModelConfig.from_server_args` with `speculative_draft_model_path` and `speculative_draft_model_revision` (`managers/tp_worker.py:471–485`). Both are unset when `--speculative-draft-model-path` is not given: `speculative_draft_model_revision` defaults to `None` (`arg_groups/fields/spec.py:48–51`), and it is set to `main` only when a draft path is given (`arg_groups/speculative_hook.py:131–141`).
    - `from_server_args` falls back to `--model-path` and `--revision` (`model_path or cfg.model_path`, `model_revision or cfg.revision`, `configs/model_config.py:1089–1092`). No caller of `register_model_config_factory` was found under `python/sglang/srt`, so this default factory applies.
    - The draft architecture `NemotronHForCausalLM` is rewritten to `NemotronHForCausalLMMTP` with `num_nextn_predict_layers = 1` (`configs/model_config.py:1347–1352`). The default loader reads weights from `ModelConfig.model_path` and `ModelConfig.revision` (`model_loader/loader.py:462–466, 802–809`).
    - `NemotronHForCausalLM` is not in the list for which `_handle_eagle_family` sets the draft path and revision explicitly (`arg_groups/speculative_hook.py:1313–1340`), and that handler does not require a draft path for it.
    - So the draft inherits the target pin through `--revision`, and the SGLang candidates do not add `--speculative-draft-model-revision`. A start-up log showing the `mtp.*` weights loaded from the pinned snapshot would confirm the full path.
  - The MTP experts stay BF16 in the NVFP4 export.
  - Derived cost: each draft step reads ≈ 4.03 GB at batch 1, and 5 steps ≈ 40% of a target step. The gain depends on measured acceptance, which no source reports for B300.
- **DFlash drafter (third party).**
  - `RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-speculator.dflash@f9e73643a2dc` was trained against the RedHat FP8-dynamic verifier (aux layers 7/47/88, 7 speculative tokens, B200 validation per its card).
  - vLLM `v0.35.0` registers `DFlashDraftModel` (`registry.py:688`), and `NemotronHForCausalLM` implements `SupportsEagle3`.
  - Pairing it with the NVIDIA NVFP4 target is unqualified. Record it as a candidate drafter only.

### Translation of publisher commands to the stable releases

| Card / recipe item | vLLM `v0.35.0` | SGLang `v1.0.0` |
| --- | --- | --- |
| `--trust-remote-code` | Flag exists (`arg_utils.py:975`). Neither pinned `config.json` nor `tokenizer_config.json` has `auto_map`, so no repository code is loaded for the model class; omitted from candidates | Field exists (`fields/model.py:105`); omitted for the same reason |
| Reasoning parser | `nemotron_v3` → `NemotronV3ParserReasoningAdapter` (`reasoning/__init__.py:143`). `parser/nemotron_v3.py` already moves reasoning into content when `enable_thinking` is false or `force_nonempty_content` is true, the behaviour of the repository's `ultra_v3_reasoning_parser.py` plugin. No card command references the plugin | `--reasoning-parser nemotron_3` (flag `server_args.py:393`; name `parser/reasoning_parser_names.py:35`). **`nemotron_v3` (BF16 card) is not a v1.0.0 choice** |
| Tool parser | `--enable-auto-tool-choice --tool-call-parser qwen3_coder` (`entrypoints/common/cli_args.py:124,130`; `tool_parsers/__init__.py:206`) | `--tool-call-parser qwen3_coder` (flag `server_args.py:403`; name `function_call/parser_names.py:39`) |
| MTP | `method: mtp` (card `nemotron_h_mtp` is deprecated → `mtp`), plus `revision: <target pin>` (`config/speculative.py:519`; without it the draft uses the default branch, `speculator_config.py:250`) | `EAGLE` + steps/topk/draft-tokens flags (`fields/spec.py:32,59,63,67`); the draft inherits `--revision` without a draft path (`configs/model_config.py:1089–1092`) |
| Mamba scheduling | n/a | Card `--mamba-scheduler-strategy {extra_buffer,no_buffer}` is **not defined** in v1.0.0. Use `--mamba-radix-cache-strategy extra_buffer` (`fields/exec_.py:592`), as the v1.0.0 cookbook does |
| `--disable-piecewise-cuda-graph` (BF16 card) | n/a | **Not defined** in v1.0.0; dropped. `--disable-prefill-cuda-graph` exists (`fields/exec_.py:752`) but is not an established equivalent |
| `SGLANG_DISABLE_DEEP_GEMM=1` (BF16 card) | n/a | Not registered in v1.0.0 `environ.py` (only `SGLANG_ENABLE_JIT_DEEPGEMM` and related); effect unknown, not used |
| `VLLM_FLASHINFER_MOE_BACKEND` (card hint) | Not defined in v0.35.0 `envs.py`; MoE backend selection is `--moe-backend` (`arg_utils.py:1884`); left at default | n/a |
| `VLLM_FLASHINFER_ALLREDUCE_BACKEND=trtllm` (card hint) | Defined (`envs.py:241, 1955`; `auto`/`trtllm`/`mnnvl`); not used, effect unmeasured | n/a |
| `VLLM_WORKER_MULTIPROC_METHOD=spawn` (cards) | Defined (`envs.py:68, 955`; default `fork`); kept only in the card-parity candidate | n/a |
| `--mamba-backend flashinfer` (NVFP4 card SGLang command) | Covered by `nvfp4.vllm.tp4-ep-mtp-fp16state` | Defined (`fields/exec_.py:545`, default `triton`; help: "requires FlashInfer with Mamba support"). The cookbook recommends it "for better performance" (`Nemotron3-Ultra.mdx:67`). Kept out of the SGLang challenger baseline (default triton path) and tested as the separate arm `nvfp4.sglang.tp4-ep4-mtp-fimamba`; the benefit is unmeasured |
| `--model-loader-extra-config '{"enable_multithread_load": true, "num_threads": 96}'` | Flag exists (`arg_utils.py:1100`); the two keys were not traced in the v0.35.0 loader; omitted | n/a |
| `SAFETENSORS_FAST_GPU=1`, `NVIDIA_TF32_OVERRIDE=1` | Not defined in v0.35.0 `envs.py`; consumed outside vLLM's environment registry if at all; effect not verified; omitted | Not defined in v1.0.0 `environ.py`; omitted |
| Long context | `VLLM_ALLOW_LONG_MAX_MODEL_LEN` (`envs.py:111`, read at `:1148`) | `SGLANG_ALLOW_OVERWRITE_LONGER_CONTEXT_LEN` (`environ.py:342`) |
| Attention backend | default | `--attention-backend trtllm_mha` (`fields/exec_.py:225`; choice `arg_groups/choices.py:102`) on Blackwell (cookbook: "The flashinfer default breaks the overlap scheduler on Blackwell, so `trtllm_mha` is required there") |

### Candidate configurations (catalog IDs)

All are `status: candidate`, `tested_on_target: false`, context cap 262,144. Image digests: vLLM `vllm/vllm-openai:v0.35.0@sha256:626d4b152473…`, SGLang `lmsysorg/sglang:v1.0.0@sha256:02dea624d027…` (image index). KServe supplies the model location, host and port.

| ID suffix (`nemotron-3-ultra-550b-a55b.…`) | GPUs | Derivation | Purpose |
| --- | ---: | --- | --- |
| `nvfp4.vllm.tp4-ep` | 4 | Recipe `base_args`, `--trust-remote-code` and `--served-model-name` removed; TP4 + `--enable-expert-parallel` from the NVFP4 card; reasoning/tool features from the recipe | Target-only control (2 replicas per node) |
| `nvfp4.vllm.tp4-ep-mtp` | 4 | Above + recipe `spec_decoding` (`{"method":"mtp","num_speculative_tokens":5}`) with `"revision"` set to the NVFP4 pin | Primary candidate |
| `nvfp4.vllm.tp8-mtp` | 8 | Recipe guide launch command (NVFP4, TP8, no EP), with the draft `revision` pinned | TP8 latency comparator |
| `nvfp4.vllm.tp4-ep-mtp-fp16state` | 4 | NVFP4 card single-node command translated to `v0.35.0` (`method` `mtp` with the draft `revision` pinned; FlashInfer Mamba backend, FP16 SSM, stochastic rounding, 5 Philox rounds; chunked prefill and prefix caching) | Card-parity variant; Mamba-precision comparison |
| `bf16.vllm.tp8-ep-mtp` | 8 | BF16 card single-node command with the recipe's FP32 SSM/triton Mamba settings and the draft `revision` pinned to the BF16 SHA; card chunked-prefill, prefix-caching and loader options omitted; KV left at the engine default (`auto`) | BF16 accuracy reference |
| `nvfp4.sglang.tp4-ep4-mtp` | 4 | NVFP4 card SGLang command translated to `v1.0.0`: `--mamba-scheduler-strategy extra_buffer` becomes `--mamba-radix-cache-strategy extra_buffer`, as in the cookbook; `trtllm_mha`, `nemotron_3` and EAGLE 5/1/6 kept from the card; `--mamba-backend flashinfer` and `--trust-remote-code` dropped; explicit `--kv-cache-dtype fp8_e4m3` added (cookbook `:101`) | SGLang challenger |
| `nvfp4.sglang.tp4-ep4-mtp-fimamba` | 4 | Same array plus `--mamba-backend flashinfer` (NVFP4 card; cookbook `:67`) | Labelled Mamba-backend arm against the challenger |
| `nvfp4.sglang.tp8-mtp` | 8 | Cookbook generator defaults for NVFP4/B300/TP8 (MTP on, EP off) | SGLang TP8 comparator |
| `bf16.sglang.tp8-mtp` | 8 | Cookbook generator defaults for BF16/B300/TP8 | SGLang BF16 reference |

Recipe items carried into the vLLM candidates: `--enable-flashinfer-autotune` (`arg_utils.py:1878`) and `--async-scheduling` (`:1847`). The environment variable `VLLM_MEMORY_PROFILER_ESTIMATE_CUDAGRAPHS=1` is set although `1` is already its default (`envs.py:352, 2390`). Whether asynchronous scheduling, MTP and hybrid Mamba state combine without fallback in `v0.35.0` was not traced; the recipe enables all three together.

## Guardrails

- Pin `--revision` to the immutable SHA (`02462641f13d3af838b904f48195b9bb8a1e4ebc` for NVFP4, `77df655d5e9f8362164ed14dd8b48f8bce657498` for BF16) and the engine image by digest. In vLLM, also pin the MTP draft with `"revision"` inside `--speculative-config`; `--revision` alone does not reach the draft (see Speculative decoding).
- Mirror both repositories into the model store before KServe start-up: 352.3 GB (NVFP4) and 1,121 GB (BF16) must be resident before the readiness probe can pass. Size start-up probe windows from a measured cold start.
- Tool calls with reasoning: the cards require `"chat_template_kwargs": {"enable_thinking": true, "force_nonempty_content": true}` in SGLang requests. vLLM's `NemotronV3Parser` reads the same two keys (`parser/nemotron_v3.py:42–88`). `force_nonempty_content` does not appear in `chat_template.jinja`; it is consumed only by the parsers. Thinking controls in `chat_template.jinja`: `enable_thinking`, `medium_effort`, `truncate_history_thinking`. The card's `reasoning_budget` is a client-side two-call pattern, not a server flag.
- Generation defaults from `generation_config.json`: `temperature 1.0`, `top_p 0.95`. The cards' client examples set `max_tokens` between 256 and 32,000 (16,000 in the chat examples); enforce explicit caps at the gateway.
- Verify that the KServe runtime passes JSON-valued arguments (`--speculative-config`) unmodified. The BF16 card's vLLM block contains lines ending in `\` followed by spaces, which breaks shell continuation if copied verbatim.
- SGLang `v1.0.0` parses the command line with `argparse` `parse_args` (`server_args.py:777–794`), which exits on an unrecognized option. The card flags `--mamba-scheduler-strategy` and `--disable-piecewise-cuda-graph` are neither defined nor listed in `REMOVED_FLAGS` (`server_args.py:221–233`), so a verbatim card command is expected to fail at argument parsing (derived; not executed). The cookbook's `--tp` resolves to `--tp-size` by argparse prefix matching (static reading, not executed); candidates use `--tp-size`. Parse the translated array with the pinned image's launcher (`python3 -m sglang.launch_server`, as in the cookbook) before deployment.

## Missing measurements

- Cold start, peak per-rank memory and free cache after load for NVFP4 TP4/TP8 and BF16 TP8 on vLLM `v0.35.0` and SGLang `v1.0.0`.
- Kernel selection on SM103: NVFP4 MoE backend, FP8 per-tensor GEMMs for Mamba/shared experts, Mamba triton vs FlashInfer, attention backend.
- MTP acceptance length and net latency at `k = 3, 5` on the target workload, FP32 vs FP16 SSM state, and target-only control.
- NVFP4 vs BF16 accuracy on the target workload under FP8 KV.
- Prefix-cache behaviour for hybrid Mamba state (vLLM `--enable-prefix-caching`, SGLang `extra_buffer`) on multi-turn agent traces.
- 1,048,576-token prefill time, memory and accuracy.

[Return to model overview](README.md) · [Architecture](architecture.md) · [Precision](precision.md) · [Sources](sources.md)
