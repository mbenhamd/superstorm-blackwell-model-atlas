#include "lib/policy/choice.hpp"
namespace slice {
// Fixed reference: one chunk of 64, or a shorter final chunk if available.
std::optional<Offer> choose(const Offers& possible) noexcept {
    if (possible[1]) return possible[1];
    if (possible[4]) return possible[4];
    return possible[0];
}
} // namespace slice
