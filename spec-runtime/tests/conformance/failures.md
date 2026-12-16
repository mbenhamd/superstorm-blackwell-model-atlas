[Architecture](../../architecture/decisions.md) · [Host checks](extensions.md) · [Formal review](../../reviews/formal-statements.md)

# Failure cases required before activation

Each row names a design obligation and a way to challenge it. Passing the mathematical or host controls covers only their declared inputs. Reproduce the corresponding failures on the actual providers and client path.

| Finding | Design change | Retest needed |
| --- | --- | --- |
| Lifetime | [Separate IDs](../../runtime/lib/schema/identity.md) and [join all final users](../../runtime/lib/state/last-use.md). Revoke future replay bindings. | Cancel with outstanding peer, DMA, graph and host users. Hold an old cache reference. |
| Partial launch | [Preinstall ownership and mark potential issue before sending](../../runtime/lib/replica/issue-protocol.md). A local refusal cannot clear group risk. | Drop every possible ticket and receipt separately. Stop one rank after it prepares. |
| Identity | [Epoch, issue, group digest, phase and generation](cancel-restart.md). No issue identity reuse within an epoch. | Delay a positive prepare across abort and replan. Restart and deliver stale results. |
| State repair | [Validate lineage and version at publication](../../runtime/lib/state/repair.md). Contiguous replay is the control. | Shift reduction order, grouping, adapter and restore precision. Inspect state at every repaired boundary. |
| Capacity | [Atomic resource delta](../../runtime/lib/state/reservation.md), [shared completion witness](../../runtime/lib/state/feasibility.md). | Add a reader between proposal and reservation. Force fragmented memory and overlapping conversions. |
| Tail latency | [Group critical path and conservative miss budget](../../runtime/lib/transport/queues.md). | Measure correlated ranks under bursts and actual client delivery. |
| Coordination cost | [Control process split and IPC exposure](../../bench/process-topology.md). | Equal quota, placement, traffic and graphs. Include issuing, synchronization and idle time. |
| Demand bias | [Separate fixed-arrival mechanics and live programs](../../bench/statistics.md). | Vary tool latency while preserving independent background clocks. |
| Backpressure | [Phase-specific credits and independent abort path](../../runtime/lib/transport/queues.md). | Saturate data with stale duplicates, stop the client and inject peer loss. |

## Additional checks by boundary

- **Transport.** Use a release read-modify-write for multi-publisher wakeups, validate Linux packet lengths and closure, qualify the linked wait implementation, and pin immutable artifact generations. Revisit [backpressure](../../runtime/lib/replica/backpressure.md), [transport](../../runtime/lib/transport/topology.md), [hardening](../../runtime/engineering/cpp/toolchain.md) and [weight bytes](../../runtime/lib/artifact/weight-bytes.md).
- **Host.** Distinguish interchange strides from valid standard views, explicitly empty moved-from owners, separate the host and device probes and verify both directions of [SPSC publication](../../runtime/lib/transport/queues.md). Compiler and library claims remain conditional on real image receipts.
- **Incumbents.** [SGLang admission](../../research/engines/sglang.md) distinguishes missing, zero, partial and extra matches, a current-row decision and whether another row may be tried. [vLLM ranking](../../research/engines/vllm.md) is scoped to eligible slots. Independent safe cache maintenance may survive a refused proposal. A [ggml fence](../../research/engines/native-models.md) alone cannot establish that two concrete buffers overlapped.
- **GPU.** Track [receive capacity and collective protocols](../../runtime/collectives/fabric.md), [scale conventions and index domains](../../runtime/providers/operator-plans.md) and [actual execution](../../runtime/providers/device-selection.md). Check invalid slots, scale ramps, skipped kernels and a forced fallback on both devices.
- **Policy.** Add a subtree to [victim selection](../../runtime/lib/policy/retention.md), compare with exhaustive subsets and count scenario delay once. Separate raw slowdown from normalized research metrics. Keep lossy snapshots separate from exact recovery. Exercise the [adaptive speculation policy checks](../check_speculation_policy.py) on non-unimodal NFP buckets, `ADSD` acceptance collapse [F18](https://arxiv.org/abs/2607.21804), multilingual drift [F20](https://arxiv.org/abs/2605.30580) and ragged-batch acceptance offsets [F10](https://arxiv.org/abs/2510.22876): verify a collapsing tenant trips its `F_{t-1}` circuit breaker to `K=0` without poisoning shared calibration curves or starving healthy peers.
- **Platform.** The [routing test](../../runtime/adapters/routing/cache-events.md) includes missing groups and stale incarnations. The [prefill fixture](../../runtime/adapters/metrics/prefill.md) exposes three different results from a single trace. Site qualification and rollback capacity remain open.

## Recovery and visibility

A remote prepare is a real reservation even if the owner has yet to receive its acknowledgement. On a preauthorization refusal, close the issue, contact **all** prepared or potentially preparing ranks and retain capacity through confirmed abort or isolation. Keep control credits for that path. After authorization, switch to recovery. The [issue protocol](../../runtime/lib/replica/issue-protocol.md) governs shorter examples elsewhere.

Carry the group digest in completions, advance slot generations monotonically, and guarantee at most one terminal decision per surviving attempt. Coordinator death can leave delivery unknown. A duplicate visible answer is never a safe automatic retry.

The [Qwen example](../../models/qwen3_5/contract.md) now distinguishes compact and padded history lengths and checks the actual gate operation. The [speculative example](../../runtime/lib/replica/speculation.md) separates logical RNG decisions from issue attempts. The [placement frontier](../../runtime/lib/plan/selection.md) compares equivalent outgoing states only.

## What was independently recalculated

The systems reviewer checked all 961 labeled two-pool assignments and all 24 permutations of three final reads and a cancellation. There are 50 incompatible local choices and 12 premature releases under the deliberately naive rule. The bounded models exclude actual device memory ordering, faults and performance. The [CSV files and reproduction method](../../bench/evidence/README.md) preserve those limits.
