// Standalone C++23 host examples. No GPU runtime or external dependencies.
// g++ -std=c++23 -O3 -DNDEBUG -D_GLIBCXX_ASSERTIONS memory_contracts.cpp -o contracts
// ./contracts
#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdio>
#include <cstdlib>
#include <expected>
#include <limits>
#include <memory_resource>
#include <new>
#include <optional>
#include <queue>
#include <source_location>
#include <span>
#include <string>
#include <string_view>
#include <type_traits>
#include <utility>
#include <vector>

namespace {
void require(bool ok, std::source_location at = std::source_location::current()) noexcept {
    if (!ok) {
        std::fprintf(stderr, "Check failed at %s line %u\n", at.file_name(), at.line());
        std::abort();
    }
}

// One synchronous resource. Zero is a valid ID. The pool outlives the ticket.
struct Pool {
    int acquired = 0;
    int returned = 0;
    bool busy = false;
    int take() noexcept {
        if (busy) return -1;
        busy = true;
        ++acquired;
        return 0;
    }
    void give_back(int id) noexcept {
        require(busy && id == 0);
        busy = false;
        ++returned;
    }
};

class Ticket {
    Pool* pool_;
    int id_;
public:
    explicit Ticket(Pool& pool) noexcept : pool_(&pool), id_(pool.take()) {}
    Ticket(const Ticket&) = delete;
    Ticket& operator=(const Ticket&) = delete;
    Ticket(Ticket&& rhs) noexcept
        : pool_(rhs.pool_), id_(std::exchange(rhs.id_, -1)) {}
    Ticket& operator=(Ticket&&) = delete;
    bool live() const noexcept { return id_ != -1; }
    ~Ticket() noexcept { if (live()) pool_->give_back(id_); }
};

struct Command {
    Ticket ticket;
    std::array<int, 4> row;
    std::span<const int, 2> tail() const & noexcept {
        return std::span{row}.last<2>();
    }
    std::span<const int, 2> tail() const && = delete;
};

enum class Error { full, refused };
std::expected<Command, Error> prepare(Pool& pool, bool refuse = false) {
    Command c{Ticket{pool}, {1, 2, 3, 4}};
    if (!c.ticket.live()) return std::unexpected(Error::full);
    if (refuse) return std::unexpected(Error::refused);
    return c;
}

template<class T>
concept HasTail = requires(T&& c) { std::forward<T>(c).tail(); };
static_assert(HasTail<Command&> && !HasTail<Command> && !HasTail<const Command>);
static_assert(!std::is_copy_constructible_v<Command>);
static_assert(std::is_nothrow_move_constructible_v<Command>);
static_assert(!std::is_move_assignable_v<Command>);

bool enqueue(std::queue<Command>& q, Command c) {
    if (!c.ticket.live()) return false;
    q.push(std::move(c));
    return true;
}

void check_owner_and_view() {
    Pool pool;
    auto refusal = prepare(pool, true);
    require(!refusal && refusal.error() == Error::refused);
    require(!pool.busy && pool.returned == 1);
    {
        std::queue<Command> queue;
        {
            auto source = prepare(pool);
            require(source && source->ticket.live());
            auto full = prepare(pool);
            require(!full && full.error() == Error::full);
            auto moved = std::move(source);
            require(source.has_value() && !source->ticket.live());
            require(moved && moved->ticket.live());
            require(enqueue(queue, std::move(*moved)));
            require(!enqueue(queue, std::move(*moved)));
            require(queue.size() == 1 && pool.returned == 1);
        }
        Command current = std::move(queue.front());
        queue.pop();
        auto view = current.tail();
        require(view.data() == current.row.data() + 2);
        require(view[0] == 3 && view[1] == 4 && pool.busy);
    }
    require(!pool.busy && pool.acquired == 2 && pool.returned == 2);
    std::puts("PASS  rollback, moved expected, repeated move, queue relocation, exact cleanup");
}

std::optional<std::span<const int>> slice(std::span<const int> input,
                                         std::size_t offset, std::size_t count) {
    if (offset > input.size() || count > input.size() - offset) return std::nullopt;
    return input.subspan(offset, count);
}

void check_bounds_and_arena() {
    const std::array values{1, 2, 3};
    auto end = slice(values, values.size(), 0);
    auto last = slice(values, 2, 1);
    require(end && end->empty() && last && last->front() == 3);
    require(!slice(values, 4, 0) && !slice(values, 2, 2));
    require(!slice(values, 1, std::numeric_limits<std::size_t>::max()));

    alignas(std::max_align_t) std::array<std::byte, 256> storage{};
    std::pmr::monotonic_buffer_resource arena(
        storage.data(), storage.size(), std::pmr::null_memory_resource());
    for (int attempt = 0; attempt < 2; ++attempt) {
        bool exhausted = false;
        {
            std::pmr::vector<int> rows(&arena);
            rows.push_back(42);
            try {
                rows.reserve(4096);
            } catch (const std::bad_alloc&) {
                exhausted = true;
            }
            require(exhausted && rows.size() == 1 && rows.front() == 42);
        }
        arena.release();  // All dependent objects are gone.
    }
    std::puts("PASS  checked ranges, bounded arena refusal and reuse");
}

// X closes new use, G compute, D copy, P peer, H host callback, B replay revocation.
// This is a serial, bounded host model. Each letter denotes one distinct obligation.
int count_early(std::string events, std::string_view wait_for, int expected_orders,
                bool copy_before_compute = false) {
    require(!events.empty() && !wait_for.empty());
    require(wait_for.find_first_not_of(events) == std::string_view::npos);
    std::ranges::sort(events);
    require(std::adjacent_find(events.begin(), events.end()) == events.end());
    int orders = 0;
    int early = 0;
    do {
        if (copy_before_compute && events.find('D') > events.find('G')) continue;
        ++orders;
        // A candidate releases when it has received everything in wait_for.
        // Independently check whether any required signal is still in the suffix.
        for (std::size_t n = 1; n <= events.size(); ++n) {
            const auto seen = std::string_view{events}.substr(0, n);
            if (wait_for.find_first_not_of(seen) == std::string_view::npos) {
                if (n < events.size()) ++early;
                break;
            }
        }
    } while (std::next_permutation(events.begin(), events.end()));
    require(orders == expected_orders);
    std::printf("WAIT  %-6.*s  %d/%d early releases%s\n",
                static_cast<int>(wait_for.size()), wait_for.data(), early, orders,
                copy_before_compute ? " (D precedes G)" : "");
    return early;
}

// One slot and two independent readers. No epoch rollover or concurrent writers.
class Slot {
    unsigned generation_ = 0;
    bool closed_ = false;
    bool active_ = false;
    std::array<bool, 2> pending_{};
    unsigned retired_ = 0;
    void try_retire() noexcept {
        if (active_ && closed_ && !pending_[0] && !pending_[1]) {
            ++retired_;
            active_ = false;
        }
    }
public:
    bool start(unsigned generation) noexcept {
        if (active_ || generation <= generation_) return false;
        generation_ = generation;
        pending_.fill(true);
        closed_ = false;
        active_ = true;
        return true;
    }
    void cancel(unsigned generation) noexcept {
        if (!active_ || generation != generation_) return;
        closed_ = true;
        try_retire();
    }
    void complete(unsigned generation, std::size_t reader) noexcept {
        if (!active_ || generation != generation_ || reader >= pending_.size()) return;
        if (!pending_[reader]) return;
        pending_[reader] = false;
        try_retire();
    }
    unsigned retired() const noexcept { return retired_; }
};

void check_reuse() {
    require(count_early("XGDP", "XG", 24) == 12);
    require(count_early("XGDP", "XGDP", 24) == 0);
    require(count_early("XGDPHB", "XG", 720) == 480);
    require(count_early("XGDPHB", "XGDP", 720) == 240);
    require(count_early("XGDPHB", "XGDPHB", 720) == 0);
    require(count_early("XGDPHB", "XGPHB", 360, true) == 0);

    Slot slot;
    require(slot.start(1));
    slot.cancel(1);
    slot.complete(1, 0);
    slot.complete(1, 0);
    require(slot.retired() == 0 && !slot.start(2));
    slot.complete(1, 1);
    slot.complete(1, 1);
    require(slot.retired() == 1 && slot.start(2));
    slot.cancel(1);                    // obsolete cancellation
    slot.complete(1, 1);               // obsolete reader receipt
    slot.complete(2, 0);
    slot.cancel(2);
    require(slot.retired() == 1 && !slot.start(3));
    slot.complete(2, 1);
    slot.cancel(2);
    require(slot.retired() == 2);
    require(slot.start(3));
    slot.complete(3, 0);
    slot.complete(3, 1);
    require(slot.retired() == 2);      // new uses still permitted
    slot.cancel(3);
    require(slot.retired() == 3);
    std::puts("PASS  cancellation, delayed reader, duplicates and generation reuse");
}
} // namespace

int main() {
    check_owner_and_view();
    check_bounds_and_arena();
    check_reuse();
}
