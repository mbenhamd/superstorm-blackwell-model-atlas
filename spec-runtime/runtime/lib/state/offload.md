[Home](../../../README.md) · [State dependencies](../plan/lifetimes.md) · [Session evidence](../../../research/frontier/agent.md)

# Price a paused session before assigning it a tier

The external blueprint models 128 independent sessions at 120,000 positions each, of which 24 are decoding and 104 are paused. A statement that shared memory is about 240 GB is not a reservation of pinned, NUMA-local RAM. Even granting 240 GiB to a hypothetical host tier, the proposed whole-session policy cannot retain all 104 paused histories in these examples.

## Recompute the working set

Assume one byte per KV element, no sharing, no sharding duplication and exact position counts. Do not mix decimal GB and GiB. Logical checkpoint and index costs below are explicit exclusions where applicable.

| Example | Payload basis | 128 histories | 104 paused |
| --- | --- | ---: | ---: |
| Qwen3.8-27B attention | 32 KiB × 120,000 | 468.75 GiB | 380.86 GiB |
| Qwen with one compact FP32 recurrent snapshot and BF16 convolution history each | Previous row + 146.8125 MiB per history | 487.10 GiB | 395.77 GiB |
| Gemma 4 31B materialized pairs | 40 KiB × 120,000 + a 400 MiB complete local window | 635.94 GiB | 516.70 GiB |
| GLM-5.3 illustrative latent and rotary payload at one byte each | 78 × 576 × 120,000 bytes, excluding indexers and scales | 642.70 GiB | 522.19 GiB |

These figures do not assert that a real allocation fits. See [model inventory](../../../models/portfolio.md) and [Gemma layout](../../../models/gemma4/contract.md). Real byte peaks also include pinned staging, page rounding, graph storage, metadata, active working sets and simultaneous source and destination copies. A model's storage precision does not establish its state precision. If discarding local ring data, price the reconstruction and eligibility change.

The Qwen example affords only floor(240 / (380.859375/104 + 146.8125/1,024)) = **63** complete paused histories at that hypothetical ceiling, before overhead. The same bound in decimal 240 GB falls to **58**. Preserve sharing when the lineage and authorization permit it. Use the actual committed resident payload for production estimates.

## Choose a transfer unit by shared lifetime

Keep rapidly consumed layer data in the layout used by the provider. For the host candidate, pack only groups with compatible lifetime, transfer direction and restore dependencies. A 64-position Qwen FP8 KV block is 2 MiB. A 146.8125 MiB recurrent snapshot is about 73.4 times larger. Attaching an independent snapshot to every block would add 1,875 × 146.8125 MiB, about 268.82 GiB for **one** 120,000-position history. Store sparse restart anchors separately and reference them from a manifest.

Each transfer record names the epoch, logical interval, source and destination generation, state groups, representation, committed boundary and expected completion evidence. Keep its source lease until the last copy read. Destination bytes become readable only after validation and visibility. Do not publish a recoverable boundary until every dependent group is present or covered by an approved replay schedule. A failed transfer cannot destroy the last validated copy.

## Tiered eviction, duplication, Landlord aging and commitment levels

Moving state across GPU HBM and host DRAM introduces three distinct eviction actions that must be priced differently ([Premix §§4.3, 4.5, 6.3 and 7](../../../research/frontier/premix.md)):

| Tier action | What is at risk | Pricing rule |
| --- | --- | --- |
| Demote GPU object to host | Future reload latency only | A single recurrent state can move to host while its full-attention KV stays on GPU |
| Discard last host copy | Loss of a usable restore point | Price by fallback recomputation across dependencies; avoid dropping prerequisites of retained restore points |
| Reclaim orphan object | No surviving restore point depends on it | Reclaim first, strictly subject to active [leases](lease.md) and in-flight transfers |

