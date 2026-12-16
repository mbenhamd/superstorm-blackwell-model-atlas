// C++23, single-threaded host model of one already-issued handoff.
// X closes both grants. All consumers, including H, were authorized earlier.
#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdio>
#include <cstdlib>
#include <source_location>
#include <string_view>

namespace {
void require(bool ok, std::source_location at = std::source_location::current()) {
    if (!ok) {
        std::fprintf(stderr, "Transfer check failed at %s line %u\n", at.file_name(), at.line());
        std::abort();
    }
}

enum class Path { copy, alias };
struct Key {
    unsigned epoch, issue, source_generation, output_generation;
    bool operator==(const Key&) const = default;
};
struct Event { Key key; char kind; };
enum class Status { applied, stale, duplicate, malformed };

constexpr unsigned flag(char c) {
    switch (c) {
        case 'X': return 1U;
        case 'W': return 2U;
        case 'D': return 4U;
        case 'P': return 8U;
        case 'H': return 16U;
        case 'R': return 32U;
        default: return 0U;
    }
}
// The only owner of both claims. Keep the issue key until both retire.
// A source slot can acquire a different generation before that happens.
class Handoff {
    const Key key_;
    const Path path_;
    unsigned seen_ = 0;
    unsigned src_returns_ = 0, out_returns_ = 0;
    bool has(char c) const { return (seen_ & flag(c)) != 0; }
public:
    explicit Handoff(Key key, Path path) : key_(key), path_(path) {}
    Handoff(const Handoff&) = delete;
    Handoff& operator=(const Handoff&) = delete;
    Status observe(Event event) {
        if (event.key != key_) return Status::stale;
        const auto c = event.kind;
        if (!flag(c)) return Status::malformed;
        if (has(c)) return Status::duplicate;
        if (((c == 'P' || c == 'D') && !has('W')) ||
             (c == 'H' && !has('D'))) return Status::malformed;
        seen_ |= flag(c);
        if (!src_returns_ && has('X') && has('P') && has('D') && has('R') &&
            (path_ == Path::copy || has('H'))) ++src_returns_;
        if (path_ == Path::copy && !out_returns_ && has('X') && has('H')) ++out_returns_;
        return Status::applied;
    }
    unsigned source_returns() const { return src_returns_; }
    unsigned output_returns() const { return out_returns_; }
};

constexpr Key key{7, 35, 10, 4};
constexpr std::array<Key, 4> changed{{{6,35,10,4}, {7,34,10,4}, {7,35,11,4}, {7,35,10,5}}};
bool complete(std::string_view prefix, std::string_view required) {
    return required.find_first_not_of(prefix) == std::string_view::npos;
}
void run_order(std::string_view order, Path path) {
    Handoff flight(key, path);
    require(flight.observe({key, '?'}) == Status::malformed);
    for (char c : {'P', 'D', 'H'}) require(flight.observe({key, c}) == Status::malformed);
    for (std::size_t n = 0; n < order.size(); ++n) {
        const auto c = order[n];
        for (auto k : changed) require(flight.observe({k,c}) == Status::stale);
        require(flight.observe({key,c}) == Status::applied);
        require(flight.observe({key,c}) == Status::duplicate);
        const auto prefix = order.substr(0, n+1);
        // Oracle explicitly requires the transitive predecessors too.
        require(flight.source_returns() ==
                (complete(prefix, path == Path::copy ? "XWDPR" : "XWDPHR") ? 1U : 0U));
        require(flight.output_returns() ==
                ((path == Path::copy && complete(prefix,"XWDH")) ? 1U : 0U));
    }
}
void recycled_source() {
    Handoff old(key, Path::copy);
    constexpr auto fresh_key = changed[2];
    for (char c : std::string_view("WDPRX")) require(old.observe({key,c}) == Status::applied);
    require(old.source_returns() == 1 && old.output_returns() == 0);
    // New issue cannot consume an old receipt. The old ledger must survive.
    constexpr Key next{7,36,fresh_key.source_generation,7};
    Handoff fresh(next, Path::alias);
    for (char c : std::string_view("XWDPR")) require(fresh.observe({next,c}) == Status::applied);
    require(fresh.observe({key,'H'}) == Status::stale);
    require(old.observe({key,'H'}) == Status::applied);
    require(old.output_returns() == 1 && fresh.source_returns() == 0);
    require(fresh.observe({next,'H'}) == Status::applied);
    require(fresh.source_returns() == 1 && fresh.output_returns() == 0);
}
} // namespace

int main() {
    std::array<char,6> storage{'D','H','P','R','W','X'};
    unsigned orders = 0, early_alias = 0, early_cancel = 0, earlier_output = 0;
    do {
        const std::string_view s(storage.data(), storage.size());
        if (s.find('W') > s.find('D') || s.find('D') > s.find('H') ||
            s.find('W') > s.find('P')) continue;
        ++orders;
        run_order(s, Path::copy);
        run_order(s, Path::alias);
        const auto before_final = s.substr(0,5);
        if (complete(before_final, "XWDPR")) ++early_alias;
        if (complete(before_final, "XWDH")) ++earlier_output;
        if (complete(before_final, "X")) ++early_cancel;
    } while (std::next_permutation(storage.begin(), storage.end()));
    recycled_source();
    require(orders == 90 && early_alias == 40 && earlier_output == 35 && early_cancel == 75);
    std::printf("PASS transfer orders=%u alias_wrong=%u cancel_wrong=%u copy_out_first=%u\n",
                orders, early_alias, early_cancel, earlier_output);
}
