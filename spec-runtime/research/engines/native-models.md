[Fleet](../../models/fleet/README.md) · [vLLM and SGLang](model-dispatch.md) · [Registry coverage](registry-matrix.md) · [Other engines](../SOTA.md)

# TensorRT-LLM and llama.cpp through the same Gemma operation

Use [20 and 21](../../models/fleet/gemma.md) as the motivating pair. The source paths below show how other projects express the same mathematical dependency. The TensorRT-LLM example concerns the text decoder. The llama.cpp example concerns a GGUF graph. Neither proves end-to-end loading of the original conditional-generation FP8 artifacts.

## TensorRT-LLM · a sequence of eligibility tests

At commit [a7812de81](https://github.com/NVIDIA/TensorRT-LLM/commit/a7812de81ff23e6357f3bec1295d2b13875bccef), [AutoModelForCausalLM._resolve_class](https://github.com/NVIDIA/TensorRT-LLM/blob/a7812de81ff23e6357f3bec1295d2b13875bccef/tensorrt_llm/_torch/models/modeling_auto.py#L19-L60) starts from the architecture, handles encoder-only mode, can rewrite for an Eagle draft, and can honor a separate model target before normal registry lookup. Trace this effective class. A caller logging only the requested architecture will miss a change of implementation.

The [Gemma4 causal entry](https://github.com/NVIDIA/TensorRT-LLM/blob/a7812de81ff23e6357f3bec1295d2b13875bccef/tensorrt_llm/_torch/models/modeling_gemma4.py#L1612-L1626) has a [weight mapper](https://github.com/NVIDIA/TensorRT-LLM/blob/a7812de81ff23e6357f3bec1295d2b13875bccef/tensorrt_llm/_torch/models/checkpoints/hf/gemma4_weight_mapper.py#L307-L325) that can provide a missing V entry from the K entry when the full layer has `attention_k_eq_v`. It maps selected scale and bias suffixes and uses `setdefault`. This is a dictionary alias at that point. Actual physical duplication depends on subsequent packing. An explicit different V entry should trigger a provenance check in our importer.

The [split preparation](https://github.com/NVIDIA/TensorRT-LLM/blob/a7812de81ff23e6357f3bec1295d2b13875bccef/tensorrt_llm/_torch/models/modeling_gemma4.py#L686-L699) applies V normalization on the raw branch before the K transform. The [fused eligibility test](https://github.com/NVIDIA/TensorRT-LLM/blob/a7812de81ff23e6357f3bec1295d2b13875bccef/tensorrt_llm/_torch/models/modeling_gemma4.py#L574-L615) checks properties including backend, rotary representation, table shape, contiguity, head width, scale shapes and epsilons. It also distinguishes a backend consuming FP8 Q from paths consuming BF16 Q with an FP8 cache.

**Design implication.** Keep output types per edge. A single `fp8_attention` flag cannot encode these alternatives. A legality record should explain each required predicate, the selected output contract, and the next legal fallback. Test by changing a single epsilon or table stride without changing the model name. The old fused proof must no longer apply.

## llama.cpp · dependence on the actual graph

At [b13304](https://github.com/ggml-org/llama.cpp/releases/tag/b13304), the [architecture mapping](https://github.com/ggml-org/llama.cpp/blob/2dbf557c41a1969a54e1118c9db61c1617ad84b1/src/llama-model.cpp#L168-L171) selects separate Gemma4 and assistant builders. The [attention graph](https://github.com/ggml-org/llama.cpp/blob/2dbf557c41a1969a54e1118c9db61c1617ad84b1/src/models/gemma4.cpp#L310-L351) has three relevant paths. A fused projection can provide Q, K and V slices. A separate path can use K as raw V when V projection is absent. A layer that owns no KV can read a previous cache. Raw sharing immediately branches into learned K normalization with rotation and separate V RMS normalization.

A [row-pruning condition](https://github.com/ggml-org/llama.cpp/blob/2dbf557c41a1969a54e1118c9db61c1617ad84b1/src/models/gemma4.cpp#L220-L242) is particularly informative. It checks where a KV-sharing suffix begins and whether downstream outputs need other positions. Both Red Hat 31B rows report `num_kv_shared_layers=0`. Sharing a projection within a layer does not activate this suffix condition. Applying suffix pruning to them merely because `attention_k_eq_v` is true would use the wrong proof.

## A four-engine experiment that could reject the proposal

| Variant | What to keep equal | What could defeat it |
| --- | --- | --- |
| Existing vLLM and SGLang paths | [Trace the actual packed weights and scales](model-dispatch.md), full/sliding mix, dtype, same artifact and target | An incumbent already removes duplication during compilation or wins using a wider GEMM |
| TensorRT-LLM selected region, when eligible | Check actual backend, Q/K/V types, fused guard results and decoder contract | A different quantizer or wrapper requires a separate control |
| llama.cpp graph comparison | Match projection semantics and compare the intermediate DAG. Treat GGUF conversion as a different artifact unless demonstrated lossless. | An engine comparison confounds pack, numerical method, frontend and scheduling |
| Proposed C++ provider trial | One raw K projection, two contributions, two transforms, correct adapters, one logical append per branch | Additional writes, synchronization, reduced tile utilization or an incompatible LoRA path erase the benefit |

For the ten global layers at TP1, a duplicated FP8 projection of 5,376 × (4 × 512) bytes per layer corresponds to **105 MiB** before scales. This is a conditional weight difference. It says nothing about eliminating stored V rows. Check weight storage, dynamic bytes, intermediate scratch, per-rank replication and system throughput separately. Compare the hot region on common hardware and the complete deployment only where exact feature and numerical matching can be shown.

## ggml reveals the hidden cost of a graph

The native ggml scheduler in llama.cpp build b13304, revision `2dbf557`, is a useful precedent for extending the runtime beyond CUDA and HIP. Its code distinguishes operation placement, buffer compatibility, copying and allocation. It also exposes a dependency that a model-level graph can miss. [E15](https://github.com/ggml-org/llama.cpp/releases/tag/b13304) [E16](https://github.com/ggml-org/llama.cpp/blob/2dbf557c41a1969a54e1118c9db61c1617ad84b1/ggml/src/ggml-backend.cpp#L2255-L2444)

### Two independent operations can still conflict

In `ggml_backend_sched_compute_splits`, a split on another backend with no split inputs can still wait for the preceding backend. The allocator may have reused a memory region between splits. With no input copy to establish ordering, the scheduler explicitly protects the reuse. Its asynchronous tensor copy helper also synchronizes both backends and copies synchronously if the destination cannot take the asynchronous path. The scheduler's internal transfer path can use a narrower destination event. [E16](https://github.com/ggml-org/llama.cpp/blob/2dbf557c41a1969a54e1118c9db61c1617ad84b1/ggml/src/ggml-backend.cpp#L2255-L2444)

Consider two independent regions with a common pool of accessible scratch memory. A uses 64 MiB for 3 ms and B uses 48 MiB for 2 ms. Assume no contention and no other dependencies. These values illustrate a design choice.

| Plan | Peak scratch | Lower bound on completion |
| --- | --- | --- |
| Reuse one region with an ordering edge | 64 MiB | 5 ms |
| Disjoint allocations with ideal overlap | 112 MiB | 3 ms |

With 96 MiB available, the nominally faster schedule is infeasible. A schedule-first planner that aliases the buffers afterward invalidates its own timing estimate.

### Consequence for the provider boundary

Require an `ExecutionPlan` to identify every cross-region transfer, its actual synchronization scope and any extra ordering induced by scratch reuse. Recompute the critical path after placement and allocation. Reject a plan that assumes overlap across a blocking copy. Retain the lower-memory variant for pressured batches.

**Test the abstraction.** Force the destination to decline an asynchronous transfer. Independently disable slot events and vary the number of copies in flight. Compare predicted edges with a device timeline and measure lost concurrency from the additional scratch. A fast isolated kernel can reduce end-to-end capacity if it displaces enough reusable state.

## December 29 follow-up: QVAC Fabric (llama.cpp/ggml fork) and QVAC Grid on B300

See [QVAC, QVAC Fabric and QVAC Grid on NVIDIA B300](qvac.md) for a source-verified audit of a production llama.cpp/ggml derivative (`tetherto/qvac` + `qvac-fabric`) on B300, documenting SM103 vs SM120 packaging and CUTLASS restrictions, fixed `C/N` unified-KV ceilings, unconditional post-decode synchronization, 128 MiB quantized-KV FP16 scratch materialization, multi-GPU NCCL fallback, and the separate SGLang-derived C++20 server engine **QVAC Grid** (`sm103/*` AOT packages). Reproduce the planner and benchmark checks via [check_qvac_b300.py](../../tests/check_qvac_b300.py).
