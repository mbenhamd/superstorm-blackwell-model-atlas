[KV-03 specification](../../../../specifications/retention.md) · [Lean definition](../../../../formal/SpecRuntime/KVCache/Retention.lean) · [Decision](../../../../adr/0005-local-retention.md)

# Compare the same withdrawal in Lean, C++23 and Python

Run from the root with Lean 4.24.0 on PATH. The [driver](check_retention.py) builds two pristine Lean modules and the [host executable](retention.cpp) in a temporary directory. The regular lane uses C++23 with warnings as errors, optimization and NDEBUG. The second command repeats the work under AddressSanitizer and UndefinedBehaviorSanitizer. On macOS the latter run excludes leak detection.

```sh
python3 -B tests/conformance/changes/retention/check_retention.py
python3 -B tests/conformance/changes/retention/check_retention.py --sanitizers
```

The [selector](retention.hpp) borrows its directory, queue and menu for one synchronous call. The caller retains all storage. A returned index has meaning only for the original menu and revision. No worker is launched, no address escapes and no permission to overwrite memory changes. Invalid directory IDs, zero sizes or unrepresentable totals fail closed. Operational code must distinguish malformed input from a well-formed menu with no feasible choice.

## The distinguishing case

IDs 1 and 3 are three-byte snapshots. IDs 2 and 4 are two-byte terminal pages. ID 5 is readable and protected. A requires 5, 1 and 2 at depth four. B requires 5, 3 and 4. Both have explicit cold input. Withdraw 1 and 4 to lose eight positions. Withdraw 1 and 2 instead to lose four. Either removes five bytes from pool 0. ID 6 lives on another pool and cannot make up a deficit on pool 0. These small integers define a unit test.

## Bounded differential check

[Matrix.lean](Matrix.lean) executes the checked definitions. C++ computes the same two-waiter result from owned values. Python encodes the physical requirements directly as masks and computes the minimum pair of lost positions and menu index. Compare every selected index and score, including refusals. The Cartesian product is exhaustive only over these inputs.

| Dimension | Variants |
| --- | --- |
| Per-request cap | 0, 2 or 4 for each request |
| Availability of depth zero | Independently present or absent for each |
| Alternate snapshot for A on pool 1 | Absent or present |
| Protection of snapshots 1 and 3 | Four pin masks |
| Pool deficits in bytes | 0, 4 or 5 on pool 0 and 0 or 7 on pool 1 |
| Offer order | A fixed twelve-entry menu and its reverse |

There are 3,456 inputs. The local run yielded 1,736 choices and 1,720 refusals in all three implementations. The fixed menu includes a repeated ID, a protected ancestor, an unknown ID and a no-op. The queue includes an unsupported depth with an unknown ID and a positive depth with empty dependencies. Separate C++ regressions cover overflow, a malformed directory, no menu, first ties and a zero-depth option that also requires an object. These examples do not establish equivalence on arbitrary inputs or the fidelity of a GPU descriptor.
