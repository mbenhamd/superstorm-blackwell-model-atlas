#pragma once
#include "lib/schema/ops/attention.hpp"
#include "lib/schema/layout/execution.hpp"
#include <optional>
namespace slice {
[[nodiscard]] std::optional<ExecutionPlan> prepare(ModelSpec model, int cap) noexcept;
} // namespace slice
