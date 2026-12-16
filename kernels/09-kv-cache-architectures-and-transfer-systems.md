# 09 · KV-Cache Architectures & Transfer Systems (From Model Algebra to Cluster Pools)

**Stack Layer:** Layer 4–6 Cross-Cutting Systems Architecture · **Related:** [08 · Attention Kernels](08-attention-kernels-deep-dive.md) · [12 · Collectives & RDMA](12-communication-and-overlap-kernels.md) · [13 · OpenShift, KServe & llm-d](13-serving-stack-openshift-kserve-llmd-vllm-sglang.md)

In long-context and multi-turn agentic serving (128k–1M tokens), **KV cache — not model weights — becomes the primary memory, bandwidth, and network bottleneck**. Solving the KV wall requires coordinating **four distinct layers of research**, from model architecture all the way to cluster-wide disaggregated KV pools.

---

## 1. The Four-Layer KV-Cache Optimization Stack

```mermaid
flowchart TB
  L1["1 · Architectural State Compression (Model Design)<br/>MHA → GQA → MLA (DeepSeek-V2: 98.2% per-layer vs MHA; 93.3% whole-model vs DS-67B) · Sliding Window (gpt-oss) · Hybrid SSM / Mamba-2 / GDN (O(1) state) · NSA/DSA/QSA"]
  L2["2 · Precision & Layout Compression (Storage)<br/>BF16 → FP8 E4M3 → QAT NVFP4 KV (Qwen4: 5.625 vs 20 KiB/tok) · Asymmetric K/V layouts · FlashInfer Composable BSR"]
  L3["3 · GPU Memory Virtualization & Prefix Reuse (Node)<br/>PagedAttention (vLLM) vs vAttention (CUDA VMM Demand Paging) · RadixAttention (SGLang Prefix Tree)"]
  L4["4 · Multi-Tier Offload & Disaggregated KV Fabrics (Cluster)<br/>Mooncake (HBM/DRAM/SSD Pool + Conductor) · LMCache · NVIDIA NIXL v1.6.0 (UCX/RDMA/NVLink) · llm-d EPP / Dynamo KV-Aware Routing"]

  L1 --> L2 --> L3 --> L4
```

![KV-Cache Systems Landscape: Compression, Virtualization and Disaggregated Transfer](figures/kv-cache-systems-map.svg)

---

## 2. Layer 1 — Architectural Comparison of Per-Token State Footprint

The exact KV/state bytes retained per token across layers ($L$) vary by **two orders of magnitude** across modern architectures:

| Architecture | Landmark Paper | Retained State per Layer per Token | Growth with Context Length $T$ | Hardware / Kernel Tradeoff |
| --- | --- | --- | --- | --- |
| **MHA** | Vaswani et al. (2017) | $2 \cdot n_h \cdot d_h$ elements | $O(T)$ (huge) | High decode HBM traffic; low arithmetic intensity (`1 FLOP/B` BF16) |
| **GQA / MQA** | Ainslie et al. (2023) | $2 \cdot n_g \cdot d_h$ elements ($n_g \ll n_h$) | $O(T)$ (4–8× smaller) | Packs $n_h / n_g$ Q heads per KV read; standard in Llama, Qwen, Gemma, Mistral Medium |
| **MLA** | DeepSeek-V2 (`arXiv:2405.04434v5`, Table 1 p. 9) [ACA-ARCH-MLA] | $(d_c + d_h^R)$ elements ($\approx \frac{9}{2} d_h = 576$ in DS-V2 vs `32,768` 128-head MHA) | $O(T)$ (**98.2% / 56.9× smaller** per layer vs 128-head MHA; **93.3%** whole-model vs DeepSeek 67B, Fig. 1b p. 1) | Requires decoupled RoPE + specialized matrix-absorption decode kernels (`FlashMLA`/`FLASHINFER_MLA`/`ROCM_AITER_MLA`) |
| **Sliding Window + Sinks** | Mistral / StreamingLLM / `gpt-oss-120b` | $2 \cdot n_g \cdot d_h$ capped at window $W$ (e.g., 128 or 4,096 tokens) | $O(\min(T, W))$ | Ring-buffer eviction; kernels must skip out-of-window blocks & handle learned attention sinks |
| **Mamba-2 (SSD) / GDN / KDA** | Dao & Gu (`arXiv:2405.21060v1`), Yang et al. (`arXiv:2412.06464v3`) [KRN-MAMBA2-PAPER] [ACA-ARCH-GDN] | Fixed recurrent state matrix $S \in \mathbb{R}^{H \times N \times P}$ (usually **FP32**) + short Conv1D buffer | **$O(1)$ constant per request!** | Zero KV growth with context, **but** prefix caching requires checkpointing whole FP32 state snapshots (and speculative rollback needs snapshot slots!) [reports/memory-math.md](../reports/memory-math.md) |
| **Hybrid (Mamba/GDN + Global/Sparse Attn)** | Nemotron 3 Super/Ultra, Qwen 3.8/4, Kimi K3.1, GLM 5.3 Flash | Mix of $O(1)$ recurrent layers + few $O(T)$ attention layers | Much smaller linear slope + constant base | Engines must manage **heterogeneous cache pools** (`vllm` hybrid KV/mamba managers) and transfer *both* KV pages and SSM/conv state in P/D disaggregation (`ssm_conv_transfer_utils.py`)! |

