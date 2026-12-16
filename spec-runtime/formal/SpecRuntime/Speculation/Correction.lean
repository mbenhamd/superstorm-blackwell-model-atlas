import Std

/-! Exact one-position correction on integer weights.
A row is (target, proposal). Its index is the token ID. A ticket is
(proposal token, accepted). Counts refer to equiprobable positions in a list.
This specification is deliberately executable only at small witness sizes.
-/

namespace SpecRuntime.Speculation

abbrev Weights := List (Nat × Nat)
abbrev Ticket := Nat × Bool

def targetTotal (w : Weights) := (w.map Prod.fst).sum
def proposalTotal (w : Weights) := (w.map Prod.snd).sum
def weightsAt (w : Weights) (i : Nat) : Nat × Nat := w[i]?.getD (0, 0)

/-- Mark the first min(p,q) of the q proposal tickets for each token. -/
def proposals : Weights → Nat → List Ticket
  | [], _ => []
  | (p,q) :: ws, i =>
    List.replicate (min p q) (i, true) ++ List.replicate (q-p) (i, false) ++
      proposals ws (i+1)

/-- Tokens with p > q supply the replacement tickets. -/
def residual : Weights → Nat → List Nat
  | [], _ => []
  | (p,q) :: ws, i => List.replicate (p-q) i ++ residual ws (i+1)

def rejects (xs : List Ticket) := xs.countP (fun x => !x.2)
def scale (rs : List Nat) := max 1 rs.length

/-- Each accepted ticket ignores the second draw. A rejection uses it directly. -/
def expand (xs : List Ticket) (rs : List Nat) : List Nat :=
  xs.flatMap fun x => if x.2 then List.replicate (scale rs) x.1 else rs

def outcomes (w : Weights) := expand (proposals w 0) (residual w 0)

