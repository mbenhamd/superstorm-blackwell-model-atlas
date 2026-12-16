// Standalone C++23 host conformance fixture for adaptive speculative execution.
// Exercises move-only branch ownership, checked ragged-batch KV offsets,
// F_{t-1} per-stream ADSD circuit breaking, non-unimodal NFP bucket selection,
// and swapped-range / missing-rank refund controls (ROADMAP.md / release.md).
// No GPU runtime or external dependencies.
//
// g++ -std=c++23 -Wall -Wextra -Wpedantic -Wconversion -Werror \
//     -D_GLIBCXX_ASSERTIONS -O3 -DNDEBUG speculation_contracts.cpp -o spec_contracts
#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <expected>
#include <limits>
#include <mutex>
#include <optional>
#include <source_location>
#include <span>
#include <thread>
#include <type_traits>
#include <utility>
#include <vector>

namespace {
void require(bool ok, std::source_location at = std::source_location::current()) noexcept {
    if (!ok) {
        std::fprintf(stderr, "Speculation check failed at %s line %u\n",
                     at.file_name(), at.line());
        std::abort();
    }
}

// ---------------------------------------------------------------------------
// 1. Move-only DraftBranch ownership, checked KV views & ragged-batch commits
// ---------------------------------------------------------------------------
struct ScratchArena {
    std::size_t capacity = 0;
    std::size_t leased = 0;
    std::size_t grants = 0;
    std::size_t releases = 0;

    bool acquire(std::size_t slots) noexcept {
        if (slots == 0 || slots > capacity - leased) return false;
        leased += slots;
        ++grants;
        return true;
    }
    void release(std::size_t slots) noexcept {
        require(slots > 0 && slots <= leased);
        leased -= slots;
        ++releases;
    }
};

class ScratchLease {
    ScratchArena* arena_ = nullptr;
    std::size_t slots_ = 0;
public:
    ScratchLease() noexcept = default;
    ScratchLease(ScratchArena& arena, std::size_t slots) noexcept
        : arena_(arena.acquire(slots) ? &arena : nullptr),
          slots_(arena_ ? slots : 0) {}
    ScratchLease(const ScratchLease&) = delete;
    ScratchLease& operator=(const ScratchLease&) = delete;
    ScratchLease(ScratchLease&& rhs) noexcept
        : arena_(std::exchange(rhs.arena_, nullptr)),
          slots_(std::exchange(rhs.slots_, 0)) {}
    ScratchLease& operator=(ScratchLease&&) = delete;
    bool live() const noexcept { return arena_ != nullptr; }
    std::size_t slots() const noexcept { return slots_; }
    void release_now() noexcept {
        if (arena_) {
            arena_->release(slots_);
            arena_ = nullptr;
            slots_ = 0;
        }
    }
    ~ScratchLease() noexcept { release_now(); }
};

struct RowState {
    std::size_t base = 0;
    std::size_t materialized_kv = 0;
    std::size_t committed_tokens = 0;
    std::size_t next_input_pos = 0;
    std::uint64_t parent_version = 0;
};

struct DraftBranch {
    ScratchLease lease;
    std::size_t row_index = 0;
    std::size_t base = 0;
    std::size_t draft_k = 0;
    std::uint64_t parent_version = 0;
    std::array<std::uint32_t, 8> proposed{};

