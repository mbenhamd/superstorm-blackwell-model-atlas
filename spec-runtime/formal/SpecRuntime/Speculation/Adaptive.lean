import SpecRuntime.Speculation.Correction

/-! Adaptive speculation guarantees beyond one fixed proposal:
    1. DEC-03: History-gated (F_{t-1}-measurable) switching between speculative
       correction and target-only decoding (or between two proposal sources over
       the same target) preserves exact target frequencies, whereas filtering on
       the current sampled token biases the output law.
    2. DEC-04: Checked batch-level ragged acceptance rejects over-range counts
       and arena-capacity overruns, preserves per-row materialized/committed
       bounds, isolates each row from peers and maps every valid verification
       slot injectively within [0, m * cap), whereas batch-max advancement
       corrupts shorter-accept rows.
    3. POL-01: Cross-multiplied complete-step throughput is a strict weak order
       on positive-duration plans (while zero-duration ⟨0,0⟩ breaks negative
       transitivity and poisons argmax), separates higher mean accepted length
       from higher throughput, and certifies global K=3 optimality on the
       non-unimodal NFP fixture and K=0 dominance under ADSD collapse.
-/

namespace SpecRuntime.Speculation.Adaptive

open SpecRuntime.Speculation

/-- Target-only equiprobable tickets: token i appears p_i times. -/
def targetTickets : Weights → Nat → List Nat
  | [], _ => []
  | (p, _) :: ws, i => List.replicate p i ++ targetTickets ws (i + 1)

private theorem targetTickets_length (w : Weights) (start : Nat) :
    (targetTickets w start).length = targetTotal w := by
  induction w generalizing start with
  | nil => simp [targetTickets, targetTotal]
  | cons row rest ih =>
    obtain ⟨p, _⟩ := row
    simp [targetTickets, targetTotal, ih (start + 1)]

