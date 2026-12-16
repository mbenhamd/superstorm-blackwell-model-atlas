[Fleet](../../models/fleet/README.md) · [576 analytical cases](../../bench/evidence/expert-shapes.csv) · [EP8 study](../../bench/moe-study.md) · [Transport](../collectives/fabric.md)

# Price the slowest expert rank after packing

**Proposed decision.** Keep logical routing in the model recipe. Pass a validated placement table and a bounded choice of legal packing layouts to the provider. Evaluate the complete layer with observed rank histograms. Two requests with the same model, length and number of routes can require very different packing decisions. A smaller total does not necessarily shorten the critical path.

## A counterexample using GLM-5.3

Take one routed layer of [05–08](../../models/fleet/glm.md). Partition 256 experts across eight ranks with no replication. Keep eight distinct expert IDs per position. For this calculation the packer rounds each nonempty expert up to a multiple of 32 rows. Three quarters of positions have exactly the same top eight in the mixed pattern. These are deliberately constructed router outputs, without claims about production frequency.

| Valid input positions | Pattern | Useful assignments | All padded rows | Busiest rank, block placement | Busiest rank, striped placement |
| ---: | --- | ---: | ---: | ---: | ---: |
| 32 | Cycle | 256 | 8,192 | 1,024 | 1,024 |
| 32 | Mixed | 256 | 2,304 | 1,024 | 288 |
| 32 | Hot | 256 | 256 | 256 | 32 |
| 4,096 | Cycle | 32,768 | 32,768 | 4,096 | 4,096 |
| 4,096 | Mixed | 32,768 | 40,448 | 26,112 | 5,056 |
| 4,096 | Hot | 32,768 | 32,768 | 32,768 | 4,096 |

At 32 mixed positions, total padded rows fall by 5,888 relative to cycle. The busiest block rank still owns 1,024. At 4,096 mixed positions each hot expert gets 3,072 rows, and each other expert gets 33 or 34, rounded to 64. Block rank zero owns eight hot and 24 cold experts, giving 8 × 3,072 + 24 × 64 = **26,112**. Each striped rank owns one hot and 31 cold experts, giving **5,056**. This attains the placement bound for this fixture.

There is a price. For a hot token from one source, block placement targets one rank while striping targets eight. A transport that sends one payload per distinct destination may now move far more data. Also challenge the opposite ID labeling. Change the hot set to {0, 32, 64, 96, 128, 160, 192, 224} for GLM. Block placement spreads this set and striping sends it all to rank zero. Compare both against a placement learned on an earlier time slice, frozen before evaluation. Never change which experts execute to make a tile fit.

## Reproduce the CSV

Take the eight text groups with routed fields in [checkpoints.csv](../../models/fleet/checkpoints.csv). For each, use one regular routed layer, outside dense exceptions and draft heads. All 17 routed checkpoint IDs are represented by these shapes. The other six have no routed field. Repeat timing separately for each numerical artifact even when the shape is identical.

| Group | Input IDs | Hidden → routed width → intermediate | E | k | Shared branches S |
| --- | --- | --- | ---: | ---: | ---: |
| D41 | 01–04 | 5,120 → 5,120 → 2,304 | 384 | 6 | 1 |
| G53 | 05–08 | 6,144 → 6,144 → 2,048 | 256 | 8 | 1 |
| G53F | 09–11 | 4,096 → 4,096 → 2,048 | 288 | 8 | 1 |
| Q4 | 15 | 2,048 → 2,048 → 512 | 256 | 8 | 1 |
| MS | 16 | 4,096 → 4,096 → 2,048 | 128 | 4 | 1 |
| ML | 18–19 | 6,144 → 6,144 → 6,144 | 128 | 4 | 1 |
| K31 | 22 | 7,168 → 3,584 → 3,072 | 896 | 16 | 2 |
| INK | 23 | 6,144 → 6,144 → 3,072 | 256 | 6 | 2 |

