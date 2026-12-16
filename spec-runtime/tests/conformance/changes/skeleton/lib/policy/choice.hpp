#pragma once
#include "lib/schema/work/step.hpp"
namespace slice {
[[nodiscard]] std::optional<Offer> choose(const Offers& possible) noexcept;
} // namespace slice
