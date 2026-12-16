#pragma once

#include "sr_abi_interop.h"
#include "../conformance/changes/retention/retention.hpp"

#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <limits>
#include <memory>
#include <optional>
#include <span>
#include <unordered_map>
#include <utility>
#include <vector>

namespace sillage::hybrid_formal {

// Move-only host RAII wrapper over opaque C ABI event handle with provider-owned
// per-consumer deferred release.
struct EventReleaser {
    const sr_core_interop_v1* api = nullptr;
    void operator()(sr_opaque_event* ev) const noexcept {
        if (api && api->release_event && ev) {
            (void)api->release_event(api->provider_ctx, ev);
        }
    }
};
using SafeEvent = std::unique_ptr<sr_opaque_event, EventReleaser>;

[[nodiscard]] constexpr std::optional<std::uint64_t> checked_add(
    std::uint64_t a, std::uint64_t b) noexcept {
    if (b > std::numeric_limits<std::uint64_t>::max() - a) return std::nullopt;
    return a + b;
}

// Portable ISO C++23 exact 64x64 -> 128-bit product (hi, lo); avoids compiler
// extensions like __int128 under GCC -Wpedantic -Werror.
[[nodiscard]] constexpr std::pair<std::uint64_t, std::uint64_t> mul_u64(
    std::uint64_t a, std::uint64_t b) noexcept {
    constexpr std::uint64_t kMask = 0xFFFFFFFFULL;
    const std::uint64_t a_lo = a & kMask;
    const std::uint64_t a_hi = a >> 32;
    const std::uint64_t b_lo = b & kMask;
    const std::uint64_t b_hi = b >> 32;

    const std::uint64_t p0 = a_lo * b_lo;
    const std::uint64_t p1 = a_lo * b_hi;
    const std::uint64_t p2 = a_hi * b_lo;
    const std::uint64_t p3 = a_hi * b_hi;

    const std::uint64_t mid = (p0 >> 32) + (p1 & kMask) + (p2 & kMask);
    const std::uint64_t lo = (p0 & kMask) | (mid << 32);
    const std::uint64_t hi = p3 + (p1 >> 32) + (p2 >> 32) + (mid >> 32);
    return {hi, lo};
}

// HYB-01: Single-path hybrid scan matching SpecRuntime.HybridFormal.scanBestPlan.
// Supports depths 0..32 (bit b-1 in 32-bit mask) and refuses overflow or depth > 32.
struct HybridPath {
    std::uint32_t max_depth = 0;
    std::uint32_t full_kv_mask = 0;    // bit (b-1) set iff block b present (1 <= b <= 32)
    std::uint32_t recurrent_mask = 0;  // bit (b-1) set iff checkpoint at b present
    std::uint32_t swa_mask = 0;        // bit (b-1) set iff SWA block b present
    std::optional<std::uint32_t> swa_window;
};

[[nodiscard]] constexpr bool bit_set(std::uint32_t mask, std::uint32_t b) noexcept {
    return b >= 1 && b <= 32 && ((mask >> (b - 1u)) & 1u) != 0u;
}

[[nodiscard]] constexpr bool swa_window_ok(const HybridPath& p, std::uint32_t depth) noexcept {
    if (!p.swa_window) return true;
    const std::uint32_t w = *p.swa_window;
    for (std::uint32_t b = 1; b <= depth; ++b) {
        // Overflow-free equivalent of `depth < b + w` since `b <= depth`.
        if ((depth - b) < w && !bit_set(p.swa_mask, b)) return false;
    }
    return true;
}

[[nodiscard]] inline std::optional<std::uint32_t> scan_best_plan(
    const HybridPath& p,
    std::span<const std::uint64_t> transfer_ms,
    std::span<const std::uint64_t> prefill_ms) noexcept {
    if (p.max_depth > 32 || transfer_ms.size() <= p.max_depth || prefill_ms.size() <= p.max_depth) {
        return std::nullopt;
    }
    const auto base_cost = checked_add(transfer_ms[0], prefill_ms[0]);
    if (!base_cost) return std::nullopt;
    std::uint32_t best = 0;
    std::uint64_t best_cost = *base_cost;
    for (std::uint32_t cur = 1; cur <= p.max_depth; ++cur) {
        if (!bit_set(p.full_kv_mask, cur)) break;  // full-KV hole terminates scan
        if (!bit_set(p.recurrent_mask, cur)) continue;
        if (!swa_window_ok(p, cur)) continue;
        const auto cost = checked_add(transfer_ms[cur], prefill_ms[cur]);
        if (!cost) return std::nullopt;  // fail closed rather than wrap
        if (*cost < best_cost) {
            best = cur;
            best_cost = *cost;
        }
    }
    return best;
}

// HYB-02: Frozen-snapshot inverse-index selector matching KV-03 Retention.choose.
class SnapshotInverseIndexSelector {
public:
    using id = sillage::retention::id;
    using bytes = sillage::retention::bytes;
    using positions = sillage::retention::positions;
    using range = sillage::retention::range;
    using waiter = sillage::retention::waiter;
    using withdrawal = sillage::retention::withdrawal;
    using choice = sillage::retention::choice;

