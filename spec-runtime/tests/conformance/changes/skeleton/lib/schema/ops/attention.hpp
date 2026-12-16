#pragma once
namespace slice {
// Just the fields of the scalar, single-head fixture. No device addresses.
struct ModelSpec {
    int revision;
    int width;
    int causal;
};
} // namespace slice
