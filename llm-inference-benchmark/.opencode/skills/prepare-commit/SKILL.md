---
name: prepare-commit
description: "Prepare a reviewable commit: verify the ticket scope, run the gates, scan for private data and ask for explicit confirmation."
---

# Prepare commit

Do not commit automatically. Prepare the change and present the evidence; the
operator confirms the commit explicitly.

## 1. Scope

- Read the ticket's file list. `git status --short` must show only those files,
  plus an extra file whose necessity is explained in the commit.
- Never stage with `git add -A` or `git add .`. Stage each path after reviewing
  it.
- `git diff --cached --stat` and `git diff --cached` must match the intended
  change. A generated file can carry a secret just as easily as source code.
- Do not rewrite a commit that has already been reviewed. A correction is a new
  commit with the same step number and a short reason.

## 2. Gates

Run the narrowest test first, then:

```bash
uv run pytest -q
uv run ruff check apps tests scripts
uv run ruff format --check apps tests scripts
uv run ty check apps tests scripts
bun --cwd=apps/web run typecheck
bun --cwd=apps/web run test:unit
```

Add `bun --cwd=apps/web run build` for a client change, and the opt-in browser
or PostgreSQL suite when the change touches that path. A skipped suite is not a
pass.

## 3. Publication scan

Check the staged diff, not only the working tree:

```bash
git diff --cached --check
git diff --cached | grep -nE '/(Users|home)/|BEGIN .*PRIVATE|AKIA|Bearer |postgres(ql)?://|password|token|kubeconfig' || true
```

Review every hit. Allowed: a loopback bind address, a placeholder such as
`<database-dsn>`, a public documentation URL. Forbidden: a real host, account,
tenant, cluster, namespace, registry, certificate path, DSN, raw response or
conversation.

## 4. Message and confirmation

Propose a message in the repository's form: `<step>: <short summary>`. State
the files, the tests actually run, the result and any limitation. Ask for
explicit confirmation before running `git commit`. After the commit, report the
SHA and verify `git status --short` is clean.
