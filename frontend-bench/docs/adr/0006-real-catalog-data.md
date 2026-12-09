# ADR 0006: Real catalog data, no mock measurements

Status: accepted (2026-11-07). Supersedes the synthetic fixtures and the synthetic quality index described in ADR 0002; the metric rules of ADR 0002 (no interpolation, no zero-filling, matched cohorts only) remain in force.

## Context

The console previously rendered invented models ("Nimbus", "Corvus") and generated sweeps. Generated numbers looked like evidence even with labels, and they could not be traced to a model revision, engine build or hardware.

## Decision

- The catalog is a pinned snapshot of the research atlas (`src/data/atlas.json`, written by `scripts/import-atlas.ts`, `--check` verifies it): models, exports pinned to Hugging Face revisions, B300 configurations with exact engine arguments, engine release and commit, status, reconciliation notes and source IDs.
- Intelligence is the Artificial Analysis Intelligence Index v5.0.1, model level, by effort variant and component. The November 20 revision matches the export’s repository to the weights URL linked by AA. This excludes same-publisher derivatives as well as third-party exports. The chart pairs endpoint-level quality with throughput for the base repository. AA does not identify its evaluated revision or precision.
- Hugging Face card tables retain selected publisher or exporter columns and their settings. Differences use explicit baseline and export columns, with fractions converted to points on a 100-point scale. Distinct evaluation suites retain separate row deltas. Cards that repeat another artifact’s results name the evaluated artifact.
- Bench results are not connected. Every throughput and latency field renders "—" and the evidence class reads "Reference". Results arrive only through `bun run import:runs` (bench export → run identity match → `applyRuns`) or the PostgreSQL bench schema (`db/002_bench_schema.sql`), or, without PostgreSQL, a validated `RUNS_FILE` loaded into the memory store of the API server. `tests/fixtures/sample-runs.json` is TEST data for automated tests only.
- Naming: display name `Model · Export · Engine · TPn[ · DPm][ · Knob]`; stable ID is the atlas configuration ID; the run identity is the seven-column upsert key of `experiments` with a unique export slug as `model_name`. An explicit configuration ID still requires the recorded export, engine and GPU type to match. When the run records a target revision in `runtime_config`, compare it with the configuration pin. Older runs can identify only the export repository.
- Engine build: the configured `engine_release` (or "source snapshot" / "unreleased build"); the `latest_release_recheck` release is a separate, untested applicability review with its `argument_array_status` and `required_reconciliation` list, never substituted for the build.
- The UI shows the catalog date, not the source repository name or commit.
- Serve commands are generated from the atlas engine arguments, one flag per line, with a copy button; KServe runs them as the container command.

## Consequences

Pages lead with catalog, HF and AA facts and leave performance panels empty until runs are imported. Views that need measurements (sweep charts, the serving frontier, measured columns) appear only when at least one run exists, so the UI does not repeat a per-dataset "no data" notice. The bundle grows by the snapshot size. Refreshing data is an explicit `import:atlas` step tied to an atlas commit.

## Addendum (7 November 2026): performance metric definitions

- **Sustainable throughput** is total (input + output) tok/s at C_max × margin × 60 ÷ run GPUs, in tok/min/GPU. This is the console's definition; the rate statistic, window, treatment of incomplete requests and success floor are assumptions that have not been confirmed at source. The previous output-only per-second figure is retained as `capacityTpsPerGpu` for compatibility and is no longer the ranking key.
- **Topology** comes from the run. The November 20 correction uses `num_gpus` as the denominator for a single replica. A multi-replica run requires `systemConfig.measuredDeploymentGpus`, the fixed total GPU allocation represented by service-wide rates. An absent allocation preserves measured levels and counts while excluding normalized rates and rankings. The configured engine build is stored in `runtimeVersion`, while the run tag is recorded in `runtimeTag`.
- **TEST fixtures** (`"_test"` entries) set `snapshot.testData`; the UI shows a non-dismissible banner and `import:runs` rejects them before any write.
- **Missing stays missing:** a level with no requests has `successRate: null`; capacity fields with no measured level (`rawPeakTpsPerGpu`, `incomplete`, `errored`, all sustainable and deployment-wide figures) are null, never 0.

## Addendum (9 December 2026): AA v5.0.2 and 14-family expansion

- Intelligence updated from Artificial Analysis Intelligence Index v5.0.1 to **v5.0.2** (effective 2026-11-24; retrieved 2026-12-09 via `D09-AA-METHOD`) across all 26 tracked releases (14 catalog families + 12 frontier references, 76 variants, 73 scored). Historical v5.0 and v5.0.1 snapshots are never mixed with v5.0.2 denominators.
- Catalog expanded to 14 model families (adding Inkling 2 Mini and Qwen4 35B A3B), 65 B300 configurations, 71 pinned Hugging Face cards, and 610 external published records across 182 sources.
