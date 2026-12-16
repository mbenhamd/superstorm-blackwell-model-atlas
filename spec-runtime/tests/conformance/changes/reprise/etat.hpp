#pragma once
#include "choix.hpp"

namespace trial {
using Mask = std::uint16_t; // Bit b: the state through positions [0,b) exists.
constexpr int max_boundary = 15;
struct Boundaries {
    // Slots have fixed meanings. Missing entries differ from a present empty mask.
    std::array<std::optional<Mask>, 3> components{}; // KV, group A, group B
    bool same_history_and_scope{};
    bool operator==(const Boundaries&) const = default;
};
[[nodiscard]] std::optional<int> deepest(const Boundaries&, int cap, bool full_input) noexcept;

struct Source {
    Boundaries state;
    std::uint64_t generation{};
    std::array<std::uint32_t, 2> bytes_needed{};
    int costed_depth{};
    Delay delay{};  // Costs for this option at its offered depth, all waits included.
    bool operator==(const Source&) const = default;
};
struct Snapshot {
    int length{}, matched{};
    bool saved_logits{}, full_input{}, cancelled{};
    std::uint64_t request{}, epoch{}, layout{}, cost_version{};
    Delay remaining{};
    std::array<std::uint32_t, 2> bytes_free{};
    Source local{}, peer{};
    bool operator==(const Snapshot&) const = default;
};
struct Offer {
    Path path;
    int depth;
    Snapshot frozen;
    bool operator==(const Offer&) const = default;
};
[[nodiscard]] std::optional<Offer> select(const Snapshot&) noexcept;

// Single owner. A reservation is a value here, not a transferable memory right.
// Check the entire snapshot again just before the simulated issue.
class Gate {
    std::optional<Offer> held_{};
    bool issued_{};
public:
    Gate() = default;
    Gate(const Gate&) = delete;
    Gate& operator=(const Gate&) = delete;
    [[nodiscard]] bool reserve(const Offer&, const Snapshot&) noexcept;
    [[nodiscard]] bool issue(const Snapshot&) noexcept;
};
} // namespace trial
