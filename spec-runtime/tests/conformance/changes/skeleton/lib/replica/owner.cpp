#include "lib/replica/owner.hpp"
#include "lib/policy/choice.hpp"
#include <algorithm>

namespace slice {
std::optional<StepPlan> propose(ExecutionPlan p, Request r) noexcept {
    if (!p.valid() || r.epoch <= 0 || r.pending < 0 ||
        r.guard_us < 0 || r.due_us < r.guard_us) return {};
    const int limit = r.due_us - r.guard_us;
    const std::array<int, 5> sizes{0, 64, 128, 192, r.pending};
    Offers allowed{};
    for (std::size_t i = 0; i < sizes.size(); ++i) {
        const int n = sizes[i], us = r.costs_us[i];
        if (us < -1) return {};
        if (i == 4 && (n <= 0 || n >= 64)) continue;
        if (legal_count(n, r.pending, p.capacity) && us >= 0 && us <= limit)
            allowed[i] = Offer{n, us};
    }
    // Require a feasible decode-only baseline even for nonmonotone costs.
    if (!allowed[0]) return {};
    const auto chosen = choose(allowed);
    if (!chosen) return {};
    const bool present = std::any_of(allowed.begin(), allowed.end(), [&](const auto& a) {
        return a && a->tokens == chosen->tokens && a->cost_us == chosen->cost_us;
    });
    if (!present) return {};
    return StepPlan{p.key, r.epoch, r.pending, chosen->tokens};
}
} // namespace slice