### Worked Comparison: 128k Context KV Footprint (Illustrative 60-Layer Model, BF16 vs FP8 vs MLA)

- **MHA** (`60 layers, 64 KV heads, d=128, BF16`): $131{,}072 \times 60 \times 2 \times 64 \times 128 \times 2\text{ B} = \mathbf{240.0\text{ GiB}}$ (`257.7 GB`) — fills 89% of a 288 GB B300 or MI355X for **one single request**!
- **GQA-8** (`8 KV heads, BF16`): $240.0 / 8 = \mathbf{30.0\text{ GiB}}$ (`32.2 GB`), or **`15.0 GiB`** (`16.1 GB`) in FP8 KV.
- **MLA** (`d_c + d_h^R = 576`, BF16): $131{,}072 \times 60 \times 576 \times 2\text{ B} = \mathbf{8.44\text{ GiB}}$ (`9.06 GB`), or **`4.22 GiB`** (`4.53 GB`) in FP8 KV — **28.4× smaller** than 64-head MHA BF16 (and **56.9× smaller** than 128-head MHA BF16 as in DeepSeek-V2)!
- **Qwen4 35B A3B QAT NVFP4 KV** (only 10 QSA attention layers + 30 GDN recurrent layers): **`5.625 KiB/token`** ideal (`~0.70 GiB` at 128k context!) [reports/precision-and-kernels.md](../reports/precision-and-kernels.md).

---

## 3. Layer 3 — Virtualization & Prefix Reuse Papers Compared

| Paper / System | Core Mechanism | Strengths | Kernel & System Tradeoffs |
| --- | --- | --- | --- |
| **PagedAttention** (vLLM, `arXiv:2309.06180v1`) [ATTF-PAGEDATTENTION] | User-space software page table mapping logical token blocks (`B = 16, 32, 64`) to non-contiguous physical HBM blocks with ref-counted copy-on-write | Eliminates external fragmentation; enables beam search, parallel sampling, and hash-based automatic prefix caching (APC) | Every attention kernel must be rewritten to chase block tables (`page_table[req, blk]`), adding indexing overhead and block-size divisibility constraints (e.g. `block_size % 64` for FA SM90 FP8 `d=512`) [V034-FA] |
| **vAttention** (ASPLOS 2025, `arXiv:2405.04437v3`) [KRN-VATTENTION-PAPER] | Uses **CUDA Virtual Memory Management APIs** (`cuMemAddressReserve`, `cuMemCreate`, `cuMemMap`) to keep KV buffers **virtually contiguous** while mapping physical 2 MiB (or smaller via custom driver) frames on demand | Eliminates paged-kernel indirection! Unmodified dense FlashAttention/FlashInfer kernels run directly; improves 192k prefill throughput **1.24–1.26×** over paged FA2 (Table 6, p. 10; Fig. 7, p. 14) | Standard CUDA VMM 2 MiB page granularity causes internal fragmentation unless using smaller pages/tensor slicing (Tables 8 & 10, pp. 13–14; Table 9 measures mapping bandwidth); relies on CUDA VMM driver semantics (not universally portable to all ROCm kernels/prefix sharing trees) |
| **RadixAttention** (SGLang, `arXiv:2312.07104v2`) [AC-SGL-PAPER] | Maintains a **Radix Tree (compressed prefix trie)** in CPU memory mapping token-ID sequences to GPU KV slots with LRU eviction of unreferenced leaves and cache-aware DFS scheduling | Automatic cross-request prefix reuse across multi-turn chat, agents, tree-of-thought, and few-shot prompts without manual hints; supports 1-token or paged granularity | CPU tree lookup & eviction must stay off the critical GPU path (solved via overlap scheduling); under cache thrashing, cache-aware scheduling can starve cold-prefix requests without fairness controls |
| **FlashInfer Composable BSR** (`arXiv:2501.01005v2`) [KRN-FLASHINFER-PAPER] | Unifies paged blocks, ragged prefill, and shared-prefix cascades into one **Block-Sparse Row** representation with cascade attention | Computes the shared system prompt **once across the whole batch** as a compute-efficient dense tile, then attends to unique suffixes separately | Requires `plan()` pass on CPU when batch/prefix tree topology changes |

