#include "hybrid_restore.hpp"

#include <array>
#include <cstdint>
#include <cstring>
#include <iostream>
#include <limits>
#include <memory>
#include <set>
#include <stdexcept>
#include <string_view>
#include <vector>

struct sr_opaque_stream {
    std::uint32_t id;
};

struct sr_opaque_event {
    std::uint32_t id;
    std::uint64_t generation;
    bool host_released;
    bool producer_retired;
    bool resource_freed;
    std::unique_ptr<std::uint8_t[]> device_resource;
    std::set<sr_consumer_id_t> pending_consumers;
};

namespace {

using namespace sillage::hybrid_formal;

void require(bool ok, const char* msg) {
    if (!ok) throw std::runtime_error(msg);
}

struct MockProviderState {
    std::uint32_t next_event_id = 1;
    sr_consumer_id_t next_consumer_id = 1;
    bool consumer_ids_exhausted = false;
    int live_resources = 0;
    bool fail_next_alloc = false;
    // Provider context owns control/tombstone records through context teardown so
    // late/duplicate receipts after resource release never dereference freed memory.
    std::vector<std::unique_ptr<sr_opaque_event>> records;
    std::set<const sr_opaque_event*> valid_handles;
    std::set<sr_consumer_id_t> spent_consumers;
};

void maybe_release_resource(MockProviderState* ctx, sr_opaque_event* ev) noexcept {
    if (!ev->resource_freed && ev->host_released && ev->producer_retired &&
        ev->pending_consumers.empty()) {
        ev->device_resource.reset();
        ev->resource_freed = true;
        ctx->live_resources--;
    }
}

// No C++ exception may cross the C ABI boundary; partial allocation unwinds cleanly.
int32_t mock_record(void* vctx, sr_stream_t stream, sr_event_t* out_event) noexcept {
    if (!vctx || !stream || !out_event) return -1;
    *out_event = nullptr;
    auto* ctx = static_cast<MockProviderState*>(vctx);
    if (ctx->next_event_id == 0) return -3;  // exhausted event IDs
    try {
        auto ev = std::make_unique<sr_opaque_event>();
        ev->id = ctx->next_event_id;
        ev->generation = 1;
        ev->host_released = false;
        ev->producer_retired = false;
        ev->resource_freed = false;
        ev->device_resource = std::make_unique<std::uint8_t[]>(64);
        if (ctx->fail_next_alloc) {
            ctx->fail_next_alloc = false;
            throw std::bad_alloc();
        }
        sr_opaque_event* raw = ev.get();
        ctx->records.reserve(ctx->records.size() + 1);
        auto [it, inserted] = ctx->valid_handles.insert(raw);
        if (!inserted) return -2;
        ctx->records.push_back(std::move(ev));
        ctx->next_event_id = (ctx->next_event_id == std::numeric_limits<std::uint32_t>::max())
                                 ? 0
                                 : (ctx->next_event_id + 1);
        ctx->live_resources++;
        *out_event = raw;
        return 0;
    } catch (...) {
        return -2;  // allocation or registration failure translated to C status
    }
}

int32_t mock_retire_producer(void* vctx, sr_event_t ev) noexcept {
    if (!vctx || !ev) return -1;
    auto* ctx = static_cast<MockProviderState*>(vctx);
    if (!ctx->valid_handles.contains(ev) || ev->producer_retired) return -1;
    ev->producer_retired = true;
    maybe_release_resource(ctx, ev);
    return 0;
}

int32_t mock_release_host(void* vctx, sr_event_t ev) noexcept {
    if (!vctx || !ev) return -1;
    auto* ctx = static_cast<MockProviderState*>(vctx);
    if (!ctx->valid_handles.contains(ev) || ev->host_released) return -1;
    ev->host_released = true;
    maybe_release_resource(ctx, ev);
    return 0;
}

int32_t mock_register_fabric(void* vctx, void* ptr, uint64_t len,
                             sr_fabric_token_v1* out) noexcept {
    if (!vctx || !ptr || len == 0 || !out) return -1;
    std::memset(out, 0, sizeof(*out));
    out->bytes = sizeof(sr_fabric_token_v1);
    out->mem_space = SR_MEM_DEVICE_HBM;
    out->generation = 7;
    out->byte_length = len;
    out->ipc_fd = -1;
    out->payload_bytes = 8;
    const std::uint64_t tag = 0xCAFEBABE12345678ULL;
    std::memcpy(out->opaque_token, &tag, sizeof(tag));
    return 0;
}

int32_t mock_collective_wait(void* vctx, sr_stream_t stream, sr_event_t dep,
                             const sr_fabric_token_v1* token,
                             sr_consumer_id_t* out_consumer) noexcept {
    if (!vctx || !stream || !dep || !token || !out_consumer ||
        token->bytes != sizeof(sr_fabric_token_v1) ||
        token->payload_bytes > sizeof(token->opaque_token)) {
        return -1;
    }
    *out_consumer = 0;
    auto* ctx = static_cast<MockProviderState*>(vctx);
    if (!ctx->valid_handles.contains(dep) || dep->resource_freed) return -1;
    if (ctx->consumer_ids_exhausted || ctx->next_consumer_id == 0) return -3;
    try {
        const sr_consumer_id_t cid = ctx->next_consumer_id;
        if (ctx->spent_consumers.contains(cid)) return -3;
        const auto [it, inserted] = dep->pending_consumers.insert(cid);
        if (!inserted) return -3;
        if (ctx->next_consumer_id == std::numeric_limits<sr_consumer_id_t>::max()) {
            ctx->consumer_ids_exhausted = true;
        } else {
            ctx->next_consumer_id++;
        }
        *out_consumer = cid;
        return 0;
    } catch (...) {
        return -2;
    }
}

int32_t mock_retire_consumer(void* vctx, sr_event_t ev, sr_consumer_id_t cid) noexcept {
    if (!vctx || !ev || cid == 0) return -1;
    auto* ctx = static_cast<MockProviderState*>(vctx);
    if (!ctx->valid_handles.contains(ev) || ctx->spent_consumers.contains(cid)) return -1;
    const auto erased = ev->pending_consumers.erase(cid);
    if (erased != 1) return -1;  // duplicate or unknown consumer receipt rejected
    try {
        ctx->spent_consumers.insert(cid);
    } catch (...) {
        // Restore pending state on recording failure so resource cannot free early.
        try { ev->pending_consumers.insert(cid); } catch (...) {}
        return -2;
    }
    maybe_release_resource(ctx, ev);
    return 0;
}

void test_abi_interop_per_consumer_and_alloc_failure() {
    MockProviderState state{};
    sr_core_interop_v1 api{
        sizeof(sr_core_interop_v1),
        0,
        &state,
        &mock_record,
        &mock_retire_producer,
        &mock_release_host,
        &mock_register_fabric,
        &mock_collective_wait,
        &mock_retire_consumer,
    };
    sr_opaque_stream compute_stream{1};
    sr_opaque_stream coll_stream_a{2};
    sr_opaque_stream coll_stream_b{3};

    // 1) Partial-acquisition failure injection: must not leak, increment live_resources, or throw.
    state.fail_next_alloc = true;
    sr_event_t failed_ev = reinterpret_cast<sr_event_t>(0x1);
    require(api.record_event(api.provider_ctx, &compute_stream, &failed_ev) == -2 &&
            failed_ev == nullptr && state.live_resources == 0,
            "partial allocation unwinds cleanly with zero leak and null out_event");

    // 2) Record event and attach TWO independent collective consumers on separate streams.
    sr_event_t raw_ev = nullptr;
    require(api.record_event(api.provider_ctx, &compute_stream, &raw_ev) == 0 && raw_ev != nullptr,
            "record event");
    std::array<std::uint8_t, 64> buf{};
    sr_fabric_token_v1 tok{};
    require(api.register_fabric(api.provider_ctx, buf.data(), buf.size(), &tok) == 0,
            "register fabric token");
    sr_consumer_id_t c_a = 0, c_b = 0;
    require(api.collective_wait(api.provider_ctx, &coll_stream_a, raw_ev, &tok, &c_a) == 0 && c_a != 0,
            "collective consumer A attached");
    require(api.collective_wait(api.provider_ctx, &coll_stream_b, raw_ev, &tok, &c_b) == 0 &&
            c_b != 0 && c_b != c_a,
            "collective consumer B attached");

    // Drop host SafeEvent AND retire producer while BOTH collective consumers are still pending.
    {
        SafeEvent host_owner(raw_ev, EventReleaser{&api});
        SafeEvent moved = std::move(host_owner);
        require(!host_owner && moved.get() == raw_ev, "move-only SafeEvent empties source");
    }
    require(api.retire_event(api.provider_ctx, raw_ev) == 0, "producer retired");
    require(state.live_resources == 1, "resource stays live while consumers A and B are pending");

    // Retire consumer A, then replay duplicate receipt for A: B must still keep resource live!
    require(api.retire_consumer(api.provider_ctx, raw_ev, c_a) == 0, "consumer A retired");
    require(api.retire_consumer(api.provider_ctx, raw_ev, c_a) == -1, "duplicate receipt for A refused");
    require(state.live_resources == 1, "paused consumer B still holds resource live");

    // Retire final consumer B: resource is freed, and replaying duplicate final receipt B
    // safely returns -1 via tombstone without use-after-free!
    require(api.retire_consumer(api.provider_ctx, raw_ev, c_b) == 0, "consumer B retired");
    require(state.live_resources == 0, "resource freed after host, producer and all consumers retired");
    require(api.retire_consumer(api.provider_ctx, raw_ev, c_b) == -1,
            "duplicate FINAL receipt after resource release safely refused without UAF");
    sr_consumer_id_t late_c = 0;
    require(api.collective_wait(api.provider_ctx, &coll_stream_a, raw_ev, &tok, &late_c) == -1,
            "attaching new consumer to already-released event refused");

    // 3) Consumer-ID near-exhaustion control: UINT64_MAX succeeds, next wait fails closed
    // without wrapping to 0 or mutating pending leases; spent ID c_b cannot discharge new event!
    state.next_consumer_id = std::numeric_limits<sr_consumer_id_t>::max();
    sr_event_t ev2 = nullptr;
    require(api.record_event(api.provider_ctx, &compute_stream, &ev2) == 0 && ev2 != nullptr,
            "record second event");
    sr_consumer_id_t c_last = 0, c_overflow = 99;
    require(api.collective_wait(api.provider_ctx, &coll_stream_a, ev2, &tok, &c_last) == 0 &&
            c_last == std::numeric_limits<sr_consumer_id_t>::max(),
            "UINT64_MAX consumer ID accepted once");
    require(api.collective_wait(api.provider_ctx, &coll_stream_b, ev2, &tok, &c_overflow) == -3 &&
            c_overflow == 0 && ev2->pending_consumers.size() == 1,
            "exhausted consumer ID fails closed without wrapping to 0");
    require(api.retire_consumer(api.provider_ctx, ev2, c_b) == -1,
            "stale spent consumer ID from event 1 cannot discharge event 2");
    {
        SafeEvent host2(ev2, EventReleaser{&api});
    }
    require(api.retire_event(api.provider_ctx, ev2) == 0, "producer 2 retired");
    require(api.retire_consumer(api.provider_ctx, ev2, c_last) == 0, "UINT64_MAX consumer retired");
    require(state.live_resources == 0, "all resources cleanly drained");

    sr_state_group_v1 gdn_group{1, 10, SR_STATE_RECURRENT_SNAPSHOT, 4, 128, 0};
    sr_state_group_v1 swa_group{2, 10, SR_STATE_TRUNCATABLE_HISTORY, 2, 64, 2048};
    require(gdn_group.producer_id == swa_group.producer_id && swa_group.swa_window == 2048,
            "state group metadata");

    sr_grammar_handle_v1 gram{0x100000ULL, 3, 4, 1024, 0};
    require(gram.current_state_id < gram.max_states && gram.reserved == 0, "grammar handle valid");
}

void test_overflow_and_boundary_controls() {
    constexpr auto kMax64 = std::numeric_limits<std::uint64_t>::max();
    constexpr auto kMax32 = std::numeric_limits<std::uint32_t>::max();

    // 1) Scan overflow refusal: transfer={0, UINT64_MAX}, prefill={100, 1} must fail closed.
    const HybridPath p1{1, 1u, 1u, 1u, std::nullopt};
    const std::array<std::uint64_t, 2> bad_xfer{0, kMax64};
    const std::array<std::uint64_t, 2> pre1{100, 1};
    require(!scan_best_plan(p1, bad_xfer, pre1), "scan refuses u64 addition wrap");

    // 2) SWA window == UINT32_MAX with missing block 1 must NOT wrap and pass.
    const HybridPath p_swa_max{1, 1u, 1u, 0u, kMax32};
    require(!swa_window_ok(p_swa_max, 1), "SWA UINT32_MAX window rejects missing block 1");

    // 3) Bit 32 supported cleanly; depth 33 refused explicitly.
    const HybridPath p32{32, kMax32, kMax32, kMax32, std::nullopt};
    std::array<std::uint64_t, 33> zero33{};
    std::array<std::uint64_t, 33> pre33{};
    for (std::size_t i = 0; i < 33; ++i) pre33[i] = 1000 - i * 10;
    const auto d32 = scan_best_plan(p32, zero33, pre33);
    require(d32 && *d32 == 32, "depth 32 selectable via bit 31");
    const HybridPath p33{33, kMax32, kMax32, kMax32, std::nullopt};
    std::array<std::uint64_t, 34> z34{};
    require(!scan_best_plan(p33, z34, z34), "depth > 32 explicitly refused");

    // 4) Yield guard overflow refusal: (50, 50, 20, UINT64_MAX) must return nullopt (never true).
    require(!yield_guard(50, 50, 20, kMax64), "yield_guard fails closed on u64 overflow");

    // 5) Rollback overflow refusal: kv_len == UINT64_MAX accepting 1 token must fail closed.
    const HybridSeqState max_st{kMax64, kMax64, 0, {0, 0, 0, 0}};
    const std::array<std::uint64_t, 1> one_tok{1};
    require(!commit_accepted_hybrid(max_st, one_tok, 1), "rollback refuses length overflow");

    // 6) Portable exact 128-bit Landlord multiplication at UINT64_MAX boundaries.
    const auto prod_max = mul_u64(kMax64, kMax64);
    require(prod_max.first == kMax64 - 1 && prod_max.second == 1, "mul_u64(MAX, MAX) exact");
    const std::array<LandlordItem, 2> big_items{
        {{1, kMax64, kMax64 - 1}, {2, kMax64, kMax64}}};
    const auto big_pick = pick_min_ratio(big_items);
    require(big_pick && *big_pick == 0, "exact 128-bit Landlord comparison near UINT64_MAX");
}

void test_inverse_index_differential_3456() {
    using namespace sillage::retention;
    auto snapshot = [](unsigned pins) -> std::vector<range> {
        return {{1, 0, 3, (pins & 1u) != 0}, {2, 0, 2, false},
                {3, 0, 3, (pins & 2u) != 0}, {4, 0, 2, false},
                {5, 0, 8, true}, {6, 1, 7, false}};
    };
    std::size_t checked = 0;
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
        std::vector<withdrawal> menu{{1, 4}, {1, 2}, {3, 4}, {6}, {1, 1}, {5}, {99},
                                     {2, 4, 6}, {1, 2, 6}, {3, 4, 6}, {2, 4}, {}};
        if (rev) std::ranges::reverse(menu);
        const auto db = snapshot(pin);
        const std::vector<waiter> q{a, b};
        const std::vector<bytes> d{x, y};
        const auto ref = choose(db, q, d, menu);
        const auto fast = SnapshotInverseIndexSelector::choose_fast(db, q, d, menu);
        require(ref == fast, "snapshot inverse index diverged from KV-03 reference");
        checked++;
    }
    require(checked == 3456, "expected 3456 C++ KV-03 snapshot inverse-index differential cases");
}

