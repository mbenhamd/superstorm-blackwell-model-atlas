[Home](../../../README.md) · [Reservations](reservation.md) · [Competing experiments](../../../research/frontier/memory.md)

# Which GPU memory can change purpose?

**Decision proposed for review.** Retain explicitly paged attention and a shared, preallocated arena with measured lifetime overlap on both providers. Test virtual memory management (VMM) as an optional way to assemble a contiguous workspace from scattered, completely retired allocations. Separately test a contiguous per-sequence kernel. Neither experiment requires exposing a universal slab size to a model author.

Charge rank-local reservations, overlapping workspaces, transfers, graph bindings and outstanding uses first. Can changing the backing of an address recover enough additional capacity to avoid eviction or a slower plan? A runtime that keeps 16-token block tables still pays for their lookup even when VMM backs the pool.

## Four units, four owners

| Unit | Contract |
| --- | --- |
| Logical block | The model and plan define positions, layout, scales, state groups and valid boundaries. A 16-token block is a unit of indexing. |
| Byte range | The state ledger grants each reader and writer a separate [lease](lease.md) on a generation and range. Non-overlapping subranges can have different lifetimes. |
| Physical allocation | The rank owns a provider handle, memory location, properties and byte size. Count each allocation once, including idle, unmapped but retained, and quarantined backing. |
| Virtual mapping | The rank records the reservation, mapped interval, backing identity, access set and mapping generation. Every graph, descriptor or registration borrowing that mapping owns a revocable binding. |

A lease resolves through its [PageKey](../schema/identity.md) to a physical range and the expected mapping generation. A different mapping at the same address invalidates the old binding. A different address aliasing the same bytes does not create independent write authority. Never grant a stale descriptor access to a new tenant's state.

## Audit the claimed 31 GiB per rank

Take the supplied eight-way projection literally, including equal sharding. Each rank has 275,040 MiB = 268.59375 GiB observed, with 703.74 / 8 = 87.9675 GiB nominal weights. That leaves 180.62625 GiB **before** every other cost. The two claimed node totals imply 1,117 / 8 = 139.625 GiB and 1,365 / 8 = 170.625 GiB of usable KV per rank. The latter leaves just 10.00125 GiB for everything else. This calculation assumes no extra replicas of scales, embeddings, shared experts or draft weights.

| Claimed source | GiB per rank | Evidence needed at the limiting phase |
| --- | ---: | --- |
| Allocator slack | 14.0 | Disjoint reclaimable regions after a tuned allocator has released idle segments |
| Prefill workspace | 8.5 | Difference after tuning legal chunk sizes, with a way to serve the next prefill |
| Graph pools | 4.7 | Difference after legal reuse across non-overlapping replays, including simultaneous graph instances |
| Sum if disjoint and fully recoverable | **27.2** | 217.6 GiB per node, about 19.48% of 1,117 GiB |
| Unexplained difference | **3.8** | 30.4 GiB per node still needed to reach 248 GiB |

The 22.2% ratio follows from the asserted endpoints. The components do not establish those endpoints. A caching allocator can count idle workspace inside reserved memory. Reconcile snapshots by physical allocation ID at each phase, including capture, first real batch, transfer bursts, recovery and shutdown. Envelope the maximum simultaneous live union and measure untracked driver and communication overhead. Keep an explicit margin outside the worker. Measure actual service capacity as complete feasible rows across all ranks. Summing free GiB hides a single overloaded shard.

## Provider qualification

