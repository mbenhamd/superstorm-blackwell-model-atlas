# Nemotron 3 Super 120B A12B

**December 11, 2026 review.** NVIDIA publishes Nemotron 3 Super as three post-trained exports under the NVIDIA Nemotron Open Model License (card release date March 11, 2026): `nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16` (`2dc98e2afe4f`, 247,227,650,480 B in 50 shards), `-FP8` (`744b1880a379`, 128,350,001,680 B in 26 shards, ModelOpt `0.41.0` per-tensor W8A8) and `-NVFP4` (`ff433f5493e2`, 80,317,948,856 B in 17 shards, ModelOpt `MIXED_PRECISION`: NVFP4 routed experts with per-layer FP8/BF16 dense projections). Each export contains a BF16 MTP head (`num_nextn_predict_layers: 1`, one attention block and one LatentMoE block, 2.94B parameters); a retrained head is published separately as `nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2` (`c929f8a55d05`, 5,884,780,728 B). Stable **vLLM `v0.35.0`** (`4cc0dd4cb9`) registers `NemotronHForCausalLM` and `NemotronHMTPModel`; stable **SGLang `v1.0.0`** (`168f85b3a1`) contains `nemotron_h.py` and `nemotron_h_mtp.py`. Both load the FP8 and NVFP4 ModelOpt formats in source. Nothing was executed on B300. All deployment candidates assume the mandatory KServe platform. [Serving analysis](serving.md).

**As of 2026-12-11.** 123.61B serialized parameters (120.67B backbone + 2.94B MTP); ≈12.2B active per token (derived, `lm_head`-inclusive); 88 layers = 40 Mamba-2 + 40 LatentMoE + 8 attention; 512 routed experts top-22 at latent width 1,024 plus 1 shared expert; 2 KV heads; `max_position_embeddings` 262,144 (card: "up to 1M tokens").

[Architecture](architecture.md) · [Precision and variants](precision.md) · [Serving decisions](serving.md) · [Sources](sources.md) · [Model catalog](../../../catalog/models.json)

## Architecture and serving implications

Per-token cache exists only in 8 of 88 layers: FP8 KV is 4,096 B per token (1 GiB at 262,144 tokens). Each request also holds a fixed Mamba-2 state of 170,229,760 B at the configured `float32` SSM dtype, which exceeds its FP8 KV below 41,560 tokens. The FP8 (122.45 GB target tensor data) and NVFP4 (74.41 GB) exports fit one B300 GPU, so the primary candidates are up to 8 independent TP1 KServe replicas per node; BF16 (241.34 GB target) uses TP2 per the publisher's B300 note. The NVFP4 export is not uniformly 4-bit: 12 Mamba `in_proj` and 11 `out_proj` layers stay BF16, so at batch 1 it reads only ≈ 6% fewer weight bytes per decode step than FP8 (derived). See [architecture](architecture.md), [precision](precision.md) and [serving](serving.md).

## Practical identity

| Property | Value |
| --- | --- |
| Catalog repository | `nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16` @ `2dc98e2afe4face0e4ce40972a915c45368bd34a` |
| Variants | `fp8`: `nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8` @ `744b1880a37996c5d56bf454ae164dfd74d77c4e`; `nvfp4`: `nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4` @ `ff433f5493e25d631c9f12b5d55c674229923d02` |
| Additional artifacts | MTPv2 draft head `nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2` @ `c929f8a55d0527fea9f58b4cedc9e0c855cfc421`; lineage `nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-Base-BF16` @ `b4cc202094ea3644bc4461c9fe58ec8b6a3695eb` (pre-trained base per its card, `max_position_embeddings` 1,048,576; no shard shares an LFS object with the post-trained BF16 export) |
| Architecture | `NemotronHForCausalLM` (`model_type: nemotron_h`), hybrid Mamba-2 / LatentMoE / GQA, untied embeddings, no rotary embedding in the inspected attention implementations |
| Native positional limit | 262,144 tokens (`config.json`); 1,048,576 requires `VLLM_ALLOW_LONG_MAX_MODEL_LEN=1` or `SGLANG_ALLOW_OVERWRITE_LONGER_CONTEXT_LEN=1` (card) |
| Initial candidates | KServe vLLM `v0.35.0` FP8 TP1 and NVFP4 TP1 (up to 8 replicas each on 8×B300), target-only, then built-in MTP and MTPv2; SGLang `v1.0.0` TP1 challengers; BF16 TP2 quality anchor |
| License | `license: other`, `license_name: nvidia-nemotron-open-model-license` (all five repositories; not gated) |
| Verification level | Cards, configs, quantization configs, indexes, file trees and every safetensors header checked at the pinned revisions on 2026-12-11 UTC; engine source inspected at the stable tags; no weight load or B300 execution |
| AA Intelligence Index | v5.0.2, captured 2026-12-11: no published composite. AA lists one variant, Nemotron 3 Super 120B A12B (Reasoning), with FrontierCode-AA 2.0, Terminal-Bench-Science 0.1, CritPt v2 (Hard Subset) and both AA-Omniscience v1.1 terms missing. AA marks the release deprecated with successor nemotron-3-5-super-vl, which is a different model and is not attributed here. AA links the BF16 repository and records no revision or precision. [AA record](../../../catalog/aa-intelligence-index.json) (`nemotron-3-super-120b-a12b-AA-V502`) |

