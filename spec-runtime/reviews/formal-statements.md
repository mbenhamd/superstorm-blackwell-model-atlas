[Home](../README.md) · [Design index](../INDEX.md) · [Last use](../runtime/lib/state/last-use.md) · [Issue protocol](../runtime/lib/replica/issue-protocol.md)

# Independent review of the formal statements

**Finding.** The eight groups of theorems support the specific claims below. The memory, scheduler, issue and joint-release invariants cover arbitrary finite traces. In the standalone one-range models (`BRG-01`), the scheduler can legally return a charge in its own model while a reader is still armed in another, and equal generation numbers cannot distinguish two ranges A and B. `BRG-02` ([JointRelease.lean](../formal/SpecRuntime/Lifecycle/JointRelease.lean)) closes that mathematical composition gap inside a single closed multi-range, multi-rank transition system with frozen nonempty owner records and per-charge issue logs; physical C++/CUDA/HIP refinement (`REF-01`) remains open.

This is an independent AI review of the statements and proof terms. The first five groups and `BRG-01` were reviewed against the design at `13d509fd5f55157857589aa7be8fdf7c8978b8d5`; `DEC-03`, `DEC-04`, `POL-01` (`Adaptive.lean`), `BRG-02` (`JointRelease.lean`), and `NUM-01`, `MOE-01`, `CTC-01` (`Numerics/*.lean`) were subsequently reviewed independently against the snapshot hashes listed at the end. The criteria in the next table were set before reading the proof terms. The reviewer proposed the independent-ledger counterexample, then reviewed the author's release theorems and tested each round's adversarial counterexamples. This review covers the mathematical statements. It gives no approval of the toolchain or of a production release.

## Review criteria and results

