# Settings management

- `apps/engine/settings.py` is the only owner of runtime settings. It reads
  `.env` from the repository root and the process environment; extra keys are
  ignored.
- Secret fields use `SecretStr` and have no default value. `empty` means absent
  or unset, never an empty-string default. Never print, serialise or log a
  resolved secret. A missing secret is a configuration error, not a reason to
  fall back to a public default.
- The public template is `.env.template`: key names and comments only. Copy it
  to `.env` locally; `.env` is never committed.
- Use the documented aliases rather than inventing a second name. For example,
  S3 credentials accept `MINIO_ACCESSKEY`, `S3_ACCESS_KEY` or
  `AWS_ACCESS_KEY_ID`; PostgreSQL uses `POSTGRES_DSN`.
- The web server reads `DATABASE_URL`, `RUNS_FILE`, `BENCH_API_ORIGIN`, `HOST`,
  `PORT` and the loopback guard `POC_ALLOW_REMOTE`. Bun reads `.env` from its
  working directory; when started with `--cwd=apps/web`, that is
  `apps/web/.env`.
- A settings change needs a test for the absent value, the valid value and the
  invalid value. Do not add a fallback that makes a misconfigured production
  process look healthy.
- Never commit a certificate path, a CA bundle, a registry credential, a
  connection target or a raw settings dump.
