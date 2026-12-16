[Design](../README.md) · [Claims](../evidence/claims.yaml) · [Lean model](../formal/SpecRuntime/Speculation/Correction.lean) · [Sampling example](../runtime/lib/replica/speculation.md) · [Commit protocol](../runtime/lib/replica/decode-contract.md)

# Exact speculative correction at one fixed prefix

**Scope.** Verify the probability law of the next token after a single proposal. Fix the accepted prefix, token ID mapping, grammar, filtering and sampling profile. Row `i` of `Weights` contains natural counts `(pᵢ,qᵢ)` for the target and the actual proposal. Give both the same total N. The vocabulary and counts have no fixed bound. An absent row has two zero counts. Require N positive for sampling and reject empty, inconsistent or nonfinite metadata before this model applies.

## The two proof obligations

| Claim | Lean declaration | Exact statement in words |
| --- | --- | --- |
| DEC-01 | `SpecRuntime.Speculation.exactDistribution` | Given equal totals and N > 0, the experiment has N × S outcomes. Each token i occurs pᵢ × S times. Lean also proves the equivalent cross-multiplied frequency equality and positive outcome count. |
| DEC-02 | `SpecRuntime.Speculation.ticketLaw` | Given equal totals, the proposal list has N positions, qᵢ for token i with min(pᵢ,qᵢ) accepts. Replacement multiplicity is max(pᵢ − qᵢ, 0). Total rejects equal replacement length R. If R is zero, every proposal is accepted. |

A ticket is an equiprobable **position**, including duplicates. S is max(1, R). The [executable definition](../formal/SpecRuntime/Speculation/Correction.lean) builds proposals and replacements independently. The final count follows by induction on the list of proposal tickets.

1. With qᵢ positive, selecting a uniform proposal ticket and observing token i leaves min(pᵢ,qᵢ) acceptable positions among its qᵢ tickets. When qᵢ is zero, there is no such proposal. The token can still be emitted as a replacement.
2. Each accepted position emits its token S times in the product space. Every rejected position emits the complete list of R replacement tickets once. For R positive, the count for i is min(pᵢ,qᵢ) × R + R × max(pᵢ − qᵢ, 0). For R zero, the single ignored second position keeps the sample space nonempty. No replacement is drawn.
3. Interpreting this enumeration as a random sampler requires uniform proposal positions and an independent uniform replacement position on rejection. Equiprobability and use of the actual proposal law are obligations of the implementation. The model enumerates the experiment without generating random numbers.

## Controls that distinguish plausible algorithms

| Lean witness | Weights in token order | Expected result |
| --- | --- | --- |
| `rejectingWitness` | (5,2), (3,5), (2,3) | Three rejected proposals. All replacement tickets have ID 0. Output counts are 15, 9 and 6 out of 30. |
| `disjointWitness` | (1,0), (0,1) | Always propose ID 1, always reject it, always emit ID 0. |
| `identicalWitness` | (1,1), (1,1) | No rejected ticket, empty replacement list, outcomes 0 and 1. |
| `biasedRedraw` | (1,2), (1,0) | Correct replacement gives 0 and 1. Redrawing from the target on rejection gives 0, 0, 0, 1. The proof checks the unequal frequency. |

Run from the repository root with the [pinned compiler](../formal/lean-toolchain).

```sh
cd formal
lean -DwarningAsError=true SpecRuntime/Speculation/Correction.lean
```

The [independent rational check](../tools/verify/finite.py) computes the conditional probabilities directly using fractions. Run `python3 tools/verify/finite.py` from the repository root. Compare every ordered pair of count vectors for vocabulary sizes 1 through 4 and common total 1 through 5, including zero support. Check the target-redraw control and the zero-rejection branch separately. This bounded comparison exercises the mathematical law independently of the ticket encoding. It does not call a runtime sampler.

## Gap to a production sampler

The proof ends before a replica commits a token. It establishes no numerical error bound for floating-point logits, no equivalence between a sampler and the enumerator, and no law for trees, value-dependent draft widths, repeated attempts, bonus tokens or cancellation. A bias can arise even when both branches are individually correct, as the [adaptive-width counterexample](../research/frontier/verification.md) illustrates.

Keep ordinary target sampling available. Before enabling a speculative profile, bind the actual proposal after masks and filters, test count scaling and zero support, compare controlled draws against the witnesses, and replay rejection and rollback under the [batch invariance tests](../tests/conformance/batch-invariance.md) on both devices. A mismatched proposal, biased draw or state disagreement disqualifies that profile. A new approximation or selection rule needs its own statement and evidence.
