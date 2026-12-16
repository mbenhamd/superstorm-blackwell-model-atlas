# 02 · Memory Hierarchy, Coalescing, Bank Conflicts & Async Data Movement

**Stack Layer:** Layer 2 (Memory Hierarchy & Data Movement) · **Related:** [01 · Hardware Execution](01-hardware-execution-models.md) · [03 · Roofline](03-roofline-and-performance-modeling.md) · [07 · GEMM Kernels](07-gemm-and-quantized-gemm-kernels.md)

LLM inference performance is overwhelmingly governed by **how many bytes cross each level of the memory hierarchy** and **whether data transfers overlap with compute**. Writing fast CUDA or HIP kernels means engineering data layouts that match hardware cache lines, shared-memory banks, and asynchronous DMA engines.

---

## 1. The Memory Hierarchy Ladder (NVIDIA Blackwell vs AMD CDNA4)

```mermaid
flowchart TB
  subgraph Tier1["Fastest · Private to Thread / Lane (~1 cycle)"]
    R_NV["NVIDIA: 32-bit Register File (RF)<br/>+ 256 KiB Tensor Memory (TMEM) per SM (SM100/103)"]
    R_AMD["AMD: SGPR (Scalar) · VGPR (Vector) · AGPR (Matrix Accum)"]
  end

  subgraph Tier2["On-Chip Scratchpad · Shared by Block / Workgroup (~20–30 cycles)"]
    S_NV["NVIDIA Shared Memory (SMEM)<br/>Up to 228 KiB/SM (227 KiB/blk) · 32 banks × 4B<br/>Fed by Hardware TMA Engine"]
    S_AMD["AMD Local Data Share (LDS)<br/>CDNA3: 64 KiB (32 banks) → CDNA4: 160 KiB (64 banks · 256 B/clk)<br/>Fed by buffer_load ... lds"]
  end

  subgraph Tier3["On-Chip Caches · Hardware Managed (~35–250 cycles)"]
    C_NV["NVIDIA: L1/Texture per SM → Unified L2 (shared across SMs)"]
    C_AMD["AMD: L1 Vector/Scalar Cache per CU → L2 per XCD → Infinity Cache (MALL) on 2 IODs"]
  end

  subgraph Tier4["Off-Chip High-Bandwidth Memory (~400–600+ cycles)"]
    H_NV["NVIDIA B300: 288 GB HBM3e · up to 8 TB/s"]
    H_AMD["AMD MI355X: 288 GB HBM3E · up to 8 TB/s"]
  end

  Tier1 <--> Tier2 <--> Tier3 <--> Tier4
```

*Latency cycles shown above are architectural order-of-magnitude guides; exact latencies depend on SKU clock, bank contention, cache hits, and XCD/IOD routing [KRN-FA3-PAPER] [KRN-AMD-CDNA4-ARCH].*

### Reference Bandwidth Scaling Across Tiers

In FlashAttention-3 Table 1 (Hopper H100 SXM5 reference, p. 3), on-chip Shared Memory provides ~31 TB/s aggregate GPU bandwidth, L2 provides ~12 TB/s, and HBM3 provides 3.35 TB/s — an order-of-magnitude gap between on-chip SRAM and off-chip HBM [KRN-FA3-PAPER]. On Blackwell Ultra B300 and MI355X, HBM3e rises to **8 TB/s**, while Tensor/Matrix Core compute scales even faster (4.5–5.0 PFLOPS dense FP8; **13.5–15.0 PFLOPS dense NVFP4** on B300 and **10.1 PFLOPS dense MXFP4** on MI355X) [FP8H-BWULTRA] [FP8H-HGX] [KRN-AMD-CDNA4-ARCH]. Every extra HBM round-trip becomes *proportionally more expensive* on newer silicon.

---

## 2. Global Memory Coalescing & Vectorized Loads

When threads in a warp (32 lanes) or wavefront (64 lanes) issue a global memory load, the memory controller coalesces addresses falling into the same **memory sector / cache line**:

- **NVIDIA:** 32-byte HBM sectors, 128-byte L1 cache lines.
- **AMD CDNA3 / CDNA4 (`gfx942` / `gfx950`):** **128-byte L1 vector data cache lines** and 128-byte L2 read lines (doubled from 64B in CDNA1/CDNA2; L2 supports 64-byte write granularity) [KRN-AMD-CDNA4-ARCH].

### Worked Calculation: Coalesced vs Strided Access

Suppose a kernel reads a `[M, K]` BF16 matrix (`2 bytes/element`) stored in row-major order (`K = 4096`):

