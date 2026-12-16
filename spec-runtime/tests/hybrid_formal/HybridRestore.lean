import SpecRuntime.KVCache.Prefix
import SpecRuntime.KVCache.Retention
import SpecRuntime.Lifecycle.JointRelease
import SpecRuntime.Speculation.Adaptive

/-! Proposed Lean 4 formalizations for multi-tier hybrid restore planning,
    SWA vs full-KV hole semantics, frozen-snapshot inverse-index equivalence to
    KV-03, KV-03 x BRG-02 live-obligation non-eviction, exact integer Landlord
    credit aging, FCFS max-TTFT chunk-yield guard, and coupled hybrid
    speculative replay/rejection.

    Candidate formalization outside the locked `formal/` review baseline.
    Every theorem compiles under Lean 4.24.0 with `-DwarningAsError=true` and
    replays through `tools/verify/Replay.lean` with no extra axioms. -/
namespace SpecRuntime.HybridFormal

open SpecRuntime
open SpecRuntime.KVCache
open SpecRuntime.KVCache.Retention
open SpecRuntime.Lifecycle.Joint

/-! =========================================================================
    HYB-01: Multi-tier hybrid restore planning & SWA vs full-KV holes
    ========================================================================= -/

/-- A single matched prefix path with full causal KV, sparse recurrent
    checkpoints, and optional sliding-window attention (width w blocks). -/
structure HybridPath where
  fullKV : Nat → Bool
  recurrent : Nat → Bool
  swa : Nat → Bool
  swaWindow : Option Nat

/-- Full causal attention requires every block 1..p to be present. -/
def FullContinuous (P : HybridPath) (p : Nat) : Prop :=
  ∀ b, 1 ≤ b → b ≤ p → P.fullKV b = true

/-- SWA of width w requires blocks in the trailing window [max(1, p+1-w), p],
    equivalently all b with 1 ≤ b ≤ p and p < b + w. -/
def SwaWindowIntact (P : HybridPath) (p : Nat) : Prop :=
  match P.swaWindow with
  | none => True
  | some w => ∀ b, 1 ≤ b → b ≤ p → p < b + w → P.swa b = true

/-- A depth p is structurally eligible on P if p = 0 (explicit cold start) or
    all three hybrid layer conditions hold at p. -/
def PathEligible (P : HybridPath) (p : Nat) : Prop :=
  p = 0 ∨ (FullContinuous P p ∧ P.recurrent p = true ∧ SwaWindowIntact P p)

/-- A hole in full causal KV at h (1 ≤ h ≤ p) invalidates every depth p ≥ h. -/
theorem full_hole_kills_deeper (P : HybridPath) (h p : Nat)
    (h1 : 1 ≤ h) (hle : h ≤ p) (hole : P.fullKV h = false) :
    ¬ PathEligible P p := by
  intro elig
  rcases elig with rfl | ⟨fc, _, _⟩
  · omega
  · have := fc h h1 hle
    rw [hole] at this
    contradiction

def swaWindowOk (P : HybridPath) (p : Nat) : Bool :=
  match P.swaWindow with
  | none => true
  | some w =>
    (List.range p).all fun i =>
      let b := i + 1
      if p < b + w then P.swa b else true

theorem swaWindowOk_iff (P : HybridPath) (p : Nat) :
    swaWindowOk P p = true ↔ SwaWindowIntact P p := by
  unfold swaWindowOk SwaWindowIntact
  cases hw : P.swaWindow with
  | none => simp
  | some w =>
    simp only [List.all_eq_true, List.mem_range]
    constructor
    · intro h b hb1 hbp hlt
      have hi := h (b - 1) (by omega)
      have hsub : b - 1 + 1 = b := by omega
      rw [hsub, if_pos hlt] at hi
      exact hi
    · intro h i hi
      by_cases hlt : p < i + 1 + w
      · rw [if_pos hlt]
        exact h (i + 1) (by omega) (by omega) hlt
      · rw [if_neg hlt]

/-- Service time at depth p on one replica: transfer + remaining prefill. -/
def serviceCost (transfer prefill : Nat → Nat) (p : Nat) : Nat :=
  transfer p + prefill p

/-- Linear single-path scan from depth 1 up to maxDepth, terminating immediately
    at the first full-KV hole while continuing past missing intermediate
    recurrent checkpoints or SWA-invalidated depths. -/
def scanLoop (P : HybridPath) (transfer prefill : Nat → Nat) (maxDepth : Nat) :
    Nat → Nat → Nat → Nat
  | 0, _, bestP => bestP
  | fuel + 1, cur, bestP =>
    if cur > maxDepth then bestP
    else if P.fullKV cur = false then bestP
    else
      let nextBest :=
        if P.recurrent cur && swaWindowOk P cur &&
           serviceCost transfer prefill cur < serviceCost transfer prefill bestP
        then cur else bestP
      scanLoop P transfer prefill maxDepth fuel (cur + 1) nextBest

def scanBestPlan (P : HybridPath) (transfer prefill : Nat → Nat) (maxDepth : Nat) : Nat :=
  scanLoop P transfer prefill maxDepth maxDepth 1 0

