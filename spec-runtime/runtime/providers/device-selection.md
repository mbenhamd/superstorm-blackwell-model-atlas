# Select and qualify the device path

## Prove which device code actually ran

Treat compatibility as four independent questions. Can the compiler emit this path? Can the loader select it? Does the library admit this operation with these bindings? Did that kernel actually execute and produce acceptable results? Store the answers separately. A device name answers none of them.

### An SM103 trap with a successful exit

B300 has compute capability 10.3. NVIDIA distinguishes family-specific and exact architecture targets. A path using the 10.0 family feature set can cover 10.3, while an architecture-specific 10.0 image alone cannot. For example, on B300 the dense FP4 K=96 instruction form in the PTX shape table requires the architecture-specific `sm_103a` target. A family path can choose a supported alternative. [K01](https://developer.nvidia.com/cuda/gpus) [K02](https://developer.nvidia.com/blog/nvidia-blackwell-and-nvidia-cuda-12-9-introduce-family-specific-architecture-features/) [K03](https://docs.nvidia.com/cuda/parallel-thread-execution/index.html)

Three different K values coexist. A projection may contract over 4,096 channels, CUTLASS example 89 uses 768-wide reduction tiles, and an individual matrix instruction can reduce 96 values. Prove the final tile's handling separately. A candidate that rounds 4,096 up to six complete 768-wide tiles does 12.5% extra reduction work. This is a hypothetical cost of padding.

The example's main function can even return zero on unsupported hardware or an old toolkit. Require a nonzero invocation count, selected binary and symbol, checked device completion, and comparison against a known answer. [K04](https://github.com/NVIDIA/cutlass/blob/main/examples/89_sm103_fp4_ultra_gemm/89_sm103_fp4_ultra_gemm.cu)

### The AMD image needs its own evidence

MI355X targets `gfx950` with 64-lane waves. Record the compiler target ID and code object metadata. For applicable targets LLVM distinguishes optional, enabled and disabled XNACK and SRAM ECC modes. Check process compatibility for explicitly constrained objects. [K05](https://rocm.docs.amd.com/en/latest/reference/gpu-specs.html) [K06](https://llvm.org/docs/AMDGPUUsage.html)

**Proposed promotion test.** Inspect the final image including linked libraries in the delivery environment. With network access unavailable and caches empty, exercise each advertised phase and distinguish prebuilt from runtime-compiled kernels. Remove one specialization from a test image. Its replacement must be independently qualified and visible in the plan, or startup must name the missing capability.

## A third accelerator must change the plan

A credible portability test adds a provider with **no unified address space, no graph replay and only blocking transfers**. It supports the required arithmetic and one layout. Ask what would break if every device pointer became an opaque integer. No physical target or performance is claimed in this thought experiment.

| Concern | Portable requirement | Target freedom |
| --- | --- | --- |
| Memory | Declare memory spaces, accessible devices, alignment, permitted transfers, generations and storage units. | Local arena, opaque buffers or explicit staging. A host pointer is never assumed. [A13](https://openxla.org/xla/pjrt/cpp_api_overview) |
| Scheduling | Expose accepted operations, phase, layout and shape ranges, transient peak and dependencies. | One eager region, several compiled subgraphs or target-specific fused kernels. |
| Completion | Accepted work produces a terminal record and final-use proof, possibly at the same instant. | A synchronous implementation may return already-complete evidence. It must still release credits once. |
| Numerics | Report input interpretation, accumulator, mask, scale and permitted error class. | Select native math or an explicitly qualified alternate. Unavailable precision removes a capability. |
| Distribution | Prove local collective ordering and supported topology separately. | A single-rank provider can reject all distributed plans. The fleet cannot advertise the missing mode. |

The decisive case is a legal model with one unavailable region. For a contiguous path, evaluate candidate implementations per region and compatible boundary layouts. Sum compute, conversion and exposed transfer costs under each peak memory budget. Keep nondominated cost and live-memory alternatives only within equivalent outgoing layout, device, memory-space and lifetime states. Charge overlapping source, destination and conversion scratch at peak. A locally cheaper kernel may need two expensive transposes.

For branches and cross-stream lifetimes, simple linear dynamic programming is insufficient. Constrain the candidate set, include implicit copies and workspace edges, validate peak live sets and compare predicted completion with measured timelines. Do not silently partition a single layer onto the CPU.

**Review trigger.** If the common code needs vendor conditionals for stream IDs, warp width or native pointer arithmetic, move that knowledge into the capability or plan contract. A new mathematical operation, in contrast, deserves an explicit schema version.
