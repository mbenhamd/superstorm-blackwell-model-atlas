# 15 · CUDA ↔ ROCm Kernel Porting, Numerical Parity & Verification Checklist

**Stack Layer:** Layer 7 (Cross-Vendor Porting & Verification Engineering) · **Related:** [01 · Hardware Execution](01-hardware-execution-models.md) · [02 · Memory Hierarchy](02-memory-hierarchy-and-data-movement.md) · [04 · Compilation Stack](04-compilation-stack-cuda-and-rocm.md)

Running `hipify-perl` or `hipify-clang` on a CUDA kernel converts API names (`cudaMalloc` → `hipMalloc`, `__syncthreads` stays `__syncthreads`), **but leaves the hardest microarchitectural and numerical bugs intact**. Use this checklist whenever porting kernels or qualifying model parity across NVIDIA Blackwell (`SM100`/`SM103`) and AMD CDNA3/CDNA4 (`gfx942`/`gfx950`).

---

## 1. Top 12 CUDA → ROCm Porting Pitfalls

| # | CUDA Assumption | What Breaks on AMD CDNA3 / CDNA4 (`gfx942` / `gfx950`) | Correct Cross-Platform Fix |
| --- | --- | --- | --- |
| 1 | Hardcoded `32` (`warpSize`, `tid & 31`, `tid >> 5`) | **Silent wrong answers!** CDNA uses `wave64` (`warpSize == 64`); half the lanes are skipped or cross-corrupted [KRN-AMD-HIP-PROG] | Always parameterize on `constexpr int kWaveSize` (`__AMDGCN_WAVEFRONT_SIZE` / `warpSize`) and loop `offset = kWaveSize / 2; offset >= 1; offset >>= 1` |
| 2 | `unsigned int mask = __ballot_sync(0xffffffff, pred)` | **Masks AND truncates upper 32 lanes!** In ROCm 6.2+, passing `0xffffffff` to `__ballot_sync(mask, pred)` explicitly masks out lanes 32–63, and storing into `uint32_t` truncates the 64-bit return value | Pass `~0ULL` (`uint64_t` full-wave mask), return into `uint64_t` (`unsigned long long`), and use `__popcll` / `__ffsll` behind a `lane_mask_t` typedef |
| 3 | Assuming `228 KiB` Shared Memory (`cudaFuncSetAttribute`) | Fails to launch on CDNA3 (`64 KiB` LDS limit) or overflows if exceeding CDNA4's **`160 KiB` LDS** limit [KRN-AMD-CDNA4-ARCH] | Parameterize tile stages (`num_stages = 2` on ROCm vs `3–5` on Hopper/Blackwell) and validate static + dynamic LDS size at compile time |
| 4 | 32-bank SMEM XOR swizzle geometry (`bank = (addr / 4) % 32`) | Works on NVIDIA SMEM and CDNA3 (`gfx942`, 32 banks = 128 B/clk), **but leaves half the LDS bandwidth unused or causes bank conflicts on CDNA4 (`gfx950`, 64 banks = 256 B/clk)** [KRN-AMD-CDNA4-ARCH] | Parameterize bank count (`32` on CUDA/CDNA3 vs `64` on CDNA4) and swizzle across 256-byte rows on `gfx950` (or delegate to `ck_tile` / AITER) |
| 5 | `__launch_bounds__(MAX_THREADS, MIN_BLOCKS_PER_SM)` & `--maxrregcount` | On HIP, the 2nd argument is **`MIN_WARPS_PER_EXECUTION_UNIT`** (wavefronts per SIMD EU, not blocks per CU!), and `hipcc` has no `--maxrregcount` flag — naive porting triggers unexpected VGPR capping or spills [KRN-AMD-HIP-PROG] | Guard `__launch_bounds__` second arguments per platform (`#if defined(__HIP_PLATFORM_AMD__)`) and inspect VGPR/AGPR usage via `llvm-objdump` / `-Rpass-analysis` |
| 6 | FP8 `E4M3` bit-equivalence on MI300X (`gfx942`) vs B300/MI355X | **CRITICAL:** CDNA3 (`gfx942`) uses **`E4M3FNUZ`** (exponent bias **8**, max **240**, `-0` is NaN), whereas NVIDIA & CDNA4 (`gfx950`) use **OCP `E4M3FN`** (exponent bias **7**, max **448**) [KRN-AMD-CDNA4-ARCH] | Never share raw FP8 checkpoint scale factors between `gfx942` (`FNUZ`) and `SM90/SM103/gfx950` (`OCP E4M3`) without explicit scale rescaling (`×2` / conversion)! On MI355X (`gfx950`), verify native OCP FP8 path is selected |
| 7 | NVFP4 (`[1,16]` E4M3 + FP32 outer) vs MXFP4 (`[1,32]` E8M0) | CDNA4 hardware accelerates **OCP MXFP4 (`[1,32]` E8M0)**, *not* NVIDIA's proprietary `[1,16]` E4M3 NVFP4 format [ATTQ-TE-NV] [KRN-AMD-CDNA4-ARCH] | Use native OCP MXFP4 checkpoints (e.g., AMD Quark or native MXFP4) on MI355X; do not expect native FP4 speedups from NVFP4 checkpoints on ROCm |
| 8 | Inline PTX (`asm("mma.sync...")`, `cp.async`, `mbarrier`) | Does not compile on `hipcc` / LLVM AMDGPU | Isolate hardware-specific inner loops behind compile-time traits (`#if defined(__HIP_PLATFORM_AMD__)`) delegating to CK/AITER/MFMA intrinsics |
| 9 | `float4` alignment & out-of-bounds guards | Raw pointer loads past allocation end fault or return garbage; CDNA buffer instructions (`buffer_load_*`) use 128-bit descriptors with automatic OOB zeroing | Always guard tail indices (`i < N`) in portable C++/Triton, or use AMD buffer intrinsics / TMA bounds on native backends |
| 10 | Warp-synchronous implicit assumptions without barriers | On CUDA (Volta+), independent thread scheduling broke implicit warp lockstep; on ROCm wave64, intra-wave lanes execute in lockstep, **but** memory/LDS visibility still requires explicit `s_waitcnt`/fences, and inter-wave communication requires `__syncthreads()` | Never omit `__syncthreads()` / explicit memory fences when workgroup waves exchange data through SMEM/LDS |
| 11 | `VLLM_ROCM_USE_AITER` / `ROCM_ATTN` interaction with KV connectors | Enabling `llm-d` / NIXL / Mooncake disables `ROCM_ATTN` in pinned vLLM v0.35.0 (`rocm.py` lines 532–535) [KRN-VLLM-ROCM-DISPATCH] | Always verify `ROCM_AITER_FA` / `ROCM_AITER_UNIFIED_ATTN` is active when running disaggregated P/D on ROCm |
| 12 | Missing `--offload-arch=gfx950` or `sm_103a` in Docker build | Build succeeds on CI (H100/MI300X), crashes or falls back silently on B300/MI355X | Check every container image with `cuobjdump --list-elf` (CUDA) or `llvm-objdump --offloading` (ROCm) before promoting to KServe |