---

## 4. Layer 4 — Disaggregated KV Pools & Transfer Engines (Mooncake, LMCache, NIXL, llm-d)

Why disaggregate **Prefill (P)** and **Decode (D)**? As established in **DistServe** (`arXiv:2401.09670v3`) [AC-DISTSERVE] and **Mooncake** (`arXiv:2407.00079v5`) [KRN-MOONCAKE-PAPER], colocating compute-heavy long prefills with latency-sensitive decodes causes severe TBT/ITL jitter, while different phases prefer different TP/EP degrees.

### Mooncake (`arXiv:2407.00079v5`, Kimi Production Architecture)

Mooncake reframes LLM serving from compute-centric to **KVCache-centric** [KRN-MOONCAKE-PAPER]:
1. **Cluster-Wide Heterogeneous KVCache Pool (Fig. 1 p. 2, Fig. 3 p. 5):** Pools underutilized **CPU DRAM, NVMe SSDs, and RDMA NICs** across the entire cluster into a distributed content-addressed (hash-keyed) KV store.
2. **Messenger (later open-sourced as Mooncake Transfer Engine):** Moves KV blocks asynchronously over **GPUDirect RDMA (InfiniBand / RoCE)** between prefill GPU HBM and cluster CPU DRAM pools — streaming each prefill layer's KV cache directly into the target decoding node's **CPU memory** before GPU staging (§3.2, p. 5) and overlapping layer-by-layer transfer with layer execution.
3. **Hot-Block Replication & Cache Policy (Table 1 p. 8):** Real Kimi traces show >50% of blocks unused while hot system prefixes are hit tens of thousands of times; replicating hot blocks prevents single-node RDMA congestion (LRU hit rate rises from `0.34` at 1,000 blocks to `0.55` at 50k+ blocks).
4. **Conductor & Prediction-Based Early Rejection (Alg. 1 p. 10; §7.2–7.4 pp. 12–14, Table 3 p. 17):** Routes each request to the prefill node **minimizing estimated TTFT** *(accounting for prefix-cache transfer time and queue delay)* and rejects requests early when predicted TTFT/TBT will violate SLOs, avoiding wasted prefill compute under overload.

### Modern Open-Source KV Transfer Ecosystem (`vLLM v0.35.0`, `llm-d v1.1.0`, `NIXL v1.6.0`, `LMCache`)

In `upstreams/vllm/vllm/distributed/kv_transfer/kv_connector/v1/`, vLLM exposes a pluggable **KVConnector V1** interface supporting multiple backends simultaneously (`multi_connector.py`):
- **`NixlConnector` (NVIDIA NIXL `v1.6.0`):** Primary data plane for both **`llm-d`** and **NVIDIA Dynamo** [KRN-LLMD-DOCS] [KRN-NIXL-REL]. Executes asynchronous one-sided RDMA `READ`/`WRITE` over UCX (InfiniBand, RoCE, EFA) and NVLink, plus storage backends (GDS, POSIX, S3-over-RDMA, HF3FS).
- **`MooncakeConnector` / `MooncakeStore`:** Connects vLLM and SGLang directly to Mooncake's distributed Transfer Engine.
- **`LMCacheConnector`:** Offloads and shares prefix KV chunks across CPU RAM, local NVMe, Redis, and remote storage tiers with optional compression.
- **`MoriIO` (`moriio/`):** High-performance AMD ROCm-native RDMA / xGMI KV transfer path.

### Crucial Kernel–Connector Coupling Hazard (Verified in `vLLM v0.35.0`)

