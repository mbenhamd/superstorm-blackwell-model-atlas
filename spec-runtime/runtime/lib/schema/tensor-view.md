# Tensor views and the byte-range proof

A tensor view describes a mapping. The allocation owner proves the mapping fits live storage. Require device, generation, accessible byte extent, byte offset, element format, signed strides with explicit units, alignment, logical axes and mutability. Reject missing extent information unless a trusted import contract supplies it.

## A checked address calculation

For a nonempty ordinary byte-addressable view, let dᵢ be an extent and sᵢ its signed byte stride. Compute tᵢ = (dᵢ − 1) × sᵢ in checked wide arithmetic. The reachable interval starts at offset + sum(min(0,tᵢ)) and ends just before offset + sum(max(0,tᵢ)) + element_bytes. Prove 0 ≤ start ≤ end ≤ allocation_bytes before forming any address. Treat a zero dimension as an empty view without evaluating dᵢ − 1.

A 3 × 4 BF16 view at byte offset 16 with strides (−8, 2) touches [0,24). Its logical first element is not its lowest address. A size-only test beginning at 16 would reject a legal 24-byte allocation. Conversely a 2 × 4 view with strides (0, 2) fits eight bytes but two writers would alias every element.

## Enforce separate obligations

The general interchange descriptor accepts signed byte strides. For a standard C++ strided mapping require positive integral element strides, checked divisibility and representability, plus the library’s stride ordering rule. Otherwise stage a copy, use an independently validated accessor or reject. [C08](https://timsong-cpp.github.io/cppwp/n4950/containers)

Bounds do not prove disjointness. Restrict hot writable paths to recognized injective layouts or require a verified mapping. Broadcast and overlapping inputs are read-only unless an operation defines the reduction. Check the effective base and every leading stride against the selected vector instruction.

Packed FP4 needs a bit origin, nibble order, padding and group-scale mapping. Adjacent logical elements can share a physical byte. Partition output by storage unit or give one writer responsibility for both nibbles. Treat scale storage as an independently checked view.

DLPack transports dtype, shape, device, strides and offset, with versioned flags and deleters. Obtain allocation extent and completion ownership separately. Honor producer stream synchronization, keep the exported owner alive and release exactly once. A standard view or interchange representation cannot establish these properties by itself. [A04](https://github.com/dmlc/dlpack/blob/6eca9e643fcf7e870b7a1c99ee7fb166c5c2c459/include/dlpack/dlpack.h) [A05](https://dmlc.github.io/dlpack/latest/python_spec.html)
