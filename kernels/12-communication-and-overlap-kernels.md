# 12 · Multi-GPU Collectives, EP All-to-All & Compute–Communication Overlap

**Stack Layer:** Layer 5 (Inter-GPU & Fabric Communication Kernels) · **Related:** [09 · KV-Cache Transfer Systems](09-kv-cache-architectures-and-transfer-systems.md) · [10 · MoE Kernels](10-moe-and-megakernels.md) · [13 · OpenShift & KServe](13-serving-stack-openshift-kserve-llmd-vllm-sglang.md)

Scaling a 120B–1T parameter LLM across an 8×B300 or 8×MI355X node (or across multiple OpenShift nodes) turns GPU-to-GPU communication into a first-class kernel problem. During TP8 decode, **two `AllReduce` calls fire on every single layer** (120–160 collectives per output token!). Even at 15 µs each, naive synchronization adds **2+ ms per token** — often exceeding the matrix compute itself.

---

## 1. Intra-Node Interconnect Fabrics: NVLink 5 / NVSwitch vs AMD xGMI

| Property | NVIDIA 8×B300 (DGX/HGX Reference) | AMD 8×MI355X (UBB Reference) | Kernel-Level Impact |
| --- | --- | --- | --- |
| **Physical Topology** | Full non-blocking **NVSwitch** crossbar (**NVLink 5**: **1.8 TB/s bidirectional/GPU**, 14.4 TB/s per 8-GPU node) [FP8H-B300-GUIDE] [FP8H-BWULTRA] | Fully connected **7× xGMI (Infinity Fabric)** point-to-point mesh per OAM (`7 × 153.6 = 1,075.2 GB/s` bidirectional xGMI/OAM; distinct from AMD's `1,136 GB/s` platform aggregate I/O figure) [KRN-AMD-CDNA4-ARCH] | NVSwitch provides hardware in-network multicast & SHARP reduction; xGMI uses direct GPU-to-GPU P2P links |
| **Collective Stack** | **NCCL** (`2.32.x`), **NVLS (NVLink SHARP)** (`multimem.ld_reduce`), **Custom P2P AllReduce** (vLLM/SGLang), **NVSHMEM / DeepEP** [TOPR-NCCL-ENV] [KRN-DEEPEP-REPO] | **RCCL**, **Custom Direct P2P / QuickReduce** (vLLM/AITER), **MORI / rocSHMEM** [AAC-RCCL] | Small decode messages (`< 256 KiB`) bypass Ring/Tree NCCL/RCCL entirely in favor of custom 1-shot/2-shot P2P or NVLS kernels! |
| **Diagnostic Microbenchmark** | `nccl-tests` (`all_reduce_perf`, `alltoall_perf`) | `rccl-tests` (`all_reduce_perf`, `alltoall_perf`) [AAC-RCCL] | Always separate **latency** (at 4–64 KiB, dominates decode TP) from **busbw** (at 32–256 MiB, dominates prefill & large EP) |

---

## 2. Inside Small-Message AllReduce: Ring vs Tree vs 1-Shot P2P vs NVLS SHARP

Why do vLLM and SGLang ship custom P2P AllReduce kernels instead of calling generic `ncclAllReduce` / `rcclAllReduce` for small decode batches?

```mermaid
flowchart LR
  subgraph Ring["Ring AllReduce (Large Messages > 4 MiB)"]
    R1["2(N-1) hops across N GPUs<br/>Bandwidth-optimal (~100% busbw)<br/>High latency on 8 GPUs (14 hops!)"]
  end
  subgraph P2P["Custom 1-Shot / 2-Shot Direct P2P (Decode < 256 KiB)"]
    P1["Every GPU reads peers' symmetric IPC buffers directly over NVLink / xGMI<br/>1-shot: 1 hop! (Each GPU reads N-1 peers & sums locally)<br/>2-shot: ReduceScatter (1 hop) + AllGather (1 hop)"]
  end
  subgraph NVLS["NVIDIA NVLS SHARP (multimem.ld_reduce)"]
    N1["Hardware in-switch reduction inside NVSwitch!<br/>Each SM issues multimem.ld_reduce + multimem.st<br/>Halves link traffic & minimizes SM register/compute use"]
  end
```

### Fused Communication + Compute: `AllReduce + Residual Add + RMSNorm`

In a standard TP8 Transformer block, `O-Proj` finishes → `AllReduce` reads `[B, H]` from each rank and writes the summed `[B, H]` to HBM → `fused_add_rms_norm` immediately reads `[B, H]` + `residual` back from HBM!
- **Fused `AllReduce + Add + RMSNorm` (FlashInfer / vLLM CustomAllReduce / AITER QuickReduce):** The exact same thread block that finishes summing the peer values from NVLink/xGMI keeps the summed row **in registers/SMEM/LDS**, adds `residual`, performs the warp/wavefront RMSNorm reduction, and optionally quantizes directly to FP8/NVFP4/MXFP4 — saving **one full HBM round-trip and one kernel launch at each AllReduce site (two round-trips and two launches per Transformer layer)**!

---

## 3. Expert Parallelism (EP) All-to-All: DeepEP (NVIDIA) vs RCCL / MORI (ROCm)

When an MoE model shards its 128–512 experts across 8–64 GPUs (**Expert Parallelism**), every MoE layer executes two irregular **All-to-All** exchanges:
1. **Dispatch:** Route each token's hidden state to the exact GPU(s) owning its top-$k$ selected experts.
2. **Combine:** Return each expert's output back to the originating token's GPU and sum with router weights.

### DeepEP's Two Distinct Kernel Regimes (`github.com/deepseek-ai/DeepEP`) [KRN-DEEPEP-REPO]

| Kernel Mode | Target Phase | Transport Mechanism | Why a Single Kernel Cannot Do Both |
| --- | --- | --- | --- |
| **High-Throughput Kernels** | **Prefill & Large-Batch EP** | Asymmetric forwarding: NVLink intra-node + RDMA (IBGDA / NVSHMEM) inter-node with SM-managed copy engines | Optimizes sustained GB/s over large contiguous token batches; uses **Hook-based overlap** so communication SMs run concurrently with GEMM SMs without stalling |
| **Low-Latency Kernels** | **Decode (`M` small, strict ITL)** | Pure **RDMA / NVSHMEM GPU-initiated direct puts** (IBGDA — InfiniBand GPUDirect Async) with **zero CPU proxy involvement** and fixed-shape receive buffers (CUDA Graph compatible!) | Eliminates CPU doorbell/proxy jitter; supports **receive-side hook overlap** so receiving GPUs spin-wait only on expected byte flags while running local attention/shared experts |

On **AMD ROCm (`MI355X`)**, vLLM and SGLang pair **RCCL All-to-All** with AMD's **AITER / MORI** (`moriio` / `mori` EP) kernels to execute xGMI P2P and RoCE/IB RDMA expert dispatch and combine without host-CPU serialization [KRN-AMD-AITER-REL].

---

## 4. Two-Batch Overlap (TBO) / Microbatch Overlap

How do frontier serving engines achieve near-zero exposed communication latency in EP/DP+EP deployments (such as DeepSeek V4.1, Kimi K3.1, and GLM 5.3)?

```mermaid
sequenceDiagram
  participant S_Comp as Compute Stream (Attention + GEMMs)
  participant S_Comm as Comm Stream (EP Dispatch / Combine)

  Note over S_Comp,S_Comm: Split incoming batch B into Microbatch A and Microbatch B
  S_Comp->>S_Comp: Batch A: Attention + Router
  par Overlap Window 1
    S_Comm->>S_Comm: Batch A: EP Dispatch (All-to-All)
    S_Comp->>S_Comp: Batch B: Attention + Router
  end
  par Overlap Window 2
    S_Comp->>S_Comp: Batch A: Routed Experts Grouped GEMM
    S_Comm->>S_Comm: Batch B: EP Dispatch (All-to-All)
  end
  par Overlap Window 3
    S_Comm->>S_Comm: Batch A: EP Combine (All-to-All)
    S_Comp->>S_Comp: Batch B: Routed Experts Grouped GEMM
  end
  par Overlap Window 4 (Next Layer)
    S_Comm->>S_Comm: Batch B: EP Combine (All-to-All)
    S_Comp->>S_Comp: Layer l+1 Batch A: Attention + Router
  end
```

- **When TBO helps:** High-concurrency EP batches where dispatch/combine takes 20–40% of layer time and splitting $B$ into $B/2 + B/2$ still leaves enough tokens per expert to keep grouped GEMMs efficient.
- **When TBO hurts:** Ultra-low concurrency ($B = 1\text{–}4$), where splitting into two microbatches halves already-tiny GEMM shapes and doubles launch overhead!

---

## 5. Multi-Node & Disaggregated KV Fabrics: GPUDirect RDMA / RoCE / NIXL

Moving KV caches between Prefill and Decode pods across nodes relies on **GPUDirect RDMA** (eliminating the `GPU HBM → PCIe → Host RAM → PCIe → NIC` double copy):
- **NVIDIA path:** GPU ↔ PCIe Gen5/Gen6 switch ↔ ConnectX-7/8 InfiniBand or Spectrum-X RoCE NIC (with optional NVLink peer hop when routing through a peer GPU's NIC rail) via `nvidia-peermem` / `dmabuf` + **UCX / NIXL v1.6.0** [KRN-NIXL-REL] [hardware/B300-8GPU.md](../hardware/B300-8GPU.md).
- **AMD path:** MI355X ↔ PCIe Gen5 switch ↔ RoCEv2 / InfiniBand NIC via `amdgpu` DMA-BUF + **RCCL / UCX / MoriIO / NIXL**.
- **Critical hardware constraint:** **GPU–NIC PCIe/NUMA rail alignment.** If GPU 0 transfers KV through a NIC sitting on the opposite CPU socket across UPI/xGMI host links, effective bandwidth collapses by 30–60% and PCIe contention stalls other GPUs. Always verify `nvidia-smi topo -m` or `rocm-smi --showtopo` / `amd-smi topology` on OpenShift worker nodes!

---

## Primary Sources

- `[FP8H-B300-GUIDE]` / `[FP8H-BWULTRA]` NVIDIA DGX B300 & NVLink 5 specifications.
- `[TOPR-NCCL-ENV]` NVIDIA NCCL environment variables (`NCCL_NVLS_ENABLE`, `NCCL_CUMEM_ENABLE`).
- `[KRN-DEEPEP-REPO]` DeepSeek DeepEP (high-throughput & low-latency EP All-to-All kernels).
- `[KRN-AMD-CDNA4-ARCH]` / `[AAC-RCCL]` AMD MI355X xGMI interconnect & `rccl-tests`.
- `[KRN-AMD-AITER-REL]` AMD AITER communication & QuickReduce operators.
- `[KRN-NIXL-REL]` NVIDIA NIXL `v1.6.0` point-to-point RDMA / UCX transfer engine.
