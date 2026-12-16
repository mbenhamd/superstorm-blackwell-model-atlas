# Choose a host profile, then prove it

**Proposed baseline.** Compile the ordinary Linux host targets in explicit ISO C++23 mode. Require C++20 concepts and spans, C++20 `std::endian`, C++23 `std::expected` and `std::byteswap`. Make multidimensional views a private implementation choice. Use separate translation units for device kernels. Pin a working dialect per provider and expose plain descriptors at the boundary. Runtime behavior must be identical whichever view library is used.

## The standard and the shipped library differ

ISO lists 14882:2024 as published. On 8 December 2026 it recorded the decision for a new draft ballot, then registered DIS 14882.2 on 9 December. C++26 features require individual qualification. [C01](https://www.iso.org/standard/91179.html)

| Probe after including the facility | Documented availability and policy |
| --- | --- |
| `__cpp_lib_expected` | Require at least 202202L and instantiate with a move-only success type. libstdc++ lists 12.1, libc++ 16. Require 202211L separately if using monadic operation chains. [C02](https://gcc.gnu.org/onlinedocs/libstdc%2B%2B/manual/status.html) [C03](https://libcxx.llvm.org/Status/Cxx23.html) |
| `__cpp_lib_mdspan` | Probe 202207L and instantiate the required strided indexing. libstdc++ lists 16.1, libc++ 18. An older library can use a validated project view. [C02](https://gcc.gnu.org/onlinedocs/libstdc%2B%2B/manual/status.html) [C03](https://libcxx.llvm.org/Status/Cxx23.html) |
| `__cpp_lib_byteswap` | Require 202110L. Exercise the exact 16, 32 and 64-bit integers used to decode weights. [C02](https://gcc.gnu.org/onlinedocs/libstdc%2B%2B/manual/status.html) |

## Keep a compiler receipt per image

Record host front end, actual standard library headers and loaded runtime, standard flags, hardening, device compiler and target. Compile, link and execute a minimal example of each required operation in the final image. Repeat through provider builds for shared declarations. A missing required facility fails configuration.

CUDA 13.5 lists C++23 on supported compiler pairs. The documented CUDA 13.4+ libc++ path requires Linux x86_64 or Arm64 SBSA, Clang and libc++ 22 or later, and explicit `-stdlib=libc++`. HIP documents reduced library support and no device exceptions. Never infer device eligibility from a passing host probe. Keep owning containers, error wrappers and allocator policies on the host. [C09](https://docs.nvidia.com/cuda/cuda-installation-guide-linux/) [C10](https://rocm.docs.amd.com/projects/HIP/en/latest/how-to/kernel_language_cpp_support.html)

## Harden release builds without false comfort

The production profile keeps input validation and a measured library hardening mode enabled under optimization. Treat each library configuration as a separate build artifact. Test the final image in an isolated child process using deliberate precondition violations and record which checks actually terminate that process.

| Library or tool | Required evidence |
| --- | --- |
| libstdc++ | Enable `_GLIBCXX_ASSERTIONS` explicitly. The documented optimized default omits it. In sanitizer builds, vector capacity annotations require consistent settings and only cover eligible standard allocators. Test PMR storage separately. [C05](https://gcc.gnu.org/onlinedocs/libstdc%2B%2B/manual/using_macros.html) |
| libc++ | Start with fast hardening. Compare extensive mode on replayed traces. LLVM 23.1 documents checks on span indexing, while checks on iterator dereference also depend on ABI options. Record both. [C04](https://releases.llvm.org/23.1.0/projects/libcxx/docs/Hardening.html) |
| Clang diagnostics | Apply `-Wunsafe-buffer-usage` to first-party host code. Isolate reviewed pointer conversions and document the source of each bound. A span built from an invented count preserves the mistake. [C07](https://clang.llvm.org/docs/SafeBuffers.html) |

GCC 16 explicitly lists incompatible changes affecting atomic wait/notify and semaphores relative to earlier experimental implementations. Rebuild all objects sharing synchronization state with the same qualified headers and runtime. Exercise cross-object wakeup after linking. A matching language flag or a plain C entry point does not repair shared incompatible wait state. [C11](https://gcc.gnu.org/gcc-16/changes.html)

### C++26 adoption decisions

GCC 16 lists experimental `inplace_vector` support. Evaluate it for short bounded lists of scheduling candidates. Probe the actual return type and full-capacity behavior of `try_push_back` before adoption. The current working draft describes an optional reference. Treat capacity exhaustion as an explicit scheduling outcome. Count the inline footprint across every simultaneously live slot and test relocation of all dependent views. [C11](https://gcc.gnu.org/gcc-16/changes.html) [C18](https://eel.is/c++draft/inplace.vector.modifiers)

GCC 16 offers opt-in reflection and still labels module support experimental. Trial reflection for offline descriptor audits behind a separate target. Keep the serialized format explicitly versioned. Clang's status table lists P2900R14 contracts as unsupported. Keep admission validation, domain isolation, budget checks and generation checks in ordinary control flow. [C11](https://gcc.gnu.org/gcc-16/changes.html) [C12](https://clang.llvm.org/cxx_status)

**Decision rule.** Compare release variants under identical traffic using cycles per scheduled row, host p99, GPU idle time and useful throughput. A faster unchecked build identifies work to investigate. Remove a redundant check only after proving which earlier invariant covers every call path.

## Where C++26 belongs in this design

Use the published host profile as the production candidate. Keep a separate experimental build for the current working draft. Test each proposed facility against a concrete ownership or latency problem. Discard an experiment if the supported build fails a required probe or the feature saves no measurable complexity or cost.

### Senders, completion and stop

The draft asynchronous execution model separates the operation state from the receiver's completion. An operation state must survive the operation and may be destroyed during a completion call. A provider adapter must avoid touching operation storage after invoking a receiver that can destroy it. [A22](https://eel.is/c++draft/exec.async.ops)

An execution adapter could represent artifact reads, copies and initialization as dependent asynchronous operations. Use a distinct owner for any device flight. If a timeout receiver reports stopped while DMA is pending, the transfer owner survives independently. Model two notifications, client termination and physical retirement. Compare the explicit owner loop and an execution adapter at the same queue depth, cancellation rate and allocator budget. No such dependency in the hot scheduling loop until both the lifecycle and exposed latency pass.

### Reclamation and contracts

Hazard pointers protect participants that actually announce protection through their protocol. RCU coordinates participants in a particular read domain. Neither automatically enrolls an asynchronous GPU reader. Keep the prefix tree single-writer with immutable routing snapshots. Consider read-side reclamation only after profiling snapshot overhead. Never use a host grace period as the last device fence. [A23](https://eel.is/c++draft/saferecl.hp) [A24](https://eel.is/c++draft/saferecl.rcu)

Draft contracts permit evaluation modes including ignore. Keep malformed input, resource pressure, cancellation and device errors in explicit runtime paths. Do not put an allocation, pin, counter transition or release in an assertion. False optimizer assumptions can cause undefined behavior. Require a dominating proof at the point where a fast path assumes alignment, finite inputs or non-aliasing. [A25](https://eel.is/c++draft/basic.contract) [A26](https://eel.is/c++draft/dcl.attr.assume)

**Release rule.** Toolchain identity includes standard library ABI, compilation mode, enabled feature macros and any hardening mode. Do not mix experimental synchronization facilities across independently built binary boundaries. Every experiment retains an equivalent path on the supported profile.
