[Home](../README.md) · [API and engine controls](engine-controls.md) · [Architecture trials](architecture-duel.md) · [Attention experiment](attention-merge.md)

# Which change requires a new worker?

**Open experiment, 16 December 2026.** A code path shows where to try a change. It cannot tell us whether the change is faster, easier to maintain or enabled in the fleet. Compare a tuned release, its smallest correct extension, and the same decision in a separate worker. If the extension meets the need within the agreed margin, keep it.

## Start with the same three changes

The source readings below use vLLM 0.35.0 and SGLang 1.0.0. Keep the revision fixed during the first trial. A later upgrade is a separate maintenance exercise.

| Ticket | vLLM control | SGLang control | Proposed Sillage boundary | What would break the boundary? |
| --- | --- | --- | --- | --- |
| Change the rule for loading cached state | The [scheduler](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L1183-L1241) reconciles the complete local hit with an external match. The [connector](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/distributed/kv_transfer/kv_connector/v1/offloading/scheduler.py#L988-L1018) accounts for synchronous load bytes. | [PrefillAdder](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/schedule_policy.py#L1958-L2024) prepares a budget. [HiCache](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/mem_cache/unified_radix_cache.py#L2413-L2430) checks the KV load, auxiliary transfers and quota. | `sr_state` offers compatible alternatives. `sr_policy` ranks eligible ones. `sr_replica` authorizes one versioned plan. | If the client impact, copy overlap or revocation status is unavailable, adding the signal is a separate change with its own measurement cost. |
| Replace dense attention with a split reduction | [register_backend](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/attention/backends/registry.py#L360-L397) and [implementation and metadata builder](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/attention/backend.py#L90-L109) | [Backend registry](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/layers/attention/attention_registry.py#L46-L55), [forward metadata](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/layers/attention/base_attn_backend.py#L164-L217) and [mode dispatch](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/layers/attention/base_attn_backend.py#L404-L478) | Preserve the [attention contract](../runtime/lib/schema/catalog.md). Select a private provider variant in `sr_plan`. | Changed axes, mask, scratch, lifetime or numerical meaning invalidate the old plan. A new effect requires contract review. |
| Load one held-out export with compatible mathematics | [Model registration](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/registry.py#L1302-L1340), existing architecture and weight reader | [Model registry](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/models/registry.py#L20-L72), existing loader and model class | Change the family reader and fixtures. Retain the scheduling protocol. | A different scale grouping or a changed visibility law is a semantic change. Prove it against the reference or reject it explicitly. |

First establish whether each ticket already works through configuration. Count a no-change success as such. Review each extension against its actual authoring and deployment interface. The number of files named here is not an edit count.

## Ticket 1 in detail

After a tool returns, render and tokenize once per arm. Resolve the authorization scope, historical identity, logit requirement and legal restart depths across all groups and ranks. A peer hit is an offer to restore state. The restored state becomes readable only after successful transfer and validation. See [restart sets](../runtime/lib/state/restart-sets.md) and [reservation](../runtime/lib/state/reservation.md).

- **vLLM.** Log the untrimmed local hit, block-aligned query, external delta and pending lookup. Test a read-only estimate before the existing decision drops a local tail or reserves a load. An unknown match must remain pending. A rejected copy must leave no pins, job or sync-load budget behind. Verify the [lookup and pin region](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/distributed/kv_transfer/kv_connector/v1/offloading/scheduler.py#L1096-L1106). In a separate NIXL trial, tune the [existing token threshold](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/distributed/kv_transfer/kv_connector/v1/nixl/pull_scheduler.py#L83-L106) first.
- **SGLang.** Record the device and host match at [lookup](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/mem_cache/unified_radix_cache.py#L697-L729). Try the same read-only comparison before the load scope. On a local choice, reprice the longer prefill and keep state locks consistent. Test a lost anchor, a pending auxiliary transfer and an incomplete recurrent group. Preserve [cost-aware eviction controls](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/mem_cache/evict_policy.py#L50-L118).
- **Sillage.** Supply the same observations and run the same rule in a C++23 coordinator. Recheck epoch, history, group versions, layout, capacity and costs at reservation and just before issue. Invalidate stale offers. A copy already issued must retain its leases through [last use](../runtime/lib/state/last-use.md). The host example stops at a simulated issue and has no physical leases.

Use the same source tier in each matched cell. Host-to-device, device-to-device and disaggregated prefill/decode are different trials. If one path cannot express a necessary transition, record the missing signal, failed invariant and smallest viable repair before proposing a worker.

**Minimal extension.** Retain the incumbent’s front end, cache owner, allocator, issue protocol and kernels. First log both candidate costs in shadow mode. Then intercept only the choice between two already feasible plans. Accept complete, fresh estimates tied to the same snapshot. On an absent, expired or out-of-domain signal, fall back to the existing legal choice and count the event. Never infer a zero wait. A new measurement channel, cross-instance reservation or change to retention constitutes another arm. Record prediction time, staleness and errors by workload. Preemption or a third affected client can make a two-delay interface inadequate.

## Run the two bounded examples

```sh
python3 -B tests/conformance/changes/verifier.py --details
python3 -B tests/conformance/changes/verifier.py --sanitizers
```

The [runner](../tests/conformance/changes/verifier.py) compiles two common object files per example once per build profile, then links each alternative separately. It checks hashes and file identity, expected outputs and two deliberately wrong implementations. Both negative controls must fail for the specified reason even with `NDEBUG`. This tests static substitution on the host. It says nothing about dynamic ABI compatibility, GPU speed or the engineering time to acquire new inputs.

**Restart.** The [snapshot types](../tests/conformance/changes/reprise/etat.hpp) distinguish an absent witness from a present empty mask. The [state example](../tests/conformance/changes/reprise/etat.cpp) iterates predecessors to a fixed point. With three masks over depths 1 to 4 and caps 0 to 4, the [independent oracle](../tests/conformance/changes/reprise/essai.cpp) checks 20,480 combinations both with and without original input. With input, one minimum pass disagrees 4,206 times. This count describes the chosen enumeration. It has no production frequency interpretation.

**Cost.** The [interface](../tests/conformance/changes/reprise/choix.hpp) passes one optional pair of delays per action, in microseconds. The [returning-only rule](../tests/conformance/changes/reprise/individuel.cpp) and [equal-weight rule](../tests/conformance/changes/reprise/collectif.cpp) see identical offers. Capacity, legality and deadlines filter them first. An exact tie favors local work. No admissible offer produces a deferral, which must count in the service report.

| Synthetic remaining delays in ms, returning and new client | Local | Restore | Minimize returning time | Minimize sum |
| --- | --- | --- | --- | --- |
| Both meet their limits | 7, 2 | 5, 5 | Restore | Local |
| Three ms of transfer overlap other work | 7, 2 | 2, 5 | Restore | Restore |
| Same overlap, new client has four ms left | 7, 2 | 2, 5 | Local | Local |
| Also cut the first limit to six ms | 7, 2 | 2, 5 | Defer | Defer |

These are hypothetical critical-path estimates at one instant. The sum is client waiting time, not elapsed time. The fixture has a fixed component roster, one logical decision owner, fresh identifiers and immutable snapshots supplied by the test. It checks ten invalidations before reservation and again before issue. It cannot detect a hidden mutation behind a reused identity, predict contention, prove fairness or release GPU memory. Price estimation time, uncertainty and delays for all affected requests in the live comparison.

## Which papers change the experiment?

| Reading | One change to try | Negative control |
| --- | --- | --- |
| [Premix, Fig. 2 and section 6](https://arxiv.org/html/2612.17776v1) | Coordinate eviction of recurrent checkpoints and KV blocks. In the simplified local fixture four of six KV blocks remain. Checkpoints 2 and 6 allow restart at 2. Keeping 2 and 4 allows 4. | Lose one shard of checkpoint 4. Restart falls back to 2. The paper evaluated B200 with different engine versions. This fixture implements neither RadixGraph nor its eviction optimizer. |
| [CoRE, Table 1](https://arxiv.org/html/2612.16206v1) | Share cached state and compare with affinity alone. Separate long returns, short requests and new work. | On four Ascend 910B with a 120 GB Mooncake tier, mean TTFT changed by −38.1% for Codex and +9.7% for SWE-agent. Preserve both directions in the test. |
| [CacheFlow, v2](https://arxiv.org/abs/2604.25080v2) | Add a third plan that overlaps transfer of one valid region and recomputation of another. | Compare with both pure options. Remove the split if synchronization or loss of parallelism erases the gain. |
| [VelServe](https://arxiv.org/abs/2611.18392) and [deadline-aware chunking](https://arxiv.org/abs/2609.07883) | Calibrate chunk duration by device and shape, then choose among measured sizes under the next exposed deadline. | Cross a graph bucket and inject simultaneous tool returns. A step-weighted p95 can miss a client stall. Include a short remainder. |
| [TimelyRT, section 7.1 and Table 2](https://arxiv.org/html/2612.14413v1) | Prepare liveness, scratch and graph cuts once. Bind dynamic observations at each step. | Prefix-Agent geometric mean throughput across 12 configurations was 1.10× vLLM 0.14.1 and 0.99× SGLang 0.5.8.post1. Account for the hybrid-cache difference before attributing a gain to compilation. |
| [Mirage Persistent Kernel, OSDI 2026](https://www.usenix.org/conference/osdi26/presentation/cheng) | Test one persistent multi-operation region only after profiling the residual launch gap. | Compare with replay and local fusion. Repeat with changed batch, KV depth, topology and memory placement. See the [provider trial](attention-merge.md). |

## What counts as easier to change?

Assign comparable teams a held-out revision and the same fixtures, support matrix, hardware, tuning time and access to expert help. Rotate ticket order across teams. Freeze the required outcomes before disclosing the held-out input. Separate implementation time from lab availability. Record each attempt, including failures.

| Record | Capture |
| --- | --- |
| Work | Active hours to correct reference output, to both device receipts and to verified rollback. Keep elapsed time and review time separate. |
| Coupling | Changed contracts and owners, rebuilt targets, special cases in the scheduler, generated artifacts and upgrade conflicts. Preserve the diff. |
| Revalidation | New fixtures, graph variants, cold startup, reserved memory, experiment GPU-hours and failures on each target. |
| Service | Successful sessions per allocated GPU-hour, time to first useful output, gaps at the client, new-work queue and refusal rate, by workload. |

Apply the existing [qualification criteria](QUALIFICATION.md) and [paired-block analysis](statistics.md). For onboarding, the proposal is a compatible held-out revision on both devices in two engineering days with no scheduler edits. Define working hours before starting. An unsupported target, a failed rollback or a missing measurement stays visible. A language choice or a small diff alone cannot settle this comparison.
