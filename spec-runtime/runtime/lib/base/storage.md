# Arenas, bounds and strided storage

## Bound arenas by lifetime and by bytes

A single arena per scheduling iteration is unsafe if the previous step still reads its rows. Divide allocations by their last possible reader. Place arena ownership in a stable slot. Build each `StepPlan` only after reserving that slot and its completion record.

| Lifetime | Storage and release rule |
| --- | --- |
| Model revision | Immutable descriptors and weight metadata live through every plan, graph and read lease referencing that revision. |
| Planning attempt | Private scratch for sorting and estimates. Release after producing an independent accepted plan or rolling back a refusal. |
| Outstanding submission | A slot owns row arrays, bindings, staging and receipt storage. Retire only once device and host consumers have relinquished access. |

### Why a fixed initial buffer is insufficient

A monotonic PMR resource can request additional blocks from its upstream resource. Individual deallocations have no effect. Use a fixed initial region and `null_memory_resource()` upstream for a hard cap. Exhaustion then throws `bad_alloc`. Catch it before contacting any rank and convert it to a clean refusal. If remote preparation has begun, invoke the group abort protocol. Reserve recovery metadata outside this budget. [C17](https://timsong-cpp.github.io/cppwp/n4950/mem.res)

Suppose a vector of 64-byte rows allocates capacities 64, 128 and 256 in succession. This illustrative trace consumes 28 KiB of arena storage before alignment, compared with 16 KiB for the final payload. A 20 KiB arena fails during growth. Pre-size fixed arrays or reserve the upper bound once and measure actual allocations. Growth factors and exact capacity remain implementation choices.

### Two checks that catch silent escapes

Copy construction of an allocator-aware PMR container can select the default resource through the polymorphic allocator's copy-selection rule. Require explicit destination resources and audit nested strings and child containers. In a dedicated test process, instrument the default resource and fail on unexpected allocations. [C17](https://timsong-cpp.github.io/cppwp/n4950/mem.res)

Destroy dependent containers before releasing the arena. Advance to a fresh generation before reissue. Drain and replace the epoch before wrap. Clearing a vector leaves the vector itself alive with storage obligations. A late callback carrying the previous generation must fail lookup before it can touch those bytes.

## Validate a view before constructing it

A tensor descriptor from an artifact or provider is still untrusted metadata. Require typed units for byte offsets, element strides, extents and storage size. A single validated conversion creates the host view. An opaque device address must never acquire a host-dereferenceable accessor.

### Reachability is only the first test

For a nonempty ordinary tensor with positive strides in elements, calculate the following in checked unsigned arithmetic. Reject negative inputs before conversion, check each product and sum before forming it, and verify representability in the eventual index type.

```text
last      = sum((extent[i] - 1) * stride[i])
elements  = last + 1
bytes     = elements * element_size
accept range if offset <= storage and bytes <= storage - offset
```

A scalar has one element. Handle any zero extent as an empty operation before subtraction or pointer formation. For packed four-bit storage specify packing axis, nibble offset and row padding separately. Two logical writes into opposite nibbles can race on the same physical byte.

| Example with FP16 | What the validator concludes |
| --- | --- |
| Shape (3, 5), strides (8, 1) | Last index 20. Require 42 bytes despite only 30 logical bytes. At offset 24 in 64 bytes, reject. |
| Shape (3, 5), strides (4, 1) | The footprint fits 26 bytes, but (0, 4) and (1, 0) alias. Reject the ordinary writable mapping. |

### The library constructor has preconditions

For C++23 `layout_stride`, verify positive strides, representable span size and an ordering of axes in which each next stride is at least the previous stride times its extent. A conservative validator can sort by stride, placing singleton axes first on ties, then check every adjacent pair. Do this before constructing the mapping. [C08](https://timsong-cpp.github.io/cppwp/n4950/containers)

Represent broadcast reads separately. Prove non-overlap across simultaneously writable views as well. If a disjointness proof is unavailable, choose a specified in-place kernel, stage a copy or reject. Only a verified fast path may promise non-aliasing to the optimizer.