private theorem localCounts (w : Weights) (start i : Nat) :
    let row := if i < start then (0,0) else weightsAt w (i - start)
    ((proposals w start).map Prod.fst).count i = row.2 ∧
    (proposals w start).count (i, true) = min row.1 row.2 ∧
    (residual w start).count i = row.1 - row.2 := by
  induction w generalizing start with
  | nil => simp [proposals, residual, weightsAt]
  | cons row rest ih =>
    obtain ⟨p,q⟩ := row
    have tail := ih (start+1)
    by_cases h : i < start
    · have h' : i < start+1 := by omega
      have ne : start ≠ i := by omega
      simp [h'] at tail
      simp [proposals, residual, List.count_replicate, h, ne, tail]
    · by_cases eq : start = i
      · subst i
        simp at tail
        simp [proposals, residual, weightsAt, List.count_replicate, tail]
        omega
      · have ge : ¬ i < start+1 := by omega
        have shift : i - start = i - (start+1) + 1 := by omega
        simp [ge] at tail
        simp [proposals, residual, List.count_replicate, h, eq, shift, weightsAt] at *
        exact tail

private theorem totals (w : Weights) (start : Nat) :
    (proposals w start).length = proposalTotal w ∧
    rejects (proposals w start) + targetTotal w =
      (residual w start).length + proposalTotal w := by
  induction w generalizing start with
  | nil => simp [proposals, residual, rejects, targetTotal, proposalTotal]
  | cons row rest ih =>
    obtain ⟨p,q⟩ := row
    have tail := ih (start+1)
    simp [proposals, residual, rejects, targetTotal, proposalTotal,
      List.countP_replicate] at *
    omega

/-- DEC-02. Every rejection has a replacement distribution of positive size.
The per-token counts also cover tokens missing from one or both supports. -/
theorem ticketLaw (w : Weights) (equal : proposalTotal w = targetTotal w) :
    (proposals w 0).length = targetTotal w ∧
    rejects (proposals w 0) = (residual w 0).length ∧
    ((residual w 0).length = 0 → ∀ t ∈ proposals w 0, t.2 = true) ∧
    (∀ i, ((proposals w 0).map Prod.fst).count i = (weightsAt w i).2 ∧
      (proposals w 0).count (i, true) = min (weightsAt w i).1 (weightsAt w i).2 ∧
      (residual w 0).count i = (weightsAt w i).1 - (weightsAt w i).2) := by
  obtain ⟨len, balance⟩ := totals w 0
  rw [equal] at balance
  have paired := Nat.add_right_cancel balance
  refine ⟨len.trans equal, paired, ?_, ?_⟩
  · intro empty t mem
    have zero := paired.trans empty
    have h := List.countP_eq_zero.mp zero t mem
    simpa using h
  · intro i
    simpa using localCounts w 0 i

private theorem expandLength (xs : List Ticket) (rs : List Nat)
    (ready : rs.length = 0 → ∀ t ∈ xs, t.2 = true) :
    (expand xs rs).length = xs.length * scale rs := by
  induction xs with
  | nil => simp [expand]
  | cons t xs ih =>
    have tail := ih (fun h x m => ready h x (List.mem_cons_of_mem _ m))
    obtain ⟨tok,b⟩ := t
    cases b with
    | false =>
      have nonempty : rs.length ≠ 0 := by
        intro h
        have bad := ready h (tok,false) (by simp)
        contradiction
      have s : scale rs = rs.length := Nat.max_eq_right (by omega)
      simp [expand, Nat.succ_mul, s, Nat.add_comm] at tail ⊢
      omega
    | true =>
      simp [expand, Nat.succ_mul] at tail ⊢
      omega

private theorem expandCount (xs : List Ticket) (rs : List Nat) (i : Nat) :
    (expand xs rs).count i =
      xs.count (i,true) * scale rs + rejects xs * rs.count i := by
  induction xs with
  | nil => simp [expand, rejects]
  | cons t xs ih =>
    obtain ⟨tok,b⟩ := t
    cases b <;> by_cases e : tok = i <;>
      simp [expand, rejects, List.count_replicate,
        e, Nat.add_mul] at ih ⊢ <;> omega

/-- DEC-01. The entire finite experiment is nonempty and every token has
exact target frequency, stated by cross multiplication of natural counts. -/
theorem exactDistribution (w : Weights) (equal : proposalTotal w = targetTotal w)
    (positive : 0 < targetTotal w) :
    0 < (outcomes w).length ∧
    (outcomes w).length = targetTotal w * scale (residual w 0) ∧
    (∀ i, (outcomes w).count i = (weightsAt w i).1 * scale (residual w 0) ∧
      (outcomes w).count i * targetTotal w = (weightsAt w i).1 * (outcomes w).length) := by
  obtain ⟨len, paired, ready, counts⟩ := ticketLaw w equal
  have size := expandLength (proposals w 0) (residual w 0) ready
  rw [len] at size
  have pos : 0 < scale (residual w 0) := by unfold scale; omega
  refine ⟨by rw [outcomes, size]; exact Nat.mul_pos positive pos, size, ?_⟩
  intro i
  obtain ⟨_, accepted, missing⟩ := counts i
  have part := expandCount (proposals w 0) (residual w 0) i
  rw [accepted, missing] at part
  have complement : rejects (proposals w 0) * (residual w 0).count i =
      ((weightsAt w i).1 - (weightsAt w i).2) * scale (residual w 0) := by
    rw [paired]
    by_cases zero : (residual w 0).length = 0
    · have bounded := List.count_le_length (a := i) (l := residual w 0)
      have noneLeft : (weightsAt w i).1 - (weightsAt w i).2 = 0 := by omega
      simp [zero, noneLeft]
    · rw [missing, scale, Nat.max_eq_right (by omega), Nat.mul_comm]
  rw [missing] at complement
  rw [complement, ← Nat.add_mul] at part
  have exactRow : min (weightsAt w i).1 (weightsAt w i).2 +
      ((weightsAt w i).1 - (weightsAt w i).2) = (weightsAt w i).1 := by omega
  rw [exactRow] at part
  refine ⟨part, ?_⟩
  rw [outcomes, part, size, Nat.mul_assoc, Nat.mul_comm (scale _)]

/-- Original three-token example. Three of ten proposal tickets
are rejected and each replacement has token ID zero. -/
theorem rejectingWitness :
    let w : Weights := [(5,2),(3,5),(2,3)]
    proposalTotal w = targetTotal w ∧ 0 < targetTotal w ∧
    rejects (proposals w 0) = 3 ∧ residual w 0 = [0,0,0] ∧
    (outcomes w).length = 30 ∧ (outcomes w).count 0 = 15 ∧
    (outcomes w).count 1 = 9 ∧ (outcomes w).count 2 = 6 := by decide

/-- Two disjoint supports. A token with zero proposal can still be emitted. -/
theorem disjointWitness :
    let w : Weights := [(1,0),(0,1)]
    proposals w 0 = [(1,false)] ∧ residual w 0 = [0] ∧ outcomes w = [0] := by decide

/-- With equal laws the second dimension has one ignored position. -/
theorem identicalWitness :
    let w : Weights := [(1,1),(1,1)]
    residual w 0 = [] ∧ rejects (proposals w 0) = 0 ∧ outcomes w = [0,1] := by decide

/-- Fault injection. Redraw from the target on rejection. Two equal
target masses, yet three of four outcomes are token zero. -/
theorem biasedRedraw :
    let w : Weights := [(1,2),(1,0)]
    let bad := expand (proposals w 0) [0,1]
    proposalTotal w = targetTotal w ∧ 0 < targetTotal w ∧
    outcomes w = [0,1] ∧ bad = [0,0,0,1] ∧
    bad.count 0 * targetTotal w ≠ (weightsAt w 0).1 * bad.length := by decide

end SpecRuntime.Speculation
