---
name: python
description: Write and review Python 3.13 in this repository with explicit types, narrow exceptions, async discipline and testable boundaries.
---

# Python in this repository

- Python 3.13, `uv run` from the repository root, no installable package.
- Annotate public functions and data. `ty` checks `apps`, `tests` and `scripts`.
- Ruff owns formatting and lint. Do not hand-format around it; run
  `uv run ruff format` and `uv run ruff check`.
- Prefer `pathlib.Path` to string paths and `dataclasses`/Pydantic models to
  untyped dictionaries at a boundary.
- Use `X | None`, never `Optional[X]`. A missing value stays `None`; do not
  turn it into `0` or `""`.
- Catch the narrowest exception. Add context with `raise ... from exc` or let it
  propagate. A broad `except Exception` needs a documented boundary and a test.
- Log through `loguru` with structured context. Never log a DSN, token, secret,
  raw provider response or local path.
- Async code: do not block the event loop with a synchronous HTTP or database
  call. Use the project's connection discipline (`apps/engine/infra/postgres.py`)
  and close resources in a `finally` or a context manager.
- A database write is explicit: dry-run or plan first, transaction, advisory
  lock where the script declares one, and no DDL during import.
- CLI: `argparse`/Typer with a `main()` guard; importable modules must have no
  side effect. `--help` is part of the contract.
- Tests: `pytest`, one behavior per test, a fake for the network/database,
  and an opt-in marker/environment gate for integration. Add a regression test
  before a fix.
- Run the narrow test, then `uv run pytest -q`, Ruff, format and `ty` before
  reporting green.
