# Typing and data structures

- Python 3.13: annotate public functions and module-level data. Use `X | None`
  for a value that may be absent; do not use an empty string or `0` as a
  sentinel.
- Prefer a frozen dataclass or a small typed model for a value that crosses a
  boundary. Do not pass a bare `dict` through three layers; validate it once.
- `ty` runs on `apps`, `tests` and `scripts`. Do not silence it with `Any` or
  `type: ignore` when a real narrowing is possible. If a cast is required,
  comment on the invariant it relies on.
- JSON and database rows are `unknown` until validated. Use the existing
  validators in `apps/web/src/domain/validation.ts` or the Pydantic models
  rather than asserting a shape.
- TypeScript runs with strict settings in both projects. Avoid `any`; use a
  discriminated union for a state machine, a `readonly` array for a fixture and
  a type guard at an external boundary.
- Keep null semantics in the type: `number | null` for an unmeasured value,
  `number` only after a finite check. Never let `NaN` reach the DOM.
- A record that carries an identity uses the seven-axis fields explicitly; do
  not hide them in a string key.
- Add a test that fails when a required field is removed, not only one that
  checks the happy path.
