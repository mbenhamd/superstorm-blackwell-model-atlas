# 06 · CPU–GPU Execution, Streams, `torch.compile` & CUDA/HIP Graphs

**Stack Layer:** Layer 3 & Layer 6 Bridge (Execution Scheduling & Launch Overhead) · **Related:** [03 · Roofline](03-roofline-and-performance-modeling.md) · [10 · Megakernels](10-moe-and-megakernels.md) · [14 · Profiling](14-profiling-and-bottleneck-triage.md)

During low-concurrency decoding on a B300 or MI355X, individual layer operators (RMSNorm, RoPE, small-batch projections, KV scatter) execute on the GPU in **3–15 microseconds**. Meanwhile, a Python dispatch call in PyTorch (`torch.ops` → C++ dispatcher → CUDA/HIP driver launch) easily costs **10–25 microseconds on the CPU**. Without compilation and graph capture, a 200-kernel decode step becomes **CPU-bound**, leaving a 1,400 W GPU sitting idle between launches.

---

## 1. Host-to-Device Submission Pipeline (CUDA vs ROCm)

```mermaid
sequenceDiagram
  participant Py as Python Engine Loop<br/>(vLLM / SGLang Worker)
  participant RT as CUDA Runtime / HIP Runtime
  participant Q as Command Queue<br/>(CUDA Stream / ROCm HSA AQL Queue)
  participant GPU as GPU Front-End<br/>(GigaThread Engine / Command Processor CP)

  Note over Py,GPU: Eager Mode (Per-Kernel Launch Overhead)
  Py->>RT: launch RMSNorm (CPU: 12 µs)
  RT->>Q: Enqueue packet
  Q->>GPU: Execute RMSNorm (GPU: 5 µs) — GPU IDLE waiting for next!
  Py->>RT: launch QKV GEMM (CPU: 14 µs)
  RT->>Q: Enqueue packet
  Q->>GPU: Execute QKV GEMM (GPU: 18 µs)

  Note over Py,GPU: CUDA / HIP Graph Replay (Single Submission)
  Py->>RT: cudaGraphLaunch / hipGraphLaunch (CPU: ~5–15 µs TOTAL)
  RT->>Q: Submit pre-validated execution DAG (300+ kernels)
  Q->>GPU: Back-to-back hardware dispatch (~1–2 µs inter-kernel gap)
```

### Structural Difference: CUDA Streams vs ROCm AQL Queues

- **NVIDIA CUDA:** Host calls serialize into CUDA Streams mapped onto hardware work queues (controlled by `CUDA_DEVICE_MAX_CONNECTIONS`, default **8** without MPS — lowering it to `1` forces false serialization across streams unless specifically required for deterministic overlap) [TOPR-CUDA-QUEUES]. Cross-stream dependencies use `cudaEventRecord` + `cudaStreamWaitEvent` (which stalls only the GPU stream, *not* the host CPU). Calling `cudaStreamSynchronize` or `.item()` forces a **host stall** that drains the entire queue!
- **AMD ROCm:** HIP streams lower onto user-mode **HSA Architected Queuing Language (AQL) packet queues** read directly by the GPU Command Processor (CP) via doorbell writes without kernel-mode transitions per launch. HIP provides direct graph parity (`hipStreamBeginCapture`, `hipGraphInstantiate`, `hipGraphLaunch`), though graph capture compatibility with dynamic RCCL collectives and custom AITER ops must be verified per ROCm/engine release.

---

## 2. Three Distinct Capture Mechanisms (Do Not Conflate Them!)

Engineers frequently conflate `torch.compile`, CUDA/HIP Graphs, and inference-server routing. They operate at completely different layers [ACA-EXEC-TORCH-CAPTURE] [ACAD-CUDA-GRAPHS]:

| Mechanism | What It Captures | When It Runs | What It Eliminates | What Breaks It |
| --- | --- | --- | --- | --- |
| **`torch.compile` (TorchDynamo + Inductor)** | Python bytecode → **FX Graph** of PyTorch tensor ops → fused Triton/C++ kernels | Ahead of execution (per guard signature) | Intermediate HBM traffic (via fusion) + Python interpreter overhead inside compiled regions | Data-dependent control flow (`if x.sum() > 0:`), unsupported C++ ops (**graph breaks**), dynamic shape guard misses (**recompilations**) |
| **CUDA Graph / HIP Graph** | Fixed DAG of **GPU kernel launches, memory copies, and stream events** with fixed device pointers | Captured once during warmup for fixed batch-size buckets; replayed in 1 host call | Per-kernel CPU dispatch latency (300 launches → 1 launch) | Dynamic GPU memory allocations (`cudaMalloc`/`hipMalloc`), CPU-GPU syncs (`.item()`, host branching), changing pointer addresses |
| **FlashInfer `plan()` / `run()` Split** | Separates CPU metadata planning from GPU kernel execution [KRN-FLASHINFER-PAPER] | `plan()` runs on CPU each step into fixed workspace buffer; `run()` is captured inside CUDA Graph | Allows **variable sequence lengths & paged KV tables** inside static CUDA Graphs! | Workspace overflow if `max_num_seqs` or `max_model_len` exceeds pre-allocated plan buffer |

