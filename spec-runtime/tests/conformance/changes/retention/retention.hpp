#pragma once

// Test-only, synchronous reference. All spans expire on return. A selected
// menu index is a value, never a lease on the underlying physical objects.
#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <limits>
#include <map>
#include <optional>
#include <set>
#include <span>
#include <vector>

namespace sillage::retention {

using id = std::uint32_t;
using bytes = std::uint64_t;
using positions = std::uint64_t;

struct range {
    id key;
    std::size_t pool;
    bytes size;
    bool pinned;
};
struct alternative {
    std::uint32_t depth;
    std::vector<id> required;
};
struct waiter {
    std::uint32_t cap;
    std::vector<alternative> offered;
};
using withdrawal = std::vector<id>;
struct choice {
    std::size_t index;
    positions loss;
    bool operator==(const choice&) const = default;
};

using directory = std::map<id, range>;

inline bool add(std::uint64_t& total, std::uint64_t extra) {
    if (extra > std::numeric_limits<std::uint64_t>::max() - total) return false;
    total += extra;
    return true;
}

inline std::optional<positions> best(const waiter& request, const directory& db,
                                     const std::set<id>& removed) {
    std::optional<positions> result;
    for (const auto& option : request.offered) {
        if (option.depth > request.cap || (option.depth != 0 && option.required.empty()))
            continue;
        const auto alive = [&](id k) { return db.contains(k) && !removed.contains(k); };
        if (std::ranges::all_of(option.required, alive) && (!result || *result < option.depth))
            result = option.depth;
    }
    return result;
}

// Natural numbers in Lean. Reject malformed or unrepresentable host input
// before ranking instead of dropping a possibly winning candidate.
inline std::optional<choice> choose(std::span<const range> ranges,
                                    std::span<const waiter> queue,
                                    std::span<const bytes> deficits,
                                    std::span<const withdrawal> menu) {
    directory db;
    std::map<std::size_t, bytes> capacity;
    for (const range& r : ranges) {
        if (r.size == 0 || !db.emplace(r.key, r).second || !add(capacity[r.pool], r.size))
            return std::nullopt;
    }
    std::vector<positions> before;
    before.reserve(queue.size());
    for (const auto& q : queue) {
        const auto d = best(q, db, {});
        if (!d) return std::nullopt;
        before.push_back(*d);
    }
    std::optional<choice> winner;
    for (std::size_t i = 0; i < menu.size(); ++i) {
        const std::set<id> removed(menu[i].begin(), menu[i].end());
        std::vector<bytes> freed(deficits.size());
        bool ok = true;
        for (const auto k : removed) {
            const auto it = db.find(k);
            if (it == db.end() || it->second.pinned) { ok = false; break; }
            const auto& r = it->second;
            // Unique ID subset of a checked pool. Absent deficit means zero.
            if (r.pool < freed.size() && !add(freed[r.pool], r.size)) return std::nullopt;
        }
        for (std::size_t p = 0; p < deficits.size(); ++p)
            if (freed[p] < deficits[p]) ok = false;
        if (!ok) continue;
        positions loss = 0;
        for (std::size_t w = 0; w < queue.size(); ++w) {
            const auto after = best(queue[w], db, removed);
            if (!after) { ok = false; break; }
            if (*after > before[w] || !add(loss, before[w] - *after)) return std::nullopt;
        }
        if (ok && (!winner || loss < winner->loss)) winner = choice{i, loss};
    }
    return winner;
}
}  // namespace sillage::retention
