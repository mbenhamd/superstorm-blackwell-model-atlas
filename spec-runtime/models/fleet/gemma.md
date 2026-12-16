[Fleet](README.md) · [Gemma state and placement](../gemma4/contract.md) · [Model onboarding](../onboarding.md) · [Operation catalog](../../runtime/lib/schema/catalog.md)

# 20–21 · Two Gemma 4 recipes exercise different reduction rules

**Design decision.** Compile one text and vision graph schema. Specialize its linear operators by where the scales act in the reduction. Both checkpoints quantize activations dynamically. A flag that only distinguishes static from dynamic routes these two rows to the same arithmetic and is insufficient.

## What Red Hat published

| Row and evidence | Weight scales | Input scales at inference | Qualification baseline |
| --- | --- | --- | --- |
| 20 · [FP8-block card](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-block) · [config](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-block/blob/5f5219032b1eff7a928d54a3f89c363ec6d3f57e/config.json) · [config commit ac255bc](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-block/commit/ac255bc2920563b4b0b43da9fa87347505973b31) | Static 128 × 128 blocks | Dynamic groups of 128 features in each row | Grouped partial products with per-block scaling |
| 21 · [FP8-dynamic card](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-dynamic) · [config](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-dynamic/raw/260f2143947c491ee6c2885706df5564d80473b7/config.json) · [config commit 9840c96](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-dynamic/commit/9840c96b882fde8a2bfa8f12dcf72912603e7202) | Static output channels | One dynamic scale per token row | Row and column factors applied to the dot product |

The inspected `compressed-tensors` configurations target linear modules and exempt vision, token embeddings and the output head. Both leave the KV scheme unspecified. Configuration commits identify the file edits observed on 15 December 2026. Both sets of published shard headers were checked. [Row 21 is on hold](configuration.md) because its index omits 410 scale entries. The company's deployed revisions remain unverified. Check actual FP8 formats, scale element types, scale versus inverse-scale convention, zero-range behavior, clipping, target expansion and tied tensors against the [artifact inventory](../../runtime/lib/artifact/weight-bytes.md). The card's approximate memory reduction cannot size a GPU allocation.

Both text stacks specify width 5,376, dense intermediate width 21,504, 60 layers, maximum 262,144 positions, GELU with the PyTorch tanh approximation, tied embeddings and final logit soft cap 30. Compile the exact layer list. Five sliding layers precede each global layer. Preserve the different head widths, rotation rules and masks in the [Gemma contract](../gemma4/contract.md). Bind text and vision separately. The vision configuration has its own encoder and the text mask allows bidirectional vision spans. Test a chunk boundary inside such a span against the full image-aware reference before permitting that split. The wrapper lists EOS IDs 1 and 106 while the inner text configuration declares 1. Resolve the generation and serving stop policy explicitly and test both IDs.

## A minimal lowering test that catches the wrong kernel

Let `X[m,k]` and `W[n,k]` be decoded FP8 values **before** multiplication by their positive dequantization scales. Rows index tokens and output channels. These real-arithmetic equations specify the dependency on scales. The numeric contract additionally specifies the quantizer, partial-sum precision, rounding and output cast.

- **20.** For each 128-wide contraction group `g`, form `P[g] = sum_k_in_g X[m,k] × W[n,k]`. Sum `a[m,g] × b[floor(n/128),g] × P[g]` over groups.
- **21.** Form `a[m] × b[n] × sum_k X[m,k] × W[n,k]`. A fused epilogue may apply the two scales once if the reference's accumulator permits it.

Use one output, two groups, exactly one nonzero lane per group at contraction indices 127 and 128. Set the unscaled products to +1 and −1. With `a = [1,2]` and `b = [1,4]` the block result is **−7**. A reduction that postpones both scales until after summing produces zero. The token/channel case with the same payload and any common finite scale correctly gives zero. Duplicate across output channels 127 and 128 with distinct weight scales, then reorder tokens. This fixture isolates scale indexing from quantizer error. A second fixture must quantize the original floats and compare generated scales and payloads.

### Count the scale inputs before benchmarking

