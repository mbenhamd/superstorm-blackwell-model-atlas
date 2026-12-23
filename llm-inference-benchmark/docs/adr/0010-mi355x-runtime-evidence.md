# 0010 — Matched runtime comparisons and launch evidence

Keep the primary shortlist stable. Select a second runtime only for explicitly
reviewed pairs. Match the repository, immutable revision, TP width and declared
limits before generating long-context variants. Validate each runtime separately.
Count a pair only when both sides have a clean observation on the same workload.
Treat differences in draft method, cache policy and kernels as part of the recipe.

For KServe, keep the exact private garage file and its byte digest. A missing
checkout copy must be recovered from the Git blob without newline conversion.
Store the manifest digest in new measurement snapshots. A missing digest on a
legacy observation remains unknown. Reject reuse of an archived metric ID.
A repeated experiment must obtain fresh metric IDs.

A standalone qualification has no admitted KServe resource. Keep its reviewed
launch vector in a private, content-addressed YAML archive keyed by the existing
recipe digest. Verify the YAML byte digest separately. Store observed placement,
image identity, input hashes and topology with the observation in the dedicated
lab database. Label retrospective reconstruction explicitly. Keep credentials,
routes and machine-specific mounts outside the portable recipe. Preserve the
private archive and the observation history alongside the portable export.

These records support a later KServe reproduction. They cannot establish
the admitted resource, device mapping or measured performance of that deployment.
