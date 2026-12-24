# LLM inference benchmark

This framework ships in the [atlas](../README.md). From the atlas root, run `cd llm-inference-benchmark` before using the commands below. A normal clone includes the source, tests and pinned inputs. The [MI355X restore guide](../reports/mi355x-checkpoints.md#reading-the-results-on-another-computer) covers the separate database download and checksum verification.

Read the [benchmark parity playbook](docs/benchmark-parity-playbook.md) for the three default workloads, the optional long-code input, latency policy, migration checks and known limits. Run `uv run python -m scripts.quality.verify_performance_inputs` to rebuild the four core files and check every prompt and prefix offline.
Add `--include-probes` for all ten generation files. The ten SHA-256 digests
match the reference registry. The check compares token IDs across 76,668
prompt and prefix fields. The default SLO requires 99% success
and caps the prompt-based TTFT limit at 10 seconds. Re-score historical
levels under the same policy before comparing capacity.
The reconstructed fast tokenizer has a different file digest. Add
`--require-reference-tokenizer` to enforce byte identity. This strict check
currently fails. See [the two tokenizer checks](docs/benchmark-parity-playbook.md#d4-tokenization).

A portable benchmark and evidence console for LLM inference endpoints. The
repository measures an already-running endpoint under controlled workloads,
stores the results in PostgreSQL and renders the measured and reference views
side by side.

It does not deploy a model server, allocate GPUs or replace the inference
engine. See [DESIGN.md](DESIGN.md) for the architecture and the
[ADRs](docs/adr/) for the decisions behind it.

La [campagne MI355X](docs/mi355x-campaign.md) fournit les recettes par digest, l’ordre des essais TP8 à un client et le pilote de code avec notation par tests. Les [tâches de qualification AMD](docs/amd-benchmark-backlog.md) couvrent les datasets, les métriques, le backfill et le parcours de chaque modèle dans l’application.

For the [three-workload shortlist](docs/mi355x-campaign.md#campagne-prioritaire-sur-trois-charges),
run `uv run python -m scripts.mi355x_dispatch --free-gpus 8 --all-waves`.
The simulation filters incompatible workloads. See the same guide for authenticated
endpoints, opt-in long-context candidates and retaining repeated measurements.

Preview the [MI355X qualification plan](docs/mi355x-campaign.md#remplir-la-grille-pendant-la-qualification)
with `uv run python -m scripts.mi355x --plan --gpus 8 --fill-with chatbot-multiturn`.
Append `--csv` for the placement table. Use `--isolated` without a second workload
to plan isolated measurements.

Inspect a candidate and its workload limits offline with
`uv run python -m scripts.mi355x --profile MI-001`. The
[preflight guide](docs/mi355x-campaign.md#contrôle-hors-ligne-et-garage-yaml)
covers the KServe fragment, garage manifest and traceability checks. All
profiles are unmeasured until qualified on the target service.

## What is measured

Each experiment has a seven-axis identity: model, GPU type, GPU count, maximum
system replicas, runtime version, dataset and canonical runtime configuration.
Each concurrency level is a metric row attached to that experiment.

The engine records request counts, token rates, TTFT, inter-token latency,
end-to-end latency, durations and percentiles. It derives the sustainable
concurrency (`C_max`) from the stated SLO. With early stopping enabled, two
consecutive failures end the sweep. A missing value stays missing; a reference configuration
is never presented as a measurement.

For compatible v7 performance runs the CLI reads `/metrics` before and after
each measured level. Use `--no-server-telemetry` for shared endpoints or
when metrics access is unavailable. The CLI leaves prefix caches untouched.
See [server measurements](docs/benchmark-parity-playbook.md#p1-generation-payload)
for units, sampling limits and replay.

To investigate a runtime-key difference offline, save one unwrapped
`system_config` object as local JSON and run
`uv run python -m scripts.quality.compare_runtime_identity system-config.json`.
It prints only the two short keys. The [comparison procedure](docs/benchmark-parity-playbook.md#p5-timing-and-identity)
explains when they can differ and how to check an expected key.

Three evidence classes are kept distinct:

| Class | Source | Enters rankings? |
|---|---|---|
| measured | this stack, this identity | yes |
| reference | pinned catalog or launch configuration | no |
| external | published third-party result | no |

### Checking a candidate before measurement

Run these optional checks on an isolated endpoint before a timed run. The
quality check sends synthetic generation requests and can warm a cache.
Set `ENDPOINT` to the server origin and `MODEL` to its served model ID. Use
the tensor-parallel size and context limit from the intended manifest.

```sh
uv run python -m apps.engine.infra.effective_config_probe "$ENDPOINT" \
  --model "$MODEL" --tensor-parallel-size 4 --max-model-len 131072
uv run python -m apps.engine.infra.quality_gate --endpoint "$ENDPOINT" --model "$MODEL"
```

The configuration check returns success only when every requested field
matches. Missing, ambiguous and conflicting evidence stays unknown. The
quality check tests fixed answers, including two requests with a common
prefix. It cannot certify cache hits, full-context accuracy or numerical
equivalence between runtimes. Keep the results separate from measured SLOs.

A timed performance file repeats across passes. Budgeted levels retain the
duration ceiling. See [file replay and metric sampling](docs/benchmark-parity-playbook.md#r7-conversation-samples-versus-turn-requests).
The console groups unmatched measurements separately by recorded source,
hardware, configuration and runtime. A replica ceiling alone cannot supply
the observed GPU count for a multi-replica rate.

## Repository map

| Path | Contents |
|---|---|
| `apps/engine` | Benchmark engine, identity, datasets, persistence, scheduler |
| `apps/api` | FastAPI read and mutation routes, SPA serving |
| `apps/web` | Bun + React 19 console, domain math, POC server, tests |
| `scripts` | Schema setup, migrations, catalog load, backfill |
| `tests` | Python unit and integration tests |
| `data` | Pinned model catalog and provenance |
| `config` | Frozen dataset and Guidellm settings |
| `docs` | Design notes, ADRs and analysis |
| `tokenizers` | Vendored tokenizer assets |

## Prerequisites

- Python 3.13 and [uv](https://docs.astral.sh/uv/) 0.11;
- Bun 1.4 for the console and the compiled probe;
- Go Task 3.55 for the task shortcuts (optional);
- PostgreSQL 16 or newer for measured data (optional for reference views).

No hosted service is required for the default checks. Docker is optional and is
only used for the images described below.

## Quick start

```sh
cp .env.template .env          # fill values locally; never commit .env
uv sync --all-groups --frozen
bun install --cwd=apps/web --frozen-lockfile
```

Start the API:

```sh
uv run uvicorn apps.api.main:create_app --factory --host 127.0.0.1 --port 8888
```

Start the development console in another shell:

```sh
bun --cwd=apps/web run dev
```

The API serves the built console from `apps/web/public` when it exists. The
development server proxies `/api/bench-cards` to `BENCH_API_ORIGIN`, which
defaults to `http://127.0.0.1:8888`; set it explicitly when the API runs
elsewhere.

The same entrypoints are available through Task:

```sh
task -l
task web:api
task web:dev
task web:build
task web:check
task web:test
```

## Offline and reproducible installs

When the uv and Bun caches already contain the locked artifacts:

```sh
uv sync --all-groups --offline --frozen --reinstall
bun install --cwd=apps/web --frozen-lockfile --offline
```

The Python project is intentionally not installable (`package = false`).
Commands run from this directory with `uv run`. The Bun lockfile is
`apps/web/bun.lock`; changing `package.json` without it is a review failure.

## Checks

```sh
uv run pytest -q
uv run ruff check apps tests scripts
uv run ruff format --check apps tests scripts
uv run ty check apps tests scripts

bun --cwd=apps/web run typecheck
bun --cwd=apps/web run test:unit
```

The web `test:unit` script names every suite explicitly so a new test file
cannot be silently skipped. Browser tests are opt-in:

```sh
bun --cwd=apps/web run browser:install
bun --cwd=apps/web run build
BENCH_BROWSER=1 bun --cwd=apps/web run test:browser
```

PostgreSQL integration tests are also opt-in. Set `TEST_DATABASE_URL` for the
POC repository tests and `TEST_AUTHORITATIVE_DATABASE_URL` for the
authoritative adapter tests. The backfill integration tests use
`BENCH_BACKFILL_TEST_SOURCE_DSN` and `BENCH_BACKFILL_TEST_TARGET_DSN`; without
those variables they are skipped, not failed.

## Database setup

The schema scripts are additive and dry-run by default. Inspect the planned
statements, then apply them explicitly:

```sh
uv run python -m scripts.db.create_experiments_table
uv run python -m scripts.db.create_experiments_table --apply
uv run python -m scripts.db.create_metrics_table --apply
uv run python -m scripts.db.create_models_table --apply
uv run python -m scripts.db.create_scheduled_experiments_table --apply
uv run python -m scripts.db.load_models --apply
```

The Python engine and both experiment and metric creation commands default to
the v7 generation schema. The commands accept `--v7` for compatibility.
For an existing typed installation, set `POSTGRES_METRICS_LAYOUT=typed` and
pass `--typed` to both creation commands. Check the target database and
`POSTGRES_SCHEMA` before applying DDL. Keep the console POC separate.

### Loading a newer Atlas catalog

The unqualified loader uses the bundled catalog. To use a reviewed Git
revision instead, replace the final load command above with the following
commands. From this directory use `ATLAS_REPO=..` for the enclosing atlas.
Set `ATLAS_CARDS` to a new JSON file outside the checkout.

```sh
export ATLAS_COMMIT=2b0276dc721bccb79d3f198a233d147dc3412f9d
uv run python -m scripts.db.project_atlas --repo "$ATLAS_REPO" --commit "$ATLAS_COMMIT" --output "$ATLAS_CARDS"
uv run python -m scripts.db.load_models --catalog "$ATLAS_CARDS" --dry-run
uv run python -m scripts.db.load_models --catalog "$ATLAS_CARDS" --apply
```

A verified projected document can travel on its own. Run just the last two
commands at the destination. The upsert replaces matching model keys and
preserves other rows. Check the target schema and take a backup first.
After the model cache refreshes, inspect `/api/models` and
`/api/model-card/{key}`. Rebuild the web image if it contains an older
compiled snapshot probe. The uncompiled local service can run the probe
directly with Bun. See [ADR 0012](docs/adr/0012-pinned-atlas-import.md)
for reference counts, alias handling, revision matching and the distinction
between a model card and an eligible measured deployment.

### Upgrading an existing Python database

For a typed schema, first test a restored copy with
`uv run python -m scripts.db.migrate_metrics_capability`. This read-only
check reports coverage and divergent payloads. The separate `--execute`
and `--rollback` operations require exclusive access and can drop columns.
Retain the backup. Remove the typed override only after successful conversion. See
[ADR 0011](docs/adr/0011-generation-metrics.md) for units, historical
comparability, rollback limits and unsupported clients.

Run `uv run python -m scripts.db.backfill_experiments_from_domino --root ./runs`
to preview the latest eligible runs from a prepared local snapshot. Confirm
only when ready to replace the matching experiment measurements in v7.
The command accepts `--yes` for unattended writes. Use the portable import below to add only missing measurements.

## Portable results backfill

The backfill moves results between two PostgreSQL databases through a
self-contained bundle. It uses only the three commands below; `verify` is an
optional integrity check. Connection strings are read from the environment and
are never printed or stored in the bundle.

```sh
export BENCH_BACKFILL_SOURCE_DSN=...   # source database, read-only snapshot
export BENCH_BACKFILL_TARGET_DSN=...   # receiving database

# 1. Export a versioned bundle from a consistent read-only snapshot.
uv run python -m scripts.backfill_results export --bundle ./lot-001

# 2. Verify the unpacked files and preview changes in the receiving database.
uv run python -m scripts.backfill_results verify --bundle ./lot-001
uv run python -m scripts.backfill_results plan --bundle ./lot-001

# 3. Apply the plan; re-running the same bundle is a no-op.
uv run python -m scripts.backfill_results import --bundle ./lot-001 --apply
```

`export` accepts `--since`, `--until`, `--model-name`, `--dataset`,
`--gpu-type`, `--runtime-version` and `--batch-size`. `plan` and `import` accept
`--target-dsn` and `--schema`; `import` also accepts `--resume` and
`--checkpoint-dir`. Passing a DSN on the command line is supported. Prefer a
silent prompt so the value is not written into shell history:

```sh
read -r -s -p "source DSN: " BENCH_BACKFILL_SOURCE_DSN; echo
export BENCH_BACKFILL_SOURCE_DSN
read -r -s -p "target DSN: " BENCH_BACKFILL_TARGET_DSN; echo
export BENCH_BACKFILL_TARGET_DSN
```

An environment variable is not automatically hidden from process listings;
disable history for the session or clear the entry explicitly when that matters.

The bundle contains JSON Lines and a versioned manifest with the schema and
normalization versions, export identity, filters, columns and declared types,
row counts, byte sizes and SHA-256 digests. It excludes source UUIDs, DSNs,
local paths, node addresses, raw provider responses, conversations and
scheduled cards. A sensitive or unknown configuration key is rejected by a
positive allowlist.

A v7 source exports generation experiments in a `generation-v7` bundle.
Use the same importer revision on the receiving side. A v7 destination also
accepts legacy `authoritative-v1` bundles when their measurements fit its
columns. A typed destination accepts only legacy bundles.
The importer checks the physical tables regardless of the engine setting.
On first transfer, repeat the plan after import. Every level should be
identical, with zero additions and conflicts.

### What the receiving operator configures

Before `import --apply`, the operator must provide:

- a reachable receiving PostgreSQL database and a role with read, insert and
  table-lock privileges on `experiments` and `metrics`;
- the destination schema, if it is not on the default search path;
- the `experiments` and `metrics` tables, provisioned separately from import;
- enough disk for the bundle and the destination tables;
- a writable checkpoint directory when `--resume` or a custom
  `--checkpoint-dir` is used.

The receiving environment does not need access to the source database. The
source operator exports the bundle; the receiving operator validates and
imports it. A collision or ambiguous identity aborts the whole lot and leaves
the destination unchanged. Import does not start benchmark tasks or schedule
cards.

Import serializes writers with a table-level `SHARE ROW EXCLUSIVE` lock inside
its serializable transaction. It keeps no session state, so direct,
session-pooled and transaction-pooled PostgreSQL endpoints are supported as
long as every statement of one transaction reaches the same backend, as in
standard PostgreSQL and PgBouncer transaction mode. A pooler that splits a
transaction across backends is unsupported.

## Containers

Three files separate the build concerns:

- `Dockerfile.web` builds the static console and compiles the snapshot probe
  with Bun;
- `Dockerfile` is the API image; it copies those artifacts and serves the
  prepared bundle;
- `Dockerfile.local` is the development image with the full source tree and all
  dependency groups.

Public base images are the defaults. Override `PYTHON_IMAGE`, `BUN_IMAGE` or
`UV_IMAGE` for a mirror, and pass `UV_INDEX_URL` or `NPM_REGISTRY` only when the
caller explicitly supplies a package proxy. No credential, site name or release
destination belongs in a Dockerfile.

```sh
docker build -f Dockerfile.web -t bench-web .
docker build -f Dockerfile -t bench-api .
docker build -f Dockerfile.local -t bench-local .
```

The API image launches the importable factory:

```sh
uv run uvicorn apps.api.main:create_app --factory --host 0.0.0.0 --port 8888
```

Database access and the existing inference endpoint are configured
independently at run time. The image embeds neither a DSN nor an endpoint. The
engine reads its target from the deployment manifest or the manual system
metadata; the API reads `POSTGRES_DSN`; the web server reads `DATABASE_URL`,
`RUNS_FILE` and `BENCH_API_ORIGIN`.

## Configuration

Copy [`.env.template`](.env.template) to `.env` for the Python entrypoints. Bun
reads `.env` from its working directory, so the console server uses
`apps/web/.env` when it is started with `--cwd=apps/web`; export the web
variables in the shell or copy `apps/web/.env.example` there when the POC server
needs a database. The template lists key names, not values. The main groups
are:

- `POSTGRES_DSN`, `POSTGRES_SCHEMA`, `DATABASE_URL` — database access;
- `BENCH_BACKFILL_SOURCE_DSN`, `BENCH_BACKFILL_TARGET_DSN` — backfill endpoints;
- `S3_*`, `AWS_CA_BUNDLE` — optional dataset download;
- `BENCH_API_ORIGIN`, `HOST`, `PORT`, `RUNS_FILE` — console server;
- `TEST_*`, `BENCH_BROWSER` — opt-in integration checks.

Never commit `.env`, a DSN, a token or a raw benchmark output. The publication
rules in [AGENTS.md](AGENTS.md) apply to files, filenames, commits and pull
requests.

## Documentation

- [DESIGN.md](DESIGN.md) — architecture, data flow, identity and failure modes;
- [Guidellm benchmarking stack](docs/guidellm-benchmarking-stack.md) — how a
  run is produced and what its metrics mean;
- [ADRs](docs/adr/) — portable UI, evidence, PostgreSQL, Bun, UI stack, catalog;
- [Interactive NVFP4 analysis](docs/analysis/glm-5-3-nvfp4-interactivity.html) —
  what to measure for an interactive GLM-5.3 NVFP4 deployment;
- [Agentic long-context analysis](docs/analysis/glm-5-3-nvfp4-interactivity-aclong.html)
  — the same model under an agentic long-context workload.

## Status and limits

The default checks are CPU-only. A green unit suite proves the contracts, not a
model's serving performance. Measured claims require a recorded run with its
seven-axis identity; published results remain a separate evidence class. The
POC Bun server is not an authenticated production service, and the console's
reference views are only as current as the pinned catalog.

## License and notices

See [LICENSE](LICENSE), [NOTICE.md](NOTICE.md) and [SECURITY.md](SECURITY.md).
