# 11 · Hybrid SSM (Mamba-2 / GDN / KDA), Reduction, Norm & Sampling Kernels

**Stack Layer:** Layer 4 (Recurrent & Memory-Bound Auxiliary Kernels) · **Related:** [02 · Memory Hierarchy](02-memory-hierarchy-and-data-movement.md) · [08 · Attention Kernels](08-attention-kernels-deep-dive.md) · [09 · KV-Cache Systems](09-kv-cache-architectures-and-transfer-systems.md)

Modern frontier models are rarely pure softmax Transformers. Hybrid architectures (**Nemotron 3 Super/Ultra** with Mamba-2, **Qwen 3.8 / Qwen4** with Gated DeltaNet `GDN`, **Kimi K3 / GLM 5.3 Flash** with `KDA`) replace 50–75% of attention layers with linear/recurrent state layers — while every single layer relies on memory-bound **RMSNorm, RoPE, quantization, and sampling kernels** that quietly consume 15–30% of decode wall time if unfused.

---

## 1. Mamba-2 SSD & Gated DeltaNet (`GDN`) Kernel Architecture

### Why Mamba-1 Was Hardware-Unfriendly and How Mamba-2 SSD Fixed It

In **Mamba-1**, the selective state-space recurrence $h_t = A_t h_{t-1} + B_t x_t$ ran as a fused **parallel associative scan** in SRAM/registers using scalar/vector ALUs — never touching Tensor Cores or Matrix Cores.

**Mamba-2 (`arXiv:2405.21060v1`, Structured State Space Duality — SSD)** proved that by constraining $A_t = a_t I$ (scalar decay per head), the recurrence is mathematically dual to a **1-semiseparable masked matrix multiplication** [KRN-MAMBA2-PAPER]:

```mermaid
flowchart LR
  subgraph Prefill["Prefill: Chunkwise SSD Algorithm (Chunk length Q = 64 or 128)"]
    direction TB
    P1["1 · Intra-Chunk (Diagonal Blocks)<br/>Tensor/Matrix Core BMM: (C B^T ⊙ L_decay) X<br/>Parallel across all T/Q chunks!"]
    P2["2 · Chunk-End State Summary<br/>BMM(T/Q, N, P, Q) → local final state per chunk"]
    P3["3 · Inter-Chunk State Passing<br/>Tiny scalar scan of length T/Q on (N, P) states<br/>Cost: O(TNP/Q) — negligible!"]
    P4["4 · Off-Diagonal State Contribution<br/>BMM(T/Q, Q, P, N): C × decayed_states<br/>Add to Intra-Chunk Output"]
    P1 --> P4
    P2 --> P3 --> P4
  end

  subgraph Decode["Decode: Single-Step Recurrent Update (O(1) per token!)"]
    D1["Load FP32 State S ∈ R^(H × N × P) from HBM<br/>Update: S_t = a_t · S_(t-1) + B_t ⊗ x_t<br/>Output: y_t = C_t · S_t<br/>Store updated FP32 State S_t back to HBM"]
  end
```

- **Verified Complexity (`arXiv:2405.21060v1`, p. 22):** Setting state size $N$, head dim $P$, and chunk size $Q$ equal yields $O(T N^2)$ FLOPs and $O(T N)$ memory **per head**, executed almost entirely as `(N, N)` batched matrix multiplications on Tensor/Matrix Cores — running **2–8× faster than Mamba-1's fused scan** and surpassing FlashAttention-2 in speed starting at sequence length **2K** (§9.3 & Table 3, p. 31) [KRN-MAMBA2-PAPER].
- **Gated Delta Networks (`GDN`, `arXiv:2412.06464v3`) & `KDA`:** Extend Mamba-2's scalar decay $a_t$ with a **Householder / delta-rule rank-1 memory update** $S_t = \alpha_t S_{t-1}(I - \beta_t k_t k_t^T) + \beta_t v_t k_t^T$ — enabling targeted erasure and overwriting of key-value associations inside fixed state $S_t$ while retaining a hardware-friendly chunkwise WY-representation matmul algorithm for prefill [ACA-ARCH-GDN].

### Three Kernel Engineering Constraints for Hybrid SSM / GDN Layers

1. **FP32 State Precision Requirement:** While projections (`in_proj`, `out_proj`) run in FP8 or NVFP4/MXFP4, the recurrent state matrix $S_t$ typically remains in **FP32** (or explicit high precision) because cumulative decay/update errors over 100k+ tokens amplify exponentially in BF16/FP8. Look at `vllm/config/mamba.py` and `nemotron-3-ultra`: FP32 SSM state adds a fixed per-request memory floor even at short context [nemotron-3-ultra-VLLM-MAMBA-CONFIG].
2. **Causal Conv1D Ring Buffer:** Before the SSD/GDN core, a short depthwise causal 1D convolution (`kernel_size = 4`) maintains the last 3 input vectors per request (`conv_state`). Decode kernels update this tiny buffer in-place (`causal_conv1d_update`) and must preserve it cleanly during CUDA/HIP Graph replay.
3. **Prefix Caching & Speculative Rollback:** Unlike attention KV (which is append-only and can be truncated to any earlier position for free), a recurrent state $S_t$ **overwrites past history in-place**! Supporting prefix caching or speculative verification rollback (when draft token 3 of 5 is rejected) forces the engine to either **snapshot intermediate FP32 states** (multiplying state memory!) or recompute from the last saved checkpoint block [reports/memory-math.md](../reports/memory-math.md).

---

## 2. Memory-Bound Auxiliary Kernels: Vectorization, Warp/Wave64 Shuffles & Fusion

