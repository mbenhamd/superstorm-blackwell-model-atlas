---
description: List stored experiments and their metric levels in read-only mode.
---

# List runs

Use the diagnostic command, never an ad-hoc SQL query:

```bash
uv run python scripts/list_experiment_runs.py --json --limit 50
```

Optional filters:

```bash
uv run python scripts/list_experiment_runs.py --model-name <model> --dataset <dataset>
```

The script reads `POSTGRES_DSN` from the environment when `--dsn` is omitted.
It prints bounded results and never prints the DSN. If the variable is absent,
say so and stop; do not search the filesystem or a shell history for a
connection string.

Summarise the returned fields only: experiment id, model, GPU type and count,
runtime version, dataset, run date and the number of metric levels. Do not
include raw metric rows, conversations or provider responses. A missing
database is a limitation, not a reason to fabricate a list.