| Claim and model | What the proof had to establish | Distinguishing case and disposition |
| --- | --- | --- |
| MEM-01, MEM-02 · [Retirement](../formal/SpecRuntime/Memory/Retirement.lean) | For all reachable states, pending debt covers each armed or active lease. Reuse excludes both. Closing the generation forbids fresh grants across future reuse. | Register, grant, close, then start. A previously armed reader may start during drain. After reuse an old receipt must fail. `forgotten_reader`, `recycle_witness` and `arm_many` exercise this for one reader and arbitrary finite fan-out. Pass for one physical range. |
| KV-01, KV-02 · [Prefix](../formal/SpecRuntime/KVCache/Prefix.lean) | Choose the deepest jointly valid history under the cap, even with holes. Keep fixed-stride child bytes private and within bounds. | One pass suggests 8 while the common depth is 4. Lane 4 at stride 4 aliases the next child's lane 0. `hole` and `lane_overrun` distinguish both failures. Pass for the declared input records and arena. |
| CAP-01, CAP-02 · [Capacity](../formal/SpecRuntime/Scheduler/Capacity.lean) | Conserve free plus actual held claims per coordinate, retain ambiguous liabilities, consume each key once across later grants. | A pooled check approves 112 per rank against 156 and 80. `pooledCounterexample` rejects it. `drainTrace` reaches a refund, second grant and fault. Pass for one epoch under validated receipts. |
| ISS-01, LIFE-01 · [Issue](../formal/SpecRuntime/Distributed/Issue.lean) | Require all preparations before permission and all results before success. Exclude post-grant clean rollback. Keep at most one public winner across continuations. | `grantOnly` blocks rollback even before any ticket arrives. `race` reverses commit and cancel. `delayedAfterCancel` still receives a result. Pass for one attempt and one surviving decision owner. |
| DEC-01, DEC-02 · [Correction](../formal/SpecRuntime/Speculation/Correction.lean) | Derive the entire one-step output distribution from proposal, acceptance and residual counts. Handle zero rejection without dividing by zero. | `rejectingWitness` returns 15, 9 and 6 of 30 outcomes. `identicalWitness` and `disjointWitness` check both extremes. `biasedRedraw` turns equal target masses into three copies versus one. Pass for the stated finite experiment. |
| DEC-03, DEC-04, POL-01 · [Adaptive](../formal/SpecRuntime/Speculation/Adaptive.lean) | Preserve exact target frequencies under pre-draw (`F_{t-1}`) switching between speculation, `K=0` and alternative draft sources; enforce checked batch-level ragged acceptance (`cap` + `draft` + row isolation + full-envelope arena injectivity); establish strict weak ordering on positive-duration complete-step plans. | `tokenFilteredBias` exposes post-draw bias on binary (`3/4 ≠ 1/2`) and rejecting weights (exercising kept-rejection residuals). `raggedWitness` and `batchMaxCorruption` separate per-row checked transitions from batch-max corruption and `cap` overruns. `zeroStepPoisonsArgmax`, `nfpGreedyTrap` and `adsdZeroDominates` witness zero-step poisoning, non-unimodal global `K=3` optimality and ADSD `K=0` dominance. Pass for the reviewed mathematical scope after resolving seven round-1 findings. |
| BRG-02 · [JointRelease](../formal/SpecRuntime/Lifecycle/JointRelease.lean) | Enforce no-bypass joint refund over frozen nonempty multi-range, multi-rank `OwnerRecord`s, derived `Memory.Step .retire` logging, per-charge issue-log isolation, interrupted-submission guards, conservation and no second refund. | `swappedSameGenRefused` and `missingRankRefused` (with full `.finalUse` tickets routed) isolate physical `AllocationId` and all-ranks retirement as sole blockers; `interruptedCleanAbortRefused` witnesses pre-interrupt `.cleanAbort` enablement and post-interrupt refusal; `jointReleaseWitness` runs two distinct plans concurrently without crosstalk. Pass after resolving two round-1 findings (`B1`, `B2`). |
| NUM-01, MOE-01, CTC-01 · [Quantization](../formal/SpecRuntime/Numerics/Quantization.lean), [MoeRouting](../formal/SpecRuntime/Numerics/MoeRouting.lean), [CtcFold](../formal/SpecRuntime/Numerics/CtcFold.lean) | Bound unsaturated integer-grid nearest rounding by half local spacing times scale separately from scale-storage error; prove MoE global slot injectivity, capacity, 5-way conservation, `MatchesReq` fidelity and saturation justification; prove streaming greedy CTC equals declarative collapse across arbitrary chunks with carried raw blank state. | `saturationCounterexample` violates local half-spacing beyond MXFP4 top level (`24 > 16`); `independentRankCollision` collides two ranks on `(0, 1)` despite free expert-1 slots; `emittedStateConflation` passes contiguous `[[A, blank, A]]` yet diverges on `[[A, blank], [A]]`. Pass after resolving round-1 findings (`M1`, `C1`). |

## Where the proofs stop

### MEM · Registration, closure and delayed start

[Retirement specification](../specifications/retirement.md) · [Physical handoff](../runtime/lib/flow/handoff.md)

`Step.retire` checks closure and current debt. The predicate `Outstanding` reads a separate history of actual permission and use. Induction in `covered` gives pending debt, current generation and a non-reusable mode for every reserved, armed, reading or finished ticket. This is stronger than equating a reader with a ledger entry. `grant_precharged` checks the state before permission and `start_precharged` does so before actual use. `grant_registered` exhibits a path through registration to the same predecessor. Its existential statement provides no ordered audit log of a supplied run.

A lease ID must distinguish repeated reads by one consumer. A physical completion reported too early, an unregistered copy or a replay binding outside the model invalidates the mapping. A missing completion can strand a ticket forever. Require each provider to demonstrate the last access for every alias, ordered observation by the owner and protection against counter wrap. Keep a delayed launch after closure in the conformance suite. Reject any proposal that deletes that transition to make the theorem easier.

### KV · Complete obligations and physical bytes

