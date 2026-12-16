# 01 · Hardware Execution Models: NVIDIA SM (`SM90`/`SM100`/`SM103`) vs AMD CDNA3/CDNA4 (`gfx942`/`gfx950`)

**Stack Layer:** Layer 1 (Silicon & Execution Architecture) · **Related:** [02 · Memory Hierarchy](02-memory-hierarchy-and-data-movement.md) · [03 · Roofline](03-roofline-and-performance-modeling.md) · [B300 Reference](../hardware/B300-8GPU.md) · [MI355X Platform](../amd/materiel/README.md)

Understanding why an LLM kernel reaches 75% of peak compute on one GPU and stalls at 25% on another starts with how instructions, threads, register files, and matrix units are physically partitioned on silicon.

---

## 1. Structural Anatomy: NVIDIA Blackwell SM vs AMD CDNA4 XCD/CU

Both NVIDIA Blackwell Ultra (`B300`, compute capability `10.3`) and AMD Instinct (`MI355X`, CDNA4 `gfx950`) ship with **288 GB nominal HBM3E** and **8 TB/s peak HBM bandwidth per GPU** [FP8H-B300-GUIDE] [KRN-AMD-CDNA4-ARCH]. Under the hood, however, their execution topologies diverge sharply.

```mermaid
flowchart LR
  subgraph NV["NVIDIA Blackwell Datacenter SM (SM100 / SM103)"]
    direction TB
    SM_T["Thread Block (CTA) / 2-SM Cluster Pair"]
    SM_P["4 SM Sub-Partitions<br/>Each: Warp-32 Scheduler · FP32/INT32 ALU · SFU (MUFU.EX2)"]
    SM_TC["5th-Gen Tensor Core (tcgen05.mma)<br/>Single-thread async issue · 1-SM or 2-SM CTA pair"]
    SM_TM["256 KiB Tensor Memory (TMEM)<br/>Dedicated MMA accumulators & A-operand"]
    SM_SM["Up to 228 KiB Shared Memory + L1<br/>(227 KiB/block max) · Hardware TMA Engine"]
    SM_T --> SM_P
    SM_P --> SM_TC
    SM_SM --> SM_TC --> SM_TM
  end

  subgraph AMD["AMD CDNA4 Chiplet Hierarchy (MI355X · gfx950)"]
    direction TB
    XCD["8 × XCD Chiplets (TSMC N3P)<br/>32 active CUs/XCD = 256 active CUs total"]
    CU["Compute Unit (CU)<br/>4 SIMD Units · Wavefront-64 Scheduler"]
    SALU["Scalar Unit (SALU + SGPRs)<br/>Uniform loop indices, descriptors, branches"]
    VALU["Vector ALU (VALU + VGPRs) &<br/>4 Matrix Cores (MFMA + AGPRs)<br/>Native BF16, OCP FP8, MXFP6, MXFP4"]
    LDS["160 KiB Local Data Share (LDS) / CU<br/>64 banks (256 B/clk) · buffer_load ... lds · L1 (128B line)/L2 per XCD"]
    IOD["2 × I/O Dies (TSMC N6)<br/>Infinity Cache (MALL) + 8 HBM3E stacks + 7 xGMI links"]
    XCD --> CU
    CU --> SALU
    CU --> VALU
    LDS --> VALU
    XCD --> IOD
  end
```

![NVIDIA Blackwell SM vs AMD CDNA4 XCD and CU Microarchitecture](figures/sm-vs-cu-architecture.svg)

### Side-by-Side Microarchitectural Comparison

