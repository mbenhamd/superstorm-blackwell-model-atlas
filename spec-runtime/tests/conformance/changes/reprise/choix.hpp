#pragma once
#include <array>
#include <cstdint>
#include <optional>

namespace trial {
// Two response times in microseconds, measured from the same observation cut.
// The caller has already eliminated ineligible choices and included uncertainty.
struct Delay {
    std::uint32_t returning_us{}, fresh_us{};
    bool operator==(const Delay&) const = default;
};
enum class Path { local, peer };
using Options = std::array<std::optional<Delay>, 2>;

// No memory address, cache depth, model family or backend reaches the ranker.
[[nodiscard]] std::optional<Path> choose(Options options) noexcept;
} // namespace trial
