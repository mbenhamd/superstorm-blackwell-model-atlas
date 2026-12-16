# 14 · Profiling & Bottleneck Triage Playbook: Nsight vs `rocprofv3` / `rocprof-compute`

**Stack Layer:** Layer 7 (Profiling, Telemetry & Root-Cause Triage) · **Related:** [03 · Roofline](03-roofline-and-performance-modeling.md) · [06 · Graphs & Launch Overhead](06-graphs-compilation-and-launch-overhead.md) · [13 · OpenShift & KServe](13-serving-stack-openshift-kserve-llmd-vllm-sglang.md)

Never optimize an LLM serving stack from aggregate `tok/s` alone. Aggregate throughput hides whether time is lost in host scheduling, kernel launch bubbles, a silent fallback to an unquantized GEMM, register spilling, MoE stragglers, or an RDMA KV transfer queue. Use a **three-level profiling hierarchy** on both NVIDIA and AMD.

---

## 1. The Three-Level Tooling Matrix (NVIDIA CUDA vs AMD ROCm)

| Profiling Level | Question Answered | NVIDIA CUDA Stack | AMD ROCm Stack | Overhead & Usage Rule |
| --- | --- | --- | --- | --- |
| **Level 1 · System Timeline** | Where are CPU gaps, Python stalls, CUDA/HIP graph bubbles, stream waits, AllReduce stragglers, and NIXL/RDMA transfers? | **Nsight Systems (`nsys`)** + NVTX ranges (`--trace=cuda,nvtx,osrt`) [ACA-EXEC-NSIGHT-SYSTEMS] | **`rocprofv3`** (`--hip-trace --kernel-trace --rccl-trace --marker-trace --output-format pftrace`) viewed in **Perfetto** [KRN-AMD-ROCPROF-SDK] | Low overhead (~2–5%); **ALWAYS run this first!** Capture only a steady-state window (skip model loading & warmup!) |
| **Level 2 · Kernel Hardware Counters & Roofline** | Why is *this specific kernel* slow? Compute vs HBM SOL%, L1/L2 hit rate, SMEM/LDS bank conflicts, occupancy, register spills, warp/wave stalls? | **Nsight Compute (`ncu`)** (`--set full` or `--section MemoryWorkloadAnalysis --section SpeedOfLight`) [ACA-EXEC-NSIGHT-COMPUTE] | **`rocprof-compute`** (formerly *Omniperf*: `profile` + `analyze` with `-k <kernel>`) [KRN-AMD-ROCPROF-COMPUTE] | High overhead (multi-pass kernel replay); filter to **1–3 specific kernels & 1–5 launches** (`--launch-skip`, `--launch-count`, `-k`)! |
| **Level 3 · Instruction / SASS / ISA Inspection** | Did the compiler actually emit `tcgen05.mma` / `v_mfma_scale_f32_16x16x128_f8f6f4`, insert `s_waitcnt(0)` stalls, or spill registers to local/scratch memory? | **`cuobjdump` / `nvdisasm`** + Nsight Compute Source/SASS view | **`llvm-objdump -d --mcpu=gfx950`** + **`rocprofv3` ATT** (Advanced Thread Trace) + ROCprof Compute Viewer [KRN-AMD-ROCPROF-SDK] | Zero runtime cost for static disassembly; ATT captures exact per-cycle wave execution on target CUs |

---

## 2. Reproducible CLI Recipes (Generic, Public Syntax)

### Level 1 — Capturing a Clean Steady-State Timeline

```bash
# NVIDIA Nsight Systems: profile only after warmup via cudaProfilerStart/Stop (e.g. vLLM / SGLang profiler API)
nsys profile \
  --trace=cuda,nvtx,osrt \
  --capture-range=cudaProfilerApi \
  --capture-range-end=stop \
  --cuda-graph-trace=node \
  --output=trace_decode_b16 \
  <server_or_benchmark_cmd>

# Summarize GPU kernel times & CUDA API calls directly in terminal
nsys stats --report cuda_gpu_kern_sum --report cuda_api_sum trace_decode_b16.nsys-rep
```

