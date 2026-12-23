# Constants and configuration

- Read a value from its owning module; do not duplicate a literal in a new
  file. Python engine constants live in `apps/engine/constants.py`; runtime
  settings live in `apps/engine/settings.py`. Web constants live in
  `apps/web/src/domain/metrics.ts`, `catalog.ts` and `validation.ts`.
- SLO presets are data, not magic numbers: `classic`, `low-latency` and
  `frontier` define prefill speed, ITL p95 ceiling, minimum success rate and the
  0.8 safety margin. Do not silently change a preset or its margin.
- Dataset and workload definitions are frozen in `config/datasets.yml` and
  `config/guidellm_settings.yml`. Treat them as read-only; a new workload needs
  a reviewed change and a test, not an inline override.
- The seven-axis identity and canonical naming rules are owned by
  `apps/engine/models/run_identity.py`. Do not add an eighth key or
  normalise a name locally.
- Units are part of the contract: `tok/s`, `ms`, `%`, tokens. A constant that
  carries a unit must say so in its name or its docstring.
- Null is not zero. A missing threshold, count or measurement stays `None` or
  `null` until evidence supplies it.
- A new constant needs a comment explaining its source and a test only when a
  behavior depends on it. A secret has no default value, including an empty
  string; a missing secret is a configuration error.
