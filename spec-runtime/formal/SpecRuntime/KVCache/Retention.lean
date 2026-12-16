import SpecRuntime.KVCache.Prefix

/-! KV-03. Choose a withdrawal on one frozen local directory, without granting
permission to evict, issue or free a physical range. -/
namespace SpecRuntime.KVCache.Retention

/-- An ID denotes one disjoint range, at one generation, on one rank and tier.
An indexed range is readable. Its protection only constrains withdrawal. -/
structure Range where
  pool : Nat
  bytes : Nat
  positive : 0 < bytes
  evictable : Bool

abbrev Directory := Nat → Option Range
abbrev Withdrawal := List Nat

structure Alternative where
  depth : Nat
  dependencies : List Nat

structure Waiter where
  cap : Nat
  offers : List Alternative

structure Deficit where
  pool : Nat
  bytes : Nat

/-- The coordinator has checked the provenance and completeness of each
offered alternative. Two alternatives at a depth need not use the same IDs. -/
def Supported (db : Directory) (out : Withdrawal) (q : Waiter) (d : Nat) : Prop :=
  ∃ a ∈ q.offers, a.depth = d ∧ (a.depth = 0 ∨ a.dependencies ≠ []) ∧
    ∀ k ∈ a.dependencies, (∃ r, db k = some r) ∧ k ∉ out

def available (db : Directory) (out : Withdrawal) (q : Waiter) : Coverage :=
  fun d => q.offers.any fun a => decide (a.depth = d) &&
    (decide (a.depth = 0) || decide (a.dependencies ≠ [])) &&
    a.dependencies.all (fun k => (db k).isSome && decide (k ∉ out))

def deepest (db : Directory) (out : Withdrawal) (q : Waiter) : Option Nat :=
  predecessor (available db out q) q.cap

theorem available_iff (db : Directory) (out : Withdrawal) (q : Waiter) (d : Nat) :
    available db out q d = true ↔ Supported db out q d := by
  simp [available, Supported, List.any_eq_true, List.all_eq_true, Option.isSome_iff_exists, and_assoc]

theorem deepest_exact (db : Directory) (out : Withdrawal) (q : Waiter) :
    Best (Supported db out q) q.cap (deepest db out q) := by
  have h := predecessor_exact (available db out q) q.cap
  have same : (fun d => available db out q d = true) = Supported db out q :=
    funext fun d => propext (available_iff db out q d)
  rw [same] at h
  exact h

theorem supported_before (db : Directory) (small big : Withdrawal)
    (inc : ∀ i ∈ small, i ∈ big) (q : Waiter) (d : Nat)
    (h : Supported db big q d) : Supported db small q d := by
  obtain ⟨a, ha, e, valid, present⟩ := h
  exact ⟨a, ha, e, valid, fun k hk =>
    ⟨(present k hk).1, fun hs => (present k hk).2 (inc k hs)⟩⟩

/-- Any successful plan after more removals has an at-least-as-deep
predecessor on the earlier snapshot. An absent plan is distinct from zero. -/
theorem removal_bound (db : Directory) (small big : Withdrawal)
    (inc : ∀ i ∈ small, i ∈ big) (q : Waiter) (d : Nat)
    (hit : deepest db big q = some d) :
    ∃ b, deepest db small q = some b ∧ d ≤ b := by
  have h := deepest_exact db big q
  rw [hit] at h
  obtain ⟨hd, ok, _⟩ := h
  have prior := supported_before db small big inc q d ok
  have base := deepest_exact db small q
  cases e : deepest db small q with
  | none => rw [e] at base; exact False.elim (base d hd prior)
  | some b => rw [e] at base; exact ⟨b, rfl, base.2.2 d hd prior⟩

