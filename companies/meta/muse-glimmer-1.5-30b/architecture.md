# Muse Glimmer 1.5 30B architecture

## Where does the KV cache grow?

![39 local layers cap history at 2,048 positions. The 13 global layers account for 13 GiB of the 13.076 GiB ideal BF16 payload at one million binary positions.](architecture-flow.svg)

The [text configuration](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B/blob/4bc2b4050e6e7ea0d989131dbe55d7eb5b1a72aa/config.json) repeats three sliding layers and one full layer 13 times. Every layer uses 32 query heads and two KV heads of width 128. Only the sliding layers have a nonzero per-layer RoPE base. The global layers can read earlier tokens when a local layer has already evicted them.

**One sequence at 1,048,576 positions.** With BF16 keys and values the logical payload for a token in one layer is `2 × 2 × 128 × 2 = 1,024 bytes`. With prompt eviction from the local cache, the 39 local layers carry `39 × 2,048 × 1,024 = 78 MiB`. The 13 full layers carry `13 × 1,048,576 × 1,024 = 13 GiB`. The total is 13.076171875 GiB. Without local eviction, the same arithmetic gives 52 GiB. Neither estimate includes page rounding, graph pools, workspaces or rank duplication.

**Placement.** TP2 has two distinct KV heads available for partitioning. At TP4 a loader may replicate heads. Inspect the cache allocated per rank before assuming a four-way reduction. Compare identical prompts at 2,048 and 2,049 positions, then increase length under a fixed queue policy. A simple text sweep cannot validate loss of information at the context boundary.

## Further reading

[Architecture](architecture.md) · [Precision](precision.md) · [Serving](serving.md) · [Model catalog](../../../catalog/models.json) · [KServe configurations](../../../catalog/configurations.json) · [Measured recipes](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/tag/mi355x-results-2026-12-21-r2)
