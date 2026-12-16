# GPU Kernel Development & Systems Engineering Atlas (NVIDIA CUDA & AMD ROCm)

Technical reference connecting GPU microarchitecture, memory movement, compilation pipelines, LLM operator kernels, KV-cache architectures, multi-GPU collectives, and serving runtimes across **NVIDIA Hopper/Blackwell (`SM90`, `SM100`, `SM103`)** and **AMD CDNA3/CDNA4 (`gfx942`, `gfx950`)** inside a **KServe-first OpenShift / Kubernetes** deployment model alongside **vLLM**, **SGLang**, **llm-d**, **NVIDIA Dynamo**, **AITER**, and **ATOM**.

> **Evidence boundary.** All hardware ceilings, ISA rules, paper results, and upstream source paths below are grounded in dated primary sources verified on **December 13, 2026** in [`evidence/sources.json`](../evidence/sources.json). Analytical roofline, bandwidth, and tile calculations state their assumptions explicitly. This atlas contains **no locally reproduced B300 or MI355X serving benchmarks**; see [LIMITATIONS.md](../LIMITATIONS.md). All AMD material follows [amd/AGENTS.md](../amd/AGENTS.md) and cites public specifications and upstream open-source repositories only.

---

## 1. The 7-Layer GPU Systems & Kernel Stack

Every latency spike, memory OOM, silent fallback, or throughput plateau in LLM serving originates at one layer of the stack and propagates upward or downward. Use this diagram to locate a mechanism before diving into a page.

```mermaid
flowchart TB
  L7["Layer 7 · Profiling, Verification & Triage<br/>Nsight Systems / Compute / nvdisasm vs rocprofv3 / rocprof-compute / llvm-objdump · Numerical Parity"]
  L6["Layer 6 · Serving Platform & Runtime Dispatch<br/>OpenShift (SCC, GPU Operators, SR-IOV/RDMA) · Mandatory KServe · llm-d (EPP/NIXL) · vLLM v0.35.0 · SGLang v1.0.0 · Dynamo · ATOM"]
  L5["Layer 5 · Inter-GPU Collectives & KV Transfer Fabrics<br/>NVLink 5 / NVLS SHARP / NVSHMEM / DeepEP vs xGMI / RCCL / MORI · GPUDirect RDMA / RoCE / NIXL"]
  L4["Layer 4 · Core LLM Operator Kernels & KV State<br/>GEMM / FP8 / NVFP4 / MXFP4 · FA2/FA3/FA4 / Paged / Split-KV / MLA / NSA · MoE & Megakernels · Mamba-2 / GDN / Norms"]
  L3["Layer 3 · Authoring DSLs, Libraries & Compilation<br/>CUDA C++ → PTX → SASS vs HIP C++ → LLVM → AMDGCN · CuTe / CUTLASS vs CK / AITER · Triton · TileLang · torch.compile & Graphs"]
  L2["Layer 2 · Memory Hierarchy & Async Data Movement<br/>RF / VGPR+AGPR · SMEM (32 banks) vs LDS (CDNA3: 32 / CDNA4: 64 banks) · TMEM (256 KiB) · TMA vs buffer_load ... lds · L2 / MALL · HBM3e"]
  L1["Layer 1 · Silicon & Execution Model<br/>NVIDIA SM / Warp-32 / WGMMA / tcgen05.mma / SFU EXP2 vs AMD XCD / CU / Wavefront-64 / MFMA / VALU+SALU"]

  L7 --> L6 --> L5 --> L4 --> L3 --> L2 --> L1
```

![NVIDIA Blackwell vs AMD CDNA4 Architecture and 7-Layer Stack Overview](figures/cuda-rocm-stack-map.svg)

---

## 2. NVIDIA CUDA ↔ AMD ROCm Rosetta Stone

