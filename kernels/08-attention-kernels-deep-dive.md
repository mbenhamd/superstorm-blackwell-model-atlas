# 08 · Attention Kernels Deep Dive: FA2/FA3/FA4, Split-KV, MLA & Sparse Attention

**Stack Layer:** Layer 4 (Attention Operator Kernels) · **Related:** [03 · Roofline](03-roofline-and-performance-modeling.md) · [09 · KV-Cache Systems](09-kv-cache-architectures-and-transfer-systems.md) · [Attention & FA4 Report](../reports/attention-and-fa4.md)

Attention is **two completely different kernels** depending on inference phase and model architecture:
- **Prefill (`N_q ≫ 1`):** Compute-bound (and on Blackwell, SFU `EXP2`-sensitive) matrix-matrix operations over large `Q × K^T` and `P × V` tiles.
- **Decode (`N_q = 1` per sequence, or `k+1` during speculation):** Strictly HBM-bandwidth-bound vector-matrix operations streaming the entire historical KV cache — where parallelism, KV layout, compression (MLA), and sparsity (NSA/DSA/QSA) dominate latency.

---

## 1. Evolution of Exact Prefill Attention: FA2 → FA3 → FA4 & AMD CDNA4

All FlashAttention variants preserve exact softmax attention without materializing the $O(N^2)$ score matrix in HBM by tiling `Q`, `K`, `V` on chip and maintaining running row statistics `(m_i, l_i)` via **online softmax** [ATTF-FLASHATTENTION]. What changed dramatically across hardware generations is **how the pipeline hides non-MMA work**:

```mermaid
flowchart TB
  subgraph FA2["FlashAttention-2 (Ampere SM80 · Synchronous)"]
    A2["Load K,V → SMEM → Wait → QK^T (mma.sync) → Wait → Softmax → Wait → PV (mma.sync)"]
  end
  subgraph FA3["FlashAttention-3 (Hopper SM90 · Warp-Specialized Async)"]
    A3P["Producer Warpgroup: TMA async K,V loads"]
    A3C1["Consumer WG 1: QK^T & PV (WGMMA) ↔ Ping-Pong ↔ Softmax"]
    A3C2["Consumer WG 2: Softmax ↔ Ping-Pong ↔ QK^T & PV (WGMMA)"]
    A3P --> A3C1
    A3P --> A3C2
  end
  subgraph FA4["FlashAttention-4 (Blackwell SM100 / SM103 · tcgen05 + TMEM + CuTe-DSL)"]
    A4P["TMA Warp: Async K,V → SMEM"]
    A4M["MMA Warp (single-thread): tcgen05.mma → 256 KB TMEM (High/Low Q tiles)"]
    A4S["Softmax Warps: Read S from TMEM → MUFU.EX2 (16/clk B200 + poly FMA emul; 32/clk B300 native)"]
    A4P --> A4M --> A4S
  end
```

### Verified Paper Landmarks (FA3 & FA4)

1. **FlashAttention-3 (`arXiv:2407.08608v2`, Hopper H100)** [KRN-FA3-PAPER]:
   - **Producer-consumer warp specialization + 2-stage WGMMA-softmax ping-pong pipelining** lifts H100 **FP16** forward throughput up to **740 TFLOPs/s (75% of theoretical H100 peak)** (p. 9).
   - **Independent single-factor ablations (Table 2, p. 11, FP16):** Starting from the `661 TFLOPs/s` (`3.538 ms`) baseline, removing GEMM-Softmax pipelining alone drops throughput to `582 TFLOPs/s` (`4.021 ms`), while removing warp specialization alone (keeping pipelining) drops it to `570 TFLOPs/s` (`4.105 ms`).
   - **FP8 Incoherent Processing (§4.3, Table 3, p. 12):** Applying block quantization + randomized Hadamard orthogonal rotation reduces FP8 E4M3 RMSE on outlier distributions from **`2.4e-2` → `9.1e-3` (2.6× lower error)** vs a per-tensor FP8 baseline.
