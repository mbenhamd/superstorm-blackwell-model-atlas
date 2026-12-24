# Design — LLM inference benchmark

This document describes the interfaces and decisions of the execution
repository. It is not a deployment runbook and contains no environment-specific
targets. The [README](README.md) covers local commands; the
[ADRs](docs/adr/) record why the main choices were made.

## 1. Purpose and boundaries

The repository measures how an already-running inference endpoint behaves under
controlled workloads. It answers questions such as:

- What concurrency is sustainable under a stated latency SLO?
- How do TTFT, inter-token latency, throughput and error rate change across a
  concurrency ladder?
- Which measured configuration is the fastest one that still passes the quality
  and SLO floors?
- How does a local measurement compare with a published result, without
  pretending the two are the same evidence?

It does **not** deploy a model server, allocate GPUs, provision a cluster or
replace the inference engine. The scheduling board plans work; it does not own
the serving stack.

## 2. Components

| Component | Path | Responsibility |
|---|---|---|
| Engine | `apps/engine` | Settings, run identity, endpoint probe, dataset building, Guidellm execution, metric extraction, PostgreSQL persistence |
| Scheduling | `apps/engine/domains/scheduling` | Kanban cards, GPU grid, dropzone inspection, runner thread, in-app tick |
| Dashboard domain | `apps/engine/domains/dashboard` | Catalog reads, model and dataset pages, comparison, SLO assessment, snapshot service |
| FastAPI app | `apps/api/main.py` | Read routes, card mutations, scheduler lifespan, SPA serving |
| Web domain | `apps/web/src/domain` | Pure TypeScript calculations, validation, catalog projection |
| Web server | `apps/web/src/server` | POC Bun server, memory/PostgreSQL repository, authoritative adapter, snapshot probe |
| Web client | `apps/web/src/client`, `components`, `blocks` | Hash-routed React console |
| Operations | `scripts` | Schema setup, migrations, catalog load, backfill, extraction |
| Data | `data`, `config`, `tokenizers` | Pinned catalog, frozen benchmark settings, tokenizer assets |

The Python and TypeScript layers share a domain vocabulary but not a runtime.
The API returns JSON; the web client validates it at the boundary.

## 3. Data flow

```
workload + deployment manifest
          │
          ▼
   engine (Guidellm) ──► report + metrics ──► PostgreSQL
          │                                   experiments / metrics
          │                                   (seven-axis identity)
          ▼
   snapshot probe (compiled Bun) ──► GET /api/snapshot ──► web console
                                              │
                                              └──► GET /api/* read routes
```

The API can also read the catalog without a database. In that mode the console
renders reference data and clearly marks measured sections as unavailable.

## 4. Run identity

An experiment is identified by seven axes:

1. `model_name` — canonical weights slug;
2. `gpu_type`;
3. `num_gpus`;
4. `max_system_replicas`;
5. `runtime_version` — engine, version and flavour;
6. `dataset`;
7. `runtime_config` — canonical JSON, not the raw launch text.

The pair `(model_name, gpu_type)` is not enough: two tensor-parallel layouts or
two dataset variants are different experiments. The database enforces the
seven-axis uniqueness; the importer refuses an ambiguous identity instead of
merging it.

Metrics are attached per `(experiment_id, concurrency)`. A concurrency level is
one measured point, not a new experiment. The engine writes the full ladder;
the console reads the levels it needs.

For matched MI355X campaigns, the runtime JSON includes the SHA-256 of the
pinned launch. The exact YAML digest stays in system metadata. See
[ADR 0007](docs/adr/0007-mi355x-provenance.md) for snapshot validation,
legacy records and replay.

The runtime comparison tool applies a separate reference projection to one
unpacked system configuration. It shares no write path with migrations,
experiment upserts or console links. Quantization inferred from a name is a
grouping hint. Always compare the artifact revision and deployment metadata.

## 5. Metrics and evidence

In v7, the common columns hold request counts, request latency in
`request_latency_ms`, durations, requests per second and input tokens per
second. The `generation_metrics` JSONB object holds TTFT, ITL, prompt mean,
output and total rates and generation percentiles when available. Legacy
typed databases keep generation fields in individual columns.

The CLI probes the selected storage layout before a persistent run. Each
completed performance level can add two server observations to v7 through
`server_telemetry.json`. The ladder collects these outside GuideLLM timing.
[ADR 0013](docs/adr/0013-generation-parity.md) defines attribution, replay
and failure handling. A manual run snapshots the request settings actually
accepted by the endpoint without modifying the source YAML.

The authoritative adapter reads both formats. The POC store uses its own
schema. [ADR 0012](docs/adr/0012-pinned-atlas-import.md) describes the
separate model import and the constraints on associating a measurement
with an export or a deployment.

Three evidence classes are kept separate:

- **measured** — this stack, this run, this identity;
- **reference** — a pinned catalog or launch configuration;
- **external** — a published result with its own source and workload.

Only measured rows enter rankings, capacity and SLO comparisons. External rows
are shown in the published lens with their own labels. A model-level index is
not a configuration measurement.

