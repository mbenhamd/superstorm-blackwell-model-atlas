-- 006: preserve runtime distributions and package/build flavours in runtime_version.
-- ROCm build identifiers belong in the suffix flavour (for example
-- vllm-openai-v0.35.0+rocm101), not in the distribution segment.
ALTER TABLE experiments DROP CONSTRAINT IF EXISTS experiments_runtime_version_check;
ALTER TABLE experiments ADD CONSTRAINT experiments_runtime_version_check
  CHECK (runtime_version ~ '^(vllm|sglang|atom|qvac-grid)(-[a-z][a-z0-9]*(?:-[a-z0-9]+)*)?-v[0-9]+[.][0-9]+(?:[.][0-9]+)?(rc[0-9]+)?([-+][a-z0-9._-]+)?$');

ALTER TABLE experiments DROP COLUMN engine, DROP COLUMN engine_distribution, DROP COLUMN engine_version, DROP COLUMN engine_flavor;
ALTER TABLE experiments
  ADD COLUMN engine TEXT GENERATED ALWAYS AS ((regexp_match(runtime_version, '^(vllm|sglang|atom|qvac-grid)(?:-[a-z][a-z0-9]*(?:-[a-z0-9]+)*)?-v'))[1]) STORED,
  ADD COLUMN engine_distribution TEXT GENERATED ALWAYS AS ((regexp_match(runtime_version, '^(?:vllm|sglang|atom|qvac-grid)-([a-z][a-z0-9]*(?:-[a-z0-9]+)*)-v'))[1]) STORED,
  ADD COLUMN engine_version TEXT GENERATED ALWAYS AS
    ((regexp_match(runtime_version, '^(?:vllm|sglang|atom|qvac-grid)(?:-[a-z][a-z0-9]*(?:-[a-z0-9]+)*)?-v([0-9]+[.][0-9]+(?:[.][0-9]+)?(?:rc[0-9]+)?)'))[1]) STORED,
  ADD COLUMN engine_flavor TEXT GENERATED ALWAYS AS
    ((regexp_match(runtime_version, '^(?:vllm|sglang|atom|qvac-grid)(?:-[a-z][a-z0-9]*(?:-[a-z0-9]+)*)?-v[0-9]+[.][0-9]+(?:[.][0-9]+)?(?:rc[0-9]+)?[-+](.+)$'))[1]) STORED;
