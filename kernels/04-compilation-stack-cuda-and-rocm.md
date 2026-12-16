# 04 · Compilation Stack: CUDA/PTX/SASS vs HIP/LLVM/AMDGCN

**Stack Layer:** Layer 3 (Compilation & Binary Targets) · **Related:** [01 · Hardware Execution](01-hardware-execution-models.md) · [05 · Kernel DSLs](05-kernel-dsls-and-libraries.md) · [13 · OpenShift & KServe](13-serving-stack-openshift-kserve-llmd-vllm-sglang.md)

A recurring production failure on both B300 and MI355X occurs when a model loads cleanly, runs without error, yet executes an outdated fallback kernel — or crashes at startup with `no kernel image is available for execution on the device` / `HIP error: invalid device function`. Preventing those failures requires understanding how GPU code compiles, links, and loads inside a container.

---

## 1. End-to-End Lowering Pipelines

```mermaid
flowchart LR
  subgraph NV["NVIDIA CUDA Toolchain"]
    direction TB
    N1["CUDA C++ / CuTe / CUTLASS / Triton / TorchInductor"]
    N2["nvcc (cicc) / NVRTC / Triton-LLVM"]
    N3["PTX (Virtual Assembly · ISA 8.8–9.4)<br/>compute_90a / compute_100a / compute_103a / compute_103f"]
    N4["ptxas (Optimizing Backend)<br/>Reg Allocation · Dual-Issue · Scoreboarding"]
    N5["SASS Machine Code (cubin) bundled in Fatbin<br/>+ Optional Embedded PTX for Driver JIT"]
    N6["CUDA Driver & Runtime<br/>Selects exact cubin or JIT-compiles PTX"]
    N1 --> N2 --> N3 --> N4 --> N5 --> N6
  end

  subgraph AMD["AMD ROCm / HIP Toolchain"]
    direction TB
    A1["HIP C++ / CK / AITER / Triton / TorchInductor"]
    A2["hipcc (AMD Clang) / hipRTC / Triton-LLVM"]
    A3["LLVM IR (AMDGPU Target)<br/>Target-specific intrinsics & wave64 lowering"]
    A4["LLVM AMDGPU Backend (llc)<br/>SGPR/VGPR/AGPR Allocation · s_waitcnt insertion"]
    A5["AMDGCN ISA Machine Code (HSACO ELF)<br/>Bundled Fatbin (--offload-arch=gfx942;gfx950)"]
    A6["HIP Runtime + ROCr (HSA) + KFD<br/>Loads matching gfx ISA code object (no portable PTX JIT)"]
    A1 --> A2 --> A3 --> A4 --> A5 --> A6
  end
```

---

## 2. Target Architecture Specifiers & Compatibility Rules

### NVIDIA: Base (`sm_103`), Architecture-Specific (`sm_103a`), and Family-Specific (`sm_103f`)

NVIDIA CUDA 12.9+ and CUDA 13.x distinguish **three target suffixes** with very different binary compatibility contracts [RR-HK-CUDA13-NVCC] [RR-HK-BLACKWELL-COMPAT] [TOPR-CUDA-129]:

| Target Flag | What It Allows | Forward Compatibility | LLM Kernel Impact |
| --- | --- | --- | --- |
| **`sm_100` / `sm_103`** (base) | Portable baseline instructions for that major/minor arch | Binary compatible with newer minors in the same major family; PTX (`compute_100`) JITs forward | **Cannot use** arch-locked Tensor Core instructions (`tcgen05` accelerated variants, TMA specializations) |
| **`sm_100a` / `sm_103a`** (arch-specific) | Unlocks full architecture-specific Tensor Core & TMA ISA (`tcgen05.mma`, block-scaled FP4/FP8, SM103 `EXP2` paths) | **Zero forward compatibility.** A `sm_100a` cubin will **not** run on `sm_103` (B300) and vice versa! | Required by CUTLASS 4.x, FlashAttention-4, and FlashInfer Blackwell kernels. A container built only with `sm_100a` misses native B300 kernels! |
| **`sm_100f` / `sm_103f`** (family-specific, CUDA 12.9+) | Unlocks family-level features shared across the same major family (`10.x`) | **Forward-compatible only** within the major family (`minor_device >= minor_target`): `sm_100f` runs on `sm_100` and `sm_103+`, whereas `sm_103f` runs on `sm_103+` (not back on `sm_100`!) | `sm_100f` bridges B200 → B300 for family-shared instructions without separate `a` builds; `sm_103a`/`sm_103f` target B300+ specifically |