[Prefix specification](../specifications/prefix.md) · [Restart sets](../runtime/lib/state/restart-sets.md) · [Mapping](../runtime/lib/state/mapping.md)

The generic intersection of an empty list would certify the cap. The reviewed `Query` requires a first need. Even then an omitted second rank remains invisible. `coverage_correct` links exact record lookup to a separate relational predicate over all *listed* needs. `pass_bounds` justifies descent and `descend_exact` supplies enough fuel through the cap. Require the plan owner to generate the full need set, validate readiness and pin each generation at issue. A missing depth-zero record is a miss.

`tail_partition` assumes the entire child arena fits and proves injectivity for natural byte offsets. Machine arithmetic, physical aliasing, scale-group overreads, writable copy-on-write handoff and concurrent eviction remain open. Charge the allocation including padding and exercise late invalidation before relying on a successful lookup.

### CAP · A legal debit can still strand a request

[Capacity specification](../specifications/capacity.md) · [Feasibility](../runtime/lib/state/feasibility.md)

`charged` sums outstanding entries independently of `free`. `noSecondRefund` covers a second reason and intervening admissions, including zero-value claims that conservation alone cannot detect. `quarantine` prevents new grants through a fault and drain. The implementation must account for complete costs and reserve a way to make progress. With capacity (2, 2), holdings (1, 0) and (0, 1) conserve the budget. Neither holder can finish if they next need (0, 2) and (2, 0) respectively. Keep the progress check separate.

### ISS and LIFE · Authority and receiver behavior

[Issue specification](../specifications/issue.md) · [Parent lifecycle](../runtime/lib/flow/parent.md)

The nonempty rank type avoids vacuous success. `issueSafety` uses a result-to-ticket-to-grant chain. `terminalSafety` counts actual accepted outcomes, so overwriting a mutable status cannot conceal double publication. `staleKeysExcluded` specifies each mismatched field independently of the filter. Requiring all ranks to acknowledge clean abort assumes prepare was sent to all ranks.

A contradictory zero-work reply after a result is ignored by replay. A production receiver must detect that conflict, fail according to policy and keep the leases. Sender authenticity, routing of owner-local actions, bounded queues, retries, multi-child completion, crash recovery and exactly-once network delivery remain open. Suppression of publication is independent of physical drain.

### DEC · Uniformity and the actual proposal law

[Correction specification](../specifications/correction.md) · [Decode contract](../runtime/lib/replica/decode-contract.md)

For equal total counts, `ticketLaw` derives equality of the rejected and replacement counts. `exactDistribution` requires a positive total and proves a positive denominator. With residual count R, each accepted ticket contributes max(1, R) copies of its own token. Each rejected ticket contributes the entire replacement list. This yields the intended probabilities under uniform draws over positions, including repeated positions. Verify the sampler uses the effective proposal after constraints and the intended conditional replacement law. Floating-point normalization, random-number consumption during retries and adaptive multi-step stopping require fresh evidence.

### DEC-03, DEC-04 and POL-01 · Adaptive gating, ragged batching and complete-step payoff

[Adaptive specification](../specifications/adaptive-speculation.md) · [Joint step policy](../runtime/lib/policy/joint-step.md) · [Verification frontier](../research/frontier/verification.md)

Round-1 independent AI review challenged `Adaptive.lean` before promotion and identified seven concrete defects: tautological single-row isolation without a batch-level step, missing `cap` checking and `< m * cap` / full-envelope bounds in `DEC-04`, non-weak ordering at `step = 0` poisoning `argmax` in `POL-01`, an unexercised rejection branch in `filteredOutcomes`, unused `nfpNormal`, redundant `sameTotal` in `hybridSourceExact`, and closed-interval wording. A subsequent precision audit eliminated seventh-decimal `10^6` truncation on `adsd_collapse` `K=7` (`1.2333333`) by rescaling `StepPlan.tau` to exact `10^7` (verified via `k6.tau < k7.tau` in `adsdZeroDominates`) and removed the unused `_ha : 0 < a.step` premise from `beats_of_faster`. All fixes were independently re-verified at snapshot `ee7f214a2825764d` on isolated copies with Lean 4.24.0 (`-DwarningAsError=true -Dlinter.unusedVariables=true`, `#check`, `#print axioms`, `Replay.lean`, programmatic `Decimal` parity with `speculation-tradeoffs.csv`, and independent mutation witnesses).

