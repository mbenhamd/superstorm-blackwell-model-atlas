# gpt-oss-120b: serving decisions on 8×B300 under KServe

**Verified 2026-12-11 UTC.** Every deployment recommendation assumes the mandatory KServe platform. The installed cluster version, resource kind and runtime integration are unknown. This repository ran no B300 benchmark. Engine statements come from source inspection at the pinned release commits and from official recipes. Neither engine was run.

## Engine support matrix

| Engine / channel | Observed identity | `GptOssForCausalLM` status | MXFP4 MoE dispatch on SM100 family (B300 = SM103) | Attention with sinks | Practical status under KServe |
| --- | --- | --- | --- | --- | --- |
| **vLLM `v0.35.0` (stable)** | Tag commit `4cc0dd4cb9`, image index `sha256:626d4b15…` | Registered: `registry.py` line 124 → `gpt_oss.GptOssForCausalLM` (`SupportsPP`, `SupportsEagle`, `SupportsEagle3`, `SupportsLoRA`) | Auto: `FLASHINFER_TRTLLM_MXFP4_BF16` (W4A16). With `--quantization-config.moe.activation mxfp8`: `FLASHINFER_TRTLLM_MXFP4_MXFP8`. Requires `is_device_capability_family(100)` and FlashInfer. | SM10x priority `FLASHINFER → FLASH_ATTN → TRITON_ATTN → FLEX_ATTENTION → TURBOQUANT`. Backends without `supports_sink()` are rejected ("attention sinks not supported"). FlashInfer supports sinks on SM10x only if TRT-LLM attention is available for prefill and decode; FlashAttention only for FA3/FA4 (FA4 chosen on major 10 when supported); Triton always. | **Primary stable candidate.** |
| **vLLM `main`** | Recipe change `92b74f8e87` (2026-12-02, PR #71095); `main` sampled at `6a1ff7bdb7` | Same model file family; not re-inspected | Not re-inspected | Not re-inspected | The recipe at `main` adds `--reasoning-parser openai_gptoss` (already registered in v0.35.0) and an `amd_fp8` hardware entry. Commit `92b74f8e87` is not an ancestor of the tag (compare: diverged, 30 ahead / 23 behind, merge base `6b013f5773`). No `main`-only requirement was found for this model. |
| **SGLang `v1.0.0` (stable)** | Tag commit `168f85b3a1`, image index `sha256:02dea624…` | Registered: `srt/models/gpt_oss.py` (`EntryClass = GptOssForCausalLM`) | Unset flags: `moe_runner_backend = flashinfer_mxfp4` → `_fi_kernel = "trtllm_sm100"`, MXFP8 activations (`flashinfer_mxfp4_moe_precision = "default"`). `--moe-runner-backend triton`: experts dequantized to BF16 at load. | Unset flags on `is_sm100`: `attention_backend = trtllm_mha` (sinks FP32). The cookbook's B300 command uses `triton` (sinks BF16). | **Stable comparator.** Two distinct B300 paths: the source default and the cookbook override. |
| **SGLang `main`** | `69a52d5723` (2026-12-11) | Not re-inspected | — | — | The deployment snippet is byte-identical to the tag. The cookbook `.mdx` differs from the tag only by a `modalities: [text]` front-matter line. No `main`-only requirement found. |

Sources: [D09-VLLM-V035-REG](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/registry.py) · [gpt-oss-120b-VLLM-MXFP4](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/fused_moe/oracle/mxfp4.py) · [gpt-oss-120b-VLLM-ATTN-SINK](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/attention/backends/flashinfer.py) · [gpt-oss-120b-VLLM-RECIPE-MAIN](https://github.com/vllm-project/vllm/commit/92b74f8e8763fe6726e267a7ef25c53f14c7c4b5) · [D09-SGLANG-V100-MODELS](https://api.github.com/repos/sgl-project/sglang/contents/python/sglang/srt/models?ref=168f85b3a1d85935da845cef2dd7fdd777329db1) · [gpt-oss-120b-SGLANG-OVERRIDE](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/model_overrides/gpt_oss.py)

**FlashInfer sink condition (vLLM).** FlashInfer's `supports_sink` returns `False` when `force_use_trtllm_attention()` is `False`, that is, when `--attention-config.use_trtllm_attention false` is set (`backends/flashinfer.py:852-853`; `utils/flashinfer.py:910-920`). On the SM100 family it also requires `supports_trtllm_attention`, which returns `False` when `VLLM_BATCH_INVARIANT` is set or when `has_nvidia_artifactory()` is false. `has_nvidia_artifactory()` is true when FlashInfer cubins are pre-downloaded (`has_flashinfer_cubin()`: the `flashinfer_cubin` package is importable, or `VLLM_HAS_FLASHINFER_CUBIN` is set, `utils/flashinfer.py:85-92`). Otherwise it makes an HTTP GET to the FlashInfer cubin repository with a 5 s timeout. A KServe pod without egress and without pre-downloaded cubins therefore drops FlashInfer for this model and moves to FlashAttention or Triton. Setting `VLLM_HAS_FLASHINFER_CUBIN` without the cubins present would bypass that check; its runtime effect was not tested. Whether `vllm/vllm-openai:v0.35.0` includes `flashinfer-cubin` was not verified. [gpt-oss-120b-VLLM-ATTN-SINK](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/attention/backends/flashinfer.py) (related file `vllm/utils/flashinfer.py`)

## Harmony parsers and API surface

| Item | vLLM v0.35.0 | SGLang v1.0.0 |
| --- | --- | --- |
| Tool-call parser | `--tool-call-parser openai` → `GptOssToolParser` (`tool_parsers/__init__.py` line 194); `--enable-auto-tool-choice` requires a tool parser | `--tool-call-parser gpt-oss` (CLI option `server_args.py` lines 400-409; name in `function_call/parser_names.py` line 24) → `GptOssDetector` (`function_call_parser.py` line 95) |
| Reasoning parser | `--reasoning-parser openai_gptoss` → `GptOssReasoningParser` (`reasoning/__init__.py` line 71) | `--reasoning-parser gpt-oss` (CLI option `server_args.py` lines 391-399, choices `auto` plus the registered names; name in `reasoning_parser_names.py` line 18) |
| Harmony composition | Chat serving sets `is_harmony = (model_type == "gpt_oss")`. If either parser is named, `_compose_parser` returns `HarmonyParser`, which uses `openai_harmony` and rejects other parser classes with `ValueError`. If neither is named, `_compose_parser` returns `None`. | Not traced beyond parser registration |
| `analysis` channel without a reasoning parser | `HarmonyParser` drops it: reasoning segments are appended only `if self.reasoning_parser` | Not traced |
| Recipe/cookbook | Tag recipe: `--tool-call-parser openai --enable-auto-tool-choice` (no reasoning parser). Live site (B300 render) and `main`: add `--reasoning-parser openai_gptoss`. | Cookbook: `--reasoning-parser gpt-oss --tool-call-parser gpt-oss`; Responses API with `EXA_API_KEY` (web search) and `--tool-server demo` (Python tool) |
| Publisher-documented limits | Tag recipe: "Function calling currently supports only `tool_choice="auto"`"; Responses API "streaming is basic, annotations/citations unsupported, usage accounting returns zeros" | — |
| Tokenizer files | Tag recipe troubleshooting: "Harmony vocab download failure: pre-download tiktoken files and set `TIKTOKEN_ENCODINGS_BASE`" | Not documented in the cookbook |

Consequences for KServe:

- Set both vLLM parsers explicitly, or reasoning text is silently discarded.
- Pass `reasoning_effort` per request. The chat template's default is `"medium"`.
- Pre-stage the `openai_harmony` tiktoken encodings in air-gapped pods. The vLLM evaluation README names `o200k_base.tiktoken` and `cl100k_base.tiktoken`. Which files `openai_harmony` itself fetches at runtime was not verified.

[gpt-oss-120b-VLLM-HARMONY](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/parser/harmony.py) · [gpt-oss-120b-VLLM-RECIPE](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/recipes/models/openai/gpt-oss-120b.yaml) · [gpt-oss-120b-SGLANG-PARSERS](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/function_call/function_call_parser.py) · [gpt-oss-120b-SGLANG-ARGS](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/fields/spec.py) (related file `python/sglang/srt/server_args.py`)

## Topology and optimization rationale

- **Mechanism.** About 98% of parameters are routed experts in MXFP4, and only 4 of 128 experts run per token per layer. Non-expert BF16 weights (attention `1.91 GB`, unembedding `1.16 GB`) account for more decode weight traffic at batch 1 than the selected experts (`1.91 GB`) ([architecture](architecture.md#memory-and-performance-consequences)). KV grows by `36,864 B/token` (BF16) across the 18 full layers. TP shards attention and unembedding traffic across ranks, and adds cross-rank reductions in every one of the 36 layers. The number and fusion of collectives per layer was not traced in either engine.
- **Implementation.** vLLM TP1 on the TRT-LLM MXFP4 path holds about `70.84 GB` of padded weights per GPU, with expert biases in FP32 (derived). That leaves about `188 GB` for KV and activations at an assumed 0.90 memory fraction of the advertised 288 GB (unset, v0.35.0 resolves the fraction to 1.0 with the extensible KV cache, the CUDA default, and 0.92 otherwise; 0.90 is a conservative assumption): about 5.1 M full-layer BF16 tokens, or about 39 concurrent 131,072-token sequences (derived upper bound). The vLLM B300 recipe render uses `--tensor-parallel-size 1`. The SGLang cookbook uses TP8 on every listed GPU, B300 included.
- **Constraints.**
  - The monolithic TRT-LLM MXFP4 expert kernel requires no all-to-all kernels, no EPLB and `dp_size ≤ 1`. DP > 1 or all-to-all EP layouts therefore need the modular TRT-LLM expert classes. The tag's evaluation configs exercise that path only with DeepEP v2, for gpt-oss-20b on B200.
  - MXFP4 expert width per rank must be padded: +9.0% expert bytes at TP1, +13.8% at TP2–TP8 (vLLM).
  - TP > 8 is not possible within one node.
  - The SGLang cookbook B300 path dequantizes experts to BF16, about 3.5× vLLM's padded MXFP4 expert bytes per rank.

| Layout on 8×B300 | Replicas | Per-GPU weights (derived) | Expected use | Main risk |
| --- | ---: | --- | --- | --- |
| vLLM TP1 × 8 | 8 | `70.84 GB` | Aggregate throughput; independent failure domains; matches the vLLM B300 render | Single-stream latency bounded by one GPU's HBM bandwidth (≥ 0.63 ms/step from weights alone) |
| vLLM TP2 × 4 | 4 | `36.91 GB` | Lower per-request latency, still 4 failure domains | Per-layer cross-GPU reductions; padding +13.8% |
| vLLM TP4 × 2 | 2 | `18.50 GB` | Latency comparator | Same; fewer replicas for load balancing |
| vLLM or SGLang TP8 × 1 | 1 | `9.29 GB` (vLLM MXFP4) / `30.58 GB` BF16 experts only, non-expert weights not added (SGLang cookbook path) | SGLang cookbook layout; latency floor | One failure domain; most HBM left unused |
| vLLM DP8 + EP8 (DeepEP v2) | 1 (8 ranks) | not derived | High-concurrency MoE layout | Validated in-tree only for gpt-oss-20b; requires `EP_DISABLE_GIN=1` per the config note |

- **Optimization rationale.** Start from 8 independent TP1 KServe replicas with vLLM v0.35.0. This is the layout of the vLLM B300 render and keeps the MXFP4 expert path with the least padding. Compare W4A16 (default) against W4A8 (`moe.activation mxfp8`, recipe-recommended for Blackwell) for accuracy and throughput. Add the `nvidia/gpt-oss-120b-Eagle3-v3` draft only after target-only accuracy and latency are qualified. Use TP2/TP4 and SGLang TP8 as latency comparators at equal offered load.
- **Evidence.** Recipe and source inspection only. The vLLM recipe lists verified hardware `h100, h200, b200, mi300x, mi325x, mi355x, ironwood, arc_pro_b70`, with no `b300`, although recipes.vllm.ai renders a B300 command identical to its B200 command. SGLang PR #28697 states that the B300 cookbook options follow an 8×B300 validation run ("177 model jobs … 166 passed, 11 skipped, 0 failures") but gives no gpt-oss-specific reason for the Triton overrides. [gpt-oss-120b-VLLM-RECIPE-SITE](https://recipes.vllm.ai/openai/gpt-oss-120b.md?hardware=b300) · [gpt-oss-120b-SGLANG-PR28697](https://github.com/sgl-project/sglang/pull/28697)

## Speculative decoding (EAGLE3)

| Draft | Revision | Referenced by | Size / dtype | Shape facts (config + header) | Publisher acceptance claim |
| --- | --- | --- | --- | --- | --- |
| `nvidia/gpt-oss-120b-Eagle3-v3` | `975baaffe27c` (created 2026-03-28) | vLLM tag recipe, live recipe site (`k=7`, `draft_tensor_parallel_size: 1`) | `1,573,765,896` B; `786,882,240` BF16 params | 1 layer; aux layers `[24, 30, 36]`; 64 heads / 8 KV / `head_dim 64`; YaRN factor 32, `rope_theta 500000`; `draft_vocab_size 201088`; no `embed_tokens` tensor | SPEED-Bench average acceptance length 2.95 at draft length 7, temperature 0, medium reasoning; TRT-LLM v1.3.0rc11 / vLLM v0.19.0; B200 |
| `lmsys/EAGLE3-gpt-oss-120b-bf16` | `21e624039fda` (created 2025-08-21) | SGLang cookbook text (§4.2.3, `--tp 2`) | `1,770,322,408` B; Hub total `885,164,928` params | 1 layer; aux `[1, 17, 33]`; 32 heads / 8 KV / `head_dim 128`; `rope_theta 150000`, no scaling; `draft_vocab_size 32000` (`d2t`/`t2d` maps); own `embed_tokens` | None in card (370 B README) |
| `nvidia/gpt-oss-120b-Eagle3-long-context` (target of the `nvidia/gpt-oss-120b-Eagle3` redirect, HTTP 307) | `633caf45f312` | SGLang deployment snippet (`--speculative-num-steps 3 --speculative-eagle-topk 1 --speculative-num-draft-tokens 4`) | `430,964,464` B; `215,481,600` BF16 params | 1 layer; aux `[1, 17, 32]`; `llama3` RoPE factor 8 over 8,192; intermediate 17,280; header: 12 tensors, no `lm_head` or `embed_tokens` tensor (how each engine supplies them was not traced) | MT-Bench acceptance per category 1.95–2.83 at draft length 3; TRT-LLM 1.1.0rc1; B200 |

- The Eagle3-v3 card says it improves on the short-context, long-context and throughput drafts and "is recommended for all use-cases where one of the previous models is used". The SGLang snippet still names the older repository through a redirect.
- Auxiliary-layer conventions differ:
  - vLLM v0.35.0 records hidden states at boundary `i + 1` after layer `i`.
  - SGLang v1.0.0 keeps draft layer IDs unchanged when their maximum equals 36 and adds 1 otherwise.
  - Whether a draft trained against one engine's convention receives the same hidden states in the other was not established.
- vLLM accepts `draft_tensor_parallel_size` of 1 or the target TP only. Pin the draft with the `revision` field of `--speculative-config` (vLLM) or `--speculative-draft-model-revision` (SGLang).
- Draft KV (derived, BF16, one layer): `2 × 8 × 64 × 2 = 2,048 B/token` for Eagle3-v3 and long-context; `4,096 B/token` for the lmsys draft.

## Guardrails under KServe

- Pin `--revision b5c939de8f754692c1647ca79fbf85e8c1e70f8a` and the image digest.
- If the Red Hat ModelCar (`oci://registry.redhat.io/rhelai1/modelcar-gpt-oss-120b:1.5`) is used, pin it by digest and hash its files against the Hub LFS IDs first: the tag is mutable and its contents were not checked.
- Limit storage to the 15 root shards plus `model.safetensors.index.json`, `config.json`, `generation_config.json`, the tokenizer files and `chat_template.jinja`. Keep `generation_config.json`: vLLM v0.35.0 loads it by default and adds its EOS IDs `[200002, 199999, 200012]` to `stop_token_ids`, so `<|call|>` and `<|endoftext|>` stop generation; `config.json` lists only `<|return|>` (`config/model.py:377`, `sampling_params.py:825-838`). SGLang's stop-token handling was not traced. A full repository download is `195.76 GB` (`original/` and `metal/` add `130.49 GB`). Both engines' default `ignore_patterns` skip `original/`, and vLLM's own Hub loader also keeps only the index `weight_map` files; the KServe storage initializer's behaviour is unknown. [gpt-oss-120b-VLLM-STOP](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/config/model.py) · [gpt-oss-120b-VLLM-LOADER](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/model_loader/weight_utils.py) · [gpt-oss-120b-SGLANG-LOADER](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/configs/load_config.py)
- Pre-stage FlashInfer cubins (`flashinfer-cubin`) and the Harmony tiktoken files when pods have no egress. Without them vLLM selects a different attention backend, and the recipe reports Harmony vocabulary download failures.
- Enforce `max_tokens` at the gateway. `reasoning_effort: high` lengthens the `analysis` channel; the card describes reasoning levels but gives no output-length bound.
- Pass structured JSON (`--speculative-config`) through the `ServingRuntime` argument array without shell re-quoting. Allow startup-probe time for FlashInfer kernel loading and CUDA-graph capture.
- Under SGLang v1.0.0, pass only flags defined at the tag. v1.0.0 rejects deprecated 0.5.x flags. The cookbook commands use `--tp`, which resolves to `--tp-size` by argparse prefix matching: the serve parser is a default `argparse.ArgumentParser` (`server_args.py:777`), and `tp_size` is the only CLI option beginning with `tp` (static reading, not executed). The declared names are `--tp-size` and its alias `--tensor-parallel-size`; candidates use the explicit `--tp-size`. [gpt-oss-120b-SGLANG-ARGS](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/fields/spec.py) (related files `server_args.py`, `arg_groups/fields/parallel.py`)

## Missing measurements

Before promoting any configuration, measure on B300:

- the resolved MoE and attention backends from logs;
- accuracy (W4A16 vs W4A8 activations; BF16 vs FP8 KV) on reasoning, tool-calling and long-context tasks at each `reasoning_effort`;
- TTFT and inter-token latency at equal offered load for 8×TP1, 4×TP2, 2×TP4 and TP8, plus the SGLang default vs cookbook paths;
- EAGLE3 acceptance length and end-to-end gain per draft and per engine on Harmony traffic;
- cold-start time under KServe, with and without network egress;
- Harmony parser fidelity (reasoning, content and tool-call separation) in streaming and non-streaming modes.
