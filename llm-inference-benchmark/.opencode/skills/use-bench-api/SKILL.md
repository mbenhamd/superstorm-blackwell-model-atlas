---
name: use-bench-api
description: Read and exercise the local Bench API with explicit confirmation for mutations and no embedded targets.
---

# Use the Bench API

Start the service on loopback:

```bash
uv run uvicorn apps.api.main:create_app --factory --host 127.0.0.1 --port 8888
```

The console server uses `BENCH_API_ORIGIN`, default
`http://127.0.0.1:8888`. Never point it at an unidentified host.

## Read routes

```bash
export BENCH_API_ORIGIN="${BENCH_API_ORIGIN:-http://127.0.0.1:8888}"
curl --fail-with-body "$BENCH_API_ORIGIN/api/meta"
curl --fail-with-body "$BENCH_API_ORIGIN/api/snapshot" -o /tmp/snapshot.json
curl --fail-with-body "$BENCH_API_ORIGIN/api/bench-cards"
curl --fail-with-body "$BENCH_API_ORIGIN/api/models"
```

`GET /api/snapshot` returns the raw probe bytes. If the probe is unavailable it
returns `503 {"detail":"Snapshot unavailable"}`; treat that as an unavailable
snapshot, not as an empty one. `GET /api/datasets`,
`/api/sustainable-page`, `/api/compare-page`, `/api/intelligence-page`,
`/api/new-benchmark-page` and `/api/model-card/{key}` are read-only.

## Mutations

These require an explicit operator confirmation and a known database:

- `POST /api/bench-cards` — create a card;
- `POST /api/bench-cards/{id}/move` — versioned status transition;
- `POST /api/bench-cards/{id}/flags`, `/cancel`, `/garage`;
- `DELETE /api/bench-cards/{id}`.

A configuration or rule error returns `400`; an unavailable board can return
`503`. A stale card version or an illegal transition returns `409`; reload and
retry through the documented state machine. Never bypass the API with ad-hoc
SQL.

## Evidence

Capture the status code, a short response excerpt and the route. Do not paste a
DSN, endpoint, cookie, authorization header or raw database row into a report.
If you need a write, state the target, the payload and the rollback first and
wait for confirmation.