private theorem scanLoop_invariant (P : HybridPath) (transfer prefill : Nat → Nat)
    (maxDepth fuel cur bestP : Nat)
    (hcur : 1 ≤ cur)
    (hfuel : cur + fuel = maxDepth + 1)
    (hfc : ∀ b, 1 ≤ b → b < cur → P.fullKV b = true)
    (hbestLe : bestP ≤ maxDepth)
    (hbestElig : PathEligible P bestP)
    (hbestMin : ∀ p, p < cur → PathEligible P p →
      serviceCost transfer prefill bestP ≤ serviceCost transfer prefill p) :
    let res := scanLoop P transfer prefill maxDepth fuel cur bestP
    res ≤ maxDepth ∧ PathEligible P res ∧
    ∀ p, p ≤ maxDepth → PathEligible P p →
      serviceCost transfer prefill res ≤ serviceCost transfer prefill p := by
  induction fuel generalizing cur bestP with
  | zero =>
    have hgt : cur = maxDepth + 1 := by omega
    simp only [scanLoop]
    refine ⟨hbestLe, hbestElig, ?_⟩
    intro p hp helig
    exact hbestMin p (by omega) helig
  | succ f ih =>
    have hle : cur ≤ maxDepth := by omega
    simp only [scanLoop, show ¬ (cur > maxDepth) by omega, ↓reduceIte]
    cases hkv : P.fullKV cur with
    | false =>
      simp only [↓reduceIte]
      refine ⟨hbestLe, hbestElig, ?_⟩
      intro p hp helig
      by_cases hlt : p < cur
      · exact hbestMin p hlt helig
      · exact False.elim (full_hole_kills_deeper P cur p hcur (by omega) hkv helig)
    | true =>
      simp only [Bool.true_eq_false, ↓reduceIte]
      have hfcCur : FullContinuous P cur := by
        intro b hb1 hbc
        by_cases heq : b = cur
        · rw [heq]; exact hkv
        · exact hfc b hb1 (by omega)
      have hfcNext : ∀ b, 1 ≤ b → b < cur + 1 → P.fullKV b = true := by
        intro b hb1 hlt
        exact hfcCur b hb1 (by omega)
      by_cases hcond : (P.recurrent cur && swaWindowOk P cur &&
          decide (serviceCost transfer prefill cur < serviceCost transfer prefill bestP)) = true
      · simp only [hcond, ↓reduceIte]
        simp only [Bool.and_eq_true, decide_eq_true_eq] at hcond
        obtain ⟨⟨hrec, hswa⟩, hltCost⟩ := hcond
        have hcurElig : PathEligible P cur :=
          Or.inr ⟨hfcCur, hrec, (swaWindowOk_iff P cur).mp hswa⟩
        apply ih (cur + 1) cur (by omega) (by omega) hfcNext hle hcurElig
        intro p hp helig
        by_cases hpeq : p = cur
        · rw [hpeq]; exact Nat.le_refl _
        · have hprev := hbestMin p (by omega) helig
          omega
      · simp only [hcond, Bool.false_eq_true, ↓reduceIte]
        apply ih (cur + 1) bestP (by omega) (by omega) hfcNext hbestLe hbestElig
        intro p hp helig
        by_cases hpeq : p = cur
        · subst hpeq
          rcases helig with hzero | ⟨_, hrec, hswa⟩
          · omega
          · have hswaB := (swaWindowOk_iff P p).mpr hswa
            by_cases hltCost : serviceCost transfer prefill p < serviceCost transfer prefill bestP
            · exfalso
              apply hcond
              simp [hrec, hswaB, hltCost]
            · omega
        · exact hbestMin p (by omega) helig

/-- HYB-01a: The linear single-path scan (stopping at the first full-KV hole)
    returns a structurally eligible depth achieving the global minimum service
    cost transfer(p) + prefill(p) over all eligible depths up to maxDepth. -/
theorem scanBestPlan_exact (P : HybridPath) (transfer prefill : Nat → Nat) (maxDepth : Nat) :
    let best := scanBestPlan P transfer prefill maxDepth
    best ≤ maxDepth ∧ PathEligible P best ∧
    ∀ p, p ≤ maxDepth → PathEligible P p →
      serviceCost transfer prefill best ≤ serviceCost transfer prefill p := by
  unfold scanBestPlan
  apply scanLoop_invariant P transfer prefill maxDepth maxDepth 1 0
    (by omega) (by omega) (fun _ h1 h2 => by omega) (by omega) (Or.inl rfl)
  intro p hp _
  have : p = 0 := by omega
  rw [this]
  exact Nat.le_refl _

/-- Candidate replica for multi-replica backlog + restore routing. -/
structure ReplicaOffer where
  id : Nat
  backlog : Nat
  path : HybridPath
  transfer : Nat → Nat
  prefill : Nat → Nat
  maxDepth : Nat

def replicaCompletion (r : ReplicaOffer) (p : Nat) : Nat :=
  r.backlog + serviceCost r.transfer r.prefill p

def replicaBestDepth (r : ReplicaOffer) : Nat :=
  scanBestPlan r.path r.transfer r.prefill r.maxDepth

def replicaBestCompletion (r : ReplicaOffer) : Nat :=
  replicaCompletion r (replicaBestDepth r)

def selectReplica : List ReplicaOffer → Option (ReplicaOffer × Nat)
  | [] => none
  | r :: rs =>
    let cur := (r, replicaBestDepth r)
    match selectReplica rs with
    | none => some cur
    | some (bestR, bestP) =>
      if replicaCompletion r cur.2 ≤ replicaCompletion bestR bestP
      then some cur else some (bestR, bestP)

/-- HYB-01b: Replica routing minimizing backlog + scanBestPlan achieves the
    global minimum predicted completion time across every offered replica and
    every structurally eligible depth on that replica. -/
