#include "lib/rank/bind.hpp"
namespace slice {
// A minimal shape/identity check for a synchronous host call only. The test
// driver supplies the expected identity independently of the proposed step.
std::optional<int> bind(ExecutionPlan expected, int epoch, int pending, int authorized,
                        StepPlan s) noexcept {
    if (!expected.valid() || epoch <= 0 || pending < 0 || expected.key != s.key ||
        epoch != s.epoch || pending != s.pending || authorized != s.chunk ||
        !legal_count(s.chunk, pending, expected.capacity)) return {};
    return s.chunk;
}
} // namespace slice
