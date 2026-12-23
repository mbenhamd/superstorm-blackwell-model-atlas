# ADR 0012. Portable model cards and generation snapshots

## Decision

Use an explicit offline projection for a reviewed Atlas revision. The bundled
catalog remains available to the original console and the file fallback.
The API can serve a newer catalog from PostgreSQL without replacing the
console's static configuration list. These two views can have different sizes.

The importer reads committed blobs from a local Git repository, verifies
README digests, preserves ordered engine arguments and checks the links
between model, export, checkpoint and reference. The source schema's legacy
unlabelled references target B300. A historical pair of Flash Next compatibility
probes retains its original AMD revision. A checkpoint reference must agree
with its directory entry in both directions. The loader repeats these checks
using the embedded documents before it opens a database connection. Verify
the artifact checksum separately. Structural checks cannot authenticate a
file whose content and internal digests have both been replaced.

The existing `models.raw` JSONB column retains the source record with
`checkpoints` and `reference_configurations`. Each reference has
`tested_on_target=false` and `evidence=reference`. For example, count by
hardware without touching the experiment tables.

```sql
SELECT ref->>'hardware_platform' AS platform, count(*) AS references_count
FROM models CROSS JOIN LATERAL
  jsonb_array_elements(raw->'reference_configurations') AS ref
GROUP BY 1 ORDER BY 1;
```

`GET /api/models` includes the family count scope, the Artificial Analysis
record when present, reference counts and variant revisions.
`GET /api/model-card/{key}` adds parameter accounting, full variant metadata,
the stable engine review, checkpoint records and configuration references.
A canonical key takes precedence in a card lookup. Aliases, served names
and checkpoint basenames can locate a family. When multiple families share
the best name match, the run stays in the measured snapshot without a
family assignment.

A projected variant receives measurements only when the full revision
identifies one export, using the repository when recorded. The reader
compares repository IDs case-insensitively and preserves the observed
spelling in `measured_hf_id`. The catalog spelling goes in `resolved_hf_id`.
The persisted runtime column, its copy in system metadata, native launcher
arguments and campaign pins must agree. Missing labels cannot override a
pin. Conflicts prevent attachment. A different known checkpoint keeps its
own entry. An unknown revision stays separate under the matching family.
The original unpinned cards keep name matching for unversioned runs with
no contradictory repository. Unpublished variants can omit both repository
and revision in the source. The projection preserves both as null.

## Measured snapshot

The console reads typed or v7 generation rows with the authoritative adapter.
Only the POC schema permits console writes. The v7 path filters both queries
to generation and rejects mixed layouts. Missing TTFT and ITL percentiles,
output rate, total rate, per-user speed and goodput stay null. Missing p95
latency cannot pass its SLO. At the selected concurrency the console reports
only capacity measures with an observed numerator and known allocation.
The v7 schema requires an input rate and a generation object. A missing
optional measurement is valid. An explicit JSON null in place of a number
or a latency object in that payload violates the database constraint.
A separate request latency value of JSON null carries no percentiles.
Direct JSON imports still require input, output and total rates.

A measured checkpoint on the model page does not establish a match to a
console deployment. The console retains runs with no matching configuration
and excludes them from its rankings. The model loader never creates
experiments, changes their seven-axis identity or modifies their metrics.

For v7 levels the TTFT gate uses the mean successful prompt length from
the generation payload, then the nested or top-level raw mean when available.
The mean rounds to whole tokens with ties to even. Without a positive
rounded length, the gate cannot pass. Scheduler request rates and scored
token rates can span different intervals. Dividing them can inflate the
ceiling. The legacy console keeps its rate proxy and configured success
floor. V7 requires at least one successful request and zero errored or
incomplete requests, matching the generation dashboard. A passing level
without a total rate keeps its concurrency result and gets no throughput
ranking. When only one engine passes, the comparison identifies it even
if its throughput is missing.