2. **FlashAttention-4 (`arXiv:2603.05451v1`, Blackwell B200 SM100 & B300 SM103)** [ATTF-FA4-PAPER]:
   - **Asymmetric hardware scaling:** Blackwell doubles Tensor Core FLOPs over Hopper, while B200 (`SM100`) keeps SFU `MUFU.EX2` at **16 ops/clk/SM** (Table 1, pp. 5–6: `1,024 cycles` MMA = `1,024 cycles` EXP2 for a `128³` tile).
   - **Polynomial `2^x` emulation on FMA units (Table 2, p. 8):** On B200, FA4 offloads part of `exp2` onto FP32 FMA units via degree-3+ Horner polynomials (degree-3 FP32 **max rel err = `8.77e-5`**, mean `5.43e-5` — completely dominated by BF16 rounding **max `3.90e-3`**, mean `1.41e-3`).
   - **B300 (`SM103`) hardware change (§2.2, p. 4):** B300 doubles hardware `EXP2` throughput to **32 ops/clk/SM** [ATTF-FA4-PAPER], and pinned upstream FA4 source (`flash_fwd_sm100.py`) disables polynomial emulation on SM103 by default [FP8A-FA4-SM100].
   - **CuTe-DSL in Python (§4, Table 4, p. 14):** Cuts single-kernel compilation time from **55s → 2.5s (22×)** forward and **45s → 1.4s (32×)** backward compared to FA3 C++ templates.
3. **AMD CDNA3 / CDNA4 Attention (`CK` / `AITER` / `Triton`):**
   - Uses `wave64` `MFMA` pipelines with `buffer_load ... lds` double-buffering across MI355X's **160 KiB / 64-bank LDS per CU** [KRN-AMD-CDNA4-ARCH].
   - In vLLM v0.35.0 on ROCm (`vllm/platforms/rocm.py`, lines 531–548), automatic priority selects among `ROCM_ATTN` (excluded when KV connectors are active!), `ROCM_AITER_FA`, `ROCM_AITER_UNIFIED_ATTN`, and `TRITON_ATTN` [KRN-VLLM-ROCM-DISPATCH].

---

## 2. Decode Attention: PagedAttention, Split-KV (FlashDecoding) & FlashInfer

At decode (`N_q = 1` per request), each attention head reads `L_kv × 2 × d_head × bytes` from HBM while performing **`4 × L_kv × d_head` FLOPs** (`2 L_kv d_head` for `QK^T` + `2 L_kv d_head` for `PV`) — giving an arithmetic intensity of **`1 FLOP/byte` in BF16** (or `2 FLOP/byte` in FP8) for GQA ratio 1!

### The Under-Utilization Problem & Split-KV (2-Stage Reduction)

With batch size $B = 2$ and $H_{kv} = 8$ KV heads, a naive decode grid launches only $B \times H_{kv} = 16$ thread blocks — leaving **~88–90% of datacenter Blackwell SMs and 93.75% of MI355X's 256 CUs idle**!
- **Split-KV / FlashDecoding (used in FlashAttention, FlashInfer, SGLang Triton, and AITER):**
  1. **Stage 1:** Partition the KV sequence length $L_{kv}$ into $S$ splits (e.g., $S = 16$ or $32$). Launch $B \times H_{kv} \times S$ blocks so all SMs/CUs stream HBM in parallel. Each block outputs a **normalized** partial output vector $O_s$ and log-sum-exp scalar $\text{LSE}_s = m_s + \ln \ell_s$.
  2. **Stage 2 (Reduction):** A small combine kernel merges the $S$ normalized partial outputs via exact log-sum-exp rescaling:
     $$O = \frac{\sum_s e^{\text{LSE}_s - m^*} O_s}{\sum_s e^{\text{LSE}_s - m^*}}, \qquad m^* = \max_s \text{LSE}_s$$
- **GQA Head-Packing Trick:** When a model has GQA ratio $g = H_q / H_{kv} = 8$ (e.g., 64 Q heads sharing 8 KV heads), packing all 8 query heads into one Tensor/Matrix Core tile loads each KV page **once** instead of 8 times, multiplying decode arithmetic intensity by $g$ (`1 → 8 FLOP/byte` in BF16)!

### FlashInfer (`arXiv:2501.01005v2`): Composable KV Formats & Balanced Scheduling

