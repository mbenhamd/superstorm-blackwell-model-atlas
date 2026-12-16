[Home](../README.md) · [Decision brief](execution.md) · [Module manifest](modules.csv) · [Task contracts](../runtime/lib/schema/task-contracts.md)

# The proposed repository, down to the first files

**Use [modules.csv](modules.csv) for the current design.** Each row specifies one candidate CMake target, directory, direct public dependencies, initial filenames, responsibility and an acceptance test. These are proposed modules and alternative readers. The paths describe a future runtime. The [component documents](../runtime/README.md) live under the runtime directory in this design repository. Keep source target paths relative to their proposed source root. This design repository contains tests and proof sources. Start with the narrow slice below. Instantiate the optional targets when a fixture needs them.

## Run the smallest example

[Trace a deadline rule and an attention reduction](host-slice.md) through preparation, selection and a CPU call. The [test driver](../tests/conformance/changes/pipeline.py) compiles 11 source files and checks local includes against this manifest. Its two test-only entry and reference components do not extend the proposed production graph. The [external application route](../runtime/adapters/routing/compatibility.md) enters through Conduit, the internal AIPC gateway.

## Locate a change

| Source root | First public concept | Private implementation and rule |
| --- | --- | --- |
| `adapters/` | Client protocol → validated request and bounded media input | HTTP, bidirectional sessions, external model names, cancellation and wire serialization. Calls task entry points through the service. No scheduler ownership. |
| `processors/{text,audio,vision}/` | Versioned transform on an owned source → values and coordinate map | Tokenization, resampling, mel extraction, rasterization, resize or warp. The model reader freezes expected parameters. A CPU implementation and a GPU lowering must have the same externally tested meaning. |
| `models/<family>/{read,recipe}/` | Verified fields and role map → `ModelSpec` | Family defaults, layer expansion, named output taps and presence conditions. Keep format parsing and device selection elsewhere. Fourteen example reader targets illustrate the boundary. They are not a claim of fourteen working implementations. |
| `tasks/{generation,embedding,speech,ocr,multimodal}/` | `TaskSpec` and transition routines | Offered input and output types, legal progress, interpretation of accepted results, flush and success rules. Multimodal is shared input composition. Reuse it through a bound placement record. Do not copy its processor into every task. |
| `lib/schema/{ops,layout,work,task}/` | Four narrow include roots | Numerical laws, prepared region envelopes, scheduling records and public task records change at different rates. No catch-all header. |
| `lib/artifact/` and `lib/plan/` | Checked inventory and approved lowering | Map formats to slices, bind the required heads, prove legal operations, partition and select finite implementations. The inspector owns both during preparation. |
| `lib/flow/` | Parent and child ledger | Own logical requests, sealed sets, revision ancestry, ordered result events, cancellation and one terminal outcome. Heavy processing runs outside the owner loop. |
| `lib/{policy,state,replica}/` | Candidate, tentative resources, ordered authorization | Policy proposes. State maintains rights. Replica authorizes the group. A document child can finish without finishing its parent. |
| `lib/{transport,rank}/` | Versioned messages, rank projection and final-use receipts | No family imports or client objects. Persist a sequence slot only for a stateful continuation. |
| `include/sr/abi/`, `providers/{cuda,hip}/`, `collectives/{nccl,rccl}/` | Sized provider protocol and private implementations | Device-specific packing, external libraries, events, captures, communication and refusal. Keep separate rank images. |
| `apps/`, `tools/inspect/` | Composition roots | Wire concrete implementations only here. Select compiled readers in the inspector and task transitions in the service. |
| `tests/{reference,conformance}/` and `bench/` | Independent controls, adversarial traces, attempt records | Verify a sample before performance. No production target may link a test target. |

## Keep imports different from data flow

```mermaid
flowchart TD
    A["Family reader"] --> I["Inspector"]
    M["Manifest and task profile"] --> I
    C["Capability snapshot"] --> I
    I --> P["Approved execution plans"]
    P --> H["Host service"]
    P --> R["Rank worker"]
    U["Client adapter"] --> H
    H --> D["Bounded processors"]
    D --> H
    H -->|"Sealed issue"| R
    R -->|"Result and retirement"| H
    R --> G["Provider and collective"]
    H -->|"Ordered events"| U
```

The inspector consumes task **data** and model readers. A compiled task routine in the service implements a known contract version. Check that the signed-off profile, available routines, plan and capabilities agree during activation. During service, the composition root calls the selected transition on an immutable snapshot. The returned changes go to the parent owner. The service passes ready records to a local replica or a configured specialist adapter. No reader or task module calls a scheduler directly.

The diagram describes data movement. In the [import table](modules.csv), `sr_flow` and `sr_replica` do not import each other. `sr_serve` wires their owner loops and controls delivery and ordering. The parent records its tentative binding before permission. The [parent protocol](../runtime/lib/flow/parent.md) defines the reservation, cancellation and grant ordering across that interface. A cross-process adapter needs explicit receipts and a fenced receiving epoch. Start with a local owner where possible.