    // Borrowed view strictly tied to lvalue lifetime (prohibits rvalue dangling).
    std::optional<std::span<const std::uint32_t>> prefix_view(std::size_t count) const & noexcept {
        if (count > draft_k || count > proposed.size()) return std::nullopt;
        return std::span<const std::uint32_t>{proposed.data(), count};
    }
    std::optional<std::span<const std::uint32_t>> prefix_view(std::size_t) const && = delete;
};

template<class T>
concept HasPrefixView = requires(T&& b) { std::forward<T>(b).prefix_view(1); };
static_assert(HasPrefixView<DraftBranch&> && !HasPrefixView<DraftBranch> && !HasPrefixView<const DraftBranch>);
static_assert(!std::is_copy_constructible_v<DraftBranch>);
static_assert(std::is_nothrow_move_constructible_v<DraftBranch>);
static_assert(!std::is_move_assignable_v<DraftBranch>);

enum class SpecError { exhausted, invalid_draft, stale_parent, over_accepted, arena_bounds };

std::expected<DraftBranch, SpecError> fork_branch(
    ScratchArena& arena, std::size_t row_index, const RowState& row,
    std::span<const std::uint32_t> tokens, bool inject_refusal = false) noexcept {
    if (tokens.size() > 8) return std::unexpected(SpecError::invalid_draft);
    const std::size_t needed = 1 + tokens.size();  // [pending_token, d_0..d_{k-1}]
    DraftBranch b{ScratchLease{arena, needed}, row_index, row.materialized_kv,
                  tokens.size(), row.parent_version, {}};
    if (!b.lease.live()) return std::unexpected(SpecError::exhausted);
    if (inject_refusal) return std::unexpected(SpecError::invalid_draft);  // RAII releases lease
    std::copy(tokens.begin(), tokens.end(), b.proposed.begin());
    return b;
}

std::expected<std::size_t, SpecError> commit_ragged_row(
    RowState& row, DraftBranch branch, std::size_t accepted_drafts,
    std::uint64_t observed_parent_version, std::size_t kv_stride,
    std::span<std::uint64_t> kv_arena) noexcept {
    if (!branch.lease.live()) return std::unexpected(SpecError::exhausted);
    if (observed_parent_version != row.parent_version ||
        branch.parent_version != row.parent_version) {
        return std::unexpected(SpecError::stale_parent);
    }
    if (accepted_drafts > branch.draft_k) {
        return std::unexpected(SpecError::over_accepted);
    }
    // Overflow-free envelope check before touching arena indices or dividing by kv_stride.
    if (kv_stride == 0 || branch.base >= kv_stride ||
        branch.draft_k > kv_stride - 1 - branch.base) {
        return std::unexpected(SpecError::arena_bounds);
    }
    if (branch.row_index >= kv_arena.size() / kv_stride) {
        return std::unexpected(SpecError::arena_bounds);
    }

    const std::size_t new_materialized = branch.base + 1 + accepted_drafts;
    const std::size_t row_offset = branch.row_index * kv_stride;
    // Write only accepted materialized positions; rejected suffix never enters durable KV.
    for (std::size_t pos = branch.base; pos < new_materialized; ++pos) {
        const std::size_t flat = row_offset + pos;
        require(flat < kv_arena.size());
        kv_arena[flat] = (static_cast<std::uint64_t>(branch.row_index + 1) << 32) | pos;
    }
    row.materialized_kv = new_materialized;
    row.committed_tokens = new_materialized + 1;  // replacement/bonus pending next forward
    row.next_input_pos = new_materialized;
    ++row.parent_version;
    branch.lease.release_now();
    return branch.draft_k - accepted_drafts;  // discarded draft count
}

void check_ragged_batch_and_ownership() {
    ScratchArena arena{.capacity = 20};
    constexpr std::size_t kRows = 4;
    constexpr std::size_t kStride = 128;
    std::vector<std::uint64_t> kv_arena(kRows * kStride, 0);

    std::array<RowState, kRows> rows{};
    for (std::size_t r = 0; r < kRows; ++r) {
        rows[r] = RowState{100, 100, 100, 100, 7};
    }

    // Partial refusal rolls back lease automatically.
    const std::array<std::uint32_t, 3> toks{11, 22, 33};
    auto refused = fork_branch(arena, 0, rows[0], toks, true);
    require(!refused && refused.error() == SpecError::invalid_draft);
    require(arena.leased == 0 && arena.grants == 1 && arena.releases == 1);

    // Move-from std::expected leaves source engaged with empty lease; must reject consumption.
    auto forked = fork_branch(arena, 0, rows[0], toks);
    require(forked && forked->lease.live());
    auto moved = std::move(forked);
    require(forked.has_value() && !forked->lease.live());
    auto empty_commit = commit_ragged_row(rows[0], std::move(*forked), 0, 7, kStride, kv_arena);
    require(!empty_commit && empty_commit.error() == SpecError::exhausted);

    // Check lvalue prefix_view and out-of-range refusal.
    auto view = moved->prefix_view(2);
    require(view && view->size() == 2 && (*view)[0] == 11 && (*view)[1] == 22);
    require(!moved->prefix_view(4));

    // Stale parent-version mask (e.g., late mask from discarded suffix) is refused cleanly.
    auto stale = commit_ragged_row(rows[0], std::move(*moved), 1, 6, kStride, kv_arena);
    require(!stale && stale.error() == SpecError::stale_parent);
    require(arena.leased == 0 && rows[0].materialized_kv == 100 && rows[0].parent_version == 7);

    // Over-reported accepted count (4 > draft 3) is refused before any KV write.
    auto over_branch = fork_branch(arena, 0, rows[0], toks);
    require(over_branch.has_value());
    auto over = commit_ragged_row(rows[0], std::move(*over_branch), 4, 7, kStride, kv_arena);
    require(!over && over.error() == SpecError::over_accepted);
    require(arena.leased == 0 && kv_arena[100] == 0);

    // Capacity overrun (base 125 + 1 + draft 3 = 129 > stride 128) and zero stride are refused.
    RowState near_cap{125, 125, 125, 125, 7};
    auto cap_branch = fork_branch(arena, 0, near_cap, toks);
    require(cap_branch.has_value());
    auto cap_err = commit_ragged_row(near_cap, std::move(*cap_branch), 0, 7, kStride, kv_arena);
    require(!cap_err && cap_err.error() == SpecError::arena_bounds);
    require(arena.leased == 0 && near_cap.materialized_kv == 125 && kv_arena[125] == 0);

    auto zero_stride_branch = fork_branch(arena, 0, rows[0], toks);
    require(zero_stride_branch.has_value());
    auto zero_stride_err = commit_ragged_row(rows[0], std::move(*zero_stride_branch), 0, 7, 0, kv_arena);
    require(!zero_stride_err && zero_stride_err.error() == SpecError::arena_bounds);
    require(arena.leased == 0 && rows[0].materialized_kv == 100);

    // Heterogeneous ragged batch acceptance: (0, 3, 1, 2) across 4 concurrent rows.
    const std::array<std::size_t, kRows> accepted{0, 3, 1, 2};
    std::array<std::optional<DraftBranch>, kRows> batch{};
    for (std::size_t r = 0; r < kRows; ++r) {
        auto b = fork_branch(arena, r, rows[r], toks);
        require(b.has_value());
        batch[r].emplace(std::move(*b));
    }
    require(arena.leased == 16);  // 4 rows * (1 + 3) slots

    for (std::size_t r = 0; r < kRows; ++r) {
        auto discarded = commit_ragged_row(rows[r], std::move(*batch[r]), accepted[r], 7, kStride, kv_arena);
        require(discarded && *discarded == 3 - accepted[r]);
    }
    require(arena.leased == 0 && arena.grants == arena.releases);

    const std::array<std::size_t, kRows> want_mat{101, 104, 102, 103};
    const std::array<std::size_t, kRows> want_com{102, 105, 103, 104};
    for (std::size_t r = 0; r < kRows; ++r) {
        require(rows[r].materialized_kv == want_mat[r]);
        require(rows[r].committed_tokens == want_com[r]);
        require(rows[r].next_input_pos == want_mat[r]);
        require(rows[r].parent_version == 8);
        // Verify exact row isolation: accepted slots written, rejected suffix untouched (0).
        for (std::size_t pos = 100; pos < want_mat[r]; ++pos) {
            const std::uint64_t expected_tag = (static_cast<std::uint64_t>(r + 1) << 32) | pos;
            require(kv_arena[r * kStride + pos] == expected_tag);
        }
        for (std::size_t pos = want_mat[r]; pos < 105; ++pos) {
            require(kv_arena[r * kStride + pos] == 0);
        }
    }
    std::puts("PASS  C++23 ragged-batch ownership, checked views, stale-parent refusal and KV isolation");
}

// ---------------------------------------------------------------------------
// 2. F_{t-1} per-stream ADSD circuit breaker & non-unimodal NFP selector
// ---------------------------------------------------------------------------
struct StepPlan {
    std::uint64_t tau_scaled;   // exact expected tokens * 10^7 (zero rounding)
    std::uint64_t step_scaled;  // exact step duration * 10^2
    std::uint32_t draft_k;
};

struct U128 {
    std::uint64_t hi;
    std::uint64_t lo;
};

U128 mul64(std::uint64_t a, std::uint64_t b) noexcept {
    const std::uint64_t a_lo = a & 0xffffffffULL;
    const std::uint64_t a_hi = a >> 32;
    const std::uint64_t b_lo = b & 0xffffffffULL;
    const std::uint64_t b_hi = b >> 32;

    const std::uint64_t p0 = a_lo * b_lo;
    const std::uint64_t p1 = a_lo * b_hi;
    const std::uint64_t p2 = a_hi * b_lo;
    const std::uint64_t p3 = a_hi * b_hi;

    const std::uint64_t mid1 = (p0 >> 32) + (p1 & 0xffffffffULL) + (p2 & 0xffffffffULL);
    const std::uint64_t hi = p3 + (p1 >> 32) + (p2 >> 32) + (mid1 >> 32);
    const std::uint64_t lo = (mid1 << 32) | (p0 & 0xffffffffULL);
    return {hi, lo};
}

bool beats(const StepPlan& a, const StepPlan& b) noexcept {
    // Exact ISO C++23 128-bit cross-multiplication avoids float drift and 64-bit overflow.
    const U128 lhs = mul64(a.tau_scaled, b.step_scaled);
    const U128 rhs = mul64(b.tau_scaled, a.step_scaled);
    return lhs.hi > rhs.hi || (lhs.hi == rhs.hi && lhs.lo > rhs.lo);
}

class HistoryCircuitBreaker {
    static constexpr std::size_t kWindow = 4;
    static constexpr std::uint32_t kTripPct = 35;  // mean alpha < 35%
    static constexpr std::uint32_t kCooldown = 8;
    std::array<std::uint32_t, kWindow> hist_{};
    std::size_t count_ = 0;
    std::uint32_t cooldown_ = 0;
public:
    // Strictly F_{t-1}-measurable: reads only past committed rounds.
    std::uint32_t choose_k(std::uint32_t default_k) noexcept {
        if (cooldown_ > 0) {
            --cooldown_;
            return 0;
        }
        if (count_ == kWindow) {
            std::uint32_t sum = 0;
            for (auto v : hist_) sum += v;
            if (sum < kTripPct * kWindow) {
                count_ = 0;
                cooldown_ = kCooldown - 1;
                return 0;
            }
        }
        return default_k;
    }
    void observe_committed(std::uint32_t alpha_pct) noexcept {
        require(alpha_pct <= 100);
        if (count_ < kWindow) {
            hist_[count_++] = alpha_pct;
        } else {
            for (std::size_t i = 1; i < kWindow; ++i) hist_[i - 1] = hist_[i];
            hist_[kWindow - 1] = alpha_pct;
        }
    }
};

// Checked discrete argmax over step plans: rejects zero-duration plans before
// comparison so degenerate ⟨0, 0⟩ cannot poison strict weak ordering.
std::expected<std::size_t, SpecError> select_best_plan(std::span<const StepPlan> plans) noexcept {
    if (plans.empty()) return std::unexpected(SpecError::invalid_draft);
    for (const auto& p : plans) {
        if (p.step_scaled == 0) return std::unexpected(SpecError::invalid_draft);
    }
    std::size_t best = 0;
    for (std::size_t i = 1; i < plans.size(); ++i) {
        if (beats(plans[i], plans[best])) best = i;
    }
    return best;
}

void check_nfp_selector_and_breaker() {
    // Verify 128-bit cross-multiplication at extreme uint64_t boundary (no overflow under UBSan).
    constexpr auto kMax64 = std::numeric_limits<std::uint64_t>::max();
    const U128 max_sq = mul64(kMax64, kMax64);
    require(max_sq.hi == kMax64 - 1 && max_sq.lo == 1);

    // Exact 10^7-scaled rows from bench/evidence/speculation-tradeoffs.csv (zero truncation)
    constexpr std::array<StepPlan, 8> normal{{
        {10000000, 1000, 0}, {18500000, 1220, 1}, {25300000, 1740, 2}, {30400000, 1760, 3},
        {33460000, 2480, 4}, {34837000, 2500, 5}, {35250100, 2520, 6}, {35332720, 2540, 7},
    }};
    constexpr std::array<StepPlan, 8> collapse{{
        {10000000, 1000, 0}, {12000000, 1220, 1}, {12300000, 1740, 2}, {12330000, 1760, 3},
        {12333000, 2480, 4}, {12333300, 2500, 5}, {12333330, 2520, 6}, {12333333, 2540, 7},
    }};

    // Empty plan list and zero-duration ⟨0,0⟩ must be rejected explicitly by select_best_plan.
    auto empty_sel = select_best_plan({});
    require(!empty_sel && empty_sel.error() == SpecError::invalid_draft);

    constexpr std::array<StepPlan, 2> poisoned{{{0, 0, 0}, {30400000, 1760, 3}}};
    require(!beats(poisoned[1], poisoned[0]) && !beats(poisoned[0], poisoned[1]));
    auto bad_sel = select_best_plan(poisoned);
    require(!bad_sel && bad_sel.error() == SpecError::invalid_draft);

    // Greedy unimodal scan stops at K=1 due to K=2 bucket jump.
    std::size_t greedy = 0;
    for (std::size_t i = 1; i < normal.size(); ++i) {
        if (beats(normal[i], normal[i - 1])) greedy = i;
        else break;
    }
    // Discrete bucket-aware checked selector finds K=3; max-tau picks K=7.
    auto discrete_opt = select_best_plan(normal);
    require(discrete_opt && *discrete_opt == 3);
    std::size_t max_tau = 0;
    for (std::size_t i = 1; i < normal.size(); ++i) {
        if (normal[i].tau_scaled > normal[max_tau].tau_scaled) max_tau = i;
    }
    require(greedy == 1 && max_tau == 7);
    require(beats(normal[3], normal[1]) && beats(normal[3], normal[7]));

    // Under ADSD collapse, tau strictly increases through K=7 (12333333 > 12333330),
    // yet checked selector picks K=0 and K=0 beats every K >= 1.
    auto collapse_opt = select_best_plan(collapse);
    require(collapse_opt && *collapse_opt == 0);
    for (std::size_t i = 1; i < collapse.size(); ++i) {
        require(collapse[i].tau_scaled > collapse[i - 1].tau_scaled);
        require(beats(collapse[0], collapse[i]));
    }

    // Per-stream breaker isolates adversarial tenant from healthy peer and recovers after cooldown.
    HistoryCircuitBreaker adv, peer, transient;
    std::size_t adv_drafts = 0, peer_drafts = 0;
    for (std::size_t step = 0; step < 20; ++step) {
        const auto ka = adv.choose_k(3);
        const auto kp = peer.choose_k(3);
        const auto kt = transient.choose_k(3);
        if (ka > 0) { ++adv_drafts; adv.observe_committed(15); }
        if (kp > 0) { ++peer_drafts; peer.observe_committed(80); }
        if (kt > 0) { transient.observe_committed(step < 12 ? 15 : 80); }
        if (step >= 4 && step < 12) require(ka == 0 && kt == 0);
        if (step >= 12) require(kt == 3);
        require(kp == 3);
    }
    require(adv_drafts == 8 && peer_drafts == 20);
    std::puts("PASS  C++23 non-unimodal NFP selector (K=3 > greedy K=1 & max-tau K=7) and F_{t-1} ADSD breaker");
}

// ---------------------------------------------------------------------------
// 3. Joint refund controls from ROADMAP.md / specifications/release.md:
//    reject swapped same-generation ranges and partial-rank refunds.
// ---------------------------------------------------------------------------
struct Obligation {
    std::uint32_t rank;
    std::uint64_t range_id;
    std::uint64_t generation;
    bool retired = false;
};

class ChargeBinding {
    std::uint64_t charge_id_;
    std::vector<Obligation> obligations_;
    bool refunded_ = false;
public:
    ChargeBinding(std::uint64_t id, std::vector<Obligation> obs)
        : charge_id_(id), obligations_(std::move(obs)) {
        require(!obligations_.empty());
    }
    bool retire_range(std::uint32_t rank, std::uint64_t range_id, std::uint64_t gen) noexcept {
        for (auto& o : obligations_) {
            if (o.rank == rank && o.range_id == range_id && o.generation == gen && !o.retired) {
                o.retired = true;
                return true;
            }
        }
        return false;
    }
    bool try_refund(std::uint64_t id) noexcept {
        if (refunded_ || id != charge_id_) return false;
        for (const auto& o : obligations_) {
            if (!o.retired) return false;
        }
        refunded_ = true;
        return true;
    }
    bool refunded() const noexcept { return refunded_; }
};

void check_joint_refund_controls() {
    // Control 1: Swapped same-generation range (range A retired at gen 0 cannot discharge live range B at gen 0).
    ChargeBinding single_b{42, {{0, /*range_id=*/200, /*gen=*/0}}};
    require(!single_b.retire_range(0, /*range_id=*/100, /*gen=*/0));  // retired range A rejected
    require(!single_b.try_refund(42));
    require(single_b.retire_range(0, 200, 0));
    require(single_b.try_refund(42));
    require(!single_b.try_refund(42));  // no second refund

    // Control 2: Missing-rank multi-range grant (retiring rank 0 alone cannot refund two-rank vector charge).
    ChargeBinding two_rank{99, {{0, 300, 5}, {1, 301, 5}}};
    require(two_rank.retire_range(0, 300, 5));
    require(!two_rank.try_refund(99));  // rank 1 still live
    require(!two_rank.retire_range(0, 300, 5));  // duplicate receipt for rank 0 cannot close rank 1
    require(!two_rank.try_refund(99));
    require(two_rank.retire_range(1, 301, 5));
    require(two_rank.try_refund(99));
    require(!two_rank.try_refund(99));

    // Control 3: Serialized concurrent multi-rank receipt delivery (race-checked under TSan).
    for (std::uint64_t round = 0; round < 32; ++round) {
        std::mutex owner_mu;
        ChargeBinding shared_owner{200 + round, {{0, 400 + round, 3}, {1, 500 + round, 3}}};
        std::size_t refund_wins = 0;
        std::thread r0([&] {
            std::lock_guard lock(owner_mu);
            // Spurious swapped same-generation range must fail under lock.
            require(!shared_owner.retire_range(0, 999 + round, 3));
            require(shared_owner.retire_range(0, 400 + round, 3));
            if (shared_owner.try_refund(200 + round)) ++refund_wins;
        });
        std::thread r1([&] {
            std::lock_guard lock(owner_mu);
            require(shared_owner.retire_range(1, 500 + round, 3));
            if (shared_owner.try_refund(200 + round)) ++refund_wins;
        });
        r0.join();
        r1.join();
        require(refund_wins == 1 && shared_owner.refunded());
        require(!shared_owner.try_refund(200 + round));
    }
    std::puts("PASS  C++23 joint refund controls (swapped same-gen range, missing-rank and concurrent owner)");
}
}  // namespace

int main() {
    check_ragged_batch_and_ownership();
    check_nfp_selector_and_breaker();
    check_joint_refund_controls();
}
