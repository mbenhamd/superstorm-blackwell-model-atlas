[Engine review](../SOTA.md) · [Native ggml comparison](native-models.md) · [B300 CUDA qualification](../../runtime/providers/cuda/b300.md) · [B300 KV plan](../frontier/b300-kv.md) · [Offline checks](../../tests/check_qvac_b300.py)

# QVAC, QVAC Fabric and QVAC Grid on NVIDIA B300

**29 December 2026 · Source-verified engine audit and two-pass recheck.** **No B300 GPU execution, CUDA profiling or KServe deployment qualification.** Production deployment in this repository still requires KServe with vLLM (`v0.36.0`) or SGLang (`v1.0.1`); QVAC Fabric and QVAC Grid are evaluated as C++ runtime references and laboratory controls rather than replacements bypassing KServe.

**Decision.** For a general GGUF service on B300, first make CUDA placement observable and separate admission, cache persistence and GPU scheduling. For an NVFP4 workload on QVAC Fabric, start an independent SM103 kernel effort alongside that runtime work. For four- or eight-B300 deployments running a supported DeepSeek V4.1 Flash, GLM-5.3-Flash or GLM-5.3 checkpoint, benchmark **QVAC Grid** (which ships dedicated SM103 packages) against tuned vLLM and SGLang controls before porting comparable kernels to Fabric.

## Scope, pinned revisions and December 29 two-pass recheck

