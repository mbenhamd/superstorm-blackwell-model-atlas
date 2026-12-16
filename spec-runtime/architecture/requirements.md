[Home](../README.md) · [Decision record](decisions.md) · [Qualification](../bench/QUALIFICATION.md)

# What the runtime has to earn

The design assumes **all four outcomes P0** with **correctness on NVIDIA and AMD from the first shared release**. The infrastructure account is an inventory snapshot. The proposal does not assert live capacity, approved models or installed software versions.

## Interpret the inventory correctly

| Deployment input | Consequence for design | Evidence still needed |
| --- | --- | --- |
| Seven one-GPU, seven two-GPU, one four-GPU and three eight-GPU configurations | The first two strata cover 14/18 configurations. The eight-GPU stratum accounts for 24/49 requested slots in this one-instance calculation. Preserve both the small-worker and full-node paths. | Occupancy, requests per model, replicas and actual GPU-hours. Neither fraction is a workload weight. |
| Two eight-B300 nodes. Observations of 275,040 MiB per device, about 240 GB shared memory and 894 GB local disk per node | Make staging, graph pools and per-rank peaks explicit. A device capacity label cannot determine the usable bound. | Cgroup, NUMA, local volume, driver reserve, fabric health, concurrent tenants and allocation exclusivity for each attempt. |
| An eight-MI355X node is a stated target | Same semantic suite, distinct operating envelopes. No initial heterogeneous collective group. | Verify available dates, physical topology, partitioning, ROCm build and utilization. Never copy B300 measurements into this row. |
| Four documented datasets. Long campaign reports 300 conversations × 19 turns and a worst case near 237k tokens | Preserve turn identity, history edits, tool gaps and failures. Reconcile all 5,700 expected turns per full pass. | Inspect the actual trace. Resolve per-turn context versus accumulated tokens and each revision's legal limit. Report rejection or a separately named shorter variant. |
| Classic prefill >1,300 tokens/s and p95 ITL <26 ms. Low latency >2,600 tokens/s and ITL <19 ms | Keep two classes. Score the same offered mix through the gateway as well as directly. | Define the 19 ms population, prefill numerator, clock, TTFT objective, permitted errors, quality margins and freshness budgets. |
| Conduit (internal AIPC gateway), OpenShift, KServe, ModelHub, NetApp, GuideLLM and PostgreSQL | Integrate a dedicated worker and preserve existing experiment dimensions. | Trace the [installed route](../runtime/adapters/routing/compatibility.md), including any Envoy or llm-d steps. See [failure cases](../tests/conformance/failures.md). |

The four datasets describe the overall campaign. The [checkpoint inventory](../models/fleet/checkpoints.csv) reports coverage out of three for a separate study. Until the dataset IDs and revisions are matched, never infer which dataset is missing or count that coverage as a device pass.

## Preserve the distinction between priorities and targets

Four release outcomes are mandatory. The numerical improvement targets in [qualification](../bench/QUALIFICATION.md) are proposed thresholds. They need ratification before a confirmatory comparison. Treat a missing common capability as an open release gap even if one device is exceptionally fast.

Keep the research envelope deliberately broad and the execution envelope explicit. The first design assumes Linux on one homogeneous node per replica. Multi-node transport, disaggregated prefill and decode, training, a new gateway, and broad multimodal coverage carry no initial performance promises. Reopen them when a named workload defeats the single-node plan. Preserve memory spaces, remote dependencies and opaque provider handles now so those changes remain local.

## One decision across the whole company stack

**Proposed experiment.** Return a bounded, versioned set of ways a request can run. For each alternative expose how much history is usable, what must be recovered, which other work loses memory, which execution bucket is legal, and which deadlines remain plausible. The coordinator accepts a quote only through the normal reservation protocol. A request routing hint, predicted time or expected release cannot spend a byte.

### From 19 turns to one observable decision

Suppose a returning coding request after rendering has 12,800 positions. The following synthetic values apply to a contiguous-replay control on one frozen snapshot. Compute them across all prior authorized histories, including siblings.

| Observation | End position | Work revealed |
| --- | ---: | --- |
| Rendered input N | 12,800 | Length after template, tools and truncation checks |
| Best possible historical match U | 12,288 | 512 positions are new or changed |
| Best legal restart C with ideal retention | 12,032 | 256 matching positions lie beyond representable boundaries in this fixture |
| Best complete state actually reachable R | 10,240 | 1,792 positions lost to retention or missing group state |
| Best complete local state L | 8,192 | Up to 2,048 additional positions depend on a peer |
| Local state actually adopted A | 7,680 | 512 more positions may be lost to local choice or capacity |

The local baseline computes 5,120 positions. All five differences sum to that count. Better routing can address at most the peer-related portion under the specified snapshot and representation. It cannot undo prompt edits. Making the renderer faster can reduce CPU time without changing any position counts. A gap-repair experiment also needs a per-interval, per-group ledger.

### Price the alternatives, then bind

1. **Worker input.** Bind the render digest, canonical token IDs and trust domain. Record matching versus stable tokenizer cut versus legal model resume. Diagnose mismatches before asking another pod to send data.
2. **State.** Offer local replay and a peer restore as separate plans. Include peer source leases, transfer bytes, destination staging, reformatting, local replay and a contingency if the copy fails. The destination must still own all required recurrent and window groups before resuming.
3. **Policy.** Compare exposed end-to-end delay for the same cohort. For example, a 7 ms replay saving loses to 5 ms exposed transfer plus 3 ms of queue delay caused to another request. A 5 ms transfer hidden under independent work could reverse the ranking. A deadline violation disqualifies an otherwise attractive option.
4. **Plan.** Select fresh work and verification width together using the [bucket example](../runtime/lib/policy/joint-step.md). A winning hypothesis still has to fit actual code paths and memory on each rank. Bind the rank-specific plans to one group digest.
5. **Issue and retire.** A changed page, mapping, target, grammar, placement, queue or shape version invalidates the dependent decision. Reprice before authorization. After authorization resolve or isolate that issue. Commit only the accepted materialized state for publication. Preserve old physical readers until retirement.

### Trace contract

Keep one bounded reason code per eliminated alternative and sampled stage durations. Preserve a redacted study record with campaign, run, effective model revision, authorized cohort, issue, epoch, device, rank, shape, state versions, N/U/C/R/L/A, fresh debt, draft width, useful and padded rows, restore bytes, forecast, exposed duration, committed output and final-use status. Keep tenant identifiers, token streams, prompts and tool data out of ordinary metrics. Offline U and C are diagnostic oracles, never online features.

A critical test replays the same trace with one intervention at a time. If no peer state exists, optimize local retention. If state is present but unclaimable, repair the reservation contract. If a valid claim exists and the stream is still late, inspect the provider schedule or gateway delivery. The goal is to select work the company can act on from evidence.
