[Home](README.md) · [Roadmap](ROADMAP.md) · [Design decisions](architecture/decisions.md) · [Failure cases](tests/conformance/failures.md)

# Engineering index

## Read the design by decision

[Hybrid serving](research/frontier/premix.md) · [Local withdrawal policy](adr/0005-local-retention.md) · [KV-03](specifications/retention.md) · [Reproduction](tests/conformance/changes/retention/README.md) · [Attribution](rfc/0005-restart-traces.md) · [Benchmark](bench/restore-study.md)

| I want to… | Contract | Check |
| --- | --- | --- |
| Locate a paper's first code change | [C++23 skeleton with two substitutions](architecture/host-slice.md) · [Conduit and the service boundary](runtime/adapters/routing/compatibility.md) | [Build and replay](tests/conformance/changes/pipeline.py) |
| Decide whether to extend an engine or build a worker | [Three changes compared in code](bench/change-cost.md) · [Device trial](bench/attention-merge.md) | [Host controls](tests/conformance/changes/verifier.py) · [Pinned helper comparison](tests/conformance/changes/comparer.py) |
| Check whether a model can be served | [Revision, rights and use](specifications/catalog.md) · [Card labels](models/fleet/card-licenses.csv) | [Scope examples](tests/check_catalog.py) |
| Separate rate limits and cache access | [Decision](adr/0003-service-policy.md) · [Accounting rules](runtime/adapters/http/cache-policy.md) | [Serialized cases](tests/check_cache_policy.py) |
| Compare actual client results | [Sources](bench/engine-controls.md) · [Trial design](rfc/0003-client-validation.md) · [Result checks](runtime/adapters/http/acceptance.md) | [Decoded cases](tests/check_task_results.py) · [Review](reviews/service-policy.md) |
| Understand what belongs in the worker | [Runtime map](runtime/README.md) · [Boundary decisions](architecture/decisions.md) | [Proposed source layout](architecture/skeleton.md) |
| Admit an application request | [API decision](adr/0002-public-api.md) · [Profile matrix](runtime/adapters/http/profiles.csv) | [Eligibility and rollback](specifications/serving.md) |
| Generate a PNG or a clip with sound | [Decision](adr/0004-visual-generation.md) · [Job ownership](rfc/0004-media-jobs.md) · [Routes](runtime/adapters/http/generation.csv) | [Revision check](tests/check_visual_profiles.py) · [Job examples](tests/check_visual_jobs.py) · [Codec fixtures](tests/check_media_files.py) |
| Investigate a regression | [Benchmark integration](rfc/0002-benchmark-admission.md) | [Statistical design](bench/statistics.md) · [Optional bridge](tests/check_benchmark_bridge.py) |
| Size the service | [Capacity under failure](specifications/service-capacity.md) | [Statement review](reviews/serving-screen.md) · [Synthetic cases](tests/check_qualification.py) |
| Reproduce the repository checks | [Offline runner](tools/check.py) | [Lean and review policy](tools/verify/README.md) |

## Extend the runtime

| Change | Read first | Check next |
| --- | --- | --- |
| New component | [Responsibilities and first files](architecture/skeleton.md) · [Work records](architecture/concepts.md) | [Target graph](architecture/modules.csv) · [Process composition](runtime/apps/composition.md) |
| New task | [Task contract](runtime/lib/schema/task-contracts.md) · [Public API](runtime/adapters/http/task-api.md) | [Bindings](architecture/routes.md) · [Shared and task-specific rules](architecture/task-tradeoffs.md) |
| New architecture | [Model onboarding](models/onboarding.md) · [Compiler stages](architecture/model-compiler.md) | [Primitive catalog](runtime/lib/schema/catalog.md) · [Family-specific laws](runtime/lib/schema/fleet-primitives.md) |
| New weight export | [Checkpoint selection](models/fleet/README.md) · [Scale ownership](runtime/lib/artifact/precision-map.md) | [Tensor traversal](runtime/lib/artifact/weight-walker.md) · [Import failures](tests/conformance/model-import.md) |
| New provider | [Execution boundary](architecture/execution.md) · [Provider ABI](runtime/providers/binary-contract.md) | [Numerical comparators](tests/conformance/dual-device.md) · [ABI fixtures](tests/conformance/extensions.md) |

## Follow one request

| Input or output | Contract | Comparison |
| --- | --- | --- |
| Generated text | [Tokens and stopping](runtime/tasks/generation/README.md) | [Decode and verification](runtime/lib/replica/decode-contract.md) |
| Embedding or score | [Vector and retrieval spaces](runtime/tasks/embedding/README.md) | [Pooling controls](research/engines/embedding.md) |
| Speech | [Frames and stable transcripts](runtime/tasks/speech/README.md) | [Streaming controls](research/engines/speech.md) |
| Document | [Recognition and geometry](runtime/tasks/ocr/README.md) | [Document systems](research/engines/ocr.md) |
| Mixed inputs | [Placement and visibility](runtime/tasks/multimodal/README.md) | [Modality evidence by checkpoint](models/fleet/task-audit.md) |
| Image and video generation | [Task and solver](runtime/tasks/visual/README.md) · [Candidate profiles and controls](bench/visual-profiles.csv) | [Engine comparison and trial](bench/visual-serving.md) · [Review](reviews/visual-serving.md) |

For a composed operation, trace [parent authority](runtime/lib/flow/parent.md), [handoff](runtime/lib/flow/handoff.md), [rank permission](runtime/lib/replica/issue-protocol.md) and [final use](runtime/lib/state/last-use.md). The [walkthrough](architecture/request-walkthrough.md) shows where state becomes visible.

## Review a performance proposal

- Compare [vLLM](research/engines/vllm.md), [SGLang](research/engines/sglang.md), [native alternatives](research/engines/native-models.md) and [specialist engines](research/engines/task-systems.md). Trace the [source revision](research/SOURCES.md) before relying on behavior.
- Select an [experiment worth running](research/SOTA.md) from the [paper survey](research/frontier/README.md). Check [assumptions](bench/evidence/sensitivity.md), [finite examples](bench/evidence/README.md) and [adaptive speculation policy checks](tests/check_speculation_policy.py).
- Define [P0 outcomes](bench/QUALIFICATION.md), [task fixtures](bench/tasks.md), [artifact and device evidence](bench/fleet.md) and [statistical criteria](bench/statistics.md). Compare to the [company baseline](bench/company-study.md).
- Check [C++23 practice](runtime/engineering/cpp/production-profile.md), [memory ownership](runtime/engineering/cpp/memory-management.md) and [toolchains](runtime/engineering/cpp/toolchain.md). Qualify [B300](runtime/providers/cuda/b300.md) and [MI355X](runtime/providers/hip/mi355x.md) separately.

## Check a guarantee

Use the [verification plan](tests/verification-plan.md) to choose between implementation tests and the [formal obligations](specifications/README.md). Compare the [decision](adr/0001-formal-evidence.md), [review procedure](rfc/0001-verification.md), [independent challenge](reviews/formal-statements.md) and [registered claims](evidence/README.md). The [Lean project](formal/README.md) and [verification driver](tools/verify/README.md) reproduce the mathematical results.

The [repository checker](tests/check_tree.py) catches duplicate files and CSV rows, broken local file links, orphan files and unfinished references. It does not evaluate technical claims or check live external URLs.
