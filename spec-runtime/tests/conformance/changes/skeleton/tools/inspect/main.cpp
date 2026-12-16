#include "lib/schema/layout/trace.hpp"
#include "lib/plan/rewrite/regions.hpp"
#include <iostream>

int main(int argc, char** argv) {
    auto input = slice::read_fields<4>(argc, argv);
    if (!input) return 2;
    const auto [revision, width, causal, cap] = *input;
    const auto plan = slice::prepare({revision, width, causal}, cap);
    if (!plan) return 3;
    std::cout << plan->key << ' ' << plan->capacity << '\n';
}
