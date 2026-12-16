# 05 · Kernel Authoring DSLs & Libraries: Choosing the Right Abstraction

**Stack Layer:** Layer 3 (Kernel Authoring & Libraries) · **Related:** [04 · Compilation Stack](04-compilation-stack-cuda-and-rocm.md) · [07 · GEMM Kernels](07-gemm-and-quantized-gemm-kernels.md) · [08 · Attention Kernels](08-attention-kernels-deep-dive.md)

Modern LLM inference engines (vLLM v0.35.0, SGLang v1.0.0, ATOM) are **polyglot kernel systems**: a single forward pass routinely invokes PyTorch/TorchInductor fusions, Triton kernels, FlashInfer / CuTe-DSL templates, CUTLASS / Composable Kernel C++, and hand-assembled SASS/AMDGCN microkernels in the same millisecond. Choosing the right layer determines both peak performance and engineering velocity.

---

## 1. The Abstraction & Control Ladder

```mermaid
flowchart TB
  L1["Tier 1 · Graph Compilers (Zero Kernel Code)<br/>torch.compile (TorchDynamo + TorchInductor) · FlexAttention<br/>Best for: Elementwise chains, fused activations, rapid prototyping"]
  L2["Tier 2 · Block-Level Python DSLs (Cross-Vendor)<br/>OpenAI Triton · TileLang · Helion<br/>Best for: Memory-bound ops, custom sparse/SSM/MoE kernels, CUDA+ROCm portability"]
  L3["Tier 3 · Hardware-Aware Layout DSLs & Templates<br/>NVIDIA: CUTLASS 4.x / CuTe / CuTe-DSL / FlashInfer<br/>AMD: Composable Kernel (CK / ck_tile) / AITER<br/>Best for: Peak Tensor/Matrix Core GEMM, FP8/NVFP4/MXFP4, FA3/FA4, MLA"]
  L4["Tier 4 · Raw SIMT C++ & Hand-Scheduled ISA<br/>CUDA C++ + Inline PTX · HIP C++ + GCN Intrinsics · AITER ASM (.co)<br/>Best for: Megakernels, custom warp/wave64 collectives, NVSHMEM/DeepEP, micro-latency decode"]

  L1 --> L2 --> L3 --> L4
```

---

## 2. Side-by-Side Comparison of Kernel Frameworks (CUDA & ROCm)