Residual runtime gaps remain explicit: `DEC-03` does not prove that host/device telemetry cannot leak current-step sampled tokens into the gate, nor does it cover multi-step tree coupling, floating-point normalization, cross-denominator mixtures (`N1 ≠ N2`) or PRNG replay; `DEC-04` models a flat per-row stride rather than paged KV block tables, cross-step continuation (`base + 2 + draft ≤ cap` before materializing `nextInputPos`), hybrid GDN/convolution rollback, EOS/grammar truncation or composition with `Retirement`/`Release`; `POL-01` does not calibrate B300/MI355X step durations or survival curves (`PERF-02`) or verify C++ 128-bit arithmetic refinement (`REF-01`).

### BRG-02 and P1 Numerics · Joint owner-bound refund, quantization, MoE routing and greedy CTC

[Release specification](../specifications/release.md) · [Numerics specification](../specifications/numerics.md) · [Queue notes](../formal/SpecRuntime/Numerics/README.md)

Round-1 independent AI review challenged `JointRelease.lean`, `Quantization.lean`, `MoeRouting.lean` and `CtcFold.lean` before promotion and caught four blocking defects: unisolated negative controls leaving `issueLog = []` in `JointRelease.lean` (`B1`), an unscoped flat `issueLog` permitting cross-plan `.grant` and `.beginAbort` crosstalk across concurrent charges (`B2`), missing per-index request-to-disposition fidelity (`MatchesReq`) and single-expert witness bias in `MoeRouting.lean` (`M1`), and universal `ctcFold_append`/`ctcFold_flatten` theorems blind to `ctcStep` semantics plus a single-pass-broken counterexample in `CtcFold.lean` (`C1`). All four defects—plus signed negative MXFP4 bracket hardening in `Quantization.lean` and renaming constructor `admit` to `enroll` in `JointRelease.lean` to avoid colliding with Lean's `admit` keyword in `check.py`—were resolved and re-verified in Round 2 at the snapshots below (`df75d48b5f6ae720`, `5f0dc81147b8693a`, `36844c252069a196`, `68844932f6e69fb8`) with Lean 4.24.0 (`-DwarningAsError=true -Dlinter.unusedVariables=true`, `#check`, `#print axioms`, `Replay.lean` over all 12 `.olean`s, and adversarial attack re-checks defeating every Round-1 exploit).

Residual gaps remain explicit: in `BRG-02`, `AllocationId.byteStart`/`byteLen` are structural identity tags (physical byte-interval non-overlap, C++/CUDA/HIP refinement, crash recovery across coordinator death, authenticated message origin and device last-use ordering keep `REF-01` at `UNKNOWN`); `NUM-01` models exact integer brackets rather than binary FP8/E8M0/MXFP4 formats, tie-to-even rounding, subnormals or GEMM accumulation; `MOE-01` models serialized global assignment rather than all-to-all collective order or load skew; `CTC-01` models deterministic greedy frame collapsing rather than encoder drift, overlap trimming or beam decoding.

## BRG-01 · How two correct local proofs can fail to compose

[Release theorem and witnesses](../formal/SpecRuntime/Lifecycle/Release.lean) · [Reservation owner](../runtime/lib/state/reservation.md)

