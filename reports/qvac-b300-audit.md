# QVAC, QVAC Fabric and QVAC Grid on NVIDIA B300

**29 December 2026 · Source-verified B300 audit, isolated CPU reproductions and two-pass live recheck.** **No B300 GPU execution, CUDA profiling or KServe deployment qualification.**

**Platform boundary.** KServe remains mandatory in the target infrastructure, with vLLM (`v0.36.0`) or SGLang (`v1.0.1`) as the production execution engines ([DECISION](../frameworks/DECISION.md)). This report evaluates `tetherto/qvac` (and its `qvac-fabric` llama.cpp/ggml CUDA backend) alongside Tether's separate SGLang-derived C++20 engine **`tetherto/qvac-grid`** as alternative/laboratory controls for eight-GPU B300 serving. The deep C++/CUDA design analysis lives in [spec-runtime/research/engines/qvac.md](../spec-runtime/research/engines/qvac.md), the B300 CUDA provider checklist in [spec-runtime/runtime/providers/cuda/b300.md](../spec-runtime/runtime/providers/cuda/b300.md), and the reproducible CPU/arithmetic verifier in [spec-runtime/tests/check_qvac_b300.py](../spec-runtime/tests/check_qvac_b300.py). All primary-source identities, SHA-256 digests and retrieval timestamps are registered under `QVAC29-*` in [evidence/sources.json](../evidence/sources.json) and `qvac_b300_2026_12_29` in [evidence/upstreams.lock.json](../evidence/upstreams.lock.json).

## Executive decision for eight-B300 deployments

- **General GGUF workloads (QVAC Fabric):** QVAC `4c2e7dc0` / `qvac-fabric v12429.5.0` (and the 29 December `@qvac/fabric 0.42.0` / `v12429.6.0` bump) has structural gaps for high-concurrency B300 serving: missing native `103-real` cubins in the packaged x64 build, SM120/SM121-only CUTLASS FP4 kernels, fixed `C_total / N_parallel` per-sequence KV ceilings, eager thread-per-slot coupling (`parallel` up to `256`), synchronous post-decode barriers and disk saves on the decode worker, 128 MiB full-view FP16 KV scratch conversions on non-vector attention paths, and missing NCCL in shipped multi-GPU builds. Fix observability, placement, admission and persistence first; run SM103 FP4 kernel work as a separate track.
- **Supported 4–8×B300 safetensors checkpoints (QVAC Grid vs vLLM/SGLang under KServe):** Tether's separate C++20 server **QVAC Grid** (`tetherto/qvac-grid@81896666`) already ships dedicated `sm103/*` AOT kernel packages (`-DQVAC_GRID_CUDA_ARCH=103a`, launched with `CUDA_DISABLE_PTX_JIT=1`) for **DeepSeek V4.1 Flash** (4 or 8 B300s), **GLM-5.3-Flash** (4 or 8 B300s) and **GLM-5.3** (8 B300s). For those checkpoints on B300, use QVAC Grid as the C++ server comparator against KServe-deployed vLLM `v0.36.0` and SGLang `v1.0.1` rather than porting comparable server kernels into QVAC Fabric. Serving QVAC Grid behind KServe would require an explicit custom-container `ServingRuntime` / `InferenceService` qualification.

## Verified revisions and live December 29 two-pass recheck

