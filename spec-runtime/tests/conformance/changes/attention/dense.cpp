#include "attention.hpp"
#include <algorithm>
#include <cmath>

namespace witness::detail {
// Reference path stores every visible logit. Valid partition hints are immaterial.
Vector reduce(Query in, Cuts) {
    Vector logits(in.position + 1);
    for (std::size_t i = 0; i < logits.size(); ++i) {
        logits[i] = score(in, i);
        if (!std::isfinite(logits[i])) return {};
    }
    const auto peak = *std::max_element(logits.begin(), logits.end());
    Vector numerator(in.width);
    double denominator = 0.0;
    for (std::size_t i = 0; i < logits.size(); ++i) {
        const double weight = std::exp(logits[i] - peak);
        denominator += weight;
        for (std::size_t j = 0; j < in.width; ++j)
            numerator[j] += weight * in.values[i * in.width + j];
    }
    for (auto& x : numerator) x /= denominator;
    return numerator;
}
} // namespace witness::detail
