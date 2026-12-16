# 10 · Fused MoE Kernels, Grouped GEMM & Persistent Decode Megakernels

**Stack Layer:** Layer 4 (Mixture-of-Experts & Extreme Fusion Kernels) · **Related:** [03 · Roofline](03-roofline-and-performance-modeling.md) · [07 · GEMM Kernels](07-gemm-and-quantized-gemm-kernels.md) · [12 · Collectives & DeepEP](12-communication-and-overlap-kernels.md)

Fourteen of the eighteen models in this atlas (Kimi K3/K3.1, GLM 5.3/Flash, DeepSeek V4/V4.1, Qwen 3.8 Flash Next / Qwen4, Mistral Large 4 / Small 4, Inkling 2 Mini, Nemotron 3 Super/Ultra, `gpt-oss-120b`) are **Mixture-of-Experts (MoE)** architectures. Turning sparse routing into high GPU utilization requires solving **irregular token-to-expert load balancing, dynamic quantization, cross-GPU expert communication, and extreme decode launch overhead**.

---

## 1. End-to-End Anatomy of a Fused MoE Layer

```mermaid
flowchart LR
  H["Hidden States<br/>[T, H]"] --> R["1 · Fused Router<br/>Linear → Softmax/Sigmoid → Top-K<br/>(K experts per token)"]
  R --> P["2 · Token Align & Permute<br/>Histogram per expert → Prefix sum<br/>Pad each expert slice to block_M (e.g. 64/128)<br/>(EP: All-to-All Dispatch)"]
  P --> G1["3 · Grouped GEMM #1 (Gate + Up)<br/>One persistent launch over all E experts<br/>W4A4 (NVFP4/MXFP4) or FP8 W8A8"]
  G1 --> A["4 · Fused Act + Dynamic Quant<br/>SwiGLU / SiTU / GeGLU / ReLU² + Clamping<br/>Emit FP8/FP4 nibbles + group scales on-the-fly"]
  A --> G2["5 · Grouped GEMM #2 (Down)<br/>Persistent grouped matmul → BF16/FP16"]
  G2 --> U["6 · Weighted Unpermute / Combine<br/>(EP: All-to-All Combine)<br/>Accumulate K weighted outputs + Shared Expert"]
```

### Why Naive Loops Over $E$ Experts Collapse Performance

Running `for e in range(256): out[e] = gemm(tokens[e], W[e])` launches 256 tiny sequential kernels:
- **Host overhead:** `256 × 12 µs ≈ 3 ms` per layer just in Python/CUDA launches!
- **Wave under-utilization:** Each expert receives only $M_e \approx T \cdot k / E$ tokens (often 0 to 4 tokens in decode), leaving >95% of SMs/CUs idle on every individual launch.

### How Production Fused MoE Kernels Solve It

| Engine / Platform | Production MoE Kernel Families | Core Mechanism |
| --- | --- | --- |
| **NVIDIA Blackwell (`SM100`/`SM103`)** | **CUTLASS Grouped GEMM**, **FlashInfer TRT-LLM / CuTe-DSL FP4/FP8 MoE**, **DeepGEMM Masked Grouped GEMM**, **Triton Fused MoE** | Single persistent kernel reads an `expert_offsets[]` pointer/count array in GPU memory (compatible with CUDA Graphs without knowing dynamic token counts on CPU!), assigns CTAs proportionally to non-empty `(expert, m_tile, n_tile)` blocks, and executes native `tcgen05` NVFP4/MXFP4/FP8 MMA [R20-V-MOE] [KRN-FLASHINFER-REL] |
| **AMD CDNA4 (`MI355X` / `gfx950`)** | **AITER Fused MoE (`asm` / `ck_tile` 2-stage & 1-stage)**, **Triton Fused MoE**, **ATOM MoE** | Uses `aiter` token-sorting (`moe_sorting_fwd`) with preshuffled MXFP4/FP8 expert weights, fused SwiGLU + block-scale quantization between Stage 1 and Stage 2, and `gfx950` scaled `MFMA` instructions [KRN-AMD-AITER-REL] [amd/inference/mi355x.md](../amd/inference/mi355x.md) |

### Masked Grouped GEMM vs Contiguous Grouped GEMM

1. **Contiguous (Token-Sorted) Grouped GEMM (Best for Prefill / Large Batch):** Sorts and packs tokens contiguously per expert (`total_padded_tokens × H`). Maximizes compute utilization when $M_e$ is large.
2. **Masked Grouped GEMM (Best for Low-Latency Decode + CUDA/HIP Graphs):** Pre-allocates fixed `[E, max_tokens_per_expert, H]` slots alongside a GPU-resident `actual_m[E]` vector. **Zero dynamic memory shapes!** Each CTA inspects `actual_m[e]` on the GPU and skips empty tiles immediately — enabling full CUDA/HIP Graph capture of EP All-to-All + MoE without CPU-GPU syncs!

### Subtle MoE Correctness Hazards Observed Across Atlas Models

