# 0009 — Repeated measurements on a constrained GPU pool

The campaign selects one candidate per eligible weight repository and revision.
Each deployment can serve several workloads sequentially. The placement
calculation maximizes use of the available devices on each decision. It cannot
predict wall time or guarantee a particular throughput. An external controller
owns KServe placement and checks the actual devices before starting traffic.
Qualification runs that share a node need a separate measurement database.

A change in context limit creates a new recipe with its own identity.
Long-context variants require separate memory and tokenizer qualification.
An authenticated worker binds its credential to one endpoint origin. Its
credential stays outside the recipe, measurement identity and report.

The seven-axis key identifies an experiment across repetitions. The normal
write path replaces its latest concurrency metrics. A dedicated measurement
database can opt into a transactional history trigger before repeated runs.
Its independent table stores selected fields and configuration hashes on
each insert and survives replacement of the current metrics. Portable imports
into a database with this trigger also create observations at import time.
Keep collection separate from imports when interpreting observation times.
The history requires a separate backup and retention plan.
