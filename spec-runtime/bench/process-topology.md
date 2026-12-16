[Evidence under Processes and CPU pressure](../research/engines/control-plane.md) · [Process owners](../runtime/apps/composition.md) · [Architecture comparison](architecture-duel.md) · [Statistics](statistics.md)

# When would rank threads justify a larger failure domain?

**Proposed experiment · no device results.** Keep the service, one decision owner per replica, a supervisor and one process per accelerator as the reference layout. Test whether a delayed producer, transport contention, runnable worker or device dependency sets the pace. The cheapest viable intervention depends on which one is exposed. Replacing the whole service before measuring this loses the comparison.

## Freeze a fair pair

Start independently on B300 and MI355X. Compare the deployed image, pinned eligible vLLM and SGLang releases with their best legal settings and the smallest incumbent change suggested by diagnostics. Include a specialist control where the task requires it. Give each contender equal development time, tuning GPU-hours, CPU bandwidth, memory, process privileges and identical correctness and service requirements. Freeze the strongest eligible control **per cell** before opening held-out inputs. An unsupported model leaves that comparison open. Keep the same checkpoint and numerical profile in a pair.

Record image and artifact digests, tokenizer, renderer, kernel and graph fingerprints, graph breaks, capture policy, parallel dimensions, affinity, CPU/GPU frequency policy, GPU placement, interconnect and collective library, selected algorithms, capacities, memory residency, admission settings, queue budgets and actual worker membership. Match the gateway path, stream framing and count of visible results. Use the same external generator with recorded send lag. Record [every attempt](statistics.md) including startup failure, attempted arrival, refusal, cancellation, timeout, unresolved outcome, drain and recovery.

### Cross placement with bandwidth

