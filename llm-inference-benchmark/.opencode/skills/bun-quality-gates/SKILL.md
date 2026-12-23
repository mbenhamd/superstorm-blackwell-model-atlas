---
name: bun-quality-gates
description: Run the Bun, TypeScript 7, React 19, Tailwind 4, Effect 4 and PostgreSQL checks that this repository actually declares.
---

# Bun quality gates

Read `AGENTS.md`, `README.md` and `apps/web/package.json` first. Record
`bun --version` and the version that `bun test` prints; they can differ.

Run from the repository root, in this order:

1. `bun install --cwd=apps/web --frozen-lockfile`
2. `bun --cwd=apps/web run import:atlas --check`
3. `bun --cwd=apps/web run import:external --check`
4. `bun --cwd=apps/web run typecheck`
5. `bun --cwd=apps/web run test:unit`
6. `bun --cwd=apps/web run build`

`test:unit` names exactly 21 suites in `package.json`. If a test file is added,
add it to that explicit list; do not rely on a glob that silently changes the
gate. `build` writes `apps/web/public/` and `apps/web/preview.html`; review the
diff instead of committing a stale artifact.

Opt-in suites, only with an explicitly isolated database or browser:

```bash
BENCH_BROWSER=1 bun --cwd=apps/web run test:browser
TEST_DATABASE_URL=<isolated-db> bun --cwd=apps/web run test:postgres
TEST_AUTHORITATIVE_DATABASE_URL=<isolated-db> \
  bun --cwd=apps/web run test:authoritative
```

`test:authoritative` needs the schema created by `scripts/db/`; `test:postgres`
must never point at a database that holds data you care about. A skipped suite
is not a passing suite.

Python gates are separate:

```bash
uv run pytest -q
uv run ruff check apps tests scripts
uv run ruff format --check apps tests scripts
uv run ty check apps tests scripts
```

Do not report an unexecuted command as passing. Record the command, the
version, the result and any limitation in the private journal or the final
report.
