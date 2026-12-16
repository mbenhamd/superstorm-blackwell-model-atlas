import Std

/- A single surviving owner observes one multi-rank attempt. The model logs
   accepted events newest first. Inputs to replay are chronological. -/
namespace SpecRuntime.Distributed

abbrev Rank (n : Nat) := Fin (n + 1)

structure Key where
  epoch : Nat
  issue : Nat
  digest : Nat
  slotGeneration : Nat
  deriving DecidableEq

structure Plan (n : Nat) where
  epoch : Nat
  issue : Nat
  digest : Nat
  slot : Rank n → Nat

variable {n : Nat}

def Plan.key (p : Plan n) (r : Rank n) : Key :=
  ⟨p.epoch, p.issue, p.digest, p.slot r⟩

inductive Event (n : Nat) where
  | prepare (r : Rank n) (k : Key)
  | grant
  | ticket (r : Rank n) (k : Key)
  | result (r : Rank n) (k : Key)
  | zeroWork (r : Rank n) (k : Key)
  | beginAbort
  | abortAck (r : Rank n) (k : Key)
  | clean
  | refuse
  | commit
  | cancel
  | fault
  deriving DecidableEq

open Event

inductive Decision where
  | published | cancelled | refused | failed
  deriving DecidableEq

def outcome : Event n → Option Decision
  | .commit => some .published
  | .cancel => some .cancelled
  | .refuse => some .refused
  | .fault => some .failed
  | _ => none

abbrev Ledger (n : Nat) := List (Event n)
def decisions (s : Ledger n) : List Decision := s.filterMap outcome

def matchesPlan (p : Plan n) : Event n → Bool
  | .prepare r k | .ticket r k | .result r k | .zeroWork r k | .abortAck r k =>
    decide (k = p.key r)
  | _ => true

-- After grant, delegated work and receipts may arrive even after cancellation.
-- There is deliberately no redundant grant test in the commit guard.
def enabled (p : Plan n) (s : Ledger n) : Event n → Bool
  | .prepare _ _ => decide (decisions s = [] ∧ grant ∉ s ∧ beginAbort ∉ s)
  | .grant => decide (decisions s = [] ∧ beginAbort ∉ s ∧
                ∀ r, prepare r (p.key r) ∈ s)
  | .ticket _ _ => decide (grant ∈ s)
  | .result r k => decide (ticket r k ∈ s ∧ zeroWork r k ∉ s)
  | .zeroWork r k => decide (ticket r k ∈ s ∧ result r k ∉ s)
  | .beginAbort => decide (grant ∉ s)
  | .abortAck _ _ => decide (beginAbort ∈ s)
  | .clean => decide (beginAbort ∈ s ∧ ∀ r, abortAck r (p.key r) ∈ s)
  | .refuse => decide (clean ∈ s)
  | .commit => decide (∀ r, result r (p.key r) ∈ s)
  | .cancel | .fault => true

def step (p : Plan n) (s : Ledger n) (e : Event n) : Ledger n :=
  if e ∉ s ∧ matchesPlan p e ∧ enabled p s e ∧
      (outcome e = none ∨ decisions s = []) then e :: s else s

def replay (p : Plan n) (h : List (Event n)) : Ledger n :=
  h.foldl (step p) []

theorem staleIgnored (p : Plan n) (s : Ledger n) (e : Event n)
    (h : matchesPlan p e = false) : step p s e = s := by
  simp [step, h]

theorem duplicateIgnored (p : Plan n) (s : Ledger n) (e : Event n)
    (h : e ∈ s) : step p s e = s := by
  simp [step, h]

structure Audit (p : Plan n) (s : Ledger n) : Prop where
  prepared : grant ∈ s → ∀ r, prepare r (p.key r) ∈ s
  exclusive : grant ∈ s → beginAbort ∉ s
  ticketed : ∀ r k, ticket r k ∈ s → grant ∈ s
  observed : ∀ r k, result r k ∈ s → ticket r k ∈ s
  localZero : ∀ r k, zeroWork r k ∈ s → ticket r k ∈ s ∧ result r k ∉ s
  closed : clean ∈ s → beginAbort ∈ s ∧ ∀ r, abortAck r (p.key r) ∈ s
  refused : refuse ∈ s → clean ∈ s
  published : commit ∈ s → ∀ r, result r (p.key r) ∈ s