| Dimension | NVIDIA Hopper (`H100/H200`, `SM90`) | NVIDIA Blackwell Ultra (`B300`, `SM103`) | AMD CDNA3 (`MI300X`, `gfx942`) | AMD CDNA4 (`MI355X`, `gfx950`) |
| --- | --- | --- | --- | --- |
| **Die Topology** | Monolithic die | Dual-die package unified over NV-HBI | 8 XCDs + 4 IODs | **8 XCDs (N3P) + 2 IODs (N6)** [KRN-AMD-CDNA4-ARCH] |
| **Compute Units** | 132 SMs (H100 SXM5) | Blackwell Ultra SM103 array (SKU-dependent; inspect host) | 304 active CUs (38/XCD) | **256 active CUs** (32/XCD, 4×9 physical arrays w/ harvesting) [KRN-AMD-CDNA4-ARCH] |
| **Lockstep Execution Width** | **Warp = 32 threads** | **Warp = 32 threads** | **Wavefront = 64 threads** (`wave64`) | **Wavefront = 64 threads** (`wave64`) [KRN-AMD-HIP-PROG] |
| **Matrix Instruction** | `wgmma.mma_async` (4-warp warpgroup = 128 threads) | **`tcgen05.mma`** (single-thread async issue; 1-SM or 2-SM CTA pair) [FP8H-PTX94] | `v_mfma_*` (wave64 Matrix Core) | **CDNA4 `MFMA` + block-scaled MFMA** (FP8, MXFP6, MXFP4) [KRN-AMD-CDNA4-ARCH] |
| **Matrix Accumulator Storage** | General Register File (RF) | **Dedicated 256 KiB TMEM per SM** [KRN-CUDA-PROG-GUIDE] | Dedicated **AGPR** + VGPR (unified 512 KiB/CU = 128 KiB/SIMD pool) | Dedicated **AGPR** + VGPR (unified 512 KiB/CU = 128 KiB/SIMD pool) |
| **Scratchpad / Shared Memory** | Up to **228 KiB/SM** (227 KiB/block max; 32 banks × 4B) [KRN-CUDA-HOPPER-TUNING] | Up to **228 KiB/SM** (227 KiB/block max; 32 banks × 4B) [ATTR-HW-TUNING] | **64 KiB LDS/CU** (32 banks × 4B = 128 B/clk) | **160 KiB LDS/CU** (2.5× CDNA3; **64 banks × 4B = 256 B/clk**) [KRN-AMD-CDNA4-ARCH] |
| **FP8 Representation** | OCP E4M3 / E5M2 | OCP E4M3 / E5M2 | `E4M3FNUZ` / `E5M2FNUZ` (bias differs from OCP!) | **OCP E4M3 / E5M2** (aligned with NVIDIA/OCP) [KRN-AMD-CDNA4-ARCH] |
| **Native FP4 Format** | Emulated / W4A16 only | **NVFP4 (`[1,16]` E4M3 + FP32)** & MXFP4 (`[1,32]` E8M0) [ATTQ-TE-NV] | No native FP4 acceleration [ATTQ-AMD-MX] | **Native OCP MXFP4 (`[1,32]` E8M0)** & MXFP6 [KRN-AMD-CDNA4-ARCH] |
| **INT8 Tensor / Matrix** | Native `wgmma` INT8 | `tcgen05.mma.kind::i8` omits `sm_103a`; legacy `mma.sync`/`dp4a` remain (HGX table: 3 sparse POPS across 8 B300 vs 72 on B200) [FP8H-PTX94] [FP8H-HGX] | Native `v_mfma_i32_*` INT8 | Native INT8 Matrix Core (5.0 POPS dense / 10.1 sparse per MI355X) [KRN-AMD-CDNA4-ARCH] |
| **Special Function Unit (`EXP2`)** | 16 ops/clk/SM | **32 ops/clk/SM on SM103** vs 16 on B200 SM100 [ATTF-FA4-PAPER] | Transcendental vector pipe (`v_exp_f32`) | Transcendental vector pipe (`v_exp_f32`) |
| **Hardware Partitioning** | MIG (up to 7 instances; isolated SM/memory slices) | MIG | SPX/CPX/NPS1/NPS4 | **SPX/NPS1** (1×288 GB), **DPX/NPS2** (2×144 GB), **QPX/NPS2** (4×72 GB) & **CPX/NPS2** (8×36 GB) [AAC-MI350-ARCH] |

---

## 2. Warp-32 vs Wavefront-64: Why Width Changes Kernel Design