| Repository | Audited baseline | Live HEAD on 2026-12-29 UTC | Recheck result |
| --- | --- | --- | --- |
| `tetherto/qvac` | `4c2e7dc041e9` (`@qvac/fabric 0.41.0` -> `12429.5.0`) | `a33208710d07` (`#6496`, `@qvac/fabric 0.42.0` -> `12429.6.0`; latest tag `sdk-v0.28.0`) | `a3320871` bumped `@qvac/fabric` only; `packages/llm-llamacpp/` C++ scheduler and addon code are unchanged. `[QVAC29-QVAC-HEAD]` `[QVAC29-QVAC-HEAD-PKG]` |
| `tetherto/qvac-fabric` | `v12429.5.0` (`24a61c22477b`) | `v12429.6.0` (`94f2acdd562f`, 2026-12-28) | 10 of 12 cited CUDA/context files are byte-identical between `v12429.5.0` and `v12429.6.0`; diffs in `ggml-cuda.cu` and `src/llama-context.cpp` leave every SM103, CUTLASS, KV, graph and collective finding unchanged. `[QVAC29-FAB-CMAKE]` |
| `tetherto/qvac-registry-vcpkg` | `2286add43701` (`12429.5.0`) | `cb6d9fa5361d` (`#545`, `12429.6.0`) | x64 `QVAC_CUDA_ARCHS` remains `75-virtual;80-real;86-real;89-real;90-virtual;120a-real` (`nvcc 13.0.88`, `QVAC_CUTLASS_REF v4.7.0`); SM103 is still omitted and NCCL is still absent from `vcpkg.json`. `[QVAC29-VCPKG-PORT]` `[QVAC29-VCPKG-HEAD-PORT]` |
| `tetherto/qvac-grid` | `818966667063` | `818966667063` (unchanged) | Four `sm103/*` B300 package templates confirmed in `kernels/BUILD.md` (`deepseek_v41_tp4`, `deepseek_v41_tp8`, `glm5_next`, `glm_moe_dsa`). `[QVAC29-GRID-README]` `[QVAC29-GRID-BUILD]` |
| Production controls (`vLLM` / `SGLang` / `KServe` / `CUTLASS`) | December 28 lock | `vLLM v0.36.0` (`3a6e0009` main), `SGLang v1.0.1` (`281051ce` main), `KServe v0.21.0` (`ff2cddee` master), `CUTLASS v4.9.1` | Latest stable release tags re-verified on 2026-12-29 UTC; installed cluster KServe version and runtime templates remain unknown. `[QVAC29-UP-VLLM]` `[QVAC29-UP-SGLANG]` `[QVAC29-UP-KSERVE]` `[QVAC29-UP-CUTLASS]` |

All 76 cited line ranges in the source audit were retrieved and verified in bounds (`0` fetch errors). Pass 2 additionally confirmed three subtle facts directly from primary source:
1. `ParallelLimits.hpp` defines `K_MAX_PARALLEL_WORKERS = 256` (mirroring `LLAMA_MAX_SEQ`), proving `parallel = 256` is the exact hard ceiling and eagerly creates 256 OS worker threads at model load `[QVAC29-QVAC-PARLIMIT]`.
2. `portfile.cmake` already fetches CUTLASS `v4.7.0` (`QVAC_CUTLASS_REF`), which post-dates CUTLASS `4.4.0`'s introduction of SM103 block-scaled FP4 examples `[QVAC29-VCPKG-PORT]` `[QVAC29-NV-CUTLASS44]`.
3. `ggml/CMakeLists.txt` defaults `GGML_CUDA_NCCL` to `ON`, but `ggml/src/ggml-cuda/CMakeLists.txt` silently disables `GGML_USE_NCCL` if `find_package(NCCL)` fails; `ports/qvac-fabric/vcpkg.json` neither declares NCCL nor prevents silent fallback from an unloadable CUDA module to Vulkan and CPU `[QVAC29-FAB-GGML-CMAKE]` `[QVAC29-VCPKG-JSON]`.

## Priority weakness matrix for B300 serving

