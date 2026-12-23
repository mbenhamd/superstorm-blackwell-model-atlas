---
name: interface-review
description: Audit Bench Console routes, accessibility, responsive behavior and visual consistency against DESIGN.md.
---

# Interface review

Read `DESIGN.md` and `AGENTS.md` first. `DESIGN.md` wins over generic visual
preferences; use `frontend-design` only on axes it leaves free.

## Routes

Open all eleven hash routes at 1440×900 and 390×844, light and dark:

`tldr`, `intelligence`, `throughput`, `compare`, `engine`, `models`,
`architecture`, `deployments`, `published`, `new-benchmark`, `methodology`.

Check the tab states: Throughput `tab=configuration`; Models
`tab=overview|precision`; Architecture `tab=attention|experts|walkthroughs`;
Methodology's local tabs. Open the legacy aliases from
`apps/web/src/client/state.ts` and verify each canonicalizes the URL with
`history.replaceState` (`overview`, `compare-runs`, `hardware`, `experiments`,
and the others).

## Exercise

- **TL;DR:** model combobox, GPU-shape select, setup sheet (focus moves in and
  returns, missing rings show `—`, workload switch keeps the sheet open).
- **Throughput:** KPI strip, Total/In-out toggle, SLO budget rings, external
  curves toggle, runtime versions and `overlay=versions`.
- **Compare:** basket selection, mixed-cohort guard, measured versus external
  labels, CSV/JSON export.
- **Engine:** matchup tip, per-workload verdicts, "every measured version",
  published comparison. A verdict exists only for a matched pair.
- **Models / Architecture:** text filter, precision tab, layer-map tooltips,
  keyboard open/close, `—` for unrecorded parameters and KV, no horizontal
  scroll at 390 px.
- **Deployments / Published:** search, facets, sort, zero-result state,
  repeated URL filters, paging and row expansion.
- **New benchmark:** create a card, move it through a legal transition, reject
  a stale version, and check the six-dataset limit.
- **Shared:** command palette, evidence sheet, SLO popover, workload dialog,
  chart Expand/Download/Copy, theme toggle, mobile menu, skip link.

Rings and load curves carry only bounded or ordered quantities with a text
value; never a time trend. Fewer than two levels reads `—`.

## Verify

```bash
bun --cwd=apps/web run build
BENCH_BROWSER=1 bun --cwd=apps/web run test:browser
```

Inspect screenshots or a real browser session; DOM counts alone do not prove
layout. Fix a shared component rather than every screen. Record the routes
checked, the viewport, the result and any limitation in the final report.
