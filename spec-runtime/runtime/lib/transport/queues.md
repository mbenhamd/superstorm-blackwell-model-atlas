# Bounded queues, credits and progress

## Credits and the cost of coordination

Use one issue slot by default. Allow two independent microbatches only after proving disjoint leases or immutable shared reads, scratch capacity and compatible collective order across slots. The ledger model below has one prepare, one result and one retire message per participating rank. Alternative implementations may merge phases when the resulting latency is measured.

### Reserve completion capacity independently of output

Eight ranks and two outstanding issues require up to 48 phase entries if all three records are retained per issue until reclamation. This is a conservative ledger allocation. The physical IPC queue may have a different bound. Prove a lower capacity with reachable occupancy and a drain guarantee. Duplicates consume receive space before deduplication. Preallocate a separate bounded control lane for faults, cancellation, abort and supervisor progress. For this two-slot example budget up to 16 distinct outstanding preauthorization abort receipts in addition to the 48 ordinary entries, with reserved independent fault and supervisor capacity. Bound retransmission and drain duplicates without starving first delivery.

When a peer is backpressured, the issuer must continue draining incoming messages. For the Linux packet-socket control, reject truncated messages via the receive flags even if the copied prefix is valid. Prevent peer closure from killing the coordinator with SIGPIPE. A successful send is not execution evidence. [A17](https://man7.org/linux/man-pages/man2/recvmsg.2.html) [A18](https://man7.org/linux/man-pages/man2/send.2.html)

### Avoid an expensive host barrier per layer

Compare three mechanisms under equal CPU quota, placement, graph coverage and admission mix.

| Mechanism | Retained invariant and cost |
| --- | --- |
| Explicit prepare per issue | Strong audit trail. Measure the full exposed host round trip and skew. |
| Pre-reserved envelopes | Reuse a qualified shape and exclusive credit set within an epoch. Each issue still consumes a unique ticket. Invalidate on a changed memory bound, transport schedule or rank set. |
| In-process ranks | Removes some IPC and increases the crash domain. Change only after isolating IPC as the limiting cost. |

A local 8 µs kernel improvement is a 2 µs regression if new exposed planning, IPC and synchronization cost 3, 4 and 3 µs. Do not add a span already hidden under previous GPU work. Measure from the same upstream dependency to the same committed output.

For eight independent ranks each meeting a threshold 95% of the time, only about 66.3% of groups meet it. Independence is a counterexample, not a workload assumption. Model the measured group critical path. For a conservative single-step 5% union budget, allocate at most 0.625% misses to each rank. That alone says nothing about client tails across a complete request.

## Prove both edges of an SPSC handoff

For a process-local ring of positive power-of-two capacity N, use logical write and read counters W and R. Maintain `0 <= W - R <= N`. Mask only the storage index. Use 64-bit counters with a guard that drains and recreates the channel before wrap. Initialize before starting either endpoint and join both before destroying storage.

### Two distinct happens-before obligations

| Transition | Required ordering |
| --- | --- |
| Producer publishes record k | Establish space from an acquired R or its conservative cache. Construct the complete record in slot k modulo N. Release-store W equal to k + 1. |
| Consumer takes k | Acquire-load W greater than k, or use a cached value obtained that way. Transfer the payload into owned storage and finish all slot reads. Destroy the record. Release-store R equal to k + 1. |
| Producer reuses the slot at k + N | Its acquired R must exceed k. Only then can it begin the next lifetime in the same bytes. |

An acquire observing the corresponding release makes the prior writes visible. A later release on the same cursor by the same writer also orders its earlier work. The reverse edge prevents construction racing with the consumer's final read or destructor. Starting or ending a lifetime itself can conflict under the C++ memory model. Relaxed access to one's own cursor cannot replace the cross-thread edges. [H05](https://eel.is/c++draft/intro.races) [H06](https://eel.is/c++draft/atomics.order)

### What to copy from a production design

Folly's `ProducerConsumerQueue` at revision `e5ca9de686aa` caches the far cursor, separates writer state and allocates storage with element alignment. A stale lower R only understates free space. A stale lower W only understates available records. Refresh on pressure. [H04](https://github.com/meta/folly/blob/e5ca9de686aa1573caf415d7d405b766fd74645b/folly/ProducerConsumerQueue.h)

Use nonthrowing transfers of bounded descriptors. A pointer to the front slot expires at consumption. If a device still reads the payload, transfer its independent lease before returning the slot. Test capacity two, an over-aligned record, a paused destructor and a forced counter guard. The producer must never overwrite that paused slot.
