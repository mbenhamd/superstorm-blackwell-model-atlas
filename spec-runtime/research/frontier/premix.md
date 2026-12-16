[Research register](../SOURCES.md) · [Interactive example in French](reprise.html) · [Decision](../../adr/0005-local-retention.md) · [Protocol](../../bench/restore-study.md)

# From a prefix match to a usable continuation

**Research review · 16 December 2026.** A prefix index tells us where two requests still agree. It cannot manufacture the state required to resume there. Sillage already has an exact lookup on supplied records. The new design question is which complete continuations remain after a proposed memory withdrawal.

## Three operations with different outputs

| Question | Mechanism | Output used by the next step |
| --- | --- | --- |
| Where do the attention bytes live? | [PagedAttention](https://arxiv.org/abs/2309.06180) maps logical KV blocks to physical blocks. The allocation can be sparse. | A block table and physical references. |
| Which prefix is shared? | [RadixAttention](https://arxiv.org/abs/2312.07104) indexes shared token prefixes. A branch can split a compressed edge. vLLM also supports [hash-based prefix caching](https://docs.vllm.ai/en/v0.35.0/features/automatic_prefix_caching/). | Candidate histories for one compatible input identity. |
| Where can execution resume? | [Premix, §§2–4](https://arxiv.org/html/2612.17776v1#S3) represents dependencies and recovery paths in RadixGraph. | One compatible alternative at a single depth, with every required physical object or an executable restoration plan. |

These mechanisms can coexist. A tree node is an index entry. A checkpoint is a saved state at an exact boundary. A page is an allocation unit. Confusing the three would let an index split create an impossible recurrent state.

## Read the graph in both directions

For a path with full attention and recurrence, write K₁…K₈ for logical KV blocks and S₄ and S₈ for complete snapshots, including any auxiliary convolution state. At four, require K₁…K₄ and S₄. At eight, require K₁…K₈ and S₈. Removing S₄ leaves eight intact. Removing K₃ destroys both. A sliding window tests its exact trailing interval at **each** boundary. An old gap can leave the window. A gap in full attention persists.

A *requires* relation describes what must coexist for a direct restore. A *derives* relation describes which earlier complete point reduces the work of rebuilding a later object. When the best fallback disappears, the cost changes even for an object still resident. [Premix, §3](https://arxiv.org/html/2612.17776v1#S3) uses such dependencies to price recovery. The online policy ages credits with byte pressure. Applying one fixed cost-per-byte ratio independently to every page would miss shared prerequisites and substitutes.

The [local selector](../../specifications/retention.md) receives the already expanded prerequisites for each alternative. For now it measures the change in the best surviving depth. It implements neither the general derivation graph nor time-based Landlord pricing. On a shared physical page, two requests can lose work while the allocator recovers only one page. On two interchangeable snapshots, the two individual losses can both be zero while their joint loss is positive. See the [executable witnesses](../../formal/SpecRuntime/KVCache/Retention.lean).

### What a returning request actually needs

1. **Check identity.** Resolve tenant authority, artifact, tokenizer, position, media, adapter, layout and numerical lineage. Respect the cap when the final logits are absent. Compare only exact branches.
2. **Intersect obligations.** All required ranks, attention groups, window tails, recurrent and auxiliary states must agree at the same depth. Continue past a missing intermediate snapshot if another valid alternative survives. A missing independent earlier checkpoint does not necessarily block a later one.
3. **Decide on placement.** A local ready path, a path requiring a copy, and a cold path are distinct plans. A longer remote path can lose its advantage to a blocking copy. Capture actual exposed time and overlapping transfers in separate runs. Preserve an explicit input for any cold fallback.
4. **Commit once.** The policy returns a proposal. The owner checks versions, pins the selected sources, charges all destinations and scratch, and waits for completion before use. Cancellation blocks publication independently of physical retirement. A stale plan never authorizes reuse.

## What was measured

This review checks the 16 December technical note against [Yi Pan and coauthors, Premix v1](https://arxiv.org/abs/2612.17776). Its authors implemented RadixGraph in Rust with a Python integration in vLLM. The engine retained physical allocation and transfer execution. This is relevant evidence for trying an extension before a rewrite. The language of the policy alone did not establish the reported gains.

The authors' production workload contained roughly 189,000 calls in 8,900 sessions. They found 96.4% of input tokens potentially reusable. For their Qwen configuration, a saved recurrent state occupied roughly the KV space of 2,350 tokens. An agent that branches inside its history needs a different placement policy from one that only appends. These are workload and model observations from [§2.2](https://arxiv.org/html/2612.17776v1#S2.SS2). Neither percentage measures reuse in the AIPC service.

**Read the denominator before comparing versions.** [Figure 10 and §6.1–6.2](https://arxiv.org/html/2612.17776v1#S6) count prompt positions of completed requests per second, including positions served from cache. The constraint is a 10-second p99 time to first token on the prefill node in a split deployment. The authors replayed three traces with reconstructed token paths on B200s. The setups were Qwen3.8-27B on two GPUs with one TP2 replica, GLM-5.3-Flash on four GPUs, and Muse Spark Open on eight GPUs. The study selected the best SGLang configuration per workload.

| Denominator in the paper | Mean ratio of Premix input throughput to that denominator | Scope |
| --- | ---: | --- |
| vLLM 0.34.0 | 2.8× | Compared to the authors’ hybrid, prefix-cached and CPU-offloaded setup |
| SGLang 0.5.23 | 7.1× | Includes HiCache and unified-memory support in the study |
| Marconi on vLLM | 3.3× | Their FLOP-aware configuration |

[Figure 12](https://arxiv.org/html/2612.17776v1#S6.SS3) reports **fractions of full Premix throughput left** when removing the hierarchy (53–73%), coordinated scheduling (64–98%) or applicable replica routing (32–74%). Each row removes one component from the full system. Do not add the differences or credit a local eviction algorithm with the multi-replica gain.

[Figure 16](https://arxiv.org/html/2612.17776v1#S7) is the relevant one-replica comparison. The authors moved idle states down a tier, spaced out older snapshots with branch exceptions, and evicted coherent tails. That **combined** variant achieved 1.12–1.22× the vLLM baseline, versus 1.32–2.04× for full Premix. Test the three contributions separately in our environment. None of these numbers measures first output at the client, decode speed, the revised upstream versions, Sillage or either target GPU.

### What the 9/8 result guarantees

[Theorem 3 and Appendix B](https://arxiv.org/html/2612.17776v1#A2) bound the ratio to the best deterministic online **competitive ratio** for a restricted problem. The analysis assumes a single tier, unit block costs, fixed state size, independent contexts, restricted rewinds and extra capacity for protected states. In the paper's notation, one condition is k − h ≥ 9Λ + 16S. This supplies no 12.5% production latency bound. The separate offline comparison concerns a fixed replay order. KV-03 proves a different finite-menu property without an arrival model.

## Recheck the incumbents before coding

Use the exact [engine control commits](../../bench/engine-controls.md). Each configuration has prerequisites. Inspect the resolved path instead of inferring behavior from a flag.

| Decision | vLLM 0.35.0 at 4cc0dd4 | SGLang 1.0.0 at 168f85b |
| --- | --- | --- |
| Joint validity | [The coordinator](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/kv_cache_coordinator.py#L690-L768) reduces the trial length until the groups agree. It can truncate previously checked full-attention coverage. | [The unified cache](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/mem_cache/unified_radix_cache.py#L697-L729) searches a common path and finalizes component-specific state. |
| Capture | [Match granularity](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/config/cache.py#L204-L218) and [retention](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/config/cache.py#L289-L322) differ. Zero interval keeps semantic checkpoints. Supported periodic and junction modes need separate trials. | [Level 2](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/docs/docs/advanced_features/hybrid_cache_checkpoints.mdx#L7-L23) favors forks and ends on eligible models. Level 3 adds chunk and decode tracking. Some windowed recurrent models still checkpoint each chunk. |
| Victim choice | [Free queue priorities](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/docs/design/hybrid_kv_cache_manager.md#L198-L213) protect the previous turn and identified forks. Older superseded states can lose priority yet remain usable until overwritten. | [state_cost](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/mem_cache/evict_policy.py#L85-L110) reprices recurrent states while full KV retains recency. [joint_lru](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/mem_cache/unified_cache/unified_tree_core_interface.py#L168-L180) needs the eligible unified full/window path, a single window slot and no state slot. |
| What to stress | Use one-turn rollback and two forks. Check whether a seemingly evicted state was actually overwritten. | Compare append, an unexpected interior edit and the same workload with the [conditional GLM overrides](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/model_overrides/glm5_next.py#L18-L31). Check the resolved backend. |

### Read adjacent work as alternatives

- [Marconi](https://arxiv.org/abs/2411.19379) motivates admission around valuable branch points. [HiState](https://arxiv.org/abs/2610.41508) asks which older states to retain below the GPU tier. Use them to separate **where to take a snapshot** from **which snapshot survives**.
- [FlashStates](https://github.com/FutureMLS-Lab/FlashStates) is a public implementation reference for hybrid units. Check exact export support before comparing victim policies. A policy cannot preserve a checkpoint never created.
- As observed on 16 December 2026, [vLLM #73790](https://github.com/vllm-project/vllm/pull/73790) was a draft and [SGLang #50233](https://github.com/sgl-project/sglang/pull/50233) was open. Recheck both before a trial. Neither proposal is evidence for behavior in the two pinned releases.

**Decision for Sillage.** Keep correctness separate from performance. The [Lean statement](../../specifications/retention.md) handles complete alternatives and distinct bytes on the local menu. The [C++ comparison](../../tests/conformance/changes/retention/README.md) checks scoped agreement. A matched trial still has to show that any saved replay pays for planning and preserves completion, quality and latency.
