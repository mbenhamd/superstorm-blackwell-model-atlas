# ADR 0005 — React, shadcn/ui and dashboardcn primitives

- **Status:** accepted
- **Date:** 2026-12-11
- **Deciders:** benchmark maintainers

## Context

The console needs a dense, accessible dashboard with tables, charts, dialogs,
tabs and a consistent dark/light theme. A remote component registry would add a
network dependency and make the rendered source depend on a service.

## Decision

Use React 19, TypeScript, Tailwind CSS v4, shadcn/ui and the dashboardcn
composition patterns. Components are vendored under `apps/web/src/components`
and `apps/web/src/blocks`; the repository contains the exact source it builds.
`components.json` documents the local style and aliases but is not a runtime
dependency.

The UI layer owns presentation and client state only. Domain calculations
(SLO, capacity, comparison, variant grouping) live in `apps/web/src/domain` and
are unit-tested without a browser.

## Consequences

- A fresh checkout builds without contacting a component registry.
- Updating a primitive is a reviewed source change, not an opaque package bump.
- The vendored surface is larger and must be kept consistent with the Tailwind
  theme and accessibility tests.
- Browser-only behavior is covered by the opt-in browser suite; the default
  quality gate stays CPU-only.

## Alternatives considered

- **Remote shadcn registry at build time:** rejected because it is a hidden
  network dependency and can change without a lockfile update.
- **A charting SaaS:** rejected because it would export measurements and
  identifiers to a third party.
- **Custom CSS without primitives:** rejected because accessibility and focus
  behavior would be reimplemented inconsistently.

See [ADR 0001](0001-portable-ui.md), [DESIGN](../../DESIGN.md) and
[README](../../README.md).
