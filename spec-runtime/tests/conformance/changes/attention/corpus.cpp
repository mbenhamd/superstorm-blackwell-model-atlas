#include "attention.hpp"
#include <array>
#include <iomanip>
#include <iostream>
#include <string>

// Consume bounded, generated data from comparer.py. An input row is one
// query/head. Keys are scalar natural logarithms, q=1 and depth=1.
int main() {
    using namespace witness;
    std::size_t count{};
    if (!(std::cin >> count) || count == 0 || count > 10000) return 1;
    const Vector q{1};
    std::cout << std::setprecision(17);
    for (std::size_t row = 0; row < count; ++row) {
        std::size_t n{}, split{}, width{};
        if (!(std::cin >> n >> split >> width) || !n || n > row_limit ||
            split > n || !width || width > dimension_limit) return 1;
        Vector k(n), v(n * width);
        for (auto& x : k) if (!(std::cin >> x)) return 1;
        for (auto& x : v) if (!(std::cin >> x)) return 1;
        const Query input{q, k, v, n, 1, width, n - 1, n};
        const auto out = evaluate(input, std::array{Range{0, split}, Range{split, n}});
        if (!out) return 2;
        for (double y : *out) std::cout << y << ' ';
        std::cout << '\n';
    }
    std::string extra;
    return (std::cin >> extra) ? 3 : 0;
}
