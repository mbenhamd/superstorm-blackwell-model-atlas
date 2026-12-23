# ADR 0006 — Real catalog data and explicit provenance

- **Status:** accepted
- **Date:** 2026-12-11
- **Deciders:** benchmark maintainers

## Context

A console with invented model names, unstated precisions or copied benchmark
numbers would look authoritative while being untraceable. The benchmark also
needs a stable reference set when no local measurement exists.

## Decision

The bundled catalog is a projection of the pinned model data under
`data/models/models.json` and the generated web catalog. Each model and variant
keeps its publisher identity, revision, precision description, parameter
accounting and evidence status. The catalog is reference data, not a
measurement.

Generated files are committed together with the source that produces them.
A catalog change must update the source, the generated projection and the tests
that pin counts and identities. An unverified value is labelled as such or
omitted; it is never filled from a neighbouring model.

Measured runs overlay the catalog by the seven-axis identity. They do not
rewrite the catalog row or turn a reference configuration into a measurement.

## Consequences

- Every displayed model can be traced to a pinned record.
- A fresh checkout has a complete reference console without a database.
- Catalog updates require a regeneration step and a review of the diff.
- Missing or uncertain fields remain visible; the console must render an
  explicit unknown rather than a plausible default.

## Alternatives considered

- **Hard-coded demo data:** rejected because it cannot be audited and drifts
  from the real catalog.
- **Fetch the catalog at runtime:** rejected because the static bundle would
  depend on a live service and could change after publication.
- **Derive missing fields from similar models:** rejected because similarity is
  not evidence.

See [README](../../README.md), [DESIGN](../../DESIGN.md) and
[ADR 0002](0002-evidence-and-metrics.md).
