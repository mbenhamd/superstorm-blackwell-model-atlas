# 13 · Production Serving Stack: OpenShift, KServe, llm-d, vLLM, SGLang & ROCm Dispatch

**Stack Layer:** Layer 6 (Serving Runtime & Kubernetes/OpenShift Platform Integration) · **Related:** [04 · Compilation](04-compilation-stack-cuda-and-rocm.md) · [09 · KV-Cache Systems](09-kv-cache-architectures-and-transfer-systems.md) · [KServe Architecture](../frameworks/kserve/ARCHITECTURE.md) · [Engine Decision](../frameworks/DECISION.md)

A kernel optimization means nothing until it survives **OpenShift security policies, GPU device plugins, KServe probes, distributed KV-aware routing (`llm-d` / Dynamo), and engine auto-dispatch (`vLLM` / `SGLang` / `AITER`)**. This page maps how cluster infrastructure controls *which* GPU kernels compile, load, and execute.

> **Mandatory platform context.** **KServe is mandatory** in the target infrastructure, with **vLLM** or **SGLang** executing inference. The installed KServe version, resource kind (`InferenceService` vs `LLMInferenceService`), OpenShift release, and runtime templates remain **unknown until inventoried on the cluster** [LIMITATIONS.md](../LIMITATIONS.md). Upstream reference versions: **vLLM `v0.35.0`**, **SGLang `v1.0.0`**, **KServe `v0.21.0`** (`v0.22.0-rc0`/`rc1` prerelease), and **NVIDIA Dynamo `v1.7.1`** (verified December 9–12, 2026 in [`evidence/upstreams.lock.json`](../evidence/upstreams.lock.json)); **llm-d `v1.1.0`**, **NIXL `v1.6.0`**, **FlashInfer `v0.7.7`**, and **AMD AITER `v0.1.32`** (verified December 13, 2026 in [`evidence/sources.json`](../evidence/sources.json)).

---

## 1. End-to-End Architecture on Red Hat OpenShift

```mermaid
flowchart TB
  Client["Client / Agentic Workload"] --> GW["OpenShift Gateway / Envoy (Gateway API Inference Extension)"]
  GW <-->|"gRPC ext-proc<br/>KV-Prefix Affinity & Load Score"| EPP["Intelligent Router<br/>llm-d EPP (v1.1.0) / KServe LLMInferenceService / Dynamo Router"]

  subgraph Control["Mandatory Control Plane: KServe on OpenShift"]
    KS["KServe Controller<br/>Reconciles InferenceService / LLMInferenceService<br/>Probes (startup/readiness/liveness) · Model Staging · Autoscaling"]
  end

  EPP -->|"Route to Prefill Pool (Disaggregated)"| PPod
  EPP -->|"Or Direct to Unified Pool (Prefix Hit)"| DPod

  subgraph Node["OpenShift GPU Worker Node (NVIDIA GPU Operator / AMD GPU Operator · SCC)"]
    subgraph PPod["Prefill Pod (vLLM v0.35.0 / SGLang v1.0.0)"]
      PK["Compute-Bound Kernels: FA4/AITER-FA, Native FP8/FP4 GEMM<br/>Writes KV Pages → NIXL / Mooncake / MoriIO Connector"]
    end
    subgraph DPod["Decode Pod (vLLM v0.35.0 / SGLang v1.0.0)"]
      DK["Bandwidth-Bound Kernels: Full CUDA/HIP Graph, FlashInfer/AITER MLA,<br/>Masked MoE, Fused AR+RMSNorm"]
    end
    PK ==>|"GPUDirect RDMA (SR-IOV / Multus) or NVLink/xGMI<br/>Asynchronous KV & SSM State Transfer"| DK
    PVC["Mounted Cache PVC / HostPath<br/>TRITON_CACHE_DIR · TORCHINDUCTOR_CACHE_DIR<br/>FLASHINFER_WORKSPACE_BASE · AITER_JIT_DIR"] -.-> PPod
    PVC -.-> DPod
  end
```

---

## 2. How `llm-d`, KServe, vLLM, SGLang & NVIDIA Dynamo Relate

Avoid treating these five names as interchangeable competitors — they occupy **distinct layers**:

