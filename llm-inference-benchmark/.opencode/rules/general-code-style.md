# General code style

- Python: Ruff is the formatter and linter (`select = E,F,I,UP,B`, line length
  100, target 3.13). Run `uv run ruff check apps tests scripts` and
  `uv run ruff format --check apps tests scripts`.
- TypeScript: both `tsconfig.json` and `tsconfig.client.json` must pass
  `bun --cwd=apps/web run typecheck`. Keep imports as ESM with the repository's
  `.js` suffix convention in server/domain code.
- Prefer a small pure function with an explicit input and output over a method
  that reads hidden state. Keep data transformation separate from rendering and
  from database access.
- Do not swallow an exception. Catch the narrow error, add context, or let it
  propagate. A fallback that changes a measurement into zero is forbidden.
- Keep functions focused; if a function needs a long comment to explain its
  control flow, split it.
- No debug prints, no commented-out code, no `TODO` without an owner and a
  testable condition.
- Do not add a dependency for a one-line helper. A new dependency needs a
  licence check and a lockfile update.
- Formatting-only changes stay in their own commit. A behavior change carries
  its test in the same commit.