Take one unsharded gate projection `W[21504,5376]` and `M` tokens. Each checkpoint has 115,605,504 FP8 weight values. The block case has `168 × 42 = 7,056` weight scales plus `42M` activation scales. The channel case has `21,504 + M` scales. The crossover is between 352 and 353 tokens.

| M | Block scale values | Channel scale values |
| ---: | ---: | ---: |
| 1 | 7,098 | 21,505 |
| 352 | 21,840 | 21,856 |
| 353 | 21,882 | 21,857 |
| 4,096 | 179,088 | 25,600 |

These counts describe distinct logical factors. They predict neither traffic nor a latency crossover. A kernel can reuse scales, round tiles or avoid writing activations entirely. Time scale reduction, packing, scaled GEMM and the consumer separately, then time the whole fused region. Benchmark single-row decode and the indicated prefill sizes, including 127, 128 and 129 as shape controls.

**Shard rule.** For the down projection, TP8 splits the 21,504 contraction dimension into 2,688 features per rank. Each rank owns 21 aligned groups for row 20. For row 21 a per-token scale over the full input would depend on all eight ranks. Test a large outlier present only on rank 7. A local maximum on each rank and a common maximum define different quantizers. Match the approved oracle's domain. If it is global, compare obtaining the maximum upstream with an explicit cross-rank reduction. If the incumbent uses rank-local scales, record that mode and test the resulting numerical delta. Conversely a proposed split of the 5,376 hidden dimension into eight 672-wide contraction slices would cut through 128-wide blocks. Carry the original group origins and scales or decline that layout.

## What to reuse from the engines

| Evidence at the pinned revision | Design consequence |
| --- | --- |
| [vLLM builds separate activation and weight keys](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/quantization/compressed_tensors/schemes/compressed_tensors_w8a8_fp8.py#L62-L84) and [validates partition shapes](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/quantization/compressed_tensors/schemes/compressed_tensors_w8a8_fp8.py#L115-L158). | Include each scale axis, group origin, sharding scope, output dtype and accumulation contract in plan selection. Select once per shape bucket. |
| [SGLang prepares channel and block parameters separately](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/layers/quantization/compressed_tensors/schemes/compressed_tensors_w8a8_fp8.py#L108-L141) and [conditionally calls a conversion](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/layers/quantization/compressed_tensors/schemes/compressed_tensors_w8a8_fp8.py#L202-L228). Its [DeepGEMM helper](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/layers/quantization/fp8_utils.py#L2593-L2635) can requantize eligible weights and scales in place. | Log the actual branch. A conversion that changes decoded values needs a separate quality result and cache identity. Preserve immutable source bytes. |
| [vLLM merges the MLP projections](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/gemma4.py#L305-L335) and [maps global K into K and V slots](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/gemma4.py#L94-L123). | Preserve each slot's scale map when packing. Hoist a shared input quantizer only if the two consumers need identical payloads, scales and rounding. |

## A narrow candidate optimization for both providers

For the ten global layers, emit Q and one raw K projection, then fork into two normalization paths. Apply RoPE only to Q and the transformed key. Write ordinary separate K and V. This reuses the already specified semantics and leaves the cache layout alone. Compared with a physically duplicated full K projection, the redundant FP8 weight payload is `10 × 2,048 × 5,376 = 105 MiB` across the unsharded model, before scales. At 1,024 new tokens a duplicated BF16 raw projection would also produce 40 MiB of extra logical output across those layers. An implementation that already aliases the weights or elides the duplicate work offers less or no saving. Check generated kernels and allocations first.

On B300 compare a qualified block-scaled path with the same-checkpoint split implementation and isolate any UE8M0 conversion. On MI355X measure the equivalent scale-aware HIP path with the actual FP8 encoding and group layout used on that device. Both providers retain an independent oracle that decodes the original weights and quantizes activations under the selected scheme. Check tensor values before and after the fork, logits, EOS and restored sessions with identical prompts. Measure peak bytes, work per token, visible token gaps and session completions separately for each checkpoint. Reject the fusion if it changes values beyond the predeclared envelope, introduces extra temporary copies or loses to the incumbent's padded GEMM shape. Never exchange prefix state between rows 20 and 21 on graph shape alone.