The primary audit inspects [QVAC `4c2e7dc0`](https://github.com/tetherto/qvac/commit/4c2e7dc041e9a83523053a25ddb36e3e97149256) (native LLM addon and serving path), where the [addon links a shared runtime](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/CMakeLists.txt#L28-L34) and [Fabric package 0.41.0](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/fabric/package.json#L1-L7) names version `12429.5.0`. That version matches the [source lock](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/web/source-lock.json#L1-L8) (`qvac-fabric` tag `v12429.5.0`, commit `24a61c22477b65b6a6dee98d68c15f11e48ebe8c`), the [matching registry recipe](https://github.com/tetherto/qvac-registry-vcpkg/blob/2286add43701eba68183a06d0b8b7158b1ac7976/ports/qvac-fabric/portfile.cmake#L1-L6) and the [native manifest](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/fabric/vcpkg.json#L7-L30) (which declares `version>= 12429.5.0`, so the resolved build on the target machine must always be logged). The separate server engine [QVAC Grid `81896666`](https://github.com/tetherto/qvac-grid/blob/81896666706341ded045d1fcf23de5d48370fd48/README.md#L54-L62) is inspected at its `main` head on 29 December 2026. Speech, diffusion and training paths are excluded.

**Two-pass live recheck (29 December 2026 UTC).** Every cited file and line range across all four repositories was fetched and verified directly (`76/76` line ranges in bounds), and the unmodified C++20 planner and Node.js benchmark summary were compiled and executed independently via [check_qvac_b300.py](../../tests/check_qvac_b300.py) (`Apple clang 21.0.0`, `Node v26.8.1`). Three live observations refine the baseline:

1. **Upstream bump to `@qvac/fabric 0.42.0` / `qvac-fabric 12429.6.0`.** Three hours after `4c2e7dc0`, [QVAC `a3320871`](https://github.com/tetherto/qvac/blob/a33208710d075471b9e9ac10897eecbc2befe132/packages/fabric/package.json#L1-L7) (`#6496`) bumped `@qvac/fabric` to `0.42.0` (`qvac-fabric` `v12429.6.0`, commit `94f2acdd562fe8d1254c9b546d0e570dc8301871`), backed by [registry `cb6d9fa5`](https://github.com/tetherto/qvac-registry-vcpkg/blob/cb6d9fa5361d4272def82194fac1faea0e8c77fd/ports/qvac-fabric/portfile.cmake#L161-L249). Rechecking those newer heads confirms that `QVAC_CUDA_ARCHS` for x64 is unchanged (`75-virtual;80-real;86-real;89-real;90-virtual;120a-real`, still omitting SM103), 10 of the 12 inspected `qvac-fabric` CUDA/context files are byte-identical between `v12429.5.0` and `v12429.6.0`, and the only diffs in `ggml-cuda.cu` and `llama-context.cpp` (an unaligned-F32 `src1` copy guard, GDN/top-k predicates, and Metal/Strix-Halo graph reuse) leave every B300 finding intact. While [CHANGELOG.md](https://github.com/tetherto/qvac/blob/a33208710d075471b9e9ac10897eecbc2befe132/packages/fabric/CHANGELOG.md#L1-L20) notes `pp_chunk_gen` / `pp_gap_gen_ms` in `qvac-fabric`'s `common_params`, commit `a3320871` did not wire them into `packages/llm-llamacpp/`.
2. **Hard worker ceiling and CUTLASS pin confirmed.** [ParallelLimits.hpp](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/utils/ParallelLimits.hpp#L1-L21) fixes `K_MAX_PARALLEL_WORKERS = 256` (mirroring `LLAMA_MAX_SEQ`), confirming that `parallel=256` is the exact maximum and eagerly spawns 256 OS threads. Meanwhile [portfile.cmake](https://github.com/tetherto/qvac-registry-vcpkg/blob/2286add43701eba68183a06d0b8b7158b1ac7976/ports/qvac-fabric/portfile.cmake#L221-L241) already pins `QVAC_CUTLASS_REF = v4.7.0` (above CUTLASS `4.4.0`, where SM103 block-scaled FP4 examples were documented; upstream CUTLASS latest stable is `v4.9.1`).
3. **Silent NCCL omission and CUDA fallback verified.** [ggml/CMakeLists.txt](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/CMakeLists.txt#L285-L295) defaults `GGML_CUDA_NCCL` to `ON`, but `ggml/src/ggml-cuda/CMakeLists.txt` compiles without `GGML_USE_NCCL` if `find_package(NCCL)` fails; [ports/qvac-fabric/vcpkg.json](https://github.com/tetherto/qvac-registry-vcpkg/blob/2286add43701eba68183a06d0b8b7158b1ac7976/ports/qvac-fabric/vcpkg.json#L45-L60) neither depends on NCCL nor prevents silent fallback from an unloadable CUDA module to Vulkan and CPU.

The atlas registry `evidence/sources.json` (`QVAC29-*`) and `evidence/upstreams.lock.json` (`qvac_b300_2026_12_29`) record full URLs, SHA-256 digests and retrieval timestamps. For the companion 8×B300 KServe synthesis, see `reports/qvac-b300-audit.md`.

## Priority assessment for high-concurrency B300 serving

These engineering priorities rank architectural bottlenecks identified by source inspection and isolated CPU reproductions. No GPU speedups are claimed prior to B300 hardware profiling.

| Priority | Weakness | Expected B300 impact | Difficulty |
| --- | --- | --- | --- |
| P0 | Missing native SM103 target in packaged CUDA build | Very high for hardware specialization and startup JIT avoidance | Medium |
| P0 | CUTLASS FP4 kernels restricted to SM120f/SM121f (`>= 1200`) | Very high for NVFP4/MXFP4 throughput | High |
| P0 | Fixed `C_total / N_parallel` KV ceiling per sequence | Very high for long-context concurrency | High |
| P0 | Synchronous KV cache persistence on the decode worker thread | High for tail ITL under auto-cache | Medium |
| P0 | Concurrency (`parallel`) coupled 1:1 to eager OS threads and SDK permits | High for CPU overhead and per-key head-of-line blocking | Medium |
| P1 | Unconditional `llama_synchronize` after every shared decode step | High for host/GPU overlap | High |
| P1 | Water-filling prefill scheduling without latency targets | High for mixed-step p99 ITL | Medium |
| P1 | Quantized KV converted into FP16 scratch on non-vec attention paths | High for attention traffic and scratch peaks | High |
| P1 | Small-matrix kernel heuristics tuned on RTX 5090 / DGX Spark | High for Q4_K_M / Q8_0 decode | Medium |
| P1 | CUDA graph warmup reset under changing batch shapes and synchronizing MoE fallbacks | High for launch-bound decode | High |
| P1 | Multi-GPU collective fallback (2-GPU internal limit, no NCCL in shipped build) | Very high for 4–8 B300s | High |
| P2 | Type-erased `std::any` callbacks, per-event locks/JS calls and discarded string accumulation | Medium for streaming overhead | Low |
| P2 | Full-vocabulary CPU scan and heap for token log probabilities | High when `top_logprobs` is enabled | Medium |

## Independent CPU reproductions that change benchmarking

**1. The unmodified C++20 batch planner.** Compiling the unmodified [MultiRequestBatcher.cpp](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/MultiRequestBatcher.cpp#L224-L322) with its header, the extracted `perSeqCeiling` from [ContinuousBatchScheduler.cpp](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/ContinuousBatchScheduler.cpp#L147-L155) and a minimal stand-in `llama_batch` allocator reproduces both scheduling and admission behaviors observed in [LlamaModel.cpp](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/LlamaModel.cpp#L501-L535) (`n_batch` and `n_ubatch` forwarded into the planner). With 31 generating sequences (wanting 1 token each) and one newly arriving 4,096-token prompt in slot 32:

| Batch capacity (`n_batch`) | Per-slot chunk ceiling (`n_ubatch`) | Decode tokens | Prompt tokens | Total tokens in next `llama_decode` |
| ---: | ---: | ---: | ---: | ---: |
| 512 | 512 | 31 | 481 | 512 |
| 512 | 128 | 31 | 128 | 159 |
| 2,048 | 512 | 31 | 512 | 543 |

Every one of the 31 existing streams receives its decode token, but all 31 wait behind the same shared forward pass. Lowering `n_ubatch` bounds co-scheduled prompt tokens without proving an optimal chunk size, because smaller chunks can increase the arriving prompt's TTFT.

With `131,072` total context cells and all other slots empty, a 6,000-token text prompt is accepted (`AddStatus::Ok`) at `parallel = 8` (`16,384` tokens/slot) and rejected (`AddStatus::ErrTokensTooLarge`) at `parallel = 32` (`4,096` tokens/slot). The [fixed integer division](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/ContinuousBatchScheduler.cpp#L147-L155) and [independent position and KV-cell checks](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/MultiRequestBatcher.cpp#L188-L202) establish that a concurrency sweep at fixed total context silently changes which prompts are admissible.

**2. The multi-GPU benchmark baseline bug.** Executing the unmodified [printSummary](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/examples/multiGpuBenchmark.js#L139-L152) in Node.js on synthetic results containing only layer and tensor modes prints `"Relative to single GPU:"` and reports tensor deltas relative to the layer-parallel run. Because the [runner skips failed modes](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/examples/multiGpuBenchmark.js#L210-L231) and `printSummary` assumes `results[0]` is single-GPU, a failed single-GPU run silently corrupts the reported ratios. In addition, the example benchmarks [Qwen3-32B Q4_K_M](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/examples/multiGpuBenchmark.js#L178-L206) with [serial requests](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/examples/multiGpuBenchmark.js#L72-L107), so it cannot evaluate native NVFP4 execution or high-concurrency goodput. Store results keyed by mode ID, retain failures, and suppress ratios unless a verified single-GPU baseline succeeded.

## 1. C++ runtime architecture gaps and proposed abstractions

### A. Decouple concurrency, OS threads and SDK cache permits

The SDK [defaults to one slot](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/inference/src/utils/config-transform.ts#L13-L18). One `parallel` setting simultaneously drives [eager native worker threads](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/addon/AddonJs.hpp#L380-L417) (up to `K_MAX_PARALLEL_WORKERS = 256` in [ParallelLimits.hpp](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/utils/ParallelLimits.hpp#L1-L21)), [blocking condition-variable group waits](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/ContinuousBatchScheduler.cpp#L238-L270), sequence slot count and per-request context ceiling. The single [background scheduler loop](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/ContinuousBatchScheduler.cpp#L410-L445) already owns shared decode execution; retain that single owner and replace per-slot waiting OS threads with a bounded asynchronous submission API and completion handles, backed by a bounded CPU executor for independent preparation work.

A second bottleneck sits upstream of C++ in the SDK queue: the plugin [reserves a model concurrency permit](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/inference/src/plugins/builtin/llamacpp-completion/plugin.ts#L397-L439) before [resolving the KV cache turn](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/inference/src/plugins/builtin/llamacpp-completion/ops/completion-stream.ts#L515-L539), while auto-cache [acquires an exclusive write lock per cache path](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/inference/src/plugins/builtin/llamacpp-completion/ops/kv-cache-session.ts#L504-L552). With four slots and arrivals `A, A, A, A, B`, four turns for key `A` occupy all four model permits while only one can run, stalling independent key `B`.

| Current abstraction | Proposed abstraction | Invariant / test requirement |
| --- | --- | --- |
| `parallel` | `maxActiveSequences` + `maxQueuedRequests` + `cpuWorkers` | Independent resource limits; preserve admission IDs so cancellation cannot hit a recycled slot |
| Thread per slot + blocking `workCv_.wait` | Bounded CPU executor + asynchronous completion handle | Single decode owner retained; zero sleeping threads per idle sequence |
| Permit acquired before cache-key lock | Separate queue admission from compute permit | Under `A/A/A/A/B` at 4 slots, `B` runs alongside `A`, FIFO holds per key, final `A` matches serial execution, and pre-/post-admission cancel stays clean |
| Fixed `C_total / N_parallel` slot ceiling | Dynamic KV reservations + explicit `kvBudgetBytes` | Separate pool cells, logical positions, physical cells and reserved output |
| Type-erased `std::any` callback per event | Typed event batches with reusable buffers | Preserve immediate first-token delivery, UTF-8 boundaries, stop strings and final stats |
| Synchronous `serviceSaveJobsLocked` on decode thread | Immutable versioned snapshots + byte-bounded async writer | Same-key durability preserved; slow disk writes cannot spike unrelated streams' p99 ITL |

Proposed scheduler configuration surface separating each physical and logical resource:

```cpp
struct SchedulerConfig {
    uint32_t maxActiveSequences;
    uint32_t maxQueuedRequests;
    uint32_t cpuWorkers;

    uint32_t maxBatchTokens;
    uint32_t maxPrefillTokens;
    uint32_t maxSequenceTokens;

    uint64_t kvBudgetBytes;
    uint64_t snapshotBudgetBytes;

    std::chrono::microseconds targetITL;
};
```

### B. Separate physical KV capacity from model semantics

QVAC [enables `kv_unified` at two or more slots](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/LoadFitNormalization.cpp#L2340-L2342). In unified mode, [Fabric sets `n_ctx_seq = n_ctx`](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/src/llama-context.cpp#L519-L534) (the entire pool), while QVAC enforces the smaller `C_total / N_parallel` ceiling in the addon. The [continuous batching documentation](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/docs/continuous-batching.md#L344-L367) explicitly records two consequences of Fabric lacking a distinct per-sequence limit: DeepSeek V4/V4.1 allocate one full-pool cache per sequence (`parallel ×` memory over-allocation), and long-RoPE models (such as Phi-3) switch to long-RoPE scaling factors whenever the aggregate pool exceeds trained context even though every individual sequence stays below it.

Required KV architecture upgrades:
- Pass distinct limits for physical pool cells, logical positions per sequence, physical KV cells per sequence (distinguishing M-RoPE media cells from text positions) and reserved output headroom.
- Fix model-specific per-sequence cache sizing and RoPE selection first; then introduce paged KV allocation with dynamic reservations, reference-counted immutable prefix blocks, copy-on-write on divergent turns, device-resident prefix reuse, memory-pressure-aware admission and asynchronous eviction/persistence.
- Verify identical prompts at fixed logical context across `parallel = 1, 8, 32` for logit parity, allocated bytes and admission outcomes.

### C. Remove blocking work, host bounces and copy overhead from the decode loop

| Current behavior in pinned source | Primitive to introduce | Safety and regression check |
| --- | --- | --- |
| [Every shared decode synchronizes unconditionally](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/ContinuousBatchScheduler.cpp#L157-L183), even for prompt chunks requesting no logits ([mutex released during decode](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/ContinuousBatchScheduler.cpp#L1254-L1270)). | Completion-ticket submission (`ExecutionTicket { batchId, BackendEvent completion, BufferLease inputs }` with `submit(plan)` / `retire(ticket)`). Start with ordinary prompt-only chunks with no immediate host dependency. | Preserve fences before sampling, state saves, slot reuse, speculative verification, rollback and buffer recycling (matching Sillage's [last-use contract](../../runtime/lib/state/last-use.md)). Keep error propagation and accurate GPU step timing. |
| [Dirty saves execute on the scheduler thread](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/ContinuousBatchScheduler.cpp#L2442-L2483) and [write, append checkpoints and rename files](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/ContinuousBatchScheduler.cpp#L2348-L2370). [OpenAI chat routes default to auto-cache](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/sdk-tools/src/serve/extensions/openai/routes/chat.ts#L98-L107) (with keyless shared-cache tool-call exceptions). | Immutable versioned snapshots captured by the context owner and flushed by a byte-bounded asynchronous writer; allow memory-only retention when the caller permits it. | Maintain same-key write ordering and durability. Inject slow disk I/O and verify unrelated concurrent streams' p99 ITL stays flat. |
| [Cross-slot donor reuse copies state through a host `std::vector<uint8_t>`](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/CacheDonors.hpp#L21-L46) because `llama_memory_seq_cp` only queues a deferred copy. | Capability-checked, completion-safe GPU-resident prefix fork sharing immutable blocks with copy-on-write; retain host bounce only for unsupported recurrent/hybrid states. | Immediately overwrite or save the donor after fork and compare both sequences' logits against a fresh prefill. Deferred sequence copy alone fails this check. |
| [Streaming accumulates the full output string](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/ContinuousBatchScheduler.cpp#L1335-L1360) before [the caller discards it on callback requests](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/LlamaModel.cpp#L1095-L1111). [QueueCallbacks copies into `std::any`](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/inference-addon-cpp/src/inference-addon-cpp/queue/QueueCallbacks.hpp#L21-L40), [OutputQueue locks and notifies per item](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/inference-addon-cpp/src/inference-addon-cpp/queue/OutputQueue.hpp#L30-L66) and [OutputCallbackJs invokes JS per drained entry](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/inference-addon-cpp/src/inference-addon-cpp/queue/OutputCallbackJs.hpp#L365-L406). | Explicit `collect`, `stream`, or `both` policy; typed owning token events in reusable bounded MPSC batches; notify only on empty-to-nonempty transitions with prompt flush on first and terminal tokens. | Keep UTF-8 boundaries, stop strings, ordering, cancellation and final stats. Because [the internal `onToken` wrapper also fires admission notifications](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/LlamaModel.cpp#L1923-L1941), callback presence alone cannot select stream-only mode. |

### D. Latency-budgeted continuous batching

The [water-filling algorithm](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/MultiRequestBatcher.cpp#L245-L305) explicitly documents trading higher ITL spread for lower TTFT and aggregate throughput whenever prefills overlap generation. To optimize **maximum goodput under joint TTFT and ITL constraints** (compare [VelServe](../frontier/velserve.md) and [mixed-step latency](../frontier/latency.md)):

1. Reserve capacity for every active decoding sequence first.
2. Reserve complete speculative verification groups, preserving the [whole-draft budget constraint](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/SpeculativeRuntime.cpp#L311-L338) (`perSeqTokens = min(n_ubatch, n_batch, n_batch / max(1, n_parallel))`, `nMaxLimit = perSeqTokens - 1`).
3. Estimate remaining step time from measured GPU timing buckets indexed by active sequence count and KV lengths.
4. Admit the largest prefill chunk predicted to fit the target step budget (allowing full capacity when zero streams are decoding).
5. Enforce a minimum prompt-progress floor and waiting-age escalation to prevent long-prompt starvation.
6. Select a compatible pre-validated CUDA graph bucket rather than emitting arbitrary ragged batch widths.

## 2. B300 CUDA gaps in QVAC Fabric and the registry

### A. SM103 vs SM120 packaging, CUTLASS builders and capability dispatch

NVIDIA lists [B300 at compute capability 10.3](https://developer.nvidia.com/cuda/gpus), whereas RTX 5090 is 12.0 and DGX Spark (GB10) is 12.1. NVIDIA's [cuBLASDx Blackwell guide](https://docs.nvidia.com/cuda/cublasdx/performance_guide_api_blackwell.html) confirms that SM100/SM103 use architecture-specific `sm_100a`/`sm_103a` `tcgen05` (UTCMMA) pipelines, while SM120-class GPUs are not on that path and resolve to `supermma`. Three separate Fabric/registry decisions block native B300 specialization:

| Component | Current implementation in pinned source | Required B300 improvement |
| --- | --- | --- |
| General CUDA binary | [Fabric's default list](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/CMakeLists.txt#L42-L70) includes `103-real` on CUDA 12.9+, but the [x64 registry recipe](https://github.com/tetherto/qvac-registry-vcpkg/blob/2286add43701eba68183a06d0b8b7158b1ac7976/ports/qvac-fabric/portfile.cmake#L161-L181) supplies `75-virtual;80-real;86-real;89-real;90-virtual;120a-real` and [passes it via `-DCMAKE_CUDA_ARCHITECTURES`](https://github.com/tetherto/qvac-registry-vcpkg/blob/2286add43701eba68183a06d0b8b7158b1ac7976/ports/qvac-fabric/portfile.cmake#L205-L217). | Ship a version-matched Linux x64 server artifact containing `103-real` for general kernels and inspect emitted cubins (`cuobjdump --list-elf`). The [190 MB npm cap](https://github.com/tetherto/qvac-registry-vcpkg/blob/2286add43701eba68183a06d0b8b7158b1ac7976/ports/qvac-fabric/portfile.cmake#L205-L208) favors a dedicated server package. |
| CUTLASS FP4 object | [CMake sets `CUDA_ARCHITECTURES OFF`](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/CMakeLists.txt#L224-L240) on `ggml-cuda-cutlass` and compiles only `sm_120f` and `sm_121f`. [mmq-cutlass.cu hardcodes `cutlass::arch::Sm120`](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/mmq-cutlass.cu#L324-L378). | Add an independent SM103 translation unit targeting `sm_103a` using `tcgen05` block-scaled builders, starting from NVIDIA's [CUTLASS SM103 dense and grouped FP4 examples](https://docs.nvidia.com/cutlass/4.4.0/CHANGELOG.html). Note that `portfile.cmake` already pins CUTLASS `v4.7.0`. |
| Runtime FP4 dispatch | [common.cuh intentionally sets `GGML_CUDA_CC_BLACKWELL = 1200`](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/common.cuh#L59-L63). Its [predicate `blackwell_mma_available`](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/common.cuh#L439-L442) gates [CUTLASS weight repacking](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/ggml-cuda.cu#L8671-L8684) and [4-bit activations in MMQ](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/mmq.cu#L123-L140). | Replace the single architecture threshold with a per-device kernel capability table keyed on compiled image, device CC, op, layout, dtype and shape. Never lower `1200` to `1030` globally—SM12x instructions are the wrong family for B300. |

Because the x64 recipe retains `90-virtual`, [forward-compatible PTX can JIT-compile on B300](https://docs.nvidia.com/cuda/blackwell-compatibility-guide/) for general kernels, and cuBLAS/NVRTC take independent paths; missing `103-real` therefore does not prove execution fails, only that startup JIT overhead and lack of native SM103 specialization must be measured separately.

For **NVFP4**, validate element ordering, group-16 E4M3 scale swizzles, global FP32 output scales, padding and K-tail handling (see [B300 fused-projection qualification](../../runtime/providers/cuda/b300.md)) before sweeping TMA pipeline stages, tile shapes and cluster sizes. Repack weights once per layout and keep a safe fallback for tiny batches and unsupported layouts.

For **Q4_K_M and Q8_0 GGUF workloads** (which cannot be reinterpreted as NVFP4), prioritize [small-matrix dispatch](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/ggml-cuda.cu#L3571-L3596). The [few-row MMQ crossover table](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/mmq-few.cu#L1522-L1556) explicitly tunes non-Spark GPUs on RTX 5090 (Q4_K starts at 4 columns, Q8_0 at 5; F8_E4M3 few-row is enabled only on DGX Spark). Sweep 1–32 columns (dense around transitions), 64 and 128 on actual layer shapes, separating dense projections from routed experts.

**Target low-level kernel coverage for B300:**

| Primitive | Target B300 implementation |
| --- | --- |
| NVFP4 / MXFP4 dense GEMM | SM103a CUTLASS `tcgen05` block-scaled GEMM with TMA staging |
| MoE routed experts | SM103a grouped expert GEMM with fused routing/activation quantization |
| Attention prefill | TMA-assisted tiled attention (and eligible FP8/FA4 evaluation) |
| Attention decode | Specialized GQA and paged-KV kernels |
| KV dequantization | Tile-local register/SMEM dequantization fused into attention when scratch conversion dominates |
| RMSNorm & SwiGLU | Fuse residual add / activation / output quantization only where Nsight traces confirm benefit |
| Sampling & logprobs | Device-side batched log-sum-exp, top-k and selected-token gather |
| Collectives & execution | Verified NCCL overlap + stable pre-validated CUDA graph buckets |

### B. Quantized KV-to-FP16 scratch conversion and experimental FP8 attention

On GPU with Flash Attention enabled, QVAC [defaults both K and V caches to `q8_0`](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/LoadFitNormalization.cpp#L971-L993) (despite the comment naming Metal/Vulkan, the guard applies whenever `isGpu && !isOpenCl && !isXdna && !isAdrenoVulkan`, which includes CUDA). On supported small-query shapes, the [vector attention path reads quantized KV in place](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/fattn.cu#L698-L752). Outside that regime, dispatch selects [FP16 MMA](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/fattn-mma-f16.cuh#L2221-L2224) (`need_f16_K = true, need_f16_V = true`) and [converts entire non-F16 K and V views into FP16 scratch](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/fattn-common.cuh#L1087-L1148).

For non-aliased K and V views (`V_is_K_view == false`) spanning 32,768 positions × 8 KV heads × 128 head dimension, the [scratch allocation](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/fattn-common.cuh#L54-L85) is:

```text
32,768 × 8 × 128 × 2 bytes × 2 tensors = 134,217,728 bytes = 128 MiB (before 128-byte alignment padding)
```

This is a per-invocation conversion footprint (scratch buffers may be reused across layers; aliased `V_is_K_view` halves it to 64 MiB). Query rows per kernel invocation are not interchangeable with HTTP client count.

1. Measure selected attention kernel, conversion time, HBM bytes and peak scratch separately for prefill, speculative verification and decode, comparing `f16` vs `q8_0` KV at matched context and load.
2. In a separate process, test `GGML_CUDA_FA_F8=1` on `f16` or `f8_e4m3` KV. The [FP8 selector](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/fattn-mma-f8.cu#L538-L581) defaults off, caches the env var once per process, excludes `q8_0`, and requires head dim `128` or `256`, [at least 128 query rows (`FATTN_F8_BQ = 16 × 8`) and KV length divisible by 64 (`FATTN_F8_BK = 64`)](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/fattn-mma-f8.cu#L11-L14), plus F32 Q, F16 mask, 16-byte alignment, no sinks, no softcap and no ALiBi. Confirm [actual dispatch](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/fattn.cu#L978-L995) and output quality before adoption.
3. If conversion dominates step time, prototype tile-local KV dequantization inside attention tiles and replace the [blanket asymmetric-KV warning](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/LoadFitNormalization.cpp#L1122-L1154) with backend- and shape-specific diagnostics.

### C. Graph replay stability and CPU logprob scans

The [registry recipe enables CUDA graphs, Flash Attention, CUTLASS and NVRTC fusion](https://github.com/tetherto/qvac-registry-vcpkg/blob/2286add43701eba68183a06d0b8b7158b1ac7976/ports/qvac-fabric/portfile.cmake#L211-L249). However, [any graph property change resets warmup](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/ggml-cuda.cu#L7832-L7869) (forcing direct execution for two matching steps before re-capturing), and [a synchronizing `MUL_MAT_ID` expert fallback disables CUDA graphs entirely](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/ggml-cuda.cu#L4578-L4591). Count direct steps, captures, replays, warmup resets and capture-blocking ops by reason; if shapes churn, evaluate fixed decode graph buckets with masked inactive lanes (verifying padded lanes cannot write KV, alter RNG or emit outputs, and rejecting buckets whose padding cost exceeds saved launch overhead).

When callers request `top_logprobs`, [QVAC runs a full-vocabulary CPU log-sum-exp scan and k-heap](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/TokenLogprobs.hpp#L29-L73), and [rejects `top_logprobs` under speculative decoding or backend sampling](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/LlamaModel.cpp#L1183-L1203). Moving raw-logit log-sum-exp, top-k and selected-token gather to a batched device kernel benefits logprob-enabled requests while preserving pre-sampler normalization and ascending token-ID tie-breaking.

### D. Multi-GPU collectives on 4–8 B300s and QVAC Grid comparison

The [SDK schema accepts experimental `splitMode: 'tensor'`](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/inference/src/schemas/llamacpp-config.ts#L210-L220), contradicting stale [addon documentation](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/docs/multi-gpu.md#L76-L87) that claims `'tensor'` fails Zod validation. In tensor split mode, [auto-fit is disabled](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/LoadFitNormalization.cpp#L2331-L2342) and [backend sampling falls back to CPU](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/src/llama-context.cpp#L2406-L2414). On Linux, [Fabric chains `nccl -> internal -> butterfly`](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/ggml-cuda.cu#L2202-L2295), and its [internal CUDA all-reduce supports only `n_devices == 2`](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/allreduce.cu#L400-L406). Because shipped builds omit NCCL (and `GGML_CUDA_NCCL` silently drops out if `find_package(NCCL)` fails), 4- or 8-B300 tensor splits fall all the way through to the generic meta-backend butterfly reduction unless verified against an explicit NCCL-linked binary. Always benchmark tensor split against layer split and independent replicas where the model fits.

**QVAC Grid (`tetherto/qvac-grid@81896666`) as the primary B300 server comparator.** Tether maintains a separate C++20/LibTorch inference server derived from SGLang with no Python in the serving process, AOT `sm_103a` kernel packages (`cmake --preset release-sm103`, launched with `CUDA_DISABLE_PTX_JIT=1`), a separate compile sidecar for Triton/TileLang/CuTe DSL/FlashInfer/DeepGEMM, and documented B300 configurations in its [support matrix](https://github.com/tetherto/qvac-grid/blob/81896666706341ded045d1fcf23de5d48370fd48/README.md#L54-L62), [running guide](https://github.com/tetherto/qvac-grid/blob/81896666706341ded045d1fcf23de5d48370fd48/docs/RUNNING.md#L567-L574) and [kernel build specification](https://github.com/tetherto/qvac-grid/blob/81896666706341ded045d1fcf23de5d48370fd48/kernels/BUILD.md#L315-L318):

| Model in QVAC Grid | Documented B300 package & GPUs | Documented B300 catalog defaults |
| --- | --- | --- |
| DeepSeek V4.1 Flash | `sm103/deepseek_v41_tp4` (4 B300) or `sm103/deepseek_v41_tp8` (8 B300) | 4 GPUs: TP4, 128 running, `mem=0.90`; 8 GPUs: TP8/DP8/EP8, 256 running, `mem=0.72`; TRT-LLM MXFP4/NVFP4 experts, DSpark, 524,288 ctx, 8,192 chunk/shard, FA4 vision via sidecar |
| GLM-5.3-Flash | `sm103/glm5_next` (4 or 8 B300; TP2 optional) | DP4/EP4 or DP8/EP8, 128 running, 262,144 ctx, 4,000,000 KV tokens/worker, DFLASH + ReplaySSM `nv_cutedsl` KDA verify, TRT-LLM DSA/MoE, CuTe DSL NVFP4, prefix cache off in catalog |
| GLM-5.3 | `sm103/glm_moe_dsa` (8 B300) | TP8/DP8/EP8, 256 running, 524,288 ctx, `mem=0.71`, NEXTN 6 steps top-k 1, `flashinfer_trtllm` MoE, `deep_gemm` FP8, `dsa` attention, eager prefill |

Use QVAC Grid (alongside mandatory KServe-deployed vLLM `v0.36.0` and SGLang `v1.0.1`) as the server-engine baseline for matching safetensors checkpoints on B300, and reserve QVAC Fabric for general GGUF workloads. Record any difference in weight format, precision, chat template, prefix cache default or speculative method before attributing throughput or latency differences to the runtime.

## 3. Implementation roadmap and B300 experiment protocol

### Recommended implementation roadmap (QVAC Fabric on B300)

| Phase | Deliverable | Primary metric |
| --- | --- | --- |
| 1 | Fix `multiGpuBenchmark.js` baseline tracking and enforce strict observable GPU placement | Measurement reliability |
| 2 | Native Linux x64 SM103 build (`103-real` general kernels) + `cuobjdump` receipt | Cold-start JIT and kernel coverage |
| 3 | Asynchronous admission, decoupled thread pool and off-loop snapshot persistence | p99 ITL and key isolation |
| 4 | Separate logical/physical KV limits and elastic paged KV allocation | Max concurrency without `ErrTokensTooLarge` |
| 5 | Latency-budgeted continuous batching with aging and whole-draft reservation | Joint TTFT/ITL goodput |
| 6 | Independent `sm_103a` CUTLASS FP4 (`tcgen05`) and FP8/fused-tile attention kernels | Output tokens/s/GPU |
| 7 | CUDA graph bucket stabilization and B300 small-M kernel autotuning | Achieved GPU utilization |
| 8 | Verified NCCL 4–8 GPU build and compute/collective overlap | Multi-GPU scaling efficiency |

### Experiment order and acceptance criteria

1. **Verify the device and loaded images.** [Backend selection can silently fall back](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/utils/BackendSelection.cpp#L729-L789) (from CUDA to Vulkan to CPU), and [feature flags OR capabilities across all registered GPUs](https://github.com/tetherto/qvac-fabric/blob/24a61c22477b65b6a6dee98d68c15f11e48ebe8c/ggml/src/ggml-cuda/ggml-cuda.cu#L9501-L9521). Add an opt-in strict placement policy; log GPU UUID, compute capability, build revision, `cuobjdump --list-elf` / `--list-ptx` receipts, offloaded layers, effective KV dtype, selected kernels and active collective backend. Confirm execution in Nsight Systems / Nsight Compute.
2. **Control the workload.** Sweep 1, 8 and 32 clients first; expand to 64 and 128 only when context and HBM permit. Test 512-, 4,096- and 32,768-token inputs with 256-token output budgets where supported, plus a mixed decode+long-prompt stream. Pin tokenizer, rendered template, sampling, output policy and exact weights; report realized output lengths. Hold usable per-request context fixed for equal-service comparisons, and run a separate fixed-memory sweep that reports rejected requests (`ErrTokensTooLarge`).
3. **Isolate serving layers.** Compare native addon, SDK and HTTP on the same host across `kvCache: false`, unique writable keys, repeated histories and a contended key (`A/A/A/A/B`). Log queue wait, key-lock wait, disk save duration, TTFT and per-token timestamps. Keep cold start separate from warmed steady state.
4. **Measure user-visible performance accurately.** Report p50/p95/p99 TTFT, ITL and end-to-end latency, output tokens/s/GPU, errors, cancellations and joint-SLO goodput (completed requests/s meeting both TTFT and ITL targets). Separate client event gaps from native token emission gaps. Note that [aggregate `batchRuntimeStatsLocked` TTFT](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/LlamaModel.cpp#L1965-L1986) uses [token-prorated mixed-step wall time](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/ContinuousBatchScheduler.cpp#L1566-L1576) (assigning `481/512 = 93.95%` of a 512-token mixed step to prefill), whereas [per-job `jobTerminalStats`](https://github.com/tetherto/qvac/blob/4c2e7dc041e9a83523053a25ddb36e3e97149256/packages/llm-llamacpp/addon/src/model-interface/LlamaModel.cpp#L1114-L1126) records observed request timestamps. Publish sample counts and independent replications under the [statistics contract](../../bench/statistics.md).
5. **Change one factor at a time.** Use Nsight Systems to expose CPU gaps, disk saves, synchronization stalls and collectives, and Nsight Compute on dominant kernels for HBM traffic, L2 hit rates, Tensor Core utilization, occupancy and register spills. Require bit/logit parity for exact refactors and a predeclared quality gate for precision changes.

## Recheck without a GPU

Run from `spec-runtime/` with Python 3.10+. The first command checks all offline arithmetic, water-filling, KV division, scratch-footprint, speculative-budget and benchmark-summary assertions. The second verifies pinned SHA-256 digests, compiles the unmodified `MultiRequestBatcher.cpp` with `g++ -std=c++20`, and runs the unmodified `printSummary` in Node.js against a pinned `tetherto/qvac` checkout at `4c2e7dc041e9a83523053a25ddb36e3e97149256`.

```sh
python3 -B tests/check_qvac_b300.py
python3 -B tests/check_qvac_b300.py --qvac /path/to/qvac
```
