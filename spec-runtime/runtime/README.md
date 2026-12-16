[Home](../README.md) · [Module graph](../architecture/modules.csv) · [Implementation sequence](../architecture/skeleton.md) · [Engineering index](../INDEX.md)

# Inside one Sillage replica

This directory groups the component contracts. The folders follow the proposed source owners. A path such as `lib/state` in the CMake manifest describes the future implementation. Its design lives here under `runtime/lib/state`. The model inventory and task fixtures stay at [models/fleet](../models/fleet/README.md) and [bench](../bench/tasks.md). Neither the manifest nor a file name establishes availability.

```mermaid
flowchart LR
  A[Client through gateway] --> B[Adapter]
  B --> C[Request owner]
  C --> D[Coordinator]
  D --> E[Rank workers]
  E --> F[Provider and collectives]
  F -->|result and use receipts| C
  C -->|ordered response| B
  I[Offline inspector] -->|qualified plan| D
```

## Follow the owner, then test its boundary

| Question | Owner and contract | First way to disprove an implementation |
| --- | --- | --- |
| Which inputs can enter? | [HTTP adapter](adapters/http/task-api.md) and [placement](adapters/routing/compatibility.md) | Change the profile revision after discovery. A stale selection must fail before media allocation. |
| What should the answer mean? | [Task contract](lib/schema/task-contracts.md) · [generation](tasks/generation/README.md) · [embeddings and ranking](tasks/embedding/README.md) · [speech](tasks/speech/README.md) · [OCR](tasks/ocr/README.md) · [multimodal](tasks/multimodal/README.md) | Send an image to a text-only profile. The adapter must reject it explicitly. |
| Who decides when work is complete? | [Composition](apps/composition.md) and [parent owner](lib/flow/parent.md) | Cancel a stream after one fragment. A delayed result must never turn that stream into a success. |
| Can we reuse the previous context? | [State owner](lib/state/restart-sets.md) and [reservation](lib/state/reservation.md) | Present two groups with different greatest depths. Only a jointly valid depth can resume. |
| May this batch run? | [Replica](lib/replica/issue-protocol.md) and [last use](lib/state/last-use.md) | Prepare one rank twice. A missing participant must still block authorization. |
| Who touches the device? | [Provider ABI](include/sr/abi/provider.md) · [binary contract](providers/binary-contract.md) · [collectives](collectives/group-step.md) · [NVIDIA](providers/cuda/b300.md) · [AMD](providers/hip/mi355x.md) | A provider that cannot implement an operation must decline it before issue. |
| How do we bring the worker online? | [C++23 host build](engineering/cpp/toolchain.md) and [startup](deploy/startup.md) | Start with an unapproved artifact. The alias must remain unavailable. |

## Moving from the 0.9 layout

The former top-level folders `adapters/`, `apps/`, `collectives/`, `deploy/`, `engineering/`, `include/`, `lib/`, `providers/` and `tasks/` now have the prefix `runtime/`. The files retain their owning component. For example, `adapters/http/task-api.md` became [runtime/adapters/http/task-api.md](adapters/http/task-api.md). Root commands and all paths in the source module graph are unchanged.