Porting intuition or code between **NVIDIA Blackwell Ultra (B300, SM103)** and **AMD Instinct MI355X (CDNA4, `gfx950`)** fails most often when engineers treat near-equivalents as identical primitives. This table maps the structural counterparts and highlights the exact divergences.

| Stack Concept | NVIDIA Hopper / Blackwell (`SM90` / `SM100` / `SM103`) | AMD CDNA3 / CDNA4 (`gfx942` / `gfx950`) | Critical Engineering Divergence |
| --- | --- | --- | --- |
| **Compute Core** | Streaming Multiprocessor (**SM**) | Compute Unit (**CU**), grouped across **8 XCD** chiplets (`gfx950`: 256 active CUs) | AMD chiplets introduce cross-XCD L2 / MALL locality and SPX/DPX/NPS partitioning [AAC-MI350-ARCH] [KRN-AMD-CDNA4-ARCH] |
| **SIMT Lockstep Unit** | **Warp = 32 threads** (`warpSize == 32`) | **Wavefront = 64 threads** (`wave64` on CDNA; `wave32` on RDNA) | Bitmasks need `uint64_t`, shuffle butterfly takes 6 steps instead of 5, branch divergence spans 64 lanes [KRN-AMD-HIP-PROG] |
| **Thread Group / Grid** | Thread Block (**CTA**) + Thread Block Cluster (SM90+ / 2-SM CTA pairs on SM100+) | **Workgroup** (no hardware cross-CU cluster MMA equivalent) | Blackwell `tcgen05` supports 2-SM cooperative MMA; CDNA schedules workgroups per CU/XCD [FP8H-PTX94] [KRN-AMD-CDNA4-ARCH] |
| **Register Files** | Unified 32-bit **Register File (RF)** per SM + **256 KiB TMEM** per SM (SM100/103) | Split **SGPR** (scalar), **VGPR** (vector), and **AGPR** (matrix accumulator; unified 512 KiB/CU pool) | On Blackwell, `tcgen05` offloads MMA accumulators into TMEM; on CDNA, AGPR/VGPR occupancy caps active waves [KRN-CUDA-PROG-GUIDE] [KRN-AMD-CDNA4-ARCH] |
| **On-Chip Scratchpad** | **Shared Memory (SMEM)**: up to 228 KiB/SM (227 KiB/block max, SM90–SM103), 32 banks × 4B | **Local Data Share (LDS)**: 64 KiB/CU (`gfx942`, **32 banks** = 128 B/clk), **160 KiB/CU (`gfx950`, 64 banks = 256 B/clk)** | Moving from CDNA3 to CDNA4 increases LDS 2.5× AND doubles bank count to 64, changing conflict-free swizzle geometry [KRN-AMD-CDNA4-ARCH] |
| **Matrix Math Unit** | 4th/5th-Gen **Tensor Cores**: `wgmma` (SM90), `tcgen05.mma` (SM100/103) | **Matrix Cores**: `v_mfma_*` (`gfx942`) and scaled `MFMA` (`gfx950`: OCP FP8, MXFP6, MXFP4) | B300 `sm_103a` omits `tcgen05.mma.kind::i8`, natively runs NVFP4 `[1,16]` E4M3 (13.5–15 PF dense); MI355X runs OCP MXFP4 `[1,32]` E8M0 (10.1 PF dense) [FP8H-PTX94] [KRN-AMD-CDNA4-ARCH] |
| **Async Global→Local Copy** | `cp.async` → **TMA** (`cp.async.bulk.tensor`) + `mbarrier` | **Buffer load direct-to-LDS** (`buffer_load_lds`) + explicit `s_waitcnt` (`vmcnt`/`lgkmcnt`) | TMA offloads multidimensional address/OOB math to dedicated hardware; CDNA relies on explicit scalar descriptors and wait counters [KRN-CUDA-HOPPER-TUNING] [KRN-AMD-CDNA4-ARCH] |
| **IR & Machine Code** | CUDA C++ → **PTX** (`sm_100a`/`sm_103a`/`sm_103f`) → `ptxas` → **SASS** (`cubin`) | HIP C++ → **LLVM IR** → AMDGPU backend → **AMDGCN ISA** (`HSACO`) | CUDA `sm_103a` cubins are arch-locked; ROCm fatbins bundle explicit `--offload-arch=gfx942;gfx950` targets [RR-HK-CUDA13-NVCC] [KRN-AMD-AITER-REL] |
| **High-Perf Kernel Libraries** | **CUTLASS / CuTe / CuTe-DSL**, **FlashInfer**, **FlashAttention (FA3/FA4)**, cuBLASLt, cuDNN | **Composable Kernel (`ck_tile`)**, **AITER** (ASM/CK/Triton), **ATOM**, hipBLASLt, rocBLAS | vLLM & SGLang route completely different backends (`FLASHINFER`/`FLASH_ATTN` vs `ROCM_AITER_*`) for the same model [KRN-VLLM-CUDA-DISPATCH] [KRN-VLLM-ROCM-DISPATCH] |
| **Intra-Node Fabric & Collectives** | **NVLink 5 / NVSwitch** + **NCCL** + **NVLS (SHARP)** + **NVSHMEM / DeepEP** | **xGMI / Infinity Fabric** (7 links/OAM) + **RCCL** + **MORI / AITER** | NVLink Switch offers in-network SHARP reduction; MI355X uses direct peer-to-peer mesh over 7 xGMI links [FP8H-BWULTRA] [AAC-RCCL] |
| **Timeline & Kernel Profilers** | **Nsight Systems (`nsys`)**, **Nsight Compute (`ncu`)**, `cuobjdump` / `nvdisasm` | **`rocprofv3`** (+ Perfetto), **`rocprof-compute`** (Omniperf), `llvm-objdump` | On OpenShift, hardware performance counters require explicit SCC / kernel capability review on both stacks [ACA-EXEC-NSIGHT-SYSTEMS] [KRN-AMD-ROCPROF-SDK] [KRN-OCP-SCC-API] |

