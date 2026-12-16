---
name: sr-cpp-async-retirement
description: In spec-runtime, determine when C++ queued, pooled or accelerator buffers and handles may be reclaimed after asynchronous work. Use for inference KV cache leases, CUDA or HIP events, arena reuse, cancellation, delayed callbacks, graph replay, duplicate receipts, partial submission and worker restarts.
---

# Establish the last use of each allocation

Compare the per-range proof against the two-rank issue model. Do not equate the cancellation observation with the publication decision or either rank’s final-use receipt.

[last-use](../../../runtime/lib/state/last-use.md) · [issue-protocol](../../../runtime/lib/replica/issue-protocol.md) · [issue-orders](../../../tests/conformance/issue-orders.md) · [cancel-restart](../../../tests/conformance/cancel-restart.md)

Reproduce the [reader-order witnesses](../../../tests/conformance/memory.md) with `python3 tests/check_memory.py`. Adding a reader requires a corresponding completion edge and a failing order for the old rule.

## Build the proof from actual consumers

Trace one physical range and one issuance through the producer, queue, provider and allocator. Read the protocol and all paths that return storage. Keep the release decision specific to that range. Identify the owner of the release decision and record each consumer, access mode, permission to issue future work, final-use signal and the ordering edge it proves. Include host callbacks, staging copies, graph replays, peer reads, cache holds and writers only where applicable.

Keep the decision to publish output separate from the decision to recycle storage. Write a predicate for the earliest legal next conflicting access. Close further access rights and establish that every earlier conflicting use has finished or is demonstrably ordered before that next access. Do not equate cancel, timeout, host scope exit, enqueue, result availability or a reference count with hardware completion. Allow reuse of a staging allocation earlier than an unrelated output if its own proof permits it.

## Follow the ownership transition

1. **Before issue** reserve the stable owner, completion records and failure capacity. Roll back local work on proven non-submission. If remote preparation occurred, account for every provisional binding before returning its bytes.
2. **At possible issue** transfer obligations before a callback, partial submission or exception can escape. On ambiguous acceptance retain charges, resolve status or isolate the affected work. Avoid optimistic retry with the old storage.
3. **On completion** match the owner epoch, issue, slot generation, distinct lease and consumer or an equivalent unique key. Require the correct phase. Serialize accounting or prove its synchronization. Consume each receipt at most once. A duplicate reader receipt cannot close a different reader.
4. **On cancellation or restart** close issuance rights, respect the publication decision, and retain every live obligation. A new counter rejects stale messages. Independently prove physical isolation or drain before address reuse. Quarantine uncertain storage with an explicit recovery owner and capacity cost.
5. **At reuse** check that no cached plan can launch another read, all required joins hold, dependents have been destroyed and a fresh identity will be used. Prove conservation per lease and physical capacity separately. Multiple read leases can refer to one page.

For CUDA, verify the event was successfully recorded after the relevant work on the intended stream. A query before first record can succeed, and re-recording changes the captured work for later queries. For HIP, avoid re-recording an event still being recorded. Associate evidence with a recording generation. Check the actual vendor versions and error paths in [CUDA event management](https://docs.nvidia.com/cuda/cuda-runtime-api/group__CUDART__EVENT.html) or [HIP event management](https://rocm.docs.amd.com/projects/HIP/en/latest/reference/hip_runtime_api/modules/event_management.html).

## Find a small counterexample

Run [scripts/check_orders.py](scripts/check_orders.py) with Python 3.9+ from this skill directory. Give one uppercase letter to each required observation. Encode only guaranteed precedence edges. Distinguish the required signals from those actually checked at release.

```sh
python3 scripts/check_orders.py --events XGDP --wait XG
python3 scripts/check_orders.py --events XGDPHB --wait XGDP
python3 scripts/check_orders.py --events XGDPHB --wait XGDPHB --strict
```

In this example X closes the request to new work, G ends compute, D ends a transfer, P ends peer use, H ends host access and B revokes a replay binding. Assume all pending uses were already authorized. If a recorded G provably follows D, add `--before DG`. Use a completion event instead of X on a successful path where appropriate. Ensure each signal describes a real proof, not an expectation.

Interpret `early` as a count of premature orders. `release_after` is one-based. With `--strict`, exit 1 means an early release exists. Exit 2 means invalid input. The helper enumerates at most eight distinct once-only signals and matches a conjunction. It cannot cover missing events, duplicates, overlapping epochs, weak memory, timestamps or real device behavior. A zero count tests the model only.

## Check the implementation separately

Replay a witness through a small fake provider with a paused consumer. Try a missing signal, a duplicate, two readers on one page, a stale receipt after reissue, callback reentry, and both cancellation/commit orders. Assert no premature reissue, one decision per live request, no lost charges and eventual recovery given progress. For hardware claims run the corresponding native tests.

Return the minimal schedule, predicate before and after, per-range ownership timeline, evidence actually run and residual unknowns. In a design-only tree provide a precise test expectation and keep implementation status explicit.
