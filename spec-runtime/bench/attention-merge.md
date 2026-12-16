[Home](../README.md) · [Change trials](change-cost.md) · [Operation semantics](../runtime/lib/schema/catalog.md) · [Binary contract](../runtime/providers/binary-contract.md)

# One attention operation, two implementations

**Question.** Can we split the keys for one query and combine the partial results without changing the answer? The following CPU experiment checks one limited case. Reusing an old conversation across requests has different identity, authorization and lifetime requirements.

## A numerical example small enough to audit

One query has attention scores `0, 0, ln(6)` and scalar values `2, 6, 12`. Exponentiating gives weights `1, 1, 6`. The first partition produces 4 with total weight 2. The second produces 12 with weight 6. Their unweighted average is 8. The required result is `(2 × 4 + 6 × 12) / (2 + 6) = 10`.

For larger logits, carry a maximum `m`, the sum `z` of weights shifted by `m` and the shifted weighted-value sum `u`. To combine nonempty partitions, choose their largest maximum `M`. Multiply each partition's `z` and `u` by `exp(m − M)` before adding and divide the final numerator by the final mass. An empty partition contributes nothing. The [divided variant](../tests/conformance/changes/attention/divided.cpp) performs that reduction. The [dense variant](../tests/conformance/changes/attention/dense.cpp) computes one global maximum instead. An equivalent representation uses a normalized output and its log-sum-exp (LSE). See [FlashInfer's derivation](https://flashinfer.ai/2024/02/02/cascade-inference.html).

The [interface](../tests/conformance/changes/attention/attention.hpp) accepts temporary read-only views. The [shared entry point](../tests/conformance/changes/attention/attention.cpp) checks shapes and contiguous non-overlapping coverage of the causal rows through the query. The synchronous caller owns the inputs through return. No pointer survives the call. Output owns its values. There is no queue, GPU submission, alias with output, or device ABI here.

## Compare actual arithmetic from the pinned sources

Use Python 3.10+ with PyTorch, a C++23 compiler and trusted local Git object stores containing the [pinned revisions](engine-controls.md). This optional command is separate from the offline suite.

```sh
python3 -IB tests/conformance/changes/comparer.py /path/to/vllm /path/to/sglang
```

The [runner](../tests/conformance/changes/comparer.py) checks whole-blob SHA-256 digests and extracts two reviewed function definitions by name and line range without importing either server. It feeds identical partial outputs and natural log masses to both PyTorch functions. The [C++ comparison driver](../tests/conformance/changes/attention/corpus.cpp) and its two linked variants receive the underlying scalar keys, one unit query per row and values. The oracle computes each integer-weighted numerator and denominator directly. These are different amounts of work. There is deliberately no timing comparison.

| Source and role | Layout of the log masses | Observed maximum absolute output error against the oracle |
| --- | --- | ---: |
| [vLLM CPU fallback](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/attention/ops/merge_attn_states.py#L9-L68), FP32 | Heads, tokens | 2.12 × 10⁻⁶ |
| [SGLang PyTorch test reference](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/kernels/aot/tests/test_merge_state_v2.py#L12-L44), FP32 | Tokens, heads | 2.12 × 10⁻⁶ |
| Dense and partitioned C++23, FP64 | Scalar query per row. Recompute the mass. | 3.56 × 10⁻¹⁵ or less for each |

**TESTED, bounded CPU inputs only.** The 16 December 2026 run used Apple arm64, Apple Clang 21.0.0, `-O2 -DNDEBUG`, PyTorch 2.15.0 on CPU and one Torch thread. The 97 generated batches cover 409 query/head pairs. The first example gives 10 in all four cases. Limits for the experiment are 10⁻⁵ for the FP32 examples and 2 × 10⁻¹¹ for the FP64 examples. These values do not qualify another distribution, model or device. Different arithmetic and dtypes rule out any ranking by accuracy here.

**A negative control that shape checks miss.** With two tokens and two heads, both axis orders fit a 2 by 2 matrix. At token 0, head 1, the prefix and suffix have masses 1 and 9 with outputs 0 and 10. Our deliberately miswired adapter passes the transposed cell's masses 9 and 1. The result changes from 9 to 1 without a shape error. This fault was injected in the comparison code. The upstream implementations use their own conventions.

**A second negative control checks units.** Use masses 1 and 4 and values 0 and 10. Passing log₂(4) = 2 as a natural logarithm produces about 8.808 in both helpers. Converting to ln(4) recovers 8. This tests adapter arithmetic, independently of the axis order.

The separate [C++ verification](../tests/conformance/changes/attention/tests.cpp) checks 400 generated queries, every two-way cut including empty partitions and tails of four-row tiles. Bounds are 256 source rows, 128 coordinates per head, finite visible Q and K up to 1,024 in magnitude and V up to 64. One vector beyond those limits is `[10¹⁶, −10¹⁶, 1]` with equal weights. Changing reduction order can lose the final unit. Both variants reject the out-of-domain example. A valid input does not establish a universal floating-point error bound.

## Change the implementation without losing the contract

Before binding the [prepared region](../runtime/lib/plan/selection.md), identify the query, causal origin, logical positions, head mapping, score scale and mask. At the provider boundary check axes, strides, log base, accumulation type, empty-row convention, aliasing and temporary storage. A normalized output with a base-2 log mass is incompatible with a merge expecting natural logs until an explicit conversion is prepared. Charge that conversion. A split must not append the same KV entries twice.

Prefer private intermediate data within a qualified region. If an intermediate crosses a provider or process boundary, version its descriptor and verify the consumer. Rebuild the plan and invalidate captures on any affected layout, binding, workspace or lifetime change. An unsupported combination must use a qualified compatible path or fail before issue. Preserve cancellation and retired-buffer obligations if submission may have occurred.

| Existing implementation | Concrete check for the pilot |
| --- | --- |
| [vLLM FlashAttention merge](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/attention/backends/flash_attn.py#L1673-L1734) and [SGLang split decode reduction](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/kernels/ops/attention/decode_attention.py#L964-L1015) | Check context partition, mask, head order, last tile, partial masses and scratch. The host runner did not execute either GPU path. |
| [vLLM segmented capture](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/compilation/breakable_cudagraph.py#L3-L21) and [SGLang eager callbacks](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/model_executor/runner_backend_utils/breakable_cuda_graph/breakable_cuda_graph.py#L269-L301) | Replay the same operations first. Capture can cut host submission overhead while preserving multiple device kernels. Count graph misses, memory held and cold preparation. |
| [vLLM residual plus RMSNorm](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/compilation/passes/fusion/add_rms_fusion.py#L37-L48) and [SGLang batch-invariant fusion](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/batch_invariant_ops/batch_invariant_ops.py#L1275-L1324) | Check every consumer of the residual. Measure eliminated intermediates separately from host launches. |
| [vLLM FlashInfer MoE expert region](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/fused_moe/experts/flashinfer_moe_ep.py#L145-L161) and [SGLang persistent attention](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/kernels/ops/attention/decode_attention.py#L1771-L1804) | Name the covered operations and supported device. Persistence alone says nothing about how many distinct operations are fused. |

Hold one complete region fixed for comparison. Start with direct launches, replay those kernels, add one qualified fusion with and without replay, then try a multi-operation persistent implementation if the trace warrants it. A graph may contain a fused kernel. Track idle time on the critical path, memory traffic, synchronization, register spills, occupancy, graph availability and client stalls. Repeat for short and long histories, captured and uncaptured shapes, one and several active clients, cold start and tool returns.

[Mirage Persistent Kernel](https://www.usenix.org/system/files/osdi26-cheng.pdf) evaluates NVIDIA A100, H100 and B200. On MI355X, [AMD's GPT-OSS-120B experiment, figure 3](https://rocm.blogs.amd.com/software-tools-optimization/megakernel-intro/README.html) reports roughly 28% more time per token after deliberately placing each half's weights in the other die's memory with the same binary and output. Hold placement constant before attributing a difference to code. Evaluate B300 and MI355X separately under the [device selection rules](../runtime/providers/device-selection.md). No winner has been measured here.
