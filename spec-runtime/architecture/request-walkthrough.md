[Home](../README.md) · [Target boundaries](skeleton.md) · [Issue protocol](../runtime/lib/replica/issue-protocol.md)

# Follow a returning coding request

A client resumes a conversation after a tool call. The router predicts that a replica holds 8,192 positions. A repository edit changed token 6,144, counting from zero. The latest common recoverable boundary for this example is 6,016. A route prediction can select a worker. Only the worker can decide which positions to skip.

```mermaid
flowchart TD
  A["Gateway and route hint"] --> B["Normalize and validate"]
  B --> C["Find common recoverable state"]
  C --> D["Choose work and price all ranks"]
  D --> E{"Reservation valid?"}
  E -->|Stale| C
  E -->|No safe fit| F["Defer or reject"]
  E -->|Yes| G["Prepare rank group"]
  G --> H{"All ranks agree?"}
  H -->|Clean refusal| I["Abort all ranks and await release"]
  H -->|Yes| J["Authorize one issue"]
  J --> K["Collect validated results"]
  J --> L["Join final device uses"]
  K --> M{"Owner decision"}
  M -->|Commit| N["Stream and publish eligible state"]
  M -->|Cancel| O["Suppress pending output"]
  L --> P["Retire or quarantine leases"]
```

The graph separates logical results and physical completion. A result buffer stays pinned until its host consumer releases it. A committed prefix acquires a cache hold before the issue drops its access rights. Uncertain progress goes to isolation even when a client has already disconnected.

## What changes hands

1. **Input.** The adapter normalizes a model revision, rendered token IDs, positions, tenant scope, adapter, sampler, grammar, stop policy and absolute output cap. Reject impossible lengths before reservation. A trace ID is diagnostic and grants no cache rights. Cache compatibility requires matching model revision, adapters, token and position identity, multimodal inputs, state representation and isolation domain; any mismatch must fall back cleanly to a shorter compatible prefix or a cold execution.
2. **Recovery.** Of 8,192 old positions, 6,144 match and 6,016 can be adopted. Replay 128 matching positions and recompute the 2,048 changed or dependent positions if the reconstructed history is still 8,192 long. Add the new suffix separately. A common block hash alone cannot recover missing recurrent state. Treat queued-plan references as soft hints for prefetch and eviction ([offload](../runtime/lib/state/offload.md)), and convert selected dependencies into hard execution pins only after revalidation and reservation; start transfers before launching the forward pass, and run forward execution only once every selected input is ready ([state transfer](../runtime/lib/transport/state-transfer.md)).
3. **Choice.** Price a replay chunk alongside active decodes on every rank. Include pending transfers, padding, graph bindings, future output and control credits. A cold row that exhausted its bypass budget must receive service or a bounded overload outcome.
4. **Issue.** The coordinator freezes a [step record](concepts.md). Each rank verifies its shard plan and the common order. Only the group launch ticket can authorize execution. A late graph miss cannot silently move one rank onto another collective schedule.
5. **Commit.** Validate lengths, generation, numerical status and score policy. An accepted owner cancellation wins over a later commit. Emit only approved output ranges and publish newly computed cache states strictly after their completion events are observed. A complete tool call can span many chunks. Preserve detokenizer, grammar and stop state across them.
6. **Retirement.** Join device, peer, DMA and host consumers, prevent future graph reuse of revoked bindings, then release obligations exactly once. On cancellation, retire all outstanding reads and writes before recycling storage. Rebuild a fresh snapshot after changes.

For a concrete fault schedule, walk [cancel and restart](../tests/conformance/cancel-restart.md). For the externally visible behavior, follow [the stream through drain](../runtime/lib/replica/backpressure.md).
