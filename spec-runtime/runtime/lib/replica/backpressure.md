# Keep cancellation live under saturation

A bounded queue alone can deadlock a replica. Suppose a slow reader fills the output path. The coordinator blocks publishing tokens, rank completions back up and outstanding leases consume every page. An ingress queue carrying cancels fills too. Retrying harder only extends the stall.

## Reserve the path back

Before dispatch, charge capacity for every possible result. With eight ranks and two independent issues, 16 result records alone are insufficient if prepare and retirement are retained separately. The conservative three-phase ledger holds 48 entries. Deduplicate by epoch, issue, rank, slot generation and phase. A duplicate still consumes receive capacity. Budget a separate path for control and faults.

Reserve output slots and bytes per sequence for the maximum committed burst, including any correction or bonus token. If credits run out, exclude that sequence from new work and enforce a bounded drain deadline. Give terminal status its own slot. Continue draining rank outcomes and reclaiming leases regardless of client progress.

## Who wins the race

Publish cancel intent into a stable, generation-tagged control record. Keep it alive until producers detach and the owner retires it. Poll intents with bounded revisit time even during admission overload. Cancellation takes effect at the owner's serialized transition. Acknowledge it only then. A completion committed first keeps its accounting. Cancellation winning first suppresses new output while late completions still discharge device obligations.

A successful stop request can run callbacks synchronously. Restrict callbacks to nonthrowing intent publication and notification. Calling back into coordinator locks risks self-deadlock. [H07](https://eel.is/c++draft/thread.stoptoken)

For an idle thread, take an acquire snapshot of a monotonic wake sequence, rescan work and shutdown, then wait only while unchanged. Publishers update work first, use a release atomic read-modify-write to increment the sequence, then notify. A load followed by store can collapse two notifications from different publishers. Recheck predicates after waking. Use acquire observation and a wrap guard. Transient flag changes can be missed. For live deadlines, integrate a timer or timed event loop. An indefinite atomic wait alone cannot drive expiry. [H08](https://eel.is/c++draft/atomics.wait)

## Trace one stream through drain and rollback

Use one approved deterministic fixture through the worker directly, the cluster service route and the application path via Conduit, the internal AIPC gateway. Preserve the rendered token IDs and generation settings. Trace where the client first receives content. If Envoy is present, record its effective route timeout, idle timeout, per-try timeout and retry count. A total route timeout can expire on an active stream even when the idle timeout never fires. [P05](https://www.envoyproxy.io/docs/envoy/latest/faq/configuration/timeouts)

### Measure at the client and the owner

Record scheduled arrival, dispatch, headers, first data event, first visible text, first complete parsable tool call, terminal reason, usage chunk and end marker separately. Inside the replica retain committed position, output handoff and cancel acknowledgement. Compare elapsed intervals within each clock domain. Export clock calibration error before interpreting differences between hosts.

| Fixture | Failure evidence and action |
| --- | --- |
| Empty role delta followed by a delayed token | A short time to headers with a late first visible byte is an incomplete latency result. Compare direct and routed event spacing to diagnose proxy buffering. |
| Tool arguments split across deltas | Reassemble per choice and call index. Check escapes and incomplete UTF-8. Require validated complete arguments before the client can act. Never execute the test call. |
| Disconnect after a visible fragment | Acknowledge one owner cancellation or an already committed finish. Stop new output. Disable automatic replay of visible responses. The optional final usage chunk can be absent on interruption. [P06](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) |

### Drain is a local decision first

Use startup for bounded initialization and readiness for an admitting, healthy group. Liveness tests independent control progress. A full queue alone must not trigger restarts. When configured, a Kubernetes startup probe gates the other probes until it succeeds. [P07](https://kubernetes.io/docs/concepts/workloads/pods/probes/)

For planned rollback, validate a previous compatible pool first. Close the candidate's admission locally, drop readiness, shift new traffic and drain existing streams. Reject late arrivals through stale routes. The termination grace period includes `preStop`. Budget hook, outstanding requests, communicator shutdown and exit together. [P08](https://kubernetes.io/docs/concepts/containers/container-lifecycle-hooks/) If the old pool cannot coexist on the same eight-GPU allocation, record a maintenance interval or require additional capacity. A lost rank bypasses graceful drain. Fail the affected group, invalidate routing hints and retire its epoch.