---

## 2. Numerical Verification Ladder (Before Any Benchmark!)

A faster kernel that subtly corrupts logits, breaks tool-call JSON, or produces `NaN` on rare outliers is worse than useless. Validate every new or ported kernel through **five escalating checks**:

1. **Reference FP32 / FP64 Oracle on Deterministic Shapes:** Compare against a pure PyTorch FP32/FP64 reference implementation (never compare a new FP8 kernel only against another FP8 kernel!).
2. **Adversarial Edge-Case Inputs (Mandatory for Low-Precision LLM Kernels):**
   - **All-zero blocks:** Tests division-by-zero protection in dynamic block quantization (`amax == 0`) [reports/precision-and-kernels.md](../reports/precision-and-kernels.md).
   - **Extreme outliers:** e.g., FlashAttention-3's outlier test distribution $\mathcal{N}(0, 1) + \mathcal{N}(0, 100)\cdot\text{Bernoulli}(0.001)$ (Table 3, p. 12) [KRN-FA3-PAPER].
   - **Non-multiple tail dimensions:** `M ∈ {1, 3, 7, 17, 129, 4097}`, `K` non-multiple of `128`, ragged sequence lengths `[1, 15, 16, 17, 1025]`, and empty MoE experts (`0` tokens routed to expert `e`).
   - **Causal mask & sliding-window boundaries:** Verify position `0` (all-masked except self), boundary `W - 1 / W / W + 1`, and learned attention sinks.
