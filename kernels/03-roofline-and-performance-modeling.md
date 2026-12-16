# 03 · Roofline, Ridge Points & LLM Performance Modeling (B300 vs MI355X)

**Stack Layer:** Layer 1–2 Bridge (Analytical Performance Modeling) · **Related:** [01 · Hardware Execution](01-hardware-execution-models.md) · [02 · Memory Hierarchy](02-memory-hierarchy-and-data-movement.md) · [07 · GEMM Kernels](07-gemm-and-quantized-gemm-kernels.md) · [14 · Profiling](14-profiling-and-bottleneck-triage.md)

Before changing a kernel, precision format, or parallelism layout, establish **which physical bottleneck actually bounds the operator**. Optimizing compute inside a bandwidth-bound decode step saves zero microseconds; shrinking weights inside a compute-bound long prefill helps only if the lower precision also unlocks higher Tensor/Matrix Core throughput.

---

## 1. The Roofline Equation & Ridge Point

For any kernel performing $F$ floating-point operations while moving $B$ bytes across a memory interface (typically HBM3e) with peak bandwidth $BW_{\text{peak}}$ and peak compute throughput $C_{\text{peak}}$ [ACAD-ROOFLINE]:

$$I = \frac{F}{B}\;\;[\text{FLOP/byte}], \qquad P_{\text{attainable}} \le \min\!\left(C_{\text{peak}},\; BW_{\text{peak}} \times I\right)$$

The **ridge point** $I^*$ is the minimum arithmetic intensity required to saturate the compute units:

$$I^* = \frac{C_{\text{peak}}}{BW_{\text{peak}}}\;\;[\text{FLOP/byte}]$$

- If $I < I^*$: the kernel is **memory-bandwidth-bound** (time $\approx B / BW_{\text{eff}}$).
- If $I > I^*$: the kernel is **compute-bound** (time $\approx F / C_{\text{eff}}$).
- If *neither* $C_{\text{eff}}$ nor $BW_{\text{eff}}$ is near peak: the kernel is **latency-, launch-, occupancy-, or communication-bound** (covered in [06 · Launch Overhead](06-graphs-compilation-and-launch-overhead.md) and [14 · Profiling](14-profiling-and-bottleneck-triage.md)).

### Calculated HBM3e Ridge Points: NVIDIA B300 vs AMD MI355X

Using published **dense** chip/system specifications (per GPU, without 2:4 structured sparsity) and nominal **8 TB/s** HBM3e bandwidth (`8 × 10¹² bytes/s`) [FP8H-BWULTRA] [FP8H-HGX] [KRN-AMD-CDNA4-ARCH]:

| Precision (Dense Matrix) | Hardware Reference | Published Peak Dense Compute $C_{\text{peak}}$ | Peak HBM3e $BW_{\text{peak}}$ | Calculated Ridge Point $I^* = C_{\text{peak}} / BW_{\text{peak}}$ | Asymptotic Min Tokens $M^*$ ($K, N \gg M$) |
| --- | --- | --- | --- | --- | --- |
| **BF16 / FP16** | AMD MI355X (`gfx950`) | **2.5 PFLOPS** (`2.5 × 10¹⁵`) [KRN-AMD-CDNA4-ARCH] | 8.0 TB/s | **312.5 FLOP/byte** | $M^* \approx 313 \text{ tokens}$ (`2.0 B/weight`) |
| **BF16 / FP16** | NVIDIA B300 (`SM103`, HGX / Chip) | **2.25 PFLOPS** (HGX) / **2.5 PFLOPS** (chip) [FP8H-HGX] [FP8H-BWULTRA] | 8.0 TB/s | **281.3 – 312.5 FLOP/byte** | $M^* \approx 281\text{–}313 \text{ tokens}$ (`2.0 B/weight`) |
| **OCP FP8** | NVIDIA B300 (`SM103`, HGX / Chip) | **4.5 PFLOPS** (HGX) / **5.0 PFLOPS** (chip) [FP8H-HGX] [FP8H-BWULTRA] | 8.0 TB/s | **562.5 – 625.0 FLOP/byte** | $M^* \approx 281\text{–}313 \text{ tokens}$ (`1.0 B/weight`) |
| **OCP FP8** | AMD MI355X (`gfx950`) | **5.0 PFLOPS** [KRN-AMD-CDNA4-ARCH] | 8.0 TB/s | **625.0 FLOP/byte** | $M^* \approx 313 \text{ tokens}$ (`1.0 B/weight`) |
| **MXFP4 (`[1,32]`)** | AMD MI355X (`gfx950`) | **10.1 PFLOPS** [KRN-AMD-CDNA4-ARCH] | 8.0 TB/s | **1,262.5 FLOP/byte** | $M^* \approx 335 \text{ tokens}$ (`0.53125 B/weight`) |
| **NVFP4 (`[1,16]`)** | NVIDIA B300 (`SM103`, HGX / Chip) | **13.5 PFLOPS** (HGX: 1.5× B200) / **15.0 PFLOPS** (chip) [FP8H-BWULTRA] [FP8H-HGX] | 8.0 TB/s | **1,687.5 – 1,875.0 FLOP/byte** | $M^* \approx 475\text{–}527 \text{ tokens}$ (`0.5625 B/weight`) |

