[Home](../../README.md) · [Device targets](device-selection.md) · [MoE research](../../research/frontier/moe.md)

# Which GPU paths can enter a plan?

Design review · 15 December 2026 · These are document and arithmetic checks. No target binary was assembled, launched or profiled here.

**Keep instruction-specific code inside the device provider.** Three mistakes can survive ordinary C++ review. An allocation result is never read, a pointer lacks the address space the instruction requires, and comments misidentify scale operands. The common plan describes logical operands, layout versions, permitted rounding, synchronization and fallback semantics.

## B300 instruction audit

| Proposal | Disposition and evidence |
| --- | --- |
| Gate all variants on a numeric architecture ≥ 1000 | Insufficient. Record the full binary target and required features. [PTX 9.5, §9.7.18 and target tables](https://docs.nvidia.com/cuda/parallel-thread-execution/index.html) distinguish architecture and family features. For B300 qualify the K=96 FP4 form on `sm_103a`. A generic SM10x check cannot grant that capability. |
| Ban W8A8-INT8 recipes on B300 because of a 24× penalty | Reject that ratio as an unmeasured generalization. [PTX, tcgen05.mma target notes](https://docs.nvidia.com/cuda/parallel-thread-execution/index.html#tcgen05-mma) exclude `sm_103a` from `.kind::i8`. Disable that instruction variant. Evaluate any alternative integer or dequantization path under its own arithmetic and performance contract. |
| Use `ld.global.nc.L1::evict_last` for streaming | [PTX §§9.7.9–10](https://docs.nvidia.com/cuda/parallel-thread-execution/index.html) describe a noncoherent read path and a preference for retention. Restrict its inputs to read-only data during that kernel. A cache hint supplies no synchronization with concurrent KV writes. |

### Tensor memory ownership

The constructor directs the allocation result into a CTA shared-memory slot. Its member stays zero. The destructor attempts to deallocate address zero, which is invalid unless it names a matching live allocation. A first allocation at zero could conceal the defect.

Use a collective protocol derived from [PTX §9.7.18.7.1, table 58](https://docs.nvidia.com/cuda/parallel-thread-execution/index.html). For the nonexclusive group-one form shown, validate a power of two from 32 to 512 columns before launch. Multiple allocations within a CTA may only stay equal or shrink. Designate one complete warp with uniform arguments. Publish the weakly written shared result through CTA synchronization and read the actual base. Keep CTA group consistent throughout the kernel. Relinquish allocation rights only after the final allocation. Track completion of asynchronous matrix, load and store operations plus all consumers before collective deallocation. A compiler memory clobber cannot establish those dependencies.

**Test.** Hold two disjoint 64-column allocations live, stamp each with distinct values, finish all reads, release the second and recheck the first before its release. Instrument actual addresses and lifecycle events. Exercise final partial tiles with all issuing lanes participating. Reject invalid column counts or divergent schedules in planning. A two-CTA variant needs peer participation and its own synchronization proof.

### Reduction address and rounding

The proposed vector width and intermediate precision are consistent with [PTX multimem semantics](https://docs.nvidia.com/cuda/parallel-thread-execution/index.html#data-movement-and-conversion-instructions-multimem-ld-reduce-multimem-st-multimem-red). Two packed BF16 pairs occupy eight bytes. The FP32 qualifier changes intermediate accumulation. Four BF16 results still cross the boundary to RMSNorm. Compare against a reference that rounds at exactly that point. A fused implementation retaining FP32 to normalization needs separate numerical approval.

A plain symmetric VA is insufficient. Following the [NCCL 2.32 device example](https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/usage/deviceapi.html), probe multicast support, register matching windows, request LSA multimem and barriers, derive a multimem pointer for the team and offset and validate alignment and extent. Give every output element a writer or have each rank produce a separate local result. Enforce producer readiness and completion before reuse across all ranks. An acquire load alone neither distributes results nor establishes that lagging peers have arrived. Cover unaligned tails with a qualified alternative. Test delayed peers, empty contributions and replay after registration generation changes. [Turning off graph mixing](https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/env.html#nccl-graph-mixing-support) restricts supported overlap. Reject it as a fleet default.

## MI355X instruction audit

### Packed scaled matrix operands

The literal controls 4, 4, 0, A-scale, 0, B-scale are plausible for FP4 on both sides, selecting the first byte of each scale word. The comments are wrong. [AMD's builtin guide](https://rocm-handbook.amd.com/projects/amd-rocm-optimization-guide/en/develop/compiler-builtins/cdna/cdna4-dense-mfma-builtins.html) gives the order as CBSZ, BLGP, selector A, scale A, selector B, scale B. [CDNA4 ISA §§7.1.5–7.1.6](https://www.amd.com/content/dam/amd/en/documents/instinct-tech-docs/instruction-set-architectures/amd-instinct-cdna4-instruction-set-architecture.pdf) distinguishes ABID scale enablement from format selection.

One A row has four groups of 32 K elements. A 16 × 128 FP4 tile uses 1,024 bytes, hence 16 useful bytes per wave64 lane. [Clang's published signature](https://clang.llvm.org/docs/AMDGPUBuiltinReference.html) takes eight 32-bit integers per input, while the AMD guide describes four for FP4. Probe the actual frontend and inspect the register tuple. Never infer a 32-byte global load from a 32-byte compiler argument. Initialize unused carrier bits and enforce bounded reads.

**Exact fixture.** All payloads equal one, C is zero. Along K, use real A scales 1, 2, 4, 8 and B scales 8, 4, 2, 1. Each output must be 1,024. Reversing only B gives 2,720. Add a nonuniform row and column test, poisoned unused bytes and offsets 31/32 and 95/96. When testing NVFP4 separately, retain its 16-element scale groups and global factors. A shared E2M1 payload cannot identify its scale convention.

### What the swizzle proves

A 16-byte vector spans four 4-byte banks. For a fixed 256-byte row the proposed XOR permutes 16-byte groups. At column zero rows 0 and 8 both begin at bank zero. A conflict depends on which lanes issue together and their distinct addresses. [AMD's four-phase read analysis](https://rocm.blogs.amd.com/software-tools-optimization/cdna4-gemm-kernels/README.html) shows why the actual lane map matters.

[CDNA4 ISA §9.1.9](https://www.amd.com/content/dam/amd/en/documents/instinct-tech-docs/instruction-set-architectures/amd-instinct-cdna4-instruction-set-architecture.pdf#page=91) allows direct buffer DWORDX4 loads. The destination includes a wave-uniform M0 offset and 16 bytes times lane ID. A per-lane XOR cannot be written into M0. Derive the producer's global gather order or change the reader mapping. Verify every coordinate, tail mask, wait and barrier. Derive hazards from the exact producer and consumer instructions before accepting a fixed wait count. Measure paired waves against a single pipeline at equal work. [AMD's occupancy guide](https://rocm.blogs.amd.com/software-tools-optimization/occupancy-math-mi355x/README.html) gives 512 vector register entries per SIMD. At 64 lanes × 4 bytes that is 128 KiB per SIMD, 512 KiB per four-SIMD CU.

## Library dispatch and release conditions

- **TGV.** A [closed SGLang issue](https://github.com/sgl-project/sglang/issues/34340) reports TGV and a separate MoE finalizer problem on B30Z SM103, branch 6c7498113, FlashInfer 0.6.15.post1. Treat this as a regression fixture. Verify both operations independently on the selected B300 stack in eager and captured modes. Require actual kernel names, launch counts, bounded completion and matching outputs. Avoid extrapolating the issue to current releases.
- **AITER.** The [C++ MHA support matrix](https://github.com/ROCm/aiter/blob/main/op_tests/cpp/mha/README.md) lists BF16 192/128 assembly on MI300/325 and MI350/355 with mask restrictions and without bias, dropout or sliding windows. Probe unequal Q and KV lengths. [AMD's ROCm 7.2.4 FlyDSL study](https://rocm.blogs.amd.com/software-tools-optimization/accelerating-llm-inference-on-amd-gpus-with-low-latency-gemms/README.html) reports average 1.64× over the fastest of three baselines across 32 K=7,168 shapes, 1.79× in the small-M subset. Retest each actual local shard and include Split-K reduction and scratch.
- **CDNA3.** [HIP's FP8 table](https://rocm.docs.amd.com/projects/HIP/en/latest/reference/fp8_numbers.html) distinguishes FNUZ on CDNA3 and OCP on CDNA4. OCP negative zero encoded as 0x80 collides with FNUZ NaN. Compare all 256 codes, effective scales, saturation and nonfinites through a decode and re-encode reference. Preserve a wider fallback if the requested semantics cannot be met. [AMD lists MI325X with HBM3E](https://rocm.docs.amd.com/projects/ai-ecosystem/en/latest/optimization/workload-optimization.html). Budget reported usable bytes instead of interpreting advertised GB as GiB.
- **TP reductions.** [AMD's QuickReduce study](https://rocm.blogs.amd.com/artificial-intelligence/quick-reduce-2/README.html) reports 4.14×, 3.43× and 1.52× FP4 over RCCL at 1 GB for TP2/4/8. The TP8 crossover is around 4 MB. A universal 512 KB switch fails this evidence. Treat lossy transport as a distinct model variant subject to router, output and quality checks.
- **EP and deployment.** [DeepEP upstream](https://github.com/deepseek-ai/DeepEP) lists runtime DeepJIT, CUDA 13.1+, NCCL 2.32.3+, Python and PyTorch. Its dispatch and combine consume SMs. Verify dependency closure before committing to a small compiler-free C++ image. [ROCm DeepEP](https://github.com/ROCm/DeepEP) identifies preliminary support and MI308X/MI300X. Require independent MI355X qualification. Use [MoRI](https://github.com/ROCm/mori) and RCCL as AMD controls. Freeze host graph selection as the shared baseline and probe optional conditional execution per installed stack.

If any fast path fails qualification, rerun with a semantically valid fallback or mark the configuration unsupported. A cross-rank failure after submission invalidates the epoch. Never change collective protocol on one rank to rescue a running step.

## Set a high bar for assembly

Use the instruction-level review as the counterexample set for the proposed NVIDIA and AMD snippets.

Start at the critical path of a serving trace. If a candidate occupies 8% of serial step time, a 1.5-fold speedup there changes total throughput by at most 1 / (0.92 + 0.08 / 1.5), about 2.74% under fixed work. Recompute the bound for exposed time when overlapping kernels. This example is illustrative.

### The experiment that can justify an ISA path

Compare a tuned library, a compiler-generated tiled kernel, intrinsics and a narrowly scoped instruction sequence. Keep data movement, layout and math fixed while isolating the instruction change. Save the original dependency stall, expected instruction schedule and measured counter difference. On NVIDIA inspect final SASS after PTX lowering. On AMD inspect the gfx950 disassembly and wait instructions. Record registers, spills, barriers and synchronization scope. Repeat after changing compiler versions and surrounding fusion, since register allocation can change outside the edited region.

Require a target guard, tested unsupported case, declared memory effects, complete lane participation where required, numerical and lifetime equivalence, and a fallback. Requalify on a compiler or library change. Remove the specialization if the compiler closes the gap. A whole-kernel rewrite needs evidence that scheduling across a larger region remains the limiting factor. AMD's published HIP tuning used intrinsics and inline assembly without requiring a fully handwritten kernel. [K16](https://rocm.blogs.amd.com/software-tools-optimization/cdna4-gemm-kernels/README.html)

### Test placement before rewriting arithmetic

AMD reports that deliberately placing weights across dies in its MI355X GPT-OSS-120B megakernel case increased token time about 28% with the same binary and output. This comparison concerns local versus forced remote placement. It does not predict gains from changing the platform's partition mode. Record memory locality and count physical GPUs separately from logical partitions. [K18](https://rocm.blogs.amd.com/software-tools-optimization/megakernel-intro/README.html)

### A third-provider acceptance test

Assume a provider with a different lane width, no graph replay and only an ordinary matrix multiply. It must still be able to declare a legal unfused plan with explicit copies, bounded scratch and ordered completion for supported cases. A required primitive it cannot express yields a named rejection. If porting it requires editing queue policy or making a physical page address part of model semantics, the abstraction has failed.
