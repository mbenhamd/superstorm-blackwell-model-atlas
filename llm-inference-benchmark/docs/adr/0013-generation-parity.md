# ADR 0013. Generation workload and verdict parity

## Decision

Amended 24 December 2026. The generation runner, early stop, catalog and
console enforce the [shared policy](../benchmark-parity-playbook.md#p4-shared-slo-presets).
Require 99% success, a positive prompt length, the preset ITL p95 ceiling
and a TTFT p95 ceiling capped at 10 seconds. Count errors and incomplete
requests in the denominator. This supersedes the original latency-only
decision. The three default workloads remain unchanged.

Apply the same TTFT limit to each observed completion for goodput. The
success floor belongs to the aggregate level. Compare historical sweeps
by re-scoring the measured levels under one policy, keeping the recorded
results and run identities intact.

The generation writer and portable format can retain optional joint goodput,
TPOT, positive mean output tokens per iteration, mean speculative acceptance
length and prefix cache hit fraction. The v7 performance CLI reads server
metrics around each measured level on recognized engines. Use read-only
requests and honor the existing credential origin and certificate policy.
Keep cache reset outside the runner because it changes shared state.
Skip graded runs and typed storage. Use `--no-server-telemetry` when traffic
cannot be isolated or the route is unavailable.

Write only measured values to `server_telemetry.json`, keyed by reported
concurrency. Discard a previous run's file before starting. Ignore missing
observations. Refuse malformed files and measurements for unreported levels
on replay. An explicit mapping replaces the entire file, including when the
mapping is empty. See [P1](../benchmark-parity-playbook.md#p1-generation-payload)
for counter and gauge semantics.

Use the observed per-request rules in [P3](../benchmark-parity-playbook.md#p3-joint-goodput)
with the pinned presets. A completion with one output token can qualify
without ITL. Preserve the count actually evaluated after window filtering.
Partial coverage keeps the full request denominator. Discard inconsistent
sidecar totals and overcounts. This change affects new observations.
Historical aggregate rows cannot supply missing per-request measurements.

The typed schema has no equivalent for per-preset goodput. Prefer a v7
destination for a new generation export. Old importers may reject the new
fields, so update the receiving checkout before restoring a bundle.

## Consequences

The default ladder now reaches 256 clients when unconstrained. Workload
budgets, forced rates and early stopping can end the sweep sooner. Treat
results from the previous registry, tokenizer or SLO as a separate cohort.

The short runtime key now uses sorted JSON with null values omitted and
normalized string amendments. Existing short links and caches may change.
The database constraint uses full JSONB. Check the dry-run migration on a
restored copy before adding new measurements to a historical installation.
Never merge colliding rows automatically. The application does not migrate
a database on startup.

The console prefers measured deployment GPU counts. Configured totals are
fallback denominators. They cannot establish actual utilization.

The reference runtime key is available only as an offline diagnostic. The
reference uses string fields for many native scalar settings and different
fallbacks for extra arguments. Two reconstructed cases agree with the
reference report. This evidence does not justify changing stored identities
or writing to a multi-capability schema.

Preflight database writes before spending time on a sweep. Require the
selected columns and the validated generation payload rule for v7. Keep
historical reads available when the named check predates this rule.
Acquire per-experiment locks in a stable order within each batch. Preserve
the model, hardware and runtime directory names alongside the metadata.
Conflicting ancestry or unresolved engine settings prevent persistence.
