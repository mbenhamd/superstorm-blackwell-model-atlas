# ADR 0003 — PostgreSQL dialects and non-destructive migration

- **Status:** accepted
- **Date:** 2026-12-11
- **Deciders:** benchmark maintainers

## Context

Two schemas exist in practice: the authoritative experiment/metric store used
by the benchmark and an older POC console schema with different column names.
The console must read both without guessing, and a transfer between
environments must not create tables, alter columns or silently drop rows.

## Decision

The server detects the dialect from the declared metric columns:
`input_tokens_per_sec` and `successful_requests` select the authoritative
dialect; otherwise the POC dialect is used. The adapter maps both into the same
domain rows and keeps nulls, decimals and units intact.

Schema changes are explicit scripts, dry-run by default, idempotent and
additive. They use advisory locks and preflight identity collisions. They are
never executed by an import. The portable backfill reads a consistent
read-only snapshot, validates the destination schema before the first write and
refuses the whole lot on a collision.

## Consequences

- The console can run against an existing POC database without a migration.
- A production import cannot change the destination schema as a side effect.
- The operator must provision the destination and load the model catalog before
  importing results.
- A future schema change needs a new explicit script and a compatibility test
  against both dialects.

## Alternatives considered

- **Automatic `CREATE TABLE IF NOT EXISTS` on import:** rejected because DDL
  during a data transfer is not replayable and hides schema drift.
- **One merged schema:** rejected because existing deployments would need a
  destructive rewrite before they could be read.
- **Name-based detection only:** rejected because a renamed column is not
  evidence of a different metric contract.

See [README](../../README.md), [DESIGN](../../DESIGN.md) and
[ADR 0002](0002-evidence-and-metrics.md).