1. **Independent ledgers.** Register and arm one memory ticket. Separately, debit one unit and refund it with a clean-abort label. `independentLedgers` exhibits both reachable projections. The scheduler has its full budget back and the memory ticket can still start. Treating them as the same resource would be unsound.
2. **Conditional repair.** `refund_safe` requires a checked `Release` for one rank and one range. The routes use a clean marker or a launch ticket plus a separate memory retirement. It derives the grant distinction, absence of outstanding readers on that range, exclusion of future grants and starts for the retired generation, conservation and no second refund. `releaseWitness` reaches both routes. Isolation is excluded. The model requires slot and storage generations to coincide.
3. **Residual substitution.** Two different ranges A and B can both have generation zero. Use the first witness for A, then register and arm B. The proof for A coexists with a legal start on B. The theorem says nothing about whether charge zero really owned A or B. Equal generation numbers alone cannot justify release.

The following independent test checks the third case. From `formal/` after `lake build`, pipe the source and the extra example together so its private fixture names are in scope. It leaves the source untouched.

```sh
(cat SpecRuntime/Lifecycle/Release.lean; cat <<'END'
namespace SpecRuntime.Lifecycle
example :
    ∃ (m t b : Memory.State Unit), Release plan 0 issued ⟨key, 0⟩ unitCap
      obligation (Scheduler.credit obligation 0 unitCap) .finalUse m t ∧
      Memory.Reachable b ∧ b.generation = m.generation ∧
      Memory.Outstanding b reader ∧
      ∃ next, Memory.Step b (.start reader) next := by
  obtain ⟨m, t, released⟩ := releaseWitness.1
  let b₁ := Memory.record Memory.initial reader .reserved true
  let b₂ := Memory.mark b₁ reader .armed
  have reg : Memory.Reachable b₁ := .next .refl (.register reader rfl rfl rfl)
  have grant : Memory.Reachable b₂ := .next reg (.grant reader rfl rfl rfl)
  exact ⟨m,t,b₂,released,grant,released.generation,Or.inl rfl,_,.start reader rfl⟩
end SpecRuntime.Lifecycle
END
) | lake env lean -DwarningAsError=true --stdin
```

**Decision.** Keep full composition open. Require an authenticated owner record connecting epoch, issue, rank, charge, physical allocation and every range generation. Test a swapped same-generation range and a refund missing one of two ranges. Both must fail. Require a single serialized refund path that consumes all associated obligations, or a separately justified isolation path. A proof about that path must exclude bypasses across all joint transitions.

## Independent negative tests and reproduction

With the [pinned Lean version](../formal/lean-toolchain), the reviewer ran `lean -DwarningAsError=true --stdin` over each source and inspected elaborated types with `#check`. Across 91 named, non-private theorems (58 across the original six modules, 14 in `Adaptive.lean`, 6 in `JointRelease.lean`, 4 in `Quantization.lean`, 3 in `MoeRouting.lean` and 6 in `CtcFold.lean`), including helper facts and controls, `#print axioms` reported only `propext`, `Quot.sound` and `Classical.choice` in aggregate. The source checks include the release, adaptive, joint-release and P1 numerics files with compiled imports. This records elaboration and dependency inspection only. The project verifier owns the separate replay and evidence checks.

These 24 review challenges (6 on the original modules, 9 on `Adaptive.lean` and 9 on `JointRelease`/`Numerics`) are separate from the [automated mutation suite](../tools/verify/mutations.py). Each changed one definition or fixture in memory. All 24 broke an existing proof. Because a failed tactic alone is inconclusive, the reviewer separately isolated the affected definitions and checked the stated counterexample as a Lean `example`. All 24 counterexamples elaborated.

