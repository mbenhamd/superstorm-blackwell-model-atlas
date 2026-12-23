---
name: benchmark-integrity
description: Verify metric definitions, seven-axis identity, SLO semantics, null handling and evidence classes before changing a benchmark display or calculation.
---

# Benchmark integrity

Read `apps/web/src/domain/types.ts`, `metrics.ts`, `setups.ts`, `variants.ts`,
`run-config.ts`, `external.ts`, `catalog.ts` and `validation.ts` before
changing a number. Read `docs/adr/0002-evidence-and-metrics.md` and the
relevant page in `DESIGN.md`.

## For every displayed number

Trace the artifact, workload, dataset revision, runtime build, hardware,
observation unit and evidence class. Verify:

- **Identity.** The canonical key is `model_name`, `gpu_type`, `num_gpus`,
  `max_system_replicas`, `runtime_version`, `dataset` and `runtime_config`
  (`apps/engine/models/run_identity.py`). Precision is
  `runtime_config.weights_quantization`; the workload is selected by its
  dataset entry. A measured row belongs to one identity; do not merge siblings
  or invent an eighth key.
- **Sustainable value.** It comes from `sweepCapacity`/`capacity`: the observed
  total (input + output) tokens per second at `C_max`, multiplied by the SLO
  safety margin and normalised by the participating GPU count. A multi-replica
  service needs a recorded `measuredDeploymentGpus`; a replica limit alone is
  not a GPU count.
- **C_max.** It is the last passing level before two consecutive failures
  (`findMaxSustainableConcurrency`). A single final failure is noise; a first
  level failure returns null.
- **Percentiles.** Use `percentile` (nearest rank, no interpolation). TTFT is
  compared with `promptTokens ÷ prefillTps × 1000`; ITL p95 is compared with
  the preset ceiling. Do not reinterpret a percentile as a mean.
- **Null versus zero.** A missing value renders `—`, never `0`. An absent ring
  is empty and labelled. `Number.isFinite` gates every arithmetic path.
- **Ties.** `SETUP_TIE_BAND` and `tieBand` use 3%; an engine delta exists only
  for a matched pair. Otherwise say "different configurations — no verdict".
- **Standings.** Measured with a value first, then measured with no passing
  level, then unmeasured. Do not rank a configuration that has no imported run.
- **External isolation.** Published values never enter `rank()`, `capacity()`,
  standings, variants, C_max, the sustainable line, SLO verdicts, Compare
  deltas or measured CSV columns. They are ordered only among themselves and
  labelled `external`.
- **Quality.** A composite score with incomplete coverage is not comparable to
  a full-coverage score. An AA score describes the evaluated endpoint; for the
  throughput frontier it needs an exact artifact-to-weights link.

## Repair protocol

Add a failing test first. Run the narrow suite, then:

```bash
bun --cwd=apps/web run typecheck
bun --cwd=apps/web run test:unit
uv run pytest -q
```

Report the invariant, the stored evidence and the test that now protects it.
Never validate a real-world claim from synthetic fixtures.
