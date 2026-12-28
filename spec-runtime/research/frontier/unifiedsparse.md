[B300 experiments](b300-kv.md) · [Atrium](atrium.md) · [RetroInferV2](retroinfer.md) · [Attention merge](../../bench/attention-merge.md)

# UnifiedSparse and the cost of a remote token on every step

**28 December 2026 · P0 A and B · Research.** [UnifiedSparse, arXiv record](https://arxiv.org/abs/2612.15197), v2, 14 December, first posted 9 December · [Paper](https://arxiv.org/pdf/2612.15197v2) · [Design](https://arxiv.org/pdf/2612.15197v2#page=5) · [Sensitivity and ablations](https://arxiv.org/pdf/2612.15197v2#page=10).

**Use prefill memory only when decode is short of capacity and sparse retrieval can meet the step deadline.** Prefill (P) retains cold prompt pages for a paired decode worker (D). These pages are part of a live request. By contrast, [Atrium’s parked history](atrium.md) can be discarded and recomputed at a later return. A single physical pool cannot promise the same bytes to both.

## Why the direction of traffic changes the decision

When D cannot admit a finished prompt, the handoff stalls and P must keep that prompt live. Lending space on P to D can **reduce peak occupancy on both sides** if it eliminates the stall. For GLM-5.1 at concurrency 40, [Figure 12](https://arxiv.org/pdf/2612.15197v2#page=10) reports these figures against vLLM-DP8.

| Metric | DP8 | UnifiedSparse | Why to record it |
| --- | ---: | ---: | --- |
| Decode p99 KV occupancy | 81.7% | 62.0% | Stranded capacity on other ranks cannot serve the full rank. |
| Prefill p99 KV occupancy | 93.4% | 87.8% | Compare new cold storage to space released by shorter backpressure. |
| p90 handoff stall | 15.5 s | 0.91 s | Queueing and retained completed prompts can dominate time to first token. |

The p99s pool per-rank samples. The authors report mean prefill space blocked by handoffs of 14.3% on DP8 and mean cold storage of 25.6% with pooling. Mean components cannot be subtracted to predict a p99. Parallel layout changes here too. Use the paper’s non-pooled PP2 × TP4 control to isolate pooling within a layout.

## One layer, from placement to the final read

1. **Place per layer.** Use prefill access statistics to pick hot pages independently at each sparse layer. Keep the indexer, sliding window, new KV and hot pages on D. Cold pages stay on the paired P. If a standalone prefill worker processed the prompt, its cold pages must first land on a paired worker. Corresponding ranks need a shared NVLink domain.
2. **Decouple physical blocks.** Logical page A can be hot only at layer 1 and B only at layer 2. A cross-layer allocation can leave holes at both ends. [Figure 7](https://arxiv.org/pdf/2612.15197v2#page=6) maps each layer separately, swaps hot and cold pages into the existing slots and updates only changed entries of persistent GPU page tables. Charge host bookkeeping, device tables and synchronization as well as payload.
3. **Choose transfer granularity.** [Equations 1–2](https://arxiv.org/pdf/2612.15197v2#page=7) maintain `heatₜ = 0.7 × heatₜ₋₁ + selected entries on page`. A cold candidate needs at least 1.5× the victim’s heat. At most four swaps per request, layer and step limit writeback. Remaining selected tokens check the local pages and a bounded token buffer (1,024 entries in the ablation) before a remote pull. Scattered single-token accesses need not displace whole pages.
4. **Overlap and merge.** A D-side kernel coalesces selected rows and pipelines remote reads while local attention runs. In the paper’s TP4 multi-head latent attention (MLA), four ranks need the same missing rows. Hardware multicast avoids four source reads when the destinations and selections agree. Compute attention on fetched rows and merge the two partitions using their log normalizers. A repeated row across local pages and the token buffer must contribute only once.
5. **Order the writeback.** [Figure 9](https://arxiv.org/pdf/2612.15197v2#page=7) gates overwrite on outstanding reads. Force a late peer read, promote the source, then attempt to write the victim into that source slot. Keep the old physical range protected until the last reader is ordered or finished. Check tables, completion tokens and exact selected positions through abort, partial acceptance and rollback against the [local state rules](../../runtime/lib/state/last-use.md).

The approximation in [Equation 3](https://arxiv.org/pdf/2612.15197v2#page=8) is for **time**. The intended computation preserves the model's native sparse selection. For local work L and concurrent retrieval R, layer time is approximately `selection + max(L,R) + remote attention + merge`. The uncovered transfer is `max(0,R−L)`. Even perfect overlap leaves remote attention and merge. Measure the sum of uncovered time over layers on the critical rank. For two layers with (L,R) in µs of (20,5) and (5,20), equal totals conceal 15 µs of stall in the second layer.

## Where the paper found an operating point

[§5–6](https://arxiv.org/pdf/2612.15197v2#page=8) describe an extension of vLLM 0.25.0 with over 55,000 lines of code. PP splits layers into pipeline stages, DP distributes requests, TP splits tensor operations and EP distributes experts. The symmetric test uses **32 H20-3e GPUs** in four eight-GPU nodes, 16 P and 16 D. Each of two pairs spans two nodes with PP2 × DP4 prefill and PP2 × TP4 decode, matching pipeline stages within a node. All arms use FP8 KV and a separate 600 GB/node MooncakeStore prefix cache. HiSparse adds a 64 GiB/rank host tier. DP8 × EP8 avoids TP replication of latent KV. TP4 offers the matched layout without pooling.

The closed-loop AgentX subset excludes short and sub-agent requests and clips turns to each model’s context limit. Each concurrency runs for 30 minutes. [Figure 10](https://arxiv.org/pdf/2612.15197v2#page=9) counts aggregate **output** tokens/s from requests meeting both the 25 ms inter-token latency (ITL) target and the stated time-to-first-token (TTFT) limit. The reported metric does not establish a per-request p99 gap rule. Resolve the scoring implementation before comparing with [VelServe](velserve.md).

| Reported configuration | Mean input / output | TTFT limit | Peak goodput vs DP8 |
| --- | ---: | ---: | ---: |
| DeepSeek-V3.2, FP8, MTP k=1 | 135K / 1.2K | 15 s | 1.49× |
| GLM-5.1, FP8, MTP k=1 | 149K / 1.2K | 15 s | 1.59× |
| Mistral-Large-4, NVFP4, DSpark k=3 | 512K / 2.3K | 30 s | 1.77× |

On GLM with tighter **18.75 ms / 11.25 s** limits, [Figure 11](https://arxiv.org/pdf/2612.15197v2#page=10) reports 5.30× over HiSparse, 1.45× over DP8 and just **1.24× over TP4**, the strongest control there. At low memory pressure the cost of pulling remote entries can outweigh additional capacity. These peaks use each configuration's best concurrency.

[Figures 13–15](https://arxiv.org/pdf/2612.15197v2#page=11) separate three decisions.

- **Capacity versus misses.** On GLM, static placement with a token buffer misses 12.7%. Adding bounded promotion lowers this to 6.0%. Raising hot residency from 12% to 40% then reduces misses to 1.2% but drops maximum decode concurrency from 23.6 to 13.6, a **42.4% loss**. The lowest miss ratio is a poor tuning objective in isolation.
- **Interference.** At concurrency 40, transfer across 78 layers takes 1.83 ms for HiSparse over PCIe, 1.04 ms with quiet NVLink prefill and 1.21 ms with competing prefill. Busy prefill costs 16.3% over quiet. Measure exposed step time separately to find how much of that transfer the GPU hides. Isolate multicast from changes in payload, rank layout and local overlap.
- **Placement under bursts.** In a separate 40-GPU, 3P2D Mistral test, routing by headroom lowers p90 TTFT from 96 s to 51 s. [§4.3](https://arxiv.org/pdf/2612.15197v2#page=7) spills requests with a large reusable prefix relative to a short new tail when paired P is constrained. Such requests need many pinned bytes but little fresh compute. Sending all of them to standalone workers instead creates a queue there. Reserve space for the eventual cold landing before dispatch.

## What to verify on B300

First show that a colocated baseline actually stalls on **decode memory**. Compare an eligible split vLLM control under KServe with the same weights, KV precision, parallel layout, budget and native selections. Measure remote selected rows and source bytes, duplicate fetches across ranks, page swaps, buffer hits, table update time, overlap and the worst arrival-to-handoff delay. Stress simultaneous prompt bursts, collectives and speculative rollback. If the cold set is large but mostly read every step, favor the local control. The [B300 plan](b300-kv.md) separates topology feasibility from operator correctness.

The paper describes a custom implementation. No standalone author repository or matching public fork was located in the paper and repository searches on 28 December. The [benchmark project](https://github.com/SemiAnalysisAI/InferenceX/tree/3aaeaa10d71ebf308435013ee8a91caf0d02ff65) supplies context for AgentX. The implementation revision, filtered traces, kernel support and exact scoring code remain open. See `SR28-USP-ABS`, `SR28-USP-PDF` and `SR28-INF-README` in `evidence/sources.json`.
