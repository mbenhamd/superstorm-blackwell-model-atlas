import Std

/-! Accounting for one serialized capacity owner in a single replica epoch.
Each coordinate of R identifies one independently charged resource. -/
namespace SpecRuntime.Scheduler

abbrev Demand (R : Type) := R → Nat

structure Ledger (R : Type) where
  free : Demand R
  next : Nat
  claims : Nat → Option (Demand R)
  frozen : Bool

variable {R : Type}

def empty (cap : Demand R) : Ledger R :=
  ⟨cap, 0, fun _ => none, false⟩

def Fits (s : Ledger R) (d : Demand R) : Prop :=
  ∀ r, d r ≤ s.free r

def put (m : Nat → Option (Demand R)) (i : Nat) (v : Option (Demand R)) :=
  fun k => if k = i then v else m k

def debit (s : Ledger R) (d : Demand R) : Ledger R :=
  { s with
    free := fun r => s.free r - d r
    claims := put s.claims s.next (some d)
    next := s.next + 1 }

def credit (s : Ledger R) (i : Nat) (d : Demand R) : Ledger R :=
  { s with
    free := fun r => s.free r + d r
    claims := put s.claims i none }

/-- Receipt labels denote validated proofs about the precise charge.
The physical proof connecting those labels to hardware lies outside this model. -/
inductive Receipt where
  | cleanAbort
  | finalUse
  | isolation
  deriving DecidableEq

inductive Event (R : Type) where
  | grant (d : Demand R)
  | fault
  | refund (key : Nat) (why : Receipt)

/-- Effects at the serialization point. Ignored attempts have no effect.
A fault closes the entire epoch to new admissions, even after it drains. -/
inductive Step : Ledger R → Event R → Ledger R → Prop where
  | grant {s : Ledger R} {d : Demand R}
      (ready : s.frozen = false) (fit : Fits s d) :
      Step s (.grant d) (debit s d)
  | fault {s : Ledger R} :
      Step s .fault { s with frozen := true }
  | refund {s : Ledger R} {i : Nat} {d : Demand R} {why : Receipt}
      (issued : i < s.next) (held : s.claims i = some d)
      (evidence : s.frozen = false ∨ why ≠ .cleanAbort) :
      Step s (.refund i why) (credit s i d)

inductive Path (start : Ledger R) : Ledger R → Prop where
  | refl : Path start start
  | snoc {s t : Ledger R} {e : Event R} :
      Path start s → Step s e t → Path start t

/- The accounting oracle reads the issue history independently of the free counter. -/
def amount (v : Option (Demand R)) (r : R) : Nat :=
  match v with
  | none => 0
  | some d => d r

def sumBelow (m : Nat → Option (Demand R)) (r : R) : Nat → Nat
  | 0 => 0
  | n+1 => sumBelow m r n + amount (m n) r

def charged (s : Ledger R) (r : R) : Nat :=
  sumBelow s.claims r s.next

private theorem putAbove (m : Nat → Option (Demand R)) (r : R) (i n : Nat)
    (v : Option (Demand R)) (h : n ≤ i) :
    sumBelow (put m i v) r n = sumBelow m r n := by
  induction n with
  | zero => rfl
  | succ n ih =>
    rw [sumBelow, sumBelow, ih (by omega)]
    simp [put, show n ≠ i by omega]

private theorem clearBelow (m : Nat → Option (Demand R)) (r : R)
    (i n : Nat) (d : Demand R) (lt : i < n) (held : m i = some d) :
    sumBelow (put m i none) r n + d r = sumBelow m r n := by
  induction n with
  | zero => omega
  | succ n ih =>
    by_cases last : i = n
    · subst n
      simp [sumBelow, putAbove m r i i none (Nat.le_refl i), held, amount,
            show put m i none i = none by simp [put]]
    · have eq : put m i none n = m n := by simp [put, Ne.symm last]
      rw [sumBelow, sumBelow, eq]
      have prev := ih (by omega)
      omega

private theorem chargedDebit (s : Ledger R) (d : Demand R) (r : R) :
    charged (debit s d) r = charged s r + d r := by
  unfold charged
  change sumBelow (put s.claims s.next (some d)) r (s.next+1) = _
  rw [sumBelow, putAbove _ _ _ _ _ (Nat.le_refl s.next)]
  simp [put, amount]

private theorem conservation {cap : Demand R} {s : Ledger R}
    (path : Path (empty cap) s) :
    (∀ i, s.next ≤ i → s.claims i = none) ∧
    ∀ r, s.free r + charged s r = cap r := by
  induction path with
  | refl =>
    exact ⟨fun _ _ => rfl, fun _ => Nat.add_zero _⟩
  | @snoc s t e _ step ih =>
    obtain ⟨unused, balance⟩ := ih
    cases step with
    | @grant d _ fit =>
      constructor
      · intro i hi
        change s.next + 1 ≤ i at hi
        simp [debit, put, show i ≠ s.next by omega, unused i (by omega)]
      · intro r
        rw [chargedDebit]
        change s.free r - d r + (charged s r + d r) = cap r
        have h := fit r
        have b := balance r
        omega
    | fault => exact ⟨unused, balance⟩
    | @refund i d _ issued held _ =>
      constructor
      · intro k hk
        change s.next ≤ k at hk
        simp [credit, put, show k ≠ i by omega, unused k hk]
      · intro r
        have diff : charged (credit s i d) r + d r = charged s r :=
          clearBelow s.claims r i s.next d issued held
        have b := balance r
        change s.free r + d r + charged (credit s i d) r = cap r
        omega

