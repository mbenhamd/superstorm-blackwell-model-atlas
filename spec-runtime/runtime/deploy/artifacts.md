# Qualify the exact bytes that reach a rank

The [startup experiment](startup.md) separates network payload, storage, transform, readiness and neighboring service interference.

The reported artifact path runs from ModelHub through MinIO, modelhub-syncer, NetApp storage and NFSConnect / PVC to `/mnt/models`. The following is a proposed handoff contract. Verify the installed OpenShift policies, KServe CRDs and storage guarantees before adopting it. A directory name can stay constant while an upstream synchronizer replaces its contents.

## Admission to a deployment

| Gate | Required evidence | Refuse or recover |
| --- | --- | --- |
| Publish | Sync to an immutable revision directory. Publish a manifest only after the referenced shards, indexes, tokenizer, template and scale metadata are complete. | If atomic publication is unavailable, use a unique revision, an externally approved manifest digest and a completion marker bound to that digest. Never follow a moving alias during loading. |
| Mount | Explicitly select a dedicated ServingRuntime with automatic selection disabled. Check the admitted Pod, assigned UID, each container mount and any writable nested mounts. [P01](https://kserve.github.io/website/docs/concepts/resources/servingruntime) [P02](https://docs.redhat.com/en/documentation/openshift_container_platform/4.18/pdf/images/using-images) [P03](https://kubernetes.io/docs/concepts/storage/persistent-volumes/) [P04](https://kubernetes.io/docs/concepts/storage/volumes/) | A PVC access mode alone cannot guarantee immutability. Keep compilation and spill paths separate. Reject an image that needs to write into the model directory. |
| Bind | Each rank confirms the same revision and plan family, plus its own expected shard set, byte lengths and content verification. Keep the revision pinned until the last reader releases it. | If one rank reports a different digest or truncated tensor, fail the group before readiness. Reconcile the publisher and start a fresh epoch. |

## Explain slow startup without guessing

For the reported 328 GB artifact, one full decimal pass over 2,023 s or 251 s implies 162 or 1,307 MB/s of effective startup progress. These ratios include initialization. Measure storage bytes separately. Eight ranks rereading the whole artifact would issue 2,624 GB of logical reads even when the file cache absorbs most traffic.

Correlate per-rank logical reads, storage-side traffic, local page faults, transform time, pinned-memory peaks, device copies, communicator initialization and graph warmup. Compare the slowest dependency chain at fixed revision and placement. If storage traffic is unchanged while startup improves, inspect read concurrency and overlapping work before crediting a faster reader. Mark unobserved NAS cache state unknown.
