[Home](../../README.md) · [Prefix mapping contract](../../runtime/lib/state/mapping.md) · [Earlier memory experiments](../frontier/memory.md) · [Fleet calculation](../../models/fleet/qwen.md)

# Would contiguous KV improve a session with forks?

**Default layout.** Keep explicit page tables as the common control. Test a virtually contiguous layout first on long, poorly shared prefill. Reconsider its use on a returning session only after measuring the cost of the new branch, including partial tails and lost capacity. A shared physical budget can support several layouts. The attention kernel determines whether a lookup disappears.

## Check the denominators before choosing a kernel

| Hypothesis | Evidence from the paper | What remains to test |
| --- | --- | --- |
| Paging costs 12–42% | [vAttention v3, Fig. 2](https://arxiv.org/html/2405.04437v3#S3) studies **prefill** on Llama-3-8B on one A100. It reports slowdowns of up to 37% for FlashAttention-2 and 42% for FlashInfer versus their own non-paged kernels. | Measure each phase at the target shape, dtype, mask and layout. If a latency increases by 42% over baseline, removing that difference saves 42/142 ≈ 29.6% of the slower latency. |
| Up to 1.99× faster decoding | [Section 7.2, Fig. 8 and Table 7](https://arxiv.org/html/2405.04437v3#S7.SS2) compare on vLLM 0.2.7, starting at 16K context over 400 iterations. On Yi-6B, one A100, both FlashAttention-2 variants benefit versus the original vLLM kernel. At batch 16 the layer-summed attention times were 32.3 ms for vLLM, 11.5 ms for paged FA2 and 11.3 ms for FA2 with vAttention. | The two FA2 decode paths were close. Time projection, index selection, expert exchange, attention and return separately before investing in a new allocator for decode. |
| Mapping one iteration early hides the cost | [Section 6.1 and Table 3](https://arxiv.org/html/2405.04437v3#S6) describe a Yi-34B example with 120 map and access pairs at roughly 40 µs per pair. Its prediction assumes one new decode token per iteration. | Force synchronized extent crossings, a speculative verification burst, a new prompt and a delayed worker. Count missed and unused preparations, including the cost of unwinding them. |
| Whole-service advantage | [Section 7.3](https://arxiv.org/html/2405.04437v3#S7.SS3) reports 1.13–1.18× versus paged FA2 in requests per minute on 427 long-context requests with a mean prefill to decode ratio of 356. | Sweep the **uncached** prompt fraction after matching histories. A long prompt with a deep usable prefix can have little prefill left to accelerate. |

The paper's custom smaller allocation units belong to a separate driver experiment. Query properties of the actual installed device, runtime and allocator. One 2 MiB choice below makes rounding visible. It is an input to a calculation.

## A stale architectural limit changes the comparison

The [vLLM 0.35.0 hybrid design note](https://docs.vllm.ai/en/v0.35.0/design/hybrid_kv_cache_manager/) describes a prefix coordinator for two groups and a case where increasing the attention block can exceed 400 tokens. The supplied report treats these as deployment limits. Check the installed code.

* In the pinned [v0.35.0 coordinator, lines 591–669](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/kv_cache_coordinator.py#L591-L669), cacheable block sizes must divide cleanly by the hash unit. Some scratch groups opt out. The code creates a list of lookup groups by policy. Count cache groups, policies and cacheable components separately.
* In [lines 690–791](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/kv_cache_coordinator.py#L690-L791), the two-policy case starting with full attention permits an early exit. Otherwise the implementation reconciles a candidate depth across groups until stable. Grouping and sharding constraints still apply. Use the [three-component restart case](../../runtime/lib/state/restart-sets.md) to test supported plans. Log actual group geometry, effective alignment, usable depth and replay length.
* The same release can [size a physically backed cache by segment](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/worker/extensible_kv_cache.py#L281-L319). [Registration can constrain the chunk geometry](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/worker/extensible_kv_cache.py#L405-L445). Compare against the deployed setting and the best eligible setting. Include the [SGLang layout planner](../SOTA.md) with its actual backing costs.

Use binary units for this example. At BF16, `44 × (3 × 3072 + 48 × 64 × 128) × 2` gives 35,414,016 bytes, or 33.7734375 MiB. Its GQA example at 32,768 positions gives exactly 10 GiB. They describe different hypothetical architectures. Fixed shape per state still multiplies with simultaneous live branches, retained checkpoints and in-flight writes. Size the actual [recurrent history](../../runtime/lib/state/recurrent.md) by representation and lifetime.

## Research that changes the controls

| Evidence | Useful mechanism and disconfirming control |
| --- | --- |
| [vTensor / FlexInfer, §5.4 and §7](https://arxiv.org/html/2407.15309v1) | Maps existing physical chunks into another request's address space. Reproduce the fork against current kernels with the same retained history. Its serving comparison used vLLM 0.4.2 on A100. Measure alignment tails directly. |
| [Asymmetric Virtual Memory Paging, §4 and limitations](https://arxiv.org/html/2605.22416v1) | Tests shifting capacity between KV and fixed states on an RTX 3060. The Python prototype changes counters and page tables over oversized backing. The authors report a 9 GiB peak for a 4 GiB nominal pool. Actual `cuMemMap` integration remained future work. Compare partitioning policies at equal **physical** peak with real kernels. |
| [CoRE and APP, Dec 2026](https://arxiv.org/html/2612.16206v1) | Uses vLLM 0.30.0 and Mooncake 0.3.14. Peer reads can leave two physical copies of one logical block. Compare affinity, peer sharing, tier placement and eviction independently. Measure useful restart depth per resident GiB and transfer latency. A local alias cannot reproduce a remote tier. |

## A fork with a quantifiable cost

Use [row 15, Qwen4](../../models/fleet/qwen.md), TP1. Consider only its main BF16 K and V arrays. Ten layers times two planes give 20 arrays. Each holds two heads of width 256, or 1 KiB per position per array. Retain the immutable parent at depth `b`. Launch `f` concurrent children each appending `a` positive positions. Share complete allocation units and copy the valid bytes of the partial final unit to each private child tail. The parent stays available for another return. No compaction, recompute or cross-child deduplication.

Consider `s` equal storage streams, each with `t` KiB per token and an independently assignable unit of `q` KiB. Let `h, r = divmod(b × t, q)`. The parent pays for `h` full units and one partial unit if `r > 0`. Each child reuses the full ones. Its private range contains `r + a × t` KiB.

```text
occupied_KiB = s × q × (h + [r > 0] + f × ceil((r + a × t) / q))
copied_KiB   = s × f × r
```

Compare three candidate layouts.

* **Planes** use `(s,t,q) = (20,1,2048)`. Each plane is virtually contiguous.
* **Packed** uses `(1,20,2048)`. Adjacent positions contain all twenty planes in token-major order. A mapping can end inside a token. Only consider this if the physical byte split is legal for every read and copy and the kernel accepts the 20 KiB per-layer token stride. Otherwise reject it.
* **Pool** uses `(1,20,1280)`. A logical 64-token block across all planes occupies 1.25 MiB. Independently reusable slots may occupy different physical backing arrays. The formula expresses slot occupancy with enough other rows to consume holes.

| b | f | a | Planes MiB | Packed MiB | Pool MiB | Copied KiB, planes / packed / pool |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 193 | 1 | 1 | 80 | 6 | 6.25 | 3,860 / 1,812 / 20 |
| 2,047 | 2 | 1 | 120 | 44 | 42.5 | 81,880 / 4,056 / 2,520 |
| 2,048 | 2 | 1 | 120 | 44 | 42.5 | 0 / 0 / 0 |
| 2,049 | 2 | 1 | 160 | 46 | 43.75 | 40 / 40 / 40 |
| 2,051 | 2 | 1 | 160 | 46 | 43.75 | 120 / 120 / 120 |

At 193, packed saves 0.25 MiB of occupancy relative to the pool but copies over 90× the tail bytes. At 2,048, a fork with zero copied bytes can still consume an extra 77.5 MiB in planes. Distinguish bytes copied from bytes held.

**Reproduction.** Cross every integer `b` from 0 through 4,096 with `f` in {1, 2, 8} and `a` in {1, 4, 64}. An independent calculation assigned units by identity. For each stream create parent units at byte starts `0, q, … < b × t` in KiB. For each child visit starts below `(b + a) × t`. Reuse a parent identity only when the unit ends at or before `b × t`. Count the union of distinct units. Sum parent bytes in each private child unit for the copy count. This matched both formulas for all 36,873 cases. Planes occupied more than the pool throughout. Packed occupied less in 2,624 cases, the same in 920 and more in 33,329. The grid implies no frequency of real traffic.

These sizes exclude indices, scales, recurrent and convolution histories, graph storage, metadata, handles, unrelated live or idle memory and backing round-up for the entire pool. They are conditional charges to compare layouts. Measure whole-rank committed HBM, available fitting slots and other capacity limits independently. A tiny fork into an empty pool may require a large slab. Neither the attention kernel nor this layout has been qualified on B300 or MI355X.

## Choose a crossover that can fail

Estimate incremental exposed time on one matched trace through drain. For a common contiguous-layout choice let `S` be time saved on the critical path before first fork, `C` the extra preparation and cleanup paid even with no fork, `p` the fraction of cases that fork and `F` the conditional **additional** branch penalty versus the pooled path. With other effects held constant the choice pays when `S − C − p × F > 0`. If `F > 0`, prefer contiguous when `p < (S − C) / F`. If savings correlate with branching, estimate the joint difference by trace. Avoid separately pricing stalls already inside a measured difference.

Illustrative inputs of 360 µs saved, 90 µs fixed and 900 µs per forking case cross at 30%. At 20% the arithmetic saves 90 µs, while at 40% it loses 90 µs. A single delayed rank can still break a tail target. A failed capacity or semantics check removes the choice before timing.

1. In a frozen trace compare pooled, pre-backed contiguous and growing contiguous execution. Match attention semantics, graph coverage, layout where possible, host quota, topology, tokenizer and branch outcomes. Record changed kernels, actual copy routes, map/access/unmap calls, prepared bytes later discarded, queue delays, service misses and last-use lag.
2. Run the same crossing with full aliases, copied tails and the [split attention alternative](../../runtime/lib/state/mapping.md). Inject a missing recurrent boundary and a stale replay binding. The first requires earlier recovery, the second keeps the mapping charged. Verify numerics versus fresh execution for both children and the untouched parent.
3. On each vendor run [paired trials](../../bench/statistics.md) with causal [session traffic](../../bench/agent-study.md), fresh background requests, multimodal bursts and distributed progress. Require a reproducible gain in correct sessions per GPU-hour under the protected service limits. Retain pooled execution on inconclusive results or if packing and placement alone explain the improvement. The optional provider path must preserve the same observable semantics as the control.
