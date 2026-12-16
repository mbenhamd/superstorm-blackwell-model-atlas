[Scope map](README.md) · [Claims](../evidence/claims.yaml) · [Quantization](../formal/SpecRuntime/Numerics/Quantization.lean) · [MoE routing](../formal/SpecRuntime/Numerics/MoeRouting.lean) · [Greedy CTC](../formal/SpecRuntime/Numerics/CtcFold.lean) · [Queue notes](../formal/SpecRuntime/Numerics/README.md)

# Block quantization, MoE slot placement and greedy CTC folding

**Scope.** Formalize the three P1 mathematical obligations queued in [SpecRuntime/Numerics](../formal/SpecRuntime/Numerics/README.md): unsaturated block quantization rounding separated from scale-storage error (`NUM-01`), global MoE expert-slot injectivity and five-way disposition conservation (`MOE-01`), and chunk-invariant greedy CTC folding with carried raw blank state (`CTC-01`). None of these proofs certifies a specific kernel, weight export or device qualification.

## The three P1 proof obligations

| Claim | Lean declarations | Exact statement in words |
| --- | --- | --- |
| NUM-01 | `SpecRuntime.Numerics.Quantization.nearestErrorBound`, `scaleStorageErrorBound`, `mxfp4NonUniformWitness`, `saturationCounterexample` | On an exact integer grid, nearest rounding inside an unsaturated bracket `[s * lo, s * hi]` (`lo ≤ hi`) picks `lo` or `hi` with `2 * |x - s * q| ≤ s * (hi - lo)` (half the local adjacent-level spacing times exact scale). Reconstructing with a stored scale `s'` adds at most `|s' - s| * |q|` (`2 * |x - s' * q| ≤ s * (hi - lo) + 2 * |s' - s| * |q|`). Saturating beyond the largest finite MXFP4 level violates the local half-spacing bound (`24 > 16`). |
| MOE-01 | `SpecRuntime.Numerics.MoeRouting.globalPlacementSafe`, `moeRoutingWitness`, `independentRankCollision` | Global sequential expert-slot assignment preserves input length, conserves all five dispositions (`accepted + dropped + padded + replayed + rerouted = reqs.length`), enforces per-index request fidelity (`MatchesReq`) and saturation justification (no spurious reroutes or drops while capacity remains), keeps every allocated slot (accepted or rerouted) strictly below `cap e`, assigns pairwise-distinct slots per expert, and bounds per-expert occupancy by `cap e`. Two ranks independently reading the same occupancy collide on the last slot of expert `0` (`3 > 2`) despite explicit spare capacity on expert `1` (`preOcc 1 = 0, cap 1 = 2`). |
| CTC-01 | `SpecRuntime.Numerics.CtcFold.ctcFold_eq_collapse`, `ctcFold_append`, `ctcFold_flatten`, `ctcFoldChunks_eq_collapse`, `ctcWitness`, `emittedStateConflation` | Carrying the previous raw frame label (including `none` for CTC blank) makes streaming greedy CTC folding universally equal declarative greedy CTC collapse (`collapseRuns` followed by dropping blanks) across single passes, binary splits (`xs ++ ys`) and arbitrary finite chunk lists (`chunks.flatten`). Carrying only the last emitted non-blank label across chunk boundaries passes on single-chunk `[[A, blank, A]]` (`[1, 1]`) yet conflates `[A]` and `[A, blank]` into the same state, emitting `[1]` instead of `[1, 1]` on `[[A, blank], [A]]`. |

## Controls and distinguishing counterexamples

| Lean witness | What it distinguishes |
| --- | --- |
| `mxfp4NonUniformWitness`, `saturationCounterexample` | Exercises MXFP4 E2M1 non-uniform adjacent spacings (`1, 2, 4`) across positive and signed negative brackets with both `s' > s` (`38 ≤ 40`) and `s' < s` (`10 ≤ 40`), then saturates past the largest finite level (`x = 60 > 48`) so `2 * |60 - 48| = 24 > 16`. |
| `moeRoutingWitness`, `independentRankCollision` | Exercises all five dispositions across two ranks and two experts—including both primary acceptance `(1, 0)` and rerouted placement `(1, 1)` on the same expert `1` plus replay on expert `1`—then shows rank-local allocation colliding on slot `1` of expert `0` even while expert `1` has two free slots. |
| `ctcWitness`, `emittedStateConflation` | Folds three chunks with repeated tokens, interior blanks and boundary transitions (`[1, 1, 2, 2]`), then shows a chunk-boundary-only `lastEmitted` carry bug passing on contiguous `[[A, blank, A]]` yet conflating `[A, A]` and `[A, blank, A]` across a chunk split. |

## Gap to a production runtime

`NUM-01` models exact integer grids rather than IEEE-754/FP8/E8M0/MXFP4 binary formats, subnormals, tie-to-even rounding, saturation clamps, group packing or multi-term GEMM accumulation across B300 and MI355X. `MOE-01` models serialized global slot assignment; collective all-to-all ordering, tie-breaking rules, physical token-buffer offsets, load imbalance and dropped-token quality remain external obligations ([expert shapes](../runtime/providers/expert-shapes.md)). `CTC-01` models deterministic greedy frame collapsing over identical ordered frames; encoder drift, chunk overlap trimming, timestamps, beam search and autoregressive OCR lie outside this statement ([speech contract](../runtime/tasks/speech/README.md), [OCR contract](../runtime/tasks/ocr/README.md)).

**Reversal conditions.** Reject a quantization path if values saturate silently or scale-storage rounding exceeds the tensor's tolerance (`NUM-01`), reject an expert dispatcher if independent ranks can alias an expert slot or lose disposition accounting (`MOE-01`), and reject a streaming CTC decoder if chunk boundary state drops blank frames or diverges from contiguous folding (`CTC-01`).