private theorem updateAudit (p : Plan n) (s : Ledger n) (hs : Audit p s)
    (e : Event n) (he : enabled p s e = true) : Audit p (e :: s) := by
  rcases hs with ⟨hp, hx, ht, hr, hz, hc, hf, hk⟩
  constructor
  · intro hg r
    simp only [List.mem_cons] at hg ⊢
    rcases hg with h | h
    · subst e
      simp only [enabled, decide_eq_true_eq] at he
      exact Or.inr (he.2.2 r)
    · exact Or.inr (hp h r)
  · intro hg ha
    simp only [List.mem_cons] at hg ha
    rcases hg with h | h
    · subst e
      simp only [enabled, decide_eq_true_eq] at he
      exact he.2.1 (ha.resolve_left (by simp))
    · rcases ha with a | a
      · subst e
        simp only [enabled, decide_eq_true_eq] at he
        exact he h
      · exact hx h a
  · intro r k ht'
    simp only [List.mem_cons] at ht' ⊢
    rcases ht' with h | h
    · subst e
      simp only [enabled, decide_eq_true_eq] at he
      exact Or.inr he
    · exact Or.inr (ht r k h)
  · intro r k hr'
    simp only [List.mem_cons] at hr' ⊢
    rcases hr' with h | h
    · subst e
      simp only [enabled, decide_eq_true_eq] at he
      exact Or.inr he.1
    · exact Or.inr (hr r k h)
  · intro r k hz'
    simp only [List.mem_cons] at hz' ⊢
    rcases hz' with h | h
    · subst e
      simp only [enabled, decide_eq_true_eq] at he
      exact ⟨Or.inr he.1, fun a => he.2 (a.resolve_left (by simp))⟩
    · refine ⟨Or.inr (hz r k h).1, ?_⟩
      rintro (a | a)
      · subst e
        simp only [enabled, decide_eq_true_eq] at he
        exact he.2 h
      · exact (hz r k h).2 a
  · intro hc'
    simp only [List.mem_cons] at hc' ⊢
    rcases hc' with h | h
    · subst e
      simp only [enabled, decide_eq_true_eq] at he
      exact ⟨Or.inr he.1, fun r => Or.inr (he.2 r)⟩
    · exact ⟨Or.inr (hc h).1, fun r => Or.inr ((hc h).2 r)⟩
  · intro hf'
    simp only [List.mem_cons] at hf' ⊢
    rcases hf' with h | h
    · subst e
      simp only [enabled, decide_eq_true_eq] at he
      exact Or.inr he
    · exact Or.inr (hf h)
  · intro hk' r
    simp only [List.mem_cons] at hk' ⊢
    rcases hk' with h | h
    · subst e
      simp only [enabled, decide_eq_true_eq] at he
      exact Or.inr (he r)
    · exact Or.inr (hk h r)

theorem reachableAudit (p : Plan n) (history : List (Event n)) : Audit p (replay p history) := by
  apply List.foldlRecOn (motive := Audit p) history (step p)
  · constructor <;> simp
  · intro s hs e _
    unfold step
    split
    · rename_i h
      exact updateAudit p s hs e h.2.2.1
    · exact hs

-- Every ledger entry originated in the input and passed its identity check.
theorem authentic (p : Plan n) (history : List (Event n)) :
    ∀ e ∈ replay p history, e ∈ history ∧ matchesPlan p e = true := by
  apply List.foldlRecOn
    (motive := fun s => ∀ e ∈ s, e ∈ history ∧ matchesPlan p e = true) history (step p)
  · simp
  · intro s hs e he
    unfold step
    split
    · rename_i h
      intro m hm
      rcases List.mem_cons.mp hm with eq | prev
      · subst m
        exact ⟨he, h.2.1⟩
      · exact hs m prev
    · exact hs

-- Check fields against the original plan independently of matchesPlan and Plan.key.
theorem staleKeysExcluded (p : Plan n) (history : List (Event n)) (r : Rank n) (k : Key)
    (different : k.epoch ≠ p.epoch ∨ k.issue ≠ p.issue ∨ k.digest ≠ p.digest ∨
      k.slotGeneration ≠ p.slot r) :
    let s := replay p history
    prepare r k ∉ s ∧ ticket r k ∉ s ∧ result r k ∉ s ∧
      zeroWork r k ∉ s ∧ abortAck r k ∉ s := by
  have wrong : k ≠ p.key r := by
    intro he
    subst k
    simp [Plan.key] at different
  have reject (e : Event n) (bad : matchesPlan p e = false) : e ∉ replay p history := by
    intro seen
    have matching := (authentic p history e seen).2
    rw [bad] at matching
    contradiction
  exact ⟨reject _ (by simp [matchesPlan, wrong]), reject _ (by simp [matchesPlan, wrong]),
    reject _ (by simp [matchesPlan, wrong]), reject _ (by simp [matchesPlan, wrong]),
    reject _ (by simp [matchesPlan, wrong])⟩

