# Paper Decomposition: ScaleShift (`arXiv:2612.20134v1`)

**Structured section-by-section breakdown · 29 December 2026 · Source-verified against HTML/PDF `arXiv:2612.20134v1` (`[SS29-PAPER-ABS]`, `[SS29-PAPER-HTML]`, `[SS29-PAPER-PDF]`) and `bosungan/ScaleShift@7bae98d8` (`[SS29-SS-README]`, `[SS29-SS-CSRC-README]`).**

- **Title:** *ScaleShift: Shifting Block Scales to Accelerate Decode Attention on NVFP4 KV Caches*
- **Authors:** Bosung An, Donghwee Son, Jae-Joon Kim (published `2026-12-12T17:23:43Z`; 15 pages, 12 figures, 4 tables; MIT code at `bosungan/ScaleShift@7bae98d8`)
- **Hardware scope of all paper measurements:** **One NVIDIA B200** (`7.67 TB/s` stated peak memory bandwidth, SM clock locked at `1,965 MHz`, `vLLM 0.31.0`, `CUDA 13.0`, **no speculative decoding**). No B300 measurements appear in the paper.
- **Companion B300 extension plan:** See [ScaleShift on NVIDIA B300 with speculative decoding](scaleshift-b300-speculative-decoding.md) for the six-phase vLLM `v0.36.0` port, fused multi-token verifier, mandatory KServe framing, and [six-test CPU reference](../spec-runtime/tests/check_scaleshift_verify.py).

---

## Abstract & Core Thesis

On datacenter Blackwell GPUs, serving engines (vLLM, SGLang, TensorRT-LLM) adopt 4-bit **NVFP4** KV caches via `trtllm-gen` to shrink HBM footprint and traffic. ScaleShift demonstrates that with 4-bit KV caches on B200, decode attention is **no longer memory-bandwidth-bound** — faster KV reads expose two SM-side bottlenecks:
1. **Register-mediated dequantization dataflow** (moving every K and V from SMEM → registers → TMEM before Tensor Cores).
2. **Running-maximum online softmax** (cross-warp reductions, SMEM atomic maxes, barriers, and per-tile rescaling of `O` and `ℓ`).

ScaleShift restructures decode attention without changing the stored NVFP4 values or token-wise quantization:
- **Move the Scale, Not the Data:** Feeds raw E2M1 `K` and transposed `V^T` directly into mixed-precision `tcgen05` MMAs, post-scaling `QK^T` partials with `s_K` and pre-scaling E5M2 probabilities with `s_V`.
- **Move the Scale, Not the Max:** Fixes softmax maximum `m` once from sink + recent tiles and prevents E5M2 overflow via a per-warp power-of-two scale `s_P = 2^r` restored by the block-scaled `PV` MMA.

Headline B200 results reported by the authors: up to **1.50×** decode attention speedup over `trtllm-gen` NVFP4 (up to **93%** peak memory bandwidth), up to **1.23×** vLLM decoding step speedup, and **1.15×** end-to-end AIME25 output throughput, with accuracy comparable to `trtllm-gen` NVFP4.

---

## Section 1 · Introduction

- Long-context reasoning (CoT) and agentic workloads push open models to 128K–1M tokens, making decode attention's full-cache HBM reads a primary serving bottleneck.
- HBM bandwidth grew from `2.0 TB/s` (80 GB A100) to `7.7 TB/s` (`7.67 TB/s` measured peak, 180 GB B200), while KV precision dropped from BF16 → FP8 → 4-bit NVFP4.
- **Empirical anomaly (Figure 1):** At batch 16, 256K context (`32 Q / 8 KV / D = 128`), TurboMind (A100/H100) and `trtllm-gen` (B200) saturate HBM bandwidth for 16-bit, 8-bit and (on A100/H100) 4-bit caches — **except `trtllm-gen` NVFP4 on B200**, where bandwidth utilization collapses (`61–66%`), preventing traffic reduction from translating into proportional speedups.

---

## Section 2 · Background

### 2.1 NVFP4 KV Caches
- NVFP4 stores **E2M1** codes under two scale levels: one **E4M3** block scale per 16 elements plus one **FP32** per-tensor scale.
- Autoregressive decoding appends one token at a time, so serving engines quantize `K` and `V` **token-wise along channels** in 16-element blocks (**Figure 2a**).

