# ADR 0007 · Bind each MI355X measurement to a launch and a manifest

Accepted on 11 December 2026 for the [MI355X campaign](../mi355x-campaign.md).

## Problem

The engine records a seven-axis experiment identity. Its normalized settings can coincide for distinct launches. For example, MI-001 and MI-003 share a checkpoint, runtime, placement, workload and concurrency. The monokernel and indexer options in MI-003 would otherwise appear only in residual metadata. A residual conflict would prevent storing both measurements under that key.

## Decision

Keep the seven axes and the existing JSONB schema. Include `campaign_recipe_sha256` in the canonical runtime configuration of a matched MI355X launch and in its system configuration. Omit the field from the serialized runtime of older experiments and other workloads when absent. Preserve the writer’s boolean `enforce_eager` for these pinned configurations during backfill, including false. The historical import contract for unpinned records remains unchanged.

The [launch hash](../../apps/engine/domains/campaigns/launch.py) covers the Hub repository, revision, full image reference, command, ordered arguments and environment. Environment keys are sorted. Profile IDs, notes and the HTTP target are outside that hash. The snapshot also records the engine, scope, profile, limits and exact manifest hash. The reader derives the stored model slug from the weights and keeps the served alias for requests. The complete launch vector stays in the CSV and private manifest. Only the normalized settings, hashes and campaign identifiers travel with the results.

For pinned experiments, the dashboard appends the full recipe digest to the deployment key before grouping metrics. The comparison selector and series show the profile ID and the first eight hex digits. This keeps MI-001 and MI-003 selectable separately even with the same model slug, GPU count and engine version. The short label is for display only.

Compute `system_config.manifest_sha256` from the exact file bytes read by the YAML parser. Check the scheduled snapshot in the runner and again in the CLI. Check the bytes before copying the file to the drop-zone. Local metadata and portable results retain the digest. A different file, including a change to a comment, can trigger a residual conflict on the same seven axes. Keep the original file in private version control and verify candidates against the stored digest. An existing card with a pre-change snapshot needs fresh validation and recreation.

## Limits

The offline comparison establishes agreement between declarations. Validate the admitted KServe resource, running image digest, mounted weights, GPU allocation and actual engine dispatch separately. The endpoint model list checks the served alias. It cannot establish the weight revision. No state transition on the board proves that a GPU is free.

The [profile tests](../../tests/engine/domains/campaigns/test_profiles.py) exercise the YAML readers and identity normalization. The [PostgreSQL integration test](../../tests/scripts/test_backfill_results.py) writes synthetic metrics to isolated test databases and checks the seven axes and both hashes through export, import and replay. These fixtures provide no serving measurements.
