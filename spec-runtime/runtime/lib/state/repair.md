# Repairing a hole in a shared history

Penelope preserved the shared prefix, discarded an early private interval and retained the expensive suffix. On one H100 with Qwen3-8B, evicting about 30% from position 2K instead of the tail reduced next-request latency by a factor of 1.14 at 8K and 2.93 at 128K. That microbenchmark appended 512 positions and generated one token. Validate the actual context configuration before testing equivalent lengths. [S06](https://arxiv.org/html/2611.00391v1)

Bind prefix lookup to a server-authorized sharing domain, model and adapter identity, token IDs, positions, auxiliary inputs, state format and numerical lineage. A client session label alone grants no sharing rights. vLLM documents first-block cache salting. Treat isolation as an independent condition even when hashes match. [A28](https://docs.vllm.ai/en/v0.35.0/design/prefix_caching/)

**Multi-turn salt preservation and timing side-channels.** Prefix-cache reuse leaks cross-tenant prompt membership through TTFT timing probes (CVE-2025-46570) unless every block hash is rooted in an authenticated tenant salt. Even with first-block salting enabled, [`CVE-2026-105752`](https://advisories.gitlab.com/pypi/vllm/CVE-2026-105752/) shows that multi-turn Harmony tool continuations (`POST /v1/responses`) can silently drop `request.cache_salt`, falling back to the global unsalted namespace and restoring a cross-tenant membership oracle. Require an explicit conformance test asserting that `cache_salt` and sharing-domain authority survive every automatic tool continuation, retry and internal rerender, and keep physical zeroing/scrubbing costs and key-rotation cold-start spikes budgeted separately from logical hash isolation.

## Why position matters

For ordinary causal full attention, rebuilding m positions starting at zero-based offset a requires m × a + m × (m + 1) / 2 query-key pairs per head. With 8,192 historical positions, rebuilding 1,024 at offset 2,048 costs 2,621,952 pairs. Rebuilding the tail costs 7,864,832. Projection, transfer and feed-forward work prevent treating this ratio as a latency prediction.

**Full-attention holes versus sliding-window holes.** In full causal attention, any missing earlier block invalidates every deeper resume boundary until repaired or recomputed. In sliding-window attention (SWA) of width `W`, a missing page invalidates a candidate resume boundary `p` only if that page falls inside the exact trailing window required at `p` (accounting for whether the backend counts the current token, e.g. `W - 1` preceding tokens, plus page alignment). Once `p` advances far enough that the gap leaves the trailing window, the same hole becomes irrelevant for resuming at `p` ([Premix §2.1](../../../research/frontier/premix.md); checked in [check_hybrid_restore.py](../../../tests/check_hybrid_restore.py)). Do not apply one-size-fits-all full-KV prefix truncation to SWA layers without checking window coverage at each candidate depth.

## Proposed hybrid extension

An exact splice requires matching numerical lineage. Record state precision and any lossy restore, position transforms, mask, adapter, modality, trust domain and the qualified reduction and routing equivalence class. If equivalence cannot be proved, discard the dependent suffix and replay contiguously from a trusted boundary. An FP32-built suffix joined to an INT8-restored interior may describe no valid execution. Keep approximate repair in a separately qualified mode.

Assume a legal next-token append after 8,192 positions, intact KV outside [2,048, 3,072), and complete recurrence and convolution snapshots at 2,048 and 8,192. All earlier token identities, positions, model weights and numerical semantics must match.

| Stage | Required dependency |
| --- | --- |
| Repair | Use a private branch from 2,048. Reserve missing pages and temporary state. Recreate all missing layer inputs at original positions. |
| Rejoin | The append resumes from the immutable state at 8,192. Each attention read waits for repaired K and V in its layer. Preserve the suffix and discard private repair history. |
| Refuse | If the later state is absent, replay through the boundary. If the branch diverged inside the gap, invalidate all dependent suffix state. |

Penelope demonstrates layer-ordered repair for attention models. The two-snapshot extension is a hypothesis. Require every extra state group, including sliding windows and sparse indices, to supply a compatible boundary. Different reduction orders or batched expert routes can change repaired values. Compare with full replay at every affected boundary before enabling this path. A failure prevents publication. Retire only after the join of all readers and writers, peer access, DMA and replay revocation. Quarantine uncertain work. Atomically recheck epoch, history and state versions at publish. Charge both branches to admission. Disable the optimization when their combined temporary peak risks an extra preemption. [S06](https://arxiv.org/html/2611.00391v1)