---

## 3. Full vs Piecewise CUDA/HIP Graphs in vLLM & SGLang

Because attention metadata (variable sequence lengths, paged KV block tables, chunked prefill mixes) changes every iteration, capturing an entire decode step in a single static graph is nontrivial. Production engines use two complementary strategies:

```mermaid
flowchart LR
  subgraph Full["Full CUDA / HIP Graph (Decode-Only Buckets)"]
    F1["Input IDs (padded to bucket B ∈ {1,2,4,8,16,32,...})"]
    F2["Single Captured Graph:<br/>Embedding → [Norm → QKV → Attn (FlashInfer/FA/AITER) → O-Proj → Norm → MLP/MoE] × L → LM Head"]
    F1 --> F2
  end

  subgraph Piece["Piecewise CUDA Graph (vLLM V1 Default for Mixed / Prefill+Decode)"]
    P1["Graph Segment 1:<br/>Norm + QKV Proj"]
    P2["Eager Attention Op<br/>(dynamic ragged/chunked metadata)"]
    P3["Graph Segment 2:<br/>O-Proj + Norm + MoE/MLP"]
    P1 --> P2 --> P3
  end
```

### Tradeoffs & Memory Cost of Graph Buckets

1. **Full Graph Capture (`FULL` / `FULL_AND_PIECEWISE`):**
   - Captures *including* the attention kernel (possible when the attention backend supports graph-compatible metadata buffers — e.g., FlashInfer `plan()` outside graph + `run()` inside graph [KRN-FLASHINFER-PAPER], or fixed-buffer paged decode kernels).
   - Minimizes CPU launch gaps to near zero during decode — critical for small dense models (Qwen 3.8 27B, Gemma 4 31B, Muse Glimmer 30B) and low-concurrency agentic coding.
2. **Piecewise Graph Capture (`PIECEWISE`):**
   - Splits the model around attention (or custom non-capturable ops), compiling and graph-capturing all linear/norm/MoE segments while letting attention execute eagerly with arbitrary chunked-prefill shapes.
   - Trades `2L + 1` host submissions (`L` eager attention launches + `L + 1` piecewise graph replays, e.g., 65–161 submissions for 32–80 layers) for full generality on mixed prefill+decode batches.
3. **Graph Pool Memory Footprint & Startup Time:**
   - Every captured batch-size bucket reserves private static intermediate activation buffers in the **CUDA/HIP Graph Memory Pool** (partially shared across graphs in the same pool, plus driver metadata).
   - Capturing 30–50 batch buckets during engine startup adds **30–120+ seconds to cold start** and can consume **several GiB of HBM per rank** — directly impacting OpenShift/KServe `startupProbe` windows and `gpu_memory_utilization` budgets ([13 · OpenShift & KServe Integration](13-serving-stack-openshift-kserve-llmd-vllm-sglang.md)).

---

## 4. Hidden CPU Bottlenecks Even With Graphs Enabled

Even with full CUDA/HIP Graphs active, three host-side bottlenecks frequently reappear in traces:

1. **Scheduler Serialization (Zero-Bubble Overlap Fix):** If the CPU waits for the GPU to finish step $t$ and copy the sampled token back to host before scheduling step $t+1$, a 0.3–1.5 ms **host bubble** opens between every decode token. **SGLang's Zero-Overhead Batch Scheduler** (overlap scheduling) and **vLLM V1's Async Scheduling** prepare step $t+1$'s metadata and launch its graph on the CPU *while step $t$ is still running on the GPU*, reading step $t$'s sampled token via a GPU-side placeholder buffer!
2. **Implicit Syncs Inside Custom Kernels:** Calling `.cpu()`, `.item()`, `torch.nonzero()`, or dynamic-shape allocation inside a MoE router or grammar-constrained sampler (`xgrammar` / structured JSON mask) forces a **synchronous D2H copy**, destroying overlap.
3. **Python GIL / Tokenization Contention:** Running detokenization, SSE HTTP streaming, and Prometheus metric scraping inside the GPU worker process stalls graph launches. Both vLLM V1 (separate `APIServer` and `EngineCore` processes) and SGLang (separate Tokenizer, Scheduler, and Detokenizer processes) isolate the GPU submission loop from HTTP/tokenizer I/O.

---

## Primary Sources

- `[ACAD-CUDA-GRAPHS]` NVIDIA CUDA Programming Guide, §4.2 CUDA Graphs.
- `[TOPR-CUDA-QUEUES]` NVIDIA CUDA Environment Variables (`CUDA_DEVICE_MAX_CONNECTIONS`).
- `[ACA-EXEC-TORCH-CAPTURE]` / `[ACA-EXEC-TORCH-INDUCTOR]` PyTorch 2.15.0 `torch.compile`, TorchDynamo guards, graph breaks & TorchInductor.
- `[KRN-FLASHINFER-PAPER]` FlashInfer (`arXiv:2501.01005v2`, §3.3 & Listing 1 p. 8 `plan()`/`run()` CUDA Graph integration).
- `[KRN-AMD-HIP-PROG]` AMD ROCm HIP Streams and Graphs documentation.
