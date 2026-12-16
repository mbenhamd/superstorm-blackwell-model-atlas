# Prove an eight-GPU advantage

The comparison unit is one complete, homogeneous eight-GPU replica at a fixed workload mix. Measure B300 and MI355X independently. Compare TP8 without expert partitioning to EP8 with tensor-parallel attention and, where memory permits, four attention data replicas of TP2 sharing the same eight expert ranks. Charge replicated attention state and synchronization. Four such attention groups still form a single expert failure domain.

## Establish strong incumbent controls

vLLM 0.35 can select FlashInfer one-sided automatically on eligible single-node HGX B300 deployments. On gfx950, its MoRI path can fall back from EPv2 to EPv1 based on installed version, model dtype, quantization and operator choice. Record the provider actually invoked. An engine flag cannot establish which exchange ran. Include all-gather plus reduce-scatter, tuned expert replication and SGLang overlap where compatible. [D15](https://docs.vllm.ai/en/v0.35.0/serving/expert_parallel_deployment/) [D08](https://docs.sglang.io/docs/advanced_features/expert_parallelism)

## Three experiments isolate the cause

**Transport.** Replay identical expert IDs, weights, row counts and original ownership. Vary skew independently from distinct destinations using the controlled traffic maps. Include empty ranks and one hot expert. Compare payload, packed bytes, stalls, workspace and the slowest rank. Inject cancellation and graph misses separately from timing.

**Complete layer.** Compare fixed split, fixed fused and adaptive plans. Sweep small decode batches through large prefills. Include quantization, packing, expert compute, inverse permutation and shared work. Charge extra workspace against serving capacity. Reject improvements that disappear after including switching and migration. Check numerical equivalence before ranking.

**Live generation.** Use held-out arrivals and unconstrained router choices. Pair trial blocks by placement, artifact and trace. Report sustainable committed output tokens per second with class latency limits, quality, rejects and long-session completion. Report independent run intervals. A transport win alone cannot qualify this gate.

For the proposed 10% throughput target, fixed-work time must fall by 9.09%. If optimizable exchange occupies only 12% of the exposed critical path, it must shrink by about 76% with no other changes. Below 9.09% exposure, investigate expert compute, placement or queueing before commissioning a new transport.
