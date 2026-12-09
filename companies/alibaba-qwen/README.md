# Alibaba Qwen

## [Qwen 3.8 27B](qwen3.8-27b/README.md)
Dense 27B language model; Gated DeltaNet + gated full attention; multimodal

Canonical repository: `Qwen/Qwen3.8-27B`. Base, official FP8 and NVIDIA mixed-export metadata were rechecked at immutable revisions on 2026-11-20 UTC (stable engine reviews refreshed to vLLM v0.35.0 / SGLang v1.0.0 and AA v5.0.2 on 2026-12-09); see the [source record](qwen3.8-27b/sources.md). The NVIDIA exporter-version discrepancy remains explicit.

## [Qwen 3.8 Flash Next](qwen3.8-flash-next/README.md)
Publisher's rounded language-model accounting: 125B main + 51B n-gram + 4B MTP; 6B active main; GDN + QSA. This is not an exact whole-checkpoint count.

Canonical repository: `Qwen/Qwen3.8-Flash-Next`. Base, official FP8 and mixed-export metadata were rechecked at immutable revisions on 2026-11-20 UTC (detecting upstream HEAD drift on README/tokenizer files while pinned weights stayed unchanged; stable engine reviews refreshed to vLLM v0.35.0 / SGLang v1.0.0 and AA v5.0.2 on 2026-12-09); see the [source record](qwen3.8-flash-next/sources.md). The KServe vLLM v0.35.0 official FP8 TP4+EP baseline and NVFP4 / SGLang v1.0.0 candidates remain unmeasured on the target B300 node.

## [Qwen4 35B A3B](qwen4-35b-a3b/README.md)
Publisher's language-model accounting: 35B main with 3B activated, plus 20B n-gram embedding and 2B MTP (`858.6M` unique serialized `mtp.*` parameters; `56.823B` total serialized safetensors parameters); 40 layers = 10 × (3 GDN + 1 QSA); 256 routed experts (top-8) + 1 shared; native 1,048,576 context and QAT-trained NVFP4 KV cache; multimodal (27-layer ViT).

Canonical repository: `Qwen/Qwen4-35B-A3B`. Base BF16, official FP8, RadixArk NVFP4 and RadixArk DFlash2 metadata were verified at immutable revisions on 2026-12-09 UTC; see the [source record](qwen4-35b-a3b/sources.md). Support for `Qwen4MoeForConditionalGeneration` lies outside stable vLLM v0.35.0 (merged on `main` via PR #71659) and outside stable SGLang v1.0.0 / `main` (open PR #55182 and `lmsysorg/sglang:qwen4`).

Quantized exports remain under the architecture’s original company. NVIDIA, RedHat and RadixArk are checkpoint exporters, not a second invented model family.
