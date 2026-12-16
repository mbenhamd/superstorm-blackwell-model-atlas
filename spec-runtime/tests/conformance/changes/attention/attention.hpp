#pragma once
#include <cstddef>
#include <optional>
#include <span>
#include <vector>

// Single host call, one head, one query, causal history [0, position].
// All spans borrow immutable storage until evaluate() returns. No deferred work.
namespace witness {
using Vector = std::vector<double>;
// Bounded numerical fixture. No universal precision bound is claimed.
constexpr std::size_t row_limit = 256, dimension_limit = 128;
constexpr double qk_limit = 1024, value_limit = 64;
struct Range { std::size_t begin, end; };
struct Query {
    std::span<const double> q, keys, values;
    std::size_t rows, depth, width, position, valid_length;
};
using Cuts = std::span<const Range>;
[[nodiscard]] std::optional<Vector> evaluate(Query input, Cuts parts);

// Private link-time seam. Only evaluate may call reduce on checked inputs.
namespace detail {
[[nodiscard]] double score(Query input, std::size_t row);
[[nodiscard]] Vector reduce(Query input, Cuts parts);
}
} // namespace witness
