# A schedule that exposes premature reuse

For the extension to arbitrary lease identifiers, see [MEM-01 and MEM-02](../../../specifications/retirement.md). The [bounded reproduction](../../../rfc/0001-verification.md) adds an overlooked fourth reader. The [refund contract](../../../specifications/release.md) explains why all readers must refer to the same charged storage.

Consider a cancelled issue with four observable events. G is completion of the last compute read, D is the last DMA read, P is the last peer read and X is the coordinator's cancel transition. The three reads were authorized before cancellation. Assume their completions are independent and no other reader, cache hold or replay binding survives.

The accompanying [last-use.csv](../../../bench/evidence/last-use.csv) enumerates every permutation exactly once. Positions start at one. A naive allocator returns storage immediately once X and G have occurred. A joined allocator waits for X and all three final uses.

| Result | Reason |
| --- | --- |
| 24 legal orders | Four distinct observations with no dependencies after issue. |
| 12 premature returns for the naive rule | Any order ending in D or P has at least one outstanding reader when the naive rule releases. There are 2 × 3! such orders. |
| 0 premature returns for the joined rule | The release is last in this finite model. A subsequent reusable graph requires an additional revocation condition. |

**Minimal witness.** X, G, P, D. Returning the range after G lets a new generation overwrite data both pending consumers still read. A generation check on the later completion cannot retract a read already issued to hardware.

## A callback and a replay right change the answer

For a range with a remaining host reader H and a live replay permission B, the four-event rule releases early in 240 of 720 independent orders. End host access and revoke future launch rights. Include any replay already submitted in the final-use proof. If a valid dependency makes D precede G, a separate wait for D is redundant. The [expanded experiment](../../engineering/cpp/memory-management.md) and [executable checks](../../../tests/conformance/memory.md) keep these assumptions explicit.

## Completion evidence is provider-specific

CUDA documents that a query on an unrecorded event can succeed and a later record replaces the state used by future queries. HIP documents undefined behavior when recording an event already being recorded. Require a recorded generation, known producing stream, successful enqueue status, ordered waits and no pooled-event reuse while the old identity remains observable. [A14](https://docs.nvidia.com/cuda/cuda-runtime-api/group__CUDART__EVENT.html) [A15](https://rocm.docs.amd.com/projects/HIP/en/latest/reference/hip_runtime_api/modules/event_management.html)

A join can be represented by dependencies ordered before the next write, or by observing physical completion. A boolean in host memory is adequate only when its producer has proved those dependencies. A blocked or failed stream needs an independent supervisor.

These 24 orders are a bounded mathematical check, not a measured rate, device memory-model proof or exhaustive test of the actual transport. The model omits stale replay, concurrent issuance, additional cache owners and missing observations. Those cases add obligations.