In real serving batches, sequence lengths are wildly skewed (one user has a 64k coding repo prompt while 15 users have 500 tokens). Static splits leave one SM/CU grinding on the 64k sequence while all others finish immediately (**tail straggler**).
**FlashInfer** solves this with three mechanisms [KRN-FLASHINFER-PAPER]:
1. **Block-Sparse Row (BSR) Unified Representation (Fig. 2–3, p. 4):** Represents contiguous ragged prefill, PagedAttention blocks, and RadixAttention shared prefixes under one block-sparse template (allowing shared prefixes to be computed via high-intensity GEMM-like tiles separately from unique suffixes!).
2. **Load-Balanced Inspector-Executor Scheduler (Alg. 1 & Fig. 6, p. 7):** On the CPU (`plan()`), FlashInfer estimates exact KV work per request, dynamically splits long sequences across CTAs and merges short ones so every SM gets nearly equal work, then writes the plan into a fixed GPU buffer consumed by CUDA-Graph-captured `run()` kernels (Listing 1, p. 8).
3. **Verified Serving Impact (Fig. 7, p. 8):** Integrating FlashInfer v0.2 into SGLang v0.3.4 on H100 reduced median ITL across the four plotted Fig. 7 settings by **26.7–50.3%** (paper headline across broader workloads: **29–69%**; e.g., Llama 3.1 70B on 4×H100 ShareGPT: `48.3 ms → 24.0 ms` ITL; Llama 3.1 8B Variable: `13.5 ms → 9.1 ms` ITL).

### ScaleShift (`arXiv:2612.20134v1`): Hardware-Aligned NVFP4 KV Decode on Blackwell

Moving KV caches from FP8 to **NVFP4** (E2M1 data + E4M3 16-element block scales, `4.5 bits/element`) halves ideal tile HBM transfer time (to `564 cycles` on B200), exposing compute stalls in standard register-dequantizing kernels such as `trtllm-gen` NVFP4 (`66%` bandwidth utilization, `12%` Tensor Core utilization, `168/232` dequant instructions spent on dataflow overhead, and `36.6%` of softmax time spent on cross-warp running-max reductions) [SS29-PAPER-HTML]:
- **Raw E2M1 `tcgen05` MMAs + Scale-Shifting:** ScaleShift feeds E2M1 `K` directly into `tcgen05.mma.kind::f8f6f4` (post-multiplying partials by E4M3 `s_K`) and stores pre-transposed `V^T` in 16-token slabs so `P × V` runs directly on `tcgen05.mma.kind::mxf8f6f4.block_scale` after folding `s_V` into E5M2 probabilities `P` (raising power-of-two range scale `s_P = 2^r` only when a tile would overflow).
- **Fixed-Max Out-of-Order Softmax:** Fixes the softmax maximum once over the sink tile (`0`) and recent tiles, removing running-max reductions across middle tiles. On B200 (`7.67 TB/s`, locked `1,965 MHz`, `vLLM 0.31.0`, no speculation), the paper reports an ablation progression of `1.00× → 0.83× → 1.27× → 1.42×` (up to `1.50×`, lifting Tensor Core utilization `12% → 57%` and HBM bandwidth `66% → 93%`), while large-head/large-group shapes such as `(D=256, G=16)` narrow to `1.22–1.26×` (Table 3).
- **Full breakdown & B300 speculative verification plan:** See the [ScaleShift paper decomposition (arXiv:2612.20134v1)](../reports/scaleshift-paper-2612.20134.md) and the six-phase vLLM `v0.36.0` B300 (`sm_103a`) fused causal verifier plan in [ScaleShift on NVIDIA B300 with speculative decoding](../reports/scaleshift-b300-speculative-decoding.md).

---

## 3. Multi-Head Latent Attention (MLA) Kernels: Matrix Absorption vs Materialization

Standard MHA/GQA caches full $K$ and $V$ vectors. **DeepSeek-V2 / V3 / V4, Kimi K3/K3.1, GLM 5.3, and Mistral Small 4** use **MLA** (`arXiv:2405.04434v5`, §2.1, pp. 7–9), compressing keys and values jointly into one low-rank latent vector $c_t^{KV} \in \mathbb{R}^{d_c}$ plus a decoupled RoPE key $k_t^R \in \mathbb{R}^{d_h^R}$ [ACA-ARCH-MLA]:

| Phase | Optimal Kernel Formulation | Why? |
| --- | --- | --- |
| **Prefill (Compute-bound)** | **Materialized $K, V$** (`k^C = W^{UK} c^{KV}`, `v^C = W^{UV} c^{KV}`), then standard FlashAttention | Absorbing `W^{UK}` during prefill inflates FLOPs quadratically with $d_c = 512$ instead of $d_h = 128$; materializing $K, V$ per chunk keeps standard `d=128/192` FA3/FA4/AITER efficiency |
| **Decode (HBM-bound)** | **Matrix-Absorbed MLA (`FlashMLA`, `FLASHINFER_MLA`, `CUTLASS_MLA`, `ROCM_AITER_MLA`)** | Never materializes $K$ or $V$! Absorbs $W^{UK}$ into $q_t^C$ (`q' = (q^C)^T W^{UK}`), computes scores directly against the cached vector $[c_j^{KV}; k_j^R]$ (`dim = 512 + 64 = 576`), aggregates in the 512-dim latent space, then multiplies by $W^{UV}$ after attention! Reads **98.2% (`56.9×`) fewer KV elements per layer** than 128-head MHA (`576` vs `2 × 128 × 128 = 32,768`, equivalent to GQA-2.25, Table 1 p. 9; and **93.3% less total KV cache** than DeepSeek 67B across whole models, Fig. 1b p. 1) [ACA-ARCH-MLA] |

