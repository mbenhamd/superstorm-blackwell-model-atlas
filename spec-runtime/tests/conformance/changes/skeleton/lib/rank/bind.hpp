#pragma once
#include "lib/schema/work/step.hpp"
#include "lib/schema/layout/execution.hpp"
namespace slice {
[[nodiscard]] std::optional<int> bind(ExecutionPlan expected, int epoch, int pending,
                                      int authorized, StepPlan step) noexcept;
} // namespace slice