**Driver floor & Minor Version Compatibility:** CUDA 13.x binaries require NVIDIA driver family **R580 or newer** (or forward-compatibility packages where supported) [TOPR-CUDA-COMPAT]. Always verify *both* host driver version and container CUDA toolkit version (`vLLM v0.35.0` builds against CUDA 13.2.1) [README](../README.md).

### AMD ROCm: Exact `gfx` ISA Targets (`gfx942`, `gfx950`) & Target Features

Unlike NVIDIA PTX, AMD ROCm has **no driver-side virtual ISA JIT** from a portable assembly format at runtime (though Triton, hipRTC, and AITER JIT compile from Python/C++/LLVM IR on the host when cache misses occur):

- Every AOT-compiled binary (PyTorch wheels, `hipBLASLt`, Composable Kernel, `AITER` prebuilt wheels) must explicitly embed an **HSACO ELF code object** for the target GPU ISA:
  - MI300X / MI325X (CDNA3): **`gfx942`**
  - MI350X / MI355X (CDNA4): **`gfx950`** (for example, `AITER v0.1.32` explicitly builds wheels with `GPU_ARCHS=gfx942;gfx950`) [KRN-AMD-AITER-REL].
- Target feature modifiers (e.g., `:sramecc+`, `:xnack-`) must match the host GPU configuration (`rocminfo` reports exact target IDs). Mismatched `xnack` settings can prevent a prebuilt code object from matching the device!

---

## 3. Register Allocation, Instruction Scheduling & Launch Bounds

The backend compiler (`ptxas` on CUDA, LLVM `AMDGPU` on ROCm) makes three micro-decisions that routinely swing kernel speed by 20–50%:

1. **Register Count vs Occupancy (`__launch_bounds__` & `nvcc --maxrregcount`):**
   - **Critical CUDA vs HIP divergence:** In CUDA, `__launch_bounds__(MAX_THREADS_PER_BLOCK, MIN_BLOCKS_PER_SM)` takes **minimum blocks per SM** as its 2nd argument. In **AMD HIP/Clang**, the 2nd argument is **`MIN_WARPS_PER_EXECUTION_UNIT`** (minimum waves per CU/SIMD), NOT blocks per CU! They agree only at 256 threads/block (4 wave64 = 4 SIMDs/CU) and diverge sharply for 64/128/512/1024-thread blocks (causing severe unintended spills if copied verbatim from CUDA!) [KRN-AMD-HIP-PROG].
   - **Trap:** `nvcc --maxrregcount` (NVIDIA-only; not supported by `hipcc`/`amdclang++`) or overly aggressive `__launch_bounds__` forces the compiler to **spill registers to local/scratch memory**, destroying performance! Always check compiled register counts (`nvcc --ptxas-options=-v` on CUDA; `hipcc -Rpass-analysis=kernel-resource-usage` or `llvm-readelf --notes` on ROCm) before benchmarking.
2. **Wait-Counter & Scoreboard Placement:**
   - On NVIDIA, `ptxas` inserts fixed-latency and variable-latency **wait barriers** directly into SASS control codes (visible via `nvdisasm`).
   - On AMD, LLVM schedules **`s_waitcnt vmcnt(k) lgkmcnt(m)`** and **`s_sched_barrier`** instructions. In hand-tuned AITER ASM/CK kernels, developers explicitly interleave `ds_read`, `buffer_load_lds`, and `v_mfma` instructions so the Matrix Core pipeline never drains while waiting for LDS or HBM [KRN-AMD-AITER-REL] [KRN-AMD-CK-REPO].
