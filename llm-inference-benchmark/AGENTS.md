# Repository guidelines

@instructions_importants.md

The local file above is an optional operator reference. It is intentionally
outside Git and may be absent on a fresh checkout; the public rules in this file
still apply. Never commit its contents, a copy of it or a path to a private
resource.

## Publication rules

This directory is part of the public atlas. Run framework commands from
`llm-inference-benchmark/` and review Git changes from the atlas root.
Keep customer, employer and operator
identities, allocation details, connection targets, correspondence, secrets and
raw benchmark outputs out of file contents, filenames, commit messages, pull
requests and review inputs.

- Use placeholders such as `<database-dsn>` and `<endpoint>`; never a real host,
  account, tenant, cluster, namespace or registry.
- Do not commit `.env`, credentials, CA bundles, certificates, database dumps,
  raw provider responses or unredacted logs.
- Review the staged diff and every outgoing commit, not only the files you
  edited. A generated file can carry a secret just as easily as source code.
- When a value is uncertain, write `unknown` and state what evidence would
  resolve it. Do not fill it from a neighbouring model or a similar run.

## Scope

The benchmark includes the engine, scheduler, API, console, schema scripts
and portable results backfill. Keep model reports and evidence registers in
the parent atlas. Keep generated audit bundles outside Git.

Read [README.md](README.md) and [DESIGN.md](DESIGN.md) before changing a public
interface. Record architectural decisions in [docs/adr](docs/adr/).

## Structure

| Path | Ownership |
|---|---|
| `apps/engine` | Benchmark engine, identity, datasets, persistence, scheduler |
| `apps/api` | FastAPI routes and SPA serving |
| `apps/web` | Bun/React console, domain math, POC server, tests |
| `scripts` | Schema setup, migrations, catalog load, backfill |
| `tests` | Python tests; `tests/scripts` covers operations |
| `data`, `config`, `tokenizers` | Pinned data and frozen configuration |

Python entrypoints run from the repository root with `uv run`; the project is
not installable. The web lockfile is `apps/web/bun.lock` and must stay in sync
with `apps/web/package.json`.

## Change workflow

1. Read the relevant contract and the existing implementation before editing.
2. Keep changes inside the ticket's file list. If an extra file is required
   (for example a test fixture), explain why in the commit and in the private
   implementation log.
3. Add or update a test for every behavior change. Run the narrowest test
   first, then the full gates.
4. Commit a coherent, tested change with a step number and a short summary.
5. Review the diff for private targets and raw outputs before publication.

Do not rewrite history that has already been reviewed, and do not mix unrelated
formatting with a behavior change.

## Checks

```sh
uv run pytest -q
uv run ruff check apps tests scripts
uv run ruff format --check apps tests scripts
uv run ty check apps tests scripts

bun --cwd=apps/web run typecheck
bun --cwd=apps/web run test:unit
```

Browser and PostgreSQL integration suites are opt-in; see the README for their
environment variables. A skipped integration suite is not a passing one.
`task -l` lists the same Python and web shortcuts.

## Data and measurement discipline

- The seven-axis identity is the experiment key; do not add a metric under a
  different identity.
- Measured, reference and external evidence stay separate. Only measured rows
  enter rankings, capacity or SLO comparisons.
- Preserve nulls, decimals, units and array order. Never turn an absent value
  into zero.
- A schema change is an explicit, dry-run-first script. Import performs no DDL.
- A backfill bundle contains no source UUIDs, DSNs, local paths, node addresses,
  conversations, raw provider responses or scheduled cards.
- A replayed import must add nothing and leave the destination unchanged on a
  collision.

## Documentation

- [README.md](README.md) — setup, commands, backfill and receiving environment;
- [DESIGN.md](DESIGN.md) — architecture and failure modes;
- [docs/guidellm-benchmarking-stack.md](docs/guidellm-benchmarking-stack.md) —
  measurement stack;
- [docs/adr](docs/adr/) — accepted decisions;
- [docs/analysis](docs/analysis/) — static analyses, labelled as unmeasured
  where applicable.

Links in documentation must be relative or public and must resolve on a fresh
checkout. Do not copy operational notes into a public document; describe the
interface and the decision instead.