Norms, activations, RoPE, KV-cache quantization/scatter, and token sampling have arithmetic intensity $I \approx 0.1\text{–}1.0\text{ FLOP/byte}$. They are **100% HBM-bandwidth and launch-latency bound**. Four concrete engineering patterns govern all of them:

### Pattern 1: 128-Bit Vectorized Memory Access

Loading BF16 one scalar (`2 bytes`) at a time wastes instruction issue slots. Both CUDA (`uint4` / `float4` → `ld.global.v4.u32`) and ROCm (`uint4` → `buffer_load_dwordx4`) load **16 bytes (8 BF16 or 16 FP8 elements) per instruction per thread**, cutting load instruction count by 8×–16× while ensuring perfect coalescing across 32 or 64 lanes.

### Pattern 2: Register-Only Warp/Wavefront Reductions (Zero Shared Memory for Single-Warp Rows)

Computing `RMSNorm` requires the sum of squares $\sum_{i=0}^{H-1} x_i^2$ across a hidden row ($H = 4096\text{–}8192$):
1. Each thread accumulates partial sums in an **FP32 register** while striding across the row in 128-bit vector chunks.
2. Within each warp/wavefront, reduce in registers via butterfly shuffles:
   - **CUDA (`warpSize = 32`, 5 steps):** `val += __shfl_xor_sync(0xffffffff, val, offset)` for `offset = 16, 8, 4, 2, 1`.
   - **ROCm CDNA (`warpSize = 64`, 6 steps):** `val += __shfl_xor(val, offset)` for `offset = 32, 16, 8, 4, 2, 1` — note that `offset = 32` crosses the 32-lane half-wave boundary and lowers to `ds_bpermute_b32` through the LDS crossbar, whereas AMDGCN hardware **DPP (Data Parallel Primitives)** via `__builtin_amdgcn_mov_dpp` (`row_shr:k`, `row_bcast:15`, `row_bcast:31`) perform a unidirectional register-bus reduction into lane 63 followed by `v_readlane` without touching LDS [KRN-AMD-HIP-PROG].
3. Only **one scalar per warp/wave** (e.g., 8 floats for a 256-thread block) is written to SMEM/LDS, followed by a single `__syncthreads()` and final warp-0 reduction!

### Pattern 3: Aggressive Multi-Op Fusion (Cutting HBM Traffic by 2–3×)

| Fused Kernel in vLLM / SGLang / AITER | Ops Combined in 1 Launch | HBM Traffic Saved (BF16, $H = 8192$) |
| --- | --- | --- |
| **`fused_add_rms_norm`** | `residual += x` + `y = rmsnorm(residual) * w` [ACA-EXEC-VLLM-RESIDUAL-NORM] | Eliminates 1 launch; ideal register-cached fusion saves up to 1 vector read (`16 KiB/token` BF16) while updated `residual` is still written once (note: vLLM's generic `fused_add_rms_norm_kernel` writes updated `residual` to memory and re-reads it via L1/L2 cache before scaling) |
| **`fused_add_rms_norm_dynamic_fp8_quant` / `nvfp4_quant`** | Residual add + RMSNorm + per-token/per-group amax + FP8/FP4 quantization + scale write | Eliminates writing BF16 normalized activations and re-reading them to quantize before QKV/MoE GEMM! |
| **`fused_rope_and_kv_cache_write`** | Rotary embedding on `Q, K` + FP8/NVFP4 KV scaling + indirect paged scatter write into `k_cache`/`v_cache` | Eliminates full Q/K intermediate HBM round-trip (`write rotated Q,K → read Q,K → scatter quantized KV`) before attention |

> **Distinct RoPE fusion (Streaming-LLM on-the-fly attention RoPE):** When sliding-window / Streaming-LLM serving requires re-applying positional rotations dynamically to cached keys during attention itself, FlashInfer fuses RoPE directly *inside* the attention kernel and reports **28–30% end-to-end ITL reduction** on Vicuna-13B / MT-Bench (Fig. 9, p. 9) [KRN-FLASHINFER-PAPER].

### Pattern 4: Vocabulary Logits & Top-K / Top-P Sampling Without Host Syncs

With modern vocabularies reaching $V = 128\text{k–}256\text{k}$ tokens (`512 KiB–1 MiB` of FP32 logits per sequence), naive PyTorch `torch.sort` across $V$ on every decode step takes **200–500 µs**!
- **Production sampling kernels** (FlashInfer `top_k_top_p_sampling`, SGLang/vLLM Radix-Select / Dual-Pivot Rejection Sampling) avoid full sorting entirely: they use **warp-level histogram / rejection sampling** (iteratively narrowing the probability pivot in 2–3 register-friendly passes) and keep the sampled `token_id` on-device so CUDA/HIP Graphs and overlap schedulers never stall waiting on the CPU!

---

## Primary Sources

- `[KRN-MAMBA2-PAPER]` Mamba-2 SSD (`arXiv:2405.21060v1`, §6–7 pp. 21–24 chunkwise complexity, §9.3 & Table 3 p. 31 speed benchmarks).
- `[ACA-ARCH-GDN]` Gated Delta Networks (`arXiv:2412.06464v3`, gated delta rule & chunkwise parallel algorithm).
- `[ACA-EXEC-VLLM-RESIDUAL-NORM]` vLLM `fused_add_rms_norm_kernel` implementation.
- `[KRN-FLASHINFER-PAPER]` FlashInfer (`arXiv:2501.01005v2`, Fig. 9 p. 9 Streaming-LLM fused on-the-fly RoPE inside attention).
- `[KRN-AMD-HIP-PROG]` AMD ROCm HIP wave64 shuffles and DPP primitives.
- `[nemotron-3-ultra-VLLM-MAMBA-CONFIG]` vLLM v0.35.0 Mamba configuration and state typing.
