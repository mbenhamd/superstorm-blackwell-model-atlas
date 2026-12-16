#include "lib/schema/layout/trace.hpp"
#include "lib/rank/bind.hpp"
#include "attention.hpp"
#include <array>
#include <cmath>
#include <iomanip>
#include <iostream>

namespace {
using namespace witness;
std::optional<double> last(const Vector& keys, const Vector& values, std::size_t n) {
    if (n == 0 || n > keys.size() || n > values.size()) return {};
    const std::array<double, 1> q{1.0};
    const std::size_t cut = n > 1 ? n - 1 : 0;
    const std::array<Range, 2> parts{{{0, cut}, {cut, n}}};
    const auto y = evaluate({q, keys, values, keys.size(), 1, 1, n - 1, n}, parts);
    if (!y || y->size() != 1) return {};
    return y->front();
}
} // namespace

int main(int argc, char** argv) {
    const auto fields = slice::read_fields<9>(argc, argv);
    if (!fields) return 2;
    const auto [key, capacity, epoch, pending, authorized, skey, sepoch, spending, chunk] = *fields;
    const auto n = slice::bind({key, capacity}, epoch, pending, authorized,
                               {skey, sepoch, spending, chunk});
    if (!n) return 3;

    // Independent sequences. A is decoding one position, B prefills a prefix.
    const auto decode = last({0, 0, std::log(6.0)}, {2, 6, 12}, 3);
    if (!decode) return 4;
    const auto rows = static_cast<std::size_t>(*n);
    Vector keys(rows, 0.0), values(rows);
    for (std::size_t j = 0; j < rows; ++j)
        values[j] = static_cast<double>(j % 7) - 3.0;
    // Nothing is published until all checked synchronous calls have succeeded.
    Vector outputs;
    outputs.reserve(rows);
    for (std::size_t i = 1; i <= rows; ++i) {
        const auto y = last(keys, values, i);
        if (!y) return 4;
        outputs.push_back(*y);
    }
    std::cout << std::setprecision(17) << *decode;
    for (double x : outputs) std::cout << ' ' << x;
    std::cout << '\n';
}
