# ADR 0013. Generation workload and verdict parity

## Decision

Use the audited latency-only comparison policy and the three pinned generation
workloads in the [parity playbook](../benchmark-parity-playbook.md). Require
at least one successful request and a positive prompt length. Enforce both
p95 ceilings. Report success rate separately. The later 99% gate and absolute
TTFT cap are outside this comparison policy. An isolated passing result with a
low success rate is insufficient for a production reliability decision.

The generation writer and portable format can retain optional joint goodput,
TPOT, positive mean output tokens per iteration, mean speculative acceptance
length and prefix cache hit fraction. Supply server measurements explicitly
by concurrency. Absence preserves older bundles.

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
