[Research index](README.md) · [State contract](../../runtime/lib/state/recurrent.md) · [Capacity](../../models/qwen3_5/contract.md)

# Recurrent state has three different optimization problems

Can two copy-on-write buffers provide constant-time rollback? Two endpoints are sufficient only if every possible outcome can be recovered. An accepted prefix can end **inside** a proposal. Separate steady-state step traffic, speculative branch storage and migration between workers. The best solution for one can increase the cost of another.

## Why double buffering alone fails

Consider scalar recurrence sₜ = 2sₜ₋₁ + xₜ, starting at zero. Inputs 1, 2, 3 give states 1, 4, 11. Keep only the initial and final states. After accepting two proposals the correct boundary is 4. A pointer swap can choose zero or eleven. Retaining inputs permits recomputation and retaining intermediate records permits reconstruction. Both have a price. The real model additionally needs convolution state, attention KV, grammar and a pending next token.

| Requirement | Research direction | Control and reason to decline |
| --- | --- | --- |
| Move less state per active token | [ReplaySSM](https://developer.nvidia.com/blog/replayssm-rethinking-state-storage-for-faster-hybrid-model-decoding/) retains a base and bounded records. | Measure worst flush steps, materialization at tool boundaries, concurrent branch costs and decode alone. The simpler matrix update may win at small batch. |
| Verify a chain or tree | [TreeWY v2, §§3–4](https://arxiv.org/html/2608.20961v2) and [SpecLA](https://arxiv.org/abs/2607.16673) [F16](https://arxiv.org/abs/2607.16673) buffer compact per-node recurrent update factors separately from durable state and apply only accepted factors lazily. | Compare stored intermediates, accepted-prefix replay and lazy factor reconstruction on rows 12–15 (`Qwen3.8-27B`, `Qwen4-35B-A3B`). Match target FP32 recurrence mode. Check merge order at every valid acceptance length. |
| Self-draft without extra KV or state mutation | [SoloSpec](https://github.com/NVlabs/SoloSpec) [F06](https://github.com/NVlabs/SoloSpec) toggles a LoRA adapter over frozen target GDN and attention layers (`nvidia/Qwen3.8-27B-SoloSpec`) without extra draft KV or mutating committed recurrent state during drafting. | Compare against target-only (`K=0`), native MTP and external drafters across batch sizes 1 to 128 on B300 and MI355X. Charge custom mixed-LoRA kernels and check whether single-stream compute slack disappears at moderate concurrency. |
| Migrate a live request | [GDNShift v2](https://arxiv.org/abs/2611.26153v2) sends a base and ordered updates, allowing the source to release separately from destination readiness. | Compare remaining in place, drained snapshot movement and compact catch-up. Require exact identity, bounded lag, admission capacity and a real second replica. |
| Retain an idle checkpoint | [StateTier evidence](../../runtime/lib/state/recurrent.md) separates live and resting precision. | Exact control keeps its declared dtype. Lossy resting copies need a different quality gate and cannot silently rejoin exact history. |

## Look at the losing cases

TreeWY Table 1 compares a depth-three MTP chain with storing all states on B200. At the tight 0.6 memory setting for Qwen3.5-35B-A3B TP1, the five-workload geometric mean throughput ratio moves from 0.94 at concurrency one to 1.40 at 256. At 256 its peak admitted-request ratio is 2.50 and the paper's favorable-direction TPOT ratio is **0.60**. More concurrent work can raise throughput while slowing individual generation. A wider proposal tree still needs a measured benefit.

GDNShift ([arXiv:2611.26153](https://arxiv.org/abs/2611.26153)) reports across 120 complete pure-GDN configurations on three dual-GPU deployments that compact update logs cut mean exact handoff gap from 790.8 to 149.5 ms and exact catch-up cut mean source release time from 818.0 to 42.7 ms. In a prospective cross-host check, a sealed selector picked the minimum-gap path in 39/40 configurations (−2.17% vs frozen lookup). In nine whole-request hybrid Qwen3.5-0.8B paths, KV transfer rankings flipped with the GDN path in 51/90 configurations, with 34.7% hindsight gap reduction and 15.4% held-out calibrated reduction over frozen lookup. These remain small-model or component findings and assume transient destination compute headroom for exact catch-up; they do not predict whole-request migration for the company's hybrid 27B revision.

## Kernel capture, rollback footprint and unverified gaps

The [December 2026 audit](deep-research-2026.md) highlights four concrete kernel-level boundaries that must be verified before selecting a hybrid rollback or checkpointing backend:

- **Pseudo-value & lazy-factor memory savings.** [TreeWY](https://arxiv.org/abs/2608.20961) reduces draft-tree GDN verification to a single lower-triangular linear system storing a compact pseudo-value matrix (~128× smaller per head than per-node full state snapshots, keeping GDN state to 1 block per sequence per layer). [SpecLA](https://arxiv.org/abs/2607.16673) buffers lazy per-token factors `(k, v, alpha, beta)` (128.5 KiB/layer vs 16 MiB/layer for `L=8` on GDN-1.3B, up to 1.70× H100 speedup) with FP32 `(S, C)` width-4 convolution checks. Unwinding **dilated convolutions** (such as Qwen4 PLE) during speculative rollback remains unverified in both papers.
- **ReplaySSM portability & tier serialization.** ReplaySSM / RecoverSSM output-only evaluation avoids intermediate state materialization via CuTe/Triton kernels on NVIDIA, but **HIP/ROCm kernel parity** and **cross-tier serialization of unflushed circular rings** remain unverified.
- **Open upstream hybrid PRs and bugs (verified 16 December 2026).** [`vllm-project/vllm#73790`](https://github.com/vllm-project/vllm/pull/73790) (shared block dependencies for hybrid prefix caching) and [`sgl-project/sglang#50233`](https://github.com/sgl-project/sglang/pull/50233) (FlashStates unit eviction, GreedyDual-Size, miss attribution and exact checkpointing) both remain **open**, as do SGLang HiCache bugs [`#57694`](https://github.com/sgl-project/sglang/issues/57694) (D2H backup racing row reuse) and [`#57725`](https://github.com/sgl-project/sglang/issues/57725) (`buffer_only` grid-aligned final GDN/Mamba checkpoints). Do not treat any of these as merged baseline behavior.

## A bounded handoff contract

A source epoch remains authoritative while the destination is staged. Transfer base position, ordered materialized records, convolution window, required KV spans, sampler state and a digest over model and numeric identity. Only committed history can cross. Acknowledge contiguous coverage and validate device visibility. Stop source issuance at an agreed boundary and fence the old writer before activating the destination. An uncertain transfer leaves a single owner or a failed request, never two emitting writers.

If the source produces λ updates per second and the target reconstructs μ under concurrent traffic, a backlog of b updates drains in roughly b/(μ−λ) seconds only while μ>λ and rates remain stable. Otherwise stop and copy, keep the request local or reject migration. Record source release, destination ready, resumed visible output and full two-worker GPU cost. Moving a session whose next tool call never returns is wasted work.

**Start narrower.** Target accepted-prefix reconstruction locally before live migration. Expose a state group's ability to restore a boundary in the plan. Let target providers choose the representation. Gate against every acceptance length, batch permutation, delayed copy and restart, including the first token after the restored boundary.
