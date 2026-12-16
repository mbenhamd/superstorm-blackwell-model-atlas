#include "attention.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <random>
#include <string_view>

namespace {
using namespace witness;
unsigned checks = 0;
void require(bool ok, std::string_view name) {
    ++checks;
    if (!ok) {
        std::cerr << "FAIL " << name << '\n';
        std::exit(1);
    }
}

// Independent algorithm on well-formed fixtures. For row i,
// p_i = 1 / sum_j exp(logit_j - logit_i). Never calls a candidate helper.
// A row 600 below another has probability at most exp(-600). With <=256 rows
// and |value| <=64, discarding all such terms costs <5e-257 per coordinate.
// long double may have only double precision on the host.
Vector oracle(Query in) {
    std::vector<long double> scores(in.position + 1);
    for (std::size_t row = 0; row <= in.position; ++row) {
        for (std::size_t k = 0; k < in.depth; ++k)
            scores[row] += static_cast<long double>(in.keys[row * in.depth + k]) * in.q[k];
        scores[row] /= std::sqrt(static_cast<long double>(in.depth));
    }
    std::vector<long double> sum(in.width);
    for (std::size_t row = 0; row < scores.size(); ++row) {
        long double z = 0;
        for (auto s : scores) {
            if (s - scores[row] > 600) { z = std::numeric_limits<long double>::infinity(); break; }
            z += std::exp(s - scores[row]);
        }
        for (std::size_t j = 0; j < in.width; ++j)
            sum[j] += static_cast<long double>(in.values[row * in.width + j]) / z;
    }
    return {sum.begin(), sum.end()};
}
bool close(const std::optional<Vector>& out, const Vector& expected) {
    if (!out || out->size() != expected.size()) return false;
    for (std::size_t i = 0; i < expected.size(); ++i)
        if (!std::isfinite(out->at(i)) || !std::isfinite(expected[i]) ||
            std::abs(out->at(i) - expected[i]) > 2e-11) return false;
    return true;
}
void fixed() {
    const Vector q{1}, k{0, 0, std::log(6.0)}, v{2, 6, 12};
    const Query in{q, k, v, 3, 1, 1, 2, 3};
    const std::array parts{Range{0, 2}, Range{2, 3}};
    const auto got = evaluate(in, parts);
    require(close(got, {10.0}) && close(got, oracle(in)), "weighted example");
    const double wrong = ((v[0] + v[1]) / 2.0 + v[2]) / 2.0;
    require(wrong == 8.0 && !close(got, {wrong}), "mean of means");
    const std::array chunks{Range{0, 1}, Range{1, 2}, Range{2, 3}};
    require(close(evaluate(in, chunks), {10}), "three parts");
    require(!evaluate(in, {}), "no parts");
    require(!evaluate(in, std::array{Range{0, 2}}), "missing suffix");
    require(!evaluate(in, std::array{Range{0, 1}, Range{2, 3}}), "hole");
    require(!evaluate(in, std::array{Range{0, 2}, Range{1, 3}}), "overlap");
    require(!evaluate(in, std::array{Range{2, 3}, Range{0, 2}}), "wrong order");
    require(!evaluate(in, std::array{Range{0, 2}, Range{2, 1}, Range{1, 3}}), "inverted");
    require(!evaluate(in, std::array{Range{0, 3}, Range{0, 3}}), "duplicate");
    require(!evaluate(in, std::array{Range{0, 4}}), "overrun");
    auto bad = in; bad.valid_length = 2;
    require(!evaluate(bad, parts), "masked query");
    bad = in; bad.position = 1;
    require(!evaluate(bad, parts), "future keys");
    require(close(evaluate(bad, std::array{Range{0, 2}}), {4}), "shorter query");
    bad = in; bad.rows = std::numeric_limits<std::size_t>::max() / 2 + 2;
    bad.width = 2; bad.depth = 2;
    const Vector two{1, 2};
    bad.keys = bad.q = bad.values = two;
    require(!evaluate(bad, parts), "overflowed dimensions");
    bad = in; bad.keys = two;
    require(!evaluate(bad, parts), "truncated keys");
    bad = in; bad.valid_length = 0;
    require(!evaluate(bad, parts), "zero length");
    bad = in; bad.depth = 0;
    require(!evaluate(bad, parts), "zero depth");
    Vector poison{2, 6, std::numeric_limits<double>::quiet_NaN()};
    bad = in; bad.values = poison;
    require(!evaluate(bad, parts), "non-finite visible value");
    bad.position = 1;
    require(close(evaluate(bad, std::array{Range{0, 2}}), {4}), "ignore masked row");
    const Vector huge{std::numeric_limits<double>::max()};
    bad = in; bad.q = huge;
    require(!evaluate(bad, parts), "oversized Q");
    const Vector zeros{0, 0, 0}, cancellation{1e16, -1e16, 1};
    bad = in; bad.keys = zeros; bad.values = cancellation;
    require(!evaluate(bad, parts), "unbounded cancellation");
    const Vector tail{0, -700, 0}, giant{0, 1e308, 0};
    bad.keys = tail; bad.values = giant;
    require(!evaluate(bad, parts), "unbounded tail");
    const Vector exact{64, -64, 1};
    bad.keys = zeros; bad.values = exact;
    require(close(evaluate(bad, parts), {1.0 / 3.0}), "finite cancellation at boundary");
    // Two rows with equal and opposite values. The difference of their
    // logits has a closed form, independent of both score() and oracle().
    const Vector cq{1024, 1, 1024}, ck{1024, 5e-11, -1024, 0, 0, 0}, cv{64, -64};
    const Query cancel{cq, ck, cv, 2, 3, 1, 1, 2};
    const double analytic = 64.0 * std::tanh(5e-11 / (2 * std::sqrt(3.0)));
    require(close(evaluate(cancel, std::array{Range{0, 1}, Range{1, 2}}), {analytic}),
            "compensated score");
    const Vector rows(257);
    bad = in; bad.rows = rows.size(); bad.keys = rows; bad.values = rows;
    require(!evaluate(bad, parts), "row domain");
    const Vector gaps{-1000, 1000, -1000};
    bad = in; bad.keys = gaps;
    require(close(evaluate(bad, parts), {6}), "extreme logits");
    std::cout << "weighted," << (*got)[0] << ",naive," << wrong << '\n';
}
void generated() {
    std::mt19937_64 rng(0x51A11A6E);
    // Dyadic inputs make the fixture independent of std::uniform_real_distribution.
    auto sample = [&] { return double(int(rng() % 1025) - 512) / 128; };
    for (std::size_t t = 0; t < 400; ++t) {
        const std::size_t rows = 1 + rng() % 17;
        const std::size_t d = 1 + rng() % 7;
        const std::size_t w = 1 + rng() % 5;
        const std::size_t position = rng() % rows;
        Vector q(d), k(rows * d), v(rows * w);
        for (auto& x : q) x = sample();
        for (auto& x : k) x = sample();
        for (auto& x : v) x = sample();
        if (t % 9 == 0) { q[0] = 1000; k[0] = 1000; }
        const Query in{q, k, v, rows, d, w, position, position + 1};
        const Vector expected = oracle(in);
        for (std::size_t cut = 0; cut <= position + 1; ++cut) {
            const std::array parts{Range{0, cut}, Range{cut, position + 1}};
            require(close(evaluate(in, parts), expected), "partition vs independent oracle");
        }
        std::vector<Range> tiles;
        for (std::size_t i = 0; i <= position; i += 4)
            tiles.push_back({i, std::min(position + 1, i + 4)});
        require(close(evaluate(in, tiles), expected), "four-row tiles and tail");
    }
}
} // namespace
int main() {
    fixed();
    generated();
    std::cout << "checks," << checks << ",queries,400\n";
}
