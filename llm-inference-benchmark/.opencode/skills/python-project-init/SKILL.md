---
name: python-project-init
description: Set up a portable uv-based Python project with Ruff, ty, pytest and reproducible offline installs.
---

# Python project init

Use `uv`; never install into the system interpreter with `pip`.

## Baseline

```bash
uv --version
uv python install 3.13
uv init --bare
uv add <runtime-dependency>
uv add --group dev pytest ruff ty
uv sync --all-groups
```

`pyproject.toml` should pin the interpreter range, list runtime dependencies,
and keep development tools in a `dev` group. A non-package project sets
`[tool.uv] package = false` and runs modules from the repository root.

## Quality configuration

```toml
[tool.ruff]
target-version = "py313"
line-length = 100

[tool.ruff.lint]
select = ["E", "F", "I", "UP", "B"]

[tool.ruff.format]
quote-style = "double"
```

Put pytest configuration in one file (`pytest.ini` or `[tool.pytest.ini_options]`)
with `testpaths` and `pythonpath = .`. Do not duplicate it in several files.

## Reproducibility

- Commit `uv.lock`. Use `uv sync --frozen` in CI and `--offline --frozen` when
  the environment has no network.
- A lock refresh is its own reviewed change; do not mix it with a feature.
- A test must not require a live database or network unless an explicit
  environment variable selects that suite. Unit tests use fakes.
- Run `uv run pytest -q`, `uv run ruff check .`, `uv run ruff format --check .`
  and `uv run ty check` before declaring the project ready.

## Hygiene

- No secrets in `pyproject.toml`, fixtures or test names.
- No absolute local path in a default value.
- A new dependency needs a licence check, a reason and a lockfile update.
