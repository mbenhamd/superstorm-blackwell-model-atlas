#include "retention.hpp"
#include <iostream>
#include <stdexcept>
#include <string_view>

namespace sr = sillage::retention;
namespace {
using namespace sr;
using ranges = std::vector<range>;
using waiters = std::vector<waiter>;
using needs = std::vector<bytes>;
using offers = std::vector<withdrawal>;

void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

ranges snapshot(unsigned pins) {
    return {{1, 0, 3, (pins & 1u) != 0}, {2, 0, 2, false},
            {3, 0, 3, (pins & 2u) != 0}, {4, 0, 2, false},
            {5, 0, 8, true}, {6, 1, 7, false}};
}

void regressions() {
    const auto db = snapshot(0);
    const waiter hot{4, {{4, {5, 1, 2}}}};
    const waiter a{4, {{4, {5, 1, 2}}, {0, {}}}};
    const waiter b{4, {{4, {5, 3, 4}}, {0, {}}}};
    const waiters q{a, b};
    const needs d{5};
    require(choose(db, q, d, offers{{1, 4}}) == choice{0, 8}, "mixed loss");
    require(choose(db, q, d, offers{{1, 4}, {1, 2}}) == choice{1, 4}, "coherent choice");
    require(choose(db, q, d, offers{{3, 4}, {1, 2}}) == choice{0, 4}, "first tie");
    require(!choose(db, q, d, offers{{1, 1}, {6}, {5}, {1, 2, 99}}), "alias, rank, pin, miss");
    require(!choose(db, waiters{hot}, d, offers{{1, 4}, {1, 2}}), "phantom cold plan");
    require(choose(db, waiters{hot}, d, offers{{3, 4}}) == choice{0, 0}, "no cold needed");
    require(!choose(db, waiters{{4, {{4, {}}, {2, {99}}}}}, needs{}, offers{{}}),
            "positive empty closure or missing ID");
    require(!choose(db, waiters{{0, {{0, {1}}}}}, needs{}, offers{{1}}), "conditional zero");
    require(choose(db, waiters{{0, {{0, {1}}}}}, needs{0, 0}, offers{{}}) == choice{0, 0},
            "empty withdrawal, zero deficit");
    require(!choose(db, q, needs{}, offers{}), "no menu");
    const waiter copies{4, {{7, {5}}, {4, {5, 1}}, {4, {5, 3}}, {1, {5}}}};
    require(choose(db, waiters{copies}, needs{}, offers{{1, 3}}) == choice{0, 3},
            "loss of last combination");
    require(choose(db, waiters{copies}, needs{}, offers{{1}, {3}}) == choice{0, 0},
            "substitute retained");
    const auto top = std::numeric_limits<bytes>::max();
    require(!choose(ranges{{1, 0, top, false}, {2, 0, 1, false}}, {}, {}, offers{{1}}),
            "unrepresentable pool");
    require(!choose(ranges{{1, 0, 1, false}, {1, 1, 2, false}}, {}, {}, offers{{}}),
            "duplicate directory ID");
    require(!choose(ranges{{1, 0, 0, false}}, {}, {}, offers{{}}), "empty range");
    positions total = top;
    require(!add(total, 1) && total == top, "saturated score");
}

void matrix() {
    for (unsigned ca : {0u, 2u, 4u})
    for (unsigned cb : {0u, 2u, 4u})
    for (unsigned cold = 0; cold < 4; ++cold)
    for (bool extra : {false, true})
    for (unsigned pin = 0; pin < 4; ++pin)
    for (unsigned x : {0u, 4u, 5u})
    for (unsigned y : {0u, 7u})
    for (bool rev : {false, true}) {
        waiter a{ca, {{4, {5, 1, 2}}, {2, {5, 2}}, {3, {99}}}};
        waiter b{cb, {{4, {5, 3, 4}}, {1, {5, 4}}, {2, {}}}};
        if (extra) a.offered.push_back({4, {5, 6, 2}});
        if (cold & 1u) a.offered.push_back({0, {}});
        if (cold & 2u) b.offered.push_back({0, {}});
        offers menu{{1, 4}, {1, 2}, {3, 4}, {6}, {1, 1}, {5}, {99},
                    {2, 4, 6}, {1, 2, 6}, {3, 4, 6}, {2, 4}, {}};
        if (rev) std::ranges::reverse(menu);
        const auto selected = choose(snapshot(pin), waiters{a, b}, needs{x, y}, menu);
        if (selected) std::cout << selected->index << ',' << selected->loss << '\n';
        else std::cout << "-\n";
    }
}
}  // namespace

int main(int argc, char** argv) {
    regressions();
    if (argc == 2 && std::string_view(argv[1]) == "--matrix") matrix();
    else std::cout << "PASS  equal bytes, mixed=8 coherent=4, ownership and arithmetic checks\n";
}