| Framework / Library | Target Hardware | Programming Abstraction | Strengths in LLM Serving | Constraints & Gotchas |
| --- | --- | --- | --- | --- |
| **`torch.compile` / TorchInductor** | CUDA & ROCm | Python PyTorch graph → FX → Triton / ATen calls | Automatic fusion of pointwise chains (`Add + Mul + SiLU + Cast`), zero C++ build; integrates with CUDA/HIP graphs [ACA-EXEC-TORCH-INDUCTOR] | Graph breaks on data-dependent Python branches; recompilation storms on dynamic sequence lengths unless `dynamic=True` or shape-bucketed; calls external GEMM/Attn libs for heavy ops |
| **OpenAI Triton** | CUDA (`SM80+`) & ROCm (`gfx942`/`gfx950`) | Block/tile-level Python (`tl.load`, `tl.dot`, `tl.program_id`); compiler handles threads, SMEM/LDS & swizzling | Single codebase across NVIDIA & AMD; fast iteration; powers vLLM/SGLang Triton MLA, GDN/Mamba-2, Fused MoE, and DeepSeek NSA kernels [KRN-NSA-PAPER] | Less manual control over warp specialization, TMEM, or fine-grained `s_waitcnt` scheduling; autotuning configs (`num_warps`, `num_stages`, `waves_per_eu`, `matrix_instr_nonkdim`) differ radically between CUDA and ROCm |
| **TileLang / Gluon / Helion** | CUDA & ROCm | Explicit tile & memory-hierarchy DSL in Python (exposing shared memory, pipelining & layout annotations) | Bridges Triton productivity and CuTe/CK control; emerging in vLLM (`vllm/tilelang_utils`, `autotune_helion_kernels.py`) and SGLang (`aiter_mla_gluon.py`) | Rapidly evolving APIs; check exact engine build pin before relying on them in production |
| **CUTLASS 4.9.0 / CuTe / CuTe-DSL** | NVIDIA (`SM80`–`SM103+`) | C++20 / Python algebra of **Layouts** `(Shape, Stride)`, `TiledCopy`, `TiledMMA`, collective mainloops & epilogues [KRN-CUTLASS-REL] | Reference gold standard for Blackwell `tcgen05` + `TMEM` + TMA + NVFP4/MXFP4/FP8 GEMM & FA4 (22–32× faster compile via CuTe-DSL) [ATTF-FA4-PAPER] | NVIDIA-only; strict alignment (e.g., 16-byte / 32-element NVFP4 alignment in Example 72a) and `sm_100a`/`sm_103a` target locking [ACA-EXEC-CUTLASS-72A] |
| **FlashInfer (v0.7.7)** | NVIDIA (`SM80`–`SM103+` & Rubin) | Composable C++/CuTe/JIT attention, GEMM & MoE engine with Inspector-Executor `plan()`/`run()` [KRN-FLASHINFER-PAPER] [KRN-FLASHINFER-REL] | Default high-priority backend in vLLM & SGLang on Blackwell; handles ragged/paged/radix KV, batch-invariant FP8/NVFP4 KV, CUDA Graph compatibility | NVIDIA-only; JIT cubin cache must be pre-warmed or persisted in KServe pods to avoid cold-start stalls |
| **Composable Kernel (`CK` / `ck_tile`)** | AMD (`gfx90a`, `gfx942`, `gfx950`) | C++ templated tile programming (analogous to CUTLASS/CuTe) with explicit LDS pipelines & MFMA mappings [KRN-AMD-CK-REPO] | Foundational high-efficiency GEMM, FlashAttention, GEMM+epilogue, and FP8/MXFP4 kernels on CDNA3/CDNA4 | AMD-only; long C++ template compile times if built from source; prefer prebuilt ROCm/AITER wheels |
| **AITER (`v0.1.32`)** | AMD (`gfx942`, `gfx950`) | Unified Python/C++ operator suite dispatching **hand-written AMDGCN ASM (`.co`)**, **CK**, **Triton**, and **hipBLASLt** [KRN-AMD-AITER-REL] | Primary performance layer for vLLM & SGLang on MI355X (MLA, Paged FA, Fused MoE, preshuffled MXFP4/FP8 GEMM, RMSNorm) | AMD-only; sensitive to exact ROCm + wheel version; uses JIT compilation for uncached shapes (`AITER_JIT_DIR`) |
| **Raw CUDA C++ / HIP C++** | Vendor-specific (portable subset via HIPIFY) | Explicit thread/warp/wavefront SIMT, shared/LDS arrays, inline PTX or GCN intrinsics | Full control over custom reductions (`fused_add_rms_norm`), custom KV packers, NVSHMEM/RCCL collectives, and decode megakernels [KRN-AMD-MEGAKERNEL] | Highest maintenance burden; subtle CUDA→HIP bugs (wave64 masks, LDS limits, FP8 variants) |

---

## 3. Core Mental Models Across the Top 3 Authoring Tools

### A. CuTe Layout Algebra (Why CUTLASS 3/4 & FA4 Are Structured This Way)

Instead of error-prone pointer arithmetic (`ptr[row * stride + col]`), **CuTe** defines every tensor layout as a pair of nested tuples **`(Shape, Stride)`** mapping logical coordinates to 1D memory offsets [ACA-EXEC-CUTE-GEMM]:
- Row-major `4 × 8`: `Layout = ((4, 8), (8, 1))` → offset `(i, j) = 8i + j`.
- Column-major `4 × 8`: `Layout = ((4, 8), (1, 4))` → offset `(i, j) = i + 4j`.
- Tiled / swizzled / scale-factor interleaved layouts compose algebraically via `local_tile`, `local_partition`, and `composition(Swizzle, Layout)`.
- **Why it matters for LLM engineers:** Block-scaled NVFP4 (`SFA`/`SFB` in CUTLASS Example 72a) requires **interleaved scale-factor layouts** (`128 × 4` atom tiles) so `tcgen05` loads scales alongside E2M1 nibbles without stalling [ACA-EXEC-CUTLASS-72A]. CuTe expresses that swizzle declaratively; in vLLM/SGLang, `process_weights_after_loading` repacks checkpoint scales into the exact CuTe atom layout expected by the kernel.

### B. Triton on NVIDIA vs AMD ROCm (Same Code, Different Tuning Knobs)

A Triton kernel expresses a **program instance** operating on a 2D tile (`BLOCK_M × BLOCK_N`). While the Python source is portable across CUDA and ROCm, optimal autotune configurations are **not** portable:

| Autotune Parameter | NVIDIA Blackwell (`SM100`/`SM103`) | AMD CDNA4 (`MI355X` / `gfx950`) |
| --- | --- | --- |
| **`num_warps`** | 4 or 8 warps (= 128 or 256 threads) | 4 or 8 wave64s (= **256 or 512 threads** — twice as many threads!) |
| **`num_stages`** | 3–5 (leverages 228 KiB SMEM + TMA async staging) | Typically **2** (double buffering in 160 KiB LDS via `buffer_load_lds`; too many stages overflows LDS or VGPRs) |
| **AMD-specific knobs** | N/A | `waves_per_eu` (occupancy hint per SIMD), `matrix_instr_nonkdim` (16 or 32 for MFMA shape), `kpack` (LDS packing width) |

### C. AITER's Multi-Backend Architecture on AMD MI355X

AMD's **AITER** (`ROCm/aiter`) mirrors FlashInfer + CUTLASS on ROCm by wrapping four implementation tiers under one Python/Torch custom-op API (`vllm/_aiter_ops.py`) [KRN-AMD-AITER-REL] [KRN-VLLM-ROCM-DISPATCH]:
1. **Pre-assembled AMDGCN ASM microkernels (`.co`):** Hand-scheduled `MFMA` + `ds_read` + `s_waitcnt` kernels for critical hot paths (MLA decode, FP8/MXFP4 fused MoE, FlashAttention).
2. **Composable Kernel (`ck_tile`) C++ templates:** Flexible GEMM/Attention/Norm operators compiled for `gfx942`/`gfx950`.
3. **hipBLASLt with online tuning (`HIP_ONLINE_TUNING=1`):** Tuned dense GEMMs (automatically enabled by vLLM `rocm.py` lines 454–460 only when `VLLM_ROCM_USE_AITER`, `VLLM_ROCM_USE_AITER_LINEAR`, **and** `VLLM_ROCM_USE_AITER_LINEAR_HIPBMM` — which defaults to `False` — are all active on CDNA3+) [KRN-VLLM-ROCM-DISPATCH].
4. **Triton fallbacks / Gluon kernels:** Rapid day-0 support for newly released model architectures (e.g., `ROCM_AITER_TRITON_MLA`, `aiter_mla_gluon.py`).

---

## 4. Decision Matrix: When to Write a Custom Kernel vs Configure an Existing One

```mermaid
flowchart TD
  Q1{"Is the op already in<br/>FlashInfer / FA4 / CUTLASS / AITER / CK?"}
  Q1 -- "Yes" --> A1["Do NOT rewrite.<br/>Verify dispatch, weight layout, alignment & cache hit in profiler."]
  Q1 -- "No" --> Q2{"Is it memory-bound<br/>(elementwise / norm / RoPE / custom mask / quant)?"}
  Q2 -- "Yes" --> Q3{"Can torch.compile fuse it<br/>without graph breaks?"}
  Q3 -- "Yes" --> A2["Use torch.compile + CUDA/HIP Graph.<br/>Verify generated Triton & HBM counters."]
  Q3 -- "No" --> A3["Write a Triton kernel (portable CUDA+ROCm)<br/>with vendor-specific autotune configs."]
  Q2 -- "No (Compute-bound Matrix/Attn/MoE)" --> Q4{"Need both NVIDIA & AMD<br/>or single-vendor peak?"}
  Q4 -- "Both" --> A4["Start in Triton / TileLang,<br/>then specialize hot paths in CuTe-DSL (NV) & CK/AITER (AMD)."]
  Q4 -- "Single-vendor peak" --> A5["NVIDIA: CuTe-DSL / CUTLASS 4.x / FlashInfer JIT.<br/>AMD: ck_tile / AITER / HIP C++ with MFMA intrinsics."]
```

---

## Primary Sources

- `[ACA-EXEC-TORCH-INDUCTOR]` PyTorch 2.15.0 TorchDynamo and TorchInductor documentation.
- `[ACA-EXEC-CUTE-GEMM]` / `[ACA-EXEC-CUTLASS-72A]` / `[KRN-CUTLASS-REL]` NVIDIA CUTLASS 4.9.0 & CuTe documentation.
- `[ATTF-FA4-PAPER]` FlashAttention-4 (`arXiv:2603.05451v1`, §4 Table 4 p. 14 CuTe-DSL compile time and extensibility).
- `[KRN-FLASHINFER-PAPER]` / `[KRN-FLASHINFER-REL]` FlashInfer (`arXiv:2501.01005v2` & `v0.7.7`).
- `[KRN-AMD-CK-REPO]` / `[KRN-AMD-AITER-REL]` AMD Composable Kernel & AITER `v0.1.32`.
- `[KRN-VLLM-ROCM-DISPATCH]` vLLM v0.35.0 `vllm/platforms/rocm.py`.
- `[KRN-NSA-PAPER]` Native Sparse Attention (`arXiv:2502.11089v2`, §3.3 Triton kernel design).
