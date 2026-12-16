[Home](../../README.md) · [Interface principles](../include/sr/abi/provider.md) · [Build checks](../engineering/cpp/build-checks.md) · [Issue protocol](../lib/replica/issue-protocol.md) · [Final-use proof](../lib/state/last-use.md)

# A provider can outlive its last result

**Proposed Linux x86-64 System V boundary.** Use a fixed C entry point for an independently built provider. Prefer ordinary typed calls within a single build. Keep separate CUDA and HIP rank executables. Dynamic loading is an optional delivery choice within a rank. The [module manifest](../../architecture/modules.csv) already assigns the declarations to `sr_abi`, local binding and evidence to `sr_rank`, and implementation to `sr_cuda` or `sr_hip`. This design adds no model, task or scheduler imports.

Consider a JPEG surface that serves two crops. The first crop result reaches the parent while a peer still reads the second crop and a graph still holds the decoder address. The provider owns the code to return that surface. Dropping its final library reference at the first result can leave a late callback with no valid code to execute. The obligations cover **both** the allocation and the code needed to retire it.

## One stable way to ask what is available

Illustrative fragment for `include/sr/abi/provider.h`. The [host fixture](../../tests/check_extensions.py) defines and links a synthetic query across C11 and C++23 in both directions. Each production provider must still define, export and qualify the function. Table contents and version numbers are proposals.

```c
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
typedef int32_t sr_extension_v1(uint32_t id, uint16_t revision,
                                const void **table, uint32_t *bytes);
struct sr_offer_v1 {
    uint32_t bytes;
    uint16_t major, minor;
    uint64_t provides, needs_host;
    const void *core;
    uint32_t core_bytes, reserved;
    sr_extension_v1 *get;
};
int32_t sr_provider_query_v1(uint64_t host_provides, uint64_t needs_provider,
                             const struct sr_offer_v1 **out);
#ifdef __cplusplus
}
#endif
```

A successful query returns zero and a pointer to a **complete**, naturally aligned, immutable offer object. The provider keeps this object and all returned tables valid until library release. The caller supplies a writable, non-null, initially nulled output slot. On failure it remains null. Discovery neither retains that slot nor acquires a device. Reject mismatched profiles at packaging and startup. An in-process ABI assumes implementations obey their pointer and lifetime obligations. Size checks cannot repair an arbitrary invalid pointer.