| Access Pattern | Thread Mapping | Bytes Requested per Warp (32 lanes) | 32B Sectors Transferred (NVIDIA) | Effective HBM Efficiency |
| --- | --- | --- | --- | --- |
| **Contiguous scalar BF16** | Thread `t` reads `A[row, t]` | `32 × 2 B = 64 B` (2 contiguous 32B sectors) | **2 sectors (64 B)** | **100%** (64B useful / 64B fetched) |
| **Vectorized 128-bit (`uint4`/`float4`)** | Thread `t` reads 8 contiguous BF16 (`16 B`) | `32 × 16 B = 512 B` (4 × 128B lines) | **16 sectors (512 B)**, 8× fewer load instructions | **100%** + 8× lower instruction issue overhead |
| **Column-strided BF16** (`stride = 4096 elems = 8192 B`) | Thread `t` reads `A[t, col]` | `32 × 2 B = 64 B` spread across 32 distinct lines | **32 sectors (1,024 B)** | **6.25%** (64B useful / 1,024B fetched — **16× wasted bandwidth**) |

On **AMD CDNA3/CDNA4 wave64**, the same column-strided BF16 load touches 64 separate **128-byte** L1D/L2 cache lines (`8,192 B` fetched for `128 B` useful — **1.56% efficiency, 64× waste** at cache-line granularity!). This is why vectorized 128-bit loads (`ld.global.v4.u32` on CUDA; `buffer_load_dwordx4` on ROCm) over the innermost contiguous dimension are mandatory in RMSNorm, RoPE, quantization, and GEMM tile loaders.

---

## 3. Shared Memory (SMEM) & LDS Bank Conflicts — Plus XOR Swizzling

NVIDIA SMEM and AMD CDNA3 LDS are partitioned into **32 × 4-byte banks** (`bank = (addr / 4) % 32`, `128 B/clk`), whereas **AMD CDNA4 (`gfx950` / MI355X) doubles LDS to 64 × 4-byte banks** (`bank = (addr / 4) % 64`, **`256 B/clk`**) alongside expanding capacity to 160 KiB/CU [KRN-CUDA-PROG-GUIDE] [KRN-AMD-CDNA4-ARCH] [KRN-AMD-HIP-PROG].

- **Conflict-free (1 cycle):** All lanes in a request phase hit distinct banks, OR multiple lanes read the exact same 32-bit word (hardware broadcast).
- **N-way bank conflict (N cycles):** $N$ lanes access *different* addresses that map to the *same* bank; the hardware serializes those $N$ accesses across $N$ cycles.
- **Critical CDNA3 vs CDNA4 divergence:** Because CDNA4 serves 64 banks (`256 B/clk`) per phase instead of 32 (`128 B/clk`), a `128 B` row stride spans only half of CDNA4's bank ring. Swizzle patterns tuned for 32-bank SMEM/CDNA3 (`c ^ (r % 8)` over 128B rows) trigger a **2-way conflict** on 64-bank CDNA4 (`r = 0` and `r = 8` both map to bank 0); conflict-free `256 B/clk` `ds_read_b128` on CDNA4 requires a **256B / 16-chunk swizzle** (or 64-bank-aware layout in `ck_tile` / AITER) [KRN-AMD-CDNA4-ARCH].

![Shared Memory / LDS Bank Conflicts vs XOR Swizzling](figures/bank-conflict-swizzle.svg)

### Worked Example: Why a Naive `32 × 32` FP32 Transpose Suffers Severe Conflicts

In a row-major `float tile[32][32]` array (row stride = `128 bytes = 32 banks`):
- **Row read (`tile[0][tid]`):** addresses are `0, 4, 8, ..., 124` → banks `0..31` → **0 conflicts (1 cycle)** on both 32-bank and 64-bank architectures.
- **Column read (`tile[tid][0]`):**
  - On **32-bank NVIDIA SMEM / AMD CDNA3:** `bank = (tid * 32) % 32 = 0` for every thread → **32-way bank conflict (32× slower!)**.
  - On **64-bank AMD CDNA4 (`gfx950`):** `bank = (tid * 32) % 64` alternates between **bank 0** (even rows) and **bank 32** (odd rows) → **16-way conflict across 32 lanes** (32-way across 64 lanes).

### Two Fixes Compared

