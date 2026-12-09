---
pipeline_tag: image-text-to-text
base_model:
- Qwen/Qwen4-35B-A3B
license: apache-2.0
library_name: Model Optimizer
tags:
- RadixArk
- ModelOpt
- Qwen4
- quantized
- FP4
- fp4
- NVFP4
---

# Model Overview

## Description:

The RadixArk Qwen4-35B-A3B-NVFP4 model is the quantized version of [Qwen/Qwen4-35B-A3B](https://huggingface.co/Qwen/Qwen4-35B-A3B). The quantization was produced at RadixArk using [NVIDIA Model Optimizer](https://github.com/NVIDIA/Model-Optimizer), following an experts-only NVFP4 W4A4 + FP8 PLE recipe.

**Run on [SGLang](https://github.com/sgl-project/sglang)**: launch command and per-platform recipes in the [Qwen4-35B-A3B cookbook](https://docs.sglang.io/cookbook/autoregressive/Qwen/Qwen4-35B-A3B).

## Third-Party Community Consideration

This model is not owned or developed by RadixArk. It is a quantized derivative of Qwen's model; see the upstream [Qwen4-35B-A3B model card](https://huggingface.co/Qwen/Qwen4-35B-A3B) for the source model's capabilities, training information, limitations, and license.

### License/Terms of Use:

[Apache License 2.0](./LICENSE)

### Deployment Geography:

Global <br>

### Use Case: <br>

Developers looking to deploy an off-the-shelf, pre-quantized multimodal model for agentic workflows, coding, long-context reasoning, tool use, and general AI-powered applications. <br>

### Release Date: <br>

Hugging Face 12/03/2026 via https://huggingface.co/RadixArk/Qwen4-35B-A3B-NVFP4 <br>

## Model Architecture:

**Architecture Type:** Transformer (Hybrid-Attention Sparse Mixture-of-Experts, Natively Multimodal) <br>
**Network Architecture:** Qwen4-35B-A3B (`Qwen4MoeForConditionalGeneration`) — 40 language-model layers (`10 × (3 × Gated DeltaNet → MoE, 1 × Qwen Sparse Attention → MoE)`: 30 GDN linear-attention + 10 QSA full-attention), 256 routed experts per MoE layer (top-8) + 1 shared expert, 4-stream gated residual hyper-connections (bottleneck rank 256), 128-shard PLE n-gram embedding (10,000,000 bigrams/trigrams at layer 2), 27-block vision encoder, and 1 native MTP/NextN layer <br>
**Number of Model Parameters:** 35B total, ~3B activated per token (plus 20B n-gram embedding and 2B MTP) <br>

## Input:

**Input Type(s):** Text, image, and video <br>
**Input Format(s):** String and visual media <br>
**Other Properties Related to Input:** Native context length up to 1,048,576 tokens. <br>

## Output:

**Output Type(s):** Text <br>
**Output Format:** String <br>

## Software Integration:

**Supported Runtime Engine(s):** <br>
* SGLang <br>

**Supported Hardware Microarchitecture Compatibility:** <br>
* NVIDIA Blackwell (this checkpoint was produced and validated on GB300) <br>

**Preferred Operating System(s):** <br>
* Linux <br>

## Model Version(s):

Quantized with [NVIDIA Model Optimizer](https://github.com/NVIDIA/Model-Optimizer), commit `56e8d564db99ef02b7a8caf672c13e026a59ee4b` (`v0.48.0`). <br>
On 12/07/2026, the unquantized BF16 MTP tensors (plus upstream `LICENSE` and tokenizer/chat-template files) were synced bit-for-bit from [`Qwen/Qwen4-35B-A3B`](https://huggingface.co/Qwen/Qwen4-35B-A3B/commit/e45bb9529f2e6c3f4c2c91984926a3e1619f296d) commit `e45bb9529f2e` (`Update MTP weights (1207)`); all quantized NVFP4 routed-expert, FP8 PLE, and main-model weights remain unchanged. <br>

## Training, Testing, and Evaluation Datasets:

### Calibration Data:

Calibration used 512 zero-padding packed samples at sequence length 2,048 drawn from [`nvidia/Nemotron-Post-Training-Dataset-v3`](https://huggingface.co/datasets/nvidia/Nemotron-Post-Training-Dataset-v3), calibrated with `local_hessian` and layerwise QDQ activation propagation. <br>

### Training Dataset:

RadixArk did not train or fine-tune this checkpoint. Training information is inherited from the upstream [Qwen4-35B-A3B model card](https://huggingface.co/Qwen/Qwen4-35B-A3B). <br>

### Evaluation Dataset:

The model was evaluated on GSM8K, AIME 2025, and Terminal-Bench 2.1. <br>

## Post Training Quantization

The routed experts across all 40 MoE layers use NVFP4 W4A4 quantization with group size 16 — 30,720 linear entries — with FP8-E4M3 block scales and static per-tensor activation scales. The 128-shard PLE n-gram embedding (`model.language_model.layers.1.ple.ple_embedding.ngram_embedding`) is quantized to FP8-E4M3 with a scalar weight scale.

All attention components (Gated DeltaNet linear attention and Qwen Sparse Attention including the indexer), hyper-connections, shared experts, routers, norms, token embeddings, `lm_head`, the vision encoder, and all 31 MTP/NextN tensors retain source BF16/native precision byte-for-byte (1,258 unchanged tensors in total). The KV cache is not quantized. Checkpoint weight size is reduced from 113.6 GB (33 shards) to 46.9 GB (11 shards).

## Usage

The following SGLang configuration uses two NVIDIA Blackwell GPUs:

```sh
python -m sglang.launch_server \
  --model-path RadixArk/Qwen4-35B-A3B-NVFP4 \
  --trust-remote-code \
  --tp 2 \
  --qsa-indexer-dtype fp8_e4m3 \
  --linear-attn-prefill-backend flashinfer \
  --linear-attn-decode-backend flashinfer \
  --mamba-ssm-dtype bfloat16 \
  --speculative-algorithm NEXTN \
  --speculative-num-steps 3 \
  --speculative-eagle-topk 1 \
  --speculative-num-draft-tokens 4 \
  --reasoning-parser qwen4 \
  --tool-call-parser qwen4 \
  --host 0.0.0.0 \
  --port 30000
```

The MTP layer is retained in BF16, so NEXTN speculative decoding works out of the box. For thinking-mode generation, recommended sampling parameters are `temperature=1.0`, `top_p=0.95`, `top_k=20`, and `min_p=0.0`. For other deployment topologies and hardware-specific configurations, see the [SGLang Qwen4-35B-A3B cookbook](https://docs.sglang.io/cookbook/autoregressive/Qwen/Qwen4-35B-A3B).

### Evaluation

The benchmark results below were produced with this NVFP4 checkpoint on 2× NVIDIA GB300 GPUs using SGLang (`TP=2`, NEXTN 3/1/4).

| Benchmark | Evaluation protocol | NVFP4 Score | BF16 Reference |
|---|---|---:|---:|
| GSM8K | 200-example subset, thinking mode, `max_tokens=16384`, `temperature=0.0` | **98.5% (197/200)** | 99.0% (198/200) |
| AIME 2025 | 30 problems × 2 rollouts, thinking mode, `max_tokens=32768`, `temperature=0.6` | **88.33% (53/60)** | 88.33% (53/60) |
| Terminal-Bench 2.1 | 89 tasks × 4 repeats, `mini-swe-agent 2.4.6`, `max_tokens=131072`, `temperature=1.0`, `top_p=0.95`, `top_k=20`, `reasoning_effort="high"` | **66.57% avg@4 (237/356; pass@4 79.78%)** | — |

On GSM8K, NEXTN speculative decoding achieved an average accept length of 2.88 (2.42 on Terminal-Bench 2.1). All reported evaluations were text-only.

## Model Limitations:

The base model may generate inaccurate, incomplete, irrelevant, biased, or otherwise undesirable responses. Developers should evaluate the model for their intended use case and apply appropriate safeguards.

## Ethical Considerations

RadixArk believes trustworthy AI is a shared responsibility. Developers should ensure that use of this model complies with the upstream license and meets the safety, privacy, and reliability requirements of their application.
