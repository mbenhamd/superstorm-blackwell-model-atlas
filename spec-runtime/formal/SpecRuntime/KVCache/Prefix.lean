import Std

/-! Exact restart selection and private tail addressing on one frozen snapshot. -/
namespace SpecRuntime.KVCache

/-- An empty answer is justified only when there is no feasible depth. -/
def Best (feasible : Nat → Prop) (cap : Nat) : Option Nat → Prop
  | none => ∀ n, n ≤ cap → ¬ feasible n
  | some d => d ≤ cap ∧ feasible d ∧ ∀ n, n ≤ cap → feasible n → n ≤ d

abbrev Coverage := Nat → Bool

/-- A coverage set may have arbitrary holes, even at depth zero. -/
def predecessor (ok : Coverage) : Nat → Option Nat
  | 0 => if ok 0 then some 0 else none
  | c + 1 => if ok (c + 1) then some (c + 1) else predecessor ok c

theorem predecessor_exact (ok : Coverage) (cap : Nat) :
    Best (fun n => ok n = true) cap (predecessor ok cap) := by
  induction cap with
  | zero =>
    rw [predecessor]
    split
    · exact ⟨Nat.le_refl _, by assumption, fun _ h _ => h⟩
    · intro n hn
      have : n = 0 := by omega
      subst n
      assumption
  | succ c ih =>
    rw [predecessor]
    split
    · exact ⟨Nat.le_refl _, by assumption, fun _ h _ => h⟩
    · rename_i hmiss
      have lower (n : Nat) (hn : n ≤ c + 1) (hit : ok n = true) : n ≤ c := by
        have : n ≠ c + 1 := by intro e; subst n; contradiction
        omega
      cases h : predecessor ok c with
      | none =>
        rw [h] at ih
        exact fun n hn hit => ih n (lower n hn hit) hit
      | some d =>
        rw [h] at ih
        obtain ⟨hd, hit, maxd⟩ := ih
        exact ⟨by omega, hit, fun n hn a => maxd n (lower n hn a) a⟩

def common (xs : List Coverage) (d : Nat) : Prop :=
  ∀ ok ∈ xs, ok d = true

/-- Each component sees the same cap in a single pass. -/
def onePass (cap : Nat) : List Coverage → Option Nat
  | [] => some cap
  | ok :: rest =>
    match predecessor ok cap, onePass cap rest with
    | some a, some b => some (min a b)
    | _, _ => none

/-- A pass gives an upper bound. Only a fixed point certifies membership. -/
def PassLaw (xs : List Coverage) (cap : Nat) : Option Nat → Prop
  | none => ∀ n, n ≤ cap → ¬ common xs n
  | some d => d ≤ cap ∧ (d = cap → common xs d) ∧
              ∀ n, n ≤ cap → common xs n → n ≤ d

theorem pass_bounds (xs : List Coverage) (cap : Nat) :
    PassLaw xs cap (onePass cap xs) := by
  induction xs with
  | nil =>
    exact ⟨Nat.le_refl _, fun _ => by simp [common], fun _ h _ => h⟩
  | cons ok rest ih =>
    have hp := predecessor_exact ok cap
    rw [onePass]
    cases ha : predecessor ok cap with
    | none =>
      rw [ha] at hp
      exact fun n hn hit => hp n hn (hit ok (by simp))
    | some a =>
      rw [ha] at hp
      obtain ⟨ale, ahit, amax⟩ := hp
      cases hb : onePass cap rest with
      | none =>
        rw [hb] at ih
        exact fun n hn hit => ih n hn (fun t ht => hit t (List.mem_cons_of_mem _ ht))
      | some b =>
        rw [hb] at ih
        obtain ⟨ble, beq, bmax⟩ := ih
        refine ⟨by omega, ?_, ?_⟩
        · intro fixed t ht
          rcases List.mem_cons.mp ht with eq | mem
          · rw [eq, show min a b = a by omega]
            exact ahit
          · rw [show min a b = b by omega]
            exact beq (by omega) t mem
        · intro n hn hit
          have ha' := amax n hn (hit ok (by simp))
          have hb' := bmax n hn (fun t ht => hit t (List.mem_cons_of_mem _ ht))
          omega

