# Experiment comparator feedback

Use this template after a comparison. Keep it short and free of private data.

## Run identities

- Run A: `<run-id>` — `model_name`, `gpu_type`, `num_gpus`,
  `max_system_replicas`, `runtime_version`, `dataset`, `runtime_config`; plus
  display precision and workload.
- Run B: same fields.
- Comparability: `<comparable | not comparable>`; reason if not.

## What the evidence showed

- Throughput: `<value> <unit>` at concurrency `<level>`; SLO `<pass|fail>`.
- TTFT: `<percentile> <value> <unit>`; definition `<prefill or end-to-end>`.
- ITL: `<percentile> <value> <unit>`.
- C_max and sustainable value: `<value>` via `<shared function>`.
- Unknown or missing fields: `<field>` — `<why>`.

## What was hard

- Ambiguous identity or unit: `<field>`.
- Command or schema friction: `<short description>`.
- A number that could not be traced to a stored field: `<field>`.

## Improvement request

- One concrete change to the comparator or its documentation.
- The test or fixture that would prove it.
- Whether the change affects a metric definition, an API field or only prose.

Do not paste DSNs, endpoints, raw rows, conversations, customer names or
allocation details into this file.
