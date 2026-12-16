# An ABI narrow enough to change

The [sample interface review](conformance.md) exercises the proposed header against these boundaries.

Use the C boundary when a provider ships independently or is built with a different host toolchain. Prefer ordinary typed C++ calls inside one build. The provider API is a coarse plan and submission surface. A provider’s local zero-work refusal after group authorization is a group recovery event. Avoid a virtual call per elementary operation and the assumption that virtual dispatch is always expensive.

## Specify compatibility and responsibility

Use the [v1 binary contract](../../../providers/binary-contract.md) as the sole wire-layout authority inside the Linux x86-64 rank. The bootstrap returns a pointer to a complete immutable 48-byte offer. Reject any other advertised size, wrong major, nonzero reserved field or missing required feature. Negotiate extensions by separate typed identifiers and exact versioned sizes. Do not read an optional tail. For background on sized records and host-buffer lifetimes see [PJRT](https://github.com/openxla/xla/blob/da66c3583ae650201ff559bc2cc40e2a94fc54f0/xla/pjrt/c/pjrt_c_api.h).

| Boundary | Invariant |
| --- | --- |
| ABI request | Fixed-width fields, explicit alignment and nullability, count units and permitted aliases. No exceptions or standard library types across it. Document architecture and calling convention. |
| Synchronous query | Caller-supplied metadata borrows expire on return unless transferred or explicitly leased. The [provider-owned offer and extension tables](../../../providers/binary-contract.md) remain valid through the agreed library lifetime. |
| Submission | Tag each buffer as copied during call, borrowed through transfer, or retained through completion. Return a unique flight token and report partial acceptance separately. |
| Error | Stable numeric domain, code, recovery scope and bounded optional detail. Allocate and destroy through the same provider. A failed operation cannot return borrowed stack text. |
| Unload | Stop admissions, join outstanding device and callback work, destroy child handles and only then release the library. Replace a process if safe teardown is uncertain. |

## IPC needs a different representation

Across rank processes, transmit a versioned message with explicit length, byte order, epoch, sequence, plan identity and offsets into registered regions. Validate offset and extent using subtraction before dereferencing. No live pointer, C++ object representation, uninitialized padding or plugin function table crosses the channel.

**Compatibility test.** Pair old host and new provider, then reverse them. Exercise a short offer and an absent optional extension, unknown required features, callback after drain and errors after a partially issued transfer. Refuse an incompatible pair before allocating model memory.

## Interop handles between compute providers and collective adapters

In [the module manifest](../../../../architecture/modules.csv), `sr_cuda` and `sr_nccl` (and likewise `sr_hip` and `sr_rccl`) each depend only on `sr_abi`, never on each other or on host C++ STL types. To let a compute provider and a collective adapter share execution queues, synchronization and registered buffers without leaking `<cuda_runtime.h>` or `<hip/hip_runtime.h>` into `sr_rank` ([audit](../../../../research/frontier/deep-research-2026.md)):

- **Opaque C handles with provider-owned deleters.** Represent streams (`ProviderStream_t`) and single-use events (`ProviderEvent_t`) as opaque C pointers managed on the C++23 host side by `std::unique_ptr` with a custom deleter bound to the provider's function table. Never pass `std::string`, `std::vector`, `std::function` or exceptions across the C frame.
- **Stream-retired event teardown.** Calling `destroy_event` while device work still waits on that event is a fatal race. The ABI must mandate reference-counted or stream-ordered deferred destruction so the underlying handle remains valid until hardware retirement.
- **Agnostic IPC/RDMA fabric brokering.** Expose a C-level memory registration call returning an opaque fabric token (bounded byte descriptor or POSIX fd for `memfd`/IPC/UCX/MoRI/NVSHMEM) paired with a `DLManagedTensor`. `sr_rank` brokers the token between the compute provider and collective adapter without interpreting vendor transport headers.