### 2.2 Blackwell Tensor Cores (`tcgen05.mma` & TMEM)
- Fifth-generation datacenter Blackwell Tensor Cores (`B200` / `B300`, `tcgen05.mma`) support mixed-precision FP8/FP6/FP4 MMAs keeping operands out of registers:
  - `kind::f8f6f4`: mixed-precision FP8 × FP4 without hardware block scales.
  - `kind::mxf8f6f4`: mixed-precision with one **UE8M0** power-of-two scale per 32 elements along the reduction axis.
  - `kind::mxf4nvf4`: applies NVFP4 E4M3 scales per 16 elements, **only** when both operands are E2M1 quantized along the reduction axis.
- **TMEM:** On-chip Tensor Memory (`128 lanes × 512 cols × 32b = 256 KiB/SM`) holds MMA accumulators (`A` from TMEM or SMEM; `B` from SMEM only).

### 2.3 Classification of NVFP4 Attention Schemes (Table 1 & Figure 2b)
**The serving-engine MMA constraint (Figure 2b):** Hardware block-scaled MMA requires block quantization along its contraction axis. Token-wise NVFP4 KV caches align with `K`'s contraction axis (head dimension) in `QK^T`, **but are orthogonal to `V`'s contraction axis (sequence tokens) in `PV`**.

| Attention scheme (Table 1) | Decode | 4-bit K·V cache | Token-wise quant | No per-element KV dequant | Tradeoff / limitation |
| --- | :---: | :---: | :---: | :---: | --- |
| `Q4·KV4·P4` prefill (SageAttention3, Attn-QAT) | ✗ | – | – | – | Requires whole-sequence `V` channel-wise quantization; no KV cache |
| `Q4·KV4·P4` decode (BitDecoding, ScaleSearchAttention) | ✓ | ✓ | ✗ | ✓ | Needs co-designed channel-wise `V` cache; plain all-4-bit loses accuracy without rotation/mixed precision |
| `QK4·PV8` (MpFA) | ✓ | ✗ | ✓ | ✓ | Stores `V` in FP8, raising HBM bytes read every decode step |
| `Q8·KV4·P8` (`trtllm-gen`, MiniMax Sparse Attention) | ✓ | ✓ | ✓ | ✗ | Compatible token-wise 4-bit KV, but dequantizes every K and V to FP8 before MMA |
| **ScaleShift (`Q8·KV4·P8`)** | **✓** | **✓** | **✓** | **✓** | Retains identical token-wise 4-bit NVFP4 values/scales while removing per-element KV dequantization |

---

## Section 3 · Motivation: Profiling `trtllm-gen` NVFP4 on B200

### 3.1 Kernel Structure (Figure 3)
`trtllm-gen` streams 128-token KV tiles using FlashAttention online softmax (`S = Q K^T / sqrt(d)`):

$$
m' = \max\!\big(m,\, \mathrm{rowmax}(S)\big), \quad
P = e^{S - m'}, \quad
\ell' = e^{m - m'}\ell + \mathrm{rowsum}(P), \quad
O' = e^{m - m'}O + PV
$$

- **16 warps, 7 warp-specialized roles (Figure 3):** scheduler (1), page-table (1), TMA (1), MMA (1 — issuing transposed `K Q^T` and `V^T P^T`), **dequantization warpgroup**, **1 softmax warpgroup**, and **correction warpgroup**.
- By contrast, `trtllm-gen` BF16 and FP8 drop dequantization (reading K/V straight from SMEM) and assign **two alternating softmax warpgroups**.

### 3.2 Memory Time vs SM Busy Time (Figure 4)
- In the Figure 1 setting (`B = 16`, `256K`, `128` concurrent CTAs sharing `7.67 TB/s`), ideal memory time per 128-token tile for BF16 and FP8 exceeds every warp role's busy time (achieving 93–99% peak bandwidth).
- Under **NVFP4**, ideal memory time per tile drops to **564 cycles** — **shorter than both the dequantization warpgroup and the single softmax warpgroup** (which must complete every tile inside 1 memory period instead of 2 alternating periods).

### 3.3 Two Root-Cause Observations (Figure 5)
1. **Observation 1 — Dequantization cost is dataflow, not arithmetic (Figure 5a):**
   - `trtllm-gen` already uses one fused instruction per 4 elements (`0.25` arithmetic instructions/element, converting 4 E2M1 × E4M3 → E4M3).
   - Out of **232 instructions** issued per tile by a dequantization warp, only **64 (27.6%)** perform arithmetic; the remaining **168 (72.4%)** move data across SMEM → registers → TMEM and compute SMEM/TMEM addresses.