/-- A declarative witness for each waiting instance and an exact, unsaturated
loss. No independence or contiguity of the support sets is assumed. -/
def Replay (db : Directory) (out : Withdrawal) : List Waiter → Nat → Prop
  | [], cost => cost = 0
  | q :: qs, cost => ∃ b a delta rest,
      Best (Supported db [] q) q.cap (some b) ∧
      Best (Supported db out q) q.cap (some a) ∧
      a + delta = b ∧ Replay db out qs rest ∧ cost = delta + rest

def loss (db : Directory) (out : Withdrawal) : List Waiter → Option Nat
  | [] => some 0
  | q :: qs => do
      let b ← deepest db [] q
      let a ← deepest db out q
      let rest ← loss db out qs
      pure ((b - a) + rest)

theorem deepest_some_iff (db : Directory) (out : Withdrawal) (q : Waiter) (d : Nat) :
    deepest db out q = some d ↔ Best (Supported db out q) q.cap (some d) := by
  have h := deepest_exact db out q
  constructor
  · intro e; rwa [e] at h
  · rintro ⟨hd, hit, top⟩
    cases e : deepest db out q with
    | none => rw [e] at h; exact False.elim (h d hd hit)
    | some b =>
      rw [e] at h
      exact congrArg some (Nat.le_antisymm (top b h.1 h.2.1) (h.2.2 d hd hit))

theorem loss_exact (db : Directory) (out : Withdrawal) (qs : List Waiter) (cost : Nat) :
    loss db out qs = some cost ↔ Replay db out qs cost := by
  induction qs generalizing cost with
  | nil => simp [loss, Replay, eq_comm]
  | cons q qs ih =>
    rw [loss, Replay]
    simp only [bind, Option.bind_eq_some_iff, pure, Option.some.injEq]
    constructor
    · rintro ⟨b, hb, a, ha, rest, hr, rfl⟩
      obtain ⟨b', h', le⟩ := removal_bound db [] out (by simp) q a ha
      rw [hb] at h'
      cases h'
      exact ⟨b, a, b-a, rest, (deepest_some_iff ..).mp hb, (deepest_some_iff ..).mp ha,
        by omega, (ih rest).mp hr, rfl⟩
    · rintro ⟨b, a, delta, rest, hb, ha, e, hr, rfl⟩
      refine ⟨b, (deepest_some_iff ..).mpr hb, a, (deepest_some_iff ..).mpr ha,
        rest, (ih rest).mpr hr, ?_⟩
      have : b - a = delta := by omega
      rw [this]

/-- Count a physical ID once even if it is named through several aliases. -/
def distinctIDs : Withdrawal → Withdrawal
  | [] => []
  | k :: tail =>
    if k ∈ tail then distinctIDs tail else k :: distinctIDs tail

theorem distinct_mem (out : Withdrawal) (k : Nat) :
    k ∈ distinctIDs out ↔ k ∈ out := by
  induction out with
  | nil => simp [distinctIDs]
  | cons i tail ih =>
    rw [distinctIDs]
    split
    · rename_i h
      rw [ih, List.mem_cons]
      exact ⟨Or.inr, fun p => p.elim (fun e => e.symm ▸ h) id⟩
    · simp [ih]

theorem distinct_counted_once (out : Withdrawal) : (distinctIDs out).Nodup := by
  induction out with
  | nil => exact List.nodup_nil
  | cons i tail ih =>
    rw [distinctIDs]
    split
    · exact ih
    · exact List.nodup_cons.mpr ⟨fun h => by
        have := (distinct_mem tail i).mp h
        contradiction, ih⟩

def contribution (db : Directory) (pool k : Nat) : Nat :=
  match db k with
  | some r => if r.pool = pool then r.bytes else 0
  | none => 0

def bytesOn (db : Directory) (out : Withdrawal) (pool : Nat) : Nat :=
  ((distinctIDs out).map (contribution db pool)).sum

def Admissible (db : Directory) (needs : List Deficit) (out : Withdrawal) : Prop :=
  (∀ k ∈ out, ∃ r, db k = some r ∧ r.evictable = true) ∧
  ∀ c ∈ needs, c.bytes ≤ bytesOn db out c.pool