| Priority | Weakness | Expected B300 impact | Difficulty | Primary evidence |
| --- | --- | --- | --- | --- |
| P0 | Missing native `103-real` cubin in packaged x64 CUDA build | Very high for hardware specialization / cold JIT | Medium | `[QVAC29-VCPKG-PORT]` `[QVAC29-FAB-CMAKE]` |
| P0 | CUTLASS FP4 kernels restricted to SM120f/SM121f (`>= 1200`) | Very high for NVFP4/MXFP4 | High | `[QVAC29-FAB-CMAKE]` `[QVAC29-FAB-COMMON]` `[QVAC29-FAB-CUTLASS]` `[QVAC29-FAB-MMQ]` |
| P0 | Fixed `C_total / N_parallel` KV ceiling per sequence (plus DeepSeek/RoPE unified-KV mismatch) | Very high for long-context concurrency | High | `[QVAC29-QVAC-CBS]` `[QVAC29-QVAC-MRB]` `[QVAC29-QVAC-DOC-CB]` `[QVAC29-FAB-CTX]` |
| P0 | Synchronous KV cache persistence on the decode worker | High for tail ITL under OpenAI auto-cache | Medium | `[QVAC29-QVAC-CBS]` `[QVAC29-QVAC-OPENAI]` |
| P0 | `parallel` coupled 1:1 to eager OS threads and pre-lock SDK permits | High for CPU overhead and `A/A/A/A/B` key stalls | Medium | `[QVAC29-QVAC-ADDON]` `[QVAC29-QVAC-PARLIMIT]` `[QVAC29-QVAC-PLUGIN]` `[QVAC29-QVAC-KVSESS]` |
| P1 | Unconditional `llama_synchronize` after every shared decode | High for host/GPU overlap | High | `[QVAC29-QVAC-CBS]` |
| P1 | Water-filling prefill scheduling without latency targets | High for mixed-step p99 ITL | Medium | `[QVAC29-QVAC-MRB]` `[QVAC29-QVAC-SPEC]` |
| P1 | Quantized KV converted into FP16 scratch (128 MiB/invocation example) | High for attention memory traffic and peaks | High | `[QVAC29-QVAC-LOADFIT]` `[QVAC29-FAB-FATTN]` `[QVAC29-FAB-FATTN-COM]` `[QVAC29-FAB-FATTN-F16]` |
| P1 | Small-matrix (`mmq-few`) crossover heuristics tuned on RTX 5090 / Spark | High for Q4_K_M / Q8_0 decode | Medium | `[QVAC29-FAB-CUDA]` `[QVAC29-FAB-MMQFEW]` |
| P1 | CUDA graph warmup resets under shape churn and synchronizing MoE fallbacks | High for launch-bound decode | High | `[QVAC29-FAB-CUDA]` |
| P1 | Multi-GPU collective fallback (2-GPU internal limit, no NCCL in shipped build) | Very high for 4–8 B300s | High | `[QVAC29-FAB-CUDA]` `[QVAC29-FAB-ALLREDUCE]` `[QVAC29-QVAC-DOC-MGPU]` `[QVAC29-FAB-CTX]` |
| P2 | Type-erased `std::any` callbacks, per-event locks/JS calls and discarded full-string copies | Medium for streaming CPU overhead | Low | `[QVAC29-QVAC-QCB]` `[QVAC29-QVAC-OQ]` `[QVAC29-QVAC-OCJS]` `[QVAC29-QVAC-LLAMA]` |
| P2 | CPU full-vocabulary logprob scan and k-heap (blocked under spec/backend sampling) | High when `top_logprobs` is requested | Medium | `[QVAC29-QVAC-LOGPROBS]` `[QVAC29-QVAC-LLAMA]` |

## B300 hardware and CUDA specialization gaps

NVIDIA identifies B300 as **compute capability 10.3**, distinct from RTX 5090 (**12.0**) and DGX Spark (**12.1**) ([hardware/B300-8GPU.md](../hardware/B300-8GPU.md), `[QVAC29-NV-GPUS]`). In NVIDIA's Blackwell programming model, SM100/SM103 execute `tcgen05` (UTCMMA) on architecture-specific `sm_100a`/`sm_103a` targets, whereas SM120-class devices resolve to `supermma` `[QVAC29-NV-CUBLASDX]`.

