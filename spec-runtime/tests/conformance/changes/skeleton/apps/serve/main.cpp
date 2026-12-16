#include "lib/schema/layout/trace.hpp"
#include "lib/replica/owner.hpp"
#include <iostream>

// Trace command only. No HTTP, network, GPU allocation or actual submission.
int main(int argc, char** argv) {
    const auto input = slice::read_fields<11>(argc, argv);
    if (!input) return 2;
    const auto [key, cap, epoch, pending, due, guard, d, a, b, c, tail] = *input;
    const auto step = slice::propose({key, cap}, {epoch, pending, due, guard, {d,a,b,c,tail}});
    if (!step) return 3;
    std::cout << step->key << ' ' << step->epoch << ' ' << step->pending << ' ' << step->chunk << '\n';
}
