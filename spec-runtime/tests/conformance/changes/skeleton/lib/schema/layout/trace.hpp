#pragma once
#include <array>
#include <charconv>
#include <cstddef>
#include <optional>
#include <string_view>

// The host probe owns no input buffer. Consume argv before returning by value.
namespace slice {
template<std::size_t N>
std::optional<std::array<int, N>> read_fields(int argc, char** argv) noexcept {
    if (argc != static_cast<int>(N) + 1) return {};
    std::array<int, N> values{};
    for (std::size_t i = 0; i != N; ++i) {
        const std::string_view word(argv[i + 1]);
        if (word.empty() || word.size() > 11) return {};
        const auto* stop = word.data() + word.size();
        const auto [end, ec] = std::from_chars(word.data(), stop, values[i]);
        if (ec != std::errc{} || end != stop) return {};
    }
    return values;
}
} // namespace slice