/-- Fuel is a structural termination argument. At most cap + 1 passes suffice. -/
def descend (xs : List Coverage) : Nat → Nat → Option Nat
  | 0, _ => none
  | fuel + 1, cap =>
    match onePass cap xs with
    | none => none
    | some d => if d = cap then some d else descend xs fuel d

theorem descend_exact (xs : List Coverage) (fuel cap : Nat) (enough : cap < fuel) :
    Best (common xs) cap (descend xs fuel cap) := by
  induction fuel generalizing cap with
  | zero => omega
  | succ fuel ih =>
    have hp := pass_bounds xs cap
    rw [descend]
    cases ha : onePass cap xs with
    | none =>
      rw [ha] at hp
      exact hp
    | some d =>
      rw [ha] at hp
      obtain ⟨hd, heq, hmax⟩ := hp
      change Best _ _ (if d = cap then some d else descend xs fuel d)
      split
      · exact ⟨hd, heq (by assumption), hmax⟩
      · have tail := ih d (by omega)
        cases hb : descend xs fuel d with
        | none =>
          rw [hb] at tail
          exact fun n hn hit => tail n (hmax n hn hit) hit
        | some b =>
          rw [hb] at tail
          obtain ⟨ble, valid, biggest⟩ := tail
          exact ⟨Nat.le_trans ble hd, valid, fun n hn hit => biggest n (hmax n hn hit) hit⟩

/-- Exact identity within the frozen deployment. A lossy hash is insufficient. -/
structure Context where
  scope : Nat
  model : Nat
  numericalLineage : Nat
  epoch : Nat
  deriving DecidableEq

structure Position where
  logical : Nat
  token : Nat
  media : Option Nat
  deriving DecidableEq

/-- Each rank and state component can require a different generation and layout. -/
structure Need where
  rank : Nat
  component : Nat
  generation : Nat
  layout : Nat
  deriving DecidableEq

structure Record where
  need : Need
  context : Context
  depth : Nat
  history : List Position
  ready : Bool
  deriving DecidableEq

structure Query where
  context : Context
  input : List Position
  first : Need
  others : List Need

def Query.needs (q : Query) := q.first :: q.others

/-- Relational specification for a direct, compatible local witness per need. -/
def Eligible (q : Query) (db : List Record) (d : Nat) : Prop :=
  d ≤ q.input.length ∧ ∀ n ∈ q.needs, ∃ w ∈ db,
    w.need = n ∧ w.context = q.context ∧ w.depth = d ∧
    w.history = q.input.take d ∧ w.ready = true

/-- A reference lookup checks full records even when an index suggested a match. -/
def hits (q : Query) (db : List Record) (n : Need) : Coverage :=
  fun d => decide (Record.mk n q.context d (q.input.take d) true ∈ db)

def masks (q : Query) (db : List Record) : List Coverage :=
  q.needs.map (hits q db)

theorem coverage_correct (q : Query) (db : List Record) (d : Nat) :
    Eligible q db d ↔ d ≤ q.input.length ∧ common (masks q db) d := by
  constructor
  · rintro ⟨len, h⟩
    refine ⟨len, ?_⟩
    intro test mem
    obtain ⟨n, hn, rfl⟩ := List.mem_map.mp mem
    obtain ⟨w, hw, hneed, hc, hdepth, hh, hr⟩ := h n hn
    cases w
    simp only [hits, decide_eq_true_eq]
    simp only at hneed hc hdepth hh hr
    rw [← hneed, ← hc, ← hh, ← hdepth, ← hr]
    exact hw
  · rintro ⟨len, h⟩
    refine ⟨len, ?_⟩
    intro n hn
    have mem := h (hits q db n) (List.mem_map.mpr ⟨n, hn, rfl⟩)
    simp only [hits, decide_eq_true_eq] at mem
    exact ⟨_, mem, rfl, rfl, rfl, rfl, rfl⟩

def restart (q : Query) (db : List Record) (cap : Nat) : Option Nat :=
  let c := min cap q.input.length
  descend (masks q db) (c + 1) c

