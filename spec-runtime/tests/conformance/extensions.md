[Home](../../README.md) · [Decision brief](../../architecture/execution.md) · [Memory fixtures](memory.md) · [Extension checker](../check_extensions.py) · [C++23 fixture](transfer_contracts.cpp)

# Reproduce the graph, routing and provider checks

The reference environment is x86-64 Linux, GCC and G++ 14.2, libstdc++ and Python 3.10 or later. Each driver uses a temporary build directory. No model, network connection or GPU is needed. The Python checks keep their comparisons active under optimization. The C++ fixture uses explicit failure checks under `NDEBUG`.

```sh
python3 tests/check_memory.py
python3 tests/check_extensions.py --abi
python3 tests/check_memory.py --sanitizers
python3 tests/check_extensions.py --abi --sanitizers
```

`--abi` is specific to the [proposed x86-64 offer](../../runtime/providers/binary-contract.md). It compiles the two C fragments and links a synthetic host and provider in both language directions. Omit this option on a machine without that target. Use `--cxx` and, for the extension checker, `--cc` to select compilers.

## Observations for this revision

| Experiment | Observation | Boundary |
| --- | --- | --- |
| [Import graph](../../architecture/skeleton.md) | 49 base and 54 expanded targets. 22 forbidden imports and eight equal-size substitutions rejected. | Checks include cycles, selected closures, domain rules, counts and malformed references. They do not prove every direct edge is desirable or validate an actual binary. |
| [Handoff](../../runtime/lib/flow/handoff.md) | Python enumeration and separate C++23 implementation agree on 90 orders. Cancellation-only release fails in 75. A copy rule releases an alias early in 40. | Six once-only observations with stated precedence. The host fixture also tries duplicates, stale identifiers, malformed ordering and reuse while the copied destination is outstanding. It does not submit hardware work. |
| [Coverage](../../runtime/lib/flow/handoff.md) | 1,555 traces. A count check accepts 216. The exact ordered three-item map accepts one. | Illustrative fixed row widths. No external model or index was run. |
| [Yield budgets](../../runtime/lib/policy/yield-budget.md) | 1,060 integer cases, 2,120 half-tick cases and 212 sensitivity cases. [All integer rows](../../bench/evidence/yields.csv) reproduced. | One urgent arrival, one initial job and synthetic exclusive service. No measured latency. |
| [Fork sizes](../../research/engines/vmm.md) | Over 36,873 cases a packed candidate occupies less, equal and more storage than 64-token slots in 2,624, 920 and 33,329 cases. | Elementary layout arithmetic. No claim about mapping support, bytes moved per second or real request frequencies. |
| [Precision](../../research/engines/device-evidence.md) and [solver history](../../runtime/tasks/visual/README.md) | The example needs 1.25, absent from 2,040 pure scale-magnitude pairs. Two warmup paths have equal predicted latent and different corrected state. | Exact rational examples and byte arithmetic. No accelerated tensor operations, trained model quality or implemented solver. |
| [Provider layout](../../runtime/providers/binary-contract.md) | C11 and C++23 agree on the proposed 48-byte offer under the tested ordinary and short-enum flags. Both reject packing to one-byte alignment. | Each direction accepts one complete offer and refuses eight invalid cases. No dynamic loading, real extensions or driver calls. |
| [Profile bindings](../../bench/tasks.md) | 28 core and four visual profiles. G01–11 partition all 23 checkpoints once. Fifteen deliberately broken bindings fail. | Tests ownership, named readers, exact row IDs and qualification state. Native support is still open. |

## Instrumentation limits

The optimized check used `-O3 -DNDEBUG -D_GLIBCXX_ASSERTIONS`. In this execution environment the unsuppressed prior suite reached a LeakSanitizer fatal error under tracing. It did **not** complete the leak check. The following explicitly limited reruns passed for address and selected undefined-behavior checks with frame pointers and fail-fast recovery.

```sh
ASAN_OPTIONS=detect_leaks=0 python3 tests/check_memory.py --sanitizers
ASAN_OPTIONS=detect_leaks=0 python3 tests/check_extensions.py --abi --sanitizers
```

Repeat unsuppressed on a compatible host before claiming leak coverage. A synchronous finite model has no concurrent workers to validate with TSan. Exercise actual queues under a separate thread-sanitized build once they exist. Device reads, stream ordering, transport visibility, dynamic loading, processor outputs, numerical behavior and service speed remain untested. The [46 checkpoint-device cells](../../models/fleet/checkpoints.csv), [28 base task profiles](../../bench/task-profiles.csv) and [two visual experiments](../../bench/visual-profiles.csv) retain their open status on both devices.
