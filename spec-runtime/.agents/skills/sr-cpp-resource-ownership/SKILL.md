---
name: sr-cpp-resource-ownership
description: In spec-runtime, design or refactor C++ resource owners, RAII wrappers, smart pointer APIs, deleters, allocator lifetimes and move semantics. Use for explicit acquire/release pairs, partial creation, exception guarantees, early returns, double cleanup or opaque handle ownership.
---

# Make ownership explicit in C++

Trace the lease, permit or provider handle through its owner. Keep prepared, potentially issued and retired states distinct.

[lease](../../../runtime/lib/state/lease.md) · [permit](../../../runtime/engineering/cpp/permit.md) · [provider](../../../runtime/include/sr/abi/provider.md) · [arenas](../../../runtime/lib/base/storage.md)

Run `python3 tests/check_memory.py` and inspect the [transfer and rollback checks](../../../tests/conformance/memory.md) after changing a move or cleanup path.

## Establish the obligation

Read the declaration, acquisition API, success and failure contracts, callers, destruction site and build flags. Distinguish an object, its backing storage and a right to return a resource. For each acquisition, write one row with the acquired state, invalid sentinel, owner, transfer point, release operation, release context and last dependent. Check whether a failed API can still return a live resource. Preserve the existing public ABI and error policy unless a change is requested.

## Choose a representation

- Prefer direct members, values and containers. Compose owners so default special members do the right work (Rule of Zero).
- Accept a reference for a required synchronous borrow or a pointer for an optional one. Pass an exclusive owner by value to consume it. Keep raw interop handles at a named adapter.
- Use `unique_ptr<T,D>` for exclusive nullable pointer handles whose destroy operation fits a deleter. Pair the correct API, allocator, array form, provider and context. Ensure any captured provider outlives the deleter. Use a value wrapper for integer handles with a non-pointer sentinel.
- Require real independent last owners before using `shared_ptr`. Identify the finalizer thread, cycles and synchronization of the pointee. Lock a weak observer once and handle expiry. Avoid constructing a second control block from `.get()`.
- Model the right to close separately from the value used to look up a resource. For a stateful protocol, use the existing registry to validate and consume that right.
- For deferred work, transfer to a stable operation record before work can escape. On ambiguous submission retain the owner pending final-use evidence. Apply `$sr-cpp-async-retirement` if available.

## Implement a complete transfer

1. Establish an empty state that cleanup can observe safely. For an integer file descriptor check the documented sentinel, since zero can be valid. Immediately guard each successful acquisition. Declare dependencies first so dependents die first. If a constructor throws, only completed subobjects unwind.
2. Prefer defaulted moves of correct owner members. For an owning scalar, delete copying and transfer via `std::exchange(rhs.id_, invalid)` in a nonthrowing move. Transfer all related context. Delete move assignment unless replacing a live destination and self-move have defined behavior. Inspect container requirements before changing the interface.
3. Keep cleanup nonthrowing. Provide explicit checked close or commit if errors matter. Document the state left by a failed close before considering retry. Keep exceptions inside a C boundary. For exception-free code use the project's status convention and the same scope guards.
4. Distinguish a wrapper's success tag from its payload's state. Moving a successful `std::expected<Owner,E>` can leave the source engaged with an empty owner. Verify live state where ownership is consumed. Never infer one-shot use from `std::move` alone.
5. For arenas, destroy dependent containers before reset. Check allocator propagation on copy, move assignment and swap. A monotonic resource with an initial buffer can grow upstream. Use a failing upstream only where exhaustion can be handled, and keep recovery storage available.

## Demonstrate the result

- Test success and refusal at each acquisition step, including after the first resource but before publication. Exercise exceptions only where enabled. Check the promised basic or strong guarantee explicitly.
- Transfer twice, destroy moved-from sources, then destroy the live owner. Use a counting fake to check release identity, order, thread if relevant and exactly one release per acquired obligation. Test drop without transfer and close failure where applicable. Add compile-time assertions for the intended copy/move traits.
- Return the owner transition, minimal patch or review finding, regression results and unverified external assumptions. Give a source location for each finding. For performance requests compare actual sizes, allocations and latency on equivalent builds.

Consult the [Core Guidelines resource rules](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#S-resource), [C++23 memberwise moves](https://timsong-cpp.github.io/cppwp/n4950/class.copy.ctor) and [expected constructors](https://timsong-cpp.github.io/cppwp/n4950/expected.object.cons) for disputed semantics.
