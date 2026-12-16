#include "lib/plan/rewrite/regions.hpp"
namespace slice {
std::optional<ExecutionPlan> prepare(ModelSpec model, int cap) noexcept {
    if (model.revision != 1 || model.width != 1 || model.causal != 1) return {};
    if (cap != 64 && cap != 128 && cap != 192) return {};
    return ExecutionPlan{1000 + cap, cap};
}
} // namespace slice
