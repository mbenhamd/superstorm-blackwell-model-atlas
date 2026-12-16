# Model the bottleneck by fabric and phase

HGX B300 connects each GPU to two NVSwitches with nine links apiece. The eight-GPU MI355X platform uses a fully meshed Infinity Fabric. Validate physical placement, peer reachability and degraded links for each allocation. Keep node boundaries explicit. A two-node B300 allocation spans distinct NVLink domains. [D05](https://docs.nvidia.com/hgx-platforms/fabric-manager-user-guide/index.html) [D06](https://instinct.docs.amd.com/projects/system-acceptance/en/latest/gpus/mi355x.html) [D07](https://nvidia.github.io/TensorRT-LLM/latest/developer-guide/moe-perf-guide.html)

## A lower bound that distinguishes traffic maps

For each directed remote transfer, multiply U(i,j) by the actual encoded row size and add route metadata and scales. For every physical bottleneck, sum bytes crossing it and divide by its one-way bandwidth ceiling. Take the largest time across sender injection, receiver ingress and directed link or cut constraints. Include the return direction separately. Recompute the traffic matrix if a transport uses forwarding, multicast or a collective decomposition.

Use illustrative ceilings of 300 GB/s per sender and receiver and 60 GB/s per directed peer link for a direct mesh. With one expert per destination, each sender injects 21 MiB, requiring at least 73.4 µs. Each peer receives 3 MiB from that source in at least 52.4 µs. With three remote neighbors, injection drops to 31.5 µs for 9 MiB. Each active link still carries 3 MiB. The bound becomes 52.4 µs. Cutting payload by 57% reduces this bound by just 29%.

For a switched fabric, use its actual shared paths and endpoint constraints. Pairwise test rates alone cannot establish concurrent throughput. Repeat with all pairs active, a rotating subset and incast. An estimate based on measured median rates is a predictor, outside the strict physical bound.

## Overlap must shorten the critical path

If a 60 µs transfer and independent 90 µs shared branch run concurrently but stretch to 85 and 120 µs, a 10 µs join yields 130 µs against 150 µs serialized. The saving is 20 µs. Measure the complete dependent span and incremental storage. SGLang exposes both shared-work overlap and two-batch interleaving as relevant controls. [D08](https://docs.sglang.io/docs/advanced_features/expert_parallelism)

## Bound dispatch, expansion and return

Each real token produces eight assignments in the example. Several assignments can share one remote activation. A rank-major exchange can send one row per distinct destination, apply several experts there and return one weighted partial per contributing rank. FlashInfer documents this interface. vLLM's MoRI EPv2 path also bounds received rows by physical senders' batches. [D03](https://github.com/flashinfer-ai/flashinfer/blob/main/docs/design_docs/moe_ep_architecture.md) [D04](https://docs.vllm.ai/en/v0.35.0/api/vllm/model_executor/layers/fused_moe/prepare_finalize/mori_epv2/)

### Two ledgers for one sparse layer

Let A(i,j) count logical expert assignments from source i to destination j. Let U(i,j) count distinct source rows with any assignment there. Assuming one sender per logical row and no retries, the sum of A is eight times the real token count. For each pair, U ≤ A ≤ 8U. Count padded rows, transport duplicates and self-copies separately. If tensor-parallel ranks send the same batch, budget physical sends and reconcile logical IDs independently. [D04](https://docs.vllm.ai/en/v0.35.0/api/vllm/model_executor/layers/fused_moe/prepare_finalize/mori_epv2/)

Take eight ranks with 256 distinct rows each. Each BF16 hidden row occupies 12 KiB. Every case below has 16,384 assignments. The shared branch stays local. These are payload calculations for a deduplicating transport.

| Pattern | Busiest rank, useful rows | Ideal remote payload |
| --- | --- | --- |
| One expert on each rank per row | 2,048 assignments and 2,048 rows | 7 × 256 × 12 KiB = 21 MiB per source |
| Two experts on self and each of three cyclic neighbors | 2,048 assignments and 1,024 rows | 3 × 256 × 12 KiB = 9 MiB per source |
| Every selection goes to one rank | 16,384 assignments and 2,048 rows | 21 MiB received remotely by that rank |

**Failure mode.** The first and last patterns require identical peak useful receive rows. A fixed rank-major buffer may reserve 2,048 rows in all three cases, with invalid placeholders. The ideal payload excludes metadata, padding and actual bus overhead. [D03](https://github.com/flashinfer-ai/flashinfer/blob/main/docs/design_docs/moe_ep_architecture.md) Fully materialized per-assignment input grows from 24 to 192 MiB at the busiest rank. Budget separate capacities for receive rows, expert tiles and partial outputs. Tile expansion directly from rank-major rows or split work into globally agreed rounds. A shape bucket with no bounded plan must be rejected before submission. A routing prediction cannot authorize undersized scratch.

## A batch-size switch can choose wrong

The [readiness study](../../research/frontier/moe.md) tests what can still be decided locally after this plan has been frozen.

Li et al. report a useful reversal on eight B300s. Their one-sided transport sends tokens into rank-major buffers so grouped matrix operations can consume the rows there. The quoted one-sided cases use SENTINEL with Prims-TS. The low-latency protocol checks arrival through sentinel values. A fused competitor overlaps more communication with expert computation. The table shows DeepSeek-V4.1-Flash **MoE layer** times from tables 4 and A.6. Lower is better. [D09](https://arxiv.org/pdf/2611.13188v1)

| Tokens per rank and routing | One-sided layer | Fused MegaMoE |
| --- | --- | --- |
| 128, perfect balance | 183.3 µs | 188.7 µs |
| 128, Zipf exponent 1 | 233.8 µs | 221.1 µs |
| 256, perfect balance | 206.5 µs | 194.1 µs |

At 128 rows, a 5.4 µs advantage turns into a 12.7 µs deficit. The skewed case has a busiest-to-mean assignment ratio of 1.67. The CUDA 13.5 study quantized inputs before timing and averaged kernel spans across ranks and iterations. For replication, preserve the external MXFP8 quantization, cold-L2 setup, ten warmups and 100 timed trials. These figures cannot predict tail latency or the crossover for another model. A sentinel protocol requires proof about legal payload values, atomic visibility and reset before reuse on each target. [D09](https://arxiv.org/pdf/2611.13188v1)

### AMD requires its own reference

The MoRI project reports EP8 dispatch and combine of 31 and 36 µs on MI355X with 128 tokens, width 7,168, top eight, FP8 dispatch and BF16 combine. These are transport stages for a DeepSeek V3 configuration. Reproduce the exact harness before comparing. The NVIDIA table includes expert computation. [D10](https://github.com/ROCm/mori)

### Choose before the critical path

Prepare compatible plans by target, phase, row bucket and placement. Estimate skew and active experts per layer from preceding steps. Switch only when expected savings exceed uncertainty, coordination and graph change costs. An extra 6 µs host round trip would erase the first example's entire gain. Under abrupt distribution shifts use the best robust fixed plan. Compare with an offline oracle that knows future routing to bound the possible benefit. Runtime decisions must use only signals already available.
