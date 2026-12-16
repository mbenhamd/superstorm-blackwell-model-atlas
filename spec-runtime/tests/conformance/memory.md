[Home](../../README.md) · [Verification plan](../verification-plan.md) · [Lifetime review](../../runtime/engineering/cpp/memory-management.md) · [Order counts](../../bench/evidence/memory-orders.csv)

# Reproduce the memory contracts

Use a C++23 Linux host with Python 3.9 or later and a compiler with `std::expected`. The reference run used GCC 14.2 and libstdc++. This is a standalone test of the design. Neither an accelerator nor a running inference server is needed.

From the project root, run the [host test driver](../check_memory.py).

```sh
python3 tests/check_memory.py
python3 tests/check_memory.py --sanitizers
```

The second command includes the first. It needs the matching ASan and UBSan runtimes. Supply `--cxx /path/to/g++` to choose another compiler executable. The driver uses a temporary build directory and propagates compilation failures, nonzero exits, invalid witnesses and inconsistent results. It leaves the checkout unchanged.

## Three checks that answer different questions

1. **Can the original result be reproduced?** Reconstruct all 24 permutations and compare the release positions, unprotected readers and verdicts against [last-use.csv](../../bench/evidence/last-use.csv).
2. **Does the proposed rule wait for every relevant use?** Invoke the [order checker](../../.agents/skills/sr-cpp-async-retirement/scripts/check_orders.py) on the six [reference scenarios](../../bench/evidence/memory-orders.csv). Check the strict exit code, witness and count. Exercise five invalid inputs including a cyclic dependency. Compare the independent C++ enumeration with the same table.
3. **Do the sample types preserve their promises?** Build [memory_contracts.cpp](memory_contracts.cpp) with optimization and `NDEBUG`. Check partial acquisition, invalid transfers, destination-relative views, range arithmetic, bounded allocation and a two-reader slot. The instrumented run disables optional copy elision and compares the complete output.

## Change the model

X closes future request use, G ends compute, D ends transfer, P ends peer use, H ends host access and B revokes a replay right. The first command deliberately exposes a failing order. The second requires evidence that D precedes G, so G accounts for D.

```sh
python3 .agents/skills/sr-cpp-async-retirement/scripts/check_orders.py --events XGDPHB --wait XGDP
python3 .agents/skills/sr-cpp-async-retirement/scripts/check_orders.py --events XGDPHB --before DG --wait XGPHB --strict
```

Expect 240 premature releases among 720 orders in the first case and zero among 360 in the second. These counts describe different sets of legal orders. To remove another check, first document the guaranteeing dependency, then test both the constrained model and its unconstrained control.

An event in this model occurs exactly once. Use the [cancellation trace](cancel-restart.md) for missing receipts, duplicates and restart. In the [two-rank issue model](issue-orders.md), a range's complete proof contributes to its rank's final-use receipt. A cancellation observation alone supplies neither the group decision nor that proof.

## Apply the checks to the five tasks

Use these cases when implementing each task. They are additional test specifications. The current executable covers the common host invariants only.

| Task | Pause or reorder | Required observation |
| --- | --- | --- |
| [Generation](../../runtime/tasks/generation/README.md) | Cancel after verification with a peer still reading a shared prefix | Stop new publication while retaining the pending read lease. A sibling keeps its own lease. |
| [Embedding](../../runtime/tasks/embedding/README.md) | Complete a batch in reverse order while one response is blocked | Preserve item identity and retain each borrowed output until copied or released by the serializer. No sequence cache is required. |
| [Speech](../../runtime/tasks/speech/README.md) | Flush the stream while the last chunk still references samples | Keep sample storage and its coordinate mapping live through the last consumer. Reject late updates from an older stream generation. |
| [OCR](../../runtime/tasks/ocr/README.md) | Cancel a page after issuing two crops and delay one completion | Keep the shared raster charged until the last reader or proven isolation. Preserve a single terminal parent decision. |
| [Multimodal](../../runtime/tasks/multimodal/README.md) | Reuse the same image at two positions and abandon one branch | Keep placement identities separate. Releasing one consumer leaves the second binding intact. |

Check the [parent and child protocol](../../runtime/lib/flow/parent.md) before returning any physical bytes. Logical termination, completion of one child and the final memory receipt may occur at different times.

## Evidence boundary

The host driver is separate from the proposed production build graph. It does not execute actual scheduler code, concurrency, device transfers or kernels. Keep leak coverage explicit if the execution environment prevents leak detection. Run the [optimized and race checks](../verification-plan.md) on the implementation, then collect [native conformance evidence](dual-device.md) for each device. Host results leave the qualification records untouched.