2. **Observation 2 — Softmax cost is its running maximum (Figure 5b):**
   - `QK^T` distributes each row's 128 scores across 128 TMEM lanes (4 warps × 32 lanes). Finding the row max requires intra-warp shuffles → SMEM atomic max → 4-warp barrier before `exp2`.
   - Those max-reduction and synchronization stalls consume **36.6% of softmax's busy time**, versus only **7.9% for exponentiation**. In addition, `trtllm-gen` rescales `ℓ` and synchronizes with the correction warpgroup on every tile even when `m` is unchanged.

---

## Section 4 · ScaleShift Design & Implementation

### 4.1 Overview (Figure 6a)
ScaleShift executes inside the same `Q8·KV4·P8` token-wise NVFP4 contract via two restructured mechanisms:
- **Design 1 (Move the Scale, Not the Data):** Raw E2M1 `K` and transposed `V^T` enter mixed-precision MMAs straight from SMEM; block scales `s_K` apply to per-block `QK^T` partials (Stage 1) and `s_V` folds into E5M2 probability flavors before `PV` (Stage 3).
- **Design 2 (Move the Scale, Not the Max):** Fixes `m` once per item from sink + recent tiles and dynamically raises power-of-two `s_P = 2^r` (Stage 2) when E5M2 flavors would overflow, restored via the `PV` MMA's UE8M0 block scale.

### 4.2 Algebraic Equivalence & MMA Layout (Figure 6b–c)
For each 16-element quantization block $b$, with diagonal block-scale matrices $D_{K,b} = \operatorname{diag}(s_K[b])$ and $D_{V,b} = \operatorname{diag}(s_V[b])$:

$$
S_b = Q_b (D_{K,b} K_b)^{\top} = (Q_b K_b^{\top}) D_{K,b}, \qquad
O_b = P (D_{V,b} V_b) = (P D_{V,b}) V_b
$$

Summing $S_b$ across all $d/16$ blocks recovers $S$ without ever materializing FP8 $K$ or $V$:
- **QK post-scaling (Figure 6b):** Because E2M1 `kind::f8f6f4` MMA has reduction width `K = 32` (spanning 2 quantization blocks), ScaleShift duplicates `Q` along MMA `N` as `[Q_even | 0]` and `[0 | Q_odd]` (`N = 16` for 8-row group tiles, `N = 32` for 16-row tiles) so one MMA writes the two 16-dim blocks' FP32 partials to separate TMEM columns. Softmax warps read partials from TMEM, convert per-token E4M3 `s_K` to FP32, and accumulate `S` via FMAs.
- **PV pre-scaling (Figure 6c):** For each 128-dim chunk (`8` blocks of 16 dims), softmax multiplies `P / s_P` by each block's `s_V[b]` in FP16 and rounds once to **E5M2** (wide dynamic range for `P * s_V`), forming **8 flavors** concatenated along MMA `N`. `kind::mxf8f6f4.block_scale` multiplies transposed E2M1 `V^T` (`SFA = 1.0`, `M = 128`, run twice for `D = 256`) by the flavors (`SFB = s_P = 2^r` in UE8M0). Only the block-diagonal `(dim block b, flavor b)` columns hold `O_b`.
- **Compute vs warp-budget tradeoff:** Tensor Core work rises **2× for QK** and **8× for PV** (lifting Tensor Core utilization from **12% → 57%**, well within idle decode compute). Eliminating dequantization and correction shrinks the CTA from **16 → 12 warps** and frees a warpgroup so **two softmax warpgroups ping-pong alternating tiles** (**Figure 7**).

### 4.3 Fixed Maximum & P-Range Scaling (Figure 8)
- **Fixed max `m`:** Computed once per work item on the initial sink tile (`0`) and most recent tile in one warpgroup exchange (no extra KV reads). Under split-KV, split 0 computes `m` and shares it so all splits merge FP32 partial `O` and `ℓ` by plain addition without rescaling.
- **P-range scaling `s_P = 2^r` (Figure 8b):** Granularity is 32 tokens per query head — matching both `kind::mxf8f6f4` block scaling and one softmax warp's 32 TMEM lanes. Each warp holds `r` (`0 <= r <= 64`, per `p_range.cuh`) in registers per query head. On each tile, threads compute `P / 2^r` and warp-vote whether any `log2(P / 2^r)` exceeds E5M2 headroom after folding `s_V <= 448/6 ≈ 74.67` (`kLog2Sat ≈ 9.585`). On overflow, `r` increases so `max(P / 2^r) <= 1` (each raise shifts range upward by **at least `2^10`**), `ℓ` shifts by `2^-d`, and `s_P = 2^r` is written to TMEM as `SFB` (zero rounding error from power-of-two scaling).
- **Comparison with FlashDecoding++ and VFA:** Unlike FlashDecoding++ (static calibrated max + softmax recomputation on exceed) or VFA (precomputed global estimate), ScaleShift keeps `m` fixed and adapts the FP8 exponent window dynamically via hardware block scaling without recomputing earlier tiles.

