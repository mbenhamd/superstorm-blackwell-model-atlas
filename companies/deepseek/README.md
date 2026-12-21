# DeepSeek

## Flash release identities

[DeepSeek V4.1 Flash 1214](deepseek-v4.1-flash-1214/README.md) · [DeepSeek V4.1 Flash · September](deepseek-v4.1-flash-0909/README.md) · [October 1017](deepseek-v4.1-flash-1017/README.md)

Match the exact revision and source of any derivative before grouping results.


## [DeepSeek V4 Flash 0731](deepseek-v4-flash-0731/README.md)

The exact July 31 release combines compressed/sparse attention, mHC and a bundled DSpark module. Preview-family parameter headlines are kept separate from unresolved exact checkpoint accounting.

Canonical repository: `deepseek-ai/DeepSeek-V4-Flash-0731`, reverified at `7872f01b1d1fe23eabc4c98b48bffcef5a386062` on 2026-10-15.

Both vLLM and SGLang have documented paths for this exact release. The [serving report](deepseek-v4-flash-0731/serving.md) distinguishes those upstream recipes from the local, unbenchmarked eight-GPU profiles.

## [DeepSeek V4.1 Flash 1017](deepseek-v4.1-flash-1017/README.md)

October 17 weight update of DeepSeek V4.1 Flash (`DeepseekV41ForCausalLM`): 40-layer causal encoder-decoder with shared compressed KV, Engram n-gram memory, a vision encoder and a bundled three-stage DSpark draft; MXFP4 experts with 32×32 block FP8 elsewhere. A different architecture class from 0731; neither record substitutes for the other.

Canonical repository: `deepseek-ai/DeepSeek-V4.1-Flash-1017`, pinned at `1bae0e1088993b9b82de08f59de5be5a34e42170` on 2026-11-06.

**December 9, 2026:** Both **vLLM v0.35.0** (adding cross-engine NVLink/RDMA Engram pooling `#67539` for TP2+/TP4; `#68685` is Grace EGM for GB200/GB300 only) and **SGLang v1.0.0** (highlighting GB300 PD and B300 long-prefix improvements) contain native V4.1 paths. The NVIDIA 1017 NVFP4 packed-Engram path and B300 measurements remain unverified locally (earlier vLLM B300 recipe cells measured 0909 weights). See the [December 9 serving review](deepseek-v4.1-flash-1017/serving.md#december-9-2026-engine-review-vllm-v0350--sglang-v100).