theorem selectReplica_exact (rs : List ReplicaOffer) (r : ReplicaOffer) (p : Nat)
    (h : selectReplica rs = some (r, p)) :
    r ∈ rs ∧ p ≤ r.maxDepth ∧ PathEligible r.path p ∧
    ∀ r' ∈ rs, ∀ p', p' ≤ r'.maxDepth → PathEligible r'.path p' →
      replicaCompletion r p ≤ replicaCompletion r' p' := by
  induction rs generalizing r p with
  | nil => simp [selectReplica] at h
  | cons x xs ih =>
    simp only [selectReplica] at h
    cases htail : selectReplica xs with
    | none =>
      rw [htail] at h
      cases h
      have hxs : xs = [] := by
        cases xs with
        | nil => rfl
        | cons y ys =>
          simp only [selectReplica] at htail
          cases hys : selectReplica ys with
          | none => rw [hys] at htail; cases htail
          | some pair =>
            obtain ⟨br', bp'⟩ := pair
            rw [hys] at htail
            by_cases hcmp : replicaCompletion y (replicaBestDepth y) ≤ replicaCompletion br' bp'
            · simp only [if_pos hcmp] at htail; cases htail
            · simp only [if_neg hcmp] at htail; cases htail
      subst hxs
      have hscan := scanBestPlan_exact x.path x.transfer x.prefill x.maxDepth
      refine ⟨List.mem_cons_self, hscan.1, hscan.2.1, ?_⟩
      intro r' hr' p' hp' helig'
      rcases List.mem_cons.mp hr' with rfl | hmem
      · unfold replicaCompletion replicaBestDepth
        have := hscan.2.2 p' hp' helig'
        omega
      · cases hmem
    | some pair =>
      obtain ⟨br, bp⟩ := pair
      rw [htail] at h
      have iht := ih br bp htail
      have hscan := scanBestPlan_exact x.path x.transfer x.prefill x.maxDepth
      by_cases hle : replicaCompletion x (replicaBestDepth x) ≤ replicaCompletion br bp
      · simp only [if_pos hle, Option.some.injEq, Prod.mk.injEq] at h
        obtain ⟨rfl, rfl⟩ := h
        refine ⟨List.mem_cons_self, hscan.1, hscan.2.1, ?_⟩
        intro r' hr' p' hp' helig'
        rcases List.mem_cons.mp hr' with rfl | hmem
        · unfold replicaCompletion replicaBestDepth
          have := hscan.2.2 p' hp' helig'
          omega
        · exact Nat.le_trans hle (iht.2.2.2 r' hmem p' hp' helig')
      · simp only [if_neg hle, Option.some.injEq, Prod.mk.injEq] at h
        obtain ⟨rfl, rfl⟩ := h
        refine ⟨List.mem_cons_of_mem _ iht.1, iht.2.1, iht.2.2.1, ?_⟩
        intro r' hr' p' hp' helig'
        rcases List.mem_cons.mp hr' with rfl | hmem
        · have hx := hscan.2.2 p' hp' helig'
          unfold replicaCompletion at hle ⊢
          unfold replicaBestDepth at hle
          omega
        · exact iht.2.2.2 r' hmem p' hp' helig'

/-! =========================================================================
    HYB-02: Frozen-snapshot inverse-index equivalence to KV-03 full scan
    ========================================================================= -/

/-- Inverse index: returns the list of alternative positions in q.offers that
    depend on physical range ID k. -/
def invIndex (q : Waiter) (k : Nat) : List Nat :=
  (List.range q.offers.length).filter fun idx =>
    match q.offers[idx]? with
    | some a => decide (k ∈ a.dependencies)
    | none => false

theorem invIndex_mem_iff (q : Waiter) (k idx : Nat) :
    idx ∈ invIndex q k ↔ ∃ a, q.offers[idx]? = some a ∧ k ∈ a.dependencies := by
  unfold invIndex
  simp only [List.mem_filter, List.mem_range]
  constructor
  · rintro ⟨hlt, hcond⟩
    cases hget : q.offers[idx]? with
    | none => rw [hget] at hcond; contradiction
    | some a =>
      rw [hget] at hcond
      simp only [decide_eq_true_eq] at hcond
      exact ⟨a, rfl, hcond⟩
  · rintro ⟨a, hget, hmem⟩
    have hlt : idx < q.offers.length :=
      Nat.lt_of_not_ge fun hge => by
        have hnone : q.offers[idx]? = none := List.getElem?_eq_none hge
        rw [hnone] at hget
        cases hget
    exact ⟨hlt, by rw [hget]; simp [hmem]⟩

/-- Set of alternative indices invalidated by withdrawal `out`, computed purely
    from the inverse index. -/
def invalidatedBy (q : Waiter) (out : Withdrawal) : List Nat :=
  out.flatMap (invIndex q)

theorem invalidatedBy_mem_iff (q : Waiter) (out : Withdrawal) (idx : Nat) :
    idx ∈ invalidatedBy q out ↔
      ∃ a, q.offers[idx]? = some a ∧ ∃ k ∈ out, k ∈ a.dependencies := by
  unfold invalidatedBy
  simp only [List.mem_flatMap, invIndex_mem_iff]
  constructor
  · rintro ⟨k, hk, a, hget, hdep⟩
    exact ⟨a, hget, k, hk, hdep⟩
  · rintro ⟨a, hget, k, hk, hdep⟩
    exact ⟨k, hk, a, hget, hdep⟩

/-- Pre-withdrawal static validity of alternative a on directory db. -/
def baseValid (db : Directory) (a : Alternative) : Bool :=
  (decide (a.depth = 0) || decide (a.dependencies ≠ [])) &&
  a.dependencies.all (fun k => (db k).isSome)

/-- Fast coverage evaluation using the inverse index rather than rescanning
    every alternative's dependencies against `out`. -/
def fastAvailable (db : Directory) (out : Withdrawal) (q : Waiter) : Coverage :=
  let dead := invalidatedBy q out
  fun d => (List.range q.offers.length).any fun idx =>
    match q.offers[idx]? with
    | some a => decide (a.depth = d) && baseValid db a && decide (idx ∉ dead)
    | none => false

/-- HYB-02a: Universal pointwise equivalence between the inverse-index coverage
    and KV-03's reference `Retention.available`. -/
