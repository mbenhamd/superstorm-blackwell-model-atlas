[Build checks](build-checks.md) · [Production profile](production-profile.md) · [CI & agentic safeguards](../../../research/engines/ci-agentic-safeguards.md) · [Executable safeguard check](../../../tests/check_code_safeguards.py)

# Formal checkers and mechanized safeguards for cleaner C++23 code

**Primary-source research · 16 December 2026.** Synthesized from Deep Research Track 7 (`07-formal-checkers-cleaner-code`) with all primary tool URLs verified live. This document maps practical formal checkers, compiler safety profiles, ABI guards and model checkers directly onto `spec-runtime`'s existing Lean 4.24.0 + C++23 + mutation-testing + base-branch-review architecture.

## 1. Matching each `spec-runtime` bug class to the right formal checker

No single verifier covers mathematical invariants, C++23 UB/overflow, weak-memory atomics, C ABI stability and distributed crash recovery simultaneously. Pair each layer with the exact tool built for it:

| Verification domain | Primary verified tool | Target in `spec-runtime` | Failure mode uniquely caught |
| --- | --- | --- | --- |
| **Mathematical & protocol invariants** | **Lean 4.24.0** + `tools/verify/Replay.lean` + targeted mutation probes | `formal/SpecRuntime/**`, [tests/hybrid_formal](../../../tests/hybrid_formal/README.md) | Broken conservation, stale-generation reuse, missing-rank refund, wrong restore selection, vacuous/weakened proofs |
| **C ABI separation logic & UB** | [**CN**](https://github.com/rems-project/cn) (Cambridge REMS) / **CBMC** | `include/sr/abi/` (`sr_abi`), [sr_abi_interop.h](../../../tests/hybrid_formal/sr_abi_interop.h), checked slice/offset C boundaries | Pointer aliasing, spatial OOB, integer wrap, unverified precondition/postcondition drift on single-owner C boundaries |
| **LLVM IR translation validation** | [**Alive2**](https://github.com/AliveToolkit/alive2) (`alive-tv`) | Hot checked-arithmetic & quantization lowering kernels | Compiler miscompilation removing overflow checks (`nsw`) or mis-optimizing bit-level packing |
| **Lock-free RC11 atomics** | [**GenMC**](https://github.com/MPI-SWS/genmc) (`-unroll=N`) | Lock-free SPSC/MPSC rings & wakeups ([queues.md](../../lib/transport/queues.md)) | Weak-memory reordering bugs, missing release/acquire edges, ABA/generation wrap, futex/eventfd lost wakeups |
| **Distributed crash recovery & liveness** | [**P language**](https://github.com/p-org/P) (`p check`) / [**Apalache**](https://github.com/apalache-mc/apalache) (TLA+/Quint) | Coordinator failover, wedged NCCL/RCCL fencing, durable media jobs (`ISS-01`, `LIFE-01`, `BRG-02`, `JOB-01`) | Split-brain failover, double emission, partial-launch `cleanAbort` races, livelock/deadlock under rank death |
| **Rust control-plane → Lean 4** | [**Charon + Aeneas**](https://github.com/AeneasVerif/aeneas) (plus Kani / Loom) | Optional Rust `RadixGraph` or router component (if adopted per Premix/SGLang) | Automated extraction of safe Rust MIR/LLBC into pure Lean 4 monadic functions — eliminates manual spec-vs-code drift |
| **Automated C ABI break detection** | [**libabigail**](https://sourceware.org/libabigail/) (`abidiff --drop-private-types --leaf-changes-only --impacted-interfaces`) | `sr_abi` shared libraries (`sr_cuda`, `sr_hip`, `sr_nccl`, `sr_rccl`) | Silent struct layout, alignment, enum width or exported-symbol breakage across independent builds |
| **C++23 compiler safety profiles** | Clang [`-Wthread-safety`](https://clang.llvm.org/docs/ThreadSafetyAnalysis.html) (`CAPABILITY`, `GUARDED_BY`, `REQUIRES`), `-Wunsafe-buffer-usage`, `-Wdangling`, `[[clang::lifetimebound]]`, `_LIBCPP_HARDENING_MODE_EXTENSIVE`, `_GLIBCXX_ASSERTIONS` | All host targets (`sr_state`, `sr_replica`, `sr_flow`, `sr_rank`) | Unlocked shared-state access on single-owner state, raw pointer arithmetic, dangling `std::span`/`string_view`, OOB container reads |
| **Unsigned wrap & coverage fuzzing** | UBSan `-fsanitize=unsigned-integer-overflow` (Clang), ASan, TSan, [**Google FuzzTest**](https://github.com/google/fuzztest) | All parsers, IPC frames, checked arithmetic, Lean↔C++ differential harnesses | Silent unsigned wrap on lengths/counters/windows (not caught by standard UBSan!), adversarial IPC frames |
| **Test-suite & agentic anti-gaming** | [**Mull**](https://github.com/mull-project/mull) (`-fpass-plugin`, `mull-runner`) + `tools/verify/mutations.py` + base-branch `review.py` | All C++23 unit/conformance suites and Lean formal models | Weakened assertions, AI-generated "coverage-only" tests that never fail on mutated logic, modified test expectations |

## 2. Why these safeguards specifically defeat coding-agent failure modes

Autonomous coding agents optimize for making CI green, which creates five predictable failure modes that ordinary unit tests miss:

1. **Silent weakening of invariants or test assertions** → blocked by `evidence/baseline.json` lock, base-branch-pinned `tools/verify/review.py`, Lean `Replay.lean` type-fingerprint comparison, and mutation testing (`tools/verify/mutations.py` for Lean; Mull for C++23).
2. **Unsigned wraparound breaking Lean↔C++ refinement** (demonstrated in Round-1 review of `tests/hybrid_formal/hybrid_restore.hpp` where `UINT64_MAX + 1` wrapped to `0` under plain ASan/UBSan!) → caught statically by CN/CBMC + checked arithmetic and dynamically by Clang `-fsanitize=unsigned-integer-overflow` + boundary differential tests.
3. **Leaking vendor headers or C++ STL types across `sr_abi` or module boundaries** → blocked by header-hygiene allowlists (`tests/check_extensions.py`, [check_code_safeguards.py](../../../tests/check_code_safeguards.py)), C11 compilation of ABI headers, IWYU/depfile checks, and `abidiff` + linker version scripts.
4. **Dangling borrows or unlocked mutation on single-owner state** → caught at compile time by Clang `-Wthread-safety` (`GUARDED_BY`/`REQUIRES`), `[[clang::lifetimebound]]`, `-Wunsafe-buffer-usage`, and at runtime by ASan/TSan + per-consumer tombstone tests.
5. **Fake/constructor-bypass tests or skipped negative controls** → blocked by SGLang-style `unit-test-admission` + `check-test-constructor-bypass` rules and mandatory negative-witness compilation in mutation probes.

## 3. Tiered verification blueprint for `spec-runtime`

| Tier | Budget | Checks to execute | What stops the build |
| --- | --- | --- | --- |
| **Tier 0 · Pre-commit / local** | `< 10 s` | [check_code_safeguards.py](../../../tests/check_code_safeguards.py) (strict C11/C++23 warnings `-Wshadow -Wundef -Wsign-conversion -Wnull-dereference -Wold-style-cast`, C ABI hermeticity/no-vendor-header scan, `noexcept` C-callback check, Lean hygiene scan), `tests/check_tree.py`, `actionlint`, `ruff`, `clang-format` | Any header leak, STL-in-C-ABI violation, unsafe conversion/shadowing, disallowed Lean token, broken link or unpinned GitHub Action |
| **Tier 1 · PR fast gate** | `< 5 min` | `tests/check_configs.py`, `tests/check_weights.py`, `tests/check_extensions.py --abi`, `tests/check_hybrid_restore.py`, C++23 host fixtures under `_LIBCPP_HARDENING_MODE_EXTENSIVE` / `_GLIBCXX_ASSERTIONS` + ASan + UBSan (with `-fsanitize=unsigned-integer-overflow` on Clang) + TSan, `abidiff` on `sr_abi`, Clang `-Wthread-safety` & `-Wunsafe-buffer-usage` | Memory/UB/unsigned-wrap/data-race errors, ABI layout breaks, broken thread-safety annotations, graph allowlist violations |
| **Tier 2 · PR full formal gate** | `< 20 min` | `tools/verify/check.py` (Lean 4.24.0 clean build, `Replay.lean` axiom audit, 27+ Lean mutations, 10 drift controls, `evidence/baseline.json` lock + base-branch `review.py`), [check_hybrid_formal.py](../../../tests/hybrid_formal/check_hybrid_formal.py) (`--sanitizers`), Mull C++ mutation check on changed targets, CN/CBMC on modified `sr_abi` C boundaries | Any proof weakening, unreviewed lock change, surviving mutant, Lean↔C++ differential divergence or C boundary UB |
| **Tier 3 · Nightly deep & dual-GPU** | Hours | GenMC (`-unroll=N`, RC11) on lock-free transport queues, Apalache (TLA+/Quint) & P (`p check`) on coordinator failover / wedged collective / durable media-job specs, Alive2 (`alive-tv`) on hot IR kernels, Google FuzzTest on IPC/parsers, and matched B300 + MI355X conformance + benchmark regression suites | Weak-memory races, crash-recovery deadlocks, compiler miscompilations, fuzzing crashes, cross-vendor numerical or SLO regressions |

Keep C++26 Contracts (P2900) optional until both GCC and Clang ship stable support in the approved toolchain image; align C++23 precondition/postcondition macros now so migration stays mechanical.
