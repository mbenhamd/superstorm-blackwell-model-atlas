[Design](../../architecture/concepts.md) · [Provider choices](../providers/kernel-supply.md) · [Model artifacts](artifacts.md) · [Startup study](startup.md)

# From a DSL kernel to a ready replica

**Proposed invariant.** Once ready, a rank may choose among admitted variants within the signed-off plan. A request cannot trigger compilation, downloads, autotuning, a new weight permutation or an unbounded allocation. Cold work belongs to the build or readiness budget. The provider must expose enough evidence to enforce this rule, including any lazy compilation in a driver or library.

## Three delivery routes to test

| Route | What to ship | Acceptance evidence |
| --- | --- | --- |
| Native library | Pinned implementation, dependencies and allowed dispatch configurations | Verify the actual function selected for every admitted specialization. Compare device results and peak scratch. |
| Generated object | Matched header, host object, target image and private adapter, all tied to one release | Load in a fresh rank with the build environment absent. Check types, argument order, pointer alignment, stream ordering and unload after the last consumer. |
| Prepared JIT | Frozen provider environment, compiled entries and recipes for any required process-local initialization | Start in a fresh process with read-only inputs, empty local scratch and no downloads. Trace cache misses, compilers and device module loads through first use and steady traffic. |

Keep the C++23 rank owner and write selected device kernels in Python DSLs. [CuTe DSL](https://docs.nvidia.com/cutlass/4.8.0/media/docs/pythonDSL/guides/ahead_of_time_compilation.html) documents export of a C header and a host object with device code, plus load and unload helpers. [FlyDSL](https://github.com/ROCm/FlyDSL/blob/78734a856bd504c9f2eede664a2be69e23b3dc0e/docs/architecture_guide.md#L313-L349) describes a compiled callable that skips retracing and an export with a packed `int32_t entry(void **args)` interface. Give each a provider-private adapter. Keep argument slots valid for the documented consumption period and buffer owners alive through final use. Test a launch on a nondefault stream with a dependent consumer, then deliberately perturb a stride. This verifies whether dynamic strides are truly supported. An export method for a kernel confers no export guarantee for an entire serving package.

[Triton's offline compiler](https://github.com/triton-lang/triton/blob/957fe92afcfb25412ac09ffb2a7aed7ae1911f33/python/triton/tools/compile.py#L132-L147) rejects positive global or profile scratch at this revision. A kernel requiring that storage must take another qualified route. [Helion's compile_config](https://github.com/pytorch/helion/blob/6ccff666adf6757e5aa39540d1fa6d3aba90a0c5/helion/runtime/kernel.py#L5086-L5117) returns a callable. Require a demonstrated native call path before adding it to a native-only rank. A prepared Python rank remains an experimental control.

### A compiled kernel can still have cold work

[FlyDSL's compile and load behavior](https://github.com/ROCm/FlyDSL/blob/78734a856bd504c9f2eede664a2be69e23b3dc0e/docs/architecture_guide.md#L326-L356) separates generation from loading per device. Compilation with live inputs can also invoke the kernel. Use placeholders and an explicit target where supported, otherwise use disposable, isolated state. Exercise the first real call per device context. In [AMD FlashInfer](https://github.com/AMD-Ecosystem/flashinfer/blob/3fba7ba7a4cedd4300159c74eaafee12a452545c/README.md#L40-L56) a prebuilt prefill image can still leave AITER decode compilation at planning and MoE compilation at first use. Warm every eligible path before capture.

Match the [CuTe return convention](https://docs.nvidia.com/cutlass/4.8.0/media/docs/pythonDSL/guides/ahead_of_time_compilation.html) to the exported ABI. Separate the static wrapper's CUDA return, the dynamic loader's runtime status and packed CUDA result, and the TVM FFI call status where relevant. Check every applicable channel. Exercise successful lookup followed by rejected launch, then successful submission followed by delayed device failure. Require independent asynchronous completion evidence in each working path.

## The identities must survive independent changes

Use versioned, canonical typed fields with stable IDs, explicit units and byte order, length delimiters, ordered arrays and sorted maps. Store the decoded fields beside the digest. Reject unknown mandatory fields. Digests select candidates. Recheck all runtime predicates before binding.

| Record | Bound inputs | Example invalidation |
| --- | --- | --- |
| Operation | Formula and effects version, input and result formats, accumulation and rounding, alias rights and scale convention | Change from block to output-row scales |
| Build recipe | Operation, source and transitive headers, adapter and generated ABI, compiler and libraries, host ABI, device target and features, math flags, specialization constants, shape and alignment guards | Same symbol on SM100 and SM103, changed gfx950 wave assumptions, new fast-math mode |
| Binary | Recipe and exact output digests, including generated header, dependencies and device module | Rebuilt object differs under same recipe. Require review before replacement |
| Pack | Model and rank shard digest, TP/EP mapping, permutation version, scale encoding and tail rule | TP changes the local reduction width. A reusable executable can require a new pack |
| Tuning result | Candidate binaries, device SKU, driver, runtime, release limits, shape and skew distribution, topology when relevant, measurement protocol | An expert hotspot replaces balanced routing. Re-measure before promoting the winner |
| Rank binding | Binary, pack, checked bounds, selected workspace, epoch, device context, communicator, address generations and [graph conditions](../providers/graphs.md) | Rank replacement or pool remap destroys local bindings. Recreate graphs even with a disk hit |

[Triton's signature suffix](https://github.com/triton-lang/triton/blob/957fe92afcfb25412ac09ffb2a7aed7ae1911f33/python/triton/tools/compile.py#L93-L104) illustrates a collision risk. Two same-named kernels with the same argument signature, stages and warps can produce the same short suffix across targets. Namespace generated symbols and directories by build digest. [TileLang](https://github.com/tile-ai/tilelang/blob/d6ae2bc217252c37306c03f58eab57b877e21807/tilelang/cache/kernel_cache.py#L292-L334) keys several more fields including the target, script and pass configuration. Explicitly record the toolchain even if a provider treats it as optional. Keep the provider's cache format private to that provider.

## Publish and bind one generation

1. **Enumerate.** For each rank derive a finite set of specializations from the approved plans. Include empty local work, partial pages, boundary lengths, verification widths, alternate capture paths and fallback buckets. A dynamic variant needs a checked domain. Exercise both ends and every internal algorithm switch. Probe inputs just outside to prove refusal.
2. **Build once per recipe.** Keep the [model mount](artifacts.md) read-only. Use an isolated build job, bounded local scratch and separate immutable output storage. Elect a single producer with a generation token and a deadline. Use a compare-and-swap publish of the approved manifest after all referenced objects verify. An expired producer cannot replace a successor. Discard incomplete staging on restart. Bound total CPU and memory across producers. [AITER's per-process controls](https://github.com/ROCm/aiter/blob/89db5a65431296ca9ddc138d0a78b642d8e4fd31/README.md#L141-L167) alone cannot coordinate eight ranks.
3. **Load in isolation.** Recheck manifest digests, device features, allowed driver and runtime versions and rank-specific packs. Compile any allowed remaining specializations before readiness. Each generated executable needs its own verified digest and rank receipt under an approved recipe. An unexpected binary change cannot silently replace an approved object. [FlashInfer upstream](https://github.com/flashinfer-ai/flashinfer/blob/411ae3d4083e5a7009dc3761b8433275048c04cc/README.md#L98-L113) can ignore mismatched cache wheels and fall back to JIT or downloads. [The AMD port](https://github.com/AMD-Ecosystem/flashinfer/blob/3fba7ba7a4cedd4300159c74eaafee12a452545c/README.md#L19-L56) documents different build and first-use behavior. Check the effective route in each image.
4. **Execute and observe.** [vLLM's TileLang warmup](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/warmup/jit_warmup_tilelang_helper.py#L94-L111) can use placeholders without real storage. Follow cache preparation with real device probes on disposable state and every participating rank. Compare results and intermediate effects to the reference, observe scratch high-water marks and final-use events, then capture and replay with changed data. Repeat in a fresh process to detect process-only cache hits.
5. **Activate.** Match rank receipts against the ordered group digest, using rank-specific executable and shard expectations. Open admission only for the complete epoch. Keep old packs and modules pinned through graph destruction and final use. On a miss before authorization, abort cleanly and price any alternative under a fresh issue. Once permission may have escaped, follow the [issue protocol](../lib/replica/issue-protocol.md). A local fallback could duplicate a collective or state update.

## Release tests that can overturn the design

| Inject | Required observation |
| --- | --- |
| Kill the builder after writing the header, then let its expired writer finish late | Readers see either the previous complete generation or the successor. No mixed pair loads. |
| Remove one cache wheel, change one flag or switch targets underneath a warm volume | Explicit build miss during preparation or refusal, zero surprise compiles in admitted traffic |
| Reuse an FP8 shape with different scale axis or double-shuffled weights | Rejection before launch even if the kernel would accept the pointer |
| Route all experts to one rank, cross a split threshold and restart another rank | Both ranks honor the approved communication order. Rebuild invalid bindings before reopening admission. |

Compare a cold build, a fresh process with populated disk, and repeated execution in a live process. Randomize identical workload blocks per GPU type. Separate build CPU-seconds, unique output bytes, rank wait, model reads, preparation, graph memory, first correct response and warm tail latency. Attribute delay on the [startup critical path](startup.md). If generated objects enlarge the variant set without improving that path or service results, keep the simpler qualified provider. If warmed JIT misses during valid traffic, narrow the domain or withdraw it. No fixed cold-start savings are assumed.
