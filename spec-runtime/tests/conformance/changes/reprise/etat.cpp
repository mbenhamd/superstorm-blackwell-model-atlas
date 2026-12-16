#include "etat.hpp"
#include <algorithm>
#include <bit>

namespace trial {
std::optional<int> deepest(const Boundaries& set, int cap, bool full_input) noexcept {
    if (cap < 0 || cap > max_boundary || !set.same_history_and_scope) return {};
    for (const auto& entry : set.components)
        if (!entry) return {};
    int probe = cap;
    while (true) {
        int lower = probe;
        for (auto entry : set.components) {
            const unsigned below = (1u << (probe + 1)) - 1u;
            // A cached zero can never authorize a replay without the original input.
            const unsigned eligible = (*entry & below & ~1u) | unsigned(full_input);
            if (!eligible) return {};
            lower = std::min(lower, int(std::bit_width(eligible)) - 1);
        }
        if (lower == probe) return probe;
        probe = lower;
    }
}

std::optional<Offer> select(const Snapshot& s) noexcept {
    if (s.cancelled || s.length <= 0 || s.length > max_boundary + 1 ||
        s.matched < 0 || s.matched > s.length) return {};
    const int cap = std::min({s.matched, s.length - int(!s.saved_logits), max_boundary});
    const auto here = deepest(s.local.state, cap, s.full_input);
    const auto there = deepest(s.peer.state, cap, false);
    const auto admit = [&](const Source& from, std::optional<int> depth) -> std::optional<Delay> {
        if (!depth || *depth != from.costed_depth ||
            from.delay.returning_us > s.remaining.returning_us ||
            from.delay.fresh_us > s.remaining.fresh_us) return {};
        for (std::size_t rank = 0; rank != s.bytes_free.size(); ++rank)
            if (from.bytes_needed[rank] > s.bytes_free[rank]) return {};
        return from.delay;
    };
    const Options choices{admit(s.local, here), admit(s.peer, there)};
    auto path = choose(choices);
    if (!path) return {};
    const auto depth = *path == Path::local ? here : there;
    if (!depth || (*path != Path::local && *path != Path::peer) ||
        !choices[*path == Path::local ? 0 : 1]) return {};
    return Offer{*path, *depth, s};
}

bool Gate::reserve(const Offer& plan, const Snapshot& now) noexcept {
    if (held_ || issued_ || plan.frozen != now || select(now) != plan) return false;
    held_ = plan;
    return true;
}
bool Gate::issue(const Snapshot& now) noexcept {
    if (!held_ || issued_) return false;
    const bool ready = held_->frozen == now;
    held_.reset();
    issued_ = ready;
    return ready;
}
} // namespace trial