| Component | Role in Stack | Primary Execution Engine | KV-Aware Routing & P/D Disaggregation | Relationship to Mandatory KServe |
| --- | --- | --- | --- | --- |
| **KServe (`v0.21.0`)** | **Mandatory Kubernetes/OpenShift Serving Control Plane** (`InferenceService`, `ServingRuntime`, `LLMInferenceService`) [AC-KS-CONTROL] [KSLLM] | Runs vLLM, SGLang, or custom OCI images as pods (note: shipped `v0.21.0` `LLMInferenceService` templates default to `vllm serve`; SGLang requires an explicit container command override or `InferenceService` until post-`v0.21.0` `kserve-llm-sglang` templates) | `LLMInferenceService` natively integrates Gateway API Inference Extension & `llm-d` P/D templates [KEXP-DEC21] | **Required platform layer**; owns pod lifecycle, rollouts, storage init, and probes |
| **`llm-d` (`v1.1.0`)** | Kubernetes/OpenShift-native **distributed LLM inference fabric** (CNCF Sandbox: Red Hat, Google, IBM, NVIDIA, CoreWeave) [KRN-LLMD-REL] [KRN-LLMD-DOCS] | Primarily **vLLM** (pluggable to SGLang/TRT-LLM) | **Endpoint Picker (EPP)** via Envoy `ext-proc` (prefix-cache affinity, load/queue scoring, SLO protection) + **NIXL (`NixlConnector`)** P/D disaggregation + LMCache offload | Complements and integrates directly inside **KServe `LLMInferenceService`** on OpenShift AI |
| **NVIDIA Dynamo (`v1.7.1`)** | NVIDIA's distributed inference orchestration & KV fabric [frameworks/dynamo/ARCHITECTURE.md](../frameworks/dynamo/ARCHITECTURE.md) | vLLM, SGLang, TensorRT-LLM | Dynamo KV-aware router + **NIXL v1.6.0** + KVBM tiered memory/storage | Can run as worker/router deployments managed within KServe/Kubernetes clusters |
| **vLLM (`v0.35.0`)** | **Inference Execution Engine** (V1 EngineCore, PagedAttention, APC, hybrid SSM/KV manager) | Self (CUDA: FlashInfer/FA4/CUTLASS; ROCm: AITER/CK/Triton) | Pluggable `KVConnector V1` (`NixlConnector`, `MooncakeConnector`, `LMCacheConnector`, `MoriIO`) | Runs inside KServe worker pods |
| **SGLang (`v1.0.0`)** | **Inference Execution Engine** (RadixAttention, Zero-Overhead Overlap Scheduler, HiCache) | Self (CUDA: FlashInfer/FA3/FA4/TRT-LLM/DeepGEMM; ROCm: AITER/Triton) | Built-in Mooncake / NIXL P/D disaggregation + SGLang Router (cache-aware) | Runs inside KServe worker pods |

---

## 3. OpenShift Infrastructure Controls That Directly Affect GPU Kernels

On Red Hat OpenShift, cluster-level policies silently break or degrade GPU kernels in **six specific ways** if not engineered up front [AC-OCP-ARCH] [KRN-OCP-SCC-API] [KRN-AMD-GPU-OP] [KRN-NVIDIA-GPU-OP-REPO]:

