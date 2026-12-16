[Home](../README.md) · [Fleet evidence](../models/fleet/configuration.md) · [Target boundaries](skeleton.md) · [C++ contracts](../runtime/engineering/cpp/model-dispatch.md)

# Compiling the model without specializing the scheduler

**Proposed boundary.** Use small family readers that produce an explicit sequence of typed operations and state dependencies. Select a finite set of legal implementations ahead of serving. The first planner can be an ordinary deterministic C++ pass over tables. Native code generation is a later experiment with a startup cost and a correctness burden. Preserve the [three existing representations](concepts.md).

The decisive test is a model revision that simultaneously changes the source format, frontend and position rules. A new exporter should not require a second attention implementation. A changed attention law must never inherit an old verification result through the exporter.

## Dependency direction

Each solid arrow means information flows into a later pass. Library imports still follow the [build graph](skeleton.md). The composition root supplies data across those boundaries.

```mermaid
flowchart TD
  A["Artifact inventory"] --> B["Family reader"]
  A --> C["Format reader"]
  B --> D["ModelSpec"]
  C --> E["Bind tensor roles"]
  D --> E
  D --> F["Check state dependencies"]
  E --> G["Plan placement and fusion"]
  F --> G
  H["Provider capabilities"] --> G
  G --> J["ExecutionPlan"]
  J --> K["Admission and step binding"]
  L["Live generations"] --> K
  K --> M["StepPlan"]
```

A loading tool can retain the intermediate reports. The steady-state worker needs the immutable plan, the resource owners, compact request state and a way to turn an error index back into a diagnostic. The coordinator cannot edit the model graph as a side effect of admitting a request.

## Proposed location of the first implementation

These are future directories or targets. This repository remains a design review.

| Boundary | Proposed path and exported data | Changes that belong here | Must stay outside |
| --- | --- | --- | --- |
| Artifact container | `lib/artifact/containers/` → checked tensor inventory | Indexed vs consolidated shards, tied slices, file extent and dtype | Chat rendering, layer rules, device submission |
| Export encoding | `lib/artifact/formats/{fp8,compressed_tensors,quark}/` → precision rules with source locations | Group, block and channel scales, padding, transform metadata, serialized exclusions | Target kernel or model policy |
| Family reader | `models/<family>/read/` → validated family fields and external-to-logical role map | Index base, legacy naming, model-specific defaults and the exact scope of any alias | Device layout, GPU calls, queue mutation |
| Recipe | `models/<family>/recipe/` → ModelSpec via `sr_math` | Layer expansion, residual paths, declared sharing, sparse, recurrent and optional modules | Reading arbitrary config maps after lowering |
| Common operations | `lib/schema/ops/` → versioned definitions and structured parameters | Mathematical differences, typed shape laws, write masks, branch rules | Vendor flags, pointers into model readers |
| Legal transformations | `lib/plan/{bind,effects,partition,rewrite}/` → placement and candidate implementations | Resolve precision, translate axes, prove fusions, select transport, order and lifetime | Model-name switches, real device allocation |
| Physical operations | `providers/{cuda,hip}/<operation>/` → capability records and private implementations | Vector width, instruction, packer, local reorder, scratch and graph restrictions | Reinterpreting an unsupported numerical field |
| Issue | `lib/replica/`, `lib/rank/` → immutable issue and completions | Actual positions, prefix handles, per-rank work and publication | Tensor string matching, selecting exporter defaults |
| Independent evidence | `tests/models/<family>/`, `tests/ops/`, `bench/fleet/` | Small reference fixtures, rejection corpus, trusted outputs and measurement metadata | Calling the code under test to compute the expected answer |

The common code may expose a small set of typed builders. Keep mathematical formulas in operation definitions. Keep irregular composition in the family target. A builder emits plain records and vanishes before launch. Avoid one virtual object per token per layer, a global catch-all Model class, and a template parameter for every possible checkpoint. Validate this choice with the [dispatch experiment](../runtime/engineering/cpp/model-dispatch.md).

## Compile in an auditable order