- **CUDA.** Probe `CU_DEVICE_ATTRIBUTE_VIRTUAL_MEMORY_MANAGEMENT_SUPPORTED`. Query minimum and recommended granularity for the exact allocation properties. Align mappings, map into an unused reservation and set rights explicitly. A successful `cuMemUnmap` removes the entire original mapped interval. A subrange of one mapping cannot be detached. A later mapping needs access granted again. Releasing a handle alone leaves live mappings intact. See the [CUDA programming guide](https://docs.nvidia.com/cuda/cuda-programming-guide/04-special-topics/virtual-memory-management.html) and [CUDA 13.5 Driver API, virtual memory](https://docs.nvidia.com/cuda/archive/13.5.0/cuda-driver-api/cuda_driver_api/group__CUDA__VA.html).
- **HIP.** Probe `hipDeviceAttributeVirtualMemoryManagementSupported`. Query `hipMemGetAllocationGranularity` for the device and memory kind. Misalignment may be reported as out of memory. Use zero offset and zero flags for `hipMemMap`, then `hipMemSetAccess`. The [HIP guide](https://rocm.docs.amd.com/projects/HIP/en/latest/how-to/hip_runtime_api/memory_management/virtual_memory.html) and [runtime reference](https://rocm.docs.amd.com/projects/HIP/en/latest/reference/hip_runtime_api/modules/memory_management/virtual_memory_reference.html) reviewed identify as HIP 7.17.0. Validate the installed build separately. Before enabling runtime VMM remapping on ROCm, explicitly test four tracked upstream issues ([audit](../../../research/frontier/deep-research-2026.md)): [`ROCm/rocm-systems#2516`](https://github.com/ROCm/rocm-systems/issues/2516) (open: `hipMemSetAccess` invalid argument on `hipMemMap` ranges), [`#15169`](https://github.com/ROCm/rocm-systems/issues/15169) (open: `hipMemUnmap`/`hipMemSetAccess` failing when a `hipHostRegister` buffer starts at the end of the VMM range), [`#9820`](https://github.com/ROCm/rocm-systems/issues/9820) (closed: ROCr VM timeline wait hang on AMDGPU DRM < 3.64) and [`#15007`](https://github.com/ROCm/rocm-systems/issues/15007) (open: intermittent stale H2D/D2H mapping after mapping a new physical allocation at a previously used VA, filed on `gfx1201` — require an explicit `gfx950` soak probe). Also note that vLLM disables extensible VMM KV caches when paired with RDMA connectors (NIXL, Mooncake, MoRIIO), and HIP graph capture restricts stream capture to `hipStreamCaptureModeRelaxed`.
- **Shared policy.** Give each movable extent one independently mapped handle. Let its size be a checked multiple of the provider minimum subject to all layout and alignment constraints. Probe reservation success, address fit, handle limits, adjacent mappings, visibility, teardown and remapping on the assigned device. Decline the path if a required probe fails. A 2 MiB quantum and a 48-bit reservation are hypotheses. The host can overlap management calls with computation only to the extent demonstrated by device and wall-clock traces. The sparse-array mapping APIs do not imply stream-ordered remapping for ordinary linear buffers.

Keep registered buffers outside the movable set. [NCCL 2.29.7](https://docs.nvidia.com/deeplearning/nccl/archives/nccl_2297/user-guide/docs/usage/bufferreg.html) documents export flags, recommended-granularity alignment, collective window registration and matching offsets for symmetric use. [NVIDIA's UCX guide](https://docs.nvidia.com/multi-node-nvlink-systems/multi-node-tuning-guide/ucx.html) conditions direct fabric copies on suitable allocations and connectivity. A VMM handle cannot establish fabric access, an IMEX channel, connector compatibility, registration lifetime or an observed zero-copy route. Qualify each transport separately. Never infer RCCL behavior from NCCL.

## Bound the first experiment

Reserve an immovable floor for the smallest qualified progress plan, communication, graph workspaces, in-flight rows, recovery and supervision. Prove the [joint progress witness](feasibility.md) with the movable budget removed. The first experiment allows at most **one outstanding conversion per rank** of at most **K whole extents**. K is a manifest bound derived from the largest eligible workspace and a separately measured control budget. Preallocate K ledger entries, their failure records and a scratch reservation. Choose from a maintained list of empty extents. Do not scan every page during decode.

Lend only to disposable, reproducible cache entries with no promise of future retention. A hit can use a loan only after promotion into guaranteed capacity or another successful joint reservation that covers its entire borrowing interval. If a reader still pins an extent, remove it from the candidate set. Never admit new work on the assumption that a loan will return in time. Keep a smaller, permanently feasible plan available. If no such plan exists, make no loan.

1. **Freeze.** The coordinator requests an independently numbered maintenance operation. Each rank closes selected ranges to new leases, records versions and waits for every prior [final use](last-use.md). Check cache holds, logical suballocations, peer visibility, DMA, graph replay, host users and any registration that has yet to be revoked. An empty byte counter alone is insufficient.
2. **Detach.** Invalidate any discarded logical content through a separate committed transition. Retain the physical handles. Record each successful whole unmap. Remove those bytes from all availability snapshots while in transit. No graph may launch against the old generation.
3. **Rebind.** Map handles into the destination reservation, set exact device rights and initialize all readable bytes, including any padding that a qualified vector load can observe. Refresh descriptors and validate the layout. Publish the new generation and capacity to the coordinator only after success. The coordinator requires every rank's acknowledged revision before authorizing a fresh [execution issue](../replica/issue-protocol.md).
4. **Recover.** A known partial failure leaves a per-extent record of actual mappings. Undo only proven reversible changes. Rebuilding an old address does not restore discarded content. A failed access grant after a successful map still leaves a mapping to reconcile. On uncertain progress quarantine the affected bindings, close admission when isolation is uncertain and escalate to the supervisor. A timeout cannot recycle bytes.

A slab destructor that ignores its stream epoch and discards the release status cannot justify reuse. A single stream counter cannot order unrelated consumers. Keep the durable rank owner installed through reclamation, including callback and import lifetimes. A destructor can relinquish its local reference without declaring capacity free. Reject a provider interface that cannot describe partial success, access changes or outstanding obligations.

## Make the design fail in a controlled test

- Pack 64 logical 32 KiB blocks into each hypothetical 2 MiB extent. Leave one long-lived read in each of 100 extents. There are 196.875 MiB of unused subranges and **zero** whole extents available to remap. Serve compatible pages in those holes or refuse the conversion. Compaction needs a separately charged destination, copy, publication and retirement.
- Cancel after the last compute read while a peer or DMA copy still holds the range. Reuse the virtual address only after all uses end. Inject a late receipt and an attempted stale graph replay. Neither can reach the replacement mapping.
- Fail map or access setup at every extent of a conversion. Compare the rank's registry against an independent ledger of handles, reservations, mappings, permissions, leases and quarantined bytes. A replica may fall back only after clean reconciliation.
- Reserve unmapped gaps as optional diagnostics. An overflow can land inside another suballocation or skip the gap. A guard need not have payload backing, but virtual space, alignment waste, driver metadata and fault recovery still matter. Do not promise immediate detection or zero overhead. Run fault probes in disposable workers.

A shared captured workspace is eligible for reuse only with proven non-overlapping replay and copy lifetimes. Keep it permanently backed for the control. Run the [memory study](../../../research/frontier/memory.md) before considering graph-bound remapping or promoting VMM on either provider.