```bash
# AMD ROCm rocprofv3: trace HIP, kernels, RCCL and ROCTX markers into Perfetto format
rocprofv3 \
  --hip-trace --kernel-trace --rccl-trace --marker-trace \
  --output-format pftrace \
  --output-file trace_mi355x_decode \
  -- <server_or_benchmark_cmd>

# Dynamic attach to an already-warmed ROCm worker PID:
# Prerequisite: the target worker MUST have been launched with ROCP_TOOL_ATTACH=1
# (and ptrace permission / SYS_PTRACE enabled in the profiling environment).
rocprofv3 --attach "${WORKER_PID}" --attach-duration-msec 2000 \
  --hip-trace --kernel-trace --output-format pftrace --output-file attach_window
```

### Level 2 — Kernel-Level Roofline & Stall Diagnosis

```bash
# NVIDIA Nsight Compute: inspect one specific GEMM or attention kernel
ncu --set full \
  --kernel-name-base demangled \
  --kernel-name "regex:nvfp4|flash_fwd|cutlass" \
  --launch-skip 20 --launch-count 3 \
  -o kernel_detail \
  <isolated_replay_cmd>

# AMD rocprof-compute (Omniperf): two-stage profile + terminal roofline/SOL analysis
rocprof-compute profile -n moe_decode_check -k "aiter_moe" -- <isolated_replay_cmd>
rocprof-compute analyze -p workloads/moe_decode_check/MI355X/
```

> **OpenShift container profiling caveat:** Both `ncu` (NVIDIA GPU performance counters — `NVreg_RestrictProfilingToAdminUsers=0` or `CAP_SYS_ADMIN`) and `rocprofv3` / `rocprof-compute` (AMD hardware PMC counters + `perf_event_paranoid`) are **blocked by default under OpenShift's `restricted-v2` SCC** [KRN-OCP-SCC-API]. Perform Level-2 hardware-counter profiling either in a dedicated, explicitly approved profiling namespace with a scoped SCC (or on a bare-metal staging node), and never leave elevated profiling capabilities on production KServe ServingRuntimes!

---

## 3. Systematic Diagnostic Triage Tree (8 Common LLM Serving Bottlenecks)

```mermaid
flowchart TD
  S["Step 1: Open Level-1 Timeline (nsys / rocprofv3 + Perfetto)<br/>Inspect 1 decode step or 1 prefill iteration"] --> Q1{"Large empty gaps<br/>between GPU kernels?"}

  Q1 -- "Yes" --> B1["HOST / LAUNCH BOUND<br/>Check: CUDA/HIP Graphs enabled?<br/>CPU .item()/.cpu() syncs? Python GIL?<br/>Scheduler overlap active?"]
  Q1 -- "No (GPU busy)" --> Q2{"Large time in NCCL / RCCL /<br/>DeepEP / NIXL / Copy streams?"}

  Q2 -- "Yes" --> B2["COMMUNICATION / KV TRANSFER BOUND<br/>Check: All ranks equally slow or 1 straggler?<br/>Custom P2P / NVLS / QuickReduce active?<br/>SR-IOV/RDMA active (not TCP)? NIC-GPU NUMA rail?"]
  Q2 -- "No" --> Q3["Step 2: Pick Top 1–2 Kernels by % Time<br/>Run Level-2 Profiler (ncu / rocprof-compute)"]

  Q3 --> Q4{"Compute SOL% >= 65%<br/>OR HBM Bandwidth SOL% >= 70%?"}
  Q4 -- "Compute >= 65%" --> B3["COMPUTE BOUND (Healthy Saturation)<br/>Verify kernel symbol matches expected precision!<br/>(FP4 vs BF16 fallback? B300 EXP2 native?)"]
  Q4 -- "HBM BW >= 70%" --> B4["HBM BANDWIDTH BOUND (Healthy Saturation)<br/>Only reducing bytes (FP8/FP4, MLA, fusion, sparsity)<br/>or raising batch / spec decode can speed this up"]
  Q4 -- "BOTH Low (< 50%)" --> B5["EFFICIENCY / LATENCY STALL<br/>Inspect Stall Reasons & Memory Chart:<br/>1. Local/Scratch traffic > 0 → Register Spill!<br/>2. Wavefront/Shared bank conflicts high → Missing XOR Swizzle!<br/>3. Low Grid Size (< num SMs/CUs) → Need Split-KV / Split-K!<br/>4. Long Scoreboard / VMEM waits → Insufficient prefetch/occupancy!"]
```