### 4.4 Warp Schedule, Prologue/Epilogue & Specializations (Figure 7)
- **12 warps / CTA:** Warps 0–3 (`Softmax WG0`), Warps 4–7 (`Softmax WG1`), Warp 8 (`MMA issuer`), Warp 9 (`Page feeder`), Warp 10 (`Sequencer` / CLC work stealing), Warp 11 (`TMA producer`).
- **TMA skew (Figure 7):** TMA loads `K_i` and scales `s_i` two tiles ahead of `V_{i-2}` because `V` is consumed only after softmax builds flavors.
- **36 compiled specializations (`setup.py` / `csrc/README.md`):** Query-group tile `{8, 16}` × head dim `{128, 256}` × page `{16, 32, 64}` × schedule `{Persistent (CLC), MultiCtasKv (global memory), MultiCtasKvCga (DSMEM cluster)}`. TMEM usage: `Q8H128 = 388`, `Q8H256 = 420`, `Q16H128 = 452`, **`Q16H256 = 484 / 512` columns** (4 QK pieces).

---

## Section 5 · Experiments (B200 Only)

### 5.1 Setup
- **Hardware:** 1× NVIDIA B200 (`7.67 TB/s` peak bandwidth, SM clock locked at `1,965 MHz`). Baseline: `trtllm-gen` NVFP4 (with `trtllm-gen` FP8 and BF16 references), identical FlashInfer split-KV heuristic.
- **Models:** `Qwen3-8B` (BF16 dense), `Qwen3-30B-A3B-FP8` (FP8 MoE), and `DeepSeek-R1-Distill-Llama-8B` (labeled `Llama-3.1-8B` in Table 2 / README, identified in §5.1 & `eval/README.md` as the R1-distilled thinking checkpoint).
- **vLLM integration:** Plugin attention backend (`vLLM 0.31.0`, CUDA graphs enabled) storing transposed `V^T` in-page (`write_kv(inpage=True)`) and dequantizing prefill rows to FP8 (`gather`) for `trtllm-gen` FP8 context attention.

### 5.2 Kernel-Level Performance, Bandwidth & Shape Scaling (Figures 9–10, Table 3)
- **Figure 9 (32Q / 8KV / D=128 / P=32, no `s_P` raises):** ScaleShift beats or matches `trtllm-gen` NVFP4 across every cell — **`1.33×` overall geomean**, **`1.38×` geomean / up to `1.50×`** in the shaded KV-exceeds-8B-weights regime, and `1.27×` outside (`1.07–1.15×` at `B = 1`, `<= 32K` where per-item fixed costs dominate).
- **Figure 10 (256K context, B = 1..64):** For `B > 1`, `trtllm-gen` BF16/FP8 reach **93–99%** of `7.67 TB/s`, `trtllm-gen` NVFP4 stalls at **61–66%**, and **ScaleShift reaches 87–93%** (at `B = 16`: `66% → 93%`, matching its `1.42×` kernel speedup).
- **Table 3 (`B = 32`, `Hkv = 8`, `P = 32`) — Multi-shape scaling:**

| Head dim `D` | Query group `G` | 8K speedup | 32K speedup | 128K speedup | Bottleneck observation |
| ---: | ---: | ---: | ---: | ---: | --- |
| 128 | 8 | 1.31× | 1.35× | 1.35× | Softmax keeps pace with KV loads |
| 128 | 16 | 1.34× | 1.46× | 1.47× | Softmax keeps pace (`2×` scale muls) |
| 256 | 8 | 1.35× | 1.39× | 1.39× | Softmax keeps pace (`2×` scale muls, `2×` KV loads) |
| **256** | **16** | **1.22×** | **1.26×** | **1.25×** | **Quadrupled (`4×`) softmax scale muls vs `2×` KV loads → softmax limits speedup** |