> **Kernel shape trap (observed in atlas models):** Absorbed MLA uses **asymmetric `QK` vs `V` head dimensions** (`d_QK = 576`, `d_V = 512`, or `d_QK = 320`, `d_V = 256` on Mistral Small 4). Standard FlashAttention kernels assume `d_QK == d_V <= 256`; specialized MLA kernels (`FlashMLA`, `FLASHINFER_MLA`, `ROCM_AITER_MLA`, `TRITON_MLA`) must handle `576/512` or `320/256` without silently failing or padding away the gain [mistral-small-4-VLLM-FI-MLA] [KRN-VLLM-CUDA-DISPATCH] [KRN-VLLM-ROCM-DISPATCH].

---

## 4. Hardware-Aligned Sparse Attention Kernels (NSA, DSA & QSA)

Why did early token-level sparse attention fail to beat dense FlashAttention on GPUs? Because gathering scattered single tokens destroys **128-byte coalescing** and **Tensor Core `16×16` / `64×64` tile utilization**.

**Native Sparse Attention (`arXiv:2502.11089v2`)** demonstrates the hardware-aligned kernel pattern now echoed across DeepSeek V4.1 DSA, Kimi K3.1 Pro DSA, GLM 5.3 sparse MLA, and Qwen 3.8/4 QSA [KRN-NSA-PAPER]:
1. **Three parallel branches:** Coarse compressed blocks (summary), fine-grained top-$k$ selected blocks, and local sliding window — gated per head (Fig. 2, p. 3).
2. **GQA-Group Query Loading (Fig. 3, p. 9):** Rather than looping over heads independently, the **Triton** kernel loads **all $h$ query heads sharing one KV group together into SRAM** (sharing the same selected KV block indices across the GQA group!), multiplying arithmetic intensity by the group ratio and allowing continuous coalesced block loads of size `l' = 64` tokens.
3. **Analytical Decode Memory Reduction (Table 4, p. 14):** At 64k context (`65,536` tokens), NSA loads only **`5,632` equivalent KV tokens** per decode step — an analytical **11.6× reduction in memory access volume** (`4×` at 8k, `6.4×` at 16k, `9.1×` at 32k), which models expected decode speedup under bandwidth-bound decoding.

---

## Primary Sources

- `[ATTF-FLASHATTENTION]` FlashAttention (`arXiv:2205.14135v2`, online softmax & tiling).
- `[KRN-FA3-PAPER]` FlashAttention-3 (`arXiv:2407.08608v2`, Table 2 p. 11, Table 3 p. 12).
- `[ATTF-FA4-PAPER]` / `[FP8A-FA4-SM100]` FlashAttention-4 (`arXiv:2603.05451v1`, §2.2 p. 4, Table 1 pp. 5–6, Table 2 p. 8, §4 Table 4 p. 14) & upstream `flash_fwd_sm100.py` SM103 `exp2` default.
- `[KRN-FLASHINFER-PAPER]` FlashInfer (`arXiv:2501.01005v2`, Figs. 2–3 p. 4, Alg. 1 p. 7, Fig. 7 p. 8).
- `[ACA-ARCH-MLA]` DeepSeek-V2 (`arXiv:2405.04434v5`, §2.1 pp. 7–9, Table 1 p. 9).
- `[KRN-NSA-PAPER]` Native Sparse Attention (`arXiv:2502.11089v2`, Fig. 2 p. 3, Fig. 3 p. 9, Table 4 p. 14).
- `[KRN-VLLM-CUDA-DISPATCH]` / `[KRN-VLLM-ROCM-DISPATCH]` vLLM v0.35.0 CUDA & ROCm attention backend priority logic.
- `[SS29-PAPER-HTML]` ScaleShift (`arXiv:2612.20134v1`, hardware-aligned NVFP4 KV decode on Blackwell B200; see [paper decomposition](../reports/scaleshift-paper-2612.20134.md)).