/-- CAP-01. Every issued, unreturned charge fits the per-coordinate budget in aggregate.
There are no hidden charges beyond the bound used by the accounting oracle. -/
theorem capacity {cap : Demand R} {s : Ledger R}
    (path : Path (empty cap) s) :
    (∀ i, s.next ≤ i → s.claims i = none) ∧
    (∀ r, s.free r + charged s r = cap r ∧ charged s r ≤ cap r ∧ s.free r ≤ cap r) := by
  obtain ⟨unused, balance⟩ := conservation path
  refine ⟨unused, ?_⟩
  intro r
  have b := balance r
  exact ⟨b, by omega, by omega⟩

private theorem staysCleared {s t : Ledger R} {i : Nat}
    (path : Path s t) (past : i < s.next) (clear : s.claims i = none) :
    i < t.next ∧ t.claims i = none := by
  induction path with
  | refl => exact ⟨past, clear⟩
  | @snoc s t e _ step ih =>
    obtain ⟨lt, absent⟩ := ih
    cases step with
    | grant _ _ =>
      exact ⟨Nat.lt_succ_of_lt lt, by simp [debit, put, Nat.ne_of_lt lt, absent]⟩
    | fault => exact ⟨lt, absent⟩
    | refund _ _ _ =>
      exact ⟨lt, by simp [credit, put, absent]⟩

/-- CAP-02. Once refunded, an issue key cannot cause any later refund in this epoch. -/
theorem noSecondRefund {s t u : Ledger R} {i : Nat} {why : Receipt}
    (first : Step s (.refund i why) t) (suffix : Path t u) :
    ∀ (other : Receipt) (v : Ledger R), ¬ Step u (.refund i other) v := by
  cases first with
  | @refund _ d _ issued _ _ =>
    have emptySlot : (credit s i d).claims i = none := by simp [credit, put]
    have cleared := (staysCleared suffix issued emptySlot).2
    intro other v again
    cases again with
    | refund _ held _ => simp [cleared] at held


/-- A fault stutters on both accounts. The epoch can drain but cannot admit again. -/
theorem quarantine {s t u : Ledger R} (failure : Step s .fault t) (suffix : Path t u) :
    t.free = s.free ∧ t.claims = s.claims ∧ t.next = s.next ∧
    (∀ (d : Demand R) (v : Ledger R), ¬ Step u (.grant d) v) := by
  have frozen : u.frozen = true := by
    have stays : ∀ {a b : Ledger R}, Path a b → a.frozen = true → b.frozen = true := by
      intro a b path
      induction path with
      | refl => exact id
      | snoc _ step ih =>
        intro h
        cases step with
        | grant ready _ => exact absurd (ih h) (by simp [ready])
        | fault => rfl
        | refund _ _ _ => exact ih h
    exact stays suffix (by cases failure; rfl)
  cases failure
  refine ⟨rfl, rfl, rfl, ?_⟩
  intro d v step
  cases step with
  | grant ready _ => simp [frozen] at ready

/- A two-rank budget after other, unrelated reservations. Units are MiB. -/
def twoRanks (a b : Nat) : Demand Bool := fun r => if r then b else a

/-- Pooling spare bytes across ranks accepts this oversized replay.
The second rank would overdraw by 32 even though the sum test passes. -/
theorem pooledCounterexample :
    let s := empty (twoRanks 156 80)
    let d := twoRanks 112 112
    d false + d true ≤ s.free false + s.free true ∧
    d true = s.free true + 32 ∧
    (debit s d).free true + charged (debit s d) true > s.free true ∧
    (∀ t, ¬ Step s (.grant d) t) := by
  refine ⟨by decide, by decide, by decide, ?_⟩
  intro t step
  cases step with
  | grant _ fit =>
    have bad : 112 ≤ 80 := fit true
    exact absurd bad (by decide)

/-- Positive execution with two different keys and the same demand.
A final-use return permits a second grant. A subsequent fault keeps the
new liability until isolation. The frozen epoch remains closed thereafter. -/
theorem drainTrace :
    let start := empty (twoRanks 156 80)
    let d := twoRanks 72 72
    ∃ a b c q z,
      Step start (.grant d) a ∧
      Step a (.refund 0 .finalUse) b ∧
      Step b (.grant d) c ∧
      Step c .fault q ∧
      q.free true = 8 ∧ charged q true = 72 ∧
      Step q (.refund 1 .isolation) z ∧
      Path start z ∧ z.free true = 80 ∧ charged z true = 0 := by
  intro start d
  let a := debit start d
  let b := credit a 0 d
  let c := debit b d
  let q := { c with frozen := true }
  let z := credit q 1 d
  have startA : Step start (.grant d) a := .grant rfl (by intro r; cases r <;> decide)
  have ab : Step a (.refund 0 .finalUse) b := .refund (by decide) rfl (.inl rfl)
  have bc : Step b (.grant d) c := .grant rfl (by intro r; cases r <;> decide)
  have cq : Step c .fault q := .fault
  have qz : Step q (.refund 1 .isolation) z := .refund (by decide) rfl (.inr (by decide))
  have p : Path start z := ((((Path.refl.snoc startA).snoc ab).snoc bc).snoc cq).snoc qz
  exact ⟨a, b, c, q, z, startA, ab, bc, cq, rfl, rfl, qz, p, rfl, rfl⟩

end SpecRuntime.Scheduler