| Technique | Formula | Pros | Cons |
| --- | --- | --- | --- |
| **Padding (`+1` or `+8` cols)** | `tile[row][col]` with stride `33` (FP32) or `32 + 8` (BF16) | Trivial to code | Wastes SRAM/LDS capacity; breaks **128-bit vectorized loads/TMA alignment** |
| **XOR Swizzling** (CUTLASS / CuTe / FA3 / FA4 / CK standard) | Physical chunk = `col_chunk ^ (row & mask)` (mask `7` for 32-bank 128B rows; 16-chunk/256B swizzle for 64-bank CDNA4) | **Zero wasted bytes**, preserves 128-bit vector/TMA alignment, conflict-free for *both* row writes and column/MMA fragment reads | Slightly more complex indexing (automated by CuTe `Swizzle<B,M,S>` and CK `ck_tile`) |

**Verify 32-Bank XOR Swizzling (NVIDIA SMEM / AMD CDNA3) on an 8-chunk (16B each) BF16 row:**
Suppose each 128B row holds 8 contiguous 16-byte chunks (`c ∈ 0..7`), where chunk `c` occupies 4 banks (`4c .. 4c+3`). If row `r` stores logical chunk `c` at physical slot `c_phys = c ^ (r % 8)`:
- **Row write (TMA or `cp.async` along row `r`):** As `c` runs `0..7`, `c ^ (r % 8)` is a bijection on `0..7` → hits all 32 banks once → **0 conflicts**.
- **Column / MMA load (8 threads read logical chunk `c = 0` across rows `r = 0..7`):** Physical slots are `0^0=0, 0^1=1, ..., 0^7=7` → 8 distinct 4-bank groups → **0 conflicts**. *(On 64-bank CDNA4, scale the swizzle period across 16 chunks / 256B so `r = 0..15` cover all 64 banks without colliding at `r = 8`.)*

---

## 4. Asynchronous Data Movement & Pipelining: TMA vs Direct-to-LDS

In older synchronous kernels, threads stalled while waiting for HBM loads (`GMEM → RF → SMEM`), burning both registers and cycles. Modern NVIDIA and AMD kernels decouple global loads from compute using **multi-stage software pipelines**:

```mermaid
sequenceDiagram
  participant HBM as HBM3e (Off-Chip)
  participant DMA as Async Copy Engine<br/>(CUDA TMA / AMD buffer_load_lds)
  participant SRAM as SMEM / LDS Ring Buffer<br/>(Stages 0, 1, 2)
  participant MMA as Tensor / Matrix Core<br/>(tcgen05 / MFMA)

  Note over HBM,MMA: Stage 0 Prefetch (Prologue)
  DMA->>HBM: Issue Async Tile k=0
  HBM-->>SRAM: Write Stage 0 (bypassing RF/VGPRs)
  DMA->>HBM: Issue Async Tile k=1
  Note over SRAM,MMA: Steady-State Overlap Loop
  SRAM->>MMA: Compute Tile k=0 (mbarrier / s_waitcnt vmcnt(1))
  HBM-->>SRAM: Write Stage 1 while MMA runs!
  DMA->>HBM: Issue Async Tile k=2
  SRAM->>MMA: Compute Tile k=1 (Stage 0 now free for k=3)
```

### NVIDIA Hopper / Blackwell: TMA + `mbarrier` + `TMEM`

1. **Tensor Memory Accelerator (TMA):** Hardware unit that accepts a multi-dimensional tensor descriptor (`CUtensorMap`), performs bounds checking, out-of-bounds zero-padding, and swizzling in hardware, and transfers tiles directly `GMEM ↔ SMEM` using **a single thread instruction** (`cp.async.bulk.tensor`) — zero registers used for data transit and zero address math per element [KRN-CUDA-HOPPER-TUNING] [KRN-CUDA-PROG-GUIDE].
2. **Asynchronous Barriers (`mbarrier`):** Producer threads call `mbarrier.arrive.expect_tx` with the exact byte count; the TMA hardware automatically decrements the transaction counter as bytes land in SMEM. Consumer threads wait on `mbarrier.try_wait.parity` before issuing `wgmma` or `tcgen05.mma`.
3. **TMA Multicast (SM90+ Clusters):** Inside a Thread Block Cluster (e.g., 2×1 or 2×2 CTAs), one TMA read from HBM/L2 can multicast the same weight or activation tile into multiple SMs' SMEM simultaneously, reducing L2/HBM read amplification.

### AMD CDNA3 / CDNA4: Direct-to-LDS (`buffer_load ... lds`) + `s_waitcnt`