A GPU executes a group of threads in lockstep (SIMT — Single Instruction, Multiple Threads). On NVIDIA datacenter GPUs, that group is a **32-thread warp**. On AMD CDNA3/CDNA4 GPUs, it is a **64-thread wavefront** (`wave64`) [KRN-AMD-HIP-PROG].

### Concrete Mechanisms Affected by 32 vs 64 Width

1. **Divergence Blast Radius.** If thread 0 takes the `if` branch and threads 1–63 take the `else` branch, AMD executes *both* paths across 64 lanes (halving utilization across 64 lanes instead of 32). Boundary checks on short rows (e.g., head dimension `d = 64` or small sequence lengths) map cleanly onto a single wave64, whereas `d = 32` wastes half a wavefront on AMD while filling a full warp on NVIDIA.
2. **Reduction Tree Depth.** A warp-wide butterfly reduction using `__shfl_xor_sync` takes $\log_2(32) = 5$ steps on CUDA (`offset = 16, 8, 4, 2, 1`). On CDNA wave64, a full wavefront reduction requires $\log_2(64) = 6$ steps (`offset = 32, 16, 8, 4, 2, 1`), and lane masks MUST be `uint64_t` (`__ballot` returns 64 bits on ROCm vs 32 bits in `__ballot_sync` on CUDA) [KRN-AMD-HIP-PROG].
3. **Scalar Unit (`SALU` / `SGPR`) Advantage on AMD.** On NVIDIA SMs, uniform address calculations and loop counters execute on warp-uniform datapaths (`UR` uniform registers on Turing+); on AMD CDNA, the **Scalar ALU (SALU)** with dedicated **SGPRs** is an explicit architectural execution unit running concurrently with the Vector ALU (`VALU`) and Matrix Cores (`MFMA`). Well-written HIP/AMDGCN kernels keep loop bounds, buffer descriptors (`s_buffer_load`), and tile base pointers strictly in SGPRs to avoid burning VGPRs and lowering occupancy.
4. **Coalescing Granularity.** A single contiguous `float32` load from a CUDA warp requests $32 \times 4 = 128\text{ bytes}$ (one 128B L1 cache line / four 32B HBM sectors). A single contiguous `float32` load from an AMD CDNA3/CDNA4 wave64 requests $64 \times 4 = 256\text{ bytes}$ (**two 128B L1D cache lines** [KRN-AMD-CDNA4-ARCH]). Strided accesses on wave64 can trigger twice as many cache-line fetches per instruction if tile layouts are ported blindly from CUDA.

---

## 3. Blackwell's `tcgen05` + `TMEM` Shift vs Hopper `WGMMA` and CDNA4 `MFMA`

One of the deepest architectural transitions in modern LLM kernel development is how matrix multiply-accumulate (MMA) instructions interact with register files.

### Evolution on NVIDIA (`SM80` → `SM90` → `SM100/SM103`)