- **General CUDA packaging:** `qvac-fabric`'s upstream CMake default includes `103-real` on CUDA 12.9+ `[QVAC29-FAB-CMAKE]`, but `qvac-registry-vcpkg`'s x64 recipe overrides it to `75-virtual;80-real;86-real;89-real;90-virtual;120a-real` (noting a 190 MB npm package ceiling) `[QVAC29-VCPKG-PORT]`. Retained `90-virtual` PTX permits driver JIT on B300 `[QVAC29-NV-BWCOMPAT]`, so execution does not necessarily fail, but startup JIT cost and absent SM103 cubins remain hidden until checked with `cuobjdump --list-elf` / `--list-ptx`.
- **NVFP4 / MXFP4 CUTLASS path:** `ggml-cuda-cutlass` clears inherited `CUDA_ARCHITECTURES` and compiles only `sm_120f` and `sm_121f`; `mmq-cutlass.cu` hardcodes `cutlass::arch::Sm120`; `common.cuh` intentionally sets `GGML_CUDA_CC_BLACKWELL = 1200` and gates both weight repacking (`ggml-cuda.cu`) and 4-bit MMQ activations (`mmq.cu`) on `blackwell_mma_available(cc)` `[QVAC29-FAB-CMAKE]` `[QVAC29-FAB-COMMON]` `[QVAC29-FAB-CUTLASS]` `[QVAC29-FAB-CUDA]` `[QVAC29-FAB-MMQ]`. Lowering `1200` to `1030` would select the wrong instruction family. B300 requires an independent `sm_103a` `tcgen05` translation unit plus a per-device capability table.
- **Quantized KV-to-FP16 scratch conversion:** QVAC defaults GPU KV caches to `q8_0` when Flash Attention is enabled `[QVAC29-QVAC-LOADFIT]`. Outside vector-kernel shapes (`fattn.cu`), Fabric dispatches `fattn-mma-f16.cuh` (`need_f16_K = need_f16_V = true`) and materializes entire non-F16 K and V views into FP16 scratch `[QVAC29-FAB-FATTN]` `[QVAC29-FAB-FATTN-F16]` `[QVAC29-FAB-FATTN-COM]`. For non-aliased K and V views of `32,768` positions × `8` KV heads × `128` elements, that scratch footprint is `32,768 × 8 × 128 × 2 × 2 = 134,217,728` bytes (**128 MiB** before 128-byte alignment padding; 64 MiB if `V_is_K_view` aliases K). Fabric's experimental FP8 Flash Attention kernel (`GGML_CUDA_FA_F8=1`) defaults off, caches the env var once per process, excludes `q8_0`, and requires `D ∈ {128, 256}`, `≥128` query rows and KV length divisible by 64 `[QVAC29-FAB-FATTN-F8]`.
- **Multi-GPU collectives:** On Linux, Fabric chains `nccl -> internal -> butterfly` `[QVAC29-FAB-CUDA]`, where the internal CUDA all-reduce supports only `n_devices == 2` `[QVAC29-FAB-ALLREDUCE]`. Because shipped builds omit NCCL, 4- and 8-B300 tensor splits fall through to the generic meta-backend reduction and force CPU sampling `[QVAC29-FAB-CTX]` `[QVAC29-QVAC-DOC-MGPU]`.

## QVAC Grid B300 comparison (4× and 8×B300)

In contrast to QVAC Fabric, Tether's separate C++20/LibTorch server **QVAC Grid** (`tetherto/qvac-grid@81896666`) ports SGLang's scheduler, radix prefix cache, speculative decoding and multi-GPU collectives without Python in the serving process, ships AOT `sm_103a` kernel packages built via `cmake --preset release-sm103`, disables driver PTX JIT (`CUDA_DISABLE_PTX_JIT=1`), and runs Python-DSL compilers (Triton, TileLang, CuTe DSL, FlashInfer, DeepGEMM) in a separate compile sidecar `[QVAC29-GRID-README]` `[QVAC29-GRID-RUN]` `[QVAC29-GRID-BUILD]`.

| Model | QVAC Grid SM103 package | B300 GPU counts | Key documented defaults |
| --- | --- | --- | --- |
| DeepSeek V4.1 Flash | `sm103/deepseek_v41_tp4`, `sm103/deepseek_v41_tp8` | 4 or 8 | 4 GPUs: TP4, 128 running, `mem=0.90`; 8 GPUs: TP8/DP8/EP8, 256 running, `mem=0.72`; TRT-LLM MXFP4/NVFP4 experts, DSpark, 524,288 ctx, FA4 vision via sidecar |
| GLM-5.3-Flash | `sm103/glm5_next` | 4 or 8 (TP2 optional) | DP4/EP4 or DP8/EP8, 128 running, 262,144 ctx, 4M KV tokens/worker, DFLASH + ReplaySSM `nv_cutedsl` KDA verify, TRT-LLM DSA/MoE, CuTe DSL NVFP4, prefix cache off |
| GLM-5.3 | `sm103/glm_moe_dsa` | 8 | TP8/DP8/EP8, 256 running, 524,288 ctx, `mem=0.71`, NEXTN 6 steps top-k 1, `flashinfer_trtllm` MoE, `deep_gemm` FP8, `dsa` attention, eager prefill |

