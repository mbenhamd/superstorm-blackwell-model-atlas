---
name: debug
description: Reproduce, isolate and explain a failure with evidence before changing code.
---

# Debug

1. **State the symptom** in one sentence: command, input, expected result and
   actual result. Include the exit code. Do not start from a guessed cause.
2. **Reproduce** with the smallest command. Prefer a single test:
   `uv run pytest tests/path.py::test_name -q` or
   `bun --cwd=apps/web test tests/file.test.ts`.
3. **Read the evidence.** The full traceback, the failing assertion, the
   request/response body, the schema error. Do not paste a DSN, token, private
   host or raw provider response into a note or commit.
4. **Isolate.** Remove one variable at a time: input, environment variable,
   dependency, fixture, database state. Check whether the failure is in the
   test, the adapter, the domain rule or the rendering.
5. **Form one hypothesis** and predict the observation that would confirm or
   reject it. Run the check. If it rejects the hypothesis, record why and move
   on; do not keep patching.
6. **Fix the cause**, not the symptom. Add a regression test that fails on the
   old code and passes on the new one.
7. **Re-run the narrow test, then the owning suite**, then the full gates.
   Report the exact commands and results, including anything still unknown.

Useful boundaries:

- Python: `tests/` mirrors `apps/`; `tests/scripts` covers operations.
- Web: `apps/web/tests/` has 21 unit suites; browser and PostgreSQL suites are
  opt-in.
- API: `tests/api/` exercises the real FastAPI app. A configuration or rule
  error is a 400; an unavailable board can be a 503. Do not infer success from
  a non-2xx response.
- Snapshot: a missing probe or invalid document is a 503 with a stable message;
  never replace it with an empty snapshot.

If a failure depends on a private environment, reduce it to a fake or a
fixture and state the limitation. Do not make the test pass by disabling it.
