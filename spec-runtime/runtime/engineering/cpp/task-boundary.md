[Skeleton](../../../architecture/skeleton.md) · [Task contracts](../../lib/schema/task-contracts.md) · [C++23 profile](production-profile.md)

# One shared primitive, two distinct coordinate systems

Speech and OCR both have CTC best-path decoders. Share **collapse of valid ordered raw labels**. Keep the mapping from a model frame to a sample interval or a crop polygon outside that operation. Audio and text-line encoders can have radically different context requirements. The collapse rule is small enough to test at compile time.

## Checked interface probe

This host-only example consumes one already validated raw label at a time. It illustrates the reference contract for the operation proposed in `lib/schema/ops/ctc.hpp`. Production providers may process a block at once. The sample and pixel tags are deliberate negative controls. The 32-bit local indices are fixture types. Long-lived absolute stream positions need a checked wider type.

```cpp
#include <array>
#include <cstddef>
#include <cstdint>
#include <optional>
#include <type_traits>
namespace sr {
template<class Tag>
struct Index final {
    explicit constexpr Index(std::uint32_t x) noexcept : value(x) {}
    std::uint32_t value;
};
using Frame = Index<struct FrameTag>;
using Sample = Index<struct SampleTag>;
using Pixel = Index<struct PixelTag>;
using Label = Index<struct LabelTag>;
struct Tick final { Frame at; Label id; };
struct CtcCarry final { std::optional<Label> previous; };
[[nodiscard]] constexpr std::optional<Tick>
advance(CtcCarry& s, Tick x, Label blank) noexcept {
    const bool changed = !s.previous || s.previous->value != x.id.value;
    s.previous = x.id;
    if (changed && x.id.value != blank.value) return x;
    return std::nullopt;
}
constexpr bool fixture() {
    CtcCarry s{};
    constexpr Label blank{0}, a{1};
    if (!advance(s, {Frame{0}, a}, blank)) return false;
    if (advance(s, {Frame{1}, a}, blank)) return false;
    if (advance(s, {Frame{2}, blank}, blank)) return false;
    const auto hit = advance(s, {Frame{3}, a}, blank);
    return hit && hit->at.value == 3 && hit->id.value == 1;
}
static_assert(fixture());
static_assert(!std::is_constructible_v<Frame, Sample>);
static_assert(!std::is_constructible_v<Frame, Pixel>);
static_assert(!std::is_default_constructible_v<Tick>);
}
```

With GCC 14.2.0 the translation unit passed `-std=c++23 -Wall -Wextra -Werror -pedantic-errors -x c++ -fsyntax-only`. Four independent edits failed as intended.

| Mutation | Observed refusal |
| --- | --- |
| First `Frame{0}` becomes `Pixel{0}` | Cannot initialize a Tick |
| Second `Frame{1}` becomes `Sample{1}` | Cannot initialize a Tick |
| Update previous only on nonblank | Final A suppressed, fixture assertion fails |
| Reset previous every step | Repeated A leaks through, fixture assertion fails |

The optional predecessor is a value, never a borrowed reference. Carry it across contiguous chunks of the same sequence generation. Reset between unrelated items. A caller verifies order, label bounds, blank identity, valid length and an explicit gap policy before the call. Empty or padded input makes no calls. Under speculative execution store changes privately until the correct branch wins. The [speech enumeration](../../tasks/speech/README.md) checks fixed sequences under chunking and the [OCR fixture](../../tasks/ocr/README.md) includes invalid padded output.

## What to preserve in a fast implementation

Mark each valid position whose ID is nonblank and differs from the previous valid raw ID. Use the incoming carry for the first valid position of a continuing item. Compute per-item exclusive offsets over those flags, scatter accepted IDs **and their original onset frame** into bounded storage and return the final valid raw ID for each nonempty item. Verify offsets and capacity before writes. Do not mix segment boundaries, include padding or synchronize a whole stream just to read back one count. Keep the scan and scatter as a single qualified region only when the producer and consumer agree on the maximum output and lifetime.

Compare the portable oracle, a scalar host path on compact logits and a fused device path when logits already reside on device. Include transfer, final alignment and serialization in the measurement. Test a blank crossing, a repeat crossing, a zero-length item between two live ones and reordered rows. This signature covers greedy collapse. A beam decoder, a confidence estimator and a CTC training loss have different contracts.

## Guard the architectural boundary

The numerical description and its small reference belong to preparation and tests. The live scheduler receives a region ID, a cost and a bounded state dependency. This probe does not add a per-frame host callback or a dependency on math headers in `sr_policy`. Keep production state at the owner, summarize continuation through versioned IDs, use checked factories for semantic units and queue only owned values or leases. Recheck [authorization](permit.md) and [provider exchange](../../include/sr/abi/interop.md) independently of a successful compilation.
