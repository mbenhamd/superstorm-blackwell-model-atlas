[Research and control versions](../research/frontier/premix.md) · [Decision](../adr/0005-local-retention.md) · [Bench integration](../rfc/0002-benchmark-admission.md) · [Task profiles](task-profiles.csv)

# Is the queue benefit worth the cost of choosing victims?

**Experiment design. No GPU measurements.** Start on one replica at fixed placement. The first intervention changes only how the engine chooses a set of objects to withdraw. The controls retain the same eligible capture points, request ordering, batch budget, memory, kernels and precision. Preserve old and new decisions for comparison. Charging planner CPU time is mandatory.

## The first comparable run

Use one approved GLM-5.3-Flash export supported by both controls for G02. If there is no such export, record the missing combination. Keep E01 embeddings as a separate task control. A model name alone does not establish common weights, scales or tokenization. Consult the [artifact inventory](../models/fleet/checkpoints.csv).

| Profile | Change one thing | Evidence before any timed comparison |
| --- | --- | --- |
| G02 · GLM-5.3-Flash | Continue after 2,051 committed positions and cross a group of four with one accepted token. Fork the earlier branch. | Verify partial keys and gates, complete groups, latent history and recurrent plus convolution state against the [reference](../runtime/lib/state/restart-sets.md). |
| G01 · Qwen3.8-27B | Omit a convolution version on one rank. Also test a branch inside an earlier prompt. | Refuse that boundary and continue from a complete predecessor. Compare the next logits under the agreed numerical contract. |
| G04 · DeepSeek-V4.1-Flash | Cross position 16,384, reject part of a speculative continuation, then revisit the parent. | Compare committed history and the next distribution with a fresh forward. Rejected positions must remain invisible. |
| G06 · Mistral Small 4 | Split at 8,191 and 8,192. | Recompute the position-dependent query multiplier. Compare each side and the next logits with the unsplit path. |

Do not impose a recurrent-state workload on every architecture. Compare each checkpoint only against its own compatible controls. Repeat independently for the target AMD MI355X and NVIDIA B300 nodes. Record actual firmware, topology, peer links, NUMA placement, host capacity, GPU count and parallelism. One TP8 worker has no choice among independent replicas. A four-replica TP2 layout changes the experiment. Never infer routing gains by subtracting those runs.

## Order of the trials

1. **Establish correctness and relevance.** For identical inputs run a cold control, a simple append, rollback, an interior edit and two sibling branches. Include independent fresh requests and long tool pauses. Keep placement fixed. Check complete output and state after cancellation. Without material historical replay, investigate decode and transport first.
2. **Tune the two pinned engines.** Separate defaults from tuned results. In vLLM distinguish match unit, semantic or supported periodic retention, junction snapshots, queue admission and offload. In SGLang compare levels 2 and 3, then LRU with eligible state-cost eviction. Test joint recency only for a compatible full/window path. Log effective configuration and unsupported cells. Freeze each winner before paired trials.
3. **Isolate the proposed change.** On the same engine compare its normal policy with one bounded menu over the same extents and grants. Evaluate the incoming queue only. Log how many sets were offered, which lost the least history, how much work it took to choose and whether the same revision survived commit. Inspect a no-op, insufficient pool, duplicate ancestor, all-pinned menu and concurrent withdrawal. Count explicit deferrals.
4. **Separate tiers and routing.** Only after local losses are understood, add a fixed host budget, then peer copies and multiple replicas as separate factors. Compare visible transfer stalls, bytes per completion, contention and queue delay. Compare scheduling changes separately. Keep the same arrival series and observed live replication for the two arms.
5. **Repeat through the service.** Run each arm directly and through Conduit in a separate block with the same model binding. Link attempts by opaque IDs and the [pinned package contract](../rfc/0002-benchmark-admission.md). Preserve transport failures, abandoned work, cold startup, cutoffs and long-running unfinished sessions. The worker's internal prefill clock cannot replace the client clock.

Use recorded arrivals and measured runs. No latency projection substitutes for a sample. Report completed eligible sessions per allocated GPU-hour with quality, first useful output, inter-token gaps, oldest fresh wait, errors and timeouts. Separately report logical prompt throughput, first-pass forward work, repeated work, scheduler p99, copy stalls and memory by pool. Respect the [paired analysis and holdout rules](statistics.md).

## Inspect one first-pass record

The [optional reader](../tests/check_restart_trace.py) consumes one complete, approved first-pass JSON object per line for one study block. Its input is a diagnostic subset of the full attempt ledger. An observation key must be unique within its arm and an attempt ID unique in the block. The following **arithmetic control** assumes a previously captured complete point at 56,000 and a last surviving point at 40,000. Those facts need observation. A bare match at 56,000 cannot tell whether the snapshot was ever saved.

```json
{"arm":"control","request":"r","attempt":"a","revision":"v","execution_revision":"v","plan":"local","T":60000,"H":56000,"K":59999,"C":56000,"G":40000,"L":40000,"P":40000,"forward":20000,"extra":0}
```

With those inputs, 40,000 positions are skipped, 16,000 repeated and 4,000 new. Substituting C = 40,000 moves the same 16,000 from lost to uncaptured. A peer execution at 56,000 with G = P = 56,000 and L = 40,000 has no repeated history despite the local gap. Log the independent first-pass counter as `forward` and extra full-position work as `extra`. Use `L: null` for no proved local point. See the [full field definition](../rfc/0005-restart-traces.md).

```sh
python3 -B tests/check_restart_trace.py
python3 -B tests/check_restart_trace.py --jsonl first-passes.jsonl
```

The optional run rejects unknown fields, mixed revisions and impossible counts. Missing records cannot be recovered from this subset. Join the parent attempt ledger and disclose coverage separately. No adapter claims to recover these observations from existing dashboard percentiles.

## Decision rule

Stop on a wrong continuation or a broken ownership invariant. Investigate when replay drops but client wait grows. Examine planning, copies and interference with new arrivals before adding more state. If the incumbent or its extension meets the [predeclared service targets](QUALIFICATION.md), retain it. Continue the independent path only with a reproducible residual problem and a matched benefit after all costs.