private theorem targetTickets_count (w : Weights) (start i : Nat) :
    (targetTickets w start).count i =
      if i < start then 0 else (weightsAt w (i - start)).1 := by
  induction w generalizing start with
  | nil => simp [targetTickets, weightsAt]
  | cons row rest ih =>
    obtain ⟨p, _⟩ := row
    have tail := ih (start + 1)
    by_cases h : i < start
    · have h' : i < start + 1 := by omega
      have ne : start ≠ i := by omega
      simp [h'] at tail
      simp [targetTickets, List.count_replicate, h, ne, tail]
    · by_cases eq : start = i
      · subst i
        simp at tail
        simp [targetTickets, weightsAt, tail]
      · have ge : ¬ i < start + 1 := by omega
        have shift : i - start = i - (start + 1) + 1 := by omega
        simp [ge] at tail
        simp [targetTickets, List.count_replicate, h, eq, shift, weightsAt] at *
        exact tail

private theorem targetTotal_eq_of_weightsAt (w1 w2 : Weights)
    (same : ∀ i, (weightsAt w2 i).1 = (weightsAt w1 i).1) :
    targetTotal w2 = targetTotal w1 := by
  induction w1 generalizing w2 with
  | nil =>
    induction w2 with
    | nil => rfl
    | cons row rest ih =>
      have h0 : row.1 = 0 := by simpa [weightsAt] using same 0
      have htail : ∀ i, (weightsAt rest i).1 = (weightsAt [] i).1 := fun i => by
        simpa [weightsAt] using same (i + 1)
      have ht := ih htail
      simp only [targetTotal, List.map_cons, List.sum_cons, List.map_nil, List.sum_nil] at ht ⊢
      omega
  | cons r1 t1 ih =>
    cases w2 with
    | nil =>
      have h0 : 0 = r1.1 := by simpa [weightsAt] using same 0
      have htail : ∀ i, (weightsAt [] i).1 = (weightsAt t1 i).1 := fun i => by
        simpa [weightsAt] using same (i + 1)
      have ht := ih [] htail
      simp only [targetTotal, List.map_cons, List.sum_cons, List.map_nil, List.sum_nil] at ht ⊢
      omega
    | cons r2 t2 =>
      have h0 : r2.1 = r1.1 := by simpa [weightsAt] using same 0
      have htail : ∀ i, (weightsAt t2 i).1 = (weightsAt t1 i).1 := fun i => by
        simpa [weightsAt] using same (i + 1)
      have ht := ih t2 htail
      simp only [targetTotal, List.map_cons, List.sum_cons] at ht ⊢
      omega

/-- Repeat an outcome list k times so branches share a common denominator. -/
def repeatList : Nat → List Nat → List Nat
  | 0, _ => []
  | k + 1, xs => xs ++ repeatList k xs

private theorem repeatList_length (k : Nat) (xs : List Nat) :
    (repeatList k xs).length = k * xs.length := by
  induction k with
  | zero => simp [repeatList]
  | succ k ih =>
    simp [repeatList, ih, Nat.succ_mul, Nat.add_comm]

private theorem repeatList_count (k : Nat) (xs : List Nat) (i : Nat) :
    (repeatList k xs).count i = k * xs.count i := by
  induction k with
  | zero => simp [repeatList]
  | succ k ih =>
    simp [repeatList, ih, Nat.succ_mul, Nat.add_comm]

/-- History-gated mixture: strictly before drawing step t's proposal, the
    controller allocates specWeight units to exact speculative correction and
    targetWeight units to target-only decoding (K=0), scaled to common size. -/
def gatedOutcomes (w : Weights) (specWeight targetWeight : Nat) : List Nat :=
  repeatList specWeight (outcomes w) ++
  repeatList (targetWeight * scale (residual w 0)) (targetTickets w 0)

/-- DEC-03 (part 1). Any F_{t-1}-measurable mixture between exact speculation and
    ordinary target fallback (including K=0 circuit breaking) preserves exact
    target token frequencies. -/
theorem historyGatedExact (w : Weights) (specWeight targetWeight : Nat)
    (equal : proposalTotal w = targetTotal w) (positive : 0 < targetTotal w)
    (active : 0 < specWeight + targetWeight) :
    0 < (gatedOutcomes w specWeight targetWeight).length ∧
    (gatedOutcomes w specWeight targetWeight).length =
      (specWeight + targetWeight) * (targetTotal w * scale (residual w 0)) ∧
    (∀ i, (gatedOutcomes w specWeight targetWeight).count i * targetTotal w =
      (weightsAt w i).1 * (gatedOutcomes w specWeight targetWeight).length) := by
  obtain ⟨_, specLen, specCounts⟩ := exactDistribution w equal positive
  have sPos : 0 < scale (residual w 0) := by unfold scale; omega
  have lenEq : (gatedOutcomes w specWeight targetWeight).length =
      (specWeight + targetWeight) * (targetTotal w * scale (residual w 0)) := by
    simp only [gatedOutcomes, List.length_append, repeatList_length, specLen, targetTickets_length]
    have h1 : targetWeight * scale (residual w 0) * targetTotal w =
        targetWeight * (targetTotal w * scale (residual w 0)) := by ac_rfl
    rw [h1, ← Nat.add_mul]
  have totalPos : 0 < (gatedOutcomes w specWeight targetWeight).length := by
    rw [lenEq]
    exact Nat.mul_pos active (Nat.mul_pos positive sPos)
  refine ⟨totalPos, lenEq, ?_⟩
  intro i
  have cSpec := (specCounts i).1
  have cTgt : (targetTickets w 0).count i = (weightsAt w i).1 := by
    simpa using targetTickets_count w 0 i
  have countEq : (gatedOutcomes w specWeight targetWeight).count i =
      (specWeight + targetWeight) * ((weightsAt w i).1 * scale (residual w 0)) := by
    simp only [gatedOutcomes, List.count_append, repeatList_count, cSpec, cTgt]
    have h2 : targetWeight * scale (residual w 0) * (weightsAt w i).1 =
        targetWeight * ((weightsAt w i).1 * scale (residual w 0)) := by ac_rfl
    rw [h2, ← Nat.add_mul]
  rw [countEq, lenEq]
  ac_rfl

/-- History-gated routing between two distinct draft sources w1 and w2 sharing
    the same target law (e.g., model-free suffix/n-gram vs. neural drafter). -/
def hybridOutcomes (w1 w2 : Weights) (weight1 weight2 : Nat) : List Nat :=
  repeatList (weight1 * scale (residual w2 0)) (outcomes w1) ++
  repeatList (weight2 * scale (residual w1 0)) (outcomes w2)

/-- DEC-03 (part 2). Any F_{t-1}-measurable switch between two valid proposal
    sources sharing the same target counts (even with different list lengths or
    residual scales) preserves exact target frequencies. -/
theorem hybridSourceExact (w1 w2 : Weights) (weight1 weight2 : Nat)
    (eq1 : proposalTotal w1 = targetTotal w1)
    (eq2 : proposalTotal w2 = targetTotal w2)
    (sameTarget : ∀ i, (weightsAt w2 i).1 = (weightsAt w1 i).1)
    (positive : 0 < targetTotal w1) (active : 0 < weight1 + weight2) :
    0 < (hybridOutcomes w1 w2 weight1 weight2).length ∧
    (hybridOutcomes w1 w2 weight1 weight2).length =
      (weight1 + weight2) * (targetTotal w1 * (scale (residual w1 0) * scale (residual w2 0))) ∧
    (∀ i, (hybridOutcomes w1 w2 weight1 weight2).count i * targetTotal w1 =
      (weightsAt w1 i).1 * (hybridOutcomes w1 w2 weight1 weight2).length) := by
  have sameTotal : targetTotal w2 = targetTotal w1 := targetTotal_eq_of_weightsAt w1 w2 sameTarget
  obtain ⟨_, len1, counts1⟩ := exactDistribution w1 eq1 positive
  have pos2 : 0 < targetTotal w2 := sameTotal.symm ▸ positive
  obtain ⟨_, len2, counts2⟩ := exactDistribution w2 eq2 pos2
  have s1Pos : 0 < scale (residual w1 0) := by unfold scale; omega
  have s2Pos : 0 < scale (residual w2 0) := by unfold scale; omega
  have lenEq : (hybridOutcomes w1 w2 weight1 weight2).length =
      (weight1 + weight2) * (targetTotal w1 * (scale (residual w1 0) * scale (residual w2 0))) := by
    simp only [hybridOutcomes, List.length_append, repeatList_length, len1, len2, sameTotal]
    have h1 : weight1 * scale (residual w2 0) * (targetTotal w1 * scale (residual w1 0)) =
        weight1 * (targetTotal w1 * (scale (residual w1 0) * scale (residual w2 0))) := by ac_rfl
    have h2 : weight2 * scale (residual w1 0) * (targetTotal w1 * scale (residual w2 0)) =
        weight2 * (targetTotal w1 * (scale (residual w1 0) * scale (residual w2 0))) := by ac_rfl
    rw [h1, h2, ← Nat.add_mul]
  have totalPos : 0 < (hybridOutcomes w1 w2 weight1 weight2).length := by
    rw [lenEq]
    exact Nat.mul_pos active (Nat.mul_pos positive (Nat.mul_pos s1Pos s2Pos))
  refine ⟨totalPos, lenEq, ?_⟩
  intro i
  have c1 := (counts1 i).1
  have c2 := (counts2 i).1
  rw [sameTarget i] at c2
  have countEq : (hybridOutcomes w1 w2 weight1 weight2).count i =
      (weight1 + weight2) * ((weightsAt w1 i).1 * (scale (residual w1 0) * scale (residual w2 0))) := by
    simp only [hybridOutcomes, List.count_append, repeatList_count, c1, c2]
    have h1 : weight1 * scale (residual w2 0) * ((weightsAt w1 i).1 * scale (residual w1 0)) =
        weight1 * ((weightsAt w1 i).1 * (scale (residual w1 0) * scale (residual w2 0))) := by ac_rfl
    have h2 : weight2 * scale (residual w1 0) * ((weightsAt w1 i).1 * scale (residual w2 0)) =
        weight2 * ((weightsAt w1 i).1 * (scale (residual w1 0) * scale (residual w2 0))) := by ac_rfl
    rw [h1, h2, ← Nat.add_mul]
  rw [countEq, lenEq]
  ac_rfl

/-- Token-conditioned filtering: inspect the sampled draft token; if it equals
    dropTok, discard it and redraw from targetTickets; otherwise verify normally.
    On balanced weights every proposal ticket expands to scale(residual) * targetTotal outcomes. -/
def filteredOutcomes (w : Weights) (dropTok : Nat) : List Nat :=
  let rs := residual w 0
  let s := scale rs
  let tg := targetTickets w 0
  let n := targetTotal w
  (proposals w 0).flatMap fun x =>
    if x.1 == dropTok then repeatList s tg
    else if x.2 then List.replicate (s * n) x.1
    else repeatList n rs

/-- Distinguishing counterexamples for DEC-03: dropping after sampling biases
    (1) fair binary [(1,1),(1,1)] (3/4 != 1/2),
    (2) rejecting [(2,1),(1,2),(1,1)] dropping rejected token 1, and
    (3) rejecting [(2,1),(1,2),(1,1)] dropping accepted token 0 so that
        the kept-rejection residual branch (else repeatList n rs) actually executes. -/
theorem tokenFilteredBias :
    let wBin : Weights := [(1, 1), (1, 1)]
    let badBin := filteredOutcomes wBin 1
    let wRej : Weights := [(2, 1), (1, 2), (1, 1)]
    let badRej1 := filteredOutcomes wRej 1
    let badRej0 := filteredOutcomes wRej 0
    proposalTotal wBin = targetTotal wBin ∧ 0 < targetTotal wBin ∧
    outcomes wBin = [0, 1] ∧ badBin = [0, 0, 0, 1] ∧
    badBin.count 0 * targetTotal wBin ≠ (weightsAt wBin 0).1 * badBin.length ∧
    proposalTotal wRej = targetTotal wRej ∧ 0 < targetTotal wRej ∧
    badRej1.length = 16 ∧
    badRej1.count 1 * targetTotal wRej ≠ (weightsAt wRej 1).1 * badRej1.length ∧
    badRej0.length = 16 ∧
    badRej0.count 0 = 6 ∧ badRej0.count 1 = 5 ∧ badRej0.count 2 = 5 ∧
    badRej0.count 0 * targetTotal wRej ≠ (weightsAt wRej 0).1 * badRej0.length := by decide

/-- Nontrivial reachable positive witnesses for DEC-03, including unequal
    residual scales (2 vs 1) and unequal list lengths (3 vs 4). -/
theorem gatedWitness :
    let w : Weights := [(2, 1), (1, 2), (1, 1)]
    let out := gatedOutcomes w 2 1
    proposalTotal w = targetTotal w ∧ 0 < targetTotal w ∧
    rejects (proposals w 0) = 1 ∧
    out.length = 12 ∧ out.count 0 = 6 ∧ out.count 1 = 3 ∧ out.count 2 = 3 := by decide

theorem hybridWitness :
    let w1 : Weights := [(3, 1), (1, 3), (1, 1)]
    let w2 : Weights := [(3, 3), (1, 0), (1, 2), (0, 0)]
    let out := hybridOutcomes w1 w2 1 1
    proposalTotal w1 = targetTotal w1 ∧ proposalTotal w2 = targetTotal w2 ∧
    w1.length ≠ w2.length ∧
    scale (residual w1 0) = 2 ∧ scale (residual w2 0) = 1 ∧
    out.length = 20 ∧ out.count 0 = 12 ∧ out.count 1 = 4 ∧ out.count 2 = 4 := by decide

/-! ## DEC-04: Checked batch-level ragged acceptance and per-row KV isolation -/

structure RowBefore where
  base : Nat
  draft : Nat
  deriving DecidableEq

structure RowAfter where
  materialized : Nat
  committed : Nat
  nextInputPos : Nat
  discarded : Nat
  deriving DecidableEq

/-- Exact per-row post-verification transition. The forward pass verified
    [pending_token, d_0, ..., d_{draft-1}]; accepting a drafts materializes
    base + 1 + a KV positions while committing the replacement/bonus token
    at base + 1 + a (committed length = materialized + 1). -/
def advanceRow (row : RowBefore) (accepted : Nat) : RowAfter :=
  { materialized := row.base + 1 + accepted
    committed := row.base + 2 + accepted
    nextInputPos := row.base + 1 + accepted
    discarded := row.draft - accepted }

/-- Checked transition: refuses out-of-envelope accepted counts (> draft) and
    arena capacity overruns (base + 1 + draft > cap). -/
def checkedAdvanceRow (cap : Nat) (row : RowBefore) (accepted : Nat) : Option RowAfter :=
  if accepted ≤ row.draft ∧ row.base + 1 + row.draft ≤ cap then
    some (advanceRow row accepted)
  else
    none

/-- Batch-level ragged step over m concurrent rows: each row is validated and
    advanced independently so a peer row's accepted count or refusal never taints r. -/
def stepBatch {m : Nat} (cap : Nat) (rows : Fin m → RowBefore)
    (acc : Fin m → Nat) : Fin m → Option RowAfter :=
  fun r => checkedAdvanceRow cap (rows r) (acc r)

def flatSlot (cap rowIdx pos : Nat) : Nat := rowIdx * cap + pos

/-- DEC-04 (part 1). Checked batch-level transition rejects over-accepted counts
    and capacity overruns, advances valid rows within [base+1, base+1+draft],
    preserves committed = materialized + 1 and draft-slot conservation, bounds
    nextInputPos/committed when one extra position of headroom exists, and
    isolates row r from arbitrary changes (including failures) on peer rows. -/
theorem raggedStepSafe {m : Nat} (cap : Nat) (rows : Fin m → RowBefore)
    (acc acc' : Fin m → Nat) (r : Fin m) (sameRow : acc' r = acc r) :
    (acc r > (rows r).draft → stepBatch cap rows acc r = none) ∧
    ((rows r).base + 1 + (rows r).draft > cap → stepBatch cap rows acc r = none) ∧
    (stepBatch cap rows acc' r = stepBatch cap rows acc r) ∧
    (acc r ≤ (rows r).draft → (rows r).base + 1 + (rows r).draft ≤ cap →
      ∃ after, stepBatch cap rows acc r = some after ∧
        (rows r).base < after.materialized ∧
        after.materialized ≤ (rows r).base + 1 + (rows r).draft ∧
        after.materialized ≤ cap ∧
        after.committed = after.materialized + 1 ∧
        after.nextInputPos = after.materialized ∧
        acc r + after.discarded = (rows r).draft ∧
        ((rows r).base + 2 + (rows r).draft ≤ cap →
          after.nextInputPos < cap ∧ after.committed ≤ cap)) := by
  refine ⟨?_, ?_, ?_, ?_⟩
  · intro over
    have hnot : ¬ (acc r ≤ (rows r).draft ∧ (rows r).base + 1 + (rows r).draft ≤ cap) := by omega
    simp [stepBatch, checkedAdvanceRow, hnot]
  · intro overCap
    have hnot : ¬ (acc r ≤ (rows r).draft ∧ (rows r).base + 1 + (rows r).draft ≤ cap) := by omega
    simp [stepBatch, checkedAdvanceRow, hnot]
  · simp [stepBatch, sameRow]
  · intro valid fit
    refine ⟨advanceRow (rows r) (acc r), ?_, ?_, ?_, ?_, ?_, rfl, ?_, ?_⟩
    · simp [stepBatch, checkedAdvanceRow, valid, fit]
    · simp only [advanceRow]; omega
    · simp only [advanceRow]; omega
    · simp only [advanceRow]; omega
    · simp only [advanceRow]; omega
    · simp only [advanceRow]; omega
    · intro nextFit
      simp only [advanceRow]
      omega

/-- DEC-04 (part 2). For any two rows admitted by stepBatch, every position in
    each row's full verification envelope [0, base + 1 + draft) (covering both
    committed materialized positions and temporary draft slots before rollback)
    maps strictly inside [0, m * cap) and injectively by (row, pos). -/
theorem raggedArenaDisjoint {m : Nat} (cap : Nat) (rows : Fin m → RowBefore)
    (acc : Fin m → Nat) (r1 r2 : Fin m) (a1 a2 : RowAfter) (p1 p2 : Nat)
    (ok1 : stepBatch cap rows acc r1 = some a1)
    (ok2 : stepBatch cap rows acc r2 = some a2)
    (in1 : p1 < (rows r1).base + 1 + (rows r1).draft)
    (in2 : p2 < (rows r2).base + 1 + (rows r2).draft) :
    p1 < cap ∧ p2 < cap ∧
    flatSlot cap r1.val p1 < m * cap ∧
    flatSlot cap r2.val p2 < m * cap ∧
    (flatSlot cap r1.val p1 = flatSlot cap r2.val p2 → r1 = r2 ∧ p1 = p2) := by
  have h1 : acc r1 ≤ (rows r1).draft ∧ (rows r1).base + 1 + (rows r1).draft ≤ cap := by
    simp only [stepBatch, checkedAdvanceRow] at ok1
    split at ok1
    · assumption
    · contradiction
  have h2 : acc r2 ≤ (rows r2).draft ∧ (rows r2).base + 1 + (rows r2).draft ≤ cap := by
    simp only [stepBatch, checkedAdvanceRow] at ok2
    split at ok2
    · assumption
    · contradiction
  have b1 : p1 < cap := by omega
  have b2 : p2 < cap := by omega
  have totalBound : ∀ (r : Fin m) (p : Nat), p < cap → flatSlot cap r.val p < m * cap := by
    intro r p hp
    unfold flatSlot
    have hle : (r.val + 1) * cap ≤ m * cap := Nat.mul_le_mul_right cap r.isLt
    rw [Nat.add_mul, Nat.one_mul] at hle
    omega
  refine ⟨b1, b2, totalBound r1 p1 b1, totalBound r2 p2 b2, ?_⟩
  intro eq
  unfold flatSlot at eq
  have sameIdx : r1.val = r2.val := by
    rcases Nat.lt_trichotomy r1.val r2.val with h | h | h
    · have hle : (r1.val + 1) * cap ≤ r2.val * cap := Nat.mul_le_mul_right cap h
      rw [Nat.add_mul, Nat.one_mul] at hle
      omega
    · exact h
    · have hle : (r2.val + 1) * cap ≤ r1.val * cap := Nat.mul_le_mul_right cap h
      rw [Nat.add_mul, Nat.one_mul] at hle
      omega
  exact ⟨Fin.ext sameIdx, by rw [sameIdx] at eq; omega⟩

/-- Naive batch-max advance shifts every row by the maximum accepted draft count
    across the batch instead of each row's own accepted count. -/
def maxList : List Nat → Nat
  | [] => 0
  | x :: xs => max x (maxList xs)

def naiveBatchMaterialized (row : RowBefore) (batchAccepted : List Nat) : Nat :=
  row.base + 1 + maxList batchAccepted

/-- Nontrivial reachable positive witness for DEC-04 across heterogeneous
    (base, draft) rows, plus explicit refusal of over-accepted counts,
    capacity overruns, and peer-failure isolation. -/
theorem raggedWitness :
    let cap := 128
    let r0 : RowBefore := ⟨100, 3⟩
    let r1 : RowBefore := ⟨80, 3⟩
    let r2 : RowBefore := ⟨120, 2⟩
    let r3 : RowBefore := ⟨90, 4⟩
    let rows : Fin 4 → RowBefore := fun i => match i.val with
      | 0 => r0 | 1 => r1 | 2 => r2 | _ => r3
    let accOk : Fin 4 → Nat := fun i => match i.val with
      | 0 => 0 | 1 => 3 | 2 => 1 | _ => 2
    let accPeerBad : Fin 4 → Nat := fun i => match i.val with
      | 0 => 0 | 1 => 9 | 2 => 1 | _ => 2
    (List.ofFn (fun i => (stepBatch cap rows accOk i).map RowAfter.materialized)) =
      [some 101, some 84, some 122, some 93] ∧
    (List.ofFn (fun i => (stepBatch cap rows accOk i).map RowAfter.committed)) =
      [some 102, some 85, some 123, some 94] ∧
    stepBatch cap rows accPeerBad 1 = none ∧
    stepBatch cap rows accPeerBad 0 = stepBatch cap rows accOk 0 ∧
    checkedAdvanceRow cap ⟨125, 3⟩ 0 = none ∧
    flatSlot 104 0 (advanceRow ⟨100, 3⟩ 3).nextInputPos = flatSlot 104 1 0 := by decide

/-- Distinguishing counterexample for DEC-04: naive batch-max advancement
    corrupts 3 of 4 rows on (0,3,1,2) and overruns a shorter-draft row's envelope. -/
theorem batchMaxCorruption :
    let accs := [0, 3, 1, 2]
    let r3 : RowBefore := ⟨100, 3⟩
    let r1 : RowBefore := ⟨100, 1⟩
    ([0, 3, 1, 2].countP fun a =>
        decide (naiveBatchMaterialized r3 accs ≠ (advanceRow r3 a).materialized)) = 3 ∧
    naiveBatchMaterialized r1 accs > r1.base + 1 + r1.draft := by decide

/-! ## POL-01: Complete-step throughput payoff and non-unimodal NFP witnesses -/

/-- Exact integer-scaled step plan: tau = expected tokens * 10^7, step = duration * 10^2.
    Cross-multiplication tau_a * step_b > tau_b * step_a decides exact throughput
    dominance without floating-point rounding or truncation. Valid runtime plans require step > 0. -/
structure StepPlan where
  tau : Nat
  step : Nat
  deriving DecidableEq

def beats (a b : StepPlan) : Prop := a.tau * b.step > b.tau * a.step

instance (a b : StepPlan) : Decidable (beats a b) :=
  inferInstanceAs (Decidable (a.tau * b.step > b.tau * a.step))

/-- POL-01 (part 1). Complete-step throughput dominance is a strict order on all
    plans, and a strict weak order (transitive incomparability, required for
    order-independent argmax) whenever step durations are positive. -/
theorem beats_order (a b c : StepPlan) :
    ¬ beats a a ∧
    (beats a b → ¬ beats b a) ∧
    (beats a b → beats b c → beats a c) ∧
    (0 < b.step → ¬ beats a b → ¬ beats b c → ¬ beats a c) := by
  refine ⟨by unfold beats; omega, by unfold beats; omega, ?_, ?_⟩
  · intro hab hbc
    unfold beats at hab hbc ⊢
    have ha_tau : 0 < a.tau := by
      by_cases h : a.tau = 0
      · rw [h] at hab; simp at hab
      · omega
    have hc_step : 0 < c.step := by
      by_cases h : c.step = 0
      · rw [h] at hbc; simp at hbc
      · omega
    by_cases ha_step : a.step = 0
    · rw [ha_step, Nat.mul_zero]
      exact Nat.mul_pos ha_tau hc_step
    · have ha_pos : 0 < a.step := by omega
      have h1 : b.tau * a.step * c.step < a.tau * b.step * c.step :=
        Nat.mul_lt_mul_of_pos_right hab hc_step
      have h2 : c.tau * b.step * a.step < b.tau * c.step * a.step :=
        Nat.mul_lt_mul_of_pos_right hbc ha_pos
      have eq1 : b.tau * a.step * c.step = b.tau * c.step * a.step := by ac_rfl
      have eq2 : a.tau * b.step * c.step = (a.tau * c.step) * b.step := by ac_rfl
      have eq3 : c.tau * b.step * a.step = (c.tau * a.step) * b.step := by ac_rfl
      rw [eq1] at h1
      have chain : (c.tau * a.step) * b.step < (a.tau * c.step) * b.step := by
        rw [← eq3, ← eq2]
        exact Nat.lt_trans h2 h1
      exact Nat.lt_of_mul_lt_mul_right chain
  · intro hb_pos hab hbc hac
    unfold beats at hab hbc hac
    have hle1 : a.tau * b.step ≤ b.tau * a.step := by omega
    have hle2 : b.tau * c.step ≤ c.tau * b.step := by omega
    have m1 : a.tau * b.step * c.step ≤ b.tau * a.step * c.step :=
      Nat.mul_le_mul_right c.step hle1
    have m2 : b.tau * c.step * a.step ≤ c.tau * b.step * a.step :=
      Nat.mul_le_mul_right a.step hle2
    have eq1 : b.tau * a.step * c.step = b.tau * c.step * a.step := by ac_rfl
    have eq2 : a.tau * b.step * c.step = (a.tau * c.step) * b.step := by ac_rfl
    have eq3 : c.tau * b.step * a.step = (c.tau * a.step) * b.step := by ac_rfl
    have combined : (a.tau * c.step) * b.step ≤ (c.tau * a.step) * b.step := by
      rw [← eq2, ← eq3]
      exact Nat.le_trans m1 (eq1 ▸ m2)
    have strict : (c.tau * a.step) * b.step < (a.tau * c.step) * b.step :=
      Nat.mul_lt_mul_of_pos_right hac hb_pos
    omega

/-- POL-01 (part 2). At least equal positive accepted length in strictly less
    step time guarantees strictly higher complete-step throughput. -/
theorem beats_of_faster (a b : StepPlan)
    (ht : b.tau ≤ a.tau) (hs : a.step < b.step) (hp : 0 < a.tau) :
    beats a b := by
  unfold beats
  have h1 : b.tau * a.step ≤ a.tau * a.step := Nat.mul_le_mul_right a.step ht
  have h2 : a.tau * a.step < a.tau * b.step := Nat.mul_lt_mul_of_pos_left hs hp
  exact Nat.lt_of_le_of_lt h1 h2

/-- Counterexample showing why step > 0 must be enforced before argmax:
    a degenerate zero-duration plan ⟨0, 0⟩ breaks negative transitivity and
    prevents any valid positive plan from beating it in a linear scan. -/
theorem zeroStepPoisonsArgmax :
    let z : StepPlan := ⟨0, 0⟩
    let p : StepPlan := ⟨1, 1⟩
    let q : StepPlan := ⟨2, 1⟩
    let k3 : StepPlan := ⟨30400000, 1760⟩
    ¬ beats q z ∧ ¬ beats z p ∧ beats q p ∧ ¬ beats k3 z ∧ ¬ beats z k3 := by decide

/-- Exact 10^7-scaled rows from bench/evidence/speculation-tradeoffs.csv (zero truncation):
    normal_decay (K=0..7) and adsd_collapse (K=0..7). -/
def nfpNormal : List StepPlan :=
  [ ⟨10000000, 1000⟩, ⟨18500000, 1220⟩, ⟨25300000, 1740⟩, ⟨30400000, 1760⟩,
    ⟨33460000, 2480⟩, ⟨34837000, 2500⟩, ⟨35250100, 2520⟩, ⟨35332720, 2540⟩ ]

def nfpCollapse : List StepPlan :=
  [ ⟨10000000, 1000⟩, ⟨12000000, 1220⟩, ⟨12300000, 1740⟩, ⟨12330000, 1760⟩,
    ⟨12333000, 2480⟩, ⟨12333300, 2500⟩, ⟨12333330, 2520⟩, ⟨12333333, 2540⟩ ]

/-- Distinguishing counterexample for POL-01 bound directly to nfpNormal:
    greedy unimodal stopping halts at K=1 (beats K=2 across bucket-32->64),
    missing the global optimum K=3 (which strictly beats all 7 other rows in
    nfpNormal, including max-tau K=7 despite K=7 having strictly higher tau). -/
theorem nfpGreedyTrap :
    let k1 : StepPlan := ⟨18500000, 1220⟩
    let k2 : StepPlan := ⟨25300000, 1740⟩
    let k3 : StepPlan := ⟨30400000, 1760⟩
    let k7 : StepPlan := ⟨35332720, 2540⟩
    nfpNormal[1]? = some k1 ∧ nfpNormal[2]? = some k2 ∧
    nfpNormal[3]? = some k3 ∧ nfpNormal[7]? = some k7 ∧
    beats k1 k2 ∧ beats k3 k1 ∧ k7.tau > k3.tau ∧ beats k3 k7 ∧ ¬ beats k7 k3 ∧
    (∀ p ∈ nfpNormal, p ≠ k3 → beats k3 p) := by decide

/-- Reachable collapse control for POL-01: under ADSD acceptance collapse,
    exact K=7 strictly exceeds K=6 in tau (zero truncation) while nfpCollapse[0]
    (K=0) strictly beats every speculative depth K=1..7. -/
theorem adsdZeroDominates :
    let k0 : StepPlan := ⟨10000000, 1000⟩
    let k6 : StepPlan := ⟨12333330, 2520⟩
    let k7 : StepPlan := ⟨12333333, 2540⟩
    nfpCollapse[0]? = some k0 ∧
    nfpCollapse[6]? = some k6 ∧
    nfpCollapse[7]? = some k7 ∧
    k6.tau < k7.tau ∧
    (∀ p ∈ nfpCollapse.tail, p.tau > k0.tau ∧ beats k0 p) := by decide

end SpecRuntime.Speculation.Adaptive