### Quick-Reference Table of Counter Signatures

| Observed Symptom | NVIDIA `ncu` Signature | AMD `rocprof-compute` Signature | Root Cause & Action |
| --- | --- | --- | --- |
| **Silent fallback to BF16/emulation** | Kernel name shows `marlin`/`cutlass_simt`/`bf16` instead of `nvfp4`/`fp8`; Tensor pipe FP4/FP8 inactive | Kernel name shows `triton`/`rocblas_bf16` instead of `aiter`/`mfma_f8f6f4` | Check exporter scale format, alignment, `VLLM_ROCM_USE_AITER`, block size, and compiled arch (`sm_103a` / `gfx950`) |
| **Register spilling** | `l1tex__t_sectors_pipe_lsu_mem_local_op_ld.sum` / `_op_st.sum > 0` | Non-zero `SCRATCH` reads/writes; VGPR count hits 256 ceiling | Reduce live accumulators, tune `__launch_bounds__`, lower Triton `num_stages` on ROCm, or use TMEM on Blackwell |
| **Shared Memory / LDS bank conflicts** | `l1tex__data_bank_conflicts_pipe_lsu_mem_shared_op_ld.sum` / `_op_st.sum` high | High `SQ_LDS_BANK_CONFLICT` cycles | Apply XOR swizzling (`CuTe Swizzle` / `ck_tile`) or fix stride alignment (32-bank SMEM/CDNA3 vs 64-bank CDNA4) |
| **Small-batch GPU under-utilization** | Grid size `≪ num_SMs`; low `sm__warps_active` | Grid size `≪ 256 CUs`; partial XCD utilization | Enable Split-KV (FlashDecoding), Split-K/Stream-K GEMM, or persistent megakernel |
| **MoE load-imbalance / straggler rank** | One rank's grouped GEMM runs 2× longer; other 7 ranks sit in `ncclDevKernel_AllReduce_*` / `DeepEP` wait | One rank's `aiter_moe` dominates; peers stall in `rcclKernel` | Inspect per-expert token histograms; evaluate EP balance, EPLB (expert load balancing), or TBO overlap |
| **KServe / `llm-d` cold-start or jitter** | Sudden 5–30 s CPU pause mid-traffic with `nvrtc`/`triton` compile in OS runtime trace | Sudden host pause with `hiprtc`/`clang`/AITER JIT compilation | Pre-warm & mount persistent JIT caches (`TRITON_CACHE_DIR`, `FLASHINFER_WORKSPACE_BASE`, `AITER_JIT_DIR`); pre-capture all batch buckets |

---

## Primary Sources

- `[ACA-EXEC-NSIGHT-SYSTEMS]` NVIDIA Nsight Systems User Guide (`nsys profile`, `nsys stats`, CorrID).
- `[ACA-EXEC-NSIGHT-COMPUTE]` NVIDIA Nsight Compute Profiling Guide (Memory Workload Analysis, SpeedOfLight, stall reasons).
- `[KRN-AMD-ROCPROF-SDK]` AMD ROCprofiler-SDK (`rocprofv3`, Perfetto `pftrace`, PMC, ATT, `--attach`).
- `[KRN-AMD-ROCPROF-COMPUTE]` AMD ROCm Compute Profiler (`rocprof-compute` / Omniperf roofline & hardware blocks).
- `[KRN-OCP-SCC-API]` OpenShift `SecurityContextConstraints` API.