theorem retained (p : Plan n) (history more : List (Event n)) (e : Event n)
    (h : e ∈ replay p history) : e ∈ replay p (history ++ more) := by
  unfold replay
  rw [List.foldl_append]
  apply List.foldlRecOn (motive := fun s => e ∈ s) more (step p) h
  intro s hs m _
  unfold step
  split
  · exact List.mem_cons_of_mem _ hs
  · exact hs

-- A minimal cut is the permission decision itself, even before any ticket arrives.
theorem grantIrreversible (p : Plan n) (history more : List (Event n))
    (hg : grant ∈ replay p history) :
    let s := replay p (history ++ more)
    grant ∈ s ∧ beginAbort ∉ s ∧ clean ∉ s ∧ refuse ∉ s := by
  have inv := reachableAudit p (history ++ more)
  have g := retained p history more grant hg
  have noAbort := inv.exclusive g
  have noClean := fun hc => noAbort (inv.closed hc).1
  exact ⟨g, noAbort, noClean, fun hf => noClean (inv.refused hf)⟩

-- A local zero-work receipt precludes success and a whole-group clean abort.
theorem zeroWorkUnresolved (p : Plan n) (history more : List (Event n))
    (r : Rank n) (hz : zeroWork r (p.key r) ∈ replay p history) :
    let s := replay p (history ++ more)
    commit ∉ s ∧ clean ∉ s := by
  have inv := reachableAudit p (history ++ more)
  have z := inv.localZero r _ (retained p history more _ hz)
  have g := inv.ticketed r _ z.1
  exact ⟨fun hk => z.2 (inv.published hk r), fun hc => inv.exclusive g (inv.closed hc).1⟩

-- Require the actual public decision, rather than a status chosen by the caller.
theorem issueSafety (p : Plan n) (history : List (Event n)) :
    let s := replay p history
    (Decision.published ∈ decisions s →
      grant ∈ s ∧ ∀ r, prepare r (p.key r) ∈ s ∧ ticket r (p.key r) ∈ s ∧
        result r (p.key r) ∈ s) ∧
    (Decision.refused ∈ decisions s →
      clean ∈ s ∧ grant ∉ s ∧ ∀ r, abortAck r (p.key r) ∈ s) := by
  have inv := reachableAudit p history
  constructor
  · intro h
    obtain ⟨e, he, ht⟩ := List.mem_filterMap.mp h
    have hc : commit ∈ replay p history := by
      cases e <;> simp [outcome] at ht
      exact he
    have results := inv.published hc
    have tickets := fun r => inv.observed r _ (results r)
    have g := inv.ticketed 0 _ (tickets 0)
    exact ⟨g, fun r => ⟨inv.prepared g r, tickets r, results r⟩⟩
  · intro h
    obtain ⟨e, he, ht⟩ := List.mem_filterMap.mp h
    have hf : refuse ∈ replay p history := by
      cases e <;> simp [outcome] at ht
      exact he
    have cleanAck := inv.refused hf
    have ack := inv.closed cleanAck
    exact ⟨cleanAck, fun hg => inv.exclusive hg ack.1, ack.2⟩

private theorem terminalStep (p : Plan n) (s : Ledger n) (e : Event n) :
    decisions (step p s e) = decisions s ∨
    (decisions s = [] ∧ ∃ d, decisions (step p s e) = [d]) := by
  unfold step
  split
  · rename_i h
    cases he : outcome e with
    | none => exact Or.inl (List.filterMap_cons_none he)
    | some d =>
      have empty := h.2.2.2.resolve_left (by simp [he])
      exact Or.inr ⟨empty, d, (List.filterMap_cons_some he).trans (congrArg (d :: ·) empty)⟩
  · exact Or.inl rfl

theorem terminalStable (p : Plan n) (s : Ledger n) (more : List (Event n))
    (done : decisions s ≠ []) : decisions (more.foldl (step p) s) = decisions s := by
  apply List.foldlRecOn (motive := fun t => decisions t = decisions s) more (step p) rfl
  intro t ht e _
  rcases terminalStep p t e with eq | ⟨empty, _⟩
  · exact eq.trans ht
  · exact False.elim (done (ht.symm.trans empty))

