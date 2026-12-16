#include "attention.hpp"
#include <algorithm>
#include <cmath>
#include <limits>

namespace witness::detail {
namespace {
struct State {
    double peak = -std::numeric_limits<double>::infinity();
    double mass = 0;
    Vector numerator;
    explicit State(std::size_t width) : numerator(width) {}

    void add(double maximum, double weight, std::span<const double> weighted_values) {
        // Both accumulators need the same reference maximum before addition.
        const auto next = std::max(peak, maximum);
        const double a = std::exp(peak - next);
        const double b = std::exp(maximum - next);
        mass = a * mass + b * weight;
        for (std::size_t j = 0; j < numerator.size(); ++j)
            numerator[j] = a * numerator[j] + b * weighted_values[j];
        peak = next;
    }
};
} // namespace

Vector reduce(Query in, Cuts parts) {
    State total(in.width);
    for (auto [first, last] : parts) {
        if (first == last) continue;
        State part(in.width);
        for (auto i = first; i < last; ++i) {
            double logit = score(in, i);
            if (!std::isfinite(logit)) return {};
            part.add(logit, 1.0, in.values.subspan(i * in.width, in.width));
        }
        total.add(part.peak, part.mass, part.numerator);
    }
    for (auto& x : total.numerator) x /= total.mass;
    return total.numerator;
}
} // namespace witness::detail
