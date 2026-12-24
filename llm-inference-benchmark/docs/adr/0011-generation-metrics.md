# ADR 0011. Default PostgreSQL generation metrics

## Decision

The Python benchmark writer, dashboard reader and schema commands default to
v7. Set `POSTGRES_METRICS_LAYOUT=typed` for legacy engine deployments and use
`--typed` with both table creation commands. The console reads both layouts through its authoritative
adapter as described in [ADR 0012](0012-pinned-atlas-import.md). Direct typed
JSON import retains its existing schema. A mixed layout blocks benchmark writes.

The experiment identity remains model, GPU type, GPU count, replica count,
runtime version, dataset and normalized runtime configuration. Capability is
checked under the same per-cell transaction lock before replacement. The
reader restricts both tables to generation experiments. The catalog uses
the persisted `runtime_config` to separate configurations before deduplicating
results. Older projections can reconstruct it from saved system metadata. A version recorded under `RECIPES_VERSION` or the legacy
`RECIPE_VERSION` is part of the serving provenance. Conflicting pins abort
metadata extraction.

## Measurements

New v7 writes store the successful request count divided by the full scheduler
request span, including the transient phases. A nonpositive span yields zero
duration and rate. The numerator may cover only the measured interval.
Aggregate throughput percentiles come from GuideLLM's rate distributions.
Per-user output speeds in tokens per second use 1000 divided by ITL in
milliseconds, with p50 latency for median speed and p05 latency for p95 speed.
Missing or nonpositive rate quantiles are omitted. Request latency is stored
in milliseconds.

A non-null JSON object holds the original 13 generation measurements
and optional fields described in [ADR 0013](0013-generation-parity.md).
TTFT, ITL and TPOT are distributions. Joint goodput is an object with
per-preset summaries. The remaining fields are numeric. The reader guards casts and preserves zero. If prompt length
is missing, it tries the successful prompt-token mean in the raw GuideLLM
metrics, then the legacy top-level raw mean.

Migration copies stored values without recomputing them. Historical typed
rows retain their original timing and per-user conventions. Keep cohorts
separate when comparing rates. The balanced, prefill and decode analysis
presets are respectively 8000/500, 8000/100 and 500/2500 input/output tokens.
Historical profile shapes remain classification references. These presets
do not select datasets or alter a concurrency ladder.

## Operation

Use the default create-table commands for a fresh schema. For an existing
typed installation, rehearse on a copy and retain a backup. Check the target
DSN and schema before running the migration. The default migration command
is read-only. Either mutation runs in a transaction and requires immediate
exclusive access to both tables.

Forward conversion fills SQL-null payloads, preserves nested latency nulls,
checks equality at the original precision, and validates the shared CHECK.
It refuses a measured goodput, divergent data or a partial column set. Repeating
the forward operation on v7 reinstalls the canonical CHECK. Adding a JSONB
column alone does not finish migration.

Rollback requires TTFT, ITL, output and total token rates. It refuses unknown
keys, a different capability and any lossy numeric conversion. The original
rate type is identified from the retained request rate. The native REAL
layout and the local DOUBLE PRECISION layout require different restorations.
Rollback restores the metric representation. A fresh native v7 database
can still differ from the local typed DDL in its common columns and constraints.

The run-tree backfill reads a prepared local directory with model, hardware,
runtime, dataset and dated run subdirectories. It selects the latest date in
each eligible directory, previews TTFT and row counts, then asks before calling
the replacement writer. The historical allowlists serve recovery only.

## Portable transfer

The exporter detects storage from both tables. It selects generation rows
from v7 and rejects unknown payload keys. The `generation-v7` manifest keeps
the flat measurement names, optional generation measurements, nested latency
nulls and zero-duration levels. Generation-only bundles require a v7 target.
The importer checks all destination capabilities before attaching a new
level to a matching seven-axis identity.

A typed `authoritative-v1` bundle retains its original measurement conventions.
A v7 import refuses legacy scalar goodput, missing required phase durations or
unrepresentable numbers. It retains an exact numeric copy of common rates
that narrow to REAL or DOUBLE PRECISION in `raw_results.portable_original_rates`. Export checks
each copy against the stored scalar before using it. Only the aggregate values
enter the bundle. JSONB measurements are compared at decimal precision.

For separately reconstructed runs, `measurement_convention` can record
`guidellm-v7-phase-span` when the request span was reconstructed from
observed warmup, scored and cooldown durations. The distinction matters
when the underlying request timestamps are unavailable. A verified serving
recipe YAML digest may be recorded as `campaign_yaml_sha256`. Keep it
separate from the normalized recipe key and KServe manifest digest.
The importer checks these fields before extending an existing experiment.
