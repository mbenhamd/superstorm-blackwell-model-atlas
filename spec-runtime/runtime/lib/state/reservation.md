[Home](../../../README.md) · [Feasibility](feasibility.md) · [Issue protocol](../replica/issue-protocol.md)

# Price a candidate once across every resource

Distinguish logical capacity from [remappable physical backing](vmm.md) and [usable host tiers](offload.md). Both must pass the same reservation logic.

A scheduler scores a snapshot. The single mutation owner accepts a versioned delta. A rank verifies actual binding feasibility before launch. The compact snapshot may understate availability. It must never mint authority by predicting that a read will finish.

## What must be charged

| Resource | Required snapshot and delta | Invalid shortcut |
| --- | --- | --- |
| Per rank and pool | Generation, free count by size class, alignment, accessible memory space, fitting ranges or conservative certificate. Charge private tails, append, verification and repair. | Treat aggregate free bytes as a single extent. |
| Shared state | Page key, byte range, every cache hold, reader and writer, pending transfer and graph binding. Name each obligation created and discharged. | Add parent bytes once per evicted child. |
| Simultaneous temporaries | Execution bucket, lane, live intervals, layout conversions, split attention, receive rows, expert expansion, graph instances, old and new copies. | Add unrelated maxima blindly or use only the largest individual buffer when lifetimes overlap. |
| Scarce host resources | Pinned and pageable bytes, frame and transfer slots, control records per phase, result and output credits, supervisor capacity. | Assume that progress always has a spare queue slot. |
| Future progress | Remaining worst-case state for admitted rows, joint completion order or separately reserved recovery action. | Grant the current step because each individual pool can serve someone. |

For a plan phase and one pool, compare the live union of physical ranges plus new disjoint allocations to capacity. At any instant, resident memory includes idle reservations, active leases, quarantined ranges and unused but retained arena space. Count an alias once in bytes and once per obligation in the ledger. The two counts answer different questions.

## A transaction that looks affordable

Suppose ranks 0 and 1 have 96 and 80 MiB free. Dropping two siblings would release 60 MiB of shared storage on each, but rank 1 still has a DMA reader. A replay wants 112 MiB per rank at peak. Rank 0 could reach 156 MiB after safe retirement. Rank 1 still has only 80. Do not send a partial launch. A smaller 72 MiB plan fits the byte test but may fail if the largest aligned free span on rank 1 is 48 MiB and the kernel requires one 64 MiB block. Replan with a qualified split layout or wait.

## Serialize the mutations

1. Read the epoch, plan fingerprint, row versions and per-resource revisions. Derive a bounded list of removals, additions, ranges, scratch intervals and credits. Treat a predicted release as unavailable until proved.
2. Sort distinct physical keys. Recompute the final reference set after the **union** of removals and additions. A new copy lease or changed placement invalidates the dependent prices. Reject stale deltas and rescore. Versions include independent background operations.
3. Check every phase, [joint progress](feasibility.md), slot generation and [receipt capacity](../transport/queues.md). Reserve under a unique issue through a preallocated undo record. Publish a coherent reservation to subsequent decisions. On rank-local refusal before authorization, abort all contacted ranks. Restore reversible deltas only after release proof. A refusal after authorization enters group recovery.
4. Separate irreversible cache maintenance into its own committed transition. Never restore an already overwritten victim through counter rollback. After authorization use retained ownership, final-use evidence or quarantine.
5. On fault injection after every mutation, reconcile per-pool bytes, holds, live IDs and available receipt slots against a slow independent ledger. Duplicate messages must leave it unchanged. Measure rescore rate and owner CPU time before introducing finer-grained versions.