| Pass | Output that a reviewer can inspect | Exact refusal or recovery |
| --- | --- | --- |
| Inventory | One manifest with immutable source revision, representation chosen, shard ranges, processors, architecture hints and permitted tasks | Two overlapping Mistral file families present without a chosen manifest → ambiguous inventory |
| Resolve | Each field has a path, origin, applied default or override and effective value. A reader must claim a unique supported signature. | Wrapper and nested model disagree → report both. Unresolved Flash vision epsilon → refuse that modality. |
| Expand | Finite ordered layer records with producer IDs, ordered residual paths, external tensor slots and explicit optional heads | Missing last Kimi attention entry, duplicate layer ID, future producer or unsupported recurrence → report affected consumer |
| Bind | Bijection between required logical slices and source regions modulo declared ties, fan-out and padding. Enumerate effective formats for each operation. | Unknown scale sense, partial fused exclusions or conflicting rules → diagnostic with original and canonical paths |
| Check | Output shapes, typed effects, legal branch versions, restore closure, numerical class, resource units, mask and progress constraints | Regenerating a lost sparse selection from a different historical query → refuse that restart candidate |
| Place | Rank graph, cross-rank value transfers, exact ordering and temporary capacities. Produce rank-local layouts. | Shared KV source on a different stage without transfer or valid recomputation → reject placement and try another cut |
| Optimize | Qualified candidate regions with legality records. A region can include conversion and transfers. Compare measured shapes with full costs. | Unsupported fast path → reprice a qualified fallback before reservation. If none fits, report unavailable. |
| Freeze | Generation-specific plan, graphs, workspaces, loaded owners and output contract | A new runtime build invalidates the relevant provider receipt. Drain old versions with leases intact. |

### Why a backend may change the best plan but cannot change the math

For [row 15](../models/fleet/qwen.md) use a logical list of selected positions, a valid count and a padding predicate. The NVIDIA and AMD implementations can use different output strides and metadata. No scheduler needs either physical width. If a reader consumes an extra physical lane as a token, the contract failed. Conversely, reducing the recurrence from FP32 to BF16 or re-quantizing experts is a numerical change. It must create a separate qualification cell even if the vendor recipe is faster.

## Share code, specialize at the narrowest boundary

| Change | Existing records reusable after checking | Invalidate and retest |
| --- | --- | --- |
| 01 → 03 with equal parsed configurations | Operation definitions and candidate topology | Artifact, content hashes, renderer, tool-call behavior, binding and all derived state. Reuse compiled code only under proven identical ABI and layout requirements. |
| 05 → 08 | Text layer builder, logical routing and selection tests | Format rules, rank packing, algorithm eligibility, graph, quality and latency |
| 09 → 15 | Partial-group bookkeeping and position-list ABI | Pooling law, projection, convolution, recurrence, MTP, router and model reference |
| 16 → 17 | Wrapper parsing and source FP8 reader | Text recipe, role inventory, cache equations, topology and all downstream results |
| 18 → 19 | Source and consumer map validation | Explicit architecture resolution, precision binding, packing, provider eligibility and output checks |
| 20 → 21 | K/V fork, masks, positions and softcap definition | Quantization transforms, scale storage, fusion legality, accumulation, quality and placement |
| 22 → 23 | Expert transport protocol and abstract version machinery | Recurrence vs local convolution, selection vs relative position, expert contribution law, modalities and all data |

**Identity rule.** Separate immutable artifact identity, model semantics, implementation compatibility, graph instance and prefix state. A compiled kernel may be valid for two independent weight sets using identical strides and runtime pointers. A captured graph may have baked in just one address. Even if both are interchangeable, a prefix computed from different weights cannot be reused without a separate state-equivalence proof and matching authorization. The default across distinct artifacts is isolation.

## How to reject this architecture

Run a held-out importer and a small change in each incumbent under the [same comparison](../bench/fleet.md). Record modified targets, required lines outside the family, compiler wall time, graph memory, owner count, unexplained fallbacks and time to the first qualified run on both targets. If every variation forces edits to the common scheduler, the abstraction is failing. If an engine extension offers the same numerical behavior, onboarding cost and tail results with less operational work, prefer that extension for the case. A separate worker must justify its ongoing integration and qualification costs.
