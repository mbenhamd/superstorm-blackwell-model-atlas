# ADR 0004 — Bun as the only web toolchain

- **Status:** accepted
- **Date:** 2026-12-11
- **Deciders:** benchmark maintainers

## Context

The web console needs a package manager, a bundler, a test runner and a small
HTTP server. Maintaining parallel Node/npm, Vite and Jest toolchains increases
lockfile drift and makes the offline path harder to explain.

## Decision

Bun is the single web toolchain:

- `bun install --frozen-lockfile` installs from `apps/web/bun.lock`;
- `bun run build` bundles the client and Tailwind CSS into
  `apps/web/public`;
- `bun test` runs the unit suites;
- `bun src/server/index.ts` serves the POC API and static files;
- `bun build --compile` produces the snapshot probe.

Python remains the engine and API runtime. Bun is not used to run Python.

## Consequences

- One lockfile and one command family cover install, build, test and serve.
- The compiled probe is a single executable and can run from the API image.
- CI and local checks must use the pinned Bun version declared in the
  Dockerfiles; a different Bun may change the lockfile or bundler output.
- Node-only packages are accepted only when Bun can execute them; native
  addons need an explicit compatibility check.

## Alternatives considered

- **Node + npm + Vite + Vitest:** rejected because it duplicates the package
  manager, bundler and runner already provided by Bun.
- **Bun only for development:** rejected because the production bundle and
  probe would then depend on a second toolchain.

See [README](../../README.md), [DESIGN](../../DESIGN.md) and
[ADR 0001](0001-portable-ui.md).
