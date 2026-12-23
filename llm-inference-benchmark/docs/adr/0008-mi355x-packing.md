# ADR 0008 · Plan MI355X qualification groups by available GPU count

## Decision

Use the [same planner](../../apps/engine/domains/campaigns/packing.py) for the read-only CLI and console preview. The input is a workload, a selection of remaining profiles and a capacity of one to eight GPUs on a single node. Each job keeps the recipe's tensor parallel width and one replica. Filter out unsupported profiles, completed work, workloads outside their context limits and jobs larger than the available capacity. Keep profile IDs stable across changes to the campaign.

## Objective and proof

Minimize the number of groups assuming one time unit per job. For each width k in {8, 4, 2, 1} that fits the node, a group of capacity C has floor(C / k) blocks of size k. A job of width w consumes floor(w / k) such blocks when w ≥ k. Divide the total demand for these blocks by their per-group capacity and round up. The maximum over k is a lower bound on the number of groups.

Place jobs from widest to narrowest into the first group with space. All wider jobs use a multiple of k slots. Their placement therefore removes exactly the counted number of k-sized blocks, regardless of which group received them. The lower bound provides enough blocks at every step. The implementation checks that the result attains it. [Tests](../../tests/engine/domains/campaigns/test_packing.py) compare small instances with an exhaustive search.

A secondary workload is optional. Fill remaining slots using compatible profiles from earlier groups, widest first, at most once per profile. The minimum-group guarantee concerns the primary jobs. In isolated mode each job gets its own group and secondary jobs are disabled.

## Operational scope

The preview writes no cards and changes no live allocation. Grid rows describe a contiguous logical footprint. KServe determines actual placement. A shared node can change latency through host, storage, network and client contention. Keep qualification results separate from isolated comparisons. Recalculate for the profiles and GPU capacity still available as jobs finish. The plan makes no wall-time or GPU activity prediction. See the [runbook](../mi355x-campaign.md#remplir-la-grille-pendant-la-qualification).