**Avoid silent GPU/host duplication.** Demotion requires free host space; if host DRAM is full, the host victim policy must run first. Retaining duplicate copies of hot GPU objects in a smaller host tier starves older paused sessions: in [Premix §6.3](https://arxiv.org/html/2612.17776v1#S6.SS3), disabling duplicate reclamation consumed **64% of host capacity** and reduced throughput by **29%**. Conversely, a strictly exclusive policy can thrash PCIe bandwidth if a hot object bounces back and forth. Measure unique versus duplicate host bytes and exposed reload time explicitly.

**Landlord credit aging.** For an eligible unreferenced set `U`, assign each usable object credit from its conditional recovery cost (renewed on access or insertion) and age credits in proportion to byte footprint under pressure:

```text
delta     = min(credit[i] / bytes[i] for i in U)
credit[i] = credit[i] - delta * bytes[i]
```

An object reaching zero becomes a victim. Under uniform recovery price per byte this reduces to recency ordering; under heterogeneous hybrid sizes, a large high-recovery object can outlive a smaller cheap one. In Premix's ablation, replacing calibrated prices with constants cost **22% throughput**. Because conditional recovery cost is distinct from future revisit probability, combine credit aging with queue hints across **three commitment levels**:

1. **Running plans** hold hard execution pins and cannot be reclaimed until final use completes.
2. **Queued plans** attach soft references to anticipated dependencies, guiding prefetch order and eviction priority; if every eligible victim is referenced by queued work, prefer the object whose next planned use is farthest away. In Premix's overload stress test (half GPU memory, load 13% above target), removing queue hints multiplied mean TTFT by **4.9×** and P99 TTFT by **3.1×**.
3. **Idle objects** compete solely under credit aging.

**Lower-complexity staged baseline.** Before implementing a full multi-tier dependency planner, test the three simpler rules evaluated in [Premix §7](https://arxiv.org/html/2612.17776v1#S7): (1) demote idle recurrent states to host early without keeping HBM duplicates when reload is economical, (2) thin older unbranched snapshots logarithmically via `p - q >= (T - p) / 2` with fork exceptions ([recurrent state](recurrent.md)), and (3) evict coherent tails (grouping a latest checkpoint with its exclusive trailing KV using saved compute as credit while respecting sibling shares). On Premix's single-replica Qwen3.8-27B B200 setup against vLLM 0.34.0, those three rules combined reached 1.12–1.22× throughput (versus 1.32–2.04× for full Premix) and retained 70–83% of the full system's mean-TTFT reduction. Those numbers apply to Premix's vLLM 0.34.0 baseline and must be tested individually against tuned vLLM 0.35.0 and SGLang 1.0.0. Verify the Landlord aging and thinning mechanics in [check_hybrid_restore.py](../../../tests/check_hybrid_restore.py).

**Incremental `<0.4 ms` data structures and node-level ownership.** Implementing dependency-aware eviction inside a sub-millisecond step budget requires four structural constraints ([audit](../../../research/frontier/deep-research-2026.md), [candidate Lean & C++23 checks](../../../tests/hybrid_formal/README.md)): (1) allocate `RadixGraph` nodes in a contiguous arena to avoid pointer-chasing cache misses, (2) maintain an incremental inverse map (`PhysicalRangeId -> affected RestorePointIDs`) so invalidations cascade across `derives` edges before freeing a range, (3) sample eviction menus from a bounded staging queue of zero-refcount/tombstone candidates (deferring recursive radix path compression off the critical ITL path), and (4) on multi-replica nodes (such as 4× TP2 on 8 GPUs), introduce an explicit node-level shared-host tier owner above single-replica `sr_state` to coordinate cross-replica pin/transfer leases and prevent GPU/host duplication waste.

## What to compare

1. **Local control.** No offload, timed retention, then bounded local-host retention. Compare checkpoint anchors under identical byte and pinning budgets.
2. **Layout control.** Compare per-layer transfers, packed same-lifetime groups and a transposed pack. Charge kernel time, occupied copy engines, fabric contention, pinning and reverse conversion. Verify inverse layout and scales.
3. **Prefetch control.** Compare demand-only to early restore, including no-return tools and synchronized returns. Track unused restored bytes and the exposed wait for the slowest required group. Never assume a transfer completes before the next layer without evidence.
4. **Peer and storage.** First measure an observation-only directory. Compare peer restore or disk only where a reachable state exists and cost can beat local replay. A capacity claim needs an actual mount, host allocation, live bandwidth and failure policy. Keep service traffic isolated from unqualified storage paths.

If prompt changes dominate, moving old state cannot help. If returns are dense and already local, a second copy may only consume bandwidth. Score complete sessions, tail compliance, host pressure and total GPU-hours, including the serving cost imposed on neighbors.