| File and first affected proof | Deliberate change | Witness against the altered definition |
| --- | --- | --- |
| Retirement · `covered` | Register with pending false | One unit-typed reader reaches reusable and armed through register, grant, close, retire. |
| Prefix · `coverage_correct` | Map only `[q.first]` in `masks` | For the two-rank `Controls.q` with only `row a`, descent from 2 with fuel 3 returns 2, while `Eligible` fails. |
| Capacity · `conservation` | Keep free unchanged at debit | A unit grant against one unit yields free plus charged equal to two. |
| Issue · `updateAudit` | Test only rank zero at grant | Two ranks with only preparation zero allow a grant despite the missing second preparation. |
| Issue · `staleKeysExcluded` | Check epoch, issue and digest but omit slot generation in `matchesPlan` | Rank zero's expected slot generation is 2. A prepare reply bearing 3 enters the accepted ledger even though it cannot advance the correct grant. |
| Correction · `localCounts` | Use target multiplicity `p - 0*q` in `residual` | Rows (1, 2) and (1, 0) violate the cross-multiplied frequency equality for token zero. |
| Adaptive · `historyGatedExact` | Shift fallback indices `targetTickets w 0` to `targetTickets w 1` in `gatedOutcomes` | On `[(2,1),(1,2),(1,1)]` with weights `(2,1)`, length stays `12` while token `0` occurs `4` times (`4 * 4 ≠ 2 * 12`) and phantom token `3` appears once. |
| Adaptive · `hybridSourceExact` | Drop cross-branch residual scales in `hybridOutcomes` | On `w1 = [(3,1),(1,3),(1,1)]` (`scale = 2`) and `w2 = [(3,3),(1,0),(1,2),(0,0)]` (`scale = 1`) with weights `(1,1)`, length drops to `15 ≠ 20`, skewing branch 1 from 50% to 66.7%. |
| Adaptive · `tokenFilteredBias` | Replace kept-rejection branch `else repeatList n rs` with `else []` in `filteredOutcomes` | On `[(2,1),(1,2),(1,1)]` with `dropTok = 0`, `bad0.length` collapses from `16` to `12` and token `0` count drops from `6` to `2`. |
| Adaptive · `raggedStepSafe` | Remove `row.base + 1 + row.draft ≤ cap` from `checkedAdvanceRow` | At `cap = 128`, row `⟨125, 3⟩` with `accepted = 0` is admitted despite `129 > 128`, aliasing row `1` slot `0`. |
| Adaptive · `raggedStepSafe` | Couple row `r` in `stepBatch` to peer row `0` via `max (acc r) (acc 0)` | On two `⟨100, 3⟩` rows with `acc 1 = 0`, raising peer `acc 0` from `0` to `2` shifts row `1` materialized length from `101` to `103`. |
| Adaptive · `raggedArenaDisjoint` | Shrink stride `rowIdx * cap + pos` to `rowIdx * (cap - 1) + pos` in `flatSlot` | At `cap = 4` with two admitted `⟨2, 1⟩` rows (`acc = 1`), valid envelope slots `(0, 3)` and `(1, 0)` collide at slot `3`. |
| Adaptive · `beats_order` | Weaken strict `>` to `≥` in `beats` | Reflexivity and symmetry both hold (`beats ⟨1,1⟩ ⟨2,2⟩ ∧ beats ⟨2,2⟩ ⟨1,1⟩`). |
| Adaptive · `beats_of_faster` | Replace cross-multiplication with integer division `a.tau / a.step > b.tau / b.step` | `beats_order` still holds, yet `a = ⟨1, 2⟩` and `b = ⟨1, 3⟩` satisfy all faster-plan premises while `¬ (1 / 2 > 1 / 3)`. |
| Adaptive · `adsdZeroDominates` | Truncate `nfpCollapse` `K=7` from `12333333` to `12333330` (`10^6` truncation) | `K=0` still beats every tail row, yet `k6.tau = k7.tau` falsifies `k6.tau < k7.tau`. |
| JointRelease · `jointInv_step` | Log `(a, gen)` into `retiredLog` on `.close` as well as `.retire` | Armed reader `⟨0, ()⟩` reaches `(a, 0) ∈ s.retiredLog ∧ Memory.Outstanding (s.mem a) k`. |
| JointRelease · `jointInv_step` | Drop `nonempty : rec.obligations ≠ []` in `enroll` | Charge `0` with empty `obligations = []` legally refunds with empty `issueLog` and `retiredLog`. |
| Quantization · `nearestErrorBound` | Always return `lo` in `blockNearest` (`then lo else lo`) | `x = 47` in `4 * [8, 12]` gives `q = 8` and `2 * \|47 - 32\| = 30 > 16`. |
| Quantization · `scaleStorageErrorBound` | Drop factor `2` on the scale-storage error term | `s = 4, s' = 5, x = 41, q = 12` yields `2 * \|41 - 60\| = 38 > 16 + 12 = 28`. |
| MoeRouting · `assignOne_spec` | Off-by-one primary check `occ e ≤ cap e` | `assignBatch (fun _ => 0) [.route 0 0 0 none]` emits `[.accepted 0 0]` at `cap = 0`. |
| MoeRouting · `assignOne_spec` | Off-by-one fallback check `occ alt ≤ cap alt` | `assignBatch (fun _ => 0) [.route 0 0 0 (some 1)]` emits `[.rerouted 1 0]` at `cap = 0`. |
| MoeRouting · `assignOne_spec` | Omit `incOcc` on the `.rerouted` branch | `.route 0 0 0 (some 1)` and `.route 1 0 1 none` alias `(1, 0)`: `[.rerouted 1 0, .accepted 1 0]`. |
| CtcFold · `ctcFold_flatten` | Reset `prevRaw` to `none` between chunks in `ctcFoldChunks` | `[[some 1], [some 1]]` emits `[1, 1]` vs. contiguous `[1]`. |
| CtcFold · `ctcFold_append` | Reverse emission order `(r2.1 ++ r1.1, r2.2)` in `ctcFold` | `[some 1, some 2]` emits `[2, 1]` vs. chunked `[1, 2]`. |

