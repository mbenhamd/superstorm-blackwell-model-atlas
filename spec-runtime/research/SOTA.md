[Home](../README.md) · [Failure cases](../tests/conformance/failures.md) · [Evidence register](SOURCES.md)

# Which improvements would justify a new engine?

**December 29 · [72-hour vLLM & SGLang main deltas for B300](frontier/dec29-72h-b300-deltas.md).** Diff-verified runtime-contract summary of 536 upstream `main` commits (`0/193` in `vLLM v0.36.0`, `0/343` in `SGLang v1.0.1`) covering exact SM103 dispatch guards, SGLang CUDA ≥ 13.0 / `cutlass` SM10x removal and DSA CLI breaks, vLLM Kimi K3 MXFP4 default-on flip and MLA+DCP RoPE fix, non-causal NVFP4 KV `trtllm-gen` control updates, and two new architectures (`MiniCPMO5_5`, `Magi2BasePipeline`). Full commit registry in `reports/dec-29-72h-b300-engine-optimizations.md`.

**December 29 · [ScaleShift NVFP4 KV decode & fused speculative verification on B300](frontier/scaleshift.md).** Source-verified assessment of `arXiv:2612.20134v1` and `bosungan/ScaleShift@7bae98d8` (B200-only baseline; upstream rejects speculation) plus a six-phase vLLM `v0.36.0` port and fused causal verifier mapped to Sillage contracts (`DEC-01`–`DEC-04`, `POL-01`, `CAP-01`, `RET-*`), Qwen3.8-27B 64K/B=32 bandwidth floors (`14.50 / 19.33 / 38.65 ms` at `8 TB/s`) and mandatory KServe controls. [Six-test CPU reference suite](../tests/check_scaleshift_verify.py) · [B300 CUDA qualification](../runtime/providers/cuda/b300.md).

**December 29 · [QVAC, QVAC Fabric and QVAC Grid on B300](engines/qvac.md).** Source audit and two-pass recheck of `tetherto/qvac` (`4c2e7dc0` / `@qvac/fabric 0.42.0` refresh), `qvac-fabric`, `qvac-registry-vcpkg` and `qvac-grid` (`81896666`). Identifies SM103 vs SM120 CUDA/CUTLASS gaps, fixed `C/N` KV ceilings, synchronous decode/persistence bottlenecks, 128 MiB quantized-KV FP16 scratch conversion, and QVAC Grid's dedicated SM103 B300 packages. [Offline and pinned-source CPU checks](../tests/check_qvac_b300.py) · [B300 CUDA qualification](../runtime/providers/cuda/b300.md).

**December 28 · [KV cache decisions on eight B300s](frontier/b300-kv.md).** First check [whether a burst destroys reuse](frontier/prefix-thrashing.md). Compare [Atrium for idle history](frontier/atrium.md), [UnifiedSparse for live sparse KV](frontier/unifiedsparse.md) and [RetroInferV2 for approximate attention](frontier/retroinfer.md). The [host checks](../tests/check_kv_pooling.py) recalculate the comparisons.