## Limit the impact of a schema change

Separate numerical semantics, prepared layout, task interpretation and live work records. Measure the potential impact with the reverse closure of each proposed target.

| Target | Contents | Affected targets, including self |
| --- | --- | ---: |
| `sr_math` | Preparatory operation definitions and numerical effects | 18 |
| `sr_layout` | Validated prepared region and binding descriptions | 9 |
| `sr_contract` | Task data and event channels | 13 |
| `sr_work` | Typed control records, stage IDs, credits, demands, issue projections and receipts | 25 |
| `sr_model_glm`, `sr_ocr` or `sr_cuda` | One family, one task or one vendor implementation | 2 each |

These are reverse reachability bounds, never measured compile savings. **Work records have the largest reverse closure of the four schema targets.** Keep the stable envelope small. Use distinct headers for identity, batching, issue and receipt. Typed extensions stay at endpoints and are converted to verified offsets and generic constraints. Reject adding a task-specific field to the shared work envelope until an existing constraint demonstrably fails. The GPU provider need never read an OCR page class or transcript editor.

### Checks run on the proposed graph

The allowlist contains **49 targets, 159 direct edges, 176 distinct reachable non-self pairs and zero cycles**. Direct edges are permitted imports, not a requirement to link everything. In the full example the inspector closure has 22 targets, service 19, each rank program 9, supervisor 4, and policy only 3. The 14 model reader targets enter the inspector only. A deployment can prune unused task and processor targets. No serving binary needs an import of `sr_math`. It checks prepared action versions and bounds through `sr_layout`.

Reproduce by parsing `allowed_direct` as space-separated target names. From each target traverse direct dependencies and memoize descendant sets. Fail on missing IDs, duplicate target or directory and a repeated target on the current stack. Count each reachable pair once. Check exact direct imports first, then transitive domain restrictions. Recompute the reverse closure per target above. Add each of these twelve mutations to a clean graph. All were rejected.

| Violation | Injected edges, omitting the `sr_` prefix |
| --- | --- |
| Policy, flow, adapter or processor reaches another owner's code | policy → ocr, flow → model_qwen, edges → replica, audio → embedding |
| Serving or rank consumes preparation or task code | serve → math, rank → speech |
| Wrong device or stage dependencies | model_glm → cuda, rank_hip → nccl, inspect → hip |
| Invalid lifecycle or graph | serve → oracle, base → work creating a cycle, serve → missing |

For the eventual build, generate target-local include allowlists and ban import by a sibling's relative private path. Verify depfiles, link maps, transitive runtime libraries, generated objects and external worker images. Treat the [C++23 host profile](../runtime/engineering/cpp/production-profile.md) and [provider ABI](../runtime/include/sr/abi/provider.md) independently of the device compiler. A passing CSV validates a proposed dependency relation only.

## Optional visual extension

The [base manifest](modules.csv) is unchanged. For the optional visual extension, union it with [the five visual rows](visual-modules.csv), then extend only two roots. Add `sr_visual` to `sr_serve` and `sr_model_flux sr_model_wan sr_model_qwen_image sr_model_minimax_h3` to `sr_inspect`. Those five direct imports are the only new imports from existing targets. All four readers describe possible native preparation. A separate executor may instead consume an externally verified recipe. A production root may always prune unused targets.

| Graph | Targets | Direct edges | Reachable non-self pairs | Service closure | Inspector closure | Each rank closure | Policy closure |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Base | 49 | 159 | 176 | 19 | 22 | 9 | 3 |
| With four visual readers and the task | 54 | 179 | 196 | 20 | 26 | 9 | 3 |

The [checker](../tests/check_extensions.py) tests both graphs and 30 mutations of the expanded version. The first 12 repeat the cases above. Ten more try Qwen-Image → Qwen, MiniMax H3 → CUDA, visual → CUDA, Flux → Wan, service → Wan, flow → replica, replica → flow, visual → speech, inspector → visual and the CUDA worker → RCCL. A further eight swap imports without adding edges. For example, replacing `sr_serve → sr_work` with `sr_serve → sr_state` preserves all printed graph counts and violates the ownership policy. Check each direct edge independently. These are structural checks. Actual public headers, compiler depfiles and exported symbols still require inspection.

