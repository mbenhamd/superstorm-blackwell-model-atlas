[Home](../../README.md) · [Portfolio](../portfolio.md)

# Gemma 4 31B IT shares a projection but stores two values

**Decision.** Start with separate materialized keys and values. A compact representation needs a new attention read path, its own numerical qualification and a separate cost model. Treat tensor parallelism above four ranks as a replication decision. These conclusions concern the [published 31B IT text decoder](https://huggingface.co/google/gemma-4-31B-it/raw/main/config.json). Check the deployed revision, tokenizer, multimodal expansion and provider before admission.

## Trace one full-attention head

The text configuration has 32 query heads and 60 layers. Each group of six ends in a global layer. The other five use local attention. No layers borrow KV from earlier layers (`num_kv_shared_layers = 0`). The global branch uses proportional RoPE with a partial rotary factor of 0.25. The local branch uses its own default rotation. The following calculation assumes causal text. The configuration also specifies bidirectional vision attention.

| Layer group | Count | KV heads × width | Coverage | Source of V |
|---|---:|---:|---|---|
| Local | 50 | 16 × 256 | Window 1,024 | Independent projection |
| Global | 10 | 4 × 512 | Full history | Same raw projection as K |

In [Transformers, Gemma4TextAttention](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/gemma4/modeling_gemma4.py#L1135-L1225), `attention_k_eq_v` suppresses the global value projection. Let z denote the raw head output, and u = z / √(mean(z²) + 10⁻⁶). The [normalizer](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/gemma4/modeling_gemma4.py#L196-L214) computes in FP32, applies a learned gain only when enabled and casts back. Ignoring rounding for the equation,

- V = u
- K = RoPE(position, learned gain × u)

Both tensors then enter the cache. At position zero with a gain of two in one nonzero lane, that key lane already differs from its value lane. Away from zero, rotation alone can separate the two even with unit gains. A kernel reading the rotated key as its value is incorrect.

[vLLM v0.35.0 loads the K weights into both projection slots](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/gemma4.py#L94-L123), then [separately normalizes K and V and rotates only Q and K](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/gemma4.py#L595-L613). Its [default state byte calculation](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/kv_cache_interface.py#L490-L515) adds key and value widths and permits layout overrides and padding. No particular backend allocation follows from the model flag alone.

## Reconcile the 237,000-position estimate

Use one live sequence at TP1. Assume all 237,000 positions remain addressable in one context. A campaign’s cumulative token count may give a very different answer. Let b be bytes per element. A dense storage control assigns all positions to every layer. The windowed plan reserves 1,024 local slots. Payload in bytes equals

- Global pair = 10 × 4 × 512 × 2 × 237,000 × b.
- Local pairs = 50 × 16 × 256 × 2 × 1,024 × b.
- Dense control = (40 + 400) × 1,024 × 237,000 × b.

| Representation | Global GiB | Local GiB | Total GiB | Dense BF16 divided by total |
|---|---:|---:|---:|---:|
| Dense BF16 control | 18.0817 | 180.8167 | 198.8983 | 1.00× |
| Windowed BF16 pairs | 18.0817 | 0.7813 | 18.8629 | 10.54× |
| Windowed FP8 pairs | 9.0408 | 0.3906 | 9.4315 | 21.09× |
| FP8 single global source with reconstruction | 4.5204 | 0.3906 | 4.9110 | 40.50× |

Rounded components may differ from totals. The supplied **39.2×** does not follow from either pair of endpoints. The 4.9110 GiB estimate assumes a different kernel. Isolating that change at equal FP8 precision and equal window policy gives at most **1.92×** in this payload comparison. Dense BF16 is a counterfactual, with no evidence of deployed engine behavior. All rows exclude scales, metadata, page rounding, graph padding, tentative writes, replication and scratch. A W + 256 local ring adds another **100 MiB** at FP8. Charge the real high-water mark, including readers of older versions.

### What would make one source viable?

Store the raw global projection and recompute both normalizations and RoPE on read, or store normalized u and reconstruct K. The second option changes rounding because the learned gain ordinarily precedes the output cast. FP8 adds scale selection and rounding. Position, gain, rotary convention and quantization schema must accompany the representation. A cache imported from another layout requires a validated conversion. Measure reconstruction instructions, actual HBM reads across query heads, extra scratch and end-to-end sessions completed under latency limits. An expanded scratch copy can erase the capacity gain.

## Test tensor parallelism as a placement problem

The [vLLM attention constructor](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/gemma4.py#L440-L450) requires query heads to divide evenly across ranks. KV heads can be split when divisible or [replicated when ranks are a multiple of head count](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/linear.py#L1146-L1157). With contiguous query groups and materialized FP8 pairs, the following placement satisfies these checks.

| TP | Q / rank | Local KV / rank | Global KV / rank | Payload GiB / rank | Aggregate GiB |
|---:|---:|---:|---:|---:|---:|
| 4 | 8 | 4 | 1 | 2.3579 | 9.4315 |
| 8 | 4 | 2 | 1 replicated twice across the group | 2.3090 | 18.4723 |

At TP8, ranks 0 and 1 need global KV head 0 for their disjoint groups of four queries. Map ranks 2 through 7 in pairs likewise. The global bytes per rank stay flat. Weight savings, other layers, kernels, communication and placement determine viability. These checks disprove a universal TP ≤ 4 bound. They cannot certify TP8 on either target.

## Acceptance fixtures on B300 and MI355X

1. **Semantic split.** Exercise nonuniform gains, unit gains, position zero and a rotated pair at a large offset. Compare K, V, attention outputs and logits to the pinned reference. Run a deliberately aliased read as a negative control. Verify that local V changes when only the local value projection changes.
2. **Retention.** Compare full recomputation with chunked prefill and decode at lengths 1,023, 1,024 and 1,025, then across several wraps. Include a chunk spanning a wrap, rejected drafts and a paused tool call. Reuse an overwritten slot only after all readers retire. A resumed request needs a saved local tail or a proven replay plan, even when all global pages survived.
3. **Placement.** Compare gathered outputs at TP1, TP4 and TP8 where supported. Check query-to-KV ownership, replica contents, physical bytes per rank and independent release of replicas. Report an unsupported combination separately from numerical failure.
4. **Precision.** Freeze tolerances and the session quality gate before evaluating FP8. Compare materialized and reconstructed layouts at matched precision. Keep the two-tensor path if reconstruction fails quality, loses goodput or moves the peak to scratch.
