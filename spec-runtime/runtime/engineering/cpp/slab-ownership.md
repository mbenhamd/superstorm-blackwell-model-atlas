[Home](../../../README.md) · [Native code standard](production-profile.md) · [Provider audit](../../include/sr/abi/conformance.md) · [Release tests](../../../tests/verification-plan.md)

# Can the proposed slab owner survive cancellation?

Reserve zero as an invalid key and invalidate the source after a successful move. Neither a generation comparison nor a successful driver call establishes that all consumers finished.

## Slot design for move-only payloads

| Evidence | Cause | Design change |
| --- | --- | --- |
| Table construction fails | A fixed array of payloads default-initializes each entry. The slab's constructors require arguments. | Preallocate stable slots with disengaged payloads, for example `optional<T>`. Construct only after reservation. |
| Allocation fails to compile | A table that uses assignment cannot store a slab that deletes move assignment. | Emplace using a nonthrowing move constructor. Publish the live state only after construction succeeds. |
| A generic payload can survive release | Returning the index to the free list alone does not destroy its live object. | Keep retiring slots off the free list. Explicitly finish resource cleanup, disengage the payload, advance the generation and then publish availability. |

Do not add a dummy allocation per empty slot or make a live slab move-assignable to satisfy a container.

**Failure policy.** Validate capacity before the narrowing conversion and before allocating vectors. A capacity of 2³² converts to zero in the index loop. Distinguish capacity exhaustion from a malformed index. Keep fallible startup and preparation in an exception-enabled boundary that translates allocation failures, or supply a fully audited fallible allocation path. [Disabling exceptions changes failure behavior](https://gcc.gnu.org/onlinedocs/libstdc++/manual/using_exceptions.html). An `expected` return cannot recover a termination inside a `noexcept` function.

## Three failures a passing build would miss

**A stale pointer to live storage.** Resolve slot 0 to a pointer, release it and assign a new value into the same payload. Reading through the saved pointer may now observe a different request without accessing freed memory. No generation comparison runs on that read. [Clang's lifetime annotation](https://clang.llvm.org/docs/AttributeReference.html#lifetimebound) helps diagnostics about the enclosing object's lifetime. It cannot revoke this borrow. Confine resolution to the serialized owner and synchronous use. A deferred consumer must acquire a separate lease before the owner can retire the slot.

**An old key that matches again.** The generation occupies 32 bits of the 64-bit handle. At a hypothetical million reissues per second of one hot slot, 2³² increments take about 71.6 minutes. Aggregate throughput does not determine this interval. Retire a slot before wrap or replace its epoch after drainage. Carry the owning table and epoch in the lookup context. Test with a reduced generation width and an old message delivered after restart.

**A successful bounds check on the wrong length.** On 64-bit `size_t`, 2⁶³ rows times two columns wraps to zero. A zero-length subspan at offset zero satisfies the [subspan precondition](https://timsong-cpp.github.io/cppwp/n4950/span.sub). The original dimensions violate the [layout's representability requirement](https://timsong-cpp.github.io/cppwp/n4950/mdspan.layout.right.cons). Even a representable mapping needs an [accessible backing range](https://timsong-cpp.github.io/cppwp/n4950/mdspan.mdspan.cons). Check shape limits and zero extents first. For positive columns require `rows <= backing.size() / columns` before multiplication. Validate resulting byte counts and provider index widths separately. An optimized build must reject this case before constructing any view.

## Who pays for a slab after cancellation?

A destructor may fail to release storage. One stream epoch can miss other uses. Separate the device allocation handle, every mapping and access grant, and the leases of the outstanding readers. [CUDA permits releasing a handle while mappings remain](https://docs.nvidia.com/cuda/cuda-driver-api/cuda_driver_api/group__CUDA__VA.html). That action alone establishes neither immediate deallocation nor successful retirement of a step.

Force a copy, a peer read and a graph replay to finish in different orders. Cancel after the first completion. The preallocated flight keeps the relevant bindings and provider alive. A scalar watermark works only if a proven dependency joins the other timelines. A failed unmap or uncertain peer completion keeps the range charged and quarantined. No destructor may manufacture success. An unmapped guard outside the arena cannot detect a write into a neighboring live slot inside it.

## Evidence required before accepting the safety claims

| Coverage question | Required experiment and limit |
| --- | --- |
| Clang 20+ and a fixed 0.3% hardening cost | [Clang 20.1's diagnostic index](https://releases.llvm.org/20.1.0/tools/clang/docs/DiagnosticsReference.html) does not list the proposed group. Check unknown warnings as errors, then require a known dangling-borrow diagnostic on the selected [analysis](https://clang.llvm.org/docs/LifetimeSafety.html). Record actual library, ABI, hardening mode and flags. Measure release cost on the service trace. |
| Recover logs after a trap | [libc++ 23.1](https://releases.llvm.org/23.1.0/projects/libcxx/docs/Hardening.html) documents trap behavior for its production defaults. Exercise the exact image in a child process. Rely on out-of-process crash evidence. Require every in-handler operation to meet [signal-safety rules](https://man7.org/linux/man-pages/man7/signal-safety.7.html). Never require a queue flush for correctness. |
| NVIDIA device checks | Run [Compute Sanitizer](https://docs.nvidia.com/compute-sanitizer/ComputeSanitizer/index.html) with distinct memcheck, racecheck, initcheck and synccheck fixtures. Verify the supported compiler and tool pair for `-fdevice-sanitize=memcheck`. Require known bad cases to trigger. A shared-memory racecheck pass cannot certify global buffer ownership. |
| AMD device checks | Verify the instrumented runtime, target, [XNACK configuration](https://rocm.docs.amd.com/en/docs-10.1.0/install/asan.html) and an actual device-side report. [AMD's GPU ASan guide](https://rocm.docs.amd.com/projects/llvm-project/en/latest/conceptual/using-gpu-sanitizer.html) describes missing private-stack coverage and models LDS accesses through global memory. Preserve address-space-specific test cases. |
| Mandatory `-fsanitize=daddress` | Keep experimental. At review [LLVM PR 242444](https://github.com/llvm/llvm-project/pull/242444) was open and its [inspected revision](https://github.com/llvm/llvm-project/blob/b33e2cc1766dac7729a770430086762411d66e15/clang/include/clang/Basic/Sanitizers.def#L205) spells the option `readdress`. Require an identified distribution, successful link and positive device control before adding a release gate. |

Run host ASan plus selected UBSan checks separately from a threaded TSan build. For deterministic simulation preserve the build, inputs, seed, virtual clock, fault sequence and event ordering. Replay a reduced failure and confirm that omitting the last-use check makes the oracle fail. A single-thread simulation cannot establish host memory ordering, device visibility or real timing. [FoundationDB pairs simulation with live and hardware testing](https://apple.github.io/foundationdb/testing.html). Report explored transitions and missed cases alongside any trajectory count.
