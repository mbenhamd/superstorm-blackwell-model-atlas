# Mistral AI

## Mistral 5 · NemoChonk previews

- [NemoChonk Nano 95B A7B Preview](nemochonk-nano-95b-a7b-preview/README.md) covers the 40 decoder blocks, 768-wide expert input and B300 TP1 starting point.
- [NemoChonk Flash 422B A24B Preview](nemochonk-flash-422b-a24b-preview/README.md) covers the 52 decoder blocks, 1,536-wide expert input and B300 TP4 starting point.

[Compare the two releases](nemochonk/README.md) before choosing a build. The open ROCm work has a different scope from the merged NVIDIA implementation.


**December 21, 2026.** [NemoChonk expert storage and loader constraints](nemochonk/README.md) distinguish the two previews. The [MI355X comparison](../../amd/inference/mi355x.md) covers the NemoChonk Nano and Flash previews, their distinct trunks and packed MXFP4 experts, the proposed gfx950 backends and the independent Large 4 HIP restriction. Follow the source commits in the [lock](../../evidence/upstreams.lock.json) before building.

## [Mistral Medium 3.5](mistral-medium-3.5/README.md)
Dense 128B; 88 language layers, GQA, Pixtral vision; static FP8 export. The [model report](mistral-medium-3.5/README.md) pins the corrected configuration and distinguishes publisher recipes from unmeasured B300 experiments.

Canonical repository: `mistralai/Mistral-Medium-3.5-128B`. The NVIDIA mixed NVFP4/FP8 export (`nvidia/Mistral-Medium-3.5-128B-NVFP4` @ `b8c66d2098edd8c9c26bde2b2ff41b5967e111ae`) is catalog variant `nvfp4`; vLLM `v0.35.0` (and prior `v0.34.0`) contains the required mixed-projection lookup by source inspection. SGLang mixed-projection qualification remains pending on `v1.0.0`. See the [NVFP4 dossier](mistral-medium-3.5/nvfp4.md) and [December 9 serving review](mistral-medium-3.5/serving.md#december-9-2026-engine-review-vllm-v0350--sglang-v100); no B300 execution.

## [Mistral Large 4](mistral-large-4/README.md)

Sparse MoE, about 1.05T serialized parameters / 49B active by publisher statement; 72 layers, MLA with a top-2048 indexer, cross-layer KV sharing, 128 routed experts (top-4) plus one shared expert, Pixtral-style vision and an embedded DSpark draft. FP8 and official NVFP4 exports.

Canonical repository: `mistralai/Mistral-Large-4-1T-A52B`, pinned at `af26e7869af601441d5cdf75a1272469ddc3d059` on 2026-11-06.

**December 9, 2026:** **vLLM v0.35.0** includes the target and embedded DSpark (`MistralLarge4ForCausalLM`). Stable **SGLang v1.0.0** still lacks `mistral_large_4.py`, while SGLang **`main`** merged support on December 7 via **PR `#47271`** (`1a44597600`). See the [December 9 serving review](mistral-large-4/serving.md#december-9-2026-engine-review-vllm-v0350--sglang-v100).

## [Mistral Small 4](mistral-small-4/README.md)

Multimodal MLA + MoE model with 119.4B serialized parameters. The publisher states 6.5B active; the header-derived count is 6.10B (6.63B including the input embedding). It has 36 layers, each routing to 4 of 128 experts plus 1 shared expert. MLA caches a 256-element compressed KV latent (`kv_lora_rank`) plus a 64-element RoPE key, 320 elements per layer, and a Pixtral vision encoder is included. The repository ships static FP8 weights in two serializations (Mistral-native `consolidated-*` and Transformers `model-*`; one set is loaded). Mistral also publishes an official NVFP4 export and an EAGLE draft.

Canonical repository: `mistralai/Mistral-Small-4-119B-2603`, pinned at `7ecb947bde3885a67436a956c76681660eb32456` on 2026-12-11. Catalog variants: `nvfp4` (`mistralai/Mistral-Small-4-119B-2603-NVFP4` @ `084d6258f872`), plus `redhat` and `redhat-nvfp4`, Red Hat repositories whose weights are identical to Mistral's. Mistral Small 3.2 (2506, dense 24B) is cited only as the predecessor (`mistral-small-4-SMALL32-CFG`); it is not a catalog variant or recorded artifact. See the [source record](mistral-small-4/sources.md); reviewed by source inspection of vLLM v0.35.0 and SGLang v1.0.0, no B300 execution.

Quantized exports remain under the architecture’s original company. NVIDIA and RedHat are checkpoint exporters, not a second invented model family.