void test_hybrid_rollback_and_landlord_controls() {
    const std::array<LandlordItem, 2> bad{{{1, 0, 10}, {2, 5, 10}}};
    require(!pick_min_ratio(bad), "zero-byte Landlord item refused");

    const HybridSeqState base{10, 10, 3, {1, 2, 3, 4}};
    const std::array<std::uint64_t, 3> d1{5, 99, 88};
    const std::array<std::uint64_t, 3> d2{5, 7, 6};
    const auto r1 = commit_accepted_hybrid(base, d1, 1);
    const auto r2 = commit_accepted_hybrid(base, d2, 1);
    require(r1 && r2 && *r1 == *r2, "rejected draft suffix leaves zero visible state");
    require(r1->kv_len == 11 && r1->recurrent_pos == 11 &&
            r1->conv == std::array<std::uint64_t, 4>{5, 1, 2, 3}, "exact coupled advance");
    require(!commit_accepted_hybrid(base, d1, 4), "over-accepted draft refused");

    const auto full_d1 = commit_accepted_hybrid(base, d1, 3);
    require(full_d1 && full_d1->conv != r1->conv, "stale conv ring diverges from accepted rollback");
}

void emit_matrix() {
    const std::array<std::uint64_t, 6> prefill{300, 260, 220, 180, 100, 20};
    for (std::uint32_t fullMask : {0b11111u, 0b11011u, 0b11101u, 0b01111u})
    for (std::uint32_t recMask : {0b11111u, 0b10010u, 0b11000u, 0b00100u})
    for (std::uint32_t swaMask : {0b11111u, 0b11101u})
    for (std::optional<std::uint32_t> swaW :
         std::array<std::optional<std::uint32_t>, 2>{std::nullopt, 2u})
    for (std::uint64_t t5 : {0ull, 35ull, 95ull}) {
        const HybridPath p{5, fullMask, recMask, swaMask, swaW};
        const std::array<std::uint64_t, 6> xfer{0, 0, 0, 0, 0, t5};
        const auto d = scan_best_plan(p, xfer, prefill);
        require(d.has_value(), "matrix scan unexpectedly refused");
        std::cout << "SCAN," << *d << ',' << (xfer[*d] + prefill[*d]) << '\n';
    }

    for (std::uint64_t c1 : {10ull, 30ull, 50ull})
    for (std::uint64_t c2 : {10ull, 30ull, 50ull})
    for (std::uint64_t w : {5ull, 20ull, 40ull})
    for (std::uint64_t arr : {0ull, 5ull, 10ull, 30ull}) {
        const auto ok = yield_guard(c1, c2, w, arr);
        require(ok.has_value(), "matrix yield unexpectedly refused");
        std::cout << "YIELD," << (*ok ? "true" : "false") << '\n';
    }

    for (std::uint64_t c0 : {2ull, 6ull, 20ull})
    for (std::uint64_t c1 : {10ull, 30ull, 100ull})
    for (std::uint64_t c2 : {5ull, 15ull, 50ull}) {
        const std::array<LandlordItem, 3> items{{{1, 2, c0}, {2, 10, c1}, {3, 5, c2}}};
        const auto idx = pick_min_ratio(items);
        if (!idx) std::cout << "LAND,-\n";
        else std::cout << "LAND," << items[*idx].id << '\n';
    }
}

}  // namespace

int main(int argc, char** argv) {
    test_abi_interop_per_consumer_and_alloc_failure();
    test_overflow_and_boundary_controls();
    test_inverse_index_differential_3456();
    test_hybrid_rollback_and_landlord_controls();
    if (argc == 2 && std::string_view(argv[1]) == "--matrix") {
        emit_matrix();
    } else {
        std::cout << "PASS  ABI interop (per-consumer leases, alloc-fail unwind), overflow/bit-32 controls, "
                     "3456 C++ KV-03 inverse-index checks, Landlord and hybrid rollback\n";
    }
    return 0;
}