B ∈ {8, 32, 256, 4096} counts valid inputs across the **entire** eight-rank group. Use 8 and 32 as decode-shaped controls, 256 and 4,096 as chunk-shaped controls. They do not predict the number of layers visited in that phase. Every t from 0 to B−1 has slots j from 0 to k−1. Use integer arithmetic.

| Pattern | Logical expert ID |
| --- | --- |
| Cycle | (kt + j) mod E |
| Hot | j |
| Mixed | j except when t mod 4 = 3. Then use k + ((k × floor(t / 4) + j) mod (E − k)). |

1. Histogram IDs into counts c[e]. The number of positive counts gives active experts. Sum c[e] = Bk. Record BS logical shared evaluations separately, including the single shared MLP for Q4. Physical fusion or replication can alter the work. [Kimi](../../models/fleet/kimi-inkling.md) projects routed inputs to a latent width. Inkling requires its actual joint weighting rule even when a separate shared path executes.
2. Place e at rank floor(e / (E / 8)) for block or e mod 8 for stripe. Sum c[e] by rank to obtain peak useful assignments. This is placement of complete expert matrices. TP-sliced experts need another calculation.
3. For each hypothetical row quantum M ∈ {16, 32, 64}, let q[e] = ceil(c[e] / M). Empty experts add zero. Sum q[e] to get Q, the count of **M-axis** tiles before output width and split-K. The rank columns p0…p7 equal M times the local sum of q[e]. Total padded rows = MQ. Padding alone = MQ − Bk. The maximum rank column is bounded below by M × max(ceil(Q / 8), max q[e]) by conservation and indivisible ownership. This lower bound need not be attainable.
4. Check 8 groups × 4 input sizes × 3 patterns × 2 placements × 3 quanta = 576 distinct rows. All hot striped cases attain the bound. The CSV counts packed row slots. It omits alignment between arrays, quantization blocks, bytes per row, occupancy, launch waves and predicated execution. It measures neither transactions nor time.

## Provider constraints and a decisive experiment

- **NVIDIA.** [DeepGEMM’s grouped FP8 contracts](https://github.com/deepseek-ai/DeepGEMM/blob/09e7d8e7edfb12b84042526bff814844b2c1dbbf/README.md#L80-L90) require aligned expert segments with fixed N and K in the contiguous path. Its masked decode path accepts device counts under capture. [CUTLASS grouped scheduling](https://docs.nvidia.com/cutlass/latest/media/docs/cpp/grouped_scheduler.html) distributes tiles across persistent blocks. Record the actual group alignment, block geometry, live counts and waves independently. Prove numerical eligibility before selecting either path for a particular FP4 or FP8 representation.
- **AMD.** [AITER’s default selector](https://github.com/ROCm/aiter/blob/aa5da6c8485cbad196d53df9669b719f108237e9/aiter/moev2/segments/defaults.py#L22-L52) considers compute units and intermediate width, with distinct handling for per-1×128. Its [A16W16 guard](https://github.com/ROCm/aiter/blob/aa5da6c8485cbad196d53df9669b719f108237e9/aiter/fused_moe.py#L1671-L1687) couples sort size and both GEMM tiles for specified kernels. Record sort quantum, stage-one and stage-two shapes as separate fields and enforce the chosen tuple. Requesting the smallest M in this table is never sufficient proof of availability.
- **Control.** Freeze routes, scores, original row owners and packing precision. Compare each vendor's best eligible static path, a device-count masked path where available, and a preplanned choice between few-row and bulk kernels. Keep the current placement fixed in the first test. Then vary placement with the same kernels and account for prepacked weights, redistribution and new transfer volume. Charge any synchronization used to expose counts. Fall back before submission if the layout or workspace fails its checks.
- **Acceptance.** Match the unfused reference through expert selection, scale application, activation, shared contribution, reduction and inverse permutation. Exercise empty destinations, graph padding, ties and cancellation. Measure pack, peer exchange, expert stages, inverse routing, shared branch and the last useful completion at each rank. Carry only winners through the [live EP8 test](../../bench/moe-study.md). Drop adaptive selection if it loses to a static path after decision overhead or harms another P0. Keep B300 and MI355X results separate.