Let `R` be four or eight ranks. Use these diagnostic examples only where available. Keep the actual authorized OpenShift limits as an additional deployment cell. Measure application and ancestor [cgroup v2 bandwidth](https://docs.kernel.org/admin-guide/cgroup-v2.html), `cpu.stat` deltas, pressure, burst allowance, effective CPU and memory-node masks, online physical cores, SMT siblings, CPU Manager policy, sidecars and shared-memory size. Check [exclusive CPU assignment](https://kubernetes.io/docs/tasks/administer-cluster/cpu-management-policies/) against actual affinity. Pinning threads cannot override an ancestor's throttle.

| Case | CPU set, one hardware thread per physical core | Effective quota in µs per 100,000 µs | Purpose |
| --- | --- | --- | --- |
| Narrow | `R + 2` | Uncapped | Approximate restricted affinity in the paper. |
| Wide | `8R` | Uncapped | Estimate remaining device and control exposure. |
| Quota | Same wide set | `(R + 2) × 100,000` | Match Narrow's ideal sustained budget while allowing bursts. |
| Placed | Same wide set and quota as Quota | Same | Reserve separate launch lanes near devices, cap preprocessing and bound spin before parking. |

For TP4, the quota example gives 600,000 CPU-µs per period. Under an idealized uniform burst, 32 continuously busy threads could spend this in 18.75 ms and then face 81.25 ms until replenishment. Six busy threads on six uncapped cores have a different timeline even at the same nominal capacity. Measure actual throttling and time spent runnable. This arithmetic predicts neither the frequency of stalls nor any client percentile. Include communication helpers and progress threads in the budget. If placement helps, split affinity, preprocessing width and spin duration into separate interventions.

### Workloads in increasing order of cost

1. **Pressure probe.** Where approved, run a dense BF16 Llama 3.1 8B diagnostic on TP4 with an approximately 2,800-token probe and long one-output-token arrivals. Use zero, 8 and 16 background requests/s at fixed timestamps. Test 114k-token prompts with a long shared prefix and independent prompts of matched lengths where capacity permits. Record actual reuse. Confirm the exact model limit before the run. This borrows [Chung et al.'s setup](https://arxiv.org/html/2603.22774v3), with different hardware and controls. A different approved model is a separate experiment.
2. **Mechanism replay.** For the same prompts compare full valid text, offline pretokenized input and identical token IDs with equivalent tokenization work replayed as a separately metered CPU load in the same budget. Inject that work at recorded arrivals. Match the device issue trace in the isolated run, then restore free batching. Record processor work, result bytes and per-request timing. Pretokenized replay is diagnostic only. If performance falls again with background CPU work, investigate contention before serialization.
3. **Mixed service.** Run the [company study](company-study.md) at low load, near the observed knee and in controlled overload. Cross new and returning prompts, long tool histories, grammar hits and misses, slow clients and synchronized tool returns. Introduce PDF rasterization, audio preprocessing and embedding bursts independently under the same aggregate budget, then test isolated pools. Use [task-specific deadlines](tasks.md). Keep a full 300 × 19 causal session campaign distinct from replay. Exercise TP8 MoE with balanced and skewed routes and a late sender as [separate controls](moe-study.md).

## Change one boundary at a time

| Pair | Intervention | What invalidates attribution |
| --- | --- | --- |
| I0 → I1 | Tune incumbent CPU placement, tokenization concurrency and waiting strategy in development. Confirm the selected setting against the initial one. | Extra uncharged cores, reduced text validation, dropped arrivals or changed model work |
| N0 → N1 | Native process per rank using [sequenced packets](../runtime/lib/transport/topology.md), then qualified shared memory with a bounded lane per rank | Different payload bytes, queue depth, credits, wake policy or result rules. Report any necessary changes as combined effects. |
| N1 → N2 | Keep the same ring implementation and wire records. Place rank threads and coordinator in one replica process. Retain the external supervisor. | Switching to raw pointers, a different collective, changed peer mapping, graph capture, stream order or rank CPU affinity |
| N2 → N3 | Only for a dedicated node, compare one process per replica against one process containing multiple independent replicas. Keep one owner per replica. | Treating a test with one replica as evidence of isolation across several replicas |
| Adapter | In the selected layout replace an explicit bounded operation with the proposed sender adapter. Keep capacity, recovery reserve and resulting issue trace fixed. | Moving tokenization or changing admission, operation count or stop semantics simultaneously |

These are optional mechanisms to isolate after I1. Compare a qualified native winner to I1 on the complete service as a **system comparison**. Omit an unproven shared-memory path or use identical sequenced packets on both sides of the process change. Never rely on C++ atomics alone to establish cross-process portability. Report process-sensitive collective choices as part of the treatment if they cannot be held fixed.

For threaded variants bind each device and communicator to a serialized issuer. Preserve [collective order](../runtime/lib/rank/ordering.md) under cancellation and empty batches. Follow [NCCL's threading restrictions](https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/usage/threadsafety.html) on parallel access even to different communicators on the same device. Check [RCCL group semantics](https://rocm.docs.amd.com/projects/rccl/en/latest/api-reference/api-library.html) independently when one issuer handles several GPUs. A coordinator blocking on the first rank before submitting its peers can deadlock.

## Separate waiting for work from moving work

Join by attempt, replica epoch, issue, rank, phase, sequence and collective ordinal. Capture ready descriptor, start and end of encode, current slot free, publication, worker wait entry, first observed readiness, decoded record, permission, enqueue, device prerequisites ready, device start and finish, ordered result, client flush and final-use receipts. Track slot occupancy, blocked producer time, bytes, spin, park, run-queue delay and throttle overlap. Use correlated host and device traces. Record alignment error, lost events and instrumentation overhead. Missing joins make attribution inconclusive.

For one local queued record let `W` be wait entry, `P` publication and `D` decoded-ready. Assume a common clock, one matched record and `D ≥ max(W,P)`.

- The part of the worker wait before publication is `max(0,P−W)`.
- The part after both prerequisites is `D−max(W,P)`. It includes scheduling delay and decoding.
- When the record arrives early, `max(0,W−P)` measures time already queued before the worker asks. It is absent from the observed dequeue duration.

**Two traces with the same apparent stall.** In µs, `(W,P,D) = (100,1090,1100)` and `(100,110,1100)` both cost 1,000 in dequeue. The residual after both prerequisites is 10 versus 990. The first calls for tracing the producer, the second for checking wakeup, scheduling and payload handling. If device dependencies end at 1,200 and the action is enqueued at 1,150, neither wait directly extends that dependency. Check for delay inherited by other actions. Never multiply a slow peer's wall delay by rank count when computing end-to-end time.

On an independent command replay, delay one reader and offer enough work to wrap once. Verify the writer stops at the blocked slot even when more work is ready. Release it and repeat on the next wrap. Keep the control path available. Repeat with the same injected delay after releasing the descriptor and before submitting the collective. Compare producer blocking, earliest permissible issue, spread between rank arrivals, last peer finish and useful group progress. On the incumbent, map these events to its real message type and skip any inapplicable queue test.

### A cheap bound before building N2

For a fixed-work, saturated, serial replay let `f` be the measured fraction of wall time on the critical path attributable only to removable process crossings. Even eliminating every such delay yields at most `1/(1−f)` times the completion rate if all other work and overlap stay unchanged. A 10% rate increase then requires at least `1−1/1.10 = 9.09%` removable exposure. For example, 300 µs exposed every 6 ms gives `f = 0.05` and an optimistic 5.26% gain. That is a reason to redirect a fixed-work optimization effort. In a queue near saturation, reducing rare service-time spikes can change the highest load meeting deadlines even when the mean barely changes. Test that separate hypothesis on the open-loop grid.

For a second arithmetic check, use 100 paired issues with component A taking 10 ms on issues 1 and 2, B taking 10 ms on 3 and 4 and both zero otherwise. With nearest-rank percentiles, each component p99 is 10 ms. The p99 of their serial sum is also 10 ms. A stacked 20 ms estimate never occurred. Preserve the joint issue records.

## Recovery and cutover

- Ask for cancellation after the first launch ticket, pause one DMA consumer, deliver an early host completion and a duplicate retirement. Expect suppression of uncommitted output, continued charge for the pending range and no new conflicting use until every required lease and replay binding closes or isolation is proved. Exercise [restart and stale messages](../tests/conformance/cancel-restart.md). A stopped sender must not destroy storage still owned by an issued operation.
- Stall one issuing thread while an unrelated heartbeat continues. Then simulate a process loss with a second independent replica serving. Measure affected requests, unobservable outcomes, time to withdrawn readiness, lost cache, isolated bytes, restoration time and charged GPU-seconds. Require the independent replica to remain healthy wherever isolation is promised. A lost coordinator leaves uncertain deliveries unknown. Never auto-replay them.
- Count allocations, upstream calls and peak live, pinned and quarantined bytes by owner through preparation, steady state, cancellation, errors and exhaustion. Zero upstream calls establish only that the arena did not need to grow through that route. For an allocation-free claim count allocation requests from every owner, including local arenas, nested containers and provider pools, and require zero in the measured interval. Report uninstrumented third-party code separately. Reject a design that needs an exhausted data lane to recover.

Use [paired blocks](statistics.md) with at least three independent pilots outside confirmation. Freeze sample size from pilot variability, load grid, service definitions, non-regression margins, failure and restoration budgets and multiplicity correction before confirmation. Resample whole blocks and reselect the highest stable passing offered rate on each draw. Recheck boundaries on fresh trials. Count debt in queued work, hidden cleanup and late leases.

For a proposed **B** promotion require a simultaneous lower bound of at least 1.10 for the capacity ratio versus the strongest eligible control and an upper bound at most 1.05 for matched-load fresh p95 queue time ratio, where defined. Apply the [four P0 gates](QUALIFICATION.md) including session, MoE and onboarding guardrails. Unresolved 19 ms population or prefill semantics keep certification open. Require correct behavior on both devices, evaluate speed per target and keep the smaller failure domain if the result is inconclusive. A winning N2 still needs independent justification against N1. Roll back via drain, isolation and a new admitting epoch, with no transfer of unresolved rights.

## Attribute gaps on the critical path

An 80-microsecond scheduling region might save zero device time if it runs entirely under earlier GPU work. Correlate timestamps by replica epoch, step, rank and stream. Use NVTX ranges with Nsight Systems on NVIDIA and ROCTx markers plus kernel traces with rocprofv3 on AMD. Verify clock alignment before subtracting timestamps across domains. [H12](https://docs.nvidia.com/nsight-systems/UserGuide/index.html) [H13](https://rocm.docs.amd.com/projects/rocprofiler-sdk/en/latest/how-to/using-rocprofv3.html)

### A counterfactual for one dependency chain

Assume a calibrated timeline in microseconds. The previous kernel ends at 1,000. Required communication completes at 1,030. The next launch becomes available at 1,055. Its kernel starts at 1,070. The observed compute-stream gap is 70. Of those 70, communication already blocks the first 30. The host adds 25 beyond that dependency. Investigate the remaining 15 after all observed prerequisites.

A 40-microsecond host improvement therefore predicts at most 25 microseconds saved under fixed residual overhead. Test the prediction by replaying prebuilt descriptors at identical shapes and dependency order. A prebuilt replay is a diagnostic control. Confirm gains under real scheduling with cache misses and cancellations restored.

### What the measurement must distinguish

Capture enqueue, owner wake, dequeue, plan construction, transport handoff, rank receipt, device submission, completion and first client flush. Preserve rank distributions. An early rank waiting at a collective may be exposing another rank's CPU delay. Never sum overlapping host, device and network durations.

Collect cycles, instructions, cache misses, migrations and context switches per completed step and per committed token. Record enabled versus running counter time to flag heavy multiplexing. [H14](https://man7.org/linux/man-pages/man2/perf_event_open.2.html) Compare traced and untraced runs, sample labels instead of formatting every event and count dropped trace records. Reject a host optimization that improves the median microbenchmark but degrades mixed-load tails or consumes CPU needed for communication progress.
