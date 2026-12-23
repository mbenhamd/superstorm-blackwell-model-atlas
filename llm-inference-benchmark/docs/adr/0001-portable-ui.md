# ADR 0001 — Portable, static-first UI

- **Status:** accepted
- **Date:** 2026-12-11
- **Deciders:** benchmark maintainers

## Context

The console must be usable from a fresh checkout, from a compiled API image and
from a published static bundle without a build service. It must not depend on a
private component registry, a hosted dashboard or a live benchmark database to
render its reference views.

## Decision

The client is a React single-page application built by Bun into
`apps/web/public`. Routes are hash routes (`#/throughput`, `#/models`, …), so a
static file server needs no rewrite rules. The catalog and reference
configuration are bundled at build time; measured rows are an optional overlay
loaded from the API.

The FastAPI image serves the prepared bundle. The Bun development server and
the compiled snapshot probe are separate entrypoints; neither is required to
open the reference views.

## Consequences

- A fresh checkout can build the console with Bun alone; the API is optional
  for reference-only browsing.
- Deep links are stable across static hosts and API deployments.
- A catalog update requires a rebuild of the static bundle; it is not fetched
  from a remote registry at runtime.
- Browser tests are opt-in because they need a Chromium download and a running
  page, while unit and type checks stay offline.

## Alternatives considered

- **Server-side rendering:** rejected because it couples the console to a
  Python process and complicates static publication.
- **History routes:** rejected because static hosts need rewrite rules and the
  console has no server-side route table.
- **Remote component registry:** rejected because it adds a private network
  dependency and makes builds non-reproducible.

See [README](../../README.md), [DESIGN](../../DESIGN.md) and
[ADR 0005](0005-react-shadcn-dashboardcn.md).
