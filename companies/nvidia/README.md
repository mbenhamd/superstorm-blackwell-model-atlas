# NVIDIA

NVIDIA appears in two roles in this atlas. It publishes the Nemotron 3 families below. It also publishes NVFP4 exports of other companies' models, which stay under the architecture's original company (for example `nvidia/Gemma-4-31B-IT-NVFP4` under Google and `nvidia/Kimi-K3.1-Pro-NVFP4` under Moonshot AI).

## [Nemotron 3 Super 120B A12B](nemotron-3-super-120b-a12b/README.md)

Hybrid Mamba-2 / LatentMoE / attention model with 123.61B serialized parameters, including a 2.94B bundled MTP head; the card states 12B active. Its 88 layers are 40 Mamba-2, 40 LatentMoE and 8 GQA attention layers with 2 KV heads. Each LatentMoE layer routes to 22 of 512 experts at latent width 1,024 and has 1 shared expert. NVIDIA publishes BF16, ModelOpt FP8 and ModelOpt mixed-precision NVFP4 exports, plus a separate BF16 MTPv2 head.

Canonical repository: `nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16`, pinned at `2dc98e2afe4face0e4ce40972a915c45368bd34a` on 2026-12-11. Catalog variants: `bf16` (canonical), `fp8` (`…-FP8` @ `744b1880a379`) and `nvfp4` (`…-NVFP4` @ `ff433f5493e2`). Artificial Analysis publishes no v5.0.2 composite for this release and marks it deprecated. See the [source record](nemotron-3-super-120b-a12b/sources.md).

## [Nemotron 3 Ultra 550B A55B](nemotron-3-ultra-550b-a55b/README.md)

Hybrid Mamba-2 / LatentMoE / GQA model with 560.5B stored parameters: a 549.3B backbone and an 11.2B bundled MTP module. 54.99B are active per token, excluding the input embedding lookup (derived from the headers). Its 108 single-mixer blocks are 48 Mamba-2, 48 LatentMoE and 12 attention blocks. Each LatentMoE block routes to 22 of 512 experts in a 2,048-wide latent and has 1 shared expert; attention has 64 query and 2 KV heads. NVIDIA publishes BF16 and ModelOpt mixed-precision NVFP4 exports. No public NVIDIA FP8 export was found on 2026-12-11: `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8` returns HTTP 401, and a four-query Hub search listed no NVIDIA FP8 repository.

Canonical repository: `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16`, pinned at `77df655d5e9f8362164ed14dd8b48f8bce657498` on 2026-12-11. Catalog variant `nvfp4` (`…-NVFP4` @ `02462641f13d`). Two Red Hat FP8 repositories (`RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-dynamic` and `-FP8-block`, with byte-identical weights and per-channel scales despite the `-block` name) and the Red Hat DFlash drafter are recorded as third-party additional artifacts. See the [source record](nemotron-3-ultra-550b-a55b/sources.md).

Both families were reviewed by source inspection of vLLM v0.35.0 and SGLang v1.0.0 under the required KServe deployment layer. Nothing was loaded or measured on B300.