3. **Relative Error + Cosine Similarity + Max ULP / Top-1 Logit Agreement:** Report both `max_abs_err` and `RMSE` / `cosine_sim`. Note that for BF16 output (`7` mantissa bits, `1 ULP = 2^{-7} ≈ 7.81×10^{-3}`), round-to-nearest maximum relative error is **`0.5 ULP = 2^{-8} ≈ 3.91×10^{-3}`** — matching FA4 Table 2 (p. 8) where BF16 rounding (`max 3.90×10^{-3}`, `mean 1.41×10^{-3}`) dominates degree-3 FP32 polynomial approximation error (`max 8.77×10^{-5}`, `mean 5.43×10^{-5}`) [ATTF-FA4-PAPER].
4. **Cross-Batch Invariance Check:** Verify that decoding sequence `A` alone (`batch=1`) matches decoding sequence `A` inside a mixed batch (`batch=16`) within stated tolerances (note FlashInfer `v0.7.7` adds explicit batch-invariant modes for FP8/NVFP4 KV and CUDA Graphs) [KRN-FLASHINFER-REL].
5. **End-to-End Task & Tool-Calling Verification:** Confirm greedy decode stability, tokenizer/template byte parity, structured JSON/tool-call schema adherence, and held-out coding/reasoning pass rates on the exact KServe container image.

---

## 3. Isolated Microbenchmarking Hygiene

When timing a single kernel before integrating into vLLM or SGLang, enforce **five experimental controls** to avoid self-deception:

- **L2 / MALL Cache Flushing:** A microbenchmark looping over the same 16 MiB weight tensor hits **L2/MALL cache (12+ TB/s)** instead of **HBM3e (8 TB/s)**, inflating measured bandwidth by 2–4×! Note that `triton.testing.do_bench` allocates an internal 256 MiB cache-flushing buffer automatically — which is **smaller than MI355X's 288 MB combined cache (256 MB MALL + 32 MB L2)** — so isolated MI355X benchmarks should rotate input buffers or explicitly zero-flush a custom **≥ 512 MiB** scratch tensor between timed iterations.
- **Warmup Iterations:** Discard the first 10–25 launches so JIT compilation, `hipBLASLt`/`cuBLASLt` workspace initialization, and GPU boost clocks stabilize.
- **GPU-Side Event Timing (Not Wall-Clock `time.time()`):** Measure with `cudaEventRecord` / `hipEventRecord` (or `nsys`/`rocprofv3` hardware timestamps), and lock or record actual SM/CU clocks, power draw, and temperature (`nvidia-smi` / `amd-smi monitor`).
- **Graph vs Eager Separation:** State explicitly whether timing includes host launch overhead or measures inside a CUDA/HIP Graph replay loop.
- **Exact Provenance Tuple:** Record `(GPU SKU + partition mode, driver/CUDA/ROCm version, container digest, engine/library commit, dtype + scale convention, exact M/N/K or seqlen distribution)` — matching the atlas evidence discipline in [evidence/README.md](../evidence/README.md).

---

## Primary Sources

- `[KRN-AMD-HIP-PROG]` AMD ROCm HIP Porting Guide (wave64 masks, shuffles, LDS, intrinsics).
- `[KRN-AMD-CDNA4-ARCH]` AMD Instinct MI350 Series (`gfx950` OCP FP8 vs CDNA3 FNUZ, MXFP4, 160 KiB / 64-bank LDS).
- `[KRN-FA3-PAPER]` FlashAttention-3 (`arXiv:2407.08608v2`, Table 3 p. 12 outlier error test).
- `[ATTF-FA4-PAPER]` FlashAttention-4 (`arXiv:2603.05451v1`, Table 2 p. 8 BF16 vs FP32 error floor).
- `[KRN-FLASHINFER-REL]` FlashInfer `v0.7.7` (batch-invariant FP8/NVFP4 KV and CUDA Graphs).
- `[KRN-VLLM-ROCM-DISPATCH]` vLLM `v0.35.0` `rocm.py` KV-connector & AITER rules.
