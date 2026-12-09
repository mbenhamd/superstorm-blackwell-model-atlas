# Moonshot AI

## [Kimi K3](kimi-k3/README.md)

Publisher reports 2.8T total / 104B active; hybrid KDA and gated MLA with latent MoE. The [family report](kimi-k3/architecture.md) distinguishes configuration facts from publisher counts and serving hypotheses.

Canonical repository: `moonshotai/Kimi-K3`, reverified at `f831ab66814297da540d832a5235f8e904f29d06` on 2026-10-15.

NVIDIA's mixed NVFP4 export is a separate checkpoint variant within this family. Its configuration, license provenance and runtime requirements are recorded in the [precision report](kimi-k3/precision.md).

## [Kimi K3.1 Pro](kimi-k3.1-pro/README.md)

Post-trained Kimi K3 with the same 2.8T / 104B publisher headline and K3 dimensions, plus a DSA lightning indexer (top-2048) on the 24 gated full-attention layers. Native MXFP4 routed experts. The serialized weights admit a TP8 capacity probe on one 8×B300 node.

Canonical repository: `moonshotai/Kimi-K3.1-Pro`, pinned at `d9e99b0792a5e93b78ea9bea62a68167e36ddd9e` on 2026-11-06.

**December 9, 2026:** Kimi K3.1 Pro graduated into **both stable engine releases** — vLLM **`v0.35.0`** (`4cc0dd4cb9`, `#66037` / `#66532` / `#65685` / `#66027` / `#68701`) and SGLang **`v1.0.0`** (`168f85b3a1`, `kimi_k3.py` DSA indexer). NVIDIA also publishes a separate mixed NVFP4 export. See the [December 9 serving review](kimi-k3.1-pro/serving.md#december-9-2026-engine-review-vllm-v0350--sglang-v100) (prior November 20 vLLM v0.34.0 / SGLang v0.5.23 notes are retained below it as historical).
