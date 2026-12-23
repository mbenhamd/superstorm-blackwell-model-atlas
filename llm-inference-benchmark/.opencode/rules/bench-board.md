# Bench board rules

The kanban is a planning interface, not a measurement store.

- Statuses are exactly `Backlog`, `Scheduled`, `Running`, `Complete`, `Failed`.
- Allowed transitions are `Backlog → Scheduled`, `Scheduled → Running|Backlog`,
  `Running → Complete|Failed`, and `Failed → Backlog|Scheduled`. Every other
  transition is a conflict.
- A move carries the card version. A stale version is rejected; reload before
  retrying. Never force a move by editing the row.
- A card schedules at most `MAX_DATASETS` (6) workloads. Validate the deployment
  against the catalog before creating the card.
- A card records a deployment identity, a reason, a GPU allocation and a
  schedule; it does not invent throughput, latency or a result.
- `Complete` is terminal. A failed card can be retried through `Backlog` or
  `Scheduled`; any other recovery creates a new card.
- Creation, moves and deletion are mutations. Ask for confirmation, use the
  API or the console rather than ad-hoc SQL, and never run a mutation against
  an unidentified database.
- Dry-run first for any script that touches `scheduled_experiments`. Review the
  version, the target id and the resulting state before applying.
- Tests belong in `apps/web/tests/bench-board.test.ts` and, for the API, in
  `tests/api/`; cover a stale version, an illegal transition and an unknown id.
