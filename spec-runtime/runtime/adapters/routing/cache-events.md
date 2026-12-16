# Test what a routing hint actually means

See the [wire contract](compatibility.md) for dual keys, message framing, render endpoints and the installed-service checks.

Keep each InferencePool homogeneous by compute configuration, accelerator, model and engine. Test B300 and MI355X separately. First qualify load-based routing. In llm-d 0.10 the waiting, running and KV gauges require a recognized mapping. Unlabelled servers default to vLLM metric names. Verify the installed extractor with known values including a 0.5 fraction, stale samples and a missing series. Missing occupancy must not become zero load. [P09](https://gateway-api-inference-extension.sigs.k8s.io/api-types/inferencepool/) [P10](https://llm-d.ai/docs/0.10/architecture/core/model-servers) [P11](https://llm-d.ai/docs/operations/observability/model-server-metrics)

## A falsifiable event trace

Use two isolated pods and identical synthetic requests. Choose a prefix exactly three physical blocks long plus a new suffix. Verify the actual model, tokenizer, chat rendering, adapter, block size, hash chain and domain on both paths. The current llm-d guide supports a separate rendering service. Its output needs a token-by-token comparison with worker input. [P12](https://llm-d.ai/docs/well-lit-paths/foundations/precise-prefix-cache-routing)

| Stimulus | Expected evidence |
| --- | --- |
| Warm pod A only | Observe committed stores for the intended tier and group. Compare predicted matches on A and B before routing. Disable speculative indexing for the control. |
| Remove A's middle block from one required group | Deliver the removal to one router and withhold it from another. Both workers independently revalidate the state. Neither may skip a required repair by trusting the predicted prefix length. |
| Restart A under a reused endpoint address | Force an old store to arrive after reset. Invalidate the affected producer incarnation. Re-enable precise scoring only after a trusted fresh subscription and reconciliation. |

The llm-d indexer guide marks hybrid attention scoring as work in progress. Use one compatible block size for this synthetic control. Treat a hybrid match solely as a placement hint. Verify all required groups locally even if the router claims an exact hit. [P13](https://llm-d.ai/docs/architecture/kv-management/kv-indexer)

The documented events include `BlockStored`, `BlockRemoved` and `AllBlocksCleared`. Stored events can contain token chunks. Confirm their permitted audience before enabling the channel. The indexer can also insert predictions ahead of confirmed stores. Treat incarnation checks, gap detection and recovery as adapter requirements to verify locally. Fall back to load routing if continuity is uncertain. [P13](https://llm-d.ai/docs/architecture/kv-management/kv-indexer)

**Measure placement error.** Record predicted matching positions at selection, validated recoverable positions at admission and actual skipped positions at dispatch. Track overprediction, unnecessary transfer and subsequent loss separately. A shortfall after admission can indicate local eviction. Group mismatch can invalidate even a perfectly transmitted block advertisement.

## Hybrid-aware shadow routing for KServe and llm-d

An external router can recover a large share of multi-replica replay loss before any worker allocator change, provided its telemetry reflects complete hybrid restore points rather than token similarity alone ([Premix §§4.6 and 9.5](../../../research/frontier/premix.md)). Before enabling hybrid cache scoring on KServe and llm-d, check two upstream boundaries:

- **Verify group coverage on the event stream.** In [vLLM 0.35.0](../../../research/engines/vllm.md), native `OffloadingConnector` self-describing events cover selected cache groups, while sliding-window and chunked-local groups retain placeholder limitations ([offloading guide](https://docs.vllm.ai/en/v0.35.0/features/kv_offloading_usage/)). Likewise, [llm-d's KV-cache indexer](https://llm-d.ai/docs/architecture/kv-management/kv-indexer) marks hybrid-aware scoring as work in progress. Confirm which cache groups the deployed producer actually publishes before relying on event-driven scores.
- **Price restore cost plus backlog per replica.** A practical hybrid routing extension exposes, per eligible replica: (1) best verified resume boundary, (2) estimated bytes required by tier (GPU, host, peer), (3) estimated replica backlog time, (4) estimated remaining prefill time and (5) a metadata freshness indicator ([state transfer](../../lib/transport/state-transfer.md), checked in [check_hybrid_restore.py](../../../tests/check_hybrid_restore.py)).

**Staged rollout.** Deploy the hybrid scorer in **shadow mode** first: log predicted versus realized TTFT against the incumbent routing decision without moving traffic. Once shadow predictions calibrate accurately across warm hits, stale events and overloaded cache owners, shift a small traffic slice with automatic fallback to normal load balancing whenever metadata is stale or incomplete. The target worker remains the sole authority for validating compatibility, pinning physical dependencies and falling back to a shorter prefix or cold execution.

**Tracked upstream routing and parity issues (verified 16 December 2026).** Before activating hybrid or disaggregated prefix routing, inspect the installed releases against five primary upstream threads ([audit](../../../research/frontier/deep-research-2026.md)): [`llm-d/llm-d-kv-cache#336`](https://github.com/llm-d/llm-d-kv-cache/issues/336) (closed: Hybrid Memory Attention support in prefix-cache scoring), [`vllm-project/vllm#52837`](https://github.com/vllm-project/vllm/issues/52837) (open RFC: derive KV offload save sources from immutable prefix-cache records instead of stale connector block tables), [`vllm-project/vllm#55994`](https://github.com/vllm-project/vllm/issues/55994) (closed: Rust frontend `/v1/chat/completions/render` 404 divergence), [`llm-d/llm-d-router#3656`](https://github.com/llm-d/llm-d-router/issues/3656) (open EPIC: render once, route by token IDs, decode/derender) and [`llm-d/llm-d-router#4111`](https://github.com/llm-d/llm-d-router/issues/4111) (closed: coordinator `vllm.Render` UDS pipeline).
