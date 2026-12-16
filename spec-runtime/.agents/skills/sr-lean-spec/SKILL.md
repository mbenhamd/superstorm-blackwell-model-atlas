---
name: sr-lean-spec
description: In spec-runtime, translate a correctness obligation from a SPEC, RFC or ADR into a scoped Lean 4 model, theorem statement, witness and evidence record. Use when proposing a new invariant, changing a transition, strengthening a bound or formalizing a counterexample.
---

# Turn a runtime claim into a checkable statement

[Specifications](../../../specifications/README.md) · [Lean setup](../../../formal/README.md) · [Evidence rules](../../../evidence/README.md) · [Independent review](../sr-lean-review/SKILL.md) · [Interface](agents/openai.yaml)

Read the project instructions, the affected owner contract, the current theorem and every dependent decision. Check the working tree for concurrent changes. Keep Lean imports inside the verification project. Keep the production path independent of the proof checker and its generated files.

## Fix the question before writing the proof

1. Assign a stable claim ID. State who acts, which resource or output is observable, the units and revision, the initial state, possible transitions and the conclusion. Specify whether the claim covers all finite prefixes, one action, a fixed shape, an eventual outcome or a bounded enumeration.
2. Write the expected result in operational language before choosing Lean definitions. Separate actual effects from accounting records. Ask what could happen if an implementation omitted a step. An invariant phrased only in terms of the record that grants permission can miss the omitted effect.
3. List external premises explicitly. Typical gaps include receipt authenticity, sufficient prices, completed transfers, clock alignment, arithmetic width and sampling independence. Give each a concrete conformance test or an unresolved obligation.
4. Request an independent statement review using `$sr-lean-review`. Record the reviewed proposition, definitions, assumptions, intended scope and excluded claims. Resolve disagreements before accepting the proof. A change to assumptions or admissible histories reopens review.

## Choose a distinguishing control

| Workstream | Compare independent observations | Smallest challenge |
| --- | --- | --- |
| [Memory](../../../formal/SpecRuntime/Memory/Retirement.lean) | Actual access permissions and uses against the pending ledger | Authorize a reader, close issuance, delay its start, then try returning the range. |
| [KV cache](../../../formal/SpecRuntime/KVCache/Prefix.lean) | Selected restart depth against all required coverage predicates | One group has depths 2 and 4, another has 2 and 3. Their largest shared depth is 2. |
| [Scheduler](../../../formal/SpecRuntime/Scheduler/Capacity.lean) | Sum of active key charges against separately updated free capacity in each coordinate | Demand 112 on both ranks with 156 and 80 free. A pooled check accepts an overdraft. |
| [Distributed issue](../../../formal/SpecRuntime/Distributed/Issue.lean) | Plan-bound distinct participants against observed events and one decision | Duplicate one rank's prepare and omit the other. Cancel immediately after permission. |
| [Speculation](../../../formal/SpecRuntime/Speculation/Correction.lean) | Output counts against target counts for each token at one prefix | Use disjoint support and zero residual cases. Compare redrawing from the target with residual correction. |

## Build and preserve evidence

- Use the pinned toolchain and approved imports. Exhibit a reachable nontrivial success and a broken control with a precise failure. Prove the intended invariant from the transition rules without encoding the conclusion as a premise. Keep supporting lemmas scoped to the real model.
- Run `python3 tools/verify/check.py` from the repository root. Read the [verification guide](../../../tools/verify/README.md) for trusted comparisons and review artifacts. Record the exact command, compiler, theorem name, assumptions, dependency audit and remaining gaps. Never bypass a failed verification by accepting a new baseline from the same unreviewed change.
- Apply `PROVEN` only to a checked and independently reviewed theorem at its exact scope. Keep bounded enumeration `MODEL_CHECKED`, implementation checks `TESTED`, reproducible raw performance data `MEASURED`, primary references `SOURCED`, proposals `HYPOTHESIS` and unresolved claims `UNKNOWN`. Split a sentence that needs multiple kinds of evidence.
- Preserve earlier obligations under refactoring. Changing a definition under the same theorem name can change its meaning. Report downstream dependencies and rerun their checks. A replacement model needs an explicit correspondence argument or a new claim and a documented gap for the old one.

Return the smallest change, witness, counterexample, reviewed assumptions, checker result and remaining implementation or device obligations. Do not approve your own statement or upgrade a benchmark or device entry from a Lean result.
