[Home](../../README.md) · [Research review](../../research/frontier/README.md) · [Joint decision](../../runtime/lib/policy/joint-step.md)

# How bandwidth and routing assumptions change the budget

All tables on this page are deterministic calculations. Each uses the scenario inputs stated below. No clock or bandwidth measurement from the company appears in these tables.

## The proposed 4.55 ms host allowance is unsupported

The [public hybrid model](../../models/qwen3_5/contract.md) has 16 full-attention layers with four KV heads of width 256. At one byte per element, reading both K and V across them costs 32,768 bytes per position before metadata. For 32 independent rows of 64,000 positions this is **67.108864 decimal GB**. Read 27.5 decimal GB of weights once, as assumed by the proposal. At 80% of 8 decimal TB/s, the respective terms are 10.48576 and 4.296875 ms. Their sum is **14.782635 ms**.

The proposal also costs the 48 recurrent matrices as BF16. The published configuration names FP32 state. The compact [capacity estimate](../../models/qwen3_5/contract.md) gives 144 MiB for the matrices alone per row. If each matrix is read and written in full at the same memory level on this step, add 9,663,676,416 bytes. A deferred update algorithm may reduce this term.

| Effective share of assumed peak | Weights + attention | With recurrent read and write | Arithmetic difference from 19 ms, with recurrence |
| --- | ---: | ---: | ---: |
| 60% | 19.710 ms | 21.723 ms | −2.723 ms |
| 80% | 14.783 ms | 16.293 ms | 2.707 ms |
| 100% | 11.826 ms | 13.034 ms | 5.966 ms |

[traffic.csv](traffic.csv) crosses four batch sizes, four contexts and three bandwidth fractions. For the two time columns divide byte volumes by 8 × 10⁹ × fraction to obtain milliseconds. Keep negative margins. The 48 rows do not assert these shapes fit. They omit scale loads, convolutions, attention rereads, synchronization, compute ceilings, asynchronous overlap, cache hits, sampling and delivery. A complete roofline needs a matching compute bound and a defined memory level per region. Do not equate any cell to p95 ITL or subtract a mean from a client percentile to assign a host budget.

**Decision.** Measure exposed time between the last dependency and the next required launch. Repeat with a scripted submitter using the same kernels, then with full rendering, scheduling, IPC and output. A target of 120 µs needs a calibrated clock, a placement and a measured percentile. A native implementation is the project direction. The estimate supplies no evidence about the GIL, GC or the cost of an actual IPC boundary.

## Expert count depends on route correlation

[expert-union.csv](expert-union.csv) covers eight concurrency levels and six draft depths. Take a single layer, 288 experts, eight distinct selections per token, M = C × (K+1) verified positions and complete draft acceptance or rejection left unspecified. Independent uniform subsets give an expected union of 288 × (1 − (280/288)ᴹ). For perfectly correlated positions inside each request and independent requests use exponent C. For identical sets everywhere the union is eight. Possible cardinality is bounded by eight and min(288, 8M).

At C=8, increasing depth from zero to three grows the uniform expectation from 58.11 to 171.08. The within-request correlated example stays at 58.11. At C=64 with depth zero the expectation is 240.53 of 288. Treating every expert as already resident on the critical path is unjustified. Real launch traffic depends on packing, cache residency, placement, active workgroups, replica duplication and the busiest rank. Uniform coverage cannot establish the supplied 699, 999 or 14,514 tokens/s.

## Scheduling is a constrained choice

[mixed-step.csv](mixed-step.csv) lists every one of 64 artificial decisions. The [worked example](../../runtime/lib/policy/joint-step.md) defines the costs, observations, optimality rule and limits. It demonstrates that a selector maximizing expected decoded positions per unit can choose a step that leaves the oldest fresh request unserved.

