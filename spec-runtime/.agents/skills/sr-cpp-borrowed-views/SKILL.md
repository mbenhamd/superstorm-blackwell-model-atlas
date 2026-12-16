---
name: sr-cpp-borrowed-views
description: In spec-runtime, trace C++ non-owning references, pointers, spans, string_view, ranges, iterators and lambda captures across returns, moves, mutation, coroutine suspension or deferred queues. Use to design lifetime-safe interfaces, validate subviews and fix dangling or self-referential views.
---

# Trace every borrow to its last use

Follow the bytes through the step plan, a queue move and provider submission. Record both the metadata owner and the payload owner.

[borrow-rules](../../../runtime/engineering/cpp/borrow-rules.md) · [strided-view](../../../runtime/lib/base/storage.md) · [tensor-view](../../../runtime/lib/schema/tensor-view.md) · [provider](../../../runtime/include/sr/abi/provider.md)

For moved buffers or checked slices, run `python3 tests/check_memory.py` and compare the [destination-relative view tests](../../../tests/conformance/memory.md) with the proposed lifetime.

## Map the storage

Read the producer, every carrier and the final read or write. Record the backing allocation, live element range, owner, view creation, first possible invalidator, last consumer and synchronization edge. Include nested callbacks, captures of `this`, variants, coroutine frames and custom allocators. Track the object and its elements separately. A surviving wrapper alone proves little about a pointer into it.

## Pick the shortest correct lifetime

| Situation | Action |
| --- | --- |
| Synchronous call | Accept a suitably qualified span, reference or string view and prove that the callee and its callees retain nothing. A temporary may survive the entire call. |
| Returned subview | Tie it to a documented caller-owned lifetime. If derived from a member, consider a `const &` accessor and delete its `const &&` overload. For a computed temporary, return a value. |
| Queued or suspended work | Store owned data or a retained stable allocation and checked offsets. Reconstruct the view when consuming. Capture an owner before suspension or submission. Validate its identity and stability until the last read. |
| Owner with an inline buffer and view into itself | Prefer offsets. Default moves and copies can leave a pointer into the source. Exercise relocation even when large heap-backed examples pass. |
| External tensor or byte slice | Check provenance, units, range, alignment, actual object lifetime, aliasing and permitted access before creating a typed view. Keep opaque device addresses opaque. |

Check common traps explicitly. A `std::string::substr` result is a new string, whereas `std::string_view::substr` borrows. Constructing a span of const elements from a temporary vector can compile in C++23. Passing a view by value copies its descriptor. A lambda capturing that descriptor by value still borrows. A view need not be NUL-terminated. Avoid relying on small-string optimization, observed capacity growth, or blanket rules about moves. Inspect the specific container operation and allocator.

## Check the shape before taking the slice

1. Reject invalid signed values and unrepresentable conversions before casting. Keep byte counts separate from element counts. Check `offset <= size && count <= size - offset` in one unit, then call `subspan`. Use the live size. Capacity may exceed it.
2. Handle zero extents before subtracting one or forming pointers. For nonempty, positive element strides, use checked products and sums for `1 + sum((extent[i] - 1) * stride[i])`, then checked conversion to bytes. Treat a scalar as one element. Validate the mapping's own preconditions before construction.
3. Prove permitted overlap independently of footprint. For a writable 3 by 5 grid with strides (4,1), indices (0,4) and (1,0) coincide. A successful byte-range test cannot justify independent writes. Handle packed, broadcast and reversed layouts under their own rules.

## Verify the chosen fix

Construct the smallest legal sequence that separates production from consumption. Exercise move through the real carrier, source scope exit, short and long payloads, reallocation, early cancellation and delayed access as relevant. Compare values or identity through the repaired interface. Avoid dereferencing an invalid view in an ordinary test. Check end-empty, last element, one past the end, very large count and mismatched units. Add a compile-time test for a prohibited rvalue accessor when possible.

Report the first invalidator and last use, a legal counterexample or a precise reason the borrow is safe, the fix and tests. Distinguish an observed defect from a missing lifetime contract. Qualify copying cost if it matters. For device or worker retention, carry the owner through completion and consult `$sr-cpp-async-retirement` if available.

Check [C++23 span construction](https://timsong-cpp.github.io/cppwp/n4950/span.cons), [vector capacity](https://timsong-cpp.github.io/cppwp/n4950/vector.capacity) and [object lifetime](https://timsong-cpp.github.io/cppwp/n4950/basic.life) if a validity guarantee is disputed.
