import SpecRuntime.Memory.Retirement
import SpecRuntime.Scheduler.Capacity
import SpecRuntime.Distributed.Issue
import SpecRuntime.Lifecycle.Release

/-! Multi-range, multi-rank owner-bound joint refund model (BRG-02).
    Closes the single-range, generation-only gap of BRG-01 inside a single
    closed joint transition system over physical memory allocations, scheduler
    capacity and per-charge distributed issue logs:
    - Each admitted charge freezes a nonempty OwnerRecord binding the charge to
      explicit physical AllocationIds (rank, allocId, byte interval tags) and
      plan-bound keys (epoch, issue, digest, slotGeneration), with every bound
      allocation live in .issuing at admission.
    - Distributed issue events are scoped per charge (issueLog : Nat → List Event)
      so distinct plans on concurrent charges cannot leak .grant or .beginAbort.
    - Retirement of each physical allocation is derived strictly from actual
      Memory.Step .retire transitions in the joint event log.
    - An interrupted submission constructor marks ambiguous charges so they
      cannot discharge via cleanAbort.
    - JointStep.refund is the sole transition that clears any live charge, and
      requires every bound obligation's exact (alloc, slotGeneration) to be
      retired and routed cleanly in that charge's own issue log.
    - Isolated reachable negative controls populate all unrelated prerequisites
      (including full distributed routes) so each control isolates its exact
      blocking guard: swapped same-generation range refusal, missing-rank
      partial-retirement refusal, and pre- and post-interrupt cleanAbort refusal.
-/
namespace SpecRuntime.Lifecycle.Joint

open SpecRuntime

/-- Explicit physical allocation identity: bare generation or rank alone cannot
    identify a range once two ranges share a generation. Byte coordinates are
    structural identity tags (physical byte-interval overlap is checked outside Lean). -/
structure AllocationId (n : Nat) where
  rank : Distributed.Rank n
  allocId : Nat
  byteStart : Nat
  byteLen : Nat
  deriving DecidableEq

/-- One range obligation bound to a sealed distributed plan key. -/
structure RangeObligation (n : Nat) where
  alloc : AllocationId n
  key : Distributed.Key
  deriving DecidableEq

/-- Frozen owner record installed atomically at admission and preserved until
    discharge of the single bound charge key. -/
structure OwnerRecord (n : Nat) (Resource : Type) where
  plan : Distributed.Plan n
  charge : Nat
  demand : Scheduler.Demand Resource
  obligations : List (RangeObligation n)

/-- Persistent retirement property for generation g on one physical range.
    Holds immediately upon Memory.Step .retire and survives arbitrary later
    steps including reissue to higher generations. -/
def RetiredAt {Reader : Type} (m : Memory.State Reader) (g : Nat) : Prop :=
  g < m.generation ∨ (g = m.generation ∧ m.mode = .reusable)

structure JointState (n : Nat) (Reader Resource : Type) where
  cap : Scheduler.Demand Resource
  ledger : Scheduler.Ledger Resource
  mem : AllocationId n → Memory.State Reader
  /-- Per-charge distributed issue log, isolating distinct plans across charges. -/
  issueLog : Nat → List (Distributed.Event n)
  records : Nat → Option (OwnerRecord n Resource)
  interrupted : Nat → Bool
  /-- Observed (alloc, generation) pairs retired via actual Memory.Step .retire. -/
  retiredLog : List (AllocationId n × Nat)

private theorem retiredAt_closedTo {Reader : Type} {m : Memory.State Reader} {g : Nat}
    (h : RetiredAt m g) : Memory.ClosedTo m g := by
  rcases h with lt | ⟨eq, reu⟩
  · exact Or.inl lt
  · exact Or.inr ⟨eq, by simp [reu]⟩

variable {n : Nat} {Reader Resource : Type} [DecidableEq Reader]

def JointState.initial (cap : Scheduler.Demand Resource) : JointState n Reader Resource :=
  { cap := cap
    ledger := Scheduler.empty cap
    mem := fun _ => Memory.initial
    issueLog := fun _ => []
    records := fun _ => none
    interrupted := fun _ => false
    retiredLog := [] }

def updateMem (m : AllocationId n → Memory.State Reader) (a : AllocationId n)
    (v : Memory.State Reader) : AllocationId n → Memory.State Reader :=
  fun x => if x = a then v else m x

def updateRec (m : Nat → Option (OwnerRecord n Resource)) (c : Nat)
    (v : Option (OwnerRecord n Resource)) : Nat → Option (OwnerRecord n Resource) :=
  fun x => if x = c then v else m x

def appendIssue (m : Nat → List (Distributed.Event n)) (c : Nat)
    (e : Distributed.Event n) : Nat → List (Distributed.Event n) :=
  fun x => if x = c then m x ++ [e] else m x

def markInterrupted (m : Nat → Bool) (c : Nat) : Nat → Bool :=
  fun x => if x = c then true else m x

inductive JointEvent (n : Nat) (Reader Resource : Type) where
  | issueEvent (charge : Nat) (e : Distributed.Event n)
  | memStep (alloc : AllocationId n) (ev : Memory.Event Reader)
  | enroll (rec : OwnerRecord n Resource)
  | interrupt (charge : Nat)
  | fault
  | refund (charge : Nat) (why : Scheduler.Receipt)

/-- Closed joint transition system. No unbound Scheduler.Step.refund entry point
    exists outside JointStep.refund. -/
inductive JointStep :
    JointState n Reader Resource → JointEvent n Reader Resource →
    JointState n Reader Resource → Prop where
  | issueEvent {s : JointState n Reader Resource} (charge : Nat) (e : Distributed.Event n) :
      JointStep s (.issueEvent charge e) { s with issueLog := appendIssue s.issueLog charge e }
  | memStep {s : JointState n Reader Resource} (a : AllocationId n)
      (ev : Memory.Event Reader) {next : Memory.State Reader}
      (mstep : Memory.Step (s.mem a) ev next) :
      JointStep s (.memStep a ev)
        { s with
          mem := updateMem s.mem a next
          retiredLog :=
            match ev with
            | .retire => (a, (s.mem a).generation) :: s.retiredLog
            | _ => s.retiredLog }
  | enroll {s : JointState n Reader Resource} (rec : OwnerRecord n Resource)
      {nextLedger : Scheduler.Ledger Resource}
      (nonempty : rec.obligations ≠ [])
      (keyBound : ∀ o ∈ rec.obligations, o.key = rec.plan.key o.alloc.rank)
      (genLive : ∀ o ∈ rec.obligations,
        (s.mem o.alloc).generation = o.key.slotGeneration ∧
        (s.mem o.alloc).mode = .issuing)
      (chargeId : rec.charge = s.ledger.next)
      (granted : Scheduler.Step s.ledger (.grant rec.demand) nextLedger) :
      JointStep s (.enroll rec)
        { s with
          ledger := nextLedger
          records := updateRec s.records rec.charge (some rec) }
  | interrupt {s : JointState n Reader Resource} (charge : Nat)
      {rec : OwnerRecord n Resource}
      (live : s.records charge = some rec) :
      JointStep s (.interrupt charge)
        { s with interrupted := markInterrupted s.interrupted charge }
  | fault {s : JointState n Reader Resource} {nextLedger : Scheduler.Ledger Resource}
      (faulted : Scheduler.Step s.ledger .fault nextLedger) :
      JointStep s .fault { s with ledger := nextLedger }
  | refund {s : JointState n Reader Resource} (charge : Nat) (why : Scheduler.Receipt)
      {rec : OwnerRecord n Resource} {nextLedger : Scheduler.Ledger Resource}
      (bound : s.records charge = some rec)
      (allowedWhy : why = .cleanAbort ∨ why = .finalUse)
      (notInterrupted : why = .cleanAbort → s.interrupted charge = false)
      (allRouted : ∀ o ∈ rec.obligations,
        Lifecycle.Route rec.plan o.alloc.rank (Distributed.replay rec.plan (s.issueLog charge)) why)
      (allRetired : ∀ o ∈ rec.obligations, (o.alloc, o.key.slotGeneration) ∈ s.retiredLog)
      (credited : Scheduler.Step s.ledger (.refund charge why) nextLedger) :
      JointStep s (.refund charge why)
        { s with
          ledger := nextLedger
          records := updateRec s.records charge none }