/-- KV-01. The deepest jointly eligible boundary, or a certified miss. -/
theorem restart_exact (q : Query) (db : List Record) (cap : Nat) :
    Best (Eligible q db) cap (restart q db cap) := by
  let c := min cap q.input.length
  have result : Best (common (masks q db)) c (restart q db cap) :=
    descend_exact _ (c+1) c (Nat.lt_succ_self _)
  cases eq : restart q db cap with
  | none =>
    rw [eq] at result
    intro n hn he
    obtain ⟨hl, hm⟩ := (coverage_correct q db n).mp he
    exact result n (by unfold c; omega) hm
  | some d =>
    rw [eq] at result
    obtain ⟨hd, hit, hmax⟩ := result
    unfold c at hd
    refine ⟨by omega, (coverage_correct q db d).mpr ⟨by omega, hit⟩, ?_⟩
    intro n hn he
    obtain ⟨hl, hm⟩ := (coverage_correct q db n).mp he
    exact hmax n (by unfold c; omega) hm

/-- Byte addresses in a single arena. The reserved parent stops at base. -/
def address (base stride child lane : Nat) : Nat := base + child * stride + lane

theorem before_next (base stride child lane : Nat) (inside : lane < stride) :
    address base stride child lane < base + (child + 1) * stride := by
  rw [Nat.add_mul, Nat.one_mul]
  unfold address
  omega

/-- KV-02. Every private byte avoids the parent and has exactly one child and lane. -/
theorem tail_partition (base stride count capacity child lane : Nat)
    (charged : base + count * stride ≤ capacity)
    (owner : child < count) (inside : lane < stride) :
    base ≤ address base stride child lane ∧
    address base stride child lane < capacity ∧
    ∀ other k, other < count → k < stride →
      address base stride child lane = address base stride other k →
      child = other ∧ lane = k := by
  have stop := before_next base stride child lane inside
  have bound := Nat.mul_le_mul_right stride (show child + 1 ≤ count from owner)
  refine ⟨by unfold address; omega, by omega, ?_⟩
  intro other k _ hk eq
  have otherStop := before_next base stride other k hk
  have same : child = other := by
    rcases Nat.lt_trichotomy child other with h | h | h
    · have hlt := Nat.mul_le_mul_right stride (show child + 1 ≤ other from h)
      unfold address at *
      omega
    · exact h
    · have hlt := Nat.mul_le_mul_right stride (show other + 1 ≤ child from h)
      unfold address at *
      omega
  subst other
  unfold address at eq
  exact ⟨rfl, by omega⟩

namespace Controls

/-- The two sparse components from the v0.5 restart exercise. -/
def sparse : List Coverage :=
  [fun _ => true, fun d => decide (d ∈ [0,4,12]), fun d => decide (d ∈ [0,4,8])]

theorem hole :
    onePass 12 sparse = some 8 ∧ ¬ common sparse 8 ∧ descend sparse 13 12 = some 4 := by
  refine ⟨by decide, ?_, by decide⟩
  intro h
  have bad := h (fun d => decide (d ∈ [0,4,12])) (List.mem_cons_of_mem _ (List.mem_cons_self ..))
  exact Bool.false_ne_true bad

def a : Need := ⟨0, 3, 5, 1⟩
def b : Need := ⟨1, 3, 6, 1⟩
def q : Query := ⟨⟨11,22,33,44⟩, [⟨0,70,none⟩, ⟨1,80,some 2⟩], a, [b]⟩
def row (n : Need) : Record := ⟨n,q.context,2,q.input,true⟩

theorem both_ranks : restart q [row a, row b] 2 = some 2 := by decide

theorem reject_partial :
    restart q [row a] 2 = none ∧
    restart q [row a, { row b with ready := false }] 2 = none ∧
    restart q [row a, row { b with generation := 5 }] 2 = none ∧
    restart q [row a, { row b with context := { q.context with scope := 12 } }] 2 = none ∧
    restart q [row a, { row b with history := [⟨0,70,none⟩, ⟨1,80,some 3⟩] }] 2 = none ∧
    restart q [row a, row b] 1 = none := by decide

theorem exact_end : address 8 4 1 3 + 1 = 16 := by decide

/-- Permitting lane = stride would make one sibling's byte equal the next sibling's. -/
theorem lane_overrun : address 8 4 0 4 = address 8 4 1 0 := by decide

end Controls
end SpecRuntime.KVCache