theorem terminalSafety (p : Plan n) (history more : List (Event n)) :
    let s := replay p history
    (decisions s).length ≤ 1 ∧
    (decisions s ≠ [] → decisions (replay p (history ++ more)) = decisions s) ∧
    (decisions s = [] →
      decisions (replay p (history ++ cancel :: more)) = [Decision.cancelled]) := by
  let s := replay p history
  refine ⟨?_, ?_, ?_⟩
  · apply List.foldlRecOn (motive := fun t => (decisions t).length ≤ 1) history (step p)
    · exact Nat.zero_le _
    · intro t ht e _
      rcases terminalStep p t e with eq | ⟨_, d, eq⟩
      · rw [eq]
        exact ht
      · rw [eq]
        exact Nat.le_refl 1
  · intro done
    unfold replay
    rw [List.foldl_append]
    exact terminalStable p s more done
  · intro empty
    have hc : cancel ∉ s := by
      intro h
      have m : Decision.cancelled ∈ decisions s :=
        List.mem_filterMap.mpr ⟨cancel, h, rfl⟩
      rw [show decisions s = [] from empty] at m
      contradiction
    have win : decisions (step p s cancel) = [Decision.cancelled] := by
      have hs : decisions s = [] := empty
      rw [show step p s cancel = cancel :: s by simp [step, enabled, matchesPlan, hc, hs]]
      exact (List.filterMap_cons_some (show outcome (cancel : Event n) = some .cancelled from rfl)).trans
        (congrArg (Decision.cancelled :: ·) hs)
    unfold replay
    rw [List.foldl_append, List.foldl_cons]
    exact (terminalStable p (step p s cancel) more (by simp [win])).trans win

-- Concrete histories exercise all terminal outcomes and two broken policies.
namespace Witness

def two : Plan 1 := ⟨4, 27, 8, fun r => r.val + 2⟩

def readyGroup : List (Event 1) :=
  [prepare 1 (two.key 1), prepare 0 (two.key 0), grant]

def launched : List (Event 1) :=
  readyGroup ++ [ticket 1 (two.key 1), ticket 0 (two.key 0)]

def complete : List (Event 1) :=
  launched ++ [result 0 (two.key 0), result 1 (two.key 1)]

theorem race :
    decisions (replay two (complete ++ [commit, cancel])) = [.published] ∧
    decisions (replay two (complete ++ [cancel, commit])) = [.cancelled] := by
  decide

-- Permission is irreversible even when no ticket has been observed yet.
theorem grantOnly :
    let s := replay two (readyGroup ++ [beginAbort, abortAck 0 (two.key 0),
      abortAck 1 (two.key 1), clean, refuse])
    grant ∈ s ∧ beginAbort ∉ s ∧ clean ∉ s ∧ decisions s = [] := by
  decide

theorem delayedAfterCancel :
    let s := replay two (readyGroup ++ [cancel, ticket 0 (two.key 0), result 0 (two.key 0)])
    decisions s = [.cancelled] ∧ result 0 (two.key 0) ∈ s := by
  decide

theorem cleanRefusal :
    let h := [prepare 0 (two.key 0), beginAbort, abortAck 0 (two.key 0), clean, refuse]
    decisions (replay two h) = [] ∧
      decisions (replay two (h ++ [abortAck 1 (two.key 1), clean, refuse])) = [.refused] := by
  decide

def countOnly (observations : List (Event 1)) : Bool :=
  observations.countP (fun e => match e with | .result _ _ => true | _ => false) == 2

theorem duplicateCounterexample :
    let repeated := [result 0 (two.key 0), result 0 (two.key 0)]
    countOnly repeated = true ∧
    decisions (replay two (launched ++ repeated ++ [commit])) = [] := by
  decide

theorem staleGeneration :
    let old := { two.key 1 with slotGeneration := 2 }
    let h := launched ++ [result 0 (two.key 0), result 1 old, commit]
    decisions (replay two h) = [] ∧
    decisions (replay two (h ++ [result 1 (two.key 1), commit])) = [.published] := by
  decide

-- A bad local rollback decision observes rank zero and forgets rank one's ticket.
def rollbackOnOneZero (s : Ledger 1) : Bool := decide (zeroWork 0 (two.key 0) ∈ s)

theorem localRollbackCounterexample :
    let s := replay two (launched ++ [zeroWork 0 (two.key 0), beginAbort, clean, refuse, fault])
    rollbackOnOneZero s = true ∧ ticket 1 (two.key 1) ∈ s ∧
    clean ∉ s ∧ decisions s = [.failed] := by
  decide

end Witness

end SpecRuntime.Distributed
