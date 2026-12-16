#include "lib/policy/choice.hpp"
namespace slice {
// Enumerate the measured shapes. Costs need not increase with size.
std::optional<Offer> choose(const Offers& possible) noexcept {
    std::optional<Offer> best;
    for (auto item : possible)
        if (item && (!best || item->tokens > best->tokens)) best = item;
    return best;
}
} // namespace slice
