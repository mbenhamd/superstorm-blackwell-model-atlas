# ADR 0002 — Evidence classes and metric semantics

- **Status:** accepted
- **Date:** 2026-12-11
- **Deciders:** benchmark maintainers

## Context

The console combines a pinned model catalog, measured benchmark runs and
published third-party results. Mixing those sources would make a catalog
projection look like a measurement and would let an external headline enter a
ranking.

## Decision

Every row carries an explicit evidence class:

- **measured** — produced by this benchmark stack, with a run date, a
  seven-axis identity and a concurrency ladder;
- **reference** — a pinned catalog or launch configuration, never a result;
- **external** — a published result with its own source identity, workload and
  caveats, displayed in the published lens only.

Measured rows may enter rankings, capacity and SLO comparisons. Reference rows
may be planned but never ranked. External rows never reach the measured lenses,
rankings, capacity calculations or exports.

Metrics follow explicit units and denominators. A rate without a stated
denominator is not a rate. Missing values stay missing; they are not replaced
by zero or by a neighbouring configuration. Total tokens must equal input plus
output tokens where both are known. SLO verdicts use the stated percentiles,
successful-observation guard and two-consecutive-failure rule for `C_max`
under [ADR 0013](0013-generation-parity.md).

## Consequences

- A reader can tell a hypothesis, a published claim and a local measurement
  apart without opening the database.
- The published explorer can be richer than the ranking view without changing
  the meaning of a rank.
- Importers must preserve evidence class and source identity; a missing class
  is a validation error, not a default.
- Reports must state the measurement scope and the remaining uncertainty.

## Alternatives considered

- **One blended table:** rejected because provenance disappears at the first
  aggregation.
- **External results in rankings:** rejected because workload, precision and
  hardware identities are not comparable without a controlled run.

See [DESIGN](../../DESIGN.md), [the Guidellm stack](../guidellm-benchmarking-stack.md)
and [ADR 0006](0006-real-catalog-data.md).
