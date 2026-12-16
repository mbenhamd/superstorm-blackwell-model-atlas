# Order collectives across in-flight steps

A tensor-parallel reduction and an expert exchange may share ranks and use different communicators. If rank zero issues the reduction first while rank one waits on the exchange, a cycle can form even when each communicator's own sequence looks valid. NCCL requires matching issue order. Its implicit launch ordering still depends on host order. Capture membership and replay also require agreement. [D11](https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/usage/groups.html) [D12](https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/usage/communicators.html) [D13](https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/usage/cudagraph.html)

## Proposed bounded protocol

Use one issuing thread per rank. Permit two slots only for independent microbatches with distinct leases and nonaliasing communication workspaces. Start with one slot for any path lacking proven independent buffers. Keep an overlapping sequence behind its previous commit unless a separately validated speculative policy owns rollback.

| State | Evidence needed to progress |
| --- | --- |
| Reserve | Bind epoch, never-reused issue number, logical step, slot generation, placement version, group membership and capture mode. Every rank reserves worst-case storage before the coordinator issues a launch ticket. |
| Issue | Project one globally ordered communication schedule onto each rank. Match operation, root, dtype and count rules. For variable transfers verify each sender and receiver agree. Empty ranks execute the agreed empty or padded path. |
| Complete | Track provider submission status, communication health, peer visibility and compute and copy fences. Buffer reuse requires every final consumer, including remote readers, to be done. |
| Commit | Accept each matching `Completion` once. The owner resolves token IDs, accepted lengths and terminal status in sequence order. Retire a slot only after all resource obligations clear. |

The schedule spans **both** slots. An early second slot cannot overtake the first rank group's next collective. A local graph miss before group authorization requires a group abort, release proof and replanning under a fresh issue. Once the group is marked potentially issued, missing acknowledgments mean uncertain work. Stop admission, quarantine the epoch and fail the group on deadline. Never reuse a slot on a timeout alone.

NCCL warns some asynchronous failures prevent completion. RCCL exposes status and abort interfaces. Qualify teardown separately for each provider, including one-sided transports whose progress may lie outside the collective library. An independent supervisor must handle a blocked issuing thread. [D12](https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/usage/communicators.html) [D14](https://rocm.docs.amd.com/projects/rccl/en/latest/api-reference/library-specification.html)
