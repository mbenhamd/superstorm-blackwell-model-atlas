[Artifact admission](artifacts.md) · [Trial design](../../bench/statistics.md) · [Serving lifecycle](../lib/replica/backpressure.md)

# Explain the 8.06× startup gap before choosing an I/O path

**Decision.** Require a bounded host reader on B300 and MI355X. Qualify asynchronous direct reads, GPU-directed storage, peer scatter and local staging independently on each installed stack. A fast path must reproduce the same verified rank tensors and first inference. An unsupported path can fall back before publication. A corrupt artifact cannot.

## Correct the incident record

The original brief names the Testing and Backlog nodes and reports the same 328 GB model. It supplies neither a digest tying it to GLM-5.3-Flash nor the boundaries of the stopwatch. Matching a model by rounded file size is insufficient. Preserve both observations as end-to-end reports until their event boundaries are recovered.

| Observation | Elapsed | MB/s | MiB/s | Gbit/s |
| --- | ---: | ---: | ---: | ---: |
| Testing | 2,023 s | 162.14 | 154.62 | 1.297 |
| Backlog | 251 s | 1,306.77 | 1,246.24 | 10.454 |

Each rate is **one hypothetical pass** of 328,000,000,000 bytes divided by elapsed time. The review's 166.0 and 1,338.1 MiB/s assume 328 **GiB**, which would instead give 1.393 and 11.225 Gbit/s. Resolve the unit by summing explicit shard lengths once. Neither calculation measures wire traffic.

At assumed sustained application rates of 2.8, 11.2, 22.5 and 45 GB/s, a single 328 GB pass takes 117.1, 29.3, 14.6 and 7.3 s. These are transfer-only scenarios. Even infinitely fast I/O cannot cut 2,023 s to 251 s if more than 251 s of unavoidable serial work remains. Under an unchanged serial decomposition at least 87.6% of the original elapsed time would need to disappear. Verify overlap before assigning that fraction to storage.

## Locate the critical path

Keep the reported ModelHub → MinIO → modelhub-syncer → NetApp → NFSConnect/PVC → `/mnt/models` route. Record whether synchronization occurred inside the measured interval. Separate published-revision availability, Pod scheduling, image pull, mount, process entry, first and last required read, validation, layout conversion, device transfer, rank rendezvous, graph preparation, successful probe and first correct streamed response through the gateway. Report process-to-ready, Pod-create-to-ready and Pod-create-to-first-correct-response separately.

Use a controller clock for outer durations and process-monotonic clocks for rank spans. Join by trial, Pod UID, process generation, rank and extent. Build dependencies from read completion through verified destination to rank barrier. A slow reader that finishes before a longer compilation branch has no marginal effect on readiness. Record waiters and the final arriving rank. Never add overlapping per-rank times.

| Rival explanations | Discriminating observation | Controlled next test |
| --- | --- | --- |
| Different placement, client cache or NAS load | Effective mount, NIC and NUMA placement, storage service time, read RPC bytes, retransmits, competing readers | Alternate the same revision and reader on both nodes. Pair first and repeat starts. Classify node and NAS cache state separately, with unknown as a valid value. |
| Duplicate rank fetch or transform | Deduplicate requested file intervals, then compare issued bytes, NFS READ payload and device copies | Hold every destination slice fixed. Compare independent reads with one owner per extent and peer scatter. Include redistribution time and temporary HBM. |
| Page pressure or CPU throttling | Sample cgroup `memory.current`, `memory.stat` file/anon, `memory.events.local`, `memory.pressure`, `cpu.stat` and rank fault counts around the stall | Hold limits and placement fixed. Reduce concurrent buffers, then change reader. Check whether stalls move with pressure or throttling while storage latency stays stable. |
| Compilation, rendezvous or probes dominate | Long gap after last verified slice, graph misses, readiness failures or restart events | Reuse a compatible compilation cache only. Keep the same correctness probe and required execution shapes. Report the first live request separately to catch deferred work. |

For a shared mount, aggregate deltas include other jobs. Isolate the client or label the byte count unattributed. Record three ratios to the union of required source bytes. Logical requested bytes reveal overlap, completed reader bytes include padding and retries, and NFS READ payload reflects the client cache. Eight ranks can request 2,624 GB logically and consume far less remotely. A one-owner plan cannot promise one physical read per byte.