KV transfer is **not transparent to attention kernels**! Two physical constraints link Layer 4 (attention kernels) directly to Layer 5–6 (KV connectors):
1. **Memory Layout Parity:** The Prefill worker and Decode worker must agree on exact tensor layout (`NHD` vs `HND`, block size, FP8/NVFP4 scale storage, and TP-sharded KV head ownership). If Prefill runs TP4 and Decode runs TP8 (or vice versa), the connector must scatter/gather head slices cleanly — or fail compatibility checks [ACA-EXEC-DYNAMO-NIXL-LAYOUT].
2. **ROCm `ROCM_ATTN` Exclusion:** As verified directly in pinned vLLM `v0.35.0` (`4cc0dd4cb9`) `vllm/platforms/rocm.py` (lines 532–535, within the standard priority list at lines 531–548), enabling *any* KV connector automatically **excludes `ROCM_ATTN`** from priority selection because its asymmetric native K/V cache views are not yet validated for connector transfer semantics — shifting dispatch to `ROCM_AITER_FA` / `ROCM_AITER_UNIFIED_ATTN` / `TRITON_ATTN` [KRN-VLLM-ROCM-DISPATCH].
3. **Hybrid SSM / Conv State Transfer:** For Mamba-2 / GDN hybrid models (Nemotron 3, Qwen 3.8/4), transferring only attention KV pages breaks generation! Disaggregated serving must also serialize and transfer the **FP32 recurrent SSM state + Conv1D ring buffers** (`ssm_conv_transfer_utils.py`).

### Worked Disaggregated Transfer Time Budget

For a 32k-token prompt (`32,768` tokens) on a **GQA-8 FP8 KV** model (`60 layers, 8 KV heads, d=128, 1 B/elem`):
- **KV Payload:** $32{,}768 \times 60 \times 2 \times 8 \times 128 \times 1\text{ B} = \mathbf{3.75\text{ GiB}}$ (`4.027 GB`).
- **Over 1× 400 GbE / NDR InfiniBand link (~45 GB/s effective goodput):** $4.027 / 45 \approx \mathbf{89.5\text{ ms}}$ (or **~11.2 ms** striped across 8 rail-aligned NICs on an 8-GPU node — and only **~25.2 ms** on 1 NIC if the model uses **MLA FP8** at `1.05 GiB` / `1.132 GB`!).
- **Layer-by-layer overlap:** Starting NIXL/Mooncake RDMA transmission of layer $\ell$'s KV blocks immediately as layer $\ell$ finishes prefill hides most of that transfer behind layers $\ell+1 \dots L$.

---

## Primary Sources

- `[ACA-ARCH-MLA]` DeepSeek-V2 (`arXiv:2405.04434v5`, §2.1 & Table 1 p. 9 MLA vs MHA/GQA/MQA).
- `[KRN-MAMBA2-PAPER]` / `[ACA-ARCH-GDN]` Mamba-2 SSD (`arXiv:2405.21060v1`) & Gated Delta Networks (`arXiv:2412.06464v3`).
- `[ATTF-PAGEDATTENTION]` / `[V034-FA]` vLLM PagedAttention (`arXiv:2309.06180v1`) & FlashAttention `block_size % 64` constraint (`flash_attn.py`).
- `[KRN-VATTENTION-PAPER]` vAttention (`arXiv:2405.04437v3`, §5 CUDA VMM, Table 6 p. 10, Tables 8 & 10 pp. 13–14, Fig. 7 p. 14).
- `[AC-SGL-PAPER]` SGLang RadixAttention (`arXiv:2312.07104v2`).
- `[KRN-FLASHINFER-PAPER]` FlashInfer (`arXiv:2501.01005v2`, Fig. 2–3 p. 4 composable BSR).
- `[KRN-MOONCAKE-PAPER]` Mooncake (`arXiv:2407.00079v5`, Fig. 1 p. 2, §3.2 p. 5 Messenger, Table 1 p. 8, Alg. 1 p. 10, §7.2–7.4 pp. 12–14 & Table 3 p. 17 early rejection).
- `[KRN-NIXL-REL]` / `[KRN-LLMD-DOCS]` / `[KRN-VLLM-ROCM-DISPATCH]` NIXL v1.6.0, llm-d architecture & vLLM v0.35.0 ROCm KV-connector dispatch.