> **Derivation & Scope Check (Pass 2 verification):** For a linear layer $Y_{M \times N} = X_{M \times K} W^T_{N \times K}$ with weight storage $b_w$ bytes/element (including local scales: `2.0 B` BF16, `1.0 B` FP8, `0.5625 B` NVFP4 `4.5 bits/el`, `0.53125 B` MXFP4 `4.25 bits/el`), input activation bytes $b_a$, and output bytes $b_{\text{out}}$, exact HBM arithmetic intensity is:
> $$I(M) = \frac{2 M N K}{N K b_w + M K b_a + M N b_{\text{out}}}$$
> In the asymptotic weight-dominated limit ($K, N \gg M$), $I(M) \approx 2M / b_w \implies M^* \approx b_w I^* / 2$. Note that on narrow MoE projections (e.g., $K = 4096, N = 2048$ with BF16 outputs), activation/output traffic adds 20–45% extra HBM bytes near the ridge, pushing the real batch size required to saturate compute higher than this asymptotic lower bound!
>
> **A key architectural divergence between MI355X and B300:**
> - On **AMD MI355X** (`2.5 → 5.0 → 10.1 PF`), moving BF16 → FP8 → MXFP4 halves $b_w$ and doubles $C_{\text{peak}}$ at each step, so the asymptotic ridge stays near **$M^* \approx 313\text{–}335$ tokens** (`~3.76×` lower weight traffic in decode; `4.0×` compute ceiling in prefill).
> - On **NVIDIA B300 (Blackwell Ultra)**, dense FP4 scales **3× over dense FP8** (**6× over dense BF16**, `1.5×` over B200's 9–10 PF), raising the NVFP4 ridge batch size from `~281–313` up to **$M^* \approx 475\text{–}527$ tokens**! Thus B300 NVFP4 delivers **~3.56×** lower weight-read time in decode and up to **6×** higher theoretical compute ceiling in large prefill — *provided the actual kernel dispatches native W4A4 `tcgen05` MMA rather than W4A16 dequantization!*

---

## 2. Four Regimes of LLM Inference on the Same GPU

```mermaid
flowchart LR
  subgraph R1["Regime 1 · Launch / Host Bound<br/>(Batch 1–4, Small Models)"]
    A1["Kernel duration: 3–15 µs<br/>Host launch overhead: 5–15 µs<br/>Fix: CUDA/HIP Graphs, Fusion, Megakernels"]
  end
  subgraph R2["Regime 2 · HBM Bandwidth Bound<br/>(Decode M < ~280, Long-Context KV Read)"]
    A2["I ≈ 2M / b_w << I*<br/>Weights & KV cache reads dominate<br/>Fix: FP8/FP4, MLA/GQA, Split-KV, Speculative Decode"]
  end
  subgraph R3["Regime 3 · Compute Bound<br/>(Prefill, Large-Batch Decode M > ~300)"]
    A3["I >= I* (300–1260 FLOP/B)<br/>Tensor/Matrix Cores or SFU EXP2 dominate<br/>Fix: Native W4A4/FP8 MMA, FA4, Warp Spec, Persistent GEMM"]
  end
  subgraph R4["Regime 4 · Communication Bound<br/>(High TP / High EP / Disaggregated PD)"]
    A4["NVLink / xGMI AllReduce or RDMA All-to-All / KV Xfer<br/>Fix: Fewer TP ranks, AR+Norm fusion, DeepEP/TBO, NIXL"]
  end

  R1 --> R2 --> R3 --> R4
```

![B300 vs MI355X Roofline and LLM Operator Regimes](figures/roofline-b300-mi355x.svg)

### Why Speculative Decoding Works From a Roofline Perspective

During single-user decode ($M = 1$), a dense 70B FP8 model requires reading ~70 GB of weights per token (`~8.75 ms` ideal floor at 8 TB/s), giving $I \approx 2\text{ FLOP/byte}$ — utilizing **< 0.4%** of a B300 or MI355X's 5 PFLOPS FP8 compute!
When speculative decoding (MTP, EAGLE, DFlash, DSpark) verifies $k = 5$ draft tokens in a single target forward pass ($M = 6$):
- Weight bytes read stay **identical** (~70 GB, since all 6 tokens share the same loaded weight tiles).
- Arithmetic intensity jumps 6× (`2 → 12 FLOP/byte`), which is *still far below* the 625 FLOP/byte ridge point.
- Therefore, target verification of 6 tokens costs nearly the same wall-clock time as 1 token (plus modest KV/attention overhead), converting wasted Tensor Core idle cycles into free output tokens whenever average acceptance length $\tau > 1$!

### MoE Roofline Nuance: Per-Expert Effective Batch Size

In a Mixture-of-Experts model with $E$ routed experts and top-$k$ routing (e.g., 128 experts, top-8, or Nemotron 3 Ultra with 512 experts, top-22), an incoming batch of $M_{\text{batch}}$ tokens distributes unevenly across experts. The average tokens hitting any single expert is:

$$M_{\text{expert}} = \frac{M_{\text{batch}} \cdot k}{E}$$

- **Example:** With $E = 256$ experts, $k = 8$, and $M_{\text{batch}} = 64$ concurrent decoding users, the average expert receives only $M_{\text{expert}} = (64 \times 8) / 256 = 2\text{ tokens}$!
- Even though the **dense attention projections** see $M = 64$, every **routed expert GEMM** runs at $M \approx 2$ (deeply bandwidth-bound) and loads its weights for just 2 tokens. Reaching the compute ridge point ($M_{\text{expert}} \ge 300$) requires $M_{\text{batch}} \ge 9,600$ tokens (or Expert Parallelism + larger EP batching / prefill).

---

## 3. Little's Law: How Many Bytes Must Be In Flight to Saturate 8 TB/s?

Memory bandwidth cannot be saturated by a single thread issuing sequential reads. By **Little's Law**, the required concurrent bytes in flight (concurrency) to fully hide off-chip HBM latency $L_{\text{HBM}}$ is:

$$\text{Bytes in Flight} = BW_{\text{peak}} \times L_{\text{HBM}}$$

**Worked calculation (B300 / MI355X at 8 TB/s, illustrative $L_{\text{HBM}} \approx 500\text{ ns}$):**

$$\text{Bytes in Flight} = 8 \times 10^{12}\;\text{B/s} \times 500 \times 10^{-9}\;\text{s} = 4,000,000\;\text{bytes} \approx 3.81\;\text{MiB}$$

- On **MI355X (256 CUs)**, saturating 8 TB/s requires at least $4\text{ MB} / 256 = 15.625\text{ KB}$ (`15.26 KiB`) of outstanding memory requests **per CU simultaneously** (roughly 15–16 active wave64 128-bit vector loads of `1,024 B` each in flight per CU).
- This directly explains why **single-CTA / low-grid-size decode attention fails**: if a decode kernel launches only `batch=1 × kv_heads=8 = 8` blocks across 132+ SMs or 256 CUs, over 95% of the chip sits idle and cannot keep 4 MB of HBM reads in flight. **Split-KV (FlashDecoding)** splits the sequence length across multiple blocks specifically to satisfy Little's Law!

---

## 4. Internal On-Chip Roofline: SMEM/LDS & SFU Ceilings

Not every bottleneck is HBM vs Tensor Core. In **FlashAttention-4 Table 1** (`arXiv:2603.05451v1`, pp. 5–6), Dao et al. compute an **on-chip cycle roofline** per SM for Blackwell forward attention (`M = N = d = 128`, BF16) [ATTF-FA4-PAPER]:

| On-Chip Resource (Tile `128 × 128 × 128`, B200 SM100) | Required Cycles per Tile (FA4 Table 1) | Implication |
| --- | --- | --- |
| **Tensor Core MMA (`QK^T` + `PV`)** | **1,024 cycles** | Primary compute target |
| **Shared Memory traffic** | **768 cycles** | Slightly below MMA — must avoid bank conflicts |
| **Exponential unit (`MUFU.EX2` at 16 ops/clk on B200)** | **1,024 cycles** | **Ties MMA!** Any serial wait between MMA and Softmax cuts throughput in half |

For a larger `256 × 128 × 128` tile, MMA and `MUFU.EX2` both double to **2,048 cycles** while Shared Memory rises to **1,536 cycles** [ATTF-FA4-PAPER]. On **B300 (`SM103`)**, `MUFU.EX2` doubles to **32 ops/clk/SM**, cutting the hardware exponential cycles in half (`512` / `1,024` cycles) and shifting the on-chip balance back toward MMA and SMEM [ATTF-FA4-PAPER].

---

## 5. Practical Diagnostic Rule Before Writing or Tuning Any Kernel

1. Compute the theoretical **byte floor** ($t_{\text{mem}} = B / BW_{\text{peak}}$) and **compute floor** ($t_{\text{comp}} = F / C_{\text{peak}}$).
2. Measure actual kernel duration $t_{\text{obs}}$ via `nsys`/`ncu` or `rocprofv3`/`rocprof-compute` ([14 · Profiling](14-profiling-and-bottleneck-triage.md)).
3. Compare $\max(t_{\text{mem}}, t_{\text{comp}})$ against $t_{\text{obs}}$:
   - If $t_{\text{obs}} \approx t_{\text{mem}} \gg t_{\text{comp}}$: only **reducing bytes** (quantization, MLA, kernel fusion, prefix caching) or **increasing batch size** can improve latency/throughput.
   - If $t_{\text{obs}} \approx t_{\text{comp}} \gg t_{\text{mem}}$: only **faster math instructions** (FP8/FP4 Tensor/Matrix Cores) or **algorithmic sparsity** (NSA/DSA/QSA) can help.
   - If $t_{\text{obs}} \gg \max(t_{\text{mem}}, t_{\text{comp}})$: the kernel is **efficiency-limited** (low occupancy, bank conflicts, register spill, wave quantization, uncoalesced reads, sync stalls, or host launch overhead) — fix the kernel or execution graph before touching the model!

---

## Primary Sources

- `[ACAD-ROOFLINE]` Williams, Waterman & Patterson, *Roofline: An Insightful Visual Performance Model*, UCB/EECS-2008-134.
- `[FP8H-BWULTRA]` / `[FP8H-HGX]` NVIDIA Blackwell Ultra / HGX B300 bandwidth and dense/sparse throughput specifications.
- `[KRN-AMD-CDNA4-ARCH]` AMD Instinct MI355X (`gfx950`) HBM3E bandwidth and dense/sparse matrix throughput specifications.
- `[ATTF-FA4-PAPER]` FlashAttention-4 (`arXiv:2603.05451v1`, §2.2 & Table 1 pp. 5–6 on-chip cycle roofline).
