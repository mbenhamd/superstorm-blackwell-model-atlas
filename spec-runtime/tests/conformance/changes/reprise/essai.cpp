#include "etat.hpp"
#include <algorithm>
#include <cstdlib>
#include <iostream>
#include <string_view>

namespace {
using namespace trial;
void check(bool pass, std::string_view what) {
    if (!pass) {
        std::cerr << "FAIL " << what << '\n';
        std::exit(1);
    }
}
constexpr Mask bit(int b) { return static_cast<Mask>(1u << b); }
Snapshot example() {
    const Boundaries here{{Mask{0x1fff}, Mask(bit(4) | bit(12)), Mask(bit(4) | bit(8))}, true};
    auto there = here;
    there.components[1] = Mask(bit(4) | bit(8));
    return {13, 12, false, true, false, 1, 7, 3, 5, {10'000, 6'000}, {100, 100},
            {here, 6, {60, 60}, 4, {7'000, 2'000}}, {there, 8, {75, 96}, 8, {5'000, 5'000}}};
}
void frontier() {
    unsigned cases = 0, wrong = 0, wrong_zero = 0;
    for (unsigned a = 0; a < 16; ++a)
    for (unsigned b = 0; b < 16; ++b)
    for (unsigned c = 0; c < 16; ++c)
    for (int cap = 0; cap <= 4; ++cap) {
        const Boundaries w{{Mask(a * 2), Mask(b * 2), Mask(c * 2)}, true};
        // Independent oracle, explicit enumeration of complete intersections.
        int wanted = 0;
        for (int p = 1; p <= cap; ++p) {
            unsigned mask = 1u << (p - 1);
            if ((a & mask) && (b & mask) && (c & mask)) wanted = p;
        }
        check(deepest(w, cap, true) == wanted, "frontier with input");
        check(deepest(w, cap, false) == (wanted ? std::optional<int>{wanted} : std::nullopt),
              "frontier without input");
        int once = cap;
        for (auto entry : w.components) {
            int p = cap;
            while (p && !(*entry & bit(p))) --p;
            once = std::min(p, once);
        }
        if (once != wanted) { ++wrong; wrong_zero += wanted == 0; }
        ++cases;
    }
    check(cases == 20480 && wrong == 4206 && wrong_zero == 3840, "one-pass control");
    std::cout << "grid," << cases << ',' << wrong << ',' << wrong_zero << '\n';
    auto w = example().local.state;
    check(deepest(w, 12, true) == 4 && deepest(w, 8, true) == 4, "common 4");
    check(!deepest(w, -1, true) && !deepest(w, 16, true), "cap");
    check(deepest(w, 0, true) == 0 && !deepest(w, 0, false), "zero");
    w.components.fill(Mask{0xffff});
    check(deepest(w, 15, false) == 15 && !deepest(w, 0, false), "limit, fake zero");
    for (auto& e : w.components) {
        auto save = e; e.reset();
        check(!deepest(w, 12, true), "missing state description");
        e = save;
    }
    w.same_history_and_scope = false;
    check(!deepest(w, 4, true), "wrong history");
    w.components.fill(std::nullopt); w.same_history_and_scope = true;
    check(!deepest(w, 10, true), "absent components");
}
void hybrid_eviction() {
    // Simplified local projection of Premix, figure 2. Units are blocks, not
    // positions. Four contiguous KV blocks and two checkpoint slots remain.
    // The recurrent state here is sharded across A and B at identical cuts.
    Boundaries independent{{Mask{0x1e}, Mask(bit(2) | bit(6)), Mask(bit(2) | bit(6))}, true};
    Boundaries paired{{Mask{0x1e}, Mask(bit(2) | bit(4)), Mask(bit(2) | bit(4))}, true};
    const auto a = deepest(independent, 6, true), b = deepest(paired, 6, true);
    check(a == 2 && b == 4, "joint eviction example");
    paired.components[1] = Mask(bit(2) | bit(6));
    check(deepest(paired, 6, true) == 2, "one recurrent shard evicted");
    std::cout << "six_blocks,independent," << *a << ",paired," << *b << '\n';
}
void print(std::string_view name, const Snapshot& s) {
    const auto plan = select(s);
    std::cout << name;
    if (!plan) { std::cout << ",defer,-,-,-\n"; return; }
    const bool local = plan->path == Path::local;
    auto d = (local ? s.local : s.peer).delay;
    std::cout << (local ? ",local," : ",peer,") << plan->depth
              << ',' << d.returning_us << ',' << d.fresh_us << '\n';
}
void decisions() {
    auto s = example();
    print("exposed", s);
    s.peer.delay.returning_us = 2'000; print("overlap", s);
    s.remaining.fresh_us = 4'000; print("fresh_limit", s);
    s.remaining.returning_us = 6'000; print("neither", s);
    s = example(); s.remaining.returning_us = 5'000; print("equal_deadline", s);
    s = example(); s.bytes_free[1] = 95; print("rank_short", s);
    s = example(); s.peer.state.same_history_and_scope = false; print("other_scope", s);
    s = example(); s.peer.state.components[1].reset(); print("group_missing", s);
    s = example(); s.peer.costed_depth = 4; print("wrong_price", s);
    s = example(); s.peer.delay = s.local.delay; print("tie", s);
    s = example(); s.remaining = {0xffffffffU, 0xffffffffU};
    s.peer.delay = {1, 0xffffffffU}; print("wide_cost", s);
    s = example(); s.length = 12; s.peer.state.components.fill(bit(12)); s.peer.costed_depth = 12;
    s.peer.delay = {1, 1}; print("last_logit_missing", s);
    s.saved_logits = true; print("last_logit_present", s);
    s = example(); s.matched = s.length = 16;
    s.local.state.components.fill(bit(15)); s.local.costed_depth = 15;
    s.peer.state.same_history_and_scope = false;
    print("full_match_capacity", s);
    s = example(); s.matched = 3; s.local.costed_depth = 0; print("cold", s);
    s.full_input = false; print("cold_without_input", s);
    s = example(); s.cancelled = true; print("cancelled", s);
    s = example(); s.matched = 14; print("bad_length", s);
}
void transactions() {
    auto s = example();
    auto plan = select(s);
    check(plan.has_value(), "initial offer");
    auto forged = *plan; forged.depth = 11;
    Gate g;
    check(!g.issue(s) && !g.reserve(forged, s), "invalid order or plan");
    check(g.reserve(*plan, s) && !g.reserve(*plan, s), "two holders");
    check(g.issue(s) && !g.issue(s) && !g.reserve(*plan, s), "repeated issue");
    unsigned invalidations = 0;
    auto stale = [&](Snapshot t) {
        Gate other;
        check(!other.reserve(*plan, t), "stale before reserve");
        check(other.reserve(*plan, s), "reserve");
        check(!other.issue(t) && !other.issue(s), "stale after reserve");
        ++invalidations;
    };
    auto t = s; ++t.local.generation; stale(t);
    t = s; ++t.peer.generation; stale(t);
    t = s; ++t.request; stale(t);
    t = s; ++t.epoch; stale(t);
    t = s; ++t.layout; stale(t);
    t = s; ++t.cost_version; stale(t);
    t = s; t.local.delay.returning_us = 10'000; stale(t);
    t = s; t.peer.state.components[2].reset(); stale(t);
    t = s; t.bytes_free[1] = 32; stale(t);
    t = s; t.cancelled = true; stale(t);
    std::cout << "invalidations," << invalidations << '\n';
}
} // namespace

int main() {
    frontier();
    hybrid_eviction();
    decisions();
    transactions();
}
