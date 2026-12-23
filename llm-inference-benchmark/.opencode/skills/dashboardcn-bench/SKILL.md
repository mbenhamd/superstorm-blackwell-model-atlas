---
name: dashboardcn-bench
description: Choose, install and adapt dashboardcn primitives and blocks in Bench Console without overwriting local edits.
---

# dashboardcn in Bench Console

dashboardcn is an MIT-licensed shadcn registry of dashboard primitives and
composed blocks. The console vendors the result; it does not depend on the
registry at runtime. The upstream reference copy is
`.opencode/skills/dashboardcn/` (catalog, data conventions, props in
`references/api.md`). Precedence: `DESIGN.md`, `AGENTS.md`,
`benchmark-integrity`, this skill, then the upstream reference.

## Choose

1. Name the job: one number, a row of numbers, part of a whole, progress
   against a limit, a distribution, a ranking, a trend over concurrency, a
   table.
2. Prefer a block whose layout already matches. If it is close, edit it after
   installation instead of wrapping it.
3. Otherwise compose primitives (`composed-chart`, `bar-list`,
   `distribution-bar`, `tick-bar`, `segmented-meter`, `radial-gauge`,
   `data-table`, `metric-value`, ...).
4. Write a custom component only when no item carries the encoding.

## Install safely

The console script writes only new files and preserves local edits:

```bash
bun --cwd=apps/web scripts/dashboardcn-add.ts <name...> --dry-run
bun --cwd=apps/web scripts/dashboardcn-add.ts <name...>
```

It remaps `@/registry/dashboardcn/*` imports, lists missing primitives and npm
packages, and saves a differing upstream copy for a manual merge. It needs
network access; do not run it offline or commit its temporary files. Never run
a registry CLI that rewrites every bundled primitive in place.

Layout: primitives in `apps/web/src/client/components/ui/`, blocks in
`apps/web/src/client/components/blocks/`, helpers in
`apps/web/src/client/lib/`.

## Adapt

- Show full numbers for KPI values; compact notation belongs on axis ticks.
  A missing value is `—`, never `0`.
- A delta is a fraction; latency, errors and TTFT are "down is good". Inside
  the 3% tie band show "tie", not a coloured delta.
- One y-axis per chart. Load and sweep charts use concurrency, not time. Rings,
  gauges and tick bars show only bounded fractions.
- Series colours come from `--chart-1`…`--chart-5`; status colours are reserved
  for SLO and quality flags with a label.
- Remove demo furniture, invented data, gradients and brand marks. Every
  visible number needs a provenance label.
- Each chart gets `role="img"` and an aria-label with its values; test 390 px
  and dark mode.

Add a browser assertion for a new `data-testid`, update the relevant page in
`DESIGN.md`, then run `bun-quality-gates`.
