[Research priorities](../SOTA.md) · [B300 KV decisions](b300-kv.md) · [ScaleShift on B300](scaleshift.md) · [Adaptive speculation](verification.md) · [B300 CUDA qualification](../../runtime/providers/cuda/b300.md)

# 72-hour vLLM and SGLang `main` deltas for B300 runtime controls

**29 December 2026 · Source-verified Sillage control-bar update covering `upstreams/vllm@06d3f1292b` (193 commits) and `upstreams/sglang@c7e9d28236` (343 commits) from `2026-12-26T15:45Z` to `2026-12-29T15:45Z`. No B300 GPU execution or KServe qualification.**

Full commit-by-commit mechanics, SM103/SM100/SM90/SM120 predicates and model recipes live in `reports/dec-29-72h-b300-engine-optimizations.md`, with immutable commit identities registered under `OPT29-*` in `evidence/sources.json` and `b300_72h_optimizations_2026_12_29` in `evidence/upstreams.lock.json`.

## 1. Release boundary and control-bar shifts

Zero of the 536 commits exist in stable `vLLM v0.36.0` (`770a0d5eab`, 1,083 commits behind `main` from merge-base `86057816a9`) or `SGLang v1.0.1` (`48602b700b`, 1,341 commits behind `main` from merge-base `40fa10022c`). Any Sillage benchmark claiming parity against current upstream incumbents must separate **stable controls** (`v0.36.0` / `v1.0.1`) from **post-release `main` controls**, and track six behavioral shifts:

1. **Default-on specialized decode (`vLLM #68731`):** Kimi K3 / K3.1 Pro SM100/SM103 CuTeDSL specialized decode now activates automatically for native BF16 + MXFP4 checkpoints; pass `decode_backend="stock"` to isolate stock controls.
2. **CUDA 13.0 floor & SM10x kernel consolidation (`SGLang #61563`, `#61564`):** `sgl-kernel` now rejects CUDA < 13.0, removes native CUTLASS SM10x MoE (`cutlass` removed for Blackwell MXFP8 / block-FP8 MoE), and removes `--dsa-paged-mqa-logits-backend cutedsl` in favor of `flashinfer`.
3. **SM103-specific scheduling and tiling (`SGLang #37208`, `#61140`, `#61344`, `#58721`; `vLLM #78632`):** Longest-KV-first decode ordering on SM103 `trtllm_mha`, bit-exact `BV=4` Triton GDN verify on B300's 148 SMs, SM103-calibrated small-M block-FP8 GEMV, opt-in `sm_103a` 2-CTA DSMEM `wo_a_einsum` for DSv4.1, and opt-in Ergo TP8 specialized decode using SM103 `tcgen05.ld_red_max`.
4. **Stock NVFP4 non-causal context & per-layer MLA KV (`vLLM #78783`, `#74060`):** `trtllm-gen` now handles non-causal NVFP4 KV (upgrading the stock control for parallel drafters alongside [ScaleShift](scaleshift.md)), and `--kv-cache-dtype-per-layer` mixes `fp8_ds_mla` and SM10x-only `nvfp4_ds_mla`.
5. **Hybrid-state retention & graph safety (`vLLM #78135`, `#78136`, `#78488`; `SGLang #60389`, `#60386`, `#55896`, `#61541`):** Persistent ReplaySSM materialization querying Blackwell's 512 TMEM columns, in-place GDN output-gate reads, Nemotron Shortcut prompt-state LRU refresh, in-graph GDN state index refresh, int8 host Mamba pools, and joint KV+Mamba capacity checks before prefetch eviction directly test Sillage's P0-A (`RET-*`) and `CAP-01` hypotheses.
6. **PD admission, copy-engine PP & live Elastic EP (`SGLang #54634`, `#56649`, `#45560`, `#61363`; `vLLM #77578`, `#74558`):** PD decode admission caps with max-wait escape hatches, NVLink copy-engine PP messaging, live Elastic EP scale-up (`nixl_ep >= 1.5.0`), synchronous NIXL writes, NIXL pull with `DCP < TP`, and canonical KV format `v3` raise the baseline for Sillage's P0-B and P0-C studies.

## 2. Correctness hazards exposed in incumbent `main`

Five diff-verified bugfixes from this window reinforce Sillage's conformance requirements ([verification plan](../../tests/verification-plan.md)):

- **Remote-rank RoPE omission under DCP (`vLLM #64520`):** Returning early on `slot_idx < 0` in fused MLA RoPE+KV-cache skipped RoPE on remote DCP ranks (PR reports GSM8K `1.5% -> 77%`). Conformance tests must verify output parity across `DCP = 1` vs `DCP > 1` with fusion enabled.
- **Empty-residual rejection corruption (`vLLM #74688`):** When `q >= p` to FP32 rounding, empty residual `max(p - q, 0)` previously selected token `0`; mirrors `DEC-01`/`DEC-02` ([correction](../../specifications/correction.md)) exact residual-fallback obligations.
- **Blackwell async barrier & shared-memory races (`SGLang #62155`; `vLLM #77412`):** Aliased `mb_f` TMA mbarrier in `tcgen05` KDA prefill and TileLang mHC+RMSNorm SMEM pipelining race both caused silent numerical corruption.
- **Quantized MoE padding/scaling silently broken (`SGLang #57011`, `#52796`, `#61910`, `#54309`; `vLLM #76765`):** Trailing W13 padding, dropped `w3` global scales, missing `routed_scaling_factor`, and bare-string ModelOpt `"NVFP4"` KV schemes underscore why [b300.md](../../runtime/providers/cuda/b300.md) requires Cell C0 decoded-reference checks before trusting any fused MoE or NVFP4 KV fast path.
- **Architecture predicate discipline:** Twelve prominent 72h commits (`vLLM #68196`, `#71013`; `SGLang #55526`, `#50570`, `#57844`, `#40538`, `#55411`, `#57589`, `#60979`, `#61983`, `#49098`, `#58321`) are strictly **SM90**, **SM12x**, or **GB300-TP16** only and must never be credited to an 8-GPU B300 (`sm_103`) control.