[Kubernetes resource management](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/) describes the request as a possible hint for cgroup protection. Read the actual hierarchy. Guaranteed QoS alone cannot establish `memory.min == memory.max`. The [kernel cgroup v2 guide](https://docs.kernel.org/admin-guide/cgroup-v2.html) distinguishes protection, throttling, hard limits and kill counters. Correlate termination reason and timestamps with OOM counters and ancestor limits. Exit 137 alone identifies no cause. Gate peak usage against the admitted budget with headroom, pressure stall time and restart counts. A zero change in file cache is neither necessary nor evidence that all transfers were direct.

## Specify the loader boundary

1. **Validate each shard.** The [Safetensors format](https://github.com/safetensors/safetensors#format) starts each file with a little-endian unsigned 64-bit header length followed by JSON. Bound that length before allocation. Tensor offsets are relative to the data region. Use checked arithmetic for `8 + N + offset`, dtype bit widths, shape products and length. Reject duplicate names, holes, overlaps, inconsistent index entries and undeclared scales. Keep zero-size tensors legal where the model contract permits.
2. **Compile two maps.** For every destination shard declare source intervals, layout transform, quantization group, output range and consuming ranks. Sort source intervals by file and offset, merge within a bounded read budget and assign one owner per fetched span. If aligned reads expand adjacent intervals, coalesce again before assigning owners. Trim header and tail bytes. Never incorporate padding in a tensor digest or interpret a short read as zeros.
3. **Bound outstanding work.** A 256 MiB ring with 4 MiB buffers permits 64 simultaneous slots before reserving transform or retry space. A depth of 256 needs at most 1 MiB per slot under that same cap. Eight private 256 MiB rings already pin 2 GiB. Specify the cap per Pod and NUMA node, charge staging and registration overhead separately, and recycle only after the final device or peer completion. Increase depth until throughput flattens or tail latency, memory pressure or neighboring workloads regress.
4. **Verify and commit.** If the manifest supplies only a whole-shard digest, maintain canonical byte order during verification or charge a second pass. Independent arbitrary chunk hashes cannot reconstruct an ordinary whole-file SHA-256. A direct path needs an approved on-device verifier or a separately accounted verification read. Verify rank layout against a reference plan, including replicated tensors and quantization scales. Publish readiness only after every rank attests to the same epoch and passes a known input.
5. **Recover as a group.** Inject a short tail read, truncated file, missing owner, expired mount and failed peer copy. Keep the group unready, stop submissions, drain outstanding completions and retire the epoch. Retry a transient read only against the pinned revision under a bounded deadline. Restart from a clean epoch on path change or rank loss. Quarantine inconsistent content. Test termination while DMA is pending.

## Admit optimizations one variable at a time

| Path | Evidence required before credit |
| --- | --- |
| Bounded buffered host reads | Portable reference plus an optimized incumbent. [vLLM 0.35.0](https://docs.vllm.ai/en/v0.35.0/api/vllm/config/load/) distinguishes explicit lazy loading from automatic NFS prefetch when a checkpoint fits its RAM criterion. Record the resolved path, detected RAM and cgroup limit. Compare feasible eager, prefetch and accelerated alternatives with equal memory limits. |
| Direct host reads, optional asynchronous submission | Qualify the actual filesystem and permitted container APIs. [Linux open(2)](https://man7.org/linux/man-pages/man2/open.2.html) distinguishes NFS client cache bypass from server caching. Linux NFS imposes no universal 4 KiB direct-I/O rule. Check local alignment separately. Test synchronous and queued reads at the same extent size before increasing depth. |
| More TCP connections | [ONTAP nconnect](https://docs.netapp.com/us-en/ontap/nfs-admin/nconnect-concept.html) documents up to 16 connections. Ask storage operators to compare effective connection counts on isolated clients at fixed reader concurrency. A single TCP connection can carry multiple outstanding RPCs. Reject a change that merely transfers delay to another tenant. |
| Direct GPU reads | [NVIDIA GDS requirements](https://docs.nvidia.com/gpudirect-storage/o-direct-guide/gpudirect-storage-requirements.html) distinguish remote RDMA from compatibility mode. [AMD hipFile 0.5.0](https://rocm.docs.amd.com/projects/hipFile/en/docs-10.1.0/) documents POSIX fallback and [NFS over RDMA setup](https://rocm.docs.amd.com/projects/hipFile/en/docs-10.1.0/how-to/setup-nfsordma.html). Require evidence for this export, NIC, driver, runtime, device allocation type and registered buffer. Report direct, staged, fallback and unknown bytes. A successful API return alone earns no direct-path credit. |
| Local staging | Verify media type, free bytes, quota, eviction behavior and retention policy. The reported 894 GB local capacity does not establish a usable NVMe cache. Charge initial fill, digest verification, eviction and concurrent revisions. For fill cost F and per-restart savings D > 0, amortization requires more than F/D reuses if every restart otherwise incurs the remote cost. |

[fastsafetensors](https://arxiv.org/abs/2505.23072) groups parameters before device-side instantiation. [RTP-LLM](https://arxiv.org/abs/2605.29639) combines file-order I/O with communication overlap. Test their mechanisms separately by crossing order, extent ownership and overlap. Include the same transform work on every arm. Published loading speedups concern different models and baselines and cannot be multiplied together or applied to Pod readiness.

**Promotion record.** For each vendor and topology retain matched trial durations, failures, byte accounting, verified tensor and output checks, peak host and device memory, concurrent-reader impact and the exact recovery trace. Prefer the least complex path meeting the agreed readiness and resource budgets. No budget or winning path can be inferred from two startup observations.