**December 28 · VelServe.** [Audit the scheduling rule and capacity claims](frontier/velserve.md). The [bundled-token comparison](frontier/serving-under-load/LLM-serving-explorer.html#bundles) shows how the same client pauses can pass or fail a 90% target.

**December 28 · Mixed traffic.** [Compare the first token with the longest streaming pause](frontier/serving-under-load/README.md) in 12 historical runs. The [source review](frontier/serving-under-load/evidence.md) identifies current controls and the evidence needed before changing admission.

Read the December release controls, [new paper comparisons](frontier/README.md), the [primary-source deep research audit](frontier/deep-research-2026.md) and the [vLLM/SGLang CI and agentic safeguards comparison](engines/ci-agentic-safeguards.md) alongside these original hypotheses.

The strongest research opportunity is to make the cost of resuming a session visible **before** committing resources to the next mixed batch. A prefix length hides replay, temporary memory, numerical lineage and the cost of displacing other sessions. The second opportunity is to specialize distributed execution using observed traffic skew while proving capacity independently of the prediction. Both proposals face serious competing explanations.

See the [fleet registry review](engines/registry-matrix.md) and the [research experiments](frontier/fleet.md) for later checkpoint-specific evidence.

## Test the strongest existing mechanism

| P0 | Existing capability to beat | Proposed improvement | Outcome that would change the decision |
| --- | --- | --- | --- |
| A · Long sessions | [SGLang reservation](engines/sglang.md), [vLLM recovery](engines/vllm.md), sticky routing and [published retention policies](../bench/agent-study.md) | Compare recoverable boundaries by state group. Price private replay, shared eviction and admission jointly. | An existing timeout or routing policy captures the gain. Simplify retention and keep the accounting needed for safety. |
| B · Mixed load | [vLLM waiting window and async steps](engines/vllm.md), [SGLang overlap](engines/sglang.md) | Choose a legal step from exposed group time, service deadlines and a bounded bypass budget for cold rows. | The gain disappears under the same eager kernels or appears only with a slower offered stream. Test an extension or reject the gain. |
| C · Eight-GPU MoE | [Current vendor paths](../bench/moe-study.md), tuned fixed placement and overlap | Select an eligible plan by earlier skew, fan-out and phase. Use separate bounds for transfer, expert input and return. | A fixed robust choice matches the selector after communication, graph switching and placement costs. Remove online adaptation. |
| D · Onboarding | Existing native stacks and [graph partitioning](engines/native-models.md) | Share semantic contracts, importer checks and shape fixtures. Specialize only the lowering and capability envelope. | The common graph forces a central scheduling edit for known semantics, or a supported plugin qualifies faster at equal scope. Revise the boundary. |

## Identify where any gain came from

Start with equal semantics and resources. Tune the incumbent. Change a single policy using an incumbent extension where possible. Then test the same policy with a richer resource contract. Finally enable specialized kernels and integrated routing separately. Keep every stage and record where an earlier extension could not express an invariant. If a stage cannot be built, report the missing comparison explicitly.

**The intercept matters.** A positive retention result on a cold-router baseline is weak. Start with sticky routing and an eligible session-aware cache. A new expert exchange must beat the best eligible transport already selected by the installed engine. Onboarding must include correctness on both devices, cold compilation, failure handling and review time for each competitor.

## A concrete research bet

Use a short candidate list of resume boundaries and legal chunk sizes. Calculate each option's per-rank commitments. Reject unsafe choices first. For feasible options estimate total request-delay reduction over a fixed horizon, with a penalty for unfinished work. Enforce freshness and admission constraints separately. Freeze one selection before any rank issues work. The core design question is whether information exchanged across scheduler, state and provider boundaries is worth its own collection and synchronization cost.

Cross retention and admission in a [factorial study](../bench/agent-study.md). Run fixed versus adaptive [transport selection](../runtime/collectives/fabric.md) under identical routing, then with real generation. Check extension speed with an [unseen revision](../models/onboarding.md). A paper's strongest number supplies a hypothesis and a control. Only the [locked local comparison](../bench/QUALIFICATION.md) can establish a win for this workload.

## What would justify a native worker?

A C++ worker takes on three separable responsibilities. It decides when a prefix is worth keeping, which implementation can run a batch safely, and how to bind a model to a device. Each decision has an existing control. Compare on the same board with the same model revision, numerical contract, memory ceiling, request trace and tuning budget. These are proposed experiments. No measurements are available.

### NVIDIA TensorRT-LLM separates reuse from prediction

The [1.3.0 KV cache guide](https://nvidia.github.io/TensorRT-LLM/1.3.0/features/kvcache.html) distinguishes physical block reuse from the scheduler’s estimate of reusable tokens. That estimate can reduce token charges and defer duplicate requests during their first context chunk. The guide also describes copying a partially matched block when another request still uses it.

**Borrow the distinction.** Keep estimated savings in the scheduling decision. Only a successful lease can authorize reads. Debit any copy, replay and waiting time to the request that needs it.

**Control on B300.** Where supported, run reuse off with estimates off, then reuse on with estimates off, then both on. Send two requests sharing a prefix, first simultaneously and then after the first request completes. Move their divergence from one token before a block boundary to the boundary itself. Mix in unrelated cold requests. Record duplicate prefill positions, copied bytes, first-token latency by class and completed coding sessions per GPU-hour. If the third configuration closes the gap, the case for replacing the scheduler weakens.

### AMD ATOM tests whether a plugin suffices

In the [ATOM plugin at 1eed915](https://github.com/ROCm/ATOM/blob/1eed915de35b196b92124979ec36b017427b1351/docs/vllm_plugin_backend_guide.md#L10-L18), vLLM retains scheduling and cache management while ATOM supplies model and attention implementations. The [attention guard](https://github.com/ROCm/ATOM/blob/1eed915de35b196b92124979ec36b017427b1351/atom/model_ops/base_attention.py#L594-L632) rejects multi-element FP8 scale inputs on a unified attention path that can represent only one scale per tensor.

**Borrow the refusal rule.** Make scale granularity, layout and query length part of provider eligibility. Test a batch with deliberately unequal token scales. Force the preferred kernel out of eligibility. Require an equivalent fallback verified against a reference, or refusal before submission. Constant scales alone could hide a faulty fallback.

**Control on MI355X.** Compare tuned vLLM, the same compatible vLLM build with ATOM, and the proposed worker. Record the actual kernels and intermediate conversions. Repeat an eight-rank mixture-of-experts run with fixed placement and replayed routing skew. If collective waits dominate, a better local kernel offers little evidence for replacing orchestration.

### Modular MAX tests the cost of portability

MAX’s [session API](https://max.modular.com/stable/api/python/generated/max.engine.InferenceSession/) separates compilation from binding weights. Its [gfx950 latent attention kernel](https://max.modular.com/stable/api/mojo/nn/attention/gpu/amd_structured/mla_decode/) reads values from key storage in shared memory under explicit aliasing constraints. Keep such constraints inside the target plan. Invalidate bound state when weights change, even if the compiled artifact remains compatible.

**Control the onboarding clock.** Give both teams the same unseen checkpoint and acceptance suite. Separate engineering hours, cold compilation, rebinding and time to passing results on both targets. Include work on specialized kernels. [MAX’s serving requirements](https://max.modular.com/stable/system-requirements/) cite recurring checks on B200 and MI355X. Its [GPU programming list](https://max.modular.com/stable/gpu/hardware-compatibility/) includes B300. Verify the exact serving combination before scoring. Mark unsupported cells explicitly and keep performance results separate by device.

## December controls that raise the bar

Use the [vLLM 0.35.0 release](https://github.com/vllm-project/vllm/releases/tag/v0.35.0) and [SGLang 1.0.0 release](https://github.com/sgl-project/sglang/releases/tag/v1.0.0) as reference points for this review. Their exact source pins are recorded in the [source register](SOURCES.md). Benchmark the company's deployed versions separately. A release announcement supplies a candidate control. Confirm the installed image, accepted flags, actual backend and workload eligibility before reporting it.

### Joint accounting already exists upstream

SGLang 1.0 describes an experimental unified memory pool for hybrid and sliding-window models. Its [layout planner change](https://github.com/sgl-project/sglang/pull/48012) documents a practical failure of separate pricing rules. An admission could appear feasible yet the allocator could refuse it, require an unpriced move, or mishandle the pins of a host restore. The replacement uses the same planned layout to answer capacity and execution questions. It also distinguishes a temporarily busy system from a request that cannot fit.

A [second change](https://github.com/sgl-project/sglang/pull/49966) combines parts with different geometries when lifetime and allocation unit match. An indexer and a latent row can share an allocation decision. A sliding window, partial index group and recurrent boundary may still have different release conditions. Derive the component grouping from their actual lifetimes.

On eligible systems, vLLM documents [extensible KV storage](https://docs.vllm.ai/en/v0.35.0/api/vllm/v1/worker/extensible_kv_cache/) with a final commit after warmup. That handles a different opportunity from reusing live scratch during later changes of phase. Compare both against [whole-extent remapping](../runtime/lib/state/vmm.md) and a pre-backed shared arena.

**Implication.** A heterogeneous cache and a unified capacity query alone are weak reasons to replace an engine. The remaining research question is whether a single bounded quote can coordinate a legal restore, its displaced session cost, the actual padded execution shape, the rank group's peak and visible delivery commitments. Instrument an incumbent approximation first.

### Three shortcuts in the proposed tournament

| Weak control | Stronger control and interpretation |
| --- | --- |
| Python versus native endpoint | Both release notes describe Rust serving capabilities. SGLang's is experimental. Keep an eligible native front end, equal rendering and an identical model worker as a separate matched arm. An endpoint gain need not require changing the engine. |
| Fixed speculation only | SGLang's [current adaptive documentation](https://github.com/sgl-project/sglang/blob/main/docs/docs/advanced_features/adaptive_speculative_decoding.mdx) describes batch-range acceptance tracking, hysteresis and prebuilt graph tiers for EAGLE/EAGLE3 with top-k one. Other settings can revert to static. Verify the pinned image and method before using it. Keep native MTP and DSpark comparisons distinct. |
| One generic attention or MoE backend | vLLM's release lists specialized GLM-5.3-Flash, HiSparse, Kimi and AMD paths. SGLang exposes out-of-tree hooks for attention, linear state, expert execution and storage. Confirm which path actually executed. GB300 results cannot stand in for the site's B300, and gfx942 results cannot qualify gfx950. |

The SGLang release also separates several kernel packages. Obtain image and library receipts. A missing optional kernel or a rejected deprecated flag can dominate an otherwise fair comparison. Preserve the refusal and the corrected rerun as separate attempts.

### When to continue the native worker

For a fixed trace, compare the tuned baseline, an existing extension, the same extension supplied with offline perfect information as a diagnostic, then a constrained native planner using only information available at decision time. If even perfect information cannot close a useful part of the gap, the issue is elsewhere. If the extension captures the gain at equivalent risk and effort, preserve it as a production option. If it cannot express the necessary cross-rank or state contract, name the exact missing operation and test the smallest native boundary that supplies it.