### 5.3 End-to-End Accuracy, Decode Latency & Throughput (Table 2, Figure 11)
- **Reasoning protocol:** NeMo-Skills prompts/graders, thinking enabled, up to 32,768 output tokens, `T = 0.6`, `top-p = 0.95` (`top-k = 20` on Qwen3), pass@1 averaged over 50 runs (AIME25) / 10 runs (MATH-500, GPQA-D, LCB v5).
- **RULER protocol:** 13 tasks × 100 prompts per length (4K–64K), greedy, thinking off, YaRN ×2 at 64K for Qwen3 models.

**Table 2 (Complete Publisher Accuracy Results on B200):**

| Model | Kernel | MATH-500 | AIME25 | GPQA-D | LCB v5 | Reasoning Avg | RULER 4K | 8K | 16K | 32K | 64K | RULER Avg |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Qwen3-8B | `trtllm-gen` BF16 | 95.96±0.16 | 67.60±0.59 | 60.86±0.60 | 58.49±0.45 | 70.73 | 95.65 | 94.86 | 93.80 | 92.38 | 85.32 | 92.40 |
| | `trtllm-gen` FP8 | 96.18±0.16 | 66.07±0.72 | 60.30±0.76 | 58.49±0.76 | 70.26 | 95.25 | 94.49 | 93.78 | 92.53 | 82.84 | 91.78 |
| | `trtllm-gen` NVFP4 | 95.76±0.16 | 64.20±0.80 | 56.87±0.57 | 55.90±0.78 | 68.18 | 94.97 | 94.09 | 92.76 | 89.00 | 79.99 | 90.16 |
| | **ScaleShift NVFP4** | **95.62±0.15** | **64.80±0.80** | **58.59±0.64** | **56.33±0.52** | **68.83** | **94.76** | **94.86** | **92.27** | **89.14** | **80.37** | **90.28** |
| Llama-3.1-8B *(R1-Distill)* | `trtllm-gen` BF16 | 80.98±0.65 | 35.07±0.71 | 48.74±0.79 | 39.16±0.65 | 50.99 | 93.25 | 87.28 | 80.78 | 71.39 | 62.63 | 79.07 |
| | `trtllm-gen` FP8 | 80.70±0.33 | 34.73±0.62 | 48.48±0.86 | 39.22±0.46 | 50.78 | 93.00 | 86.97 | 80.08 | 69.91 | 62.11 | 78.41 |
| | `trtllm-gen` NVFP4 | 81.06±0.39 | 32.53±0.73 | 46.67±0.95 | 36.39±0.36 | 49.16 | 92.13 | 85.20 | 75.70 | 65.57 | 57.94 | 75.31 |
| | **ScaleShift NVFP4** | **81.34±0.40** | **33.00±0.85** | **46.36±0.69** | **36.63±0.73** | **49.33** | **91.75** | **85.44** | **76.45** | **65.98** | **57.27** | **75.38** |
| Qwen3-30B-A3B-FP8 | `trtllm-gen` BF16 | 96.46±0.15 | 71.87±0.56 | 60.86±0.55 | 64.58±0.86 | 73.44 | 95.08 | 95.18 | 92.83 | 90.25 | 86.69 | 92.01 |
| | `trtllm-gen` FP8 | 96.78±0.09 | 71.20±0.59 | 61.67±0.32 | 63.67±0.56 | 73.33 | 95.13 | 94.75 | 92.94 | 89.56 | 84.82 | 91.44 |
| | `trtllm-gen` NVFP4 | 96.48±0.13 | 65.47±0.63 | 59.90±0.78 | 58.07±0.43 | 69.98 | 94.37 | 93.53 | 90.91 | 81.62 | 73.24 | 86.73 |
| | **ScaleShift NVFP4** | **96.16±0.17** | **67.13±0.74** | **60.96±0.53** | **58.92±0.95** | **70.79** | **94.12** | **93.65** | **91.37** | **82.87** | **74.23** | **87.25** |

- **Decode latency (Figure 11a, Qwen3-8B, 64K cached input / 1K output):** `1.02×` (B=1), `1.10×` (B=4), **`1.23×` (B=16)**, **`1.20×` (B=32)** vs `trtllm-gen` NVFP4 (BF16 OOMs at B=32; FP8 = `0.84×`). At `B = 16`, decode attention accounts for **65%** of step time under `trtllm-gen`; a `1.42×` attention speedup caps total step speedup at `1 / (0.35 + 0.65 / 1.42) = 1.24×`, closely matching the measured `1.23×`.
- **End-to-end throughput (Figure 11b, Qwen3-8B, 480 AIME25 requests = 30 × 16):** `3,327` (BF16, `0.45×`), `6,014` (FP8, `0.81×`), `7,407` (`trtllm-gen` NVFP4, `1.00×`), **`8,508` output tok/s (ScaleShift, `1.15×`)**. Going FP8 → NVFP4 adds `1.23×` largely from higher batch capacity; ScaleShift adds `1.15×` on top via shorter decode steps.

