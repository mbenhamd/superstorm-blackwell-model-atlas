#pragma once
#include "lib/schema/work/step.hpp"
#include "lib/schema/layout/execution.hpp"
namespace slice {
[[nodiscard]] std::optional<StepPlan> propose(ExecutionPlan plan, Request request) noexcept;
} // namespace slice