1. **Direct Global-to-LDS (`buffer_load_dword ... lds` on CDNA3/4 and 128-bit `buffer_load_dwordx4 ... lds` added on CDNA4 `gfx950`):** Hardware buffer instructions read directly from global memory into LDS **without occupying VGPRs**, using a 128-bit scalar buffer descriptor (`SGPR[0:3]`) that provides automatic hardware out-of-bounds clamping/zeroing [KRN-AMD-CDNA4-ARCH].
2. **Explicit Hardware Wait Counters (`s_waitcnt`):** Instead of `mbarrier` parity objects, AMDGCN tracks in-flight memory operations in hardware FIFO counters:
   - `vmcnt(N)`: Wait until at most `N` vector memory (HBM/L2/L1) operations remain outstanding.
   - `lgkmcnt(N)`: Wait until at most `N` LDS / scalar / GDS operations remain outstanding.
   - By inserting `s_waitcnt vmcnt(2)` instead of `vmcnt(0)`, a CDNA4 kernel consumes tile `k` from LDS while tiles `k+1` and `k+2` are still flying in from HBM3E.
3. **160 KiB / 64-Bank LDS on CDNA4 (`gfx950`):** Expanding LDS from 64 KiB (`gfx942`) to 160 KiB (`gfx950`) with 256 B/clk bandwidth lets AITER and `ck_tile` keep full double-buffered `A` and `B` tiles in LDS alongside `MFMA` pipelines without sacrificing tile size [KRN-AMD-CDNA4-ARCH] [KRN-AMD-CK-REPO].

---

## 5. Register Spilling & Cache Persistence (L2 / MALL)

### Register Spilling (The Silent Killer)

When a kernel's live variables exceed the per-thread register ceiling (maximum **255 32-bit registers/thread** on CUDA; maximum **256 VGPRs + 256 AGPRs** on CDNA depending on occupancy/wave mode), the compiler **spills** values to thread-private **Local Memory** (CUDA) or **Scratch Memory** (ROCm) — which is physically backed by L1 → L2 → HBM!
- **Symptom:** Arithmetic intensity looks great on paper, yet `ncu` reports non-zero `l1tex__t_sectors_pipe_lsu_mem_local_op_ld/st` or `rocprof-compute` reports non-zero `SCRATCH` traffic, collapsing performance by 2–10×.
- **Blackwell mitigation:** Moving MMA accumulators out of RF into **256 KB TMEM** directly eliminates the largest historical cause of register spills in GEMM and FlashAttention [KRN-CUDA-PROG-GUIDE] [ATTF-FA4-PAPER].

### L2 Cache & AMD Infinity Cache (MALL) Locality

- **NVIDIA L2 Persistence (`cudaAccessPolicyWindow` / eviction priorities):** PTX exposes explicit cache eviction qualifiers (`.level1::eviction_priority` / `.level2::eviction_priority`, e.g., `.L2::evict_first` for streaming KV pages that won't be reused soon, `.L2::evict_last` for hot weight tiles or shared prefixes, plus `applypriority.async.bulk` on Hopper/Blackwell) [FP8H-PTX94].
- **AMD XCD L2 & IOD MALL:** Each of MI355X's 8 XCDs has its own L2 slice, backed by the global Infinity Cache (Memory Attached Last Level — MALL) across the 2 IODs [KRN-AMD-CDNA4-ARCH]. Persistent GEMMs use **L2-friendly group/swizzle ordering** (computing `8 × 8` clusters of output tiles before stepping across `N`) so weight tiles remain resident in L2 instead of being evicted between waves.

---

## Primary Sources

- `[KRN-CUDA-PROG-GUIDE]` NVIDIA CUDA C++ Programming Guide (shared memory banks, coalescing, TMA, TMEM, mbarrier).
- `[KRN-CUDA-HOPPER-TUNING]` NVIDIA Hopper Tuning Guide (TMA, 228 KB SMEM, cluster multicast).
- `[FP8H-PTX94]` NVIDIA PTX ISA 9.4 (eviction priority hints, `tcgen05` memory qualifiers).
- `[KRN-FA3-PAPER]` FlashAttention-3 (`arXiv:2407.08608v2`, Table 1 p. 3 memory hierarchy bandwidths).
- `[ATTF-FA4-PAPER]` FlashAttention-4 (`arXiv:2603.05451v1`, §3.1 TMEM accumulators and shared memory roofline).
- `[KRN-AMD-CDNA4-ARCH]` AMD Instinct MI350 Series (`gfx950`, 160 KB LDS, 2 IODs, MALL, direct-to-LDS).
- `[KRN-AMD-HIP-PROG]` AMD ROCm HIP Porting Guide (LDS banks, wave64 coalescing, scratch memory).
- `[KRN-AMD-CK-REPO]` AMD Composable Kernel (`ck_tile` XOR swizzling & XCD tile mapping).
