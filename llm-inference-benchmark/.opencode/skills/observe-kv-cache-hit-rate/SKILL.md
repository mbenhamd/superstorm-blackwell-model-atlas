---
name: observe-kv-cache-hit-rate
description: Measure and report KV cache hit rate without confusing it with throughput, prefix caching or a vendor claim.
---

# Observe KV cache hit rate

KV cache reuse is an engine observation, not a benchmark result by itself.
Record it only when the engine or the harness exposes the numerator and the
denominator.

## Define before measuring

- **Prefix cache hit rate:** cached prompt tokens divided by total prompt
  tokens, over the same request set and observation window. State whether
  cached tokens include only prefix matches or also a shared system prompt.
- **KV cache occupancy:** allocated KV blocks divided by the engine's KV budget.
  This is not a hit rate.
- **Prefix caching enabled:** a configuration flag, not a measured hit rate.
  `run-config.ts` normalises `enable_prefix_caching` / `disable_radix_cache` to
  `on`/`off`; that value never proves reuse occurred.

## Collect

1. Record the seven-axis identity, the workload's shared-prefix length, the
   number of conversations and the request concurrency.
2. Read the engine's own counters or the harness's per-request usage fields.
   Keep raw counts; do not derive a percentage from a chart or a log line that
   already aggregated it.
3. Separate warm-up from the measured window. A warm cache in the first level
   is not evidence of steady-state reuse.
4. Repeat the same workload with prefix caching off as a control. If the
   control is impossible, report the hit rate as observed under the recorded
   configuration only.
5. Check that cached input is counted consistently in throughput. A throughput
   that includes cached input is not comparable with one that excludes it;
   label the difference.

## Report

- `hit_rate = cached_prompt_tokens / total_prompt_tokens`, with both counts,
  the window and the workload identity.
- The engine build, the prefix-caching setting and whether the workload uses a
  shared prefix.
- Missing counters as `—`. Never infer a hit rate from a lower TTFT alone.
- A vendor claim stays `external` and is never merged with a measured rate.

Do not add a new database column for a one-off observation. If the metric must
persist, extend the authoritative schema explicitly, with a migration and a
test that preserves nulls.
