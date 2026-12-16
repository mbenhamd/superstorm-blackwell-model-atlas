[Compiler passes](../../../architecture/model-compiler.md) · [C++ profile](production-profile.md) · [ABI](../../include/sr/abi/provider.md) · [Operations](../../lib/schema/fleet-primitives.md)

# Maintainable C++23 from the importer to the launch path

The first implementation should let the team inspect the answer to three questions without profiling. Which field selected this operation? Which reference does the implementation satisfy? Which owner prevents its inputs from being released? Record these at model load, expose compact IDs at runtime and retain the human-readable trace outside the hot path.

## Three engineering mechanisms for three rates of change

| Boundary | Proposed mechanism | Why this is enough | Evidence that would change it |
| --- | --- | --- | --- |
| New architecture or format | Explicit generated list of compiled-in reader descriptors. One sorted table with unique keys, supported schema versions and a typed validation function. | Registration costs occur at load. Preserve a deterministic list even if a linker strips unreferenced objects. Pass the table from the composition root. | A real need to update readers independently of the worker image warrants a versioned external protocol and a new review. |
| New mathematical operation | Closed tagged descriptors per operation family in `sr_math`. Exhaustive visitor or checked tag switch during validation and planning. | Compiler diagnostics catch stale consumers. Limit each visitor to one axis of variation. Reuse plain record arrays for repeated shapes. | Inspect build fan-out, resident descriptor bytes and compilation time as variants accumulate. Split families before specializing visitors over their cross-product. |
| New GPU implementation | Capability query per target and operator version. Lower to a stable region ID and bounded argument offsets with a qualified split fallback. | No name lookup per token. A region can include transfers and multiple kernels. A provider can implement it with native code, library calls or captured execution. | Measure a baseline direct dispatch before introducing generated dispatch or a persistent loop. |

Use [C++23 expected](https://timsong-cpp.github.io/cppwp/n4950/expected) for synchronous validation failures. Prefer a simple descriptor when it fully specifies a law. A [variant](https://timsong-cpp.github.io/cppwp/n4950/variant) holding a rare large alternative can expand every operation record. Keep large payloads in immutable typed arrays and use validated offsets, with an explicit corruption check on deserialization. Use move-only type-erased callables only where capture ownership is actually useful. [The C++23 call precondition](https://timsong-cpp.github.io/cppwp/n4950/func.wrap.move) matters for empty wrappers. Do not rely on an exception at invocation to catch an unbound fast path.

## A small interface proof

The Qwen4 indexer example motivates a compile-time distinction between the number of valid positions and the physical row stride. The Inkling example motivates a branch-specific point for scaling. The following **type probe** was syntax-checked using GCC 14.2.0 with `-std=c++23 -x c++ -fsyntax-only -Wall -Wextra -Werror -pedantic-errors`. This is host design evidence only.

```cpp
#include <cstdint>
#include <expected>
#include <type_traits>
#include <utility>
namespace sr {
template<class Tag> struct Id final {
    explicit constexpr Id(std::uint32_t x) noexcept : value{x} {}
    std::uint32_t value;
};
using PhysicalStride = Id<struct StrideTag>;
using ValidCount = Id<struct CountTag>;
using Position = Id<struct PositionTag>;
using Layer = Id<struct LayerTag>;
enum class ApplyAt : std::uint8_t { before_down, after_down };
enum class Input : std::uint8_t { hidden, latent };
struct Branch final { Input input; ApplyAt scale; };
struct Selection final {
    Layer producer;
    Position query;
    ValidCount used;
    PhysicalStride stride;
};
enum class Issue : std::uint8_t { bad_extent };
using Result = std::expected<Selection, Issue>;
static_assert(!std::is_convertible_v<PhysicalStride, ValidCount>);
static_assert(!std::is_constructible_v<ValidCount, PhysicalStride>);
static_assert(std::is_trivially_copyable_v<Selection>);
static_assert(!std::is_default_constructible_v<Selection>);
static_assert(!std::is_default_constructible_v<Result>);
}
```

Three independent negative compilations were rejected. Swapping the last two fields of a `Selection` made `PhysicalStride` fail conversion to `ValidCount`. Empty `Selection{}` failed construction of `Layer`. Default construction of `Result` failed because no valid selection is available by default. These checks do not prove that the loaded values are in range. A production factory should validate the source integer before narrowing, enforce maximum valid count separately from stride, distinguish metadata lanes and check the producer and generation. Consider keeping raw representation private. Trivial copyability does not define a wire format.

**Use case.** A row may hold up to 2,051 token IDs plus a count word, or use a separate count. Require valid ≤ capacity, checked byte offsets, a declared location for the count, and correct consumer layout. A stride of 2,052 does not authorize 2,052 positions. Inputs that claim one more valid lane must fail before an asynchronous launch. Test an all-padding row and an ordinary row whose last valid token ID equals a plausible count.

## Ownership and lifetime review

1. **Import.** Synchronous views into a checked mapped file expire when the reader returns unless an explicit owner is retained. Intern canonical IDs before dropping strings. No `string_view` into a temporary JSON tree can appear in the plan or a delayed diagnostic.
2. **Freeze.** Finalize contiguous plan storage and all offsets before constructing views. A monotonic arena does not make pointers to elements of a growing vector stable. Record backing size, alignment and generation. A load-time validation failure can destroy the candidate as one unit.
3. **Run.** Submit through the [preinstalled flight owner](../../lib/schema/identity.md). Keep pack, graph, event, module, staging and code owners alive until the last consumer and callback retire. A rank cannot unload a provider while a resolved function address is reachable. Bound all destination arrays before writing, including error reporting.
4. **Replace.** Publish a new immutable generation for new admissions. Old issues retain the prior generation. Permit no graph replay against changed captured addresses. Drain old owners only after device and host completion proofs. Cancel during speculative rejection and force an event to arrive after replacement in conformance tests.
5. **Observe.** Store region ID, selected variant, plan generation, rank and rejection reason inline. Decode names offline. Count unexpected fallback, predicate failures, host allocations, recapture, synchronization and time lost waiting for free completion slots.

## Specialize code without a combinatorial build

Select dimensions for compile-time specialization from measured code changes. A tile, wave-specific reduction or scalar encoding may justify a kernel template. Layer identity, weight address, number of tokens and expert IDs generally belong in data. If 23 artifacts, two providers, four widths, four activation modes and six tile choices were naively instantiated, the Cartesian upper bound would be 4,416 combinations. Many combinations in this illustration would never be viable. Key by the proven implementation prerequisites, deduplicate equivalent instantiations and report unused generated bytes.

**Test the dispatch decision.** Feed identical legal region sequences to a checked switch, a prebound table, and a captured region on each provider. Separate a no-device host probe from a populated run. Vary homogeneous and interleaved model traffic, randomize order, pin workers, report cycles per issued region, branch and instruction-cache misses where available, binary and graph bytes, cold preparation, exposed gaps and end-to-end goodput. Include a split reference path. Keep the simpler mechanism if ready-to-launch savings disappear under device overlap or increase cold-start or p95 service cost. Follow the [optimized build checks](../../../tests/verification-plan.md).