| OpenShift Layer | What Goes Wrong Silently | Concrete Kernel / Engine Impact | Required Cluster / Pod Configuration |
| --- | --- | --- | --- |
| **1 · GPU Operators & Device Plugins** | Mismatched host driver vs container CUDA/ROCm userland; missing `nvidia-container-toolkit` or ROCm device plugin | `cudaErrorInsufficientDriver` (CUDA 13 requires R580+ [TOPR-CUDA-COMPAT]); ROCm pod missing `/dev/kfd` or `/dev/dri/renderD*` [AAC-DOCKER] | Manage host drivers & device plugins via **NVIDIA GPU Operator** or **AMD GPU Operator**; verify `nvidia.com/gpu` or `amd.com/gpu` resource limits and exact node labels |
| **2 · OpenShift SCCs (`SecurityContextConstraints`)** | Default `restricted-v2` SCC drops capabilities, blocks host IPC, randomizes UIDs, and restricts device/RDMA mounts | **NCCL/RCCL IPC fails** or falls back to slow host sockets; **SR-IOV RDMA (`IPC_LOCK`)** fails memory registration (`ibv_reg_mr`); **`nsys`/`ncu`/`rocprofv3`** fail hardware counter access; UID mismatch breaks `/dev/dri` (`video`/`render` GID) | Bind a scoped custom SCC granting only required devices/supplementalGroups (`video`/`render` on ROCm), `IPC_LOCK` (for RDMA/NIXL/DeepEP), and dedicated profiling SCCs only on debug namespaces (never blanket `privileged` in prod!) [KRN-OCP-SCC-API] |
| **3 · `/dev/shm` Size (Default 64 MiB!)** | OpenShift/Kubernetes defaults `/dev/shm` to **64 MiB** unless an `emptyDir: { medium: Memory }` volume is mounted | **NCCL / RCCL / PyTorch multiprocessing / TP8 SHM collectives crash with `SIGBUS`** or silently disable shared-memory transport! | Explicitly mount `emptyDir: { medium: Memory, sizeLimit: 16Gi }` (or larger for 8-GPU TP8/EP8) at `/dev/shm` |
| **4 · SR-IOV / Multus & GPUDirect RDMA** | Disaggregated `llm-d` P/D pods or multi-node EP run over default OVN-Kubernetes pod SDN instead of secondary RDMA interfaces | NIXL / Mooncake KV transfers & DeepEP All-to-All hit **TCP/IP CPU overhead (10–25 Gbps)** instead of **400–800 Gbps GPUDirect RDMA**! | Attach secondary SR-IOV/RDMA network interfaces via **SR-IOV Network Operator + Multus** (`k8s.v1.cni.cncf.io/networks`) + NVIDIA/AMD RDMA device plugin + `IPC_LOCK` |
| **5 · JIT Kernel Caches & KServe `startupProbe`** | Stateless container restarts wipe Triton, TorchInductor, FlashInfer cubin, and AITER JIT caches | Cold starts blow up by **3–12 minutes** (compiling hundreds of kernels + capturing 30–50 CUDA/HIP graphs), causing KServe `startupProbe` to kill the pod in a CrashLoopBackOff! | Mount an arch-scoped persistent cache (`TRITON_CACHE_DIR`, `TORCHINDUCTOR_CACHE_DIR`, `FLASHINFER_WORKSPACE_BASE`, `AITER_JIT_DIR`) AND size KServe `startupProbe` `failureThreshold × periodSeconds` above worst-case cold start + weight load + graph capture |
| **6 · Storage Initializer & Multi-Layout Repos** | Unless repository filtering is verified or checkpoints are pre-staged, KServe `storage-initializer` may download *every* file in a multi-layout Hugging Face repo (e.g., both safetensors and `original/`/`metal/` in `gpt-oss-120b`, or both consolidated and HF shards in Mistral Small 4) [LIMITATIONS.md](../LIMITATIONS.md) | Doubles PVC footprint, slows cold start, or triggers wrong loader auto-detection | Verify KServe storage initializer filters or pre-stage immutable pinned revisions on shared high-speed storage (PVC/RWX/local NVMe) |

---

## 4. Inspected Kernel Dispatch Trees: vLLM v0.35.0 (CUDA vs ROCm) & SGLang v1.0.0

Reading pinned upstream source (`vllm/platforms/cuda.py` and `vllm/platforms/rocm.py` at `v0.35.0` `4cc0dd4cb9`; `sglang/srt/layers/attention/attention_registry.py` at `v1.0.0` `168f85b3a1`) reveals **exactly how automatic backend selection diverges across NVIDIA Blackwell and AMD CDNA4** [KRN-VLLM-CUDA-DISPATCH] [KRN-VLLM-ROCM-DISPATCH] [KRN-SGLANG-ATTN-REG]:

```mermaid
flowchart TD
  Start["vLLM v0.35.0 Layer Attention Dispatch"] --> Plat{"Hardware Platform?"}

  Plat -- "NVIDIA CUDA (cuda.py)" --> NMLA{"MLA Architecture?"}
  NMLA -- "Yes · SM10x (B200/B300)" --> NM1["1. FLASHINFER_MLA (SM90: FLASHMLA first; SM120: FLASHINFER_MLA)<br/>2. TOKENSPEED_MLA (R1+FP8)<br/>3. CUTLASS_MLA → 4. FLASH_ATTN_MLA<br/>5. FLASHMLA → TRITON_MLA<br/>(+ Sparse: FLASHMLA_SPARSE [#1 BF16 if heads>16] / FLASHINFER_MLA_SPARSE / FA4)"]
  NMLA -- "No · SM10x Causal" --> ND1["1. FLASHINFER (TRTLLM causal)<br/>2. FLASH_ATTN (FA4)<br/>3. TRITON_FLASHINFER / TRITON_FLASH_ATTN (use_mm_prefix)<br/>4. TRITON_ATTN → FLEX_ATTENTION / TURBOQUANT"]
  NMLA -- "No · SM90 (H100/H200) or Non-Causal" --> ND2["1. FLASH_ATTN (FA3)<br/>2. FLASHINFER<br/>3. TRITON_ATTN / TURBOQUANT"]

  Plat -- "AMD ROCm (rocm.py)" --> RMLA{"MLA / Sparse?"}
  RMLA -- "Sparse MLA" --> RS1["ROCM_AITER_MLA_SPARSE"]
  RMLA -- "Dense MLA" --> RM1["1. ROCM_AITER_MLA (if AITER MLA enabled)<br/>2. TRITON_MLA<br/>3. ROCM_AITER_TRITON_MLA"]
  RMLA -- "Standard GQA/MHA" --> RKVC{"KV Connector Active?<br/>(llm-d NIXL / Mooncake / MoriIO)"}
  RKVC -- "No" --> RD1["1. ROCM_ATTN<br/>2. ROCM_AITER_FA<br/>3. ROCM_AITER_UNIFIED_ATTN<br/>4. TRITON_ATTN"]
  RKVC -- "Yes (Excludes ROCM_ATTN!)" --> RD2["1. ROCM_AITER_FA<br/>2. ROCM_AITER_UNIFIED_ATTN<br/>3. TRITON_ATTN"]
```