    [[nodiscard]] static std::optional<choice> choose_fast(
        std::span<const range> ranges,
        std::span<const waiter> queue,
        std::span<const bytes> deficits,
        std::span<const withdrawal> menu) {
        sillage::retention::directory db;
        std::map<std::size_t, bytes> capacity;
        for (const auto& r : ranges) {
            if (r.size == 0 || !db.emplace(r.key, r).second ||
                !sillage::retention::add(capacity[r.pool], r.size)) {
                return std::nullopt;
            }
        }
        struct WaiterIndex {
            std::vector<bool> base_valid;
            std::unordered_map<id, std::vector<std::size_t>> inv;
            positions initial_best = 0;
        };
        std::vector<WaiterIndex> indexed(queue.size());
        for (std::size_t w = 0; w < queue.size(); ++w) {
            const auto& q = queue[w];
            auto& wi = indexed[w];
            wi.base_valid.resize(q.offered.size(), false);
            std::optional<positions> init_best;
            for (std::size_t idx = 0; idx < q.offered.size(); ++idx) {
                const auto& alt = q.offered[idx];
                if (alt.depth > q.cap || (alt.depth != 0 && alt.required.empty())) continue;
                bool present = true;
                for (id k : alt.required) {
                    if (!db.contains(k)) { present = false; break; }
                }
                if (!present) continue;
                wi.base_valid[idx] = true;
                if (!init_best || alt.depth > *init_best) init_best = alt.depth;
                for (id k : alt.required) wi.inv[k].push_back(idx);
            }
            if (!init_best) return std::nullopt;
            wi.initial_best = *init_best;
        }

        std::optional<choice> winner;
        for (std::size_t m = 0; m < menu.size(); ++m) {
            std::set<id> removed(menu[m].begin(), menu[m].end());
            std::vector<bytes> freed(deficits.size(), 0);
            bool ok = true;
            for (id k : removed) {
                const auto it = db.find(k);
                if (it == db.end() || it->second.pinned) { ok = false; break; }
                if (it->second.pool < freed.size() &&
                    !sillage::retention::add(freed[it->second.pool], it->second.size)) {
                    return std::nullopt;
                }
            }
            for (std::size_t p = 0; p < deficits.size(); ++p)
                if (freed[p] < deficits[p]) ok = false;
            if (!ok) continue;

            positions total_loss = 0;
            for (std::size_t w = 0; w < queue.size(); ++w) {
                const auto& q = queue[w];
                const auto& wi = indexed[w];
                std::vector<bool> dead(q.offered.size(), false);
                for (id k : removed) {
                    if (const auto it = wi.inv.find(k); it != wi.inv.end()) {
                        for (std::size_t idx : it->second) dead[idx] = true;
                    }
                }
                std::optional<positions> after;
                for (std::size_t idx = 0; idx < q.offered.size(); ++idx) {
                    if (wi.base_valid[idx] && !dead[idx]) {
                        if (!after || q.offered[idx].depth > *after) after = q.offered[idx].depth;
                    }
                }
                if (!after) { ok = false; break; }
                if (*after > wi.initial_best ||
                    !sillage::retention::add(total_loss, wi.initial_best - *after)) {
                    return std::nullopt;
                }
            }
            if (ok && (!winner || total_loss < winner->loss)) winner = choice{m, total_loss};
        }
        return winner;
    }
};

// HYB-04: Portable exact cross-multiplied integer Landlord min-ratio selection.
struct LandlordItem {
    std::uint32_t id;
    std::uint64_t bytes;
    std::uint64_t credit;
};

[[nodiscard]] inline std::optional<std::size_t> pick_min_ratio(
    std::span<const LandlordItem> items) noexcept {
    if (items.empty()) return std::nullopt;
    for (const auto& x : items) {
        if (x.bytes == 0) return std::nullopt;
    }
    // Right-to-left scan matches Lean's recursive `pickMinRatio` tie breaking
    // without unsigned loop-counter underflow.
    std::size_t best = items.size() - 1;
    for (std::size_t step = items.size() - 1; step > 0; --step) {
        const std::size_t i = step - 1;
        const auto lhs = mul_u64(items[i].credit, items[best].bytes);
        const auto rhs = mul_u64(items[best].credit, items[i].bytes);
        if (lhs <= rhs) best = i;
    }
    return best;
}

// HYB-05: Checked FCFS predicted-max-TTFT chunk-yield guard (fails closed on overflow).
[[nodiscard]] constexpr std::optional<bool> yield_guard(
    std::uint64_t c1, std::uint64_t c2,
    std::uint64_t warm, std::uint64_t arr) noexcept {
    const auto fcfs_r1 = checked_add(c1, c2);
    if (!fcfs_r1) return std::nullopt;
    const auto fcfs_r2_end = checked_add(std::max(arr, *fcfs_r1), warm);
    if (!fcfs_r2_end) return std::nullopt;
    const std::uint64_t fcfs_r2 = *fcfs_r2_end - arr;
    const std::uint64_t fcfs_max = std::max(*fcfs_r1, fcfs_r2);

    const auto warm_end = checked_add(std::max(c1, arr), warm);
    if (!warm_end) return std::nullopt;
    const std::uint64_t yield_r2 = *warm_end - arr;
    const auto yield_r1 = checked_add(*warm_end, c2);
    if (!yield_r1) return std::nullopt;
    const std::uint64_t yield_max = std::max(*yield_r1, yield_r2);
    return yield_max <= fcfs_max;
}

// HYB-06: Checked coupled hybrid (KV + recurrent + width-4 conv) replay.
struct HybridSeqState {
    std::uint64_t kv_len = 0;
    std::uint64_t recurrent_pos = 0;
    std::uint64_t rec_val = 0;
    std::array<std::uint64_t, 4> conv{0, 0, 0, 0};
    bool operator==(const HybridSeqState&) const = default;
};

[[nodiscard]] inline std::optional<HybridSeqState> commit_accepted_hybrid(
    HybridSeqState base, std::span<const std::uint64_t> draft, std::size_t acc) noexcept {
    if (acc > draft.size()) return std::nullopt;
    for (std::size_t i = 0; i < acc; ++i) {
        const auto next_kv = checked_add(base.kv_len, 1);
        const auto next_rec_pos = checked_add(base.recurrent_pos, 1);
        const auto doubled = checked_add(base.rec_val, base.rec_val);
        if (!next_kv || !next_rec_pos || !doubled) return std::nullopt;
        const auto next_val = checked_add(*doubled, draft[i]);
        if (!next_val) return std::nullopt;
        const std::uint64_t tok = draft[i];
        base.kv_len = *next_kv;
        base.recurrent_pos = *next_rec_pos;
        base.rec_val = *next_val;
        base.conv = {tok, base.conv[0], base.conv[1], base.conv[2]};
    }
    return base;
}

}  // namespace sillage::hybrid_formal