| Proposed file or existing target location | Owner of new behavior | What stays outside |
| --- | --- | --- |
| `lib/schema/task/channel.hpp` and `lib/flow/children.cpp` | Per-occurrence obligation and [verified input receipt](../runtime/lib/flow/handoff.md) | Raw vendor addresses and media codecs |
| `lib/schema/work/receipt.hpp` and `lib/state/retire.cpp` | Immutable handoff ID and resolved consumer obligations | Model-family logic |
| `lib/plan/rewrite/regions.cpp` and `lib/policy/deadlines.cpp` | Qualified cut alternatives and time to next yield | Solver internals and estimates masquerading as hard bounds |
| `include/sr/abi/provider.h` and rank-local `bind.cpp` | [Fixed query](../runtime/providers/binary-contract.md), capability tables and private provider binding | Standard-library objects crossing binary boundaries |
| `tasks/visual/{profile,solver_state,assemble}.cpp` | I01 and V01 solver controls, [I02 and V02](../adr/0004-visual-generation.md) assembly and track coverage | Vendor kernels and admission authority |
| `models/{flux,wan,qwen_image,minimax_h3}/{read,recipe}/` | Versioned component and numerical recipes | Dynamic state, task policies and GPU placements |

A request for another model with an existing topology should usually change one reader and its fixtures. A new task using an existing model can instead require a different head or completion rule. A new cut can require a provider and plan change without touching either task or model. Adding all folders at once is unnecessary.

## First engineering slice

1. **Compile a contract for one dense embedding.** Use E01 in the [profile matrix](../bench/task-profiles.csv) and frozen inputs. One item, then duplicates, a different role and unequal lengths. Start with an approved existing executor and independent reference. Trace zero KV-page, sampler and persistent sequence allocations. This falsifies inherited LLM assumptions cheaply.
2. **Add a second result shape and temporal state.** Share the fixed-logit [CTC operation](../runtime/engineering/cpp/task-boundary.md) between independent speech and OCR fixtures. Keep separate finalization and provenance. Run with an empty page, silence and a duplicate receipt. A task change should touch one task module and its registration and tests.
3. **Attach a real existing family.** G01 and M02 exercise the same Qwen candidate with different processor obligations. G02 and G03 exercise distinct GLM recipes. Run the existing long-session, mixed-output and eight-rank tracks in parallel with the stateless work. Keep both vendors as correctness gates.
4. **Try to delete proposed components.** Retain existing engines for stages already meeting cost and quality targets. Introduce the native rank route for a specific capability or exposed bottleneck. Compare full cost and operation burden with an extension before multiplying backends. Splitting a host module into a separate deployment needs an observed scheduling or isolation reason.

The first slice is a dependency order for validating the shared design. It does not lower priority of any company workload.

## Link boundaries and enforcement

Treat the build graph as an allowlist. Production binaries link the minimum closure that they own. Split at process, ABI and test boundaries. A component with no independent policy, lifetime or test surface can remain a translation unit.

| Proposed location | Contract and checks |
| --- | --- |
| `include/sr/abi/` | C-compatible provider query and lifecycle declarations only. Compile as C and C++. Check size, alignment and offsets on each supported platform pair. |
| `lib/rank/` and `lib/transport/` | Rank-local binding and ordered submission. Separate IPC schema from the in-process provider ABI. Test corrupt lengths, stale epochs and duplicate records. |
| `providers/{cuda,hip}/` | Private compiler flags, device buffers, graph and kernel plans, event pools and numerical libraries. Target details stop at the provider boundary. |
| `collectives/{nccl,rccl}/` | Transport adapters and communicator lifecycle. A rank composition root wires the compatible provider and transport. |
| `adapters/{http,metrics,routing}/` | Protocol edges consume published snapshots and committed events. They cannot acquire mutable state references. |
| `apps/` and `tools/` | Compose gateway adapter, replica, rank, plan inspector and offline conformance runner. Only these entry points select concrete implementations. |
| `tests/` and `bench/` | Independent reference, randomized schedules, native conformance, operator probes, trace replay and end-to-end gates. No production import from either tree. |

### Enforce it at build and review time

Use CMake target-scoped requirements. Propagate only what each public header needs. Private dependencies of static archives can still affect the final link. Inspect link maps and dynamic dependency lists in addition to includes. Walk compiler dependency files to catch cross-target private includes. Reject a policy test linking a device runtime or a core header importing a model family. [A01](https://cmake.org/cmake/help/latest/manual/cmake-buildsystem.7.html)

Expose a tiny exported-symbol allowlist and audit it per release. Pin the host standard library, exceptions, RTTI, hardening and ABI-affecting flags within each C++ linkage domain. Require a reproducible manifest of architecture flags, generated device images and dependencies. Set `CXX_STANDARD 23`, `CXX_STANDARD_REQUIRED ON` and `CXX_EXTENSIONS OFF` on ordinary host targets. Inspect the actual command line. CMake can otherwise decay the requested standard. Check `_GLIBCXX_USE_CXX11_ABI` independently of the dialect. [A19](https://cmake.org/cmake/help/latest/prop_tgt/CXX_STANDARD.html) [A20](https://gcc.gnu.org/onlinedocs/libstdc++/manual/using_dual_abi.html) Keep C++ module adoption optional until both toolchain pipelines can scan and cache their dependencies reliably.