---

## 3. Handbook Map (15 Deep-Dive Pages)

### Pillar I — Silicon, Execution & Memory Mechanics
1. **[01 · Hardware Execution Models](01-hardware-execution-models.md)** — NVIDIA SM (`SM90`/`SM100`/`SM103`) vs AMD CDNA3/CDNA4 (`gfx942`/`gfx950`): SM sub-partitions, warp-32 vs wave-64, XCD chiplets & SPX/DPX/NPS partitioning, Tensor Cores (`wgmma`, `tcgen05`, TMEM, `MUFU.EX2`) vs Matrix Cores (`MFMA`, scaled MXFP4), occupancy & latency hiding.
2. **[02 · Memory Hierarchy & Data Movement](02-memory-hierarchy-and-data-movement.md)** — Registers & spilling, SMEM (32-bank) vs LDS (CDNA3 32-bank / CDNA4 64-bank) conflict geometry & XOR swizzling, Blackwell 256 KiB TMEM, TMA + `mbarrier` vs `buffer_load_lds` + `s_waitcnt`, L2 / Infinity Cache (MALL) persistence, and HBM3e coalescing.
3. **[03 · Roofline & Performance Modeling](03-roofline-and-performance-modeling.md)** — Analytical Roofline models and ridge points for BF16, FP8, NVFP4, and MXFP4 on B300 vs MI355X, Little's Law bytes-in-flight derivations, and transitions across compute-, bandwidth-, launch-, and communication-bound regimes.