### 5.4 Ablation Study (Figure 12 & Table 4)
- **Component ablation (Figure 12a, B=16, 256K):**
  1. `trtllm-gen` NVFP4 baseline: **`1.00×`** (66% peak BW, 12% Tensor Core utilization).
  2. `+ QK post-scaling & PV pre-scaling` only: **regresses to `0.83×`** (adds scale multiplies onto an already-saturated single softmax warpgroup).
  3. `+ 2nd softmax warpgroup` (repurposing freed dequant warps): **`1.27×`**.
  4. `+ P-range scaling` (removing running-max reduction/rescaling): **`1.42×`** (93% peak BW, **57% Tensor Core utilization** in Figure 12b).
- **Table 4 — `s_P` raise frequency & runtime overhead (Qwen3-8B, B=16 in vLLM):**

| RULER Task | Items raising `s_P` (4K) | (16K) | (64K) | Time added (4K) | (16K) | (64K) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Multi-key 2 | 0.92% | 1.22% | 2.38% | 0.22% | 0.06% | 0.11% |
| Multi-key 3 | 0.90% | 1.33% | 1.81% | 0.75% | 0.18% | 0.26% |
| QA 1 | 0.28% | 0.36% | 0.96% | 0.16% | 0.09% | 0.04% |
| QA 2 | 0.17% | 0.43% | 0.87% | 0.01% | 0.02% | 0.01% |

---

## Section 6 · Limitations & Section 7 · Conclusion (Plus AI Disclosure)

- **Section 6 (MLA / large query-group scaling):** Softmax scale-multiplication work grows linearly with query-group size `G`. Impact is minimal for `G <= 8`, visible at `(D = 256, G = 16)` (Table 3), and **severe for absorbed MLA** (DeepSeek-V2/V3/V4, GLM-5.3, Kimi-K3), where all query heads share one latent KV head. ScaleShift does not support MLA and expects limited speedup under the current design without a group-independent scaling scheme.
- **AI Usage Disclosure:** The authors disclose using Claude Code under author direction for writing, literature search, figure refinement, experiment assistance, and code implementation/debugging; all reported numbers are measured on B200 and validated against reference outputs.

---

## Critical Atlas Synthesis: Direct Implications for B300 & Speculative Decoding

1. **Table 3 (`D = 256, G = 16`) warns directly about Qwen3.8-27B fused verification (`Q16H256`):** Even for single-token decode on B200, doubling both `D = 256` and tile height `R = 16` dropped ScaleShift's speedup from `1.39×` (`Q8H256`) to `1.25×` (`Q16H256`) due to quadrupled softmax scale work and `484 / 512` TMEM columns (`[SS29-SS-CSRC-README]`). On **B300 (`sm_103a`)**, doubled `MUFU.EX2` throughput (`32` vs `16` ops/clk/SM, `[SS29-NV-SOFTMAX-B300]`) helps the `7.9%` exponential slice, **not** FP32 FMA scale multiplies — so `Q16H256` whole-position (`12/16` active) vs flattened (`16/16` active) packing on Qwen3.8-27B must be profiled empirically on B300 rather than extrapolated from `D = 128` speedups.
2. **Table 2 exposes NVFP4 KV quality loss vs BF16/FP8:** While ScaleShift matches or slightly edges `trtllm-gen` NVFP4 across all three models, **both NVFP4 kernels drop materially below FP8/BF16** on hard reasoning and 64K retrieval (e.g., `Qwen3-30B-A3B-FP8`: AIME25 `71.87` BF16 / `71.20` FP8 → `65.47` trtllm-gen NVFP4 / `67.13` ScaleShift; RULER 64K `86.69` BF16 / `84.82` FP8 → `73.24` / `74.23`). Any B300 deployment decision must therefore keep Run F (FP8/BF16 KV) as an independent quality gate alongside Run A (`trtllm-gen` NVFP4).
3. **Zero speculative decoding or KServe evidence in paper:** Every speculative verification mechanism, hybrid GDN rollback rule, and KServe deployment threshold in [scaleshift-b300-speculative-decoding.md](scaleshift-b300-speculative-decoding.md) is an unmeasured B300 engineering extension beyond `arXiv:2612.20134v1`.
