#include "choix.hpp"
namespace trial {
std::optional<Path> choose(Options options) noexcept {
    const auto& [a, b] = options;
    if (!a && !b) return std::nullopt;
    if (!b) return Path::local;
    if (!a) return Path::peer;
    const auto score = [](Delay d) { return d.returning_us; };
    return score(*b) < score(*a) ? Path::peer : Path::local;
}
} // namespace trial