### Pillar II — Compilation, DSLs & Execution Control
4. **[04 · Compilation Stack: CUDA/PTX/SASS vs HIP/LLVM/AMDGCN](04-compilation-stack-cuda-and-rocm.md)** — Lowering from source to machine instructions, `sm_100a`/`sm_103a`/`sm_103f` vs `gfx942`/`gfx950` fatbin compatibility, register pressure (`--maxrregcount`, `__launch_bounds__`), JIT caches, and container binary mismatches.
5. **[05 · Kernel DSLs & Libraries](05-kernel-dsls-and-libraries.md)** — Systematic selection across CUDA/HIP C++, CuTe/CUTLASS 4.9.0 & CuTe-DSL, Composable Kernel (`ck_tile`) & AITER v0.1.32, OpenAI Triton, TileLang/Helion, FlashInfer v0.7.7, and TorchInductor.
6. **[06 · Graphs, Compilation & Launch Overhead](06-graphs-compilation-and-launch-overhead.md)** — CPU-to-GPU command queues & ROCm AQL queues, streams & events, `torch.compile` (TorchDynamo guards, graph breaks, Inductor), full vs piecewise CUDA/HIP Graphs, and dynamic-shape bucketing.

### Pillar III — Core LLM Operator Kernels & KV-Cache Systems
7. **[07 · GEMM & Quantized GEMM Kernels](07-gemm-and-quantized-gemm-kernels.md)** — Tiling, multi-stage pipelining, warp specialization, ping-pong scheduling, persistent kernels, Split-K & Stream-K, block-scaled FP8 (`[128,128]`), NVFP4 (`[1,16]` E4M3), MXFP4 (`[1,32]` E8M0), scale-factor swizzling (`SFA`/`SFB`), W4A16 vs W4A4, and epilogue fusion.
8. **[08 · Attention Kernels Deep Dive](08-attention-kernels-deep-dive.md)** — FlashAttention-2/3/4 mechanics (online softmax, warp-specialized TMA/WGMMA overlap, Blackwell `tcgen05` + `TMEM` + SM100 vs SM103 `EXP2`), CDNA4 MFMA/AITER attention, PagedAttention, Split-KV / FlashDecoding, MLA matrix absorption, sliding window + sinks, and hardware-aligned sparse attention (NSA/DSA/QSA).
9. **[09 · KV-Cache Architectures & Transfer Systems](09-kv-cache-architectures-and-transfer-systems.md)** — Cross-paper systems synthesis of KV-cache design from model algebra to cluster storage: GQA, MLA (DeepSeek-V2/V3), Mamba-2 SSD & Gated DeltaNet hybrid states, PagedAttention vs vAttention (CUDA VMM), RadixAttention, FlashInfer composable BSR formats, Mooncake KVCache-centric disaggregation, LMCache, and NIXL v1.6.0 point-to-point RDMA transfers.
10. **[10 · MoE & Persistent Decode Megakernels](10-moe-and-megakernels.md)** — Router Top-K, token permutation & padding, grouped GEMM, fused SwiGLU/SiTU + dynamic quantization, weighted unpermute, DeepEP vs RCCL/MORI EP All-to-All, and persistent decode megakernels (ROCm/ATOM & CUDA).
11. **[11 · Hybrid SSM, Linear Attention & Auxiliary Kernels](11-hybrid-ssm-and-elementwise-kernels.md)** — Mamba-2 SSD chunkwise matmuls vs recurrent decode, GDN/KDA delta-rule state updates, causal Conv1D buffers, FP32 state accuracy & prefix snapshots, vectorized loads (`128-bit`), warp/wavefront shuffle reductions, fused Add+RMSNorm+Quant, RoPE+KV-write, and sampling kernels.
12. **[12 · Multi-GPU Collectives & Overlap Kernels](12-communication-and-overlap-kernels.md)** — Ring/Tree/Direct P2P AllReduce, NVLink SHARP (NVLS) vs xGMI/RCCL, fused AllReduce+RMSNorm, Two-Batch Overlap (TBO), NVSHMEM/DeepEP vs MORI, and GPUDirect RDMA/RoCE for disaggregated serving.

