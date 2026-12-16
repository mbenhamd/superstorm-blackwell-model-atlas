---
name: sr-lean-review
description: In spec-runtime, independently challenge a Lean theorem, a proposed evidence promotion or a change to an approved verification baseline. Use for statement review, checking assumptions and transitive dependencies, detecting weaker claims and testing the connection to runtime behavior.
---

# Review what a Lean proof actually establishes

[Statement reviews](../../../reviews/formal-statements.md) · [Specifications](../../../specifications/README.md) · [Verifier](../../../tools/verify/README.md) · [Evidence rules](../../../evidence/README.md) · [Interface](agents/openai.yaml)

Keep statement review independent of the author. Work from the intended behavior first. Preserve the submitted revision, record the base revision and keep independent review findings separate from the author's argument. Do not silently rewrite the theorem to make the review pass.

## Before reading the proof

1. From the owning SPEC, RFC or ADR write down the smallest success, the shortest failure trace and one behavior a stronger claim would forbid. Locate the claim ID and all downstream decisions. Mark assumptions that require runtime evidence.
2. Read the elaborated proposition, quantifiers and definitions of the state, transitions, guards, inputs and observables. Check that the ordinary success and the interesting failure are both expressible. Look for an empty type, unreachable antecedent, vacuous implication, bound fixed to one case, circular predicate or hypothesis that supplies the answer.
3. Compare against the previously approved meaning. A narrower input type, fewer legal events, stronger premises, smaller consumer set or weaker postcondition can silently reduce coverage. Check imported definitions and supported environments even if the theorem text and name are unchanged. Require renewed review and evidence for any changed scope.

## Challenge a crucial assumption

| Model | Reviewer test | Gap to keep visible |
| --- | --- | --- |
| Retirement | Remove a reader from the ledger while its physical use can still occur. Replay a stale receipt after recycling. | The provider must actually record and observe every relevant use. |
| Prefix | Introduce a hole below the largest valid depth or change a required source revision. | Actual coverage, state provenance and address bindings require validation. |
| Capacity | Hold an ambiguous charge, refund another, then present the same receipt under later admissions. | A safe vector total alone cannot establish alignment or progress. |
| Issue | Delay one rank through authorization and race cancellation with commit. | Local decision uniqueness cannot establish exactly-once client delivery after a crash. |
| Speculation | Set proposal mass to zero on a valid target token or change the effective filtering law. | Exact finite outcomes at a fixed prefix leave floating-point sampling, trees and generator use open. |

Use an isolated scratch copy for mutations. First reproduce the untouched result. Change one assumption, predicate or transition and explain the expected rejection. Distinguish an intended counterexample or rejected promotion from a failed parse, unrelated tactic failure, missing file or compiler startup failure. Preserve the original checker and trusted revision.

## Check the evidence boundary

Run `python3 tools/verify/check.py` from the root with the [pinned environment](../../../formal/README.md). Read the checker's output and compare the admitted declarations, types and transitive axioms with the reviewed source. Inspect changes to the checker, dependency pins, baseline files and CI invocation independently. A passing change that also rewrites its own acceptance criteria requires external review. Reject unfinished proofs, unapproved axioms, unchecked shortcuts and unexplained trust changes.

- `PROVEN` requires replay of the exact reviewed theorem, explicit assumptions and the approved trust boundary. Follow helper definitions and imported proofs.
- `MODEL_CHECKED` requires complete exploration of the stated finite domain and reproducible bounds. `TESTED` needs the actual code, build and observed result for the specified inputs.
- `MEASURED` needs raw data, hardware, software, workload, denominator, failures, measurement procedure and analysis. `SOURCED` needs a primary locator and a matching revision and scope.
- Keep a conjecture `HYPOTHESIS` and a missing fact `UNKNOWN`. A source citation, finite test or throughput observation cannot confer mathematical proof.

For each finding report the claim ID, file and declaration, exact gap, a discriminating case, affected decisions and smallest correction. Record acceptance only for the reviewed scope. When a premise or downstream mapping changes, reopen the affected claims before reusing the result. A C++ optimization, CUDA path or HIP path needs its own conformance evidence.
