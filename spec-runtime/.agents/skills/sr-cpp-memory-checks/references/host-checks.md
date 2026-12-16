# Host check recipes

Prefer the project's presets, wrappers and pinned toolchain. The following commands illustrate a single **trusted**, self-contained host test in the current directory. Substitute its path for `case.cpp`. Use a fresh build directory per mode and instrument both compilation and linkage. Ensure checks inside the test still execute with `NDEBUG`.

## GCC with libstdc++ on Linux

```sh
out=$(mktemp -d) || exit 1
g++ --version
g++ -std=c++23 -Wall -Wextra -Wpedantic -Wconversion -g -O1 \
    -D_GLIBCXX_ASSERTIONS -fsanitize=address,undefined \
    -fno-omit-frame-pointer -fno-sanitize-recover=all \
    case.cpp -o "$out/asan" && "$out/asan"
g++ -std=c++23 -Wall -Wextra -Wpedantic -O3 -DNDEBUG \
    -D_GLIBCXX_ASSERTIONS case.cpp -o "$out/release" && "$out/release"
```

Propagate a failing compile or run to the caller. Record each exit code. For a threaded host test use a separate executable.

```sh
g++ -std=c++23 -O1 -g -pthread -fsanitize=thread -fno-omit-frame-pointer \
    case.cpp -o "$out/tsan" && "$out/tsan"
```

Check the actual headers and loaded runtime. Use consistent library settings across relevant translation units. Reserve `_GLIBCXX_DEBUG` for a compatible, separately built configuration. Do not mix incompatible container ABIs. Probe actual hardening for the operations in use. For libc++, consult the installed release's hardening modes and configure a matching mode. Measure costs against the same workload, compiler, optimization and allocator.

## Interpretation

| Question | Appropriate evidence | Residual risk |
| --- | --- | --- |
| Did the test touch freed storage or a poisoned red zone? | ASan with debug info and a delayed consumer | Live slabs can conceal logical invalidation. Verify size and generation separately. |
| Did selected undefined operations occur? | UBSan with explicit checks and fail-fast recovery policy | Unsigned wrap, most initialization errors and many lifetime violations need other checks. |
| Did allocations leak? | LSan where supported, clean process exit and a counting provider | Tracing may prevent LSan from running. Log any disabled feature. Reachable retained resources may still be wrong. |
| Was uninitialized data consumed? | Warnings plus a separate supported Clang MSan build with instrumented dependencies | Partial instrumentation can mislead. MSan is a host tool. |
| Did host accesses race? | TSan on instrumented producers and consumers with deliberately varied scheduling | Untested schedules, synchronization omitted by tooling and device ordering remain open. |
| Did the production path reject an invalid range? | A normal checked API test under optimization with assertions disabled, plus any isolated library probes | Runtime assertions may be compiled out and implementation checks differ. |

Use [GCC instrumentation](https://gcc.gnu.org/onlinedocs/gcc/Instrumentation-Options.html), [libstdc++ macros](https://gcc.gnu.org/onlinedocs/libstdc++/manual/using_macros.html), [libc++ hardening](https://libcxx.llvm.org/Hardening.html), [ASan](https://clang.llvm.org/docs/AddressSanitizer.html), [UBSan](https://clang.llvm.org/docs/UndefinedBehaviorSanitizer.html), [MSan](https://clang.llvm.org/docs/MemorySanitizer.html) and [TSan](https://clang.llvm.org/docs/ThreadSanitizer.html) to resolve version and platform differences.
