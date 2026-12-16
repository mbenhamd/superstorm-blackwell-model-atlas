[Design](../specifications/release.md) · [Change process](../rfc/0001-verification.md) · [Evidence](../evidence/README.md)

# ADR 0001 · Lean for mathematical claims in the runtime design

**Decision for design v0.8, 15 December 2026.** Adopt Lean 4 for mathematical safety and exact finite probability statements. Keep the toolchain outside the serving build. Pair each statement with an independent review of its meaning, a distinguishing counterexample, and the still-open implementation obligations. Hosted enforcement and production readiness require separate acceptance.

## Why this scope

Enumerating every order of four events is useful when a specific completion is forgotten. It cannot cover arbitrary fan-out or unlimited sequences of slot recycling. Induction over legal traces can address both. Conversely a theorem over natural numbers cannot establish the behavior of a fixed-width add, a completion callback or the sampling law of a fused device kernel. Retain the C++ fixtures, differential tests, conformance traces, source reviews and device experiments.

| Alternative | What it can resolve | When to use it |
| --- | --- | --- |
| Bounded exploration or a state model checker | Minimal races, finite counterexamples and deliberately incomplete policies | Keep as an independent control. Consider a temporal model for recovery or fairness. |
| Lean with the shipped standard library | Parametric invariants and exact count identities | Default for the first five P0 proof groups and the composition check. |
| Add a pinned mathematical library | Continuous probability and numerical inequalities beyond current count arguments | Reconsider when an accepted statement needs it. Compare dependencies, replay cost and the alternative proof. |
| Validate C++ directly or translate a verified algorithm | Connect implementation steps to abstract transitions | Revisit once an owner loop exists. Require preservation of failure, cancellation, ordering and checked arithmetic. |

**SRC-01 · SOURCED.** Replay and transitive axiom collection have distinct responsibilities. The [pinned source record](../evidence/sources/lean.md) explains the exclusions. Manual review must still look for a circular predicate or a missing real-world transition.

## What this decision cannot settle

- **PERF-01 · HYPOTHESIS.** A C++23 control path might reduce exposed host delay. Run the [matched experiment](../bench/architecture-duel.md) with the same model, workload, device kernels, semantics and setup. Reverse the performance rationale if savings disappear under overlap or quality gates fail.
- **PERF-02 · UNKNOWN.** No result here establishes the 19 ms objective on either device. Confirm the percentile, clock boundaries, request population, denominator and service class before using the [measurement rules](../evidence/benchmarks/README.md).
- **REF-01 · UNKNOWN.** The [physical association](../specifications/release.md) of charges with all actual ranges remains open. Any provider that can issue an unregistered use invalidates the mapping.

## Reversal and stop conditions

Freeze affected claims if the kernel, source pin, replay filter or dependency policy changes unexpectedly. Restore the last reviewed model or demote the affected claim until rechecked. If the next joint proof succeeds only by excluding a legal cancellation or by assuming the desired result, revise the model before accepting it. If the principal remaining failures are weak-memory or device-ordering failures, move that obligation to an appropriate implementation-level checker and retain Lean for the verified abstract contract.

## Application in the 0.9.1 proposal

A [deployment screen](../specifications/service-capacity.md) illustrates the boundary. An exact integer comparison can constrain the observations supplied to it. Missing attempts, real phase health, transport behavior and rate provenance are separate facts. Leave LOAD-01 a hypothesis and BENCH-01 unresolved. The [client API decision](0002-public-api.md) likewise requires installation evidence. A review lock records file identities and classifications. It cannot authorize a model alias or a rollout generation.