### Key Takeaways From Source Inspection

1. **Disaggregated Serving Changes the Attention Kernel on ROCm:** Enabling `llm-d` / NIXL / Mooncake / MoriIO (`use_kv_connector=True`) in pinned `vLLM v0.35.0` (`4cc0dd4cb9`) deliberately skips `ROCM_ATTN` in `vllm/platforms/rocm.py` (lines 532–535, within the standard priority list at lines 531–548) because of asymmetric native K/V cache views [KRN-VLLM-ROCM-DISPATCH]. Deployments must ensure **AITER** is installed and enabled (`VLLM_ROCM_USE_AITER=1`) so the pod lands on `ROCM_AITER_FA` or `ROCM_AITER_UNIFIED_ATTN` rather than falling back to `TRITON_ATTN`!
2. **Block Size Silently Precludes High-Priority Backends:** In `vllm/platforms/cuda.py` (lines 529–548), an explicit `--block-size` (e.g., `32` vs `64`) can silently eliminate higher-priority backends (`FLASH_ATTN` / `FLASHINFER`), causing vLLM to emit a warning and drop down the priority list [KRN-VLLM-CUDA-DISPATCH].
3. **SGLang v1.0.0 Hybrid Dispatch & Strict Flag Validation:** SGLang v1.0.0 allows independent prefill and decode backends (`--prefill-attention-backend` / `--decode-attention-backend`, e.g., `fa3`/`fa4` or `aiter` for prefill paired with `flashinfer` or `trtllm_mla` or `aiter` for decode) and **strictly rejects deprecated `0.5.x` CLI flags and env vars at startup** [KRN-SGLANG-ATTN-REG] [reports/dec-2026-engine-and-model-refresh.md](../reports/dec-2026-engine-and-model-refresh.md).
4. **How to Prove Which Kernels Actually Ran Inside a KServe Pod:**
   - Capture the rendered pod manifest (`oc get pod <pod> -o yaml`: exact OCI image `@sha256:...`, args, env vars, SCC annotation `openshift.io/scc`, `/dev/shm` mount, SR-IOV networks).
   - Inspect engine startup logs for exact backend selection lines (`Using ... backend`, `Selected MoE kernel`, `AITER`, `CUDA/HIP Graph captured`).
   - Run a short correlated GPU trace (`nsys` or `rocprofv3`) on representative prefill and decode batches to confirm actual hardware kernel symbols ([14 · Profiling Playbook](14-profiling-and-bottleneck-triage.md)).

---

## Primary Sources

- `[AC-KS-CONTROL]` / `[KSLLM]` / `[KEXP-DEC21]` KServe Control Plane & `LLMInferenceService` architecture.
- `[KRN-LLMD-REL]` / `[KRN-LLMD-DOCS]` `llm-d v1.1.0` release & architecture documentation (EPP, InferencePool, vLLM, NIXL).
- `[KRN-NIXL-REL]` NVIDIA NIXL `v1.6.0` release.
- `[AC-OCP-ARCH]` / `[KRN-OCP-SCC-API]` Red Hat OpenShift architecture & `SecurityContextConstraints` API.
- `[KRN-NVIDIA-GPU-OP-REPO]` / `[KRN-AMD-GPU-OP]` NVIDIA & AMD GPU Operators on OpenShift/Kubernetes.
- `[KRN-VLLM-CUDA-DISPATCH]` / `[KRN-VLLM-ROCM-DISPATCH]` vLLM `v0.35.0` (`4cc0dd4cb9`) `cuda.py` & `rocm.py`.
- `[KRN-SGLANG-ATTN-REG]` SGLang `v1.0.0` (`168f85b3a1`) `attention_registry.py`.
- `[KRN-AMD-AITER-REL]` / `[KRN-FLASHINFER-REL]` AMD AITER `v0.1.32` & FlashInfer `v0.7.7`.
