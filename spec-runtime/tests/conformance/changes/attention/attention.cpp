#include "attention.hpp"
#include <algorithm>
#include <cmath>

namespace witness {
namespace {
bool fit(std::size_t actual, std::size_t rows, std::size_t columns) {
    return columns && actual % columns == 0 && actual / columns == rows;
}
bool bounded(std::span<const double> values, double limit) {
    return std::all_of(values.begin(), values.end(), [limit](double n) {
        return std::isfinite(n) && std::abs(n) <= limit;
    });
}
} // namespace

std::optional<Vector> evaluate(Query in, Cuts parts) {
    // Division before multiplication. A wrapped product cannot validate a short view.
    if (!fit(in.keys.size(), in.rows, in.depth) || !fit(in.values.size(), in.rows, in.width) ||
        in.q.size() != in.depth || in.position >= in.valid_length || in.valid_length > in.rows ||
        parts.empty() || in.rows > row_limit || in.depth > dimension_limit ||
        in.width > dimension_limit) return std::nullopt;
    const auto visible = in.position + 1;
    std::size_t cursor = 0;
    for (auto [start, stop] : parts) {
        if (start != cursor || stop < start || stop > visible) return std::nullopt;
        cursor = stop;
    }
    if (cursor != visible || !bounded(in.q, qk_limit) ||
        !bounded(in.keys.first(visible * in.depth), qk_limit) ||
        !bounded(in.values.first(visible * in.width), value_limit)) return std::nullopt;
    auto answer = detail::reduce(in, parts);
    if (answer.size() != in.width || !bounded(answer, value_limit + 2e-11)) return std::nullopt;
    return answer;
}

double detail::score(Query in, std::size_t row) {
    // Compensate both the rounded products and their sum. For example,
    // accumulating 2^20, 5e-11, -2^20 naively loses the entire middle term.
    double acc = 0.0, residual = 0.0;
    for (std::size_t k = 0; k < in.depth; ++k) {
        const double q = in.q[k], key = in.keys[row * in.depth + k];
        const double product = q * key;
        const double next = acc + product;
        residual += std::abs(acc) >= std::abs(product)
            ? (acc - next) + product : (product - next) + acc;
        residual += std::fma(q, key, -product);
        acc = next;
    }
    return (acc + residual) / std::sqrt(static_cast<double>(in.depth));
}
} // namespace witness
