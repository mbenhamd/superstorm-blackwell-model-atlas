[Home](../README.md) · [Design index](../INDEX.md) · [Review decisions](../tests/conformance/failures.md)

# Evidence register

The keys below refer to the cited sources in the engineering notes. Follow the topic link to the claim. A source key such as E01 and a [task profile](../bench/task-profiles.csv) named E01 live in separate namespaces. The [paper survey](frontier/README.md), [task comparison](engines/task-systems.md) and [checkpoint registry](engines/registry-matrix.md) use direct inline references.

Reviewed 15 December 2026. A pinned file describes a branch of code. It does not show that an option ran in an installed image. Documents tracking a moving release and working drafts need a fresh check when freezing the build. Paper results carry the authors’ workloads and assumptions. All proposed experiments and arithmetic examples are design material.

## Incumbent source paths

| Key | Source | Location or question | Notes |
| --- | --- | --- | --- |
| E01 | [vLLM v0.35.0](https://github.com/vllm-project/vllm/releases/tag/v0.35.0) | Release 4cc0dd4 · engine core, async depth and parallelism | [vLLM](engines/vllm.md) |
| E02 | [vLLM · Scheduler.schedule](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L735-L1075) | 4cc0dd4 · lines 435-444, 735-1075, 2934-2972 | [vLLM](engines/vllm.md) |
| E03 | [vLLM · KVCacheManager](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/kv_cache_manager.py#L264-L691) | 4cc0dd4 · get_num_cached_tokens, get_computed_blocks, allocate_slots | [vLLM](engines/vllm.md) |
| E04 | [vLLM · scheduler configuration](https://docs.vllm.ai/en/v0.35.0/configuration/engine_args/) | 0.35.0 · scheduler class, admission window, watermark, async depth | [vLLM](engines/vllm.md) |
| E05 | [vLLM · replay and load reservation](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L1183-L1538) | 4cc0dd4 · lines 347-362, 1183-1375, 1486-1654, 3727-3803 | [vLLM](engines/vllm.md) |
| E06 | [vLLM · AsyncScheduler](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/async_scheduler.py#L18-L59) | 4cc0dd4 · _update_after_schedule, placeholder accounting | [vLLM](engines/vllm.md) |
| E07 | [vLLM · preemption and result processing](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L2465-L2539) | 4cc0dd4 · lines 1138-1143, 1877-1945, 2465-2539, 3036-3050 | [vLLM](engines/vllm.md) |
| E08 | [vLLM · deferred reclamation](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L3362-L3404) | 4cc0dd4 · lines 207-219, 2424-2429, 3362-3404 | [vLLM](engines/vllm.md) |
| E09 | [SGLang v1.0.0](https://github.com/sgl-project/sglang/releases/tag/v1.0.0) | Release 168f85b · runtime and scheduler changes | [SGLang](engines/sglang.md) |
| E10 | [SGLang · PrefillAdder](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/schedule_policy.py#L1894-L2260) | 168f85b · lines 1074-1168, 1188-1257, 1665-1679, 1894-2260 | [SGLang](engines/sglang.md) |
| E11 | [SGLang · scheduler admission](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/scheduler.py#L4552-L4862) | 168f85b · _drop_unadmitted_match and candidate loop, 4836-4862 | [SGLang](engines/sglang.md) |
| E12 | [SGLang · overlap and barriers](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/scheduler.py#L2166-L2326) | 168f85b · lines 2166-2183, 2225-2326, 5385-5460, 5719-5749 | [SGLang](engines/sglang.md) |
| E13 | [SGLang · ScheduleBatch](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/schedule_batch.py#L3492-L3529) | 168f85b · grammar_needs_sync, 2214-2221 and copy, 3492 onward | [SGLang](engines/sglang.md) |
| E14 | [SGLang · server arguments](https://docs.sglang.io/docs/advanced_features/server_arguments) | Scheduler controls · --disable-overlap-schedule | [SGLang](engines/sglang.md) |
| E15 | [llama.cpp · b13304](https://github.com/ggml-org/llama.cpp/releases/tag/b13304) | Release 2dbf557 · ggml source revision | [native models](engines/native-models.md) |
| E16 | [ggml · graph partitioning and transfers](https://github.com/ggml-org/llama.cpp/blob/2dbf557c41a1969a54e1118c9db61c1617ad84b1/ggml/src/ggml-backend.cpp#L2255-L2444) | 2dbf557 · lines 924-943, 1859-1885, 2255-2289, 2353-2444, 2649-2686 | [native models](engines/native-models.md) |

## C++ memory review

The [interview notes](../runtime/engineering/cpp/memory-management.md) distinguish Patrice Roy’s discussion from the C++23 wording, C++26 proposals and the project’s asynchronous extension. The [host experiments](../tests/conformance/memory.md) and [finite counts](../bench/evidence/memory-orders.csv) are reproducible without device hardware.

## Architecture and language contracts

| Key | Source | Location or question | Notes |
| --- | --- | --- | --- |
| A01 | [CMake buildsystem](https://cmake.org/cmake/help/latest/manual/cmake-buildsystem.7.html) | Build specification and transitive target usage | [skeleton](../architecture/skeleton.md) |
| A02 | [FlashInfer · attention scheduler](https://github.com/flashinfer-ai/flashinfer/blob/411ae3d4083e5a7009dc3761b8433275048c04cc/include/flashinfer/attention/scheduler.cuh#L378-L503) | DecodePlanInfo and DecodePlanImpl, lines 378 to 503 | [concepts](../architecture/concepts.md) |
| A03 | [OpenXLA · PJRT C interface](https://github.com/openxla/xla/blob/da66c3583ae650201ff559bc2cc40e2a94fc54f0/xla/pjrt/c/pjrt_c_api.h) | PJRT_Event, API version and PJRT_HostBufferSemantics | [provider](../runtime/include/sr/abi/provider.md) |
| A04 | [DLPack · versioned C interface](https://github.com/dmlc/dlpack/blob/6eca9e643fcf7e870b7a1c99ee7fb166c5c2c459/include/dlpack/dlpack.h) | DLTensor byte offset, flags, version compatibility and deleter | [tensor view](../runtime/lib/schema/tensor-view.md) |
| A05 | [DLPack · Python protocol](https://dmlc.github.io/dlpack/latest/python_spec.html) | Stream synchronization and ownership transfer | [tensor view](../runtime/lib/schema/tensor-view.md) |
| A06 | [MLIR · Bufferization](https://mlir.llvm.org/docs/Bufferization/) | One-shot bufferization and read-after-write conflicts | [effects](../runtime/lib/schema/effects.md) |
| A07 | [IREE · stream dialect](https://iree.dev/reference/mlir-dialects/Stream/) | stream.timepoint.join and resource dependencies | [effects](../runtime/lib/schema/effects.md) |
| A08 | [FlashAttention · causal mask](https://github.com/Dao-AILab/flash-attention) | Change in version 2.1 for unequal Q and K lengths | [effects](../runtime/lib/schema/effects.md) |
| A09 | [Qwen3.8-27B · public configuration](https://huggingface.co/Qwen/Qwen3.8-27B/raw/main/config.json) | text_config, rotary factor, attention types and GDN dimensions | [contract](../models/qwen3_5/contract.md) |
| A10 | [Transformers · Qwen3.5 family](https://github.com/huggingface/transformers/blob/985973318902fa7fa9fe5b7a7ac150e52f4da0d0/src/transformers/models/qwen3_5/modeling_qwen3_5.py#L552-L894) | GatedDeltaNet and Attention, lines 552 through 894 | [contract](../models/qwen3_5/contract.md) |
| A11 | [vLLM · Mamba state sizing](https://github.com/vllm-project/vllm/blob/main/vllm/model_executor/layers/mamba/mamba_utils.py) | gated_delta_net_state_shape, no speculative buffer | [contract](../models/qwen3_5/contract.md) |
| A12 | [Chen et al. · Speculative sampling](https://arxiv.org/abs/2302.01318) | Modified rejection sampling and distributional equivalence | [speculation](../runtime/lib/replica/speculation.md) |
| A13 | [OpenXLA · PJRT overview](https://openxla.org/xla/pjrt/cpp_api_overview) | Devices, memory spaces, buffers and host lifecycle | [device selection](../runtime/providers/device-selection.md) |
| A14 | [NVIDIA · CUDA Event Management](https://docs.nvidia.com/cuda/cuda-runtime-api/group__CUDART__EVENT.html) | cudaEventRecord and previously captured work | [last use](../runtime/lib/state/last-use.md) |
| A15 | [AMD · HIP Event Management](https://rocm.docs.amd.com/projects/HIP/en/latest/reference/hip_runtime_api/modules/event_management.html) | hipEventRecord and event state transitions | [last use](../runtime/lib/state/last-use.md) |
| A16 | [Dijkstra · EWD 623](https://www.cs.utexas.edu/~EWD/transcriptions/EWD06xx/EWD623.html) | The mathematics behind the Banker’s Algorithm | [feasibility](../runtime/lib/state/feasibility.md) |
| A17 | [Linux manual · recvmsg](https://man7.org/linux/man-pages/man2/recvmsg.2.html) | Receive flags, MSG_TRUNC and ancillary data | [queues](../runtime/lib/transport/queues.md), [topology](../runtime/lib/transport/topology.md) |
| A18 | [Linux manual · send](https://man7.org/linux/man-pages/man2/send.2.html) | Error status, MSG_NOSIGNAL and peer close | [queues](../runtime/lib/transport/queues.md), [topology](../runtime/lib/transport/topology.md) |
| A19 | [CMake · CXX_STANDARD](https://cmake.org/cmake/help/latest/prop_tgt/CXX_STANDARD.html) | Standard decay, standard requirements and extensions | [skeleton](../architecture/skeleton.md) |
| A20 | [libstdc++ · Dual ABI](https://gcc.gnu.org/onlinedocs/libstdc++/manual/using_dual_abi.html) | ABI selection independent of the chosen dialect | [skeleton](../architecture/skeleton.md) |
| A21 | [Linux manual · mmap](https://man7.org/linux/man-pages/man2/mmap.2.html) | SIGBUS for an invalid access past the mapped file end | [weight bytes](../runtime/lib/artifact/weight-bytes.md) |
| A22 | [C++ working draft · async operations](https://eel.is/c++draft/exec.async.ops) | Operation state and receiver completion lifetime | [toolchain](../runtime/engineering/cpp/toolchain.md) |
| A23 | [C++ working draft · hazard pointers](https://eel.is/c++draft/saferecl.hp) | Retirement, protection and reclamation | [toolchain](../runtime/engineering/cpp/toolchain.md) |
| A24 | [C++ working draft · RCU](https://eel.is/c++draft/saferecl.rcu) | RCU domains, synchronization and retirement | [toolchain](../runtime/engineering/cpp/toolchain.md) |
| A25 | [C++ working draft · contracts](https://eel.is/c++draft/basic.contract) | Evaluation semantics and permitted modes | [toolchain](../runtime/engineering/cpp/toolchain.md) |
| A26 | [C++ working draft · assume](https://eel.is/c++draft/dcl.attr.assume) | Consequence of evaluating a false assumption | [toolchain](../runtime/engineering/cpp/toolchain.md) |
| A27 | [Safetensors format](https://github.com/huggingface/safetensors) | Tensor data offsets relative to the byte buffer | [weight bytes](../runtime/lib/artifact/weight-bytes.md) |
| A28 | [vLLM 0.35 · prefix isolation](https://docs.vllm.ai/en/v0.35.0/design/prefix_caching/) | Cache salt and isolation at the first prefix block | [repair](../runtime/lib/state/repair.md) |
| A29 | [Transformers · convolution cache](https://github.com/huggingface/transformers/blob/985973318902fa7fa9fe5b7a7ac150e52f4da0d0/src/transformers/cache_utils.py#L1433-L1507) | 9859733 · initialization, ordinary history and rollback | [contract](../models/qwen3_5/contract.md) |

## C++ and toolchains

| Key | Source | Location or question | Notes |
| --- | --- | --- | --- |
| C01 | [ISO / C++ revision 91179](https://www.iso.org/standard/91179.html) | DIS 14882.2, stages 40.93 and 40.00, 8 and 9 December 2026 | [toolchain](../runtime/engineering/cpp/toolchain.md) |
| C02 | [GCC / libstdc++ implementation status](https://gcc.gnu.org/onlinedocs/libstdc%2B%2B/manual/status.html) | C++23 facilities P0323R12, P2505R5, P0009R18, P1272R4 | [toolchain](../runtime/engineering/cpp/toolchain.md) |
| C03 | [LLVM / libc++ C++23 implementation status](https://libcxx.llvm.org/Status/Cxx23.html) | P0323R12 expected and P0009R18 mdspan, first completed releases | [toolchain](../runtime/engineering/cpp/toolchain.md) |
| C04 | [LLVM 23.1 / libc++ hardening](https://releases.llvm.org/23.1.0/projects/libcxx/docs/Hardening.html) | Modes, hardening versus ABI options, span access and iterators | [toolchain](../runtime/engineering/cpp/toolchain.md) |
| C05 | [GCC / libstdc++ configuration macros](https://gcc.gnu.org/onlinedocs/libstdc%2B%2B/manual/using_macros.html) | _GLIBCXX_ASSERTIONS and _GLIBCXX_SANITIZE_VECTOR | [toolchain](../runtime/engineering/cpp/toolchain.md) |
| C06 | [Clang / Lifetime Safety Analysis](https://clang.llvm.org/docs/LifetimeSafety.html) | Limitations, permissive diagnostics and lifetimebound | [borrow rules](../runtime/engineering/cpp/borrow-rules.md) |
| C07 | [Clang / C++ Safe Buffers](https://clang.llvm.org/docs/SafeBuffers.html) | Bounds propagation and -Wunsafe-buffer-usage | [toolchain](../runtime/engineering/cpp/toolchain.md) |
| C08 | [WG21 N4950 / Containers and views](https://timsong-cpp.github.io/cppwp/n4950/containers) | [vector.capacity], [span.cons], [mdspan.layout.stride.cons] | [tensor view](../runtime/lib/schema/tensor-view.md), [storage](../runtime/lib/base/storage.md), [borrow rules](../runtime/engineering/cpp/borrow-rules.md) |
| C09 | [NVIDIA / CUDA Linux installation guide](https://docs.nvidia.com/cuda/cuda-installation-guide-linux/) | CUDA 13.5, host compilers, standard library and dialect support | [toolchain](../runtime/engineering/cpp/toolchain.md) |
| C10 | [AMD / HIP kernel language C++ support](https://rocm.docs.amd.com/projects/HIP/en/latest/how-to/kernel_language_cpp_support.html) | HIP 7.17, host and device standard library and exception restrictions | [toolchain](../runtime/engineering/cpp/toolchain.md) |
| C11 | [GCC 16 / C++ release changes](https://gcc.gnu.org/gcc-16/changes.html) | C++ language modes, reflection, modules and library support | [toolchain](../runtime/engineering/cpp/toolchain.md) |
| C12 | [Clang / C++ implementation status](https://clang.llvm.org/cxx_status) | C++2c, P2900R14 contracts | [toolchain](../runtime/engineering/cpp/toolchain.md) |
| C13 | [WG21 N4950 / Memory](https://timsong-cpp.github.io/cppwp/n4950/memory) | [ptr.align] and [obj.lifetime], alignment and allocated storage | [weight bytes](../runtime/lib/artifact/weight-bytes.md) |
| C14 | [WG21 N4950 / Bit utilities](https://timsong-cpp.github.io/cppwp/n4950/bit) | [bit.cast] and [bit.byteswap], representation constraints | [weight bytes](../runtime/lib/artifact/weight-bytes.md) |
| C15 | [WG21 N4950 / Copy and move constructors](https://timsong-cpp.github.io/cppwp/n4950/class.copy.ctor) | [class.copy.ctor], memberwise construction of non-union classes | [lease](../runtime/lib/state/lease.md), [borrow rules](../runtime/engineering/cpp/borrow-rules.md) |
| C16 | [WG21 N4950 / Expected](https://timsong-cpp.github.io/cppwp/n4950/expected) | [expected.object.cons], postconditions of move construction | [lease](../runtime/lib/state/lease.md) |
| C17 | [WG21 N4950 / Memory resources](https://timsong-cpp.github.io/cppwp/n4950/mem.res) | [mem.poly.allocator.mem], [mem.res.global], [mem.res.monotonic.buffer] | [storage](../runtime/lib/base/storage.md) |
| C18 | [WG21 working draft / In-place vector](https://eel.is/c++draft/inplace.vector.modifiers) | [inplace.vector.modifiers], conditional insertion return values | [toolchain](../runtime/engineering/cpp/toolchain.md) |

## Host and measurement

| Key | Source | Location or question | Notes |
| --- | --- | --- | --- |
| H01 | [DPDK 26.11 ring library](https://doc.dpdk.org/guides/prog_guide/ring_lib.html) | Synchronization modes, ordered tail updates and preemption | [topology](../runtime/lib/transport/topology.md) |
| H02 | [Linux man-pages, unix(7)](https://man7.org/linux/man-pages/man7/unix.7.html) | DESCRIPTION, SOCK_SEQPACKET ordering and packet boundaries | [topology](../runtime/lib/transport/topology.md) |
| H03 | [C++ working draft, lock-free property](https://eel.is/c++draft/atomics.lockfree) | [atomics.lockfree] paragraph 5, address-free recommendation | [topology](../runtime/lib/transport/topology.md) |
| H04 | [Meta Folly, ProducerConsumerQueue.h](https://github.com/meta/folly/blob/e5ca9de686aa1573caf415d7d405b766fd74645b/folly/ProducerConsumerQueue.h) | e5ca9de686aa, write, read and aligned storage allocation | [queues](../runtime/lib/transport/queues.md) |
| H05 | [C++ working draft, data races](https://eel.is/c++draft/intro.races) | [intro.races] conflicting actions, object lifetime and happens-before | [queues](../runtime/lib/transport/queues.md) |
| H06 | [C++ working draft, atomic ordering](https://eel.is/c++draft/atomics.order) | [atomics.order] release and acquire synchronization | [queues](../runtime/lib/transport/queues.md) |
| H07 | [C++ working draft, stop tokens](https://eel.is/c++draft/thread.stoptoken) | [thread.stoptoken] stop requests and synchronous callback invocation | [backpressure](../runtime/lib/replica/backpressure.md) |
| H08 | [C++ working draft, atomic waiting](https://eel.is/c++draft/atomics.wait) | [atomics.wait] transient values and notification eligibility | [backpressure](../runtime/lib/replica/backpressure.md) |
| H09 | [Linux kernel, cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html) | CPU interface files, cpu.max, cpu.stat and cpuset effective masks | [numa](../runtime/engineering/host/numa.md) |
| H10 | [Linux kernel, NUMA memory policy](https://docs.kernel.org/admin-guide/mm/numa_memory_policy.html) | System default policy, policy scope and local allocation | [numa](../runtime/engineering/host/numa.md) |
| H11 | [Linux kernel, false sharing](https://www.kernel.org/doc/html/latest/kernel-hacking/false-sharing.html) | Detection and analysis via perf c2c and pahole | [numa](../runtime/engineering/host/numa.md) |
| H12 | [NVIDIA Nsight Systems user guide](https://docs.nvidia.com/nsight-systems/UserGuide/index.html) | NVTX capture range and domain tracing | [process topology](../bench/process-topology.md) |
| H13 | [AMD ROCprofiler-SDK, rocprofv3](https://rocm.docs.amd.com/projects/rocprofiler-sdk/en/latest/how-to/using-rocprofv3.html) | Marker trace and kernel trace | [process topology](../bench/process-topology.md) |
| H14 | [Linux man-pages, perf_event_open(2)](https://man7.org/linux/man-pages/man2/perf_event_open.2.html) | Read format, time_enabled and time_running | [process topology](../bench/process-topology.md) |
| H15 | [Clang AddressSanitizer](https://clang.llvm.org/docs/AddressSanitizer.html) | Container overflow detection and custom allocator annotations | [verification plan](../tests/verification-plan.md) |
| H16 | [Clang UndefinedBehaviorSanitizer](https://clang.llvm.org/docs/UndefinedBehaviorSanitizer.html) | Available checks and integer conversion groups | [verification plan](../tests/verification-plan.md) |
| H17 | [Clang ThreadSanitizer](https://clang.llvm.org/docs/ThreadSanitizer.html) | Non-instrumented libraries and Adaptive Delay | [verification plan](../tests/verification-plan.md) |
| H18 | [GCC optimization options](https://gcc.gnu.org/onlinedocs/gcc/Optimize-Options.html) | -ffast-math, -ffinite-math-only and -fprofile-use | [verification plan](../tests/verification-plan.md) |

## Device execution

| Key | Source | Location or question | Notes |
| --- | --- | --- | --- |
| K01 | [NVIDIA · Compute capability](https://developer.nvidia.com/cuda/gpus) | Data center devices, GB300 and B300 | [device selection](../runtime/providers/device-selection.md) |
| K02 | [NVIDIA · CUDA family target compatibility](https://developer.nvidia.com/blog/nvidia-blackwell-and-nvidia-cuda-12-9-introduce-family-specific-architecture-features/) | Blackwell CC 10.0 and 10.3, CUDA 12.9 f and a targets | [device selection](../runtime/providers/device-selection.md) |
| K03 | [NVIDIA · PTX ISA 9.5](https://docs.nvidia.com/cuda/parallel-thread-execution/index.html) | §9.7.18.2.1, Table 48 and target ISA note on K=96 | [device selection](../runtime/providers/device-selection.md) |
| K04 | [CUTLASS · SM103 FP4 Ultra example 89](https://github.com/NVIDIA/cutlass/blob/main/examples/89_sm103_fp4_ultra_gemm/89_sm103_fp4_ultra_gemm.cu) | 89_sm103_fp4_ultra_gemm.cu, MmaTileShape1Sm, MmaTileShape2Sm and main | [device selection](../runtime/providers/device-selection.md) |
| K05 | [AMD · Instinct GPU specifications](https://rocm.docs.amd.com/en/latest/reference/gpu-specs.html) | MI355X, CDNA4, LLVM target and wavefront width | [device selection](../runtime/providers/device-selection.md) |
| K06 | [LLVM · User Guide for AMDGPU Backend](https://llvm.org/docs/AMDGPUUsage.html) | gfx950 target metadata, amdgpu.xnack and amdgpu.sramecc module flags | [device selection](../runtime/providers/device-selection.md) |
| K07 | [NVIDIA · cuBLAS 13.5](https://docs.nvidia.com/cuda/cublas/index.html) | §3.1.4.4.2, alignment preferences and FP4 matmul Table 5 | [operator plans](../runtime/providers/operator-plans.md) |
| K08 | [NVIDIA · NVFP4 representation](https://developer.nvidia.com/blog/introducing-nvfp4-for-efficient-and-accurate-low-precision-inference/) | Figure 2, E2M1 payload, group-of-16 scale and FP32 global scale | [operator plans](../runtime/providers/operator-plans.md) |
| K09 | [AMD · Kimi-K2.5 MXFP4 in ATOM](https://rocm.blogs.amd.com/software-tools-optimization/kimi-k25-mxfp4-atom/README.html) | Weight and activation encoding, E8M0 1x32 and gfx950 dispatch | [operator plans](../runtime/providers/operator-plans.md) |
| K10 | [AMD · hipBLASLt 1.5.0 datatypes](https://rocm.docs.amd.com/projects/hipBLASLt/en/latest/reference/datatypes.html) | HIPBLASLT_MATMUL_MATRIX_SCALE_VEC16_UE4M3 and VEC32_UE8M0 | [operator plans](../runtime/providers/operator-plans.md) |
| K11 | [FlashInfer · Serving attention engine](https://arxiv.org/html/2501.01005v1) | arXiv 2501.01005v1, split scheduling and partial-output bound | [operator plans](../runtime/providers/operator-plans.md) |
| K12 | [FlashAttention-4 · Asymmetric scaling](https://arxiv.org/html/2603.05451v1) | arXiv 2603.05451v1, §3.1, §5 and Figure 4 | [MI355X](../runtime/providers/hip/mi355x.md) |
| K13 | [FlashInfer 0.7.7 · Attention kernels](https://docs.flashinfer.ai/api/attention.html) | BatchDecodeWithPagedKVCacheWrapper.plan, split and XQA flags | [operator plans](../runtime/providers/operator-plans.md), [graphs](../runtime/providers/graphs.md) |
| K14 | [NVIDIA · CUDA graphs](https://docs.nvidia.com/cuda/cuda-programming-guide/04-special-topics/cuda-graphs.html) | §4.2, stream capture and cross-stream event dependencies | [graphs](../runtime/providers/graphs.md) |
| K15 | [AMD · HIP graphs](https://rocm.docs.amd.com/projects/HIP/en/latest/how-to/hip_runtime_api/hipgraph.html) | HIP 7.17.0, capture restrictions on synchronous calls | [graphs](../runtime/providers/graphs.md) |
| K16 | [AMD · CDNA4 FP8 GEMM optimization](https://rocm.blogs.amd.com/software-tools-optimization/cdna4-gemm-kernels/README.html) | LDS swizzle, double buffering and Table 5, MI355X on ROCm 7.1.0 | [MI355X](../runtime/providers/hip/mi355x.md), [isa review](../runtime/providers/isa-review.md) |
| K17 | [AMD · High-interactivity ATOM serving](https://rocm.blogs.amd.com/software-tools-optimization/atom-high-interactivity-mi355/README.html) | Tensor-parallel epilogue, small-M GEMM and MLA split scheduling | [operator plans](../runtime/providers/operator-plans.md), [graphs](../runtime/providers/graphs.md) |
| K18 | [AMD · MI355X interactive inference](https://rocm.blogs.amd.com/software-tools-optimization/megakernel-intro/README.html) | GPT-OSS-120B, Figures 2 to 4, local versus cross-die memory | [isa review](../runtime/providers/isa-review.md) |

## Serving and session studies

| Key | Source | Location or question | Notes |
| --- | --- | --- | --- |
| S01 | [Miao et al. / PARK](https://arxiv.org/html/2611.34584v1) | v1, section 5.3, equation 5.7 and tables 3, 4 and 6 | [agent study](../bench/agent-study.md) |
| S02 | [Tandem / Program-aware KV reuse](https://arxiv.org/html/2612.14344v1) | 9 Dec 2026, sections 6.1 and 6.2, table 1 and figure 5 | [agent study](../bench/agent-study.md) |
| S03 | [Continuum / Agent scheduling with TTL](https://arxiv.org/html/2511.02230v7) | v7, sections 4.2 and 5.2 on lifetime selection and pinning | [agent study](../bench/agent-study.md) |
| S04 | [NVIDIA / ReplaySSM](https://developer.nvidia.com/blog/replayssm-rethinking-state-storage-for-faster-hybrid-model-decoding/) | 12 Oct 2026, table 1 and figures 3 and 4, flush and rollback | [recurrent](../runtime/lib/state/recurrent.md), [agent study](../bench/agent-study.md) |
| S05 | [Li et al. / StateTier](https://arxiv.cnoctave.top/pdf/2612.07603) | arXiv 2612.07603v2, sections 3 and 5, tables 1 and 2, PDF mirror | [recurrent](../runtime/lib/state/recurrent.md), [agent study](../bench/agent-study.md) |
| S06 | [Fan et al. / Penelope](https://arxiv.org/html/2611.00391v1) | v1, figure 1 and section 3.2 on restoring missing KV intervals | [repair](../runtime/lib/state/repair.md), [agent study](../bench/agent-study.md) |
| S07 | [Pan et al. / Marconi](https://arxiv.org/html/2411.19379v1) | v1, section 4 and figure 4 on branch points and terminal state | [retention](../runtime/lib/policy/retention.md), [agent study](../bench/agent-study.md) |
| S08 | [Sparse Prefix Caching for Hybrid LLMs](https://arxiv.org/html/2605.05219v1) | v1, sections 3 to 6, theorem 2 and prototype timing limitations | [retention](../runtime/lib/policy/retention.md), [agent study](../bench/agent-study.md) |
| S09 | [Pan et al. / HiState](https://arxiv.org/abs/2610.41508) | arXiv 2610.41508v1, equations 1 and 2, section 4.1 | [retention](../runtime/lib/policy/retention.md) |
| S10 | [Tokens in the Bank / Reservoir](https://arxiv.org/html/2612.10091v1) | 6 Dec 2026, sections 5.1 and 5.2, table 1 and figure 1 | [deadlines](../runtime/lib/policy/deadlines.md) |
| S11 | [Fairway / Load-aware KV reuse](https://arxiv.org/html/2611.02082v1) | v1, sections 4.4 and 5.1, table 1 and appendix A | [deadlines](../runtime/lib/policy/deadlines.md) |
| S12 | [Lee et al. / Duru](https://arxiv.org/pdf/2611.23558) | arXiv 2611.23558v1, definitions 3.1 and 3.2, section 4.2, figure 5 | [agent study](../bench/agent-study.md) |
| S13 | [vLLM / AgentX](https://vllm.ai/blog/2026-09-08-vllm-agentx) | 8 Sep 2026, load balancing and sticky routing in aggregated DEP | [agent study](../bench/agent-study.md) |
| S14 | [Pan et al. / Premix](https://arxiv.org/html/2612.17776v1) | v1, §§2–7, Figures 10, 12 and 16, Appendix B. 16 December review | [Evidence and restrictions](frontier/premix.md) · [Experiment](../bench/restore-study.md) |
| S15 | [FlashStates](https://github.com/FutureMLS-Lab/FlashStates) | Public research project. Confirm a revision and a compatible backend before reuse. No deployment claim. | [Related work](frontier/premix.md) |
| S16 | [vLLM dependency proposal](https://github.com/vllm-project/vllm/pull/73790) and [SGLang FlashStates proposal](https://github.com/sgl-project/sglang/pull/50233) | 16 December snapshot. Check merge status and release inclusion again before evaluation. | [Control versions](frontier/premix.md) |

## Distributed execution

| Key | Source | Location or question | Notes |
| --- | --- | --- | --- |
| D01 | [Z.ai GLM-5.3 configuration](https://huggingface.co/zai-org/GLM-5.3/blob/7cda81930d6e4cef42f48555de830aa32ecdde28/config.json) | 7cda819, mlp_layer_types, routing parameters, hidden and expert widths | [moe](../models/glm5/moe.md) |
| D02 | [Transformers GLM MoE DSA source](https://github.com/huggingface/transformers/blob/main/src/transformers/models/glm_moe_dsa/modeling_glm_moe_dsa.py) | GlmMoeDsaTopkRouter.forward, GlmMoeDsaExperts, GlmMoeDsaMoE.forward | [moe](../models/glm5/moe.md) |
| D03 | [FlashInfer expert parallelism architecture](https://github.com/flashinfer-ai/flashinfer/blob/main/docs/design_docs/moe_ep_architecture.md) | Rank-major NVLink dispatch and source-rank combine contract | [fabric](../runtime/collectives/fabric.md) |
| D04 | [vLLM 0.35.0 MoRI EPv2](https://docs.vllm.ai/en/v0.35.0/api/vllm/model_executor/layers/fused_moe/prepare_finalize/mori_epv2/) | MoriEPv2PrepareAndFinalize._recv_rows_bound and TP senders | [fabric](../runtime/collectives/fabric.md) |
| D05 | [NVIDIA Fabric Manager](https://docs.nvidia.com/hgx-platforms/fabric-manager-user-guide/index.html) | HGX B200/B300 baseboard, table 14, NVLink topology | [fabric](../runtime/collectives/fabric.md) |
| D06 | [AMD Instinct customer acceptance guide](https://instinct.docs.amd.com/projects/system-acceptance/en/latest/gpus/mi355x.html) | MI355X platform, fully meshed Infinity Fabric | [fabric](../runtime/collectives/fabric.md) |
| D07 | [NVIDIA TensorRT-LLM MoE performance guide](https://nvidia.github.io/TensorRT-LLM/latest/developer-guide/moe-perf-guide.html) | NVLink domain size, B300 scale-up versus network boundary | [fabric](../runtime/collectives/fabric.md) |
| D08 | [SGLang expert parallelism](https://docs.sglang.io/docs/advanced_features/expert_parallelism) | Computation and communication overlap, TBO and SBO | [fabric](../runtime/collectives/fabric.md), [moe study](../bench/moe-study.md) |
| D09 | [Li et al., One-Sided Expert-Parallel All-to-All](https://arxiv.org/pdf/2611.13188v1) | arXiv 2611.13188v1, algorithms 1 and 2, tables 4 and A.6, appendix B | [fabric](../runtime/collectives/fabric.md) |
| D10 | [ROCm MoRI microbenchmarks](https://github.com/ROCm/mori) | MORI-EP, MI355X EP8, DeepSeek V3, 128-token latency | [fabric](../runtime/collectives/fabric.md) |
| D11 | [NVIDIA NCCL 2.32.3 group calls](https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/usage/groups.html) | Group operation ordering semantics across communicators | [ordering](../runtime/lib/rank/ordering.md) |
| D12 | [NVIDIA NCCL 2.32.3 communicators](https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/usage/communicators.html) | Concurrent communicators, asynchronous errors and error handling | [ordering](../runtime/lib/rank/ordering.md) |
| D13 | [NVIDIA NCCL 2.32.3 CUDA graphs](https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/usage/cudagraph.html) | Collective capture participation and graph launch rules | [ordering](../runtime/lib/rank/ordering.md) |
| D14 | [AMD RCCL 2.32.3 library specification](https://rocm.docs.amd.com/projects/rccl/en/latest/api-reference/library-specification.html) | ncclCommGetAsyncError and ncclCommAbort | [ordering](../runtime/lib/rank/ordering.md) |
| D15 | [vLLM 0.35.0 expert parallel deployment](https://docs.vllm.ai/en/v0.35.0/serving/expert_parallel_deployment/) | Backend selection, MoRI EPv2 eligibility, EP size and load balancing | [moe study](../bench/moe-study.md) |

## Platform integration

| Key | Source | Location or question | Notes |
| --- | --- | --- | --- |
| P01 | [KServe · ServingRuntime](https://kserve.github.io/website/docs/concepts/resources/servingruntime) | Supported model formats and explicit runtime selection | [artifacts](../runtime/deploy/artifacts.md) |
| P02 | [Red Hat OpenShift 4.18 · Images](https://docs.redhat.com/en/documentation/openshift_container_platform/4.18/pdf/images/using-images) | 4.1.2.2 · Support arbitrary user IDs | [artifacts](../runtime/deploy/artifacts.md) |
| P03 | [Kubernetes · Persistent volumes](https://kubernetes.io/docs/concepts/storage/persistent-volumes/) | Access modes and their limits on mounted storage | [artifacts](../runtime/deploy/artifacts.md) |
| P04 | [Kubernetes · Volumes](https://kubernetes.io/docs/concepts/storage/volumes/) | Read-only mounts and recursive read-only mounts | [artifacts](../runtime/deploy/artifacts.md) |
| P05 | [Envoy · Timeouts](https://www.envoyproxy.io/docs/envoy/latest/faq/configuration/timeouts) | Route timeouts, streaming responses and per-try deadlines | [backpressure](../runtime/lib/replica/backpressure.md) |
| P06 | [OpenAI · Chat completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) | Stream options, include_usage and interrupted delivery | [backpressure](../runtime/lib/replica/backpressure.md) |
| P07 | [Kubernetes · Pod probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/) | Startup, readiness and liveness semantics | [backpressure](../runtime/lib/replica/backpressure.md) |
| P08 | [Kubernetes · Container lifecycle hooks](https://kubernetes.io/docs/concepts/containers/container-lifecycle-hooks/) | PreStop and termination grace period | [backpressure](../runtime/lib/replica/backpressure.md) |
| P09 | [Gateway API Inference Extension · InferencePool](https://gateway-api-inference-extension.sigs.k8s.io/api-types/inferencepool/) | Shared compute, accelerator, model and server | [cache events](../runtime/adapters/routing/cache-events.md) |
| P10 | [llm-d 0.10 · Model servers](https://llm-d.ai/docs/0.10/architecture/core/model-servers) | Gauge and engine label mappings | [cache events](../runtime/adapters/routing/cache-events.md) |
| P11 | [llm-d · Model server metrics](https://llm-d.ai/docs/operations/observability/model-server-metrics) | vLLM KV cache gauge units | [cache events](../runtime/adapters/routing/cache-events.md) |
| P12 | [llm-d · Precise prefix-cache routing](https://llm-d.ai/docs/well-lit-paths/foundations/precise-prefix-cache-routing) | Render endpoints and tokenizer configuration | [cache events](../runtime/adapters/routing/cache-events.md) |
| P13 | [llm-d · KV cache indexer](https://llm-d.ai/docs/architecture/kv-management/kv-indexer) | Event types, delivery modes and speculative indexing | [cache events](../runtime/adapters/routing/cache-events.md) |
| P14 | [vLLM 0.35.0 · Production metrics](https://docs.vllm.ai/en/v0.35.0/usage/metrics/) | Request prefill KV computed tokens and prefill time | [prefill](../runtime/adapters/metrics/prefill.md) |
| P15 | [GuideLLM · Metrics](https://vllm-project.github.io/guidellm/stable/guides/metrics/) | Prefix hit rate, output token goodput and streaming fallback | [prefill](../runtime/adapters/metrics/prefill.md) |
| P16 | [GuideLLM · Service level objectives](https://vllm-project.github.io/guidellm/stable/guides/service_level_objectives/) | tpot_ms and treatment of duration-limit cancellations | [prefill](../runtime/adapters/metrics/prefill.md), [statistics](../bench/statistics.md) |
| P17 | [PostgreSQL 18 · Constraints](https://www.postgresql.org/docs/18/ddl-constraints.html) | 5.5.3 · Unique constraints and null values | [statistics](../bench/statistics.md) |
| P18 | [PostgreSQL 18 · INSERT](https://www.postgresql.org/docs/18/sql-insert.html) | ON CONFLICT and arbiter selection | [statistics](../bench/statistics.md) |
| P19 | [PostgreSQL 18 · Isolation](https://www.postgresql.org/docs/18/transaction-iso.html) | Read Committed and ON CONFLICT visibility | [statistics](../bench/statistics.md) |

## Adaptive speculation and verification

| Key | Source | Location or question | Notes |
| --- | --- | --- | --- |
| F01 | [Liu et al. / Performance or Illusion?](https://arxiv.org/abs/2601.11580) | MLSys 2026 · verification share, batch saturation and hybrid oracle headroom | [verification](frontier/verification.md) |
| F02 | [He et al. / Near-Free Parallelism](https://arxiv.org/abs/2605.30851) | EMNLP 2026 Findings · NFP boundary and kernel-granularity slack vs roofline | [verification](frontier/verification.md), [joint step](../runtime/lib/policy/joint-step.md) |
| F03 | [Long et al. / When Does Better Acceptance Pay?](https://arxiv.org/abs/2610.24993) | Oct 2026 · complete-step payoff rule, controlled parity and DCore | [verification](frontier/verification.md), [qualification](../bench/QUALIFICATION.md) |
| F04 | [Cheng et al. / DSpark](https://arxiv.org/abs/2607.05147) | Jul 2026 · semi-AR Markov head and unimodal causal prefix scheduler | [verification](frontier/verification.md), [joint step](../runtime/lib/policy/joint-step.md) |
| F05 | [Chen et al. / DFlash](https://arxiv.org/abs/2602.06036) | ICML 2026 · parallel block-diffusion drafter with target KV injection | [verification](frontier/verification.md) |
| F06 | [NVIDIA Research / SoloSpec](https://github.com/NVlabs/SoloSpec) | Dec 2026 · LoRA-toggled self-diffusion sharing frozen target KV and state | [verification](frontier/verification.md), [recurrent](frontier/recurrent.md) |
| F07 | [Zhang et al. / Learning to Draft](https://arxiv.org/abs/2603.01639) | ICLR 2026 · throughput-rewarded RL policies vs draft-entropy heuristics | [verification](frontier/verification.md) |
| F08 | [Kim et al. / Speculative Verification](https://arxiv.org/abs/2509.24328) | ACL 2026 Findings · companion-model information gain and 3-model footprint | [verification](frontier/verification.md) |
| F09 | [Yggdrasil](https://arxiv.org/abs/2512.23858) | Compiler-aligned Equal-Growth Trees and profiled latency speedup objective | [verification](frontier/verification.md) |
| F10 | [Zhang et al. / Batch SD Done Right](https://arxiv.org/abs/2510.22876) | Oct 2025 · ragged-tensor corruption and synchronization invariants (EQSPEC/EXSPEC) | [verification](frontier/verification.md), [batch invariance](../tests/conformance/batch-invariance.md) |
| F11 | [Li et al. / AdaServe](https://arxiv.org/abs/2501.12162) | EuroSys 2026 · multi-SLO Speculate-Select-Verify with uniform-width graphs | [deadlines](../runtime/lib/policy/deadlines.md), [graphs](../runtime/providers/graphs.md) |
| F12 | [Xie et al. / EcoSpec](https://arxiv.org/abs/2607.12696) | Jul 2026 · lossless router-predicted expert-union tree scoring for MoE | [verification](frontier/verification.md) |
| F13 | [MoE-Spec](https://arxiv.org/abs/2602.16052) | Feb 2026 · verification-time expert budgeting (lossy target route change) | [verification](frontier/verification.md) |
| F14 | [LongSpec](https://arxiv.org/abs/2502.17421) | ACL 2026 · constant-memory drafter, hybrid tree attention and MagicDec control | [verification](frontier/verification.md), [sensitivity](../bench/evidence/sensitivity.md) |
| F15 | [Yuan et al. / Strong Drafts Need Compact Memories](https://arxiv.org/abs/2608.30252) | EMNLP 2026 Findings · compressed draft KV memory for long prefixes | [verification](frontier/verification.md), [sensitivity](../bench/evidence/sensitivity.md) |
| F16 | [Wang et al. / SpecLA](https://arxiv.org/abs/2607.16673) | Jul 2026 · lazy factor side-buffers for linear-attention speculative rollback | [recurrent](frontier/recurrent.md) |
| F17 | [Speculative Decoding Meets Quantization](https://arxiv.org/abs/2505.22179) | Asymmetric relative speedup compression under quantized targets | [verification](frontier/verification.md), [fleet](../bench/fleet.md) |
| F18 | [Wang et al. / ADSD Acceptance Collapse](https://arxiv.org/abs/2607.21804) | Jul 2026 · prompt-suffix acceptance collapse preserving target quality | [verification](frontier/verification.md), [joint step](../runtime/lib/policy/joint-step.md) |
| F19 | [Sandler et al. / Disparate Impacts](https://arxiv.org/abs/2510.02128) | Oct 2025 · uneven speculative speedup across tasks and languages | [verification](frontier/verification.md), [qualification](../bench/QUALIFICATION.md) |
| F20 | [Curse of Multilinguality in SD](https://arxiv.org/abs/2605.30580) | May 2026 · non-English draft degradation and model-free n-gram fallback | [verification](frontier/verification.md), [qualification](../bench/QUALIFICATION.md) |
| F21 | [Wang et al. / AgentSpec](https://arxiv.org/abs/2608.24004) | Aug 2026 · PDA semantic-block isolated drafting and redundancy budgeting | [agent](frontier/agent.md) |
| F22 | [Oliaro et al. / SuffixDecoding](https://arxiv.org/abs/2411.04975) | NeurIPS 2025 · nonparametric suffix-tree drafting for agentic repetition | [agent](frontier/agent.md) |
| F23 | [Ye et al. / Speculative Actions](https://arxiv.org/abs/2510.04371) | ICLR 2026 · workflow-plane tool pre-execution and token amplification | [agent](frontier/agent.md) |
| F24 | [Fareed / Cost-Aware Agent Speculation](https://arxiv.org/abs/2606.07846) | Jun 2026 · Bayesian dollar-EV and side-effect admissibility gates | [agent](frontier/agent.md) |
| F25 | [Kumar et al. / SSD (Saguaro)](https://arxiv.org/abs/2603.03251) | ICLR 2026 · asynchronous separate-GPU pre-speculation and GPU-cost boundary | [verification](frontier/verification.md) |
| F26 | [Lynx](https://arxiv.org/abs/2607.01831) | Jul 2026 · progressive Anchor/Residual KV transfer for disaggregated P/D | [agent](frontier/agent.md) |
| F27 | [Callo](https://arxiv.org/abs/2611.18459) | Nov 2026 · invalidated-KV speculative drafting during disaggregated re-prefill | [agent](frontier/agent.md) |
| F28 | [Urbán et al. / AdaptiveSpec](https://arxiv.org/abs/2609.02897) | Sep 2026 · per-step probability-margin lossy verification and dynamic trees | [verification](frontier/verification.md) |
| F29 | [Bachmann et al. / Judge Decoding](https://arxiv.org/abs/2501.19309) | ICLR 2025 · target hidden-state probe accepting semantically valid mismatches | [verification](frontier/verification.md) |