inductive JointPath (start : JointState n Reader Resource) :
    JointState n Reader Resource → Prop where
  | refl : JointPath start start
  | next {s t : JointState n Reader Resource} {ev : JointEvent n Reader Resource}
      (before : JointPath start s) (step : JointStep s ev t) :
      JointPath start t

def JointReachable (s : JointState n Reader Resource) : Prop :=
  JointPath (JointState.initial s.cap) s

private theorem retiredAt_step {m m' : Memory.State Reader} {ev : Memory.Event Reader} {g : Nat}
    (h : RetiredAt m g) (step : Memory.Step m ev m') : RetiredAt m' g := by
  cases step with
  | register | grant | start | finish | receipt | withdraw => exact h
  | close cm | retire cm =>
    rcases h with lt | ⟨_, reu⟩
    · exact Or.inl lt
    · simp [reu] at cm
  | reissue _ =>
    rcases h with lt | ⟨eq, _⟩
    · exact Or.inl (Nat.lt_succ_of_lt lt)
    · exact Or.inl (Nat.lt_succ_of_le (Nat.le_of_eq eq))

private theorem retiredAt_path {m u : Memory.State Reader} {g : Nat}
    (h : RetiredAt m g) (path : Memory.Path m u) : RetiredAt u g := by
  induction path with
  | refl => exact h
  | next _ step ih => exact retiredAt_step ih step

private theorem memExtend {a b : Memory.State Reader}
    (reach : Memory.Reachable a) (later : Memory.Path a b) : Memory.Reachable b := by
  induction later with
  | refl => exact reach
  | next _ step ih => exact Memory.Path.next ih step

private theorem retiredAt_no_outstanding {m : Memory.State Reader} {g : Nat}
    (reach : Memory.Reachable m) (h : RetiredAt m g) :
    ∀ k : Memory.Ticket Reader, k.generation = g → ¬ Memory.Outstanding m k := by
  intro k kg out
  have cov := Memory.covered reach k (by
    rcases out with armed | reading
    · simp [Memory.Tracked, armed]
    · simp [Memory.Tracked, reading])
  rcases h with lt | ⟨eq, reu⟩
  · have : g = m.generation := kg.symm.trans cov.2.1
    omega
  · exact cov.2.2 reu

private theorem retiredAt_no_grant_or_start {m u v : Memory.State Reader} {g : Nat}
    (reach : Memory.Reachable m) (h : RetiredAt m g)
    (k : Memory.Ticket Reader) (kg : k.generation = g) (later : Memory.Path m u) :
    ¬ Memory.Step u (.grant k) v ∧ ¬ Memory.Step u (.start k) v := by
  have closed : Memory.ClosedTo m k.generation := kg.symm ▸ retiredAt_closedTo h
  refine ⟨Memory.no_grant_after_close closed later, ?_⟩
  intro started
  have uReach := memExtend reach later
  have uRet := retiredAt_path h later
  have pre := Memory.start_precharged uReach started
  rcases uRet with lt | ⟨eq, reu⟩
  · have : g = u.generation := kg.symm.trans pre.2.1
    omega
  · exact pre.2.2 reu

/-- Core structural invariant preserved across every finite JointReachable trace. -/
structure JointInv (s : JointState n Reader Resource) : Prop where
  memReach : ∀ a, Memory.Reachable (s.mem a)
  ledgerPath : Scheduler.Path (Scheduler.empty s.cap) s.ledger
  retiredSound : ∀ a g, (a, g) ∈ s.retiredLog → RetiredAt (s.mem a) g
  recordsBound : ∀ c rec, s.records c = some rec →
    c < s.ledger.next ∧
    s.ledger.claims c = some rec.demand ∧
    rec.charge = c ∧
    rec.obligations ≠ [] ∧
    (∀ o ∈ rec.obligations, o.key = rec.plan.key o.alloc.rank)
  claimsHaveRecord : ∀ c d, s.ledger.claims c = some d →
    ∃ rec, s.records c = some rec ∧ rec.demand = d

private theorem jointStep_preserves_cap {s t : JointState n Reader Resource}
    {ev : JointEvent n Reader Resource} (step : JointStep s ev t) : t.cap = s.cap := by
  cases step <;> rfl

private theorem jointInv_step {s t : JointState n Reader Resource}
    {ev : JointEvent n Reader Resource} (inv : JointInv s) (step : JointStep s ev t) :
    JointInv t := by
  cases step with
  | issueEvent _ _ =>
    exact ⟨inv.memReach, inv.ledgerPath, inv.retiredSound, inv.recordsBound, inv.claimsHaveRecord⟩
  | memStep a ev mstep =>
    refine ⟨?_, inv.ledgerPath, ?_, inv.recordsBound, inv.claimsHaveRecord⟩
    · intro x
      by_cases hx : x = a
      · subst hx; simpa [updateMem] using Memory.Path.next (inv.memReach x) mstep
      · simpa [updateMem, hx] using inv.memReach x
    · intro x g hx
      cases ev with
      | retire =>
        simp only [List.mem_cons, Prod.mk.injEq] at hx
        rcases hx with ⟨rfl, rfl⟩ | prev
        · cases mstep
          simp only [updateMem, ↓reduceIte]
          exact Or.inr ⟨rfl, rfl⟩
        · by_cases eq : x = a
          · subst eq
            simp only [updateMem, ↓reduceIte]
            exact retiredAt_step (inv.retiredSound x g prev) mstep
          · simpa [updateMem, eq] using inv.retiredSound x g prev
      | register _ | grant _ | start _ | finish _ | receipt _ | withdraw _ | close | reissue =>
        by_cases eq : x = a
        · subst eq
          simp only [updateMem, ↓reduceIte]
          exact retiredAt_step (inv.retiredSound x g hx) mstep
        · simpa [updateMem, eq] using inv.retiredSound x g hx
  | enroll rec nonempty keyBound _ chargeId granted =>
    cases granted with
    | grant ready fit =>
      have lPath := Scheduler.Path.snoc inv.ledgerPath (.grant ready fit)
      refine ⟨inv.memReach, lPath, inv.retiredSound, ?_, ?_⟩
      · intro c r hc
        by_cases eq : c = rec.charge
        · subst eq
          simp only [updateRec, ↓reduceIte, Option.some.injEq] at hc
          subst hc
          refine ⟨by simp [Scheduler.debit, chargeId], ?_, rfl, nonempty, keyBound⟩
          simp [Scheduler.debit, Scheduler.put, chargeId]
        · simp only [updateRec, eq, ↓reduceIte] at hc
          obtain ⟨lt, cl, cid, ne, kb⟩ := inv.recordsBound c r hc
          refine ⟨by simp [Scheduler.debit]; omega, ?_, cid, ne, kb⟩
          have cne : c ≠ s.ledger.next := by omega
          simp [Scheduler.debit, Scheduler.put, cne, cl]
      · intro c d hd
        by_cases eq : c = s.ledger.next
        · subst eq
          simp only [Scheduler.debit, Scheduler.put, ↓reduceIte, Option.some.injEq] at hd
          subst hd
          exact ⟨rec, by simp [updateRec, chargeId], rfl⟩
        · simp only [Scheduler.debit, Scheduler.put, eq, ↓reduceIte] at hd
          obtain ⟨r, hr, hdem⟩ := inv.claimsHaveRecord c d hd
          exact ⟨r, by simp [updateRec, show c ≠ rec.charge by omega, hr], hdem⟩
  | interrupt charge _ =>
    exact ⟨inv.memReach, inv.ledgerPath, inv.retiredSound, inv.recordsBound, inv.claimsHaveRecord⟩
  | fault faulted =>
    cases faulted
    exact ⟨inv.memReach, Scheduler.Path.snoc inv.ledgerPath .fault,
      inv.retiredSound, inv.recordsBound, inv.claimsHaveRecord⟩
  | refund charge why bound _ _ _ _ credited =>
    cases credited with
    | refund issued held evd =>
      rename_i d
      have lPath := Scheduler.Path.snoc inv.ledgerPath (.refund issued held evd)
      refine ⟨inv.memReach, lPath, inv.retiredSound, ?_, ?_⟩
      · intro c r hc
        by_cases eq : c = charge
        · subst eq; simp [updateRec] at hc
        · simp only [updateRec, eq, ↓reduceIte] at hc
          obtain ⟨lt, cl, cid, ne, kb⟩ := inv.recordsBound c r hc
          exact ⟨lt, by simp [Scheduler.credit, Scheduler.put, eq, cl], cid, ne, kb⟩
      · intro c d' hd
        by_cases eq : c = charge
        · subst eq; simp [Scheduler.credit, Scheduler.put] at hd
        · simp only [Scheduler.credit, Scheduler.put, eq, ↓reduceIte] at hd
          obtain ⟨r, hr, hdem⟩ := inv.claimsHaveRecord c d' hd
          exact ⟨r, by simp [updateRec, eq, hr], hdem⟩

private theorem jointPath_inv {s t : JointState n Reader Resource}
    (inv : JointInv s) (path : JointPath s t) : JointInv t ∧ t.cap = s.cap := by
  induction path with
  | refl => exact ⟨inv, rfl⟩
  | next _ step ih =>
    exact ⟨jointInv_step ih.1 step, (jointStep_preserves_cap step).trans ih.2⟩

private theorem jointPath_ledger {s t : JointState n Reader Resource}
    (path : JointPath s t) : Scheduler.Path s.ledger t.ledger := by
  induction path with
  | refl => exact .refl
  | next _ step ih =>
    cases step with
    | issueEvent | memStep | interrupt => exact ih
    | enroll _ _ _ _ _ granted => exact .snoc ih granted
    | fault faulted => exact .snoc ih faulted
    | refund _ _ _ _ _ _ _ credited => exact .snoc ih credited

/-- BRG-02 (part 1). Every reachable joint state preserves per-allocation memory
    reachability, per-coordinate capacity conservation, retirement-log soundness
    (no outstanding reader and no future grant/start at any logged generation),
    and 1-to-1 correspondence between live scheduler claims and frozen owner records. -/
theorem jointInvariant {s : JointState n Reader Resource} (reach : JointReachable s) :
    JointInv s ∧
    (∀ x, s.ledger.free x + Scheduler.charged s.ledger x = s.cap x) ∧
    (∀ a g, (a, g) ∈ s.retiredLog →
      (∀ k, k.generation = g → ¬ Memory.Outstanding (s.mem a) k) ∧
      (∀ (k : Memory.Ticket Reader) u v, k.generation = g → Memory.Path (s.mem a) u →
        ¬ Memory.Step u (.grant k) v ∧ ¬ Memory.Step u (.start k) v)) := by
  have initInv : JointInv (JointState.initial s.cap) :=
    ⟨fun _ => .refl, .refl, fun _ _ h => by simp [JointState.initial] at h,
     fun _ _ h => by simp [JointState.initial] at h,
     fun _ _ h => by simp [JointState.initial, Scheduler.empty] at h⟩
  have inv := (jointPath_inv initInv reach).1
  have capLaw := Scheduler.capacity inv.ledgerPath
  refine ⟨inv, fun x => (capLaw.2 x).1, ?_⟩
  intro a g hmem
  have ret := inv.retiredSound a g hmem
  have mr := inv.memReach a
  exact ⟨retiredAt_no_outstanding mr ret, fun k u v kg later =>
    retiredAt_no_grant_or_start mr ret k kg later⟩

/-- BRG-02 (part 2 — No-bypass joint refund safety). Any joint transition that
    clears a live claim c MUST be JointStep.refund c why for c's frozen nonempty
    OwnerRecord: every other claim, record and issue log is untouched, every bound
    obligation o ∈ rec.obligations has its exact (o.alloc, o.key.slotGeneration)
    retired (barring outstanding reads and future grants/starts across arbitrary
    reissues), interrupted submissions cannot take cleanAbort, capacity stays
    conserved, and no continuation can refund c a second time. -/
theorem jointRefundSafe {s s' : JointState n Reader Resource}
    {ev : JointEvent n Reader Resource} {c : Nat} {d : Scheduler.Demand Resource}
    (reach : JointReachable s) (step : JointStep s ev s')
    (wasLive : s.ledger.claims c = some d) (cleared : s'.ledger.claims c = none) :
    ∃ (why : Scheduler.Receipt) (rec : OwnerRecord n Resource),
      ev = .refund c why ∧
      s.records c = some rec ∧
      s'.records c = none ∧
      rec.demand = d ∧
      rec.obligations ≠ [] ∧
      (why = .cleanAbort ∨ why = .finalUse) ∧
      (s.interrupted c = true → why ≠ .cleanAbort) ∧
      (∀ c', c' ≠ c → s'.ledger.claims c' = s.ledger.claims c' ∧ s'.records c' = s.records c') ∧
      (∀ o ∈ rec.obligations,
        o.key = rec.plan.key o.alloc.rank ∧
        Lifecycle.Route rec.plan o.alloc.rank (Distributed.replay rec.plan (s.issueLog c)) why ∧
        (why = .cleanAbort → Distributed.Event.grant ∉ Distributed.replay rec.plan (s.issueLog c)) ∧
        (why = .finalUse → Distributed.Event.grant ∈ Distributed.replay rec.plan (s.issueLog c)) ∧
        (o.alloc, o.key.slotGeneration) ∈ s.retiredLog ∧
        (∀ k, k.generation = o.key.slotGeneration → ¬ Memory.Outstanding (s'.mem o.alloc) k) ∧
        (∀ (k : Memory.Ticket Reader) u v, k.generation = o.key.slotGeneration →
          Memory.Path (s'.mem o.alloc) u →
          ¬ Memory.Step u (.grant k) v ∧ ¬ Memory.Step u (.start k) v)) ∧
      (∀ x, s'.ledger.free x + Scheduler.charged s'.ledger x = s.cap x) ∧
      (∀ u, JointPath s' u → ∀ reason v, ¬ JointStep u (.refund c reason) v) := by
  obtain ⟨inv, _, retProps⟩ := jointInvariant reach
  cases step with
  | issueEvent | memStep | interrupt =>
    simp [wasLive] at cleared
  | fault faulted =>
    cases faulted
    simp [wasLive] at cleared
  | enroll rec _ _ _ _ granted =>
    cases granted with
    | grant _ _ =>
      have lt : c < s.ledger.next := by
        obtain ⟨_, hr, _⟩ := inv.claimsHaveRecord c d wasLive
        exact (inv.recordsBound c _ hr).1
      have ne : c ≠ s.ledger.next := by omega
      simp [Scheduler.debit, Scheduler.put, ne, wasLive] at cleared
  | refund c0 why bound allowedWhy notInt allRouted allRetired credited =>
    rename_i rec _
    cases credited with
    | refund issued held evd =>
      rename_i d0
      have eqc : c0 = c := by
        by_cases h : c0 = c
        · exact h
        · have ne : c ≠ c0 := fun he => h he.symm
          simp [Scheduler.credit, Scheduler.put, ne, wasLive] at cleared
      subst c0
      have hd : d0 = d := by rw [wasLive] at held; exact Option.some.inj held.symm
      subst d0
      obtain ⟨_, recClaim, _, nonempty, keyBound⟩ := inv.recordsBound c rec bound
      have hdem : rec.demand = d := by rw [wasLive] at recClaim; exact Option.some.inj recClaim.symm
      have s'Reach : JointReachable { s with
          ledger := Scheduler.credit s.ledger c d
          records := updateRec s.records c none } := by
        have hstep : JointStep s (.refund c why) { s with
            ledger := Scheduler.credit s.ledger c d
            records := updateRec s.records c none } :=
          .refund c why bound allowedWhy notInt allRouted allRetired (.refund issued held evd)
        exact JointPath.next reach hstep
      have s'Cons := (jointInvariant s'Reach).2.1
      refine ⟨why, rec, rfl, bound, by simp [updateRec], hdem, nonempty, allowedWhy, ?_, ?_, ?_, s'Cons, ?_⟩
      · intro hint hca
        have := notInt hca
        simp [hint] at this
      · intro c' hne
        exact ⟨by simp [Scheduler.credit, Scheduler.put, hne], by simp [updateRec, hne]⟩
      · intro o ho
        have kb := keyBound o ho
        have rt := allRouted o ho
        have hret := allRetired o ho
        have aud := Distributed.reachableAudit rec.plan (s.issueLog c)
        have rp := retProps o.alloc o.key.slotGeneration hret
        refine ⟨kb, rt, ?_, ?_, hret, rp.1, rp.2⟩
        · intro hca hg
          rw [hca] at rt
          exact aud.exclusive hg (aud.closed rt).1
        · intro hfu
          rw [hfu] at rt
          exact aud.ticketed o.alloc.rank _ rt
      · intro u path reason v again
        cases again with
        | refund _ _ _ _ _ _ _ credited2 =>
          exact Scheduler.noSecondRefund (.refund issued held evd) (jointPath_ledger path) reason _ credited2

private theorem refund_elim {s t : JointState n Reader Resource} {c : Nat} {why : Scheduler.Receipt}
    (h : JointStep s (.refund c why) t) :
    ∃ rec, s.records c = some rec ∧
      (why = .cleanAbort → s.interrupted c = false) ∧
      (∀ o ∈ rec.obligations, (o.alloc, o.key.slotGeneration) ∈ s.retiredLog) := by
  cases h with
  | refund _ _ bound _ notInt _ allRet _ => exact ⟨_, bound, notInt, allRet⟩

/-! ## Concrete fixtures, isolated negative controls and positive witness for BRG-02 -/

namespace Witness

def cap2 : Scheduler.Demand Bool := fun _ => 2
def dem1 : Scheduler.Demand Bool := fun _ => 1
def planA : Distributed.Plan 1 := ⟨7, 41, 99, fun _ => 0⟩
def planB : Distributed.Plan 1 := ⟨7, 42, 100, fun _ => 0⟩
def allocR0A : AllocationId 1 := ⟨0, 100, 0, 4096⟩
def allocR0B : AllocationId 1 := ⟨0, 200, 4096, 4096⟩
def allocR1  : AllocationId 1 := ⟨1, 300, 0, 4096⟩
def obR0B : RangeObligation 1 := ⟨allocR0B, planA.key 0⟩
def obR0A : RangeObligation 1 := ⟨allocR0A, planA.key 0⟩
def obR1  : RangeObligation 1 := ⟨allocR1, planA.key 1⟩
def obR0B_planB : RangeObligation 1 := ⟨allocR0B, planB.key 0⟩
def recSingleB : OwnerRecord 1 Bool := ⟨planA, 0, dem1, [obR0B]⟩
def recTwoRank : OwnerRecord 1 Bool := ⟨planA, 0, dem1, [obR0A, obR1]⟩
def recSecondPlanB : OwnerRecord 1 Bool := ⟨planB, 1, dem1, [obR0B_planB]⟩
def reader0 : Memory.Ticket Unit := ⟨0, ()⟩

private def stepIssueList (charge : Nat) :
    JointState 1 Unit Bool → List (Distributed.Event 1) → JointState 1 Unit Bool
  | s, [] => s
  | s, e :: es => stepIssueList charge { s with issueLog := appendIssue s.issueLog charge e } es

private theorem stepIssueList_reach (charge : Nat) (s : JointState 1 Unit Bool)
    (es : List (Distributed.Event 1)) (h : JointReachable s) :
    JointReachable (stepIssueList charge s es) ∧
    (stepIssueList charge s es).cap = s.cap ∧
    (stepIssueList charge s es).ledger = s.ledger ∧
    (stepIssueList charge s es).mem = s.mem ∧
    (stepIssueList charge s es).records = s.records ∧
    (stepIssueList charge s es).interrupted = s.interrupted ∧
    (stepIssueList charge s es).retiredLog = s.retiredLog ∧
    (stepIssueList charge s es).issueLog charge = s.issueLog charge ++ es ∧
    (∀ c', c' ≠ charge → (stepIssueList charge s es).issueLog c' = s.issueLog c') := by
  induction es generalizing s with
  | nil =>
    exact ⟨h, rfl, rfl, rfl, rfl, rfl, rfl, by simp [stepIssueList], fun _ _ => rfl⟩
  | cons e es ih =>
    let s1 := { s with issueLog := appendIssue s.issueLog charge e }
    have h1 : JointReachable s1 := .next h (.issueEvent charge e)
    obtain ⟨hr, hcap, hled, hmem, hrec, hint, hret, hlog, hoth⟩ := ih s1 h1
    refine ⟨hr, hcap, hled, hmem, hrec, hint, hret, ?_, ?_⟩
    · simp only [stepIssueList]
      rw [hlog]
      simp [s1, appendIssue, List.append_assoc]
    · intro c' hne
      simp only [stepIssueList]
      rw [hoth c' hne]
      simp [s1, appendIssue, hne]

def ticketEventsA : List (Distributed.Event 1) :=
  [.prepare 0 (planA.key 0), .prepare 1 (planA.key 1), .grant,
   .ticket 0 (planA.key 0), .ticket 1 (planA.key 1)]

def abortEventsA : List (Distributed.Event 1) :=
  [.beginAbort, .abortAck 0 (planA.key 0), .abortAck 1 (planA.key 1), .clean]

end Witness

open Witness

/-- Negative Control 1 (Isolated same-generation substitution refused):
    Charge 0 binds range B (allocId=200, gen=0) with an armed reader, has full
    distributed final-use tickets routed in its own issueLog, and a live claim;
    range A (allocId=100, gen=0) retires at the identical generation 0.
    All non-retirement prerequisites for .finalUse are satisfied, isolating
    allRetired on physical AllocationId as the sole guard blocking refund. -/
theorem swappedSameGenRefused :
    ∃ s : JointState 1 Unit Bool,
      JointReachable s ∧
      s.records 0 = some recSingleB ∧
      s.ledger.claims 0 = some dem1 ∧
      (∀ o ∈ recSingleB.obligations,
        Lifecycle.Route recSingleB.plan o.alloc.rank
          (Distributed.replay recSingleB.plan (s.issueLog 0)) .finalUse) ∧
      (allocR0A, 0) ∈ s.retiredLog ∧
      (s.mem allocR0A).generation = (s.mem allocR0B).generation ∧
      Memory.Outstanding (s.mem allocR0B) reader0 ∧
      (∀ why t, ¬ JointStep s (.refund 0 why) t) := by
  let s0 : JointState 1 Unit Bool := JointState.initial cap2
  have g0 : Scheduler.Step s0.ledger (.grant dem1) (Scheduler.debit s0.ledger dem1) :=
    .grant rfl (fun r => by cases r <;> decide)
  let s1 := { s0 with ledger := Scheduler.debit s0.ledger dem1,
                      records := updateRec s0.records 0 (some recSingleB) }
  have h1 : JointReachable s1 := .next .refl (.enroll recSingleB (by decide)
    (by intro o ho; simp [recSingleB] at ho; subst ho; rfl)
    (by intro o ho; simp [recSingleB] at ho; subst ho; exact ⟨rfl, rfl⟩)
    rfl g0)
  let s2 := Witness.stepIssueList 0 s1 ticketEventsA
  obtain ⟨h2, _, hled2, hmem2, hrec2, _, hret2, hlog2, _⟩ :=
    Witness.stepIssueList_reach 0 s1 ticketEventsA h1
  let mB1 := Memory.record (Memory.initial : Memory.State Unit) reader0 .reserved true
  let mB2 := Memory.mark mB1 reader0 .armed
  have mInitB : s2.mem allocR0B = Memory.initial := by rw [hmem2]; rfl
  let s3 := { s2 with mem := updateMem s2.mem allocR0B mB1 }
  have h3 : JointReachable s3 :=
    .next h2 (.memStep allocR0B (.register reader0) (by rw [mInitB]; exact .register reader0 rfl rfl rfl))
  let s4 := { s3 with mem := updateMem s3.mem allocR0B mB2 }
  have h4 : JointReachable s4 := .next h3 (.memStep allocR0B (.grant reader0)
    (by change Memory.Step (updateMem s2.mem allocR0B mB1 allocR0B) (.grant reader0) mB2
        simp only [updateMem, ↓reduceIte]
        exact .grant reader0 rfl rfl rfl))
  have neAB : allocR0A ≠ allocR0B := by decide
  have mInitA : s4.mem allocR0A = Memory.initial := by
    simp only [s4, s3, updateMem, neAB, ↓reduceIte]
    rw [hmem2]; rfl
  let s5 := { s4 with mem := updateMem s4.mem allocR0A { Memory.initial with mode := .draining } }
  have h5 : JointReachable s5 := .next h4 (.memStep allocR0A .close (by rw [mInitA]; exact .close rfl))
  let s6 := { s5 with
    mem := updateMem s5.mem allocR0A { Memory.initial with mode := .reusable }
    retiredLog := (allocR0A, (s5.mem allocR0A).generation) :: s5.retiredLog }
  have h6 : JointReachable s6 := .next h5 (.memStep allocR0A .retire
    (by change Memory.Step (updateMem s4.mem allocR0A { Memory.initial with mode := .draining } allocR0A)
          .retire { Memory.initial with mode := .reusable }
        simp only [updateMem, ↓reduceIte]
        exact .retire rfl (fun _ _ => rfl)))
  have hlog6 : s6.issueLog 0 = ticketEventsA := by
    change s2.issueLog 0 = ticketEventsA
    simpa [s1, s0, JointState.initial] using hlog2
  have hret6 : s6.retiredLog = [(allocR0A, 0)] := by
    have gA : (s5.mem allocR0A).generation = 0 := by simp [s5, updateMem, Memory.initial]
    change (allocR0A, (s5.mem allocR0A).generation) :: s2.retiredLog = [(allocR0A, 0)]
    rw [gA, hret2]
    rfl
  refine ⟨s6, h6, ?_, ?_, ?_, ?_, ?_, ?_, ?_⟩
  · change s2.records 0 = some recSingleB
    rw [hrec2]; simp [s1, updateRec]
  · change s2.ledger.claims 0 = some dem1
    rw [hled2]; simp [s1, s0, JointState.initial, Scheduler.empty, Scheduler.debit, Scheduler.put]
  · intro o ho
    rw [hlog6]
    simp only [recSingleB, List.mem_cons, List.not_mem_nil, or_false] at ho
    subst ho
    change Distributed.Event.ticket 0 (planA.key 0) ∈ Distributed.replay planA ticketEventsA
    decide
  · rw [hret6]; exact List.mem_cons_self
  · have hA : (s6.mem allocR0A).generation = 0 := by simp [s6, updateMem, Memory.initial]
    have hB : (s6.mem allocR0B).generation = 0 := by
      simp [s6, s5, s4, updateMem, neAB.symm, mB2, mB1, Memory.mark, Memory.record, Memory.initial]
    rw [hA, hB]
  · left
    simp [s6, s5, s4, updateMem, neAB.symm, mB2, Memory.mark]
  · intro why t hstep
    obtain ⟨rec, bound, _, allRet⟩ := refund_elim hstep
    have hrec : recSingleB = rec := by
      have h : s6.records 0 = some recSingleB := by
        change s2.records 0 = some recSingleB
        rw [hrec2]; simp [s1, updateRec]
      rw [h] at bound
      exact Option.some.inj bound
    subst hrec
    have inLog := allRet obR0B (by simp [recSingleB])
    rw [hret6] at inLog
    simp [obR0B, neAB.symm] at inLog

/-- Negative Control 2 (Isolated missing-rank partial refund refused):
    Charge 0 binds both rank 0 (allocR0A) and rank 1 (allocR1) with full
    distributed final-use tickets routed for both ranks and a live claim.
    Retiring rank 0 alone cannot authorize refunding charge 0 while rank 1
    remains unretired. -/
theorem missingRankRefused :
    ∃ s : JointState 1 Unit Bool,
      JointReachable s ∧
      s.records 0 = some recTwoRank ∧
      s.ledger.claims 0 = some dem1 ∧
      (∀ o ∈ recTwoRank.obligations,
        Lifecycle.Route recTwoRank.plan o.alloc.rank
          (Distributed.replay recTwoRank.plan (s.issueLog 0)) .finalUse) ∧
      (allocR0A, 0) ∈ s.retiredLog ∧
      (allocR1, 0) ∉ s.retiredLog ∧
      (∀ why t, ¬ JointStep s (.refund 0 why) t) := by
  let s0 : JointState 1 Unit Bool := JointState.initial cap2
  have g0 : Scheduler.Step s0.ledger (.grant dem1) (Scheduler.debit s0.ledger dem1) :=
    .grant rfl (fun r => by cases r <;> decide)
  let s1 := { s0 with ledger := Scheduler.debit s0.ledger dem1,
                      records := updateRec s0.records 0 (some recTwoRank) }
  have h1 : JointReachable s1 := .next .refl (.enroll recTwoRank (by decide)
    (by intro o ho; simp [recTwoRank] at ho; rcases ho with rfl | rfl <;> rfl)
    (by intro o ho; simp [recTwoRank] at ho; rcases ho with rfl | rfl <;> exact ⟨rfl, rfl⟩)
    rfl g0)
  let s2 := Witness.stepIssueList 0 s1 ticketEventsA
  obtain ⟨h2, _, hled2, hmem2, hrec2, _, hret2, hlog2, _⟩ :=
    Witness.stepIssueList_reach 0 s1 ticketEventsA h1
  have mInit0 : s2.mem allocR0A = Memory.initial := by rw [hmem2]; rfl
  let s3 := { s2 with mem := updateMem s2.mem allocR0A { Memory.initial with mode := .draining } }
  have h3 : JointReachable s3 := .next h2 (.memStep allocR0A .close (by rw [mInit0]; exact .close rfl))
  let s4 := { s3 with
    mem := updateMem s3.mem allocR0A { Memory.initial with mode := .reusable }
    retiredLog := (allocR0A, (s3.mem allocR0A).generation) :: s3.retiredLog }
  have h4 : JointReachable s4 := .next h3 (.memStep allocR0A .retire
    (by change Memory.Step (updateMem s2.mem allocR0A { Memory.initial with mode := .draining } allocR0A)
          .retire { Memory.initial with mode := .reusable }
        simp only [updateMem, ↓reduceIte]
        exact .retire rfl (fun _ _ => rfl)))
  have hlog4 : s4.issueLog 0 = ticketEventsA := by
    change s2.issueLog 0 = ticketEventsA
    simpa [s1, s0, JointState.initial] using hlog2
  have hret4 : s4.retiredLog = [(allocR0A, 0)] := by
    have g0' : (s3.mem allocR0A).generation = 0 := by simp [s3, updateMem, Memory.initial]
    change (allocR0A, (s3.mem allocR0A).generation) :: s2.retiredLog = [(allocR0A, 0)]
    rw [g0', hret2]
    rfl
  have ne01 : allocR1 ≠ allocR0A := by decide
  refine ⟨s4, h4, ?_, ?_, ?_, ?_, ?_, ?_⟩
  · change s2.records 0 = some recTwoRank
    rw [hrec2]; simp [s1, updateRec]
  · change s2.ledger.claims 0 = some dem1
    rw [hled2]; simp [s1, s0, JointState.initial, Scheduler.empty, Scheduler.debit, Scheduler.put]
  · intro o ho
    rw [hlog4]
    simp only [recTwoRank, List.mem_cons, List.not_mem_nil, or_false] at ho
    rcases ho with rfl | rfl
    · change Distributed.Event.ticket 0 (planA.key 0) ∈ Distributed.replay planA ticketEventsA
      decide
    · change Distributed.Event.ticket 1 (planA.key 1) ∈ Distributed.replay planA ticketEventsA
      decide
  · rw [hret4]; exact List.mem_cons_self
  · rw [hret4]; simp [ne01]
  · intro why t hstep
    obtain ⟨rec, bound, _, allRet⟩ := refund_elim hstep
    have hrec : recTwoRank = rec := by
      have h : s4.records 0 = some recTwoRank := by
        change s2.records 0 = some recTwoRank
        rw [hrec2]; simp [s1, updateRec]
      rw [h] at bound
      exact Option.some.inj bound
    subst hrec
    have inLog := allRet obR1 (by simp [recTwoRank])
    rw [hret4] at inLog
    simp [obR1, ne01] at inLog

/-- Negative Control 3 (Isolated interrupted cleanAbort refusal + reachable cleanAbort witness):
    In pre-interrupt state sPre, charge 0 has full clean-abort acknowledgements
    routed in its issueLog and full retirement of allocR0B—so JointStep.refund 0 .cleanAbort
    IS enabled (proving cleanAbort reachability). Stepping JointStep.interrupt 0
    produces sPost where every other prerequisite still holds yet cleanAbort is blocked,
    isolating notInterrupted as the sole guard. -/
theorem interruptedCleanAbortRefused :
    ∃ sPre sPost : JointState 1 Unit Bool,
      JointReachable sPre ∧
      (∃ t, JointStep sPre (.refund 0 .cleanAbort) t) ∧
      JointStep sPre (.interrupt 0) sPost ∧
      sPost.records 0 = some recSingleB ∧
      sPost.interrupted 0 = true ∧
      (∀ o ∈ recSingleB.obligations,
        Lifecycle.Route recSingleB.plan o.alloc.rank
          (Distributed.replay recSingleB.plan (sPost.issueLog 0)) .cleanAbort) ∧
      (allocR0B, 0) ∈ sPost.retiredLog ∧
      (∀ t, ¬ JointStep sPost (.refund 0 .cleanAbort) t) := by
  let s0 : JointState 1 Unit Bool := JointState.initial cap2
  have g0 : Scheduler.Step s0.ledger (.grant dem1) (Scheduler.debit s0.ledger dem1) :=
    .grant rfl (fun r => by cases r <;> decide)
  let s1 := { s0 with ledger := Scheduler.debit s0.ledger dem1,
                      records := updateRec s0.records 0 (some recSingleB) }
  have h1 : JointReachable s1 := .next .refl (.enroll recSingleB (by decide)
    (by intro o ho; simp [recSingleB] at ho; subst ho; rfl)
    (by intro o ho; simp [recSingleB] at ho; subst ho; exact ⟨rfl, rfl⟩)
    rfl g0)
  let s2 := Witness.stepIssueList 0 s1 abortEventsA
  obtain ⟨h2, _, hled2, hmem2, hrec2, hint2, hret2, hlog2, _⟩ :=
    Witness.stepIssueList_reach 0 s1 abortEventsA h1
  have mInitB : s2.mem allocR0B = Memory.initial := by rw [hmem2]; rfl
  let s3 := { s2 with mem := updateMem s2.mem allocR0B { Memory.initial with mode := .draining } }
  have h3 : JointReachable s3 := .next h2 (.memStep allocR0B .close (by rw [mInitB]; exact .close rfl))
  let sPre := { s3 with
    mem := updateMem s3.mem allocR0B { Memory.initial with mode := .reusable }
    retiredLog := (allocR0B, (s3.mem allocR0B).generation) :: s3.retiredLog }
  have hPre : JointReachable sPre := .next h3 (.memStep allocR0B .retire
    (by change Memory.Step (updateMem s2.mem allocR0B { Memory.initial with mode := .draining } allocR0B)
          .retire { Memory.initial with mode := .reusable }
        simp only [updateMem, ↓reduceIte]
        exact .retire rfl (fun _ _ => rfl)))
  have hRecPre : sPre.records 0 = some recSingleB := by
    change s2.records 0 = some recSingleB
    rw [hrec2]; simp [s1, updateRec]
  have hLogPre : sPre.issueLog 0 = abortEventsA := by
    change s2.issueLog 0 = abortEventsA
    simpa [s1, s0, JointState.initial] using hlog2
  have hRetPre : sPre.retiredLog = [(allocR0B, 0)] := by
    have gB : (s3.mem allocR0B).generation = 0 := by simp [s3, updateMem, Memory.initial]
    change (allocR0B, (s3.mem allocR0B).generation) :: s2.retiredLog = [(allocR0B, 0)]
    rw [gB, hret2]
    rfl
  have hIntPre : sPre.interrupted 0 = false := by
    change s2.interrupted 0 = false
    rw [hint2]; rfl
  have hRoute : ∀ o ∈ recSingleB.obligations,
      Lifecycle.Route recSingleB.plan o.alloc.rank
        (Distributed.replay recSingleB.plan (sPre.issueLog 0)) .cleanAbort := by
    intro o ho
    rw [hLogPre]
    simp only [recSingleB, List.mem_cons, List.not_mem_nil, or_false] at ho
    subst ho
    change Distributed.Event.clean ∈ Distributed.replay planA abortEventsA
    decide
  have hLPre : sPre.ledger = Scheduler.debit (Scheduler.empty cap2) dem1 := by
    change s2.ledger = Scheduler.debit (Scheduler.empty cap2) dem1
    exact hled2
  have credPre : Scheduler.Step sPre.ledger (.refund 0 .cleanAbort)
      (Scheduler.credit sPre.ledger 0 dem1) :=
    .refund (by rw [hLPre]; simp [Scheduler.debit, Scheduler.empty])
      (by rw [hLPre]; simp [Scheduler.debit, Scheduler.empty, Scheduler.put])
      (Or.inl (by rw [hLPre]; simp [Scheduler.debit, Scheduler.empty]))
  have hCanClean : ∃ t, JointStep sPre (.refund 0 .cleanAbort) t :=
    ⟨{ sPre with ledger := Scheduler.credit sPre.ledger 0 dem1,
                 records := updateRec sPre.records 0 none },
     .refund 0 .cleanAbort hRecPre (Or.inl rfl) (fun _ => hIntPre) hRoute
       (by intro o ho; rw [hRetPre]; simp only [recSingleB, List.mem_cons, List.not_mem_nil, or_false] at ho
           subst ho; simp [obR0B, planA, Distributed.Plan.key])
       credPre⟩
  let sPost := { sPre with interrupted := markInterrupted sPre.interrupted 0 }
  have hIntStep : JointStep sPre (.interrupt 0) sPost :=
    .interrupt (rec := recSingleB) 0 hRecPre
  refine ⟨sPre, sPost, hPre, hCanClean, hIntStep, hRecPre,
    by simp [sPost, markInterrupted], hRoute,
    by change (allocR0B, 0) ∈ sPre.retiredLog; rw [hRetPre]; exact List.mem_cons_self, ?_⟩
  intro t hstep
  obtain ⟨_, _, notInt, _⟩ := refund_elim hstep
  have hf := notInt rfl
  simp [sPost, markInterrupted] at hf

/-- Nontrivial reachable positive witness for BRG-02 with distinct plans across
    two concurrent charges:
    Charge 0 (planA, two ranks [allocR0A, allocR1]) and Charge 1 (planB, allocR0B)
    coexist without cross-plan issue-log crosstalk; charge 0 runs through prepare,
    grant, tickets on both ranks, delayed reader start after close + finish +
    receipt + retire on rank 0, retire on rank 1, and JointStep.refund 0 .finalUse,
    while charge 1's own planB issueLog stays empty and charge 1 remains live. -/
theorem jointReleaseWitness :
    ∃ s s' : JointState 1 Unit Bool,
      JointReachable s ∧
      JointStep s (.refund 0 .finalUse) s' ∧
      planA.issue ≠ planB.issue ∧
      s.ledger.claims 0 = some dem1 ∧
      s'.ledger.claims 0 = none ∧
      s'.ledger.claims 1 = some dem1 ∧
      s'.records 1 = some recSecondPlanB ∧
      s'.issueLog 1 = [] ∧
      s'.ledger.free false = 1 ∧
      s'.ledger.free true = 1 := by
  let s0 : JointState 1 Unit Bool := JointState.initial cap2
  have g0 : Scheduler.Step s0.ledger (.grant dem1) (Scheduler.debit s0.ledger dem1) :=
    .grant rfl (fun r => by cases r <;> decide)
  let s1 := { s0 with ledger := Scheduler.debit s0.ledger dem1,
                      records := updateRec s0.records 0 (some recTwoRank) }
  have h1 : JointReachable s1 := .next .refl (.enroll recTwoRank (by decide)
    (by intro o ho; simp [recTwoRank] at ho; rcases ho with rfl | rfl <;> rfl)
    (by intro o ho; simp [recTwoRank] at ho; rcases ho with rfl | rfl <;> exact ⟨rfl, rfl⟩)
    rfl g0)
  have g1 : Scheduler.Step s1.ledger (.grant dem1) (Scheduler.debit s1.ledger dem1) :=
    .grant rfl (fun r => by cases r <;> decide)
  let s2 := { s1 with ledger := Scheduler.debit s1.ledger dem1,
                      records := updateRec s1.records 1 (some recSecondPlanB) }
  have h2 : JointReachable s2 := .next h1 (.enroll recSecondPlanB (by decide)
    (by intro o ho; simp [recSecondPlanB] at ho; subst ho; rfl)
    (by intro o ho; simp [recSecondPlanB] at ho; subst ho; exact ⟨rfl, rfl⟩)
    rfl g1)
  let s3 := Witness.stepIssueList 0 s2 ticketEventsA
  obtain ⟨h3, _, hled3, hmem3, hrec3, _, hret3, hlog3, hoth3⟩ :=
    Witness.stepIssueList_reach 0 s2 ticketEventsA h2
  let mA1 := Memory.record (Memory.initial : Memory.State Unit) reader0 .reserved true
  let mA2 := Memory.mark mA1 reader0 .armed
  let mA3 := { mA2 with mode := Memory.Mode.draining }
  let mA4 := Memory.mark mA3 reader0 .reading
  let mA5 := Memory.mark mA4 reader0 .finished
  let mA6 := Memory.record mA5 reader0 .spent false
  let mA7 := { mA6 with mode := Memory.Mode.reusable }
  have mInitA : s3.mem allocR0A = Memory.initial := by rw [hmem3]; rfl
  let s4  := { s3 with mem := updateMem s3.mem allocR0A mA1 }
  have h4 : JointReachable s4 :=
    .next h3 (.memStep allocR0A (.register reader0) (by rw [mInitA]; exact .register reader0 rfl rfl rfl))
  let s5  := { s4 with mem := updateMem s4.mem allocR0A mA2 }
  have h5 : JointReachable s5 := .next h4 (.memStep allocR0A (.grant reader0)
    (by change Memory.Step (updateMem s3.mem allocR0A mA1 allocR0A) (.grant reader0) mA2
        simp only [updateMem, ↓reduceIte]; exact .grant reader0 rfl rfl rfl))
  let s6 := { s5 with mem := updateMem s5.mem allocR0A mA3 }
  have h6 : JointReachable s6 := .next h5 (.memStep allocR0A .close
    (by change Memory.Step (updateMem s4.mem allocR0A mA2 allocR0A) .close mA3
        simp only [updateMem, ↓reduceIte]; exact .close rfl))
  let s7 := { s6 with mem := updateMem s6.mem allocR0A mA4 }
  have h7 : JointReachable s7 := .next h6 (.memStep allocR0A (.start reader0)
    (by change Memory.Step (updateMem s5.mem allocR0A mA3 allocR0A) (.start reader0) mA4
        simp only [updateMem, ↓reduceIte]; exact .start reader0 rfl))
  let s8 := { s7 with mem := updateMem s7.mem allocR0A mA5 }
  have h8 : JointReachable s8 := .next h7 (.memStep allocR0A (.finish reader0)
    (by change Memory.Step (updateMem s6.mem allocR0A mA4 allocR0A) (.finish reader0) mA5
        simp only [updateMem, ↓reduceIte]; exact .finish reader0 rfl))
  let s9 := { s8 with mem := updateMem s8.mem allocR0A mA6 }
  have h9 : JointReachable s9 := .next h8 (.memStep allocR0A (.receipt reader0)
    (by change Memory.Step (updateMem s7.mem allocR0A mA5 allocR0A) (.receipt reader0) mA6
        simp only [updateMem, ↓reduceIte]; exact .receipt reader0 rfl rfl rfl))
  have emptyA : Memory.EmptyLedger mA6 := by
    intro k _
    simp [mA6, mA5, mA4, mA3, mA2, mA1, Memory.record, Memory.mark, Memory.initial]
  let s10 := { s9 with
    mem := updateMem s9.mem allocR0A mA7
    retiredLog := (allocR0A, (s9.mem allocR0A).generation) :: s9.retiredLog }
  have h10 : JointReachable s10 := .next h9 (.memStep allocR0A .retire
    (by change Memory.Step (updateMem s8.mem allocR0A mA6 allocR0A) .retire mA7
        simp only [updateMem, ↓reduceIte]; exact .retire rfl emptyA))
  have ne1A : allocR1 ≠ allocR0A := by decide
  have mInit1 : s10.mem allocR1 = Memory.initial := by
    simp only [s10, s9, s8, s7, s6, s5, s4, updateMem, ne1A, ↓reduceIte]
    rw [hmem3]; rfl
  let s11 := { s10 with mem := updateMem s10.mem allocR1 { Memory.initial with mode := .draining } }
  have h11 : JointReachable s11 := .next h10 (.memStep allocR1 .close (by rw [mInit1]; exact .close rfl))
  let s12 := { s11 with
    mem := updateMem s11.mem allocR1 { Memory.initial with mode := .reusable }
    retiredLog := (allocR1, (s11.mem allocR1).generation) :: s11.retiredLog }
  have h12 : JointReachable s12 := .next h11 (.memStep allocR1 .retire
    (by change Memory.Step (updateMem s10.mem allocR1 { Memory.initial with mode := .draining } allocR1)
          .retire { Memory.initial with mode := .reusable }
        simp only [updateMem, ↓reduceIte]; exact .retire rfl (fun _ _ => rfl)))
  have hL12 : s12.ledger = Scheduler.debit (Scheduler.debit (Scheduler.empty cap2) dem1) dem1 := by
    change s3.ledger = _
    exact hled3
  have hClaim0 : s12.ledger.claims 0 = some dem1 := by
    rw [hL12]; simp [Scheduler.debit, Scheduler.empty, Scheduler.put]
  have cred0 : Scheduler.Step s12.ledger (.refund 0 .finalUse) (Scheduler.credit s12.ledger 0 dem1) :=
    .refund (by rw [hL12]; simp [Scheduler.debit, Scheduler.empty])
            hClaim0
            (Or.inl (by rw [hL12]; simp [Scheduler.debit, Scheduler.empty]))
  let s13 := { s12 with
    ledger := Scheduler.credit s12.ledger 0 dem1
    records := updateRec s12.records 0 none }
  have hRec0 : s12.records 0 = some recTwoRank := by
    change s3.records 0 = some recTwoRank
    rw [hrec3]
    change updateRec (updateRec (fun _ => none) 0 (some recTwoRank)) 1 (some recSecondPlanB) 0 = some recTwoRank
    simp [updateRec]
  have hLog0 : s12.issueLog 0 = ticketEventsA := by
    change s3.issueLog 0 = ticketEventsA
    simpa [s2, s1, s0, JointState.initial] using hlog3
  have hLog1 : s13.issueLog 1 = [] := by
    change s3.issueLog 1 = []
    rw [hoth3 1 (by decide)]; rfl
  have hRet12 : s12.retiredLog = [(allocR1, 0), (allocR0A, 0)] := by
    have gA : (s9.mem allocR0A).generation = 0 := by
      change (updateMem s8.mem allocR0A mA6 allocR0A).generation = 0
      simp [updateMem, mA6, mA5, mA4, mA3, mA2, mA1, Memory.record, Memory.mark, Memory.initial]
    have g1' : (s11.mem allocR1).generation = 0 := by
      change (updateMem s10.mem allocR1 { Memory.initial with mode := .draining } allocR1).generation = 0
      simp [updateMem, Memory.initial]
    change (allocR1, (s11.mem allocR1).generation) ::
           (allocR0A, (s9.mem allocR0A).generation) :: s3.retiredLog = [(allocR1, 0), (allocR0A, 0)]
    rw [g1', gA, hret3]
    rfl
  have hRefund : JointStep s12 (.refund 0 .finalUse) s13 :=
    .refund 0 .finalUse hRec0 (Or.inr rfl) (by intro h; cases h)
      (by
        intro o ho
        rw [hLog0]
        simp only [recTwoRank, List.mem_cons, List.not_mem_nil, or_false] at ho
        rcases ho with rfl | rfl
        · change Distributed.Event.ticket 0 (planA.key 0) ∈ Distributed.replay planA ticketEventsA
          decide
        · change Distributed.Event.ticket 1 (planA.key 1) ∈ Distributed.replay planA ticketEventsA
          decide)
      (by
        intro o ho
        rw [hRet12]
        simp only [recTwoRank, List.mem_cons, List.not_mem_nil, or_false] at ho
        rcases ho with rfl | rfl <;> simp [obR0A, obR1, planA, Distributed.Plan.key])
      cred0
  refine ⟨s12, s13, h12, hRefund, by decide, hClaim0, ?_, ?_, ?_, hLog1, ?_, ?_⟩
  · simp [s13, Scheduler.credit, Scheduler.put]
  · change (Scheduler.credit s12.ledger 0 dem1).claims 1 = some dem1
    rw [hL12]; simp [Scheduler.credit, Scheduler.debit, Scheduler.empty, Scheduler.put]
  · change updateRec s12.records 0 none 1 = some recSecondPlanB
    simp only [updateRec, show (1 : Nat) ≠ 0 by decide, ↓reduceIte]
    change s3.records 1 = some recSecondPlanB
    rw [hrec3]; simp [s2, updateRec]
  · change (Scheduler.credit s12.ledger 0 dem1).free false = 1
    rw [hL12]; simp [Scheduler.credit, Scheduler.debit, Scheduler.empty, cap2, dem1]
  · change (Scheduler.credit s12.ledger 0 dem1).free true = 1
    rw [hL12]; simp [Scheduler.credit, Scheduler.debit, Scheduler.empty, cap2, dem1]

end SpecRuntime.Lifecycle.Joint