The [finite event-order script](../.agents/skills/sr-cpp-async-retirement/scripts/check_orders.py) also reproduced 12 early returns in 24 orders waiting for XG, zero in 24 waiting for XGDP, 24 in 120 after adding H but still waiting for XGDP, and zero in 120 including H. `python3 tests/check_memory.py` and `python3 tests/check_speculation_policy.py` passed for the host C++23 fixtures (including ASan/UBSan and TSan concurrent serialized-owner checks). Neither check establishes a refinement from the formal models to C++23, CUDA or HIP.

### Reviewed source snapshot

These SHA-256 prefixes identify the working copies reviewed above the base revision. Recheck changes to a theorem, its hypotheses, observables, dependencies or owner contract before carrying this assessment forward.

| Source | SHA-256 prefix |
| --- | --- |
| `Distributed/Issue.lean` | `8dfd8172567a05fd` |
| `KVCache/Prefix.lean` | `ca6451c539781fd1` |
| `Lifecycle/JointRelease.lean` | `df75d48b5f6ae720` |
| `Lifecycle/Release.lean` | `51ab52efb9df5d9a` |
| `Memory/Retirement.lean` | `5b4bfb9160617670` |
| `Numerics/CtcFold.lean` | `68844932f6e69fb8` |
| `Numerics/MoeRouting.lean` | `36844c252069a196` |
| `Numerics/Quantization.lean` | `5f0dc81147b8693a` |
| `Scheduler/Capacity.lean` | `cceaa0f65af5015e` |
| `Speculation/Adaptive.lean` | `ee7f214a2825764d` |
| `Speculation/Correction.lean` | `8f98e65df511bebb` |

## Additional statement review for 0.9.6

The [KV-03 review](retention.md) considers one frozen directory, a finite menu and a known queue. The original eight groups retain their earlier scope. Independent AI review accepted the [mathematical statement](../specifications/retention.md) at the following source fingerprint. Human approval of a hosted revision remains separate.

| Additional module | SHA-256 prefix |
| --- | --- |
| `KVCache/Retention.lean` | `e4beeb65f7bbee36` |
