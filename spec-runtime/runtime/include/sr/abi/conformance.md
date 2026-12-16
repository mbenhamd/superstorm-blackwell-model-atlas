[Home](../../../../README.md) · [Provider contract](provider.md) · [Issue protocol](../../../lib/replica/issue-protocol.md) · [C++ audit](../../../engineering/cpp/slab-ownership.md)

# Would the proposed C interface survive a provider swap?

Use fixed-width status codes. C and C++ sources can agree on the enumerators while compiler options change the byte width at the boundary. [GCC documents the binary incompatibility](https://gcc.gnu.org/onlinedocs/gcc/Code-Gen-Options.html) and leaves [bit-field layout](https://gcc.gnu.org/onlinedocs/gcc/Structures-unions-enumerations-and-bit-fields-implementation.html) to the target ABI. A width mismatch alone does not predict which calls will visibly fail.

| Failure to force | Replacement contract |
| --- | --- |
| A compiler recognizes `counted_by` but rejects or ignores this function-pointer parameter spelling. [Clang 20.1](https://releases.llvm.org/20.1.0/tools/clang/docs/AttributeReference.html#counted-by) documents the C flexible array case. [Current Clang](https://clang.llvm.org/docs/AttributeReference.html#counted-by) describes additional pointer uses and enforcement conditions. | Compile the exact typedef in both languages and treat ignored annotations as failed probes. Keep checks for count units, nullability, overflow, backing extent and lifetime even on an annotated path. |
| A host with one layout consumes capabilities built with another. An unterminated architecture string is treated as a C string. | Use fixed-width status and format codes, explicit mask bits, bounded string lengths and defined unknown-value handling. Qualify pointer width, calling convention, alignment and offsets per target. |
| A 65,536-token window narrows to zero in a 16-bit field. Two layouts can supply identical shape and format fields with different strides and scale axes. | Check before narrowing. Bind a versioned operation to the [tensor schema](../../../lib/schema/tensor-view.md), typed effects, numerical contract and validated buffer ranges. Freeze static fields in the plan. Bind only step-specific data at issue. |
| An old provider supplies a short nested table. The host sees version 1 and reads a new slot beyond it. | Specify the entry symbol as a function with one exact prototype. Check the exact v1 offer size, required features and the size of **each** extension table. Validate each field before reading it. Keep tables alive through the last callback. |

Record the header digest, target triple, compiler, flags and size, alignment and member offsets for both ends. Test an older provider with a newer host and the reverse. The negative control must fail before invoking an optional entry. A process-local table is never a rank message.

## The smallest portability test is one operation

Disable VMM and graph capture, then attempt one compiled region with a host input and host output. A provider offering only virtual addresses, streams and compilation would lack an ordinary buffer, copy, teardown or completion path. [AWS Neuron's C API](https://awsdocs-neuron.readthedocs-hosted.com/en/v2.34.0/neuron-runtime/api/nrt.html) is a useful counterexample. It exposes tensor allocation and executes a model with tensor sets. A claim of Neuron support would require a tested lowering and resource lifecycle.

Require this sequence for the common provider contract.

1. Enumerate a device and its memory spaces. Query support for one semantic region, shape range, layout and numerical policy. Return a refusal or a plan with persistent and temporary byte bounds, placement and transfer requirements.
2. Allocate or import opaque buffers. Bind each by owner, generation, offset, length and access rights. Resolve addresses inside the provider. Permit a synchronous copy and a synchronous completion as legal implementations.
3. Reserve the flight and result storage before issuing work. Distinguish a proven refusal, accepted work and uncertain submission. Retain all borrowed inputs through the last relevant transfer or execution. Return output readiness and physical retirement separately, even if they coincide.
4. Release the plan, buffers and provider only after all borrowed references retire. Report a teardown failure through the supervisor. A missing required operation rejects the plan during qualification.

Allow a backend to compile several semantic operations together. Compare a fused implementation with a reference decomposition using the same state transitions, outputs, scratch budget and exposed latency. A fixed callback for each named model fusion would require changing the ABI for a new combination of existing operations.

## Keep hardware extensions independently testable

**Mappings.** Query the minimum for the allocation properties. Both [CUDA](https://docs.nvidia.com/cuda/cuda-driver-api/cuda_driver_api/group__CUDA__VA.html) and [HIP](https://rocm.docs.amd.com/projects/HIP/en/latest/doxygen/html/group___virtual.html) expose granularity and access operations. Treat 2 MiB as a candidate size. On CUDA a successful map still needs access permission. If the combined call fails after mapping and before setting access, return a recoverable mapping record or prove cleanup. Charge the allocation through unresolved aliases. A single peer mask cannot encode different rights on each device.

**Events.** Record event E after a long copy on stream A, record E again after a short kernel on B, then query E. [CUDA's event rules](https://docs.nvidia.com/cuda/cuda-runtime-api/group__CUDART__EVENT.html) allow the second record to replace the first. A previously enqueued wait retains its captured dependency. A later successful query can leave A outstanding. Bind one immutable completion generation per use and retain the underlying evidence until consumed. Join independent readers before reusing storage.

**Graphs.** [CUDA separates definition, instantiation and execution](https://docs.nvidia.com/cuda/cuda-programming-guide/04-special-topics/cuda-graphs.html). Give a captured graph and executable distinct identities or hide both inside one immutable prepared plan. Hold existing executable bindings until the last replay retires. If an update fails, prove that a new qualified execution path fits before launch. A new graph cannot resolve an uncertain old launch.
