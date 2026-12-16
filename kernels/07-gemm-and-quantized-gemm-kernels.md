# 07 · GEMM & Quantized GEMM Kernels (BF16, FP8, NVFP4 & MXFP4)

**Stack Layer:** Layer 4 (Core LLM Operator Kernels) · **Related:** [02 · Memory Hierarchy](02-memory-hierarchy-and-data-movement.md) · [03 · Roofline](03-roofline-and-performance-modeling.md) · [Precision & Kernels](../reports/precision-and-kernels.md)

Linear projections (`QKV`, `O`, `Gate/Up/Down` MLP, `LM Head`) consume **60–85% of total FLOPs in prefill** and **60–80% of HBM bandwidth in dense decode**. Every modern LLM serving breakthrough — from Hopper FP8 to Blackwell NVFP4 and CDNA4 MXFP4 — lives inside the GEMM mainloop, tile scheduler, scale-factor layout, and epilogue.

---

## 1. Anatomy of a Modern Warp-Specialized Persistent GEMM

To compute $D_{M \times N} = \alpha (A_{M \times K} B_{K \times N}) + \beta C_{M \times N}$ without stalling Tensor/Matrix Cores on HBM3e, production GEMMs (`CUTLASS 4.x`, `FlashInfer`, `ck_tile`, `AITER`) decompose the matrix hierarchically:

```mermaid
flowchart LR
  subgraph Sched["1 · Persistent Tile Scheduler"]
    S1["1 CTA/Workgroup per SM/CU stays resident<br/>Pulls (m_tile, n_tile) in L2/XCD-swizzled order<br/>(or Stream-K slices across K for small M)"]
  end

  subgraph Prod["2 · Producer Warp / DMA Stage"]
    P1["CUDA: 1 warp issues TMA loads (GMEM → SMEM ring buffer)<br/>+ Scale factors SFA/SFB<br/>ROCm: buffer_load_lds into 160 KB LDS double buffer"]
  end

  subgraph Cons["3 · Consumer MMA Mainloop (K-loop)"]
    C1["CUDA SM100/103: 1 thread issues tcgen05.mma → 256 KB TMEM<br/>(Optional 2-SM CTA pair for 256×256×K)<br/>AMD gfx950: Wave64 MFMA / Scaled MFMA → AGPRs"]
  end

  subgraph Epi["4 · Fused Epilogue"]
    E1["Read FP32 accum from TMEM/AGPR<br/>Apply outer alpha, bias, SiLU/GeLU, residual<br/>Optional dynamic FP8/FP4 quant + scale emit<br/>Async TMA / vectorized store → HBM3e"]
  end

  Sched --> Prod --> Cons --> Epi
```

### Five Core GEMM Scheduling Techniques & When Each Wins

| Technique | Mechanism | Problem It Solves | Best Regime |
| --- | --- | --- | --- |
| **Persistent Kernel** | Launch exactly `num_SMs` (or `num_CUs`) thread blocks; each loops over multiple output tiles | Eliminates wave-tail quantization & launch overhead between tiles; enables L2/XCD-swizzled tile traversal | Medium-to-large prefill & batched decode |
| **Warp Specialization** (Hopper/Blackwell) | Dedicate specific warps solely to TMA loads (`producer`) and others solely to MMA/epilogue (`consumer`), with `setmaxnreg` rebalancing RF | Removes address/load instructions from MMA warps; cleanly overlaps K-loop loads and epilogue stores | SM90 `wgmma`, SM100/SM103 `tcgen05` [KRN-CUTLASS-REL] |
| **Ping-Pong Scheduling** | Two consumer warpgroups (or two TMEM accumulator buffers) alternate: while Group A runs epilogue/store, Group B holds the Tensor Core | Hides epilogue latency (`TMEM → RF → BF16/FP8 → GMEM`) completely behind the next tile's MMA | Compute-bound prefill & large-batch GEMMs |
| **Split-K** | Multiple CTAs split the reduction axis $K$ of the *same* output tile, write partial FP32 sums, and reduce them in a second kernel/atomic | When $M$ is tiny (decode `M = 1..16`), `⌈M/128⌉ × ⌈N/128⌉` produces too few tiles to fill 132+ SMs or 256 CUs! Splitting $K$ restores full-chip HBM parallelism | Skinny decode GEMMs (`M ≪ N, K`) |
| **Stream-K** | Assigns a continuous stream of `(tile, k_slice)` work units equally across all SMs/CUs, eliminating partial-wave tails without fixed Split-K power-of-2 waste | Avoids the tail effect when total tiles isn't a multiple of `num_SMs` / `num_CUs` | Variable batch sizes & MoE projections |

---

## 2. Quantized GEMM Paths: W4A16 vs Native Block-Scaled W8A8 & W4A4

A checkpoint precision label never tells you how the GEMM actually runs ([precision-and-kernels.md](../reports/precision-and-kernels.md)). At the kernel level, there are **three fundamentally different execution paths**:

| Path | Stored Weights | Runtime Activations | What Runs Inside the Inner Loop | Hardware Ceiling |
| --- | --- | --- | --- | --- |
| **W4A16 Dequant-in-Registers** (e.g. Marlin, FlashInfer CuTe-DSL W4A16) | 4-bit packed (`INT4`/`NVFP4`) + scales | BF16 / FP16 | Loads 4-bit nibbles from HBM, **unpacks & converts to BF16 in registers/ALU** via bit-twiddling (`lop3`/`prmt`), then runs **BF16 Tensor/Matrix Cores** [R20-V-FIFP4] | **HBM bandwidth wins** at small batch (hits BF16 compute ceiling around **$M^* \approx 79\text{–}88$ tokens**, losing to W8A8/W4A4 above that!) |
| **Fine-Grained FP8 W8A8** (e.g. DeepSeek `[128,128]` / DeepGEMM / AITER FP8) | FP8 E4M3 `[128, 128]` FP32 block scales | Dynamic FP8 E4M3 `[1, 128]` per-token-group | Runs FP8 Tensor/Matrix Core MMA per 128-element $K$-chunk, multiplying FP32 block scales `s_A * s_B` in software per chunk (on Hopper SM90, also promotes out of reduced-precision internal accumulators; SM100/103 & CDNA4 provide full FP32 internal accumulation, while hardware-native block scaling in MMA is OCP **MXFP8 `[1,32]` E8M0**, not FP32 `[128,128]`) | Near **FP8 peak** (4.5–5.0 PFLOPS); software scale-promotion cost is smaller on SM100/103 & CDNA4 |
| **Native Block-Scaled W4A4** (NVIDIA NVFP4 `tcgen05` vs AMD CDNA4 MXFP4 `MFMA`) | E2M1 nibbles + hardware scale tensor (`SFA`/`SFB`) | Dynamically quantized E2M1 + scale tensor | **Hardware applies block scales natively inside the MMA instruction!** No register dequantization to BF16 [ACA-EXEC-CUTLASS-SCALES] [KRN-AMD-CDNA4-ARCH] | **Full FP4 peak** (**13.5–15.0 PF dense** B300 NVFP4; **10.1 PF dense** MI355X MXFP4) + ~3.56–3.76× lower HBM weight traffic |

---

## 3. Scale-Factor Swizzling (`SFA`/`SFB`) & Hardware Alignment Contracts

Why do vLLM and SGLang spend seconds running `process_weights_after_loading()` / weight preshuffling on startup?

1. **Block-Scaled MMA Equation:** For every inner group $g$ of size $G$ along $K$ ($G = 16$ for NVFP4 with E4M3 scale; $G = 32$ for OCP MXFP4 with E8M0 scale) [ATTQ-TE-NV] [ATTQ-OCPMX]:
   $$D_{m,n} = \alpha_{\text{global}} \sum_{g=0}^{K/G - 1} \left(s^{(A)}_{m,g} \cdot s^{(B)}_{n,g}\right) \sum_{j=0}^{G-1} q^{(A)}_{m, gG+j} \cdot q^{(B)}_{n, gG+j}$$
2. **Interleaved Scale Layout (CUTLASS Example 72a on SM100/SM103):** The Blackwell `tcgen05` block-scaled MMA instruction cannot read arbitrary row-major scale tensors efficiently. It requires scale tensors (`SFA`, `SFB`) packed into **`128 × 4` swizzled layout atoms** (matching the warp/TMEM fragment ownership), plus **16-byte (32-element NVFP4) alignment** along $K$ [ACA-EXEC-CUTLASS-72A].
3. **AMD CDNA4 Preshuffled Weights (`AITER` / `ck_tile`):** Similarly, AMD `AITER` preshuffles FP8 and MXFP4 weight matrices (`shuffle_weight`) at load time so `buffer_load` delivers operands straight into the exact 64-lane `MFMA` register layout without runtime `ds_read` transposes or bank conflicts [KRN-AMD-AITER-REL].
4. **Global Scale Convention Hazard:** NVIDIA ModelOpt stores `weight_scale_2` as a **dequantization multiplier** (`w ≈ g · s · q`), whereas `compressed-tensors` stores the **reciprocal** (`1/g`) and the loader must invert it before computing `alpha = g_weight × g_input` [ATTQ-V-MODELOPT-STABLE] [ATTQ-V-CT-NV-STABLE].

---

## 4. Epilogue Fusion: Eliminating Round-Trips

For a matrix output of shape `[M = 4096, N = 8192]` in BF16 (`64 MiB`):
- **Unfused:** GEMM writes `64 MiB` BF16 → separate kernel reads `64 MiB` + residual `64 MiB`, computes SiLU/quantization, writes quantized output `32 MiB` + scales → **224 MiB HBM traffic**.
- **Fused Epilogue:** Inside the GEMM kernel's epilogue, values are already sitting in registers/TMEM in FP32. Applying bias, SwiGLU gating (when gate+up are interleaved), residual add (noting that a live `residual` stream for the next block must still be written out), or **per-group dynamic FP8/NVFP4/MXFP4 quantization** along $N$ (where the group size $G$ divides the CTA's $N$-tile; full-row per-token `amax` across all $N$ cannot fuse inside a single independent CTA without cross-CTA sync) eliminates the intermediate BF16 write+read and cuts an extra kernel launch!

---

## Primary Sources

- `[ACA-EXEC-CUTLASS-SCALES]` / `[ACA-EXEC-CUTLASS-72A]` / `[KRN-CUTLASS-REL]` NVIDIA CUTLASS 4.9.0 block-scaled NVFP4/MXFP4 GEMM & Example 72a.
- `[ATTQ-TE-NV]` / `[ATTQ-OCPMX]` NVFP4 (`[1,16]` E4M3) & OCP MX v1.0 (`[1,32]` E8M0) specifications.
- `[R20-V-FIFP4]` vLLM FlashInfer CuTe-DSL W4A16 linear kernel.
- `[KRN-AMD-CDNA4-ARCH]` / `[KRN-AMD-AITER-REL]` / `[KRN-AMD-CK-REPO]` AMD CDNA4 scaled MFMA, AITER preshuffled GEMM and Composable Kernel.
- `[ATTQ-V-MODELOPT-STABLE]` / `[ATTQ-V-CT-NV-STABLE]` vLLM ModelOpt vs compressed-tensors scale conventions.