Missing values stay missing. A rate must state its denominator. Where input and
output tokens are both known, their sum must match the reported total.

## 6. SLO and capacity

The generation SLO requires at least 99% successful requests, a positive
prompt mean and both p95 latency thresholds. Count errors and incomplete
requests in the denominator. Cap the prompt-based TTFT limit at 10 seconds.
Joint per-request goodput retains its own evaluated count and divides passes
by all requests. See [the measurement rules](docs/benchmark-parity-playbook.md#p3-joint-goodput).
`C_max` is the highest passing concurrency before two consecutive failures.
A single noisy level does not stop the ladder.
The web and Python implementations are checked against a shared parity golden
file so the console cannot silently disagree with the engine.

Capacity is derived from measured levels, not from a vendor headline. A
configuration with no passing level is reported as such; it is not assigned a
synthetic capacity.

## 7. API and console

`GET /api/campaign-plan` previews MI355X qualification groups on an empty
grid. It shares the CLI planner and leaves live cards unchanged. See
[ADR 0008](docs/adr/0008-mi355x-packing.md) for the objective and limits.

The FastAPI app exposes read routes for catalog pages, datasets, models,
comparison, sustainable assessment and the benchmark board, plus mutation
routes for cards. `/api/snapshot` returns the compiled probe's stdout bytes
unchanged; a missing or invalid probe produces a typed 503, not a partial
document.

The console has eleven canonical hash routes: TL;DR, Intelligence, Throughput,
Compare, Engine, Models, Architecture, Deployments, Published, New benchmark and
Methodology. Old route names resolve to the canonical route and parameters.
The client validates every API payload before rendering it.

## 8. PostgreSQL and portable backfill

The database boundary has three rules:

1. **Reads are explicit.** A connection string comes from an argument or a
   documented environment variable; there is no implicit localhost fallback.
2. **Writes are planned.** The backfill's `import` is a dry run unless
   `--apply` is present. It uses a serializable transaction and an advisory
   lock, re-plans inside the transaction and writes only missing experiments
   and concurrency levels.
3. **Schema changes are separate.** Import never creates or alters a table.
   Table creation is additive and dry-run by default. The default Python
   [generation layout](docs/adr/0011-generation-metrics.md) has a separate
   transactional migration with explicit forward and rollback commands.
   The portable adapter detects the physical layout. It exports generation
   rows from v7 and reads legacy typed bundles. An incompatible schema or an
   unrepresentable measurement stops the import before writing.

A bundle contains JSON Lines plus a versioned manifest with the schema version,
normalization version, export identity, filters, columns, declared types, row
counts, byte sizes and SHA-256 digests. It excludes source UUIDs, DSNs, local
paths, node addresses, conversations, raw provider responses and scheduled
cards. Sensitive configuration keys are rejected by a positive allowlist.

The import is idempotent: a replayed bundle adds nothing, an identical level is
skipped and a conflicting level aborts the whole lot. A checkpoint binds the
destination identity and the bundle content hash; it never stores the DSN.

## 9. Containers and CI

Three Dockerfiles separate concerns:

- `Dockerfile.web` uses Bun to build the static console and compile the
  snapshot probe;
- `Dockerfile` is the Python API image; it copies those prepared artifacts and
  launches `apps.api.main:create_app`;
- `Dockerfile.local` adds the development dependency group and the full source
  tree for local work.

Base images and package proxies are build arguments. No private registry,
credential, site or release destination is embedded. The CI file is a generic,
inert pipeline: it installs declared dependencies and runs checks; it publishes
nothing unless a caller supplies an explicit destination.

## 10. Failure handling

- A missing database leaves the reference console usable and measured views
  unavailable.
- A missing snapshot probe returns 503; it is not replaced by stale bytes.
- A malformed import bundle fails validation before the first write.
- A collision or ambiguity aborts the lot; the destination is unchanged.
- A failed scheduler step is recorded on the card and does not silently start a
  new run.
- Browser tests are opt-in; a missing Chromium is a skip, not a pass.

## 11. Testing

The default gates are CPU-only and offline once dependencies are cached:

```sh
uv run pytest -q
uv run ruff check apps tests scripts
uv run ruff format --check apps tests scripts
uv run ty check apps tests scripts
bun --cwd=apps/web run typecheck
bun --cwd=apps/web run test:unit
```

Integration tests that need PostgreSQL or a browser are gated by explicit
environment variables and are documented in the README. The final acceptance
gate runs a synthetic experiment through the CLI, PostgreSQL, API and web
layers, then replays a backfill between two isolated databases.

## 12. Known limits

- The repository does not prove a model's quality; it records the quality floor
  supplied to it.
- External results are not normalised into a universal score.
- The POC Bun server is not an authenticated production service.
- The console's reference views are only as current as the pinned catalog.
- A measurement is valid for the recorded identity; changing any of the seven
  axes creates a new experiment.

See [README](README.md), [the Guidellm stack](docs/guidellm-benchmarking-stack.md)
and [the ADRs](docs/adr/).