theorem fastAvailable_eq_available (db : Directory) (out : Withdrawal) (q : Waiter) (d : Nat) :
    fastAvailable db out q d = Retention.available db out q d := by
  apply Bool.eq_iff_iff.mpr
  rw [Retention.available_iff]
  unfold fastAvailable Retention.Supported baseValid
  simp only [List.any_eq_true, List.mem_range]
  constructor
  · rintro ⟨idx, hlt, hmatch⟩
    cases hget : q.offers[idx]? with
    | none => rw [hget] at hmatch; contradiction
    | some a =>
      rw [hget] at hmatch
      simp only [Bool.and_eq_true, Bool.or_eq_true, decide_eq_true_eq,
        List.all_eq_true, Option.isSome_iff_exists] at hmatch
      obtain ⟨⟨hdepEq, ⟨hvalid, hpres⟩⟩, hnotDead⟩ := hmatch
      refine ⟨a, List.mem_of_getElem? hget, hdepEq, hvalid, ?_⟩
      intro k hk
      refine ⟨hpres k hk, ?_⟩
      intro hout
      apply hnotDead
      exact (invalidatedBy_mem_iff q out idx).mpr ⟨a, hget, k, hout, hk⟩
  · rintro ⟨a, haMem, hdepEq, hvalid, hall⟩
    obtain ⟨idx, hlt, hget⟩ := List.getElem_of_mem haMem
    have hgetOpt : q.offers[idx]? = some a := by
      rw [List.getElem?_eq_getElem hlt, hget]
    refine ⟨idx, hlt, ?_⟩
    rw [hgetOpt]
    simp only [Bool.and_eq_true, Bool.or_eq_true, decide_eq_true_eq,
      List.all_eq_true, Option.isSome_iff_exists]
    refine ⟨⟨hdepEq, ⟨hvalid, fun k hk => (hall k hk).1⟩⟩, ?_⟩
    intro hdead
    obtain ⟨a', hget', k, hout, hk'⟩ := (invalidatedBy_mem_iff q out idx).mp hdead
    rw [hgetOpt] at hget'
    cases hget'
    exact (hall k hk').2 hout

def fastDeepest (db : Directory) (out : Withdrawal) (q : Waiter) : Option Nat :=
  predecessor (fastAvailable db out q) q.cap

def fastLoss (db : Directory) (out : Withdrawal) : List Waiter → Option Nat
  | [] => some 0
  | q :: qs => do
      let b ← fastDeepest db [] q
      let a ← fastDeepest db out q
      let rest ← fastLoss db out qs
      pure ((b - a) + rest)

def fastScore (db : Directory) (needs : List Deficit) (qs : List Waiter)
    (out : Withdrawal) : Option Nat :=
  if allowed db needs out then fastLoss db out qs else none

theorem fastDeepest_eq_deepest (db : Directory) (out : Withdrawal) (q : Waiter) :
    fastDeepest db out q = Retention.deepest db out q := by
  unfold fastDeepest Retention.deepest
  have h : fastAvailable db out q = Retention.available db out q :=
    funext (fastAvailable_eq_available db out q)
  rw [h]

theorem fastLoss_eq_loss (db : Directory) (out : Withdrawal) (qs : List Waiter) :
    fastLoss db out qs = Retention.loss db out qs := by
  induction qs with
  | nil => rfl
  | cons q qs ih =>
    simp only [fastLoss, Retention.loss, fastDeepest_eq_deepest, ih]

/-- HYB-02b: Selecting via the snapshot inverse index returns the exact same
    winning withdrawal and loss (or refusal) as KV-03's full-scan reference on
    every directory, deficit list, queue and menu. -/
theorem fastSelect_eq_select (db : Directory) (needs : List Deficit) (qs : List Waiter)
    (menu : List Withdrawal) :
    choose (fastScore db needs qs) menu = choose (Retention.score db needs qs) menu := by
  have h : fastScore db needs qs = Retention.score db needs qs := by
    funext out
    simp only [fastScore, Retention.score, fastLoss_eq_loss]
  rw [h]

/-! =========================================================================
    HYB-03: Composition of KV-03 (Retention) with BRG-02 (JointRelease)
    ========================================================================= -/

/-- An allocation is live-bound in a JointState if any unrefunded OwnerRecord
    names it in its frozen obligations list. -/
def LiveBound {n : Nat} {Reader Resource : Type}
    (s : JointState n Reader Resource) (a : AllocationId n) : Prop :=
  ∃ c rec o, s.records c = some rec ∧ o ∈ rec.obligations ∧ o.alloc = a

/-- Synchronization contract between the physical Retention directory and the
    closed JointRelease state: any evictable directory range must neither be
    live-bound in any active OwnerRecord nor have any tracked reader (including
    reserved readers that could later become armed, armed readers, or active readers). -/
def DirectoryRespectsJoint {n : Nat} {Reader Resource : Type}
    (s : JointState n Reader Resource) (idMap : Nat → AllocationId n)
    (db : Directory) : Prop :=
  ∀ k r, db k = some r → r.evictable = true →
    ¬ LiveBound s (idMap k) ∧ ∀ tk, ¬ Memory.Tracked ((s.mem (idMap k)).use tk)

/-- HYB-03: Whenever the retention directory respects a JointReachable state,
    no withdrawal selected by KV-03 can evict any live OwnerRecord obligation,
    any tracked (including reserved) reader, or any outstanding (armed/reading)
    reader, and every evicted range corresponds to a reachable Memory state. -/
theorem retention_never_evicts_live_obligation {n : Nat} {Reader Resource : Type}
    [DecidableEq Reader]
    (s : JointState n Reader Resource) (reach : JointReachable s)
    (idMap : Nat → AllocationId n) (db : Directory)
    (hsync : DirectoryRespectsJoint s idMap db)
    (needs : List Deficit) (qs : List Waiter) (menu : List Withdrawal)
    (victims : Withdrawal) (cost : Nat)
    (hpick : choose (Retention.score db needs qs) menu = some (victims, cost)) :
    ∀ k ∈ victims,
      ¬ LiveBound s (idMap k) ∧
      (∀ tk, ¬ Memory.Tracked ((s.mem (idMap k)).use tk)) ∧
      (∀ tk, ¬ Memory.Outstanding (s.mem (idMap k)) tk) ∧
      Memory.Reachable (s.mem (idMap k)) := by
  have hinv := SpecRuntime.Lifecycle.Joint.jointInvariant reach
  have hmin := Retention.select_exact db needs qs menu
  rw [hpick] at hmin
  have hadm : Admissible db needs victims := hmin.2.1.1
  intro k hk
  obtain ⟨r, hdb, hev⟩ := hadm.1 k hk
  obtain ⟨hnotLive, hnotTracked⟩ := hsync k r hdb hev
  refine ⟨hnotLive, hnotTracked, ?_, hinv.1.memReach (idMap k)⟩
  intro tk hout
  apply hnotTracked tk
  rcases hout with harm | hread
  · simp [Memory.Tracked, harm]
  · simp [Memory.Tracked, hread]

/-! =========================================================================
    HYB-04: Exact cross-multiplied integer Landlord credit aging
    ========================================================================= -/

structure LandlordItem where
  id : Nat
  bytes : Nat
  positive : 0 < bytes
  credit : Nat

/-- Cross-multiplied credit/byte ordering: a.credit / a.bytes ≤ b.credit / b.bytes. -/
def RatioLe (a b : LandlordItem) : Prop :=
  a.credit * b.bytes ≤ b.credit * a.bytes

theorem ratioLe_refl (a : LandlordItem) : RatioLe a a := Nat.le_refl _

theorem ratioLe_trans {a b c : LandlordItem} (hab : RatioLe a b) (hbc : RatioLe b c) :
    RatioLe a c := by
  unfold RatioLe at *
  have hb : 0 < b.bytes := b.positive
  have h1 : a.credit * b.bytes * c.bytes ≤ b.credit * a.bytes * c.bytes :=
    Nat.mul_le_mul_right c.bytes hab
  have h2 : b.credit * c.bytes * a.bytes ≤ c.credit * b.bytes * a.bytes :=
    Nat.mul_le_mul_right a.bytes hbc
  have hmid : b.credit * a.bytes * c.bytes = b.credit * c.bytes * a.bytes := by
    rw [Nat.mul_assoc, Nat.mul_comm a.bytes c.bytes, ← Nat.mul_assoc]
  have hleft : a.credit * b.bytes * c.bytes = (a.credit * c.bytes) * b.bytes := by
    rw [Nat.mul_assoc, Nat.mul_comm b.bytes c.bytes, ← Nat.mul_assoc]
  have hright : c.credit * b.bytes * a.bytes = (c.credit * a.bytes) * b.bytes := by
    rw [Nat.mul_assoc, Nat.mul_comm b.bytes a.bytes, ← Nat.mul_assoc]
  have hcomb : (a.credit * c.bytes) * b.bytes ≤ (c.credit * a.bytes) * b.bytes := by
    rw [← hleft, ← hright]
    exact Nat.le_trans h1 (hmid ▸ h2)
  exact Nat.le_of_mul_le_mul_right hcomb hb

def pickMinRatio : List LandlordItem → Option LandlordItem
  | [] => none
  | x :: xs =>
    match pickMinRatio xs with
    | none => some x
    | some y => if x.credit * y.bytes ≤ y.credit * x.bytes then some x else some y

/-- Scaled Landlord credit update without division or floating-point rounding:
    multiplies credits by v.bytes so delta * x.bytes = v.credit * x.bytes. -/
def ageScaled (v x : LandlordItem) : Nat :=
  x.credit * v.bytes - v.credit * x.bytes

/-- HYB-04a: pickMinRatio returns a list member minimizing credit/byte. -/
theorem pickMinRatio_exact (xs : List LandlordItem) (v : LandlordItem)
    (h : pickMinRatio xs = some v) :
    v ∈ xs ∧ ∀ x ∈ xs, RatioLe v x := by
  induction xs generalizing v with
  | nil => simp [pickMinRatio] at h
  | cons a rest ih =>
    simp only [pickMinRatio] at h
    cases hr : pickMinRatio rest with
    | none =>
      rw [hr] at h
      cases h
      have hrest : rest = [] := by
        cases rest with
        | nil => rfl
        | cons b bs =>
          simp only [pickMinRatio] at hr
          cases hbs : pickMinRatio bs with
          | none => rw [hbs] at hr; cases hr
          | some y' =>
            rw [hbs] at hr
            by_cases hcmp : b.credit * y'.bytes ≤ y'.credit * b.bytes
            · simp only [if_pos hcmp] at hr; cases hr
            · simp only [if_neg hcmp] at hr; cases hr
      subst hrest
      exact ⟨List.mem_cons_self, fun x hx => by
        rcases List.mem_cons.mp hx with rfl | hmem
        · exact ratioLe_refl _
        · cases hmem⟩
    | some y =>
      rw [hr] at h
      have ihy := ih y hr
      by_cases hle : a.credit * y.bytes ≤ y.credit * a.bytes
      · simp only [if_pos hle, Option.some.injEq] at h
        subst h
        refine ⟨List.mem_cons_self, fun x hx => ?_⟩
        rcases List.mem_cons.mp hx with rfl | hmem
        · exact ratioLe_refl _
        · exact ratioLe_trans hle (ihy.2 x hmem)
      · simp only [if_neg hle, Option.some.injEq] at h
        subst h
        refine ⟨List.mem_cons_of_mem _ ihy.1, fun x hx => ?_⟩
        rcases List.mem_cons.mp hx with rfl | hmem
        · unfold RatioLe; omega
        · exact ihy.2 x hmem

/-- HYB-04b: Landlord aging never underflows any item's credit, zeroes the
    selected victim exactly, and leaves every strictly higher-ratio item with
    strictly positive remaining credit. -/
theorem landlord_step_safe (xs : List LandlordItem) (v : LandlordItem)
    (h : pickMinRatio xs = some v) :
    ageScaled v v = 0 ∧
    (∀ x ∈ xs, v.credit * x.bytes ≤ x.credit * v.bytes ∧
      ageScaled v x + v.credit * x.bytes = x.credit * v.bytes) ∧
    (∀ x ∈ xs, v.credit * x.bytes < x.credit * v.bytes → 0 < ageScaled v x) := by
  have hmin := (pickMinRatio_exact xs v h).2
  refine ⟨?_, ?_, ?_⟩
  · unfold ageScaled; omega
  · intro x hx
    have hle : v.credit * x.bytes ≤ x.credit * v.bytes := hmin x hx
    exact ⟨hle, by unfold ageScaled; omega⟩
  · intro x _ hlt
    unfold ageScaled; omega

/-! =========================================================================
    HYB-05: FCFS predicted-max-TTFT chunk-yield guard
    ========================================================================= -/

def fcfsMaxTTFT (c1 c2 warm arr : Nat) : Nat :=
  let r1 := c1 + c2
  let r2 := max arr r1 + warm - arr
  max r1 r2

def yieldMaxTTFT (c1 c2 warm arr : Nat) : Nat :=
  let warmEnd := max c1 arr + warm
  let r2 := warmEnd - arr
  let r1 := warmEnd + c2
  max r1 r2

def yieldGuard (c1 c2 warm arr : Nat) : Bool :=
  decide (yieldMaxTTFT c1 c2 warm arr ≤ fcfsMaxTTFT c1 c2 warm arr)

/-- HYB-05: The chunk-yield guard permits deferral if and only if predicted max
    TTFT stays within the FCFS reference bound. -/
theorem yieldGuard_exact (c1 c2 warm arr : Nat) :
    yieldGuard c1 c2 warm arr = true ↔
      yieldMaxTTFT c1 c2 warm arr ≤ fcfsMaxTTFT c1 c2 warm arr := by
  simp [yieldGuard]

/-! =========================================================================
    HYB-06: Coupled hybrid recurrent + KV + width-4 conv speculative rollback
    ========================================================================= -/

/-- Coupled state of a hybrid linear-attention + width-4 conv + KV sequence.
    `rec` models an abstract recurrent transition `stepRec s tok`; `conv` stores
    the exact last 4 input tokens (most recent first, padded with 0 initially). -/
structure HybridSeqState where
  kvLen : Nat
  recurrentPos : Nat
  recVal : Nat
  conv : Nat × Nat × Nat × Nat
  deriving DecidableEq

/-- Single deterministic autoregressive token transition advancing KV length,
    recurrent state and width-4 convolution ring simultaneously. -/
def stepHybrid (stepRec : Nat → Nat → Nat) (st : HybridSeqState) (tok : Nat) : HybridSeqState :=
  let (c0, c1, c2, _) := st.conv
  { kvLen := st.kvLen + 1
    recurrentPos := st.recurrentPos + 1
    recVal := stepRec st.recVal tok
    conv := (tok, c0, c1, c2) }

def replayHybrid (stepRec : Nat → Nat → Nat) (st : HybridSeqState) : List Nat → HybridSeqState
  | [] => st
  | t :: ts => replayHybrid stepRec (stepHybrid stepRec st t) ts

/-- Speculative verify + lazy factor commit: given base committed state and
    draft list with `acc ≤ draft.length` accepted proposals, materialize the
    coupled state strictly from the accepted prefix `draft.take acc`. -/
def commitAcceptedHybrid (stepRec : Nat → Nat → Nat) (base : HybridSeqState)
    (draft : List Nat) (acc : Nat) : Option HybridSeqState :=
  if acc ≤ draft.length then
    some (replayHybrid stepRec base (draft.take acc))
  else
    none

private theorem replayHybrid_pos (stepRec : Nat → Nat → Nat) (st : HybridSeqState)
    (ts : List Nat) :
    (replayHybrid stepRec st ts).kvLen = st.kvLen + ts.length ∧
    (replayHybrid stepRec st ts).recurrentPos = st.recurrentPos + ts.length := by
  induction ts generalizing st with
  | nil => simp [replayHybrid]
  | cons t ts ih =>
    simp only [replayHybrid, List.length_cons]
    have h := ih (stepHybrid stepRec st t)
    dsimp only [stepHybrid] at h ⊢
    omega

/-- HYB-06a: For any accepted prefix count `acc ≤ draft.length`, checked hybrid
    replay advances KV length and recurrent position identically by `acc` and
    matches direct non-speculative replay on `draft.take acc`. -/
theorem hybridRollback_exact (stepRec : Nat → Nat → Nat) (base : HybridSeqState)
    (draft : List Nat) (acc : Nat) (hacc : acc ≤ draft.length)
    (haligned : base.kvLen = base.recurrentPos) :
    ∃ next, commitAcceptedHybrid stepRec base draft acc = some next ∧
      next = replayHybrid stepRec base (draft.take acc) ∧
      next.kvLen = base.kvLen + acc ∧
      next.recurrentPos = next.kvLen := by
  refine ⟨replayHybrid stepRec base (draft.take acc), by simp [commitAcceptedHybrid, hacc],
    rfl, ?_, ?_⟩
  · have hp := replayHybrid_pos stepRec base (draft.take acc)
    rw [List.length_take, Nat.min_eq_left hacc] at hp
    exact hp.1
  · have hp := replayHybrid_pos stepRec base (draft.take acc)
    omega

/-- HYB-06b: Over-accepted draft counts (`draft.length < acc`) are universally
    refused with `none`. -/
theorem hybridRollback_rejects_over_accept (stepRec : Nat → Nat → Nat) (base : HybridSeqState)
    (draft : List Nat) (acc : Nat) (hover : draft.length < acc) :
    commitAcceptedHybrid stepRec base draft acc = none := by
  unfold commitAcceptedHybrid
  rw [if_neg (by omega)]

/-- HYB-06c: Rejected draft suffixes are completely invisible: any two draft
    sequences agreeing on their first `acc` accepted tokens produce identical
    committed KV, recurrent and width-4 convolution states. -/
theorem hybridRollback_no_rejected_leak (stepRec : Nat → Nat → Nat) (base : HybridSeqState)
    (d1 d2 : List Nat) (acc : Nat)
    (h1 : acc ≤ d1.length) (h2 : acc ≤ d2.length)
    (hsame : d1.take acc = d2.take acc) :
    commitAcceptedHybrid stepRec base d1 acc = commitAcceptedHybrid stepRec base d2 acc := by
  simp [commitAcceptedHybrid, h1, h2, hsame]

/-! =========================================================================
    Concrete witnesses and failing counterexamples
    ========================================================================= -/
namespace Controls

/-- Premix Section 4.2 worked 5-plan example (depths 0=cold, 1=40K, 2=56K). -/
def pathAll : HybridPath := ⟨fun _ => true, fun _ => true, fun _ => true, none⟩
def prefill60k : Nat → Nat
  | 0 => 300
  | 1 => 100
  | 2 => 20
  | _ => 0

def repA (backlogA : Nat) : ReplicaOffer :=
  ⟨0, backlogA, pathAll, fun _ => 0, prefill60k, 2⟩

def repBHost : ReplicaOffer :=
  ⟨1, 10, pathAll, fun d => if d = 2 then 95 else 0, prefill60k, 2⟩

def repBPeer : ReplicaOffer :=
  ⟨2, 10, pathAll, fun d => if d = 2 then 35 else 0, prefill60k, 2⟩

/-- Witness 1: On B with host only, 40K local (110 ms) beats 56K host (125 ms);
    with peer path, B peer 56K (65 ms) beats A local 56K (170 ms); lowering A's
    backlog from 150 to 44 flips the winner back to A local 56K (64 ms). -/
theorem premix_60k_crossover :
    replicaBestDepth repBHost = 1 ∧
    replicaBestCompletion repBHost = 110 ∧
    replicaCompletion repBHost 2 = 125 ∧
    (selectReplica [repA 150, repBPeer]).map (fun p => (p.1.id, p.2, replicaCompletion p.1 p.2))
      = some (2, 2, 65) ∧
    (selectReplica [repA 44, repBPeer]).map (fun p => (p.1.id, p.2, replicaCompletion p.1 p.2))
      = some (0, 2, 64) := by
  decide

/-- Witness 2: Hole at block 2 with SWA width 2 invalidates p=2,3 yet recovers
    at p=4,5; the identical hole in fullKV permanently kills p=4,5. -/
def pathSwaHole : HybridPath :=
  ⟨fun _ => true, fun _ => true, fun b => decide (b ≠ 2), some 2⟩
def pathFullHole : HybridPath :=
  ⟨fun b => decide (b ≠ 2), fun _ => true, fun _ => true, none⟩
def pathSkipRec : HybridPath :=
  ⟨fun _ => true, fun b => decide (b = 2 ∨ b = 5), fun _ => true, none⟩

theorem swa_hole_recovers_vs_full_hole :
    ¬ PathEligible pathSwaHole 2 ∧
    ¬ PathEligible pathSwaHole 3 ∧
    PathEligible pathSwaHole 4 ∧
    PathEligible pathSwaHole 5 ∧
    ¬ PathEligible pathFullHole 4 ∧
    ¬ PathEligible pathFullHole 5 ∧
    PathEligible pathSkipRec 5 := by
  refine ⟨?_, ?_, ?_, ?_, ?_, ?_, ?_⟩
  · rintro (h | ⟨_, _, hswa⟩)
    · omega
    · have := hswa 2 (by omega) (by omega) (by omega)
      simp [pathSwaHole] at this
  · rintro (h | ⟨_, _, hswa⟩)
    · omega
    · have := hswa 2 (by omega) (by omega) (by omega)
      simp [pathSwaHole] at this
  · right
    refine ⟨fun _ _ _ => rfl, rfl, ?_⟩
    intro b hb1 hb4 hlt
    have : b ≠ 2 := by omega
    simp [pathSwaHole, this]
  · right
    refine ⟨fun _ _ _ => rfl, rfl, ?_⟩
    intro b hb1 hb5 hlt
    have : b ≠ 2 := by omega
    simp [pathSwaHole, this]
  · exact full_hole_kills_deeper pathFullHole 2 4 (by omega) (by omega) rfl
  · exact full_hole_kills_deeper pathFullHole 2 5 (by omega) (by omega) rfl
  · right
    exact ⟨fun _ _ _ => rfl, rfl, trivial⟩

/-- Counterexample 3 (HYB-02): Inverse index agrees with KV-03 on the equal-bytes
    fixture, whereas a stale inverse index omitting ID 1 leaves waiter A's depth-4
    alternative alive as a phantom hit after withdrawing ID 1. -/
def staleFastAvailable (db : Directory) (out : Withdrawal) (q : Waiter) : Coverage :=
  let dead := (out.filter (fun k => decide (k ≠ 1))).flatMap (invIndex q)
  fun d => (List.range q.offers.length).any fun idx =>
    match q.offers[idx]? with
    | some a => decide (a.depth = d) && baseValid db a && decide (idx ∉ dead)
    | none => false

theorem stale_inverse_index_counterexample :
    choose (fastScore Retention.Controls.db Retention.Controls.need
      [Retention.Controls.a, Retention.Controls.b]) [[1, 4], [1, 2]] = some ([1, 2], 4) ∧
    Retention.available Retention.Controls.db [1] Retention.Controls.a 4 = false ∧
    staleFastAvailable Retention.Controls.db [1] Retention.Controls.a 4 = true := by
  decide

/-- Counterexample 4 (HYB-03): Reachable JointState with live charge 0 bound
    to allocA (ID 1) and armed reader; failing to mark ID 1 non-evictable lets
    KV-03 evict the live bound allocation, whereas DirectoryRespectsJoint forbids it. -/
private def allocA : AllocationId 0 := ⟨0, 1, 0, 64⟩
private def allocB : AllocationId 0 := ⟨0, 2, 64, 64⟩
private def testPlan : Distributed.Plan 0 := ⟨1, 1, 1, fun _ => 0⟩
private def testRec : OwnerRecord 0 Unit :=
  ⟨testPlan, 0, fun _ => 1, [⟨allocA, testPlan.key 0⟩]⟩

theorem unprotected_live_obligation_counterexample :
    ∃ (s : JointState 0 Unit Unit),
      JointReachable s ∧
      LiveBound s allocA ∧
      Memory.Outstanding (s.mem allocA) ⟨0, ()⟩ ∧
      (choose (Retention.score (fun k => if k = 1 then some ⟨0, 5, by decide, true⟩ else none)
        [⟨0, 5⟩] [⟨4, [⟨0, []⟩]⟩]) [[1]] = some ([1], 0)) ∧
      (choose (Retention.score (fun k => if k = 1 then some ⟨0, 5, by decide, false⟩ else none)
        [⟨0, 5⟩] [⟨4, [⟨0, []⟩]⟩]) [[1]] = none) := by
  let cap : Scheduler.Demand Unit := fun _ => 1
  let s0 : JointState 0 Unit Unit := JointState.initial cap
  let l1 := Scheduler.debit s0.ledger (fun _ => 1)
  have hgrant : Scheduler.Step s0.ledger (.grant (fun _ => 1)) l1 :=
    .grant rfl (fun _ => Nat.le_refl _)
  let s1 : JointState 0 Unit Unit :=
    { s0 with ledger := l1, records := updateRec s0.records 0 (some testRec) }
  have hs1 : JointStep s0 (.enroll testRec) s1 :=
    .enroll testRec (by simp [testRec]) (by simp [testRec, allocA])
      (by simp [testRec, testPlan, Distributed.Plan.key, s0, JointState.initial, Memory.initial])
      rfl hgrant
  let m1 := Memory.record Memory.initial ⟨0, ()⟩ .reserved true
  have hm1 : Memory.Step (s1.mem allocA) (.register ⟨0, ()⟩) m1 :=
    .register ⟨0, ()⟩ rfl rfl rfl
  let s2 : JointState 0 Unit Unit := { s1 with mem := updateMem s1.mem allocA m1 }
  have hs2 : JointStep s1 (.memStep allocA (.register ⟨0, ()⟩)) s2 := .memStep allocA _ hm1
  let m2 := Memory.mark m1 ⟨0, ()⟩ .armed
  have hm2 : Memory.Step (s2.mem allocA) (.grant ⟨0, ()⟩) m2 := by
    change Memory.Step m1 (.grant ⟨0, ()⟩) m2
    exact .grant ⟨0, ()⟩ rfl rfl rfl
  let s3 : JointState 0 Unit Unit := { s2 with mem := updateMem s2.mem allocA m2 }
  have hs3 : JointStep s2 (.memStep allocA (.grant ⟨0, ()⟩)) s3 := .memStep allocA _ hm2
  refine ⟨s3, .next (.next (.next .refl hs1) hs2) hs3, ?_, ?_, by decide, by decide⟩
  · exact ⟨0, testRec, ⟨allocA, testPlan.key 0⟩, by simp [s3, s2, s1, updateRec], by simp [testRec], rfl⟩
  · exact Or.inl (by simp [s3, updateMem, m2, Memory.mark])

/-- Witness & Counterexample 5 (HYB-04): Calibrated Landlord preserves large
    high-recovery checkpoint (bytes=10, credit=100) while evicting small cheap
    page (bytes=2, credit=6); uniform constant credit reverses the choice! -/
def itemCheap : LandlordItem := ⟨1, 2, by decide, 6⟩
def itemValuable : LandlordItem := ⟨2, 10, by decide, 100⟩
def itemConstSmall : LandlordItem := ⟨1, 2, by decide, 10⟩
def itemConstLarge : LandlordItem := ⟨2, 10, by decide, 10⟩

theorem landlord_calibrated_vs_constant :
    (pickMinRatio [itemCheap, itemValuable]).map LandlordItem.id = some 1 ∧
    ageScaled itemCheap itemCheap = 0 ∧
    ageScaled itemCheap itemValuable = 140 ∧
    (pickMinRatio [itemConstSmall, itemConstLarge]).map LandlordItem.id = some 2 := by
  decide

/-- Witness & Counterexample 6 (HYB-05): Yield guard permits arr=0 (same max
    TTFT 120) and rejects arr=10 (yield max 120 > FCFS max 110). -/
theorem yield_guard_controls :
    yieldGuard 50 50 20 0 = true ∧
    fcfsMaxTTFT 50 50 20 0 = 120 ∧
    yieldMaxTTFT 50 50 20 0 = 120 ∧
    yieldGuard 50 50 20 10 = false ∧
    fcfsMaxTTFT 50 50 20 10 = 110 ∧
    yieldMaxTTFT 50 50 20 10 = 120 := by
  decide

/-- Witness & Counterexample 7 (HYB-06): Accepting 1 of 3 draft tokens produces
    identical hybrid state regardless of rejected tokens [99, 88] vs [7, 6],
    whereas failing to roll back the width-4 conv ring diverges from fresh replay. -/
def toyRec (s tok : Nat) : Nat := 2 * s + tok
def baseSt : HybridSeqState := ⟨10, 10, 3, (1, 2, 3, 4)⟩

theorem hybrid_rollback_controls :
    commitAcceptedHybrid toyRec baseSt [5, 99, 88] 1 =
      commitAcceptedHybrid toyRec baseSt [5, 7, 6] 1 ∧
    commitAcceptedHybrid toyRec baseSt [5, 99, 88] 4 = none ∧
    let good := replayHybrid toyRec baseSt [5]
    let staleConv := { good with conv := (replayHybrid toyRec baseSt [5, 99, 88]).conv }
    good ≠ staleConv := by
  decide

end Controls
end SpecRuntime.HybridFormal
