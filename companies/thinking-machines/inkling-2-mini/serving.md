# Inkling 2 Mini: serving decisions on 8×B300 under KServe

**Verified 2026-12-09 UTC.** All deployment recommendations assume the mandatory KServe platform (installed cluster version and resource kind remain unknown). No B300 benchmark was executed in this repository.

## Engine support matrix (stable vs `main` vs image)

| Engine / channel | Observed identity | `Inkling2LoopForConditionalGeneration` status | Practical status for KServe on 8×B300 |
| --- | --- | --- | --- |
| **vLLM `v0.35.0` (stable)** | Tag commit `4cc0dd4cb9`, image index `sha256:626d4b15...` | **Registered natively** in `vllm/model_executor/models/registry.py` (`Inkling2LoopForConditionalGeneration` + `Inkling2DSparkModel`) | **Primary stable candidate.** Note: `recipes.vllm.ai` text still mentions nightly pending v0.35.0, superseded by the Dec 8 stable release. Verify CUDA 13.2.1 driver compatibility on the node. |
| **SGLang `v1.0.0` (stable)** | Tag commit `168f85b3a1`, image index `sha256:02dea624...` | **Absent** (`srt/models/` contains only v1 `inkling.py`) | **Blocked on stable `v1.0.0`.** Do not attempt to serve Inkling 2 Mini on `lmsysorg/sglang:v1.0.0`. |
| **SGLang `main` / dedicated image** | `main` `f0707d2d2e` (PR `#51926` merged `4817721258`); `lmsysorg/sglang:inkling-2-mini` (`sha256:efac853b...`) | **Registered** (`inkling2.py`) | **Challenger / development candidate.** Requires `EP = TP` on multi-GPU layouts (`TP1/EP1` or `TP4/EP4`), `--reasoning-parser inkling`, `--tool-call-parser inkling2`, and `--enable-multimodal` when images are served. |

[D09-VLLM-V035-REG](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/registry.py) [D09-SGLANG-V100-MODELS](https://api.github.com/repos/sgl-project/sglang/contents/python/sglang/srt/models?ref=168f85b3a1d85935da845cef2dd7fdd777329db1) [D09-SGLANG-PR51926](https://github.com/sgl-project/sglang/pull/51926)

## Topology and optimization rationale

- **Mechanism → implementation:** serialized weights total `18.78 GiB`, leaving >250 GiB of nominal HBM per B300 GPU at `TP1`. Every token performs 48 logical layer visits (`24` physical layers with layers `6–17` looped 3×), so `TP > 1` introduces 48 layers' worth of inter-GPU synchronization per decode step (vLLM's recipe explicitly reports lower per-GPU output throughput at TP4 than TP1 on GB200).
- **Recommended KServe baseline:** deploy **up to 8 independent `TP1` KServe replicas** (`vllm/vllm-openai:v0.35.0`, pinned by digest) for aggregate node goodput, testing target-only first (`--tensor-parallel-size 1 --reasoning-parser inkling`) and then enabling bundled DSpark (`--speculative-config '{"method":"dspark","num_speculative_tokens":7,"draft_sample_method":"probabilistic"}'`).
- **Multi-GPU latency comparator:** if single-request latency under heavy concurrency is prioritized over aggregate node goodput, evaluate SGLang `main` / `inkling-2-mini` at `TP4/EP4` (2 replicas on 8×B300) against 8× `TP1` replicas at equal offered load and identical prompt/tool fixtures. Keep `EP = TP` to satisfy NVFP4 activation-scale constraints.
- **Operational guardrails:**
  - Pin `--revision fcd43a4241eb71e9f56f5f4d4bb125438cc613d9` explicitly.
  - Enforce explicit `max_tokens` caps at the KServe gateway or client tier because the publisher card documents occasional repetitive reasoning loops.
  - On SGLang, keep the default prefill CUDA graph backend (the cookbook documents a first-replay crash with `--cuda-graph-backend-prefill breakable`) and do not override `--inkling2-loop-num-passes` when DSpark is enabled (DSpark refuses non-default pass counts at startup).
  - Verify whether the installed KServe `ServingRuntime` / `LLMInferenceService` passes structured JSON (`--speculative-config`) without shell re-quoting distortion and allocate adequate startup probe windows for initial CUDA graph / FlashInfer kernel compilation.

## Missing measurements

Before promoting any Inkling 2 Mini configuration: measure cold-start time under KServe, verify NVFP4 (layers 0–19) and MXFP8 (layers 20–23) kernel selection via profiler traces, measure natural DSpark acceptance length and latency gain vs target-only on real agentic coding and multimodal prompts, and confirm tool-call parsing fidelity (`inkling2` on SGLang vs vLLM parser behavior).