def allowed (db : Directory) (needs : List Deficit) (out : Withdrawal) : Bool :=
  out.all (fun k => (db k).any (fun r => r.evictable)) &&
    needs.all (fun c => decide (c.bytes ≤ bytesOn db out c.pool))

theorem allowed_exact (db : Directory) (needs : List Deficit) (out : Withdrawal) :
    allowed db needs out = true ↔ Admissible db needs out := by
  simp [allowed, Admissible, List.all_eq_true, Option.any_eq_true]

def score (db : Directory) (needs : List Deficit) (qs : List Waiter)
    (out : Withdrawal) : Option Nat :=
  if allowed db needs out then loss db out qs else none

def Feasible (db : Directory) (needs : List Deficit) (qs : List Waiter)
    (out : Withdrawal) (cost : Nat) : Prop :=
  Admissible db needs out ∧ Replay db out qs cost

theorem score_exact (db : Directory) (needs : List Deficit) (qs : List Waiter)
    (out : Withdrawal) (cost : Nat) :
    score db needs qs out = some cost ↔ Feasible db needs qs out cost := by
  simp [score, Feasible, ← allowed_exact, ← loss_exact]

/-- Search the concrete menu in order. A tie keeps its first occurrence. -/
def choose (price : Withdrawal → Option Nat) :
    List Withdrawal → Option (Withdrawal × Nat)
  | [] => none
  | x :: xs =>
    let tail := choose price xs
    match price x, tail with
    | none, _ => tail
    | some c, none => some (x, c)
    | some c, some (y, b) => if c ≤ b then some (x, c) else some (y, b)

def Minimum (eligible : Withdrawal → Nat → Prop) (menu : List Withdrawal) :
    Option (Withdrawal × Nat) → Prop
  | none => ∀ x ∈ menu, ∀ c, ¬ eligible x c
  | some (x, c) => x ∈ menu ∧ eligible x c ∧ ∀ y ∈ menu, ∀ b, eligible y b → c ≤ b

/-- The order on competing prices is independent of how each one was computed. -/
theorem choose_min (price : Withdrawal → Option Nat) (menu : List Withdrawal) :
    Minimum (fun x c => price x = some c) menu (choose price menu) := by
  induction menu with
  | nil => simp [choose, Minimum]
  | cons x xs ih =>
    rw [choose]
    cases r : choose price xs with
    | none =>
      rw [r] at ih
      cases h : price x with
      | none =>
        intro y hy n hn
        rcases List.mem_cons.mp hy with rfl | m
        · rw [h] at hn; contradiction
        · exact ih y m n hn
      | some c =>
        refine ⟨List.mem_cons_self, h, ?_⟩
        intro y hy n hn
        rcases List.mem_cons.mp hy with rfl | m
        · rw [h] at hn; cases hn; exact Nat.le_refl _
        · exact False.elim (ih y m n hn)
    | some pair =>
      obtain ⟨y, b⟩ := pair
      rw [r] at ih
      obtain ⟨hy, hb, best⟩ := ih
      cases h : price x with
      | none =>
        refine ⟨List.mem_cons_of_mem _ hy, hb, ?_⟩
        intro z hz n hn
        rcases List.mem_cons.mp hz with rfl | m
        · rw [h] at hn; contradiction
        · exact best z m n hn
      | some c =>
        by_cases le : c ≤ b
        · simp only [if_pos le]
          refine ⟨List.mem_cons_self, h, ?_⟩
          intro z hz n hn
          rcases List.mem_cons.mp hz with rfl | m
          · rw [h] at hn; cases hn; exact Nat.le_refl _
          · exact Nat.le_trans le (best z m n hn)
        · simp only [if_neg le]
          refine ⟨List.mem_cons_of_mem _ hy, hb, ?_⟩
          intro z hz n hn
          rcases List.mem_cons.mp hz with rfl | m
          · rw [h] at hn; cases hn; omega
          · exact best z m n hn

