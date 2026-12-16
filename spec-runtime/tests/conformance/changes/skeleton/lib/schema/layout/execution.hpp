#pragma once
namespace slice {
// Only three plans exist in this probe. A key is a table index, not a seal.
struct ExecutionPlan {
    int key;
    int capacity;
    [[nodiscard]] constexpr bool valid() const noexcept {
        return (capacity == 64 || capacity == 128 || capacity == 192)
            && key == 1000 + capacity;
    }
};
} // namespace slice