- **Ampere (`SM80`) `mma.sync`**: Synchronous at warp level (32 threads). Both input fragments ($A$, $B$) and the FP32 accumulator ($C/D$) live in the **Register File (RF)**. Large tiles quickly exhaust the 65,536 32-bit registers per SM.
- **Hopper (`SM90`) `wgmma.mma_async`**: Asynchronous at **warpgroup level** (4 warps = 128 threads). Operand $B$ (and optionally $A$) is read directly from Shared Memory via matrix descriptors, reducing RF reads — *but the FP32 accumulator still lives in the Register File*, forcing FlashAttention-3 and CUTLASS GEMM kernels to carefully juggle register budgets (`setmaxnreg.dec` / `setmaxnreg.inc`) between producer and consumer warpgroups [KRN-FA3-PAPER].
- **Blackwell (`SM100` / `SM103`) `tcgen05.mma` + `TMEM`**:
  - Introduces **256 KiB of dedicated Tensor Memory (`TMEM`) per SM** explicitly designed to hold MMA accumulators (and optionally operand $A$) [KRN-CUDA-PROG-GUIDE] [ATTF-FA4-PAPER].
  - Issued asynchronously by a **single thread** (rather than requiring a 4-warp warpgroup lockstep issue), freeing other warps to perform softmax, epilogue conversion, or TMA issue with minimal register pressure.
  - Supports **2-SM CTA Pair cooperation**: two CTAs in a cluster execute a single larger MMA tile cooperatively (e.g., `256 × 256 × K` vs two independent `128 × 256 × K` CTAs), halving operand-$B$ global-to-SMEM traffic per SM via cluster distributed shared memory [KRN-CUTLASS-REL] [ATTF-FA4-PAPER].
  - **B200 (`SM100`) vs B300 (`SM103`) asymmetry:** The FlashAttention-4 paper (§2.2, p. 4) documents that B300 doubles hardware exponential (`MUFU.EX2`) throughput from **16 to 32 ops/clock/SM** relative to B200 [ATTF-FA4-PAPER]. Because Tensor Core FLOPs doubled from Hopper to Blackwell while B200's SFU stayed at 16 ops/clk, B200 attention kernels had to emulate `exp2` via FMA polynomials; on B300 (`SM103`), native SFU throughput relaxes that bottleneck (and upstream FA4 source `flash_fwd_sm100.py` disables polynomial emulation on SM103 by default [FP8A-FA4-SM100]). Meanwhile, `tcgen05.mma.kind::i8` omits `sm_103a` in PTX ISA 9.4 [FP8H-PTX94].

### Evolution on AMD (`CDNA3 gfx942` → `CDNA4 gfx950`)

- **Wavefront-level `MFMA` instructions** execute on each SIMD's dedicated Matrix Core (4 SIMDs × 1 Matrix Core = 4 Matrix Cores per CU), writing accumulators into **AGPRs** (Accumulator General Purpose Registers) separate from general vector registers (**VGPRs**), sharing the unified 512 KiB/CU (128 KiB/SIMD) physical register pool.
- **CDNA4 (`gfx950`) upgrades three bottlenecks simultaneously** [KRN-AMD-CDNA4-ARCH]:
  1. **LDS grows from 64 KiB (32 banks, 128 B/clk) → 160 KiB (64 banks, 256 B/clk) per CU**, enabling double-buffered GEMM and FlashAttention tiles with double the on-chip read bandwidth without shrinking tile sizes.
  2. **Native block-scaled MFMA** executes **OCP FP8**, **MXFP6**, and **MXFP4** (`[1,32]` E8M0 microscaling) directly in Matrix Cores — reaching **5.0 PFLOPS dense FP8** and **10.1 PFLOPS dense MXFP4** per MI355X GPU (published chip specs) [KRN-AMD-CDNA4-ARCH].
  3. **2 consolidated IODs** (down from 4 on MI300X) reduce cross-XCD die-to-die hop asymmetry and host the global Infinity Cache (MALL).

---

## 4. Occupancy, Latency Hiding & Chiplet Scheduling

**Occupancy** is the ratio of active warps (CUDA) or active wavefronts (ROCm) resident on an SM/CU to the hardware maximum.

$$\text{Occupancy} = \frac{\text{Active Warps (or Wavefronts) per SM/CU}}{\text{Max Hardware Warps (or Wavefronts) per SM/CU}}$$

### Resource Limiters

On every kernel launch, the SM or CU assigns thread blocks/workgroups until **the tightest of four limits** hits saturation:

1. **Registers per thread** (`RF` per SM on CUDA; `VGPR + AGPR` and `SGPR` per SIMD on ROCm).
2. **Shared Memory / LDS per block** (up to 228 KiB/SM — 227 KiB/block max — on SM90–SM103; 64 KiB/CU on CDNA3; 160 KiB/CU on CDNA4).
3. **Max threads / warps / wavefronts per SM or CU**.
4. **Max resident blocks / workgroups per SM or CU**.