## The most important unresolved checks

- **Quantized kernels on SM103:** confirm that vLLM `v0.35.0` and SGLang `v1.0.0` load the NVFP4 `MIXED_PRECISION` map and select NVFP4 MoE, per-tensor FP8 and BF16 paths on B300 (compute capability 10.3), and record the chosen backends.
- **Mamba SSM state dtype:** `config.json` and vLLM default to `float32`; the NVFP4 card's vLLM command and the cards' TRT-LLM recipes use `float16`. Measure accuracy and capacity for both.
- **MTP with quantized targets:** the MTPv2 card lists FP8 and NVFP4 targets as compatible and publishes one acceptance table without stating the target precision (its usage example serves the BF16 target). Measure acceptance and latency for each target precision and draft length.
- **Custom code under `--trust-remote-code`:** Transformers 5.16+ `AutoConfig` executes the repository's `configuration_nemotron_h.py` (written for 4.57) instead of the native class; vLLM uses that object, while SGLang re-parses `config.json` with its own `NemotronHConfig`. Confirm each image loads it, or validate serving without the flag.
- **SGLang speculative path:** at `v1.0.0`, `_handle_eagle_family` does not default the draft path for `NemotronHForCausalLM` (`speculative_hook.py` lines 1313–1350), and no check there rejects an unset path. The draft worker then falls back to the target path and revision (`tp_worker.py` lines 471–485; `model_config.py` lines 1089–1092). This is a static reading, not executed. The SGLang candidate passes the MTPv2 path and revision explicitly; the interaction with the Mamba radix cache (`extra_buffer`) and overlap schedule was not executed.

[Return to repository index](../../../README.md)

## Hugging Face README snapshots

The snapshots below were fetched on 2026-12-11 UTC at immutable revisions. Original relative links, publisher benchmarks and launch commands retain their upstream scope.

| Artifact | Local README | Pinned upstream README |
| --- | --- | --- |
| Catalog export (BF16): `nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16` | [README](huggingface/README.md) | [2dc98e2afe4f](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16/blob/2dc98e2afe4face0e4ce40972a915c45368bd34a/README.md) |
| Variant `fp8`: `nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8` | [README](huggingface/fp8/README.md) | [744b1880a379](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8/blob/744b1880a37996c5d56bf454ae164dfd74d77c4e/README.md) |
| Variant `nvfp4`: `nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4` | [README](huggingface/nvfp4/README.md) | [ff433f5493e2](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4/blob/ff433f5493e25d631c9f12b5d55c674229923d02/README.md) |
| MTPv2 draft head: `nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2` | [README](huggingface/additional/nvidia--Nemotron-3-Super-120B-A12B-BF16-MTPv2/README.md) | [c929f8a55d05](https://huggingface.co/nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2/blob/c929f8a55d0527fea9f58b4cedc9e0c855cfc421/README.md) |
| Lineage (pre-trained base): `nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-Base-BF16` | [README](huggingface/additional/nvidia--NVIDIA-Nemotron-3-Super-120B-A12B-Base-BF16/README.md) | [b4cc202094ea](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-Base-BF16/blob/b4cc202094ea3644bc4461c9fe58ec8b6a3695eb/README.md) |

SHA-256 of the local snapshots (each equal to the bytes fetched from `https://huggingface.co/<repo>/raw/<revision>/README.md`): BF16 `cade76c064eda90d4f53e12614f45816ae6cfe43dacc8a9410abcc2fc7a17e59`, FP8 `7d8cf610376dc7668b788b082b53c4b39229b3b0df5478f5504ba07e6a960228`, NVFP4 `75a09249ef13176b32cc198bae54d83c234d4bf3f75ec996b59ad81f902b68cd`, MTPv2 `505b2b8d7626f14865e70de71d5c49025e9137af23082ce531108ad7c5fe49e7`, Base-BF16 `d7796da5b6a9ab61439a18024a2b3a070d3b5624fcd163eb52278e84ecc0141b`. Revisions and retrieval times are recorded in [sources.json](../../../evidence/sources.json) and the [model catalog](../../../catalog/models.json).
