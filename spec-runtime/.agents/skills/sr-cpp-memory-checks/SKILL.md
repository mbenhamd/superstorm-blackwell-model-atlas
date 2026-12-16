---
name: sr-cpp-memory-checks
description: In spec-runtime, plan, run and interpret C++ host memory checks, optimized builds, sanitizer coverage, library hardening and failure-injection tests. Use for validating a C++ lifetime or allocation change, reproducing a cleanup regression, or checking C++23 versus C++26 assumptions.
---

# Verify a C++ memory contract

Run the host fixture from the repository root. Read the coverage boundary before updating any review. Leave the qualification register unchanged for host-only results.

[Verification plan](../../../tests/verification-plan.md) · [Finite examples](../../../bench/evidence/README.md)

Use `python3 tests/check_memory.py` from the project root for the bounded host check. See [the fixture and its limits](../../../tests/conformance/memory.md).

## Start with the claim

Read the change and identify one observable invariant, trigger and independent expected outcome. Inspect existing build presets, compiler, language mode, standard library, exception policy, allocator and CI tests. Select the affected target and keep unrelated flags stable. In a design-only workspace, distinguish a standalone experiment from execution of the product. For an analysis-only request, respect the requested scope.

## Choose a check that can fail

- **Ownership** count successful acquisitions, releases and live or quarantined obligations by identity. Inject failure between consecutive acquisitions, then at handoff. Exercise move twice, failed submission and early returns. Check exactly-once cleanup.
- **Borrow** move and relocate the command, destroy the producer, delay the reader, and check the backing identity and contents. Test a valid empty tail, one element beyond the logical size and overflow-sized inputs through checked APIs. Keep negative tests well-defined or use isolated compile-time probes.
- **Pool or arena** record allocations, upstream use, high-water mark and outstanding dependents. Exhaust the budget and exercise recovery. A block can stay addressable while its old generation is invalid.
- **Asynchronous reuse** pause each last consumer and try duplicates, old generations and cancellation. Use `$sr-cpp-async-retirement` if available. Pair a fake-provider run with native evidence before drawing device conclusions.

## Run and interpret

Use the narrowest applicable modes in [references/host-checks.md](references/host-checks.md). First run the relevant existing test. Add a deterministic regression case if edits are in scope. Demonstrate that it distinguishes the earlier behavior with a prior revision or a harmless simulated control where practical. Run exact release checks with optimization. Keep observable validation outside `assert` and language contracts.

For host allocations and bounds, run ASan plus selected UBSan checks when available. Run TSan separately for host sharing. Use MSan only with the right compiler and instrumented dependencies. Record disabled leak checks or runtime startup failures as coverage gaps. If a tool is unavailable, exercise a comparable invariant with an independent test and label the difference. Never count a skipped lane as a pass.

Check standard claims against the actual mode. For an ordinary uninitialized automatic `int` used in arithmetic, C++23 permits undefined behavior. C++26 introduces erroneous behavior for covered cases, with no universal guarantee of a diagnostic or trap. Check availability per feature. Ordinary input validation and initialization remain necessary. See [C++23](https://timsong-cpp.github.io/cppwp/n4950/basic.indet), [WG21 P2795R5](https://www.open-std.org/jtc1/sc22/wg21/docs/papers/2024/p2795r5.html) and [contract evaluation](https://eel.is/c++draft/basic.contract.eval).

## Return an evidence record

State the exact command or preset, toolchain and flags, test input, expected and actual output, status and remaining gap per claim. Distinguish a compile check, an executed host test, a mathematical model and native device evidence. Tie any overhead to an equivalent baseline, repeated workload and named metric. A clean run applies only to the paths exercised.