/-- KV-03. A least-loss feasible offered withdrawal, or certified absence
of such an offer. This theorem concerns a menu, never future arrivals. -/
theorem select_exact (db : Directory) (needs : List Deficit) (qs : List Waiter)
    (menu : List Withdrawal) :
    Minimum (Feasible db needs qs) menu (choose (score db needs qs) menu) := by
  have same : (fun x c => score db needs qs x = some c) = Feasible db needs qs :=
    funext fun x => funext fun c => propext (score_exact db needs qs x c)
  rw [← same]
  exact choose_min _ _

theorem no_choice_iff (db : Directory) (needs : List Deficit) (qs : List Waiter)
    (menu : List Withdrawal) :
    choose (score db needs qs) menu = none ↔
      ∀ x ∈ menu, ∀ c, ¬ Feasible db needs qs x c := by
  have h := select_exact db needs qs menu
  constructor
  · intro e; rw [e] at h; exact h
  · intro impossible
    cases e : choose (score db needs qs) menu with
    | none => rfl
    | some p =>
      obtain ⟨x, c⟩ := p
      rw [e] at h
      exact False.elim (impossible x h.1 c h.2.1)

namespace Controls

/-- IDs 1 and 3 are private snapshots. IDs 2 and 4 are private final pages.
ID 5 is shared and pinned. ID 6 lives in a separate pool. -/
def db : Directory
  | 1 | 3 => some ⟨0, 3, by decide, true⟩
  | 2 | 4 => some ⟨0, 2, by decide, true⟩
  | 5 => some ⟨0, 8, by decide, false⟩
  | 6 => some ⟨1, 7, by decide, true⟩
  | _ => none

def a : Waiter := ⟨4, [⟨4, [5, 1, 2]⟩, ⟨0, []⟩]⟩
def b : Waiter := ⟨4, [⟨4, [5, 3, 4]⟩, ⟨0, []⟩]⟩
def need : List Deficit := [⟨0, 5⟩]

theorem equal_bytes :
    bytesOn db [1, 4] 0 = 5 ∧ bytesOn db [1, 2] 0 = 5 ∧
    score db need [a, b] [1, 4] = some 8 ∧
    score db need [a, b] [1, 2] = some 4 ∧
    choose (score db need [a, b]) [[1, 4], [1, 2]] = some ([1, 2], 4) := by decide

theorem alias_rank_pin :
    bytesOn db [1, 1] 0 = 3 ∧ allowed db need [1, 1] = false ∧
    allowed db need [6] = false ∧ allowed db need [5] = false ∧
    allowed db need [1, 2, 99] = false ∧
    allowed db [⟨0, 5⟩, ⟨1, 7⟩] [1, 2, 6] = true ∧
    allowed db [⟨0, 5⟩, ⟨1, 7⟩] [1, 2, 3, 4] = false := by decide

def noCold : Waiter := ⟨4, [⟨4, [5, 1, 2]⟩]⟩

theorem no_implicit_replay :
    score db need [noCold] [3, 4] = some 0 ∧
    choose (score db need [noCold]) [[1, 4], [1, 2]] = none ∧
    deepest db [] ⟨4, [⟨4, []⟩, ⟨2, [99]⟩]⟩ = none := by decide

/-- Removing either backing copy leaves the other. Removing both loses
the depth. Adding two independently calculated losses gives zero. -/
def alternatives : Waiter := ⟨4, [⟨7, [5]⟩, ⟨4, [5, 1]⟩, ⟨4, [5, 3]⟩, ⟨1, [5]⟩]⟩

theorem joint_loss :
    loss db [1] [alternatives] = some 0 ∧
    loss db [3] [alternatives] = some 0 ∧
    loss db [1, 3] [alternatives] = some 3 ∧
    deepest db [1, 3] alternatives = some 1 := by decide

theorem first_tie :
    choose (score db need [a, b]) [[3, 4], [1, 2]] = some ([3, 4], 4) := by decide

end Controls
end SpecRuntime.KVCache.Retention