> **Critical misconception:** *100% occupancy is rarely optimal for LLM Tensor/Matrix Core kernels.* Modern persistent GEMM and FlashAttention kernels routinely run at **1–2 resident CTAs/workgroups per SM/CU** (25–50% warp/wave occupancy) because high instruction-level parallelism (ILP), deep asynchronous TMA / `buffer_load_lds` pipelines, and large tiles hide HBM latency far better than adding extra register-starved warps that spill to local memory. Conversely, **memory-bound decode kernels** (RMSNorm, RoPE, Split-KV attention) *do* need enough waves in flight to keep the HBM memory controllers saturated (see Little's Law in [03 · Roofline](03-roofline-and-performance-modeling.md)).

### AMD XCD Locality & Hardware Partitioning (`SPX` / `DPX` / `NPS`)

Because MI355X packs 256 active CUs across **8 XCDs** connected via 2 IODs, naive linear workgroup indexing (`blockIdx.x = 0, 1, 2, ...`) can scatter spatially adjacent output tiles of a GEMM across different XCDs, thrashing per-XCD L2 caches. Production ROCm kernels (in Composable Kernel, AITER, and Triton ROCm) apply **XCD-aware tile swizzling** (mapping contiguous groups of `M × N` output tiles onto the same XCD so they reuse weights from that XCD's local L2 cache) [KRN-AMD-CK-REPO] [KRN-AMD-AITER-REL].

Additionally, MI355X supports compute/memory partitioning modes exposed via `amd-smi partition` [AAC-MI350-ARCH]:
- **`SPX / NPS1`**: All 8 XCDs and all 288 GB HBM3E exposed as **1 logical GPU** (needed for large TP8 or single-card large-footprint models).
- **`DPX / NPS2`**, **`QPX / NPS2`**, and **`CPX / NPS2`**: Partition each card into **2 × 144 GB**, **4 × 72 GB**, or **8 × 36 GB** logical GPUs (e.g., turning an 8-card node into 16 logical GPUs in DPX for smaller dense/MoE TP1 replicas, subject to cluster/KServe device-plugin configuration).

---

## 5. KServe & OpenShift Practical Implications

- **Hardware capability ≠ container kernel availability.** An OpenShift node advertising `nvidia.com/gpu` (B300 SM103) or `amd.com/gpu` (MI355X `gfx950`) guarantees only that the device plugin allocated a GPU. Whether the serving pod actually runs `tcgen05` NVFP4 or `gfx950` scaled MFMA depends on the container image's compiled cubins/HSACOs and runtime dispatch ([04 · Compilation Stack](04-compilation-stack-cuda-and-rocm.md), [13 · OpenShift & KServe Integration](13-serving-stack-openshift-kserve-llmd-vllm-sglang.md)).
- **Always record exact silicon and partition mode** alongside KServe manifests: `nvidia-smi --query-gpu=name,compute_cap,memory.total` (or `amd-smi list` + `amd-smi partition --current` + `rocminfo` for `gfx950`) before interpreting any kernel profile.

---

## Primary Sources

- `[FP8H-B300-GUIDE]` DGX B300 Feature Summary & specifications.
- `[FP8H-PTX94]` NVIDIA PTX ISA 9.4 (`tcgen05.mma`, `sm_103a` target rules).
- `[FP8H-HGX]` NVIDIA HGX B300 vs B200 throughput tables.
- `[KRN-CUDA-PROG-GUIDE]` NVIDIA CUDA C++ Programming Guide (SM, warps, clusters, TMEM).
- `[KRN-CUDA-HOPPER-TUNING]` / `[ATTR-HW-TUNING]` NVIDIA Hopper & Blackwell Architecture Tuning Guides.
- `[ATTF-FA4-PAPER]` FlashAttention-4 (`arXiv:2603.05451v1`, §2.2 B200 vs B300 `EXP2` throughput).
- `[KRN-AMD-CDNA4-ARCH]` / `[AAC-MI350-ARCH]` AMD Instinct MI350 Series (`gfx950`) Microarchitecture & partitioning modes.
- `[KRN-AMD-HIP-PROG]` AMD ROCm HIP Porting Guide (wave64 vs warp32).
- `[KRN-AMD-AITER-REL]` / `[KRN-AMD-CK-REPO]` AMD AITER (`v0.1.32`) and Composable Kernel.