- **Activation & Clamping Contracts:** `gpt-oss-120b` uses clamped SwiGLU with learned biases; Nemotron 3 Super/Ultra uses non-gated `relu2` (squared ReLU); Kimi K3 requires exact SiTU activation behavior; Qwen / DeepSeek differ in `norm_topk_prob` and router score scaling (sigmoid + bias vs softmax) [reports/precision-and-kernels.md](../reports/precision-and-kernels.md). A generic fused MoE kernel that hardcodes standard SwiGLU silently corrupts outputs!
- **Shared Expert Overlap:** Many architectures (DeepSeek, GLM, Kimi, Qwen) combine **always-active shared experts** with routed experts. On multi-GPU EP, executing the local **shared expert GEMM concurrently on a compute stream while EP All-to-All dispatches routed tokens** hides communication latency completely.

---

## 2. Persistent Decode Megakernels (ROCm / ATOM & CUDA)

Even with CUDA/HIP Graphs and fused MoE, a traditional decode step still launches **200–500 separate kernels per token** (`RMSNorm → QKV → RoPE → KV Write → Attention → O-Proj → AllReduce → Add+RMSNorm → MLP/MoE → AllReduce`), forcing **two penalties on every kernel boundary**:
1. **HBM Round-Trip Penalty:** Every kernel writes its output activation tensor to HBM (or L2), drains the SM/CU pipelines, synchronizes the entire grid globally, and the next kernel reloads those activations from HBM/L2.
2. **Grid Launch & Barrier Tail Penalty:** Even graph replay pays ~1–3 µs per kernel barrier × 300 kernels ≈ **0.3–0.9 ms/token** of pure dead air — a huge fraction of a 1.1 ms (`900 tok/s`) single-user decode step!

### How a Persistent Decode Megakernel Works

Documented in AMD's ROCm technical blog on **Megakernel decoding** (`KRN-AMD-MEGAKERNEL`, e.g., Qwen3.8 27B single-user decoding with DFlash2 on Instinct GPUs) [KRN-AMD-MEGAKERNEL] [amd/inference/mi355x.md](../amd/inference/mi355x.md) and explored in CUDA persistent-interpreter research (e.g., Mirage / FlashInfer megakernels):

```mermaid
flowchart LR
  subgraph Trad["Traditional Graph-Captured Decode (~300 Kernels / Token)"]
    T1["Launch 1: Norm"] --> B1["Grid Barrier<br/>+ HBM/L2 Write"] --> T2["Launch 2: QKV"] --> B2["Grid Barrier<br/>+ HBM/L2 Write"] --> T3["Launch 3: Attn"] --> B3["... × 60 layers"]
  end

  subgraph Mega["Single Persistent Megakernel (1 Launch / Whole Forward Pass)"]
    M1["1 Resident Grid Occupying All SMs / CUs"]
    M2["GPU-Side Task Queue / Instruction Tape<br/>Pulls Fine-Grained Tiles (Norm, GEMM, Attn, AllReduce)<br/>Lightweight Device Atomic Sync Only Between Dependent Tiles<br/>Intermediate Activations Stay Hot in L2 / MALL / LDS"]
    M1 --> M2
  end
```

### Tradeoffs: When Megakernels Win and Where They Stop

| Dimension | Wins Strongly | Breaks Down / Limits |
| --- | --- | --- |
| **Workload** | **Single-user / ultra-low concurrency (`C = 1..4`)** latency-critical decoding (interactive coding agents, speculative verification of small batches) | High-concurrency throughput serving (`C = 64..512`), where GEMMs are already compute-bound and standard kernels amortize launch overhead |
| **Memory & Cache** | Eliminates grid drains and keeps small `[B, H]` activations resident in L2 / Infinity Cache (MALL) across consecutive layers | High register/LDS pressure across heterogeneous fused tasks; monolithic compilation makes supporting arbitrary model/quantization/LoRA combinations much harder |
| **Evidence Boundary** | AMD reports 913 tok/s post-TTFT greedy decode on **HumanEval** for Qwen3.8 27B with DFlash2 (7 draft proposals), with differing LM-head and draft precisions noted in the qualification review [KRN-AMD-MEGAKERNEL] [amd/inference/mi355x.md](../amd/inference/mi355x.md) | Not a drop-in KServe production default for every model; always verify accuracy, TTFT, mixed-batch stability, and container support separately |

---

## Primary Sources

- `[R20-V-MOE]` vLLM NVFP4 Fused MoE kernel selector (`vllm/model_executor/layers/fused_moe/oracle/nvfp4.py`).
- `[KRN-FLASHINFER-REL]` FlashInfer `v0.7.7` (block-scaled MoE & CUDA Graph serving on Blackwell).
- `[KRN-AMD-AITER-REL]` AMD AITER `v0.1.32` (Fused MoE ASM/CK kernels for `gfx942`/`gfx950`).
- `[KRN-AMD-MEGAKERNEL]` AMD ROCm Technical Blog — Megakernel introduction for LLM decode.
- `[amd/inference/mi355x.md](../amd/inference/mi355x.md)` MI355X ATOM, AITER, and Qwen 27B megakernel qualification notes.
- `[reports/precision-and-kernels.md](../reports/precision-and-kernels.md)` Exporter & activation compatibility across catalog MoE models.
