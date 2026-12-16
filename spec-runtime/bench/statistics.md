[Home](../README.md) · [P0 definitions](QUALIFICATION.md)

# Design the comparison before looking at the winner

The unit of replication is an independent paired trial block on the same vendor, node allocation, workload seed, model, intended cache preparation and load. A block can contain several engines in randomized order. Requests inside the block share queues, weights and state. A 5,700-turn pass does not create 5,700 independent replications.

## Three different experiments

| Study | Fixed | May change | Permitted claim |
| --- | --- | --- | --- |
| Matched mechanics | Rendered inputs, replayed token lengths and routes, precision, memory cap, GPU count, host limits, concurrency and cache start | One implementation or policy | Attribution for the chosen trace |
| Tuned serving | Approved model and task quality, hardware, tuning hours, GPU-hours, evaluation traces and service rules | Legal settings per engine, selected on development trials | Best eligible serving comparison under that budget |
| Live programs | Initial tasks, isolated tool environment, scoring and incoming independent traffic | Generated actions and causal follow-up times | Real session completion and quality under the tested policy |

A pre-rendered arrival replay can freeze later requests without waiting for earlier outputs. It estimates service under an external trace. It cannot certify causal program success. In the live arm, pass actual validated calls to deterministic test tools. A fixed number of active programs changes the resulting offered arrival rate. Record it. A slower model can look more stable by generating less downstream traffic.

## Freeze selection and power

Split traces by entire task and history before fitting estimators. Reserve a development budget and select the strongest eligible baseline per cell before confirmation. Run at least three independent paired pilot blocks to estimate variation. Exclude pilots from confirmation. Choose a minimum meaningful difference, error rate, desired power, maximum resource budget and a sample size using the pilot distribution and simulated paired trials. Include the observed frequency of failed runs. Three pilots alone seldom resolve a small effect.

For each preregistered throughput claim estimate the ratio of total qualifying work per total exposure in the two arms. Resample complete paired blocks with replacement, recomputing both rates and the ratio per draw. Preserve allocation and tool-clock pairing. Stratify by independently randomized site or workload blocks if used. Report the chosen interval method, block count, raw values, seeds and a 95% interval. Where repeated trials share a host disturbance, block by that disturbance or repeat independently. Resampling requests alone overstates precision.

For the tail guardrail, recompute the declared percentile population inside each block resample. For sustainable load, rerun the passing-point selection over the full fixed grid inside each resample. Confirm selected boundary points on fresh trials. If a candidate or control has zero exposure or no usable denominator, disclose counts and use a prespecified absolute comparison or report the ratio undefined. Never delete zero-completion runs.

## A decision that can be inconclusive

Illustrative target ratio 1.20. A point estimate 1.24 with interval [1.08, 1.37] is insufficient to certify 1.20. For the proposed conservative rule require the lower bound to reach the declared threshold, the upper bound on regressions to stay inside their limits, and all common quality and reliability gates to pass. Use a prespecified simultaneous procedure for multiple claims such as adjusted one-sided bounds using a familywise budget divided across the declared endpoints. A marginal 95% interval alone cannot certify a family of selected wins.

For a proposed 5% regression guardrail on a lower-is-better metric, use the candidate/control ratio with an upper bound no higher than 1.05. Distinguish insufficiency of evidence from proof of equivalence. If a trivial policy is inside the prespecified equivalence band with adequate precision, retain it unless a separate reliability or maintenance result justifies the extra code.

## Preserve every benchmark attempt

Keep the seven existing lookup dimensions for BNPBench. They identify a configuration. A separate immutable attempt identity preserves replication and failed measurements. These are proposed data contracts for PostgreSQL, independent of the installed schema.

### Separate study identity from ingestion

| Record | Identity and invariant |
| --- | --- |
| Campaign | Version the eligibility rules, arrival generator, task grouping, drain deadline, comparator selection, quality evaluator and SLO definitions. A changed rule creates a new analysis version. |
| Paired block | Bind vendor, exact allocation, trace seed, cache preparation, scenario and randomized engine order. Record interference and exclusions with reasons. |
| Attempt | Allocate a fresh non-null attempt ID before scheduling. Append lifecycle observations, effective manifests, model and image digests, raw evidence checksums and terminal disposition. |
| Ingestion | Use a unique non-null attempt and event sequence pair. An identical retry is idempotent. Different bytes for the same key quarantine the import. Re-execution always receives a new attempt ID. |

PostgreSQL 18 documents that unique columns permit repeated null values by default and that a conflict handler can skip insertion. After a skipped insert, compare the durable digest before acknowledging success. If the winning row is unavailable in the current snapshot, retry reconciliation in a fresh transaction. Protect raw evidence from update. Derive latest views separately. [P17](https://www.postgresql.org/docs/18/ddl-constraints.html) [P18](https://www.postgresql.org/docs/18/sql-insert.html) [P19](https://www.postgresql.org/docs/18/transaction-iso.html)

### A failure drill before using the dashboard

Interrupt ingestion after raw evidence is persisted and before the summary is visible. Retry the identical delivery, inject a conflicting digest and rerun the same configuration. Expect one original attempt, a recorded conflict, one independent rerun and no lost prior measurements.

For a fixed cohort of 1,000 arrivals, suppose 930 complete within objectives, 30 miss, 20 fail and 20 remain unresolved at the drain deadline. Offered-cohort attainment is 93%. Excluding the last 20 gives 94.90%. GuideLLM documents exclusion of duration-limit cancellations. Retain its metric alongside the independent denominator. [P16](https://vllm-project.github.io/guidellm/stable/guides/service_level_objectives/)

For 100 seconds of load and 10 seconds of allocated drain on eight GPUs, the first numerator gives 930 divided by 880, or 1.057 qualifying requests per GPU-second. Record complete 19-turn sessions separately. A missing terminal turn invalidates a session success even when every earlier request passed.
