---
description: Compare two measured benchmark runs without writing to the database.
agent: experiment-comparator
---

# Compare runs

1. Ask for two run or experiment ids, or list the latest bounded set:

   ```bash
   uv run python scripts/list_experiment_runs.py --json --limit 20
   ```

   The command is read-only and uses `POSTGRES_DSN` from the environment. Never
   paste a DSN into the conversation or a command line.

2. Confirm the seven-axis identity of both runs: model, GPU type and count,
   replica limit, runtime version, dataset and canonical runtime configuration
   (including precision). If any axis differs, stop and state the
   incomparability before showing any delta.

3. Use the shared comparison logic in `apps/web/src/domain/compare.ts` and
   `metrics.ts`; do not invent a second formula. Report:

   - measured levels and SLO verdict per concurrency;
   - C_max and the sustainable value with unit and GPU normalisation;
   - TTFT and ITL percentiles with their definitions;
   - missing values as `—`.

4. Keep external published values in a separate section. Never rank them
   against measured runs.

5. End with the exact commands run, their result and the remaining unknowns.
   No DSN, raw row dump, endpoint or credential belongs in the answer.