3. **Compile-Time Explosion in C++ Templates vs Python DSLs:**
   - Heavy C++ template metaprogramming (FlashAttention-2/3, CUTLASS 3.x, Composable Kernel) compiles hundreds of dtype × head_dim × causal × tile variants.
   - **FlashAttention-4 Table 4** (`arXiv:2603.05451v1`, p. 14) demonstrates that moving from C++ templates (FA3) to Python-embedded **CuTe-DSL JIT** cuts single-kernel compile time from **55s → 2.5s (22×)** for forward and **45s → 1.4s (32×)** for backward [ATTF-FA4-PAPER].

---

## 4. Inspecting What Is Actually Compiled Inside a Container

Never guess whether a KServe pod image contains native `sm_103a` or `gfx950` kernels — inspect the binaries directly:

```bash
# NVIDIA: inspect compiled architectures inside a shared library or wheel (.so)
cuobjdump --list-elf /path/to/_C.abi3.so | grep -E "sm_90|sm_100|sm_103"
cuobjdump --list-ptx /path/to/_C.abi3.so | head -n 20

# NVIDIA: inspect register/SMEM resource usage (cuobjdump) and SASS disassembly (nvdisasm)
cuobjdump --dump-resource-usage kernel.cubin
nvdisasm kernel.cubin | head -n 60

# AMD ROCm: inspect bundled HSACO code objects inside a shared library (.so)
/opt/rocm/llvm/bin/llvm-objdump --offloading /path/to/libaiter.so 2>/dev/null || \
  /opt/rocm/llvm/bin/clang-offload-bundler --list --type=o --input=/path/to/bundled_obj.o

# AMD ROCm: inspect VGPR/AGPR/SGPR/LDS metadata (.note amdhsa.kernels) and AMDGCN disassembly
/opt/rocm/llvm/bin/llvm-readelf --notes kernel.hsaco | grep -E "vgpr|agpr|sgpr|group_segment"
/opt/rocm/llvm/bin/llvm-objdump -d --mcpu=gfx950 kernel.hsaco | head -n 60
```

### Operational Consequence on OpenShift / KServe: JIT Cache Warming

Because modern inference stacks rely heavily on runtime JIT compilation — **Triton**, **TorchInductor**, **FlashInfer JIT**, and **AITER JIT** — a stateless OpenShift pod with an ephemeral container filesystem recompiles kernels from scratch on every pod restart, blowing past KServe's `startupProbe` timeout!
- Mount a **persistent volume (PVC)** or node-local cache and pin `TRITON_CACHE_DIR`, `TORCHINDUCTOR_CACHE_DIR`, `FLASHINFER_WORKSPACE_BASE`, and `AITER_JIT_DIR` (see [13 · OpenShift & KServe Integration](13-serving-stack-openshift-kserve-llmd-vllm-sglang.md)).
- Note that JIT caches are strictly keyed by **(GPU arch + driver/ROCm version + compiler version + PyTorch/Triton commit)** — never share a cache directory across heterogeneous B200/B300 or MI300X/MI355X node pools without architecture-scoped subdirectories.

---

## Primary Sources

- `[RR-HK-CUDA13-NVCC]` / `[TOPR-CUDA-129]` NVIDIA `nvcc` and CUDA 12.9/13.0 compiler target rules (`sm_103`, `sm_103a`, `sm_103f`).
- `[RR-HK-BLACKWELL-COMPAT]` / `[TOPR-CUDA-COMPAT]` NVIDIA Blackwell Compatibility Guide & CUDA Minor Version Compatibility (R580 floor).
- `[ATTF-FA4-PAPER]` FlashAttention-4 (`arXiv:2603.05451v1`, Table 4 p. 14 CuTe-DSL vs C++ compile times).
- `[KRN-AMD-AITER-REL]` AMD AITER `v0.1.32` release (`GPU_ARCHS=gfx942;gfx950`).
- `[KRN-AMD-HIP-PROG]` AMD ROCm HIP compilation and target architecture guide.