[speculation-tradeoffs.csv](speculation-tradeoffs.csv) adds 16 deterministic rows verified by [check_speculation_policy.py](../../tests/check_speculation_policy.py) for discrete Near-Free Parallelism (NFP) / graph buckets (`B=16`, buckets 16/32/64/128). Under decaying conditional survival `(0.85, 0.80, 0.75, 0.60, 0.45, 0.30, 0.20)`, crossing the 32→64 bucket edge at `K=2` traps greedy unimodal early stopping at `K=1` (`0.151639`), missing the bucket-filling global optimum at `K=3` (`0.172727`, `+13.91%`), while maximizing `τ` picks `K=7` (`0.139105`, `-19.47%`). Under acceptance collapse (`0.20, 0.15, 0.10, ...`), `K=0` strictly dominates every `K >= 1`.

## Draft-KV slot cannibalization, quantization compression and GPU normalization

Speculative speedups evaluated without memory-slot and hardware-count accounting overstate serving capacity. Taking the exact `Qwen3.8-27B` BF16 target footprint from [models/qwen3_5/contract.md](../../models/qwen3_5/contract.md) (`64 KiB/pos` across 16 full-attention layers plus `146.8125 MiB` compact linear state per active sequence inside the same illustrative `160 GiB` residual pool), [check_speculation_policy.py](../../tests/check_speculation_policy.py) verifies concurrent integer sequence ceilings across drafter architectures:

| Drafter class (illustrative static weights + graph pool; per-seq draft KV) | 16,384 pos | 65,536 pos | 237,000 pos | Loss at 237k |
| --- | ---: | ---: | ---: | ---: |
| Target-only (`K=0`) | 139 | 38 | 10 | 0% |
| Zero-KV LoRA (`SoloSpec`-style: 1,408 MiB static, 0 draft KV) | 138 | 38 | 10 | 0% (−0.9% frac.) |
| Constant-memory (`LongSpec`-style: 1,920 MiB static, 32 MiB/seq window) | 134 | 37 | 10 | 0% (−1.4% frac.) |
| Single-layer head (`EAGLE`-style: 1,920 MiB static, 4 KiB/pos BF16 KV) | 131 | 35 | 10 | 0% (−6.9% frac.) |
| Full-KV 1B external drafter (3,584 MiB static, 32 KiB/pos BF16 KV) | 95 | 25 | 7 | −30% (−34.6% frac.) |

Two calculations in [the host check](../../tests/check_speculation_policy.py) illustrate which denominators a fleet comparison needs.

- **Quantization speedup compression [F17](https://arxiv.org/abs/2505.22179).** At fixed `τ = 3` and launch-bound draft time `T_d = 2` units, halving target verification time from `10` (BF16) to `5` (quantized FP8/MXFP4) shrinks relative speculative speedup `τ T_v / (T_d + T_v)` from `2.50×` to `2.14×` (`−14.3%`) despite zero change in `τ`.
- **Useful work per allocated GPU.** Compare qualified work rates over the same observation window and workload. Multiply the ratio of useful rates by the control GPU count divided by the candidate GPU count. A hypothetical rate ratio of `1.80×` with one versus two allocated GPUs yields `0.90×` per GPU. A ratio of `1.30×` with four versus five gives `1.04×`. These examples require measured work and exposure to become benchmark results. If both systems finish the same offered 10 requests/s on one and two GPUs, the ratio per GPU is `0.50×` even if one answers 1.80 times faster. Measure an actual second replica separately. See [F25](https://arxiv.org/abs/2603.03251) for the comparison motivating this control.

## Other arithmetic disputes

- 14 + 8.5 + 4.7 = 27.2 GiB. Even if all three alleged savings were real, disjoint and simultaneous, the 31 GiB claim still lacks 3.8 GiB per rank. Across eight ranks the stated components sum to 217.6 GiB versus the claimed 248 GiB. The [VMM experiment](../../runtime/lib/state/vmm.md) tests whether any of this is recoverable.
- For Gemma, comparing 198.90 with 4.91 gives about 40.5×. The smaller denominator assumes a different reconstruction algorithm. Separate windowing, precision and representation in the [actual breakdown](../../models/gemma4/contract.md).
- Converting the reported 328 GB over 2,023 s yields about 162.14 MB/s or 154.62 MiB/s under decimal input units. It is an effective startup rate. See [storage attribution](../../runtime/deploy/startup.md).
