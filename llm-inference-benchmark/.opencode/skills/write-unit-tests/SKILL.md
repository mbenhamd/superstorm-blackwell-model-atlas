---
name: write-unit-tests
description: Add deterministic Python and Bun tests that protect one behavior, preserve null semantics and never touch a real database by default.
---

# Write unit tests

## Placement

- Python: `tests/` mirrors `apps/`; `tests/api/` for the FastAPI app and
  `tests/scripts/` for operations. `pytest.ini` owns `testpaths = tests` and
  `pythonpath = .`.
- Web: `apps/web/tests/<topic>.test.ts`. A new unit file must be added to the
  explicit `test:unit` list in `apps/web/package.json`; the list is the gate.
- A browser or PostgreSQL test is opt-in and separately named. It must skip
  cleanly when its environment variable is absent, and a skip is reported as a
  skip.

## Shape

- One behavior per test, named as the invariant: `a stale version is refused`,
  `a missing value renders as an em dash`, `import is a no-op on replay`.
- Arrange, act, assert. Use a fake for the network, the probe or the database;
  do not mock the function under test.
- Prefer a table of cases for a pure function. Assert both the null case and
  the zero case when they differ.
- Assert the error type and message for a rejection, not only that it threw.
- A regression test must fail on the old code. State the bug it pins in the
  test name or a one-line comment.
- Do not assert on a timestamp, an ordering that the contract does not
  guarantee, or a raw log line. Freeze or inject time.

## Isolation

- A unit test never requires `POSTGRES_DSN`, a live endpoint or network access.
  Integration tests are gated by an explicit environment variable and use a
  disposable database.
- Fixtures are synthetic and labelled as such; never copy a real run, a
  customer value or a raw provider response.
- The C_max golden file is shared with Python. Regenerate it only through
  `scripts/generate_slo_parity_golden.py`, review the diff, and run both
  parity suites.

## Run

```bash
uv run pytest tests/path.py::test_name -q
uv run pytest -q
bun --cwd=apps/web run test:unit
```

Report the exact command, the number of tests and any skip. A green narrow test
does not replace the owning suite.
