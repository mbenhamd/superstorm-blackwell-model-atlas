[Home](../../README.md) · [Dependency allowlist](../../architecture/skeleton.md) · [Operator interfaces](../../tools/operator.md)

# Which process owns each decision?

For shared experts use the [group ordering rule](../collectives/group-step.md). The [source map](../../architecture/skeleton.md) defines which process loads each module.

Use composition roots to select concrete dependencies. The gateway and KServe remain outside the core engine. For the initial Linux design, run the adapter and coordinator in one service process with separate scheduling and I/O execution contexts. Launch one worker process per assigned accelerator under a supervisor with independent failure detection. Revisit this arrangement using measured interference.

| Program role | Owns | Must never do |
| --- | --- | --- |
| Supervisor | Process generation, group health, restart, deadlines, isolation evidence and readiness envelope | Tell a replacement epoch that old device work stopped solely because a heartbeat expired |
| Service process | Protocol, rendering, bounded queues, immutable plan selection and one coordinator per replica | Hold mutable device pointers or block retirement while waiting for an HTTP writer |
| Rank worker | Local model shards, physical mappings, provider instance, communicator, device submission and final-use receipts | Reorder a collective, substitute a divergent graph, or publish a user token |
| Offline inspector | Manifest and capability inspection, semantic validation and capacity projection | Present estimated residency as an observed hardware limit |
| Conformance and study tools | Independent fixtures, replay, measurements, attempt ledger and comparison | Import production internals as the sole reference oracle |

## Inspector, wire and provider boundaries

The inspector converts resolved artifact slices to `sr_math` descriptions before calling `sr_plan`. It emits versioned records that each live process revalidates against its local capabilities. A rank opens only selected immutable shard handles and validates digest, range and layout with a bounded byte reader. Keep container parsing and name resolution in the inspector.

Across processes send epoch, plan, issue and sequence identity, explicit lengths and offsets into registered regions. Never send live pointers, object representations or plugin function tables. Within a rank, join the collective adapter to the appropriate provider using a checked device, context, buffer lease and stream. Acknowledge final use to the allocation owner. Verify peer visibility separately.

The `sr_serve` composition root connects `sr_flow` to `sr_replica` and to `sr_edges` for delegated specialist calls. Processors emit bounded `sr_work` evidence. The service binds it to a `sr_contract` obligation. A task proposes successors. Only the flow owner validates and publishes public events. See [task routes](../../bench/tasks.md).

## Startup, steady state and failure

Start with local admission closed. Pin the immutable artifact and assigned rank membership. Negotiate the provider interface and obtain per-rank capabilities. Validate the common plan and each rank's shard descriptor. Set up transport, allocate pools, probe named paths with known answers, warm approved graphs and reconcile actual headroom. Publish readiness only after the group reaches a consistent admitting epoch.

During service, attach the epoch and issue identity to every result. Keep a separate control path for revocation, progress and faults. Supervisory health must detect an issuing thread that is blocked while an unrelated heartbeat still runs. Observe monotonic progress against active deadlines as well as process liveness.

Within a surviving attempt, at most one terminal decision can be accepted. Eventual completion requires progress from every blocking participant or a defined failure transition. Service-process loss can leave the client outcome unknown. The supervisor isolates its rank group and retires the epoch. Never replay a possibly visible response automatically.

On graceful drain stop local admission first. For an uncertain collective, fail the affected group once, withdraw routing hints, retain any outstanding visibility obligations and prevent reuse of its mappings. If provider-specific proofs are unavailable, keep the allocation quarantined and surface the need for platform recovery. An application counter increment cannot revoke a remote device's access.

See [transport ownership](../lib/transport/topology.md), [collective order](../lib/rank/ordering.md) and [stream drain](../lib/replica/backpressure.md).