These are publisher-documented defaults, not reproduced B300 measurements in this atlas. Compare QVAC Grid against KServe-deployed vLLM `v0.36.0` and SGLang `v1.0.1` only at matched checkpoint revision, weight/KV precision, tokenizer/template, prefix-cache setting and speculation policy.

## Independently verified CPU reproductions

Running `python3 -B spec-runtime/tests/check_qvac_b300.py --qvac <pinned-4c2e7dc0-tree>` on this host (`Apple clang 21.0.0`, C++20; `Node v26.8.1`) compiled the unmodified `MultiRequestBatcher.cpp` + `perSeqCeiling` and ran the unmodified `printSummary` from `multiGpuBenchmark.js`:

1. **Water-filling mixed-step co-scheduling** (31 active decoding streams + 1 arriving 4,096-token prompt):
   - `(n_batch=512, n_ubatch=512)` -> `31` decode + `481` prefill = `512` tokens (`481/512 = 93.95%` wall time prorated to prefill in aggregate stats `[QVAC29-QVAC-CBS]`).
   - `(n_batch=512, n_ubatch=128)` -> `31` decode + `128` prefill = `159` tokens.
   - `(n_batch=2048, n_ubatch=512)` -> `31` decode + `512` prefill = `543` tokens.
2. **Fixed per-sequence KV ceiling** (`131,072` total context cells, 6,000-token prompt, all other slots empty): accepted at `parallel=8` (`16,384`/slot), rejected with `ErrTokensTooLarge` at `parallel=32` (`4,096`/slot).
3. **Multi-GPU benchmark baseline bug** (`multiGpuBenchmark.js`): when single-GPU mode fails and is skipped, `printSummary` labels `results[0]` (Layer parallelism) as `"Relative to single GPU:"` and prints Tensor parallelism deltas against Layer parallelism `[QVAC29-QVAC-MGBENCH]`.

## Roadmap and B300 verification protocol

Follow the eight-phase improvement sequence and five-step hardware qualification protocol documented in full in [spec-runtime/research/engines/qvac.md](../spec-runtime/research/engines/qvac.md#3-implementation-roadmap-and-b300-experiment-protocol):

1. **Verify placement and binaries:** enforce strict GPU placement (no silent CUDA -> Vulkan -> CPU fallback), capture `cuobjdump --list-elf` / `--list-ptx`, UUIDs, offloaded layers, KV dtype, selected kernels and active collective backend.
2. **Control workloads and ceilings:** sweep `1, 8, 32` clients (then `64, 128` where memory permits) over `512`, `4,096`, `32,768` inputs with `256` output budgets plus mixed decode+long-prompt arrivals; hold per-request logical context fixed for equal-service runs and run fixed-memory capacity sweeps separately with explicit rejection counts.
3. **Isolate serving layers:** separate native addon, SDK and HTTP; test `kvCache: false`, unique keys, repeated turns and contended key `A/A/A/A/B`; separate cold start from warmed steady state.
4. **Measure user-visible goodput:** report p50/p95/p99 TTFT, ITL and E2E, output tokens/s/GPU, errors, cancellations and joint-SLO goodput using per-request observed timestamps rather than token-prorated mixed-step aggregate TTFT.
5. **Profile and change one factor at a time:** use Nsight Systems for CPU gaps, disk saves, synchronization and collectives, and Nsight Compute for HBM traffic, L2 hit rate, Tensor Core utilization, occupancy and register spills; require output parity for exact refactors and a declared quality gate for quantization.
