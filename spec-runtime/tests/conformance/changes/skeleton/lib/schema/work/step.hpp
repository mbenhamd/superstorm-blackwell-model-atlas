#pragma once
#include <array>
#include <optional>
namespace slice {
struct Request {
    int epoch, pending;
    int due_us, guard_us;
    // Predicted duration of the entire mixed step. -1 denotes missing data.
    std::array<int, 5> costs_us; // decode only, +64, +128, +192, short tail
};
struct Offer { int tokens, cost_us; };
using Offers = std::array<std::optional<Offer>, 5>;

struct StepPlan { int key, epoch, pending, chunk; };
constexpr bool legal_count(int n, int pending, int capacity) noexcept {
    if (n < 0 || n > pending || n > capacity) return false;
    return n == 0 || n == 64 || n == 128 || n == 192 || (pending < 64 && n == pending);
}
} // namespace slice
