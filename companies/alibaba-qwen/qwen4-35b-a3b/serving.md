# Qwen4 35B A3B: serving decisions on 8×B300 under KServe

**Verified 2026-12-09 UTC.** All deployment recommendations assume the mandatory KServe platform (installed cluster version and resource kind remain unknown). No B300 benchmark was executed here.

## Engine support matrix (stable vs `main` vs open PR)

| Engine / channel | Observed identity | `Qwen4MoeForConditionalGeneration` status | Practical status for KServe on 8×B300 |
| --- | --- | --- | --- |
| **vLLM `v0.35.0` (stable)** | Tag commit `4cc0dd4cb9`, image index `sha256:626d4b15...` (OCI build `e16080dbff`) | **Not registered** (`registry.py` only has `Qwen4ExpForConditionalGeneration`) | **Blocked on stable `v0.35.0`.** Requires `main` (`>= 937ab3837e`; expected in the next minor release, milestone unset on PR `#71659`) or `vllm/vllm-openai:qwen4`. |
| **vLLM `main` / day-0 image** | `main` `090fad9329` (PR `#71659` merged `937ab3837e`); `vllm/vllm-openai:qwen4` (`sha256:63a160da...`) | **Registered** (`Qwen4MoeForConditionalGeneration` → `vllm.models.qwen4_exp.Qwen4ExpForConditionalGeneration`) | **Primary day-0 candidate.** Official B300 TP1 FP8 recipe: `VLLM_USE_RUST_FRONTEND=1`, `--trust-remote-code`, `--kv-cache-dtype nvfp4`, `--attention-config.indexer_kv_dtype fp8`, `--tool-call-parser qwen4`, `--reasoning-parser qwen4`, MTP3 with `index_share_for_mtp_iteration=true`. |
| **SGLang `v1.0.0` (stable) & `main`** | `v1.0.0` `168f85b3a1` & `main` `f0707d2d2e` | **Not registered yet** (`qwen4_exp.py` lists only `Qwen4ExpForConditionalGeneration`) | **Blocked on both stable `v1.0.0` and `main`.** |
| **SGLang open PR `#55182` / day-0 image** | PR `#55182` head `0603a611f8` (updated `2026-12-09T15:56Z`); `lmsysorg/sglang:qwen4` (`sha256:a574b8c4...`) | **PR-scoped day-0 support** | **Experimental challenger.** Supports BF16/FP8/RadixArk NVFP4, `--qsa-indexer-dtype fp8_e4m3`, FlashInfer GDN backends, `NEXTN` MTP or `RadixArk/Qwen4-35B-A3B-Dflash2`. |

[D09-VLLM-V035-REG](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/registry.py) [D09-VLLM-PR71659](https://github.com/vllm-project/vllm/pull/71659) [D09-SGLANG-V100-MODELS](https://api.github.com/repos/sgl-project/sglang/contents/python/sglang/srt/models?ref=168f85b3a1d85935da845cef2dd7fdd777329db1) [D09-SGLANG-PR55182](https://github.com/sgl-project/sglang/pull/55182)

## Topology and optimization rationale

- **Mechanism → implementation:** official FP8 places `~39.7 GB` on GPU and `~20.5 GB` PLE in host RAM, and official BF16 places `~72.7 GB` on GPU and `~41 GB` in host RAM. On a 288 GB B300, **every single GPU fits a complete `TP1` replica** with >200 GB of HBM headroom for concurrent long-context NVFP4 KV caches, vision buffers, and CUDA graphs—eliminating NVLink all-reduce synchronization per layer.
- **Recommended KServe evaluation ladder (8×B300):**
  1. **Control (target-only, BF16 KV):** `Qwen/Qwen4-35B-A3B-FP8` at `TP1` on digest-pinned `vllm/vllm-openai:qwen4` (or pinned vLLM `main >= 937ab3837e`) with `--trust-remote-code`, `--reasoning-parser qwen4`, `--tool-call-parser qwen4`, and BF16 KV. Compare against `Qwen/Qwen4-35B-A3B` (BF16) on quality fixtures first.
  2. **Native NVFP4 KV + FP8 indexer:** add `--kv-cache-dtype nvfp4 --attention-config.indexer_kv_dtype fp8` and verify RULER/long-context coding accuracy and concurrent 1M-context capacity.
  3. **Speculative decoding:** enable built-in MTP (`--speculative-config '{"method":"mtp","num_speculative_tokens":3,"index_share_for_mtp_iteration":true}'`) and compare natural acceptance and episode latency against target-only (remembering the Dec 7 MTP weight update is already included in the pinned revision).
  4. **Challenger arms:** evaluate `lmsysorg/sglang:qwen4` (FP8 + `NEXTN` vs `RadixArk/Qwen4-35B-A3B-Dflash2` and `RadixArk/Qwen4-35B-A3B-NVFP4`) once PR `#55182` merges or on digest-pinned day-0 image.
  5. **Node scaling (up to 8 independent `TP1` KServe replicas):** validate total host RAM (`8 × 20.5 GB = 164 GB` if unshared) and NUMA/PCIe contention during PLE lookups under full 8-replica load.

## Operational and KServe integration caveats

- **Startup probes & JIT:** vLLM's recipe reports >600s initial FlashInfer kernel JIT compilation on GB200 (resolved with `VLLM_ENGINE_READY_TIMEOUT_S=3600` or preloading kernels via `flashinfer download-kernels`, plus `--disable-flashinfer-autotune` for faster startup at potential prefill-throughput cost). Configure KServe `startupProbe` timeouts and container image kernel caches accordingly.
- **Rust frontend & parser fidelity:** vLLM's B300 recipe sets `VLLM_USE_RUST_FRONTEND=1`. Verify streaming tool calls, reasoning separation (`</think>` special token preservation), and `reasoning_effort` mapping (`"none"` disables thinking in vLLM's OpenAI client, whereas Qwen4's card calls the level `"off"`).
- **Mandatory `--trust-remote-code`:** required in KServe pod specs so both engines load Qwen4's reference `tiktoken` tokenizer/processor (`tokenization_qwen4.py`) rather than the backward-compatibility Jinja fallback.
- **Long video inputs:** if serving hour-scale video, account for the publisher's `longest_edge: 469762048` (~224k video tokens) preprocessing override and KServe request-body / timeout limits.

## Missing measurements

Before promoting Qwen4 35B A3B under KServe: verify exact day-0 container commits, measure NVFP4 KV vs BF16 KV accuracy on long-context coding/tool benchmarks, measure host-RAM PLE transfer latency across 8 concurrent `TP1` replicas, and compare built-in MTP3+IndexShare vs SGLang DFlash2 on natural agentic traffic.
