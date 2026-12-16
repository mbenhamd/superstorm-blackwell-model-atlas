import Std

/-! A planning screen over retained observations. Rates are milli-requests per second.
Scope IDs stand for independently validated configuration and policy identities.
This model neither generates measurements nor authorizes deployment. -/
namespace SpecRuntime.Qualification

inductive Phase where
  | normal
  | transition
  | degraded
  deriving DecidableEq

structure Observation where
  scope : Nat
  phase : Phase
  healthy : Bool
  rate : Option Nat

structure Scenario where
  scope : Nat
  reference : Nat
  growth : Nat

def has (xs : List Observation) (p : Phase) : Bool :=
  xs.any fun x => decide (x.phase = p)

def complete (xs : List Observation) : Bool :=
  has xs .normal && has xs .transition && has xs .degraded

def checkOne (s : Scenario) (reserve : Nat) (x : Observation) : Bool :=
  match x.rate with
  | none => false
  | some l =>
    decide (x.scope = s.scope) && x.healthy &&
    decide (s.reference * (10000 + s.growth) ≤ l * (10000 - reserve))

def screen (s : Scenario) (reserve : Nat) (xs : List Observation) : Bool :=
  decide (0 < s.reference ∧ reserve < 10000) && complete xs && xs.all (checkOne s reserve)

variable {s : Scenario} {r r' : Nat} {xs ys : List Observation}

/-- The observable demands evidence for *each* phase, including the loss transition. -/
theorem covers (ok : screen s r xs = true) (p : Phase) :
    ∃ x ∈ xs, x.phase = p := by
  simp only [screen, complete, has, Bool.and_eq_true, List.any_eq_true,
    decide_eq_true_eq] at ok
  cases p with
  | normal => exact ok.1.2.1.1
  | transition => exact ok.1.2.1.2
  | degraded => exact ok.1.2.2

/-- All recorded trials for the given scope constrain the comparison, including repeats. -/
theorem everyBound (ok : screen s r xs = true) (x : Observation) (hx : x ∈ xs) :
    x.scope = s.scope ∧ x.healthy = true ∧
    ∃ l, x.rate = some l ∧ s.reference * (10000 + s.growth) ≤ l * (10000 - r) := by
  simp only [screen, Bool.and_eq_true, List.all_eq_true] at ok
  have one := ok.2 x hx
  cases hr : x.rate with
  | none => simp [checkOne, hr] at one
  | some l =>
    simp [checkOne, hr] at one
    exact ⟨one.1.1, one.1.2, l, rfl, one.2⟩

/-- A tighter valid reserve cannot rescue a rejected fixed data set. -/
theorem loosenReserve (ok : screen s r' xs = true) (le : r ≤ r') :
    screen s r xs = true := by
  have valid := ok
  simp only [screen, Bool.and_eq_true, decide_eq_true_eq, List.all_eq_true] at valid ⊢
  refine ⟨⟨⟨valid.1.1.1, Nat.lt_of_le_of_lt le valid.1.1.2⟩, valid.1.2⟩, ?_⟩
  intro x hx
  obtain ⟨same, healthy, l, rate, bound⟩ := everyBound ok x hx
  have fit := Nat.le_trans bound (Nat.mul_le_mul_left l (Nat.sub_le_sub_left le 10000))
  simp [checkOne, rate, same, healthy, fit]

/-- Appending observations cannot repair a failure with complete phase coverage. -/
theorem keepFailure (cov : complete xs = true) (ok : screen s r (xs ++ ys) = true) :
    screen s r xs = true := by
  simp only [screen, Bool.and_eq_true, List.all_append] at ok ⊢
  exact ⟨⟨ok.1.1, cov⟩, ok.2.1⟩

def launch : Scenario := ⟨7, 25000, 2800⟩

def trial (p : Phase) (l : Nat) : Observation := ⟨7, p, true, some l⟩

def phases (n t d : Nat) : List Observation :=
  [trial .normal n, trial .transition t, trial .degraded d]

theorem boundaryFits : screen launch 2000 (phases 50000 42000 40000) = true := by decide

theorem normalAloneMisleads :
    checkOne launch 2000 (trial .normal 50000) = true ∧
    screen launch 2000 (phases 50000 35000 35000) = false := by decide

theorem transitionMatters :
    screen launch 2000 (phases 50000 35000 40000) = false ∧
    screen launch 2000 [trial .normal 50000, trial .degraded 40000] = false := by decide

theorem repeatMatters :
    screen launch 2000 (phases 50000 42000 40000 ++ [trial .transition 35000]) = false := by
  decide

theorem noScopeTransfer :
    screen launch 2000 (phases 50000 42000 40000 ++ [⟨8, .degraded, true, some 90000⟩]) = false := by
  decide

theorem fractionalDemand :
    1001 * (10000 + 1) / 10000 = 1001 ∧
    screen ⟨7, 1001, 1⟩ 0 (phases 1001 1001 1001) = false := by decide

end SpecRuntime.Qualification