### Pillar IV — Serving Platform, Profiling & Porting
13. **[13 · OpenShift, KServe, llm-d, vLLM & SGLang Kernel Integration](13-serving-stack-openshift-kserve-llmd-vllm-sglang.md)** — Connecting GPU kernel execution to production OpenShift clusters: mandatory **KServe** control plane (`InferenceService`/`LLMInferenceService`), **llm-d v1.1.0** (Gateway API Inference Extension / EPP + prefix-cache routing + vLLM + NIXL P/D disaggregation), NVIDIA & AMD GPU Operators, OpenShift SCCs (`/dev/kfd`, `/dev/dri`, `/dev/shm`, SR-IOV/RDMA), persistent JIT/cubin/Triton/AITER cache warming, and inspected vLLM v0.35.0 / SGLang v1.0.0 dispatch trees.
14. **[14 · Profiling & Bottleneck Triage Playbook](14-profiling-and-bottleneck-triage.md)** — Step-by-step NVIDIA (`nsys`, `ncu`, `nvdisasm`) vs AMD (`rocprofv3`, Perfetto, `rocprof-compute`, `llvm-objdump`) profiling workflows, OpenShift container profiling permissions, stall-reason interpretation, and diagnostic signatures for 8 common LLM serving bottlenecks.
15. **[15 · CUDA ↔ ROCm Porting & Verification Checklist](15-porting-and-verification-checklist.md)** — Concrete porting bugs (wave64 masks, LDS sizing, FP8 E4M3 FN vs FNUZ vs OCP, inline PTX, atomic/fence semantics), numerical parity testing ladder, and isolated microbenchmarking controls.

---

## 4. Reading Paths by Goal

| If you need to… | Recommended Sequence |
| --- | --- |
| **Build or optimize a custom CUDA / HIP / Triton kernel** | [01](01-hardware-execution-models.md) → [02](02-memory-hierarchy-and-data-movement.md) → [03](03-roofline-and-performance-modeling.md) → [04](04-compilation-stack-cuda-and-rocm.md) → [05](05-kernel-dsls-and-libraries.md) → [07](07-gemm-and-quantized-gemm-kernels.md) or [08](08-attention-kernels-deep-dive.md) → [14](14-profiling-and-bottleneck-triage.md) |
| **Design KV-cache-efficient serving on OpenShift + KServe + llm-d** | [03](03-roofline-and-performance-modeling.md) → [08](08-attention-kernels-deep-dive.md) → [09](09-kv-cache-architectures-and-transfer-systems.md) → [12](12-communication-and-overlap-kernels.md) → [13](13-serving-stack-openshift-kserve-llmd-vllm-sglang.md) |
| **Port an NVIDIA Blackwell inference recipe to AMD MI355X (`gfx950`)** | [01](01-hardware-execution-models.md) → [02](02-memory-hierarchy-and-data-movement.md) → [04](04-compilation-stack-cuda-and-rocm.md) → [07](07-gemm-and-quantized-gemm-kernels.md) → [13](13-serving-stack-openshift-kserve-llmd-vllm-sglang.md) → [15](15-porting-and-verification-checklist.md) · also read [MI355X recipes](../amd/inference/mi355x.md) |
| **Diagnose why an LLM pod is slow or OOMing under KServe** | [03](03-roofline-and-performance-modeling.md) → [06](06-graphs-compilation-and-launch-overhead.md) → [13](13-serving-stack-openshift-kserve-llmd-vllm-sglang.md) → [14](14-profiling-and-bottleneck-triage.md) · also read [memory math](../reports/memory-math.md) |

---

## 5. Interactive French Companion

[Superstorm Académie](../frontend-academie/README.md) pairs this handbook with illustrated French lessons, step-by-step visual guides, interactive ateliers, **two interactive GPU kernel & roofline laboratories**, and **annotated paper dossiers** covering FlashAttention-3, FlashAttention-4, DeepSeek-V2 MLA, Mamba-2 SSD, Mooncake, and FlashInfer.