1. **Load.** On Linux resolve the exact symbol from the selected provider image. Check the exported-symbol list and the actual defining image. [`dlsym`](https://man7.org/linux/man-pages/man3/dlsym.3.html) can find a dependency's definition. Clear old loader errors, check the new error after lookup and require a non-null function. A successful lookup alone cannot check the prototype.
2. **Check the fixed envelope.** Use a stable 48-byte object for all major-1 offers. Check `bytes == 48`, `major == 1` and `reserved == 0`. Require `(needs_provider & ~provides) == 0` and `(needs_host & ~host_provides) == 0` in unsigned 64-bit arithmetic. Mask out unknown optional features. Minor version orders compatible revisions. It grants no operation by itself.
3. **Check the mandatory table.** Require the exact `sr_core_v1` type, byte count and alignment before casting `core`. Check each mandatory function pointer. Assign a new name and query revision to an incompatible type. Never redefine a linked C++ struct with a longer tail in another translation unit. Keep the fixed table small and add optional behavior through `get`.
4. **Discover separately typed extensions.** `get` resolves an ID and exact revision. Require a negotiated feature bit, non-null `get`, zero return status, a valid pointer and the exact size and alignment of that revision before reading the table. On refusal, output null and zero bytes. Check every nested record independently. Prefer a new extension revision with an explicit old-revision adapter when necessary. An absent optional extension can remove candidates before sealing. A required extension failure rejects the plan.
5. **Bind actual capabilities.** Check the provider binary digest, driver, numerical mode, region, shape, layout, memory spaces, peer rights, workspace and executed image. A mapping extension cannot establish that a given memory type or peer set works. Repeat on the selected device and include the resolved path in the immutable group plan. No address or C struct crosses [rank IPC](../include/sr/abi/provider.md).

**Local layout probe.** With `<stddef.h>` added, assert `sizeof(struct sr_offer_v1) == 48`, alignment 8 and `offsetof` in declaration order equal to `0, 4, 6, 8, 16, 24, 32, 36, 40`. Use `_Static_assert` and `_Alignof` in C11, `static_assert` and `alignof` in C++23. On x86-64 Linux, GCC and G++ 14.2 accepted each set with `-Wall -Wextra -Werror -pedantic-errors -fsyntax-only`, including a separate `-fshort-enums` run. With [`-fpack-struct=1`](https://gcc.gnu.org/onlinedocs/gcc/Code-Gen-Options.html), both rejected the **alignment** assertion even though size and offsets still matched. Pin the target ABI, compiler flags and header digest on both sides. A passing layout probe leaves dynamic linking, function calls and device behavior untested.

Append this check to the bootstrap fragment in a temporary translation unit. Use `gcc -x c -std=c11` and `g++ -x c++ -std=c++23` with the flags above.

```c
#include <stddef.h>
#ifdef __cplusplus
#define SR_CHECK static_assert
#define SR_ALIGN alignof
#else
#define SR_CHECK _Static_assert
#define SR_ALIGN _Alignof
#endif
#define SR_OFFSET(field, pos) SR_CHECK(offsetof(struct sr_offer_v1, field) == pos, #field)
SR_CHECK(sizeof(struct sr_offer_v1) == 48, "size");
SR_CHECK(SR_ALIGN(struct sr_offer_v1) == 8, "alignment");
SR_OFFSET(bytes, 0);
SR_OFFSET(major, 4);
SR_OFFSET(minor, 6);
SR_OFFSET(provides, 8);
SR_OFFSET(needs_host, 16);
SR_OFFSET(core, 24);
SR_OFFSET(core_bytes, 32);
SR_OFFSET(reserved, 36);
SR_OFFSET(get, 40);
```

## Minimum table and ownership obligations

Use C-linkage function types, explicitly sized integer fields and distinct opaque handle types. Reserve zero for invalid local IDs and null for absent object handles. Return stable signed 32-bit status codes, plus a bounded error record with domain, recovery scope and explicit diagnostic length copied into caller storage. Unknown submission status requires recovery. Convert exceptions inside the provider when exceptions are enabled. Prohibit them from crossing a C frame.

| Core function group | Acquisition, transfer and release |
| --- | --- |
| Enumerate, open and close | The rank owns the provider library reference. A successful open creates one context owner tied to its device and release thread. A refused open must clean partial state or explicitly report recovery required. Close children first. |
| Describe, prepare and destroy region | The provider borrows metadata for the synchronous call only. It copies persistent descriptors into an immutable plan owned through its last submission and replay binding. A failed prepare cannot implicitly authorize a prefetch. |
| Allocate, import, transfer and release | Each successful acquisition creates one release right with a matching provider operation. Bind opaque storage identity, generation, space, byte offset, byte length, layout and access. Name retained external owners. Validate `offset <= extent` then `length <= extent - offset`. Keep scale storage independent. |
| Reserve, submit, poll and retire | Before a launch can escape, the rank reserves a stable flight, operation ID, result storage, completion slots and recovery capacity. The provider associates all accepted work with that ID. A synchronous implementation may supply ready and final-use receipts together. Callbacks may only post bounded receipts to the rank. |
| Drain | Close admission, stop graph and callback creation, revoke future use and join pending dependencies. Return a checked disposition. A failed close with uncertain effects moves its record to supervisor recovery. Never retry a potentially consumed release right blindly. |

Within C++ use a [move-only owner](../lib/state/lease.md) for each right, clear its source, delete move assignment initially and keep lookup keys copyable. Construct the library guard before the context, then the plan and bindings before their dependents. Register the acquisition with the stable owner before the next fallible step. Unwind in reverse dependency order for a proven local refusal. For remote prepare, retain provisional claims through all abort acknowledgements or isolation. Reserve recovery records separately so an exhausted allocator cannot strand a resource.

## Submission needs two independent answers

A submit status describes the call. A distinct disposition describes the possible device work. Initialize the disposition to `unknown` before calling. The rank binds its local ID to epoch, issue, ordered group digest, rank and slot generation. Per-consumer evidence also carries the lease identity, phase and recording generation. Resolve via the existing [group decision](../lib/replica/issue-protocol.md).

| Returned evidence | Rank action after authorization |
| --- | --- |
| Proven zero local work | Account for the local refusal. A peer may already have launched. Recover the group without a unilateral retry. |
| Accepted, all required evidence identified | Poll the retained flight. Forward validated results separately from final-use receipts. Late cancellation suppresses uncommitted output. |
| Partial acceptance with known dependencies | Record the submitted subset and retain all affected obligations. Drain or isolate the failed group. Never switch to a different kernel for the same issue. |
| Unknown, including an error after enqueue and a missing event record | Keep the stable owner and charges. Recover by the original ID, prove drain or isolate. A successful query on an unrecorded event cannot fill the gap. |

Treat each recording as single-use until its evidence is consumed. [CUDA](https://docs.nvidia.com/cuda/cuda-runtime-api/cuda_runtime_api/group__CUDART__EVENT.html) allows later records to replace the state seen by later queries. [HIP](https://rocm.docs.amd.com/projects/HIP/en/latest/reference/hip_runtime_api/modules/event_management.html) leaves a re-record during recording undefined. Check record success on the intended stream after the relevant command. A compute event need not cover a transfer or peer. If there are multiple readers, a duplicate from one cannot retire the other.

## Shortest useful teardown test

1. Reserve an input surface, both crop readers, result slots, a replay right and a pending callback. Move the descriptor through a queue. Destroy the original shape vector before draining the queue. The destination reconstructs views from retained metadata. A copied raw span would already have expired.
2. Issue both reads. Complete crop A. Cancel before the parent commits. Revoke replay and close new submissions. Keep surface B's read lease and the callback's code reference live. A duplicate receipt for A cannot satisfy B.
3. Finish the peer read for B. Pause the callback **after** it drops its final data borrow but before it returns from provider code. Return the surface if all of its dependents have retired. Releasing the library at this point remains invalid.
4. Join the callback through a host-owned dispatcher or thread join **after control has left the provider**. A counter decremented inside the callback cannot alone cover its return path. Drain all other flights, exported deleters, graphs, provider threads and context-bound cleanup. Invalidate admission and call paths before releasing the library reference last. If quiescence cannot be proved, retain the provider and replace the isolated rank. [`dlclose` success](https://man7.org/linux/man-pages/man3/dlopen.3.html) gives no evidence that a mapping disappeared.

**Required compatibility trials.** Pair old host and new provider, then reverse them. Exercise a feature available only on the newer side, a missing mandatory slot, a 47-byte advertised offer backed by a full object, a short nested table and an unknown required bit. Reject before allocating model memory. Run an optional extension refusal against a verified plain-buffer plan. Force failed access after mapping, failed event recording after enqueue and the delayed callback above. Count provider calls, releases by ID, outstanding or quarantined bytes and visible decisions. The existing [host lifetime checks](../../tests/conformance/memory.md) exercise common ownership rules. The [transfer example](../../tests/conformance/transfer_contracts.cpp) tracks copied and aliased data lifetimes. Its host-read event does not establish that the callback has returned from provider code. The two-binary trials, loader and native GPU tests remain open.
