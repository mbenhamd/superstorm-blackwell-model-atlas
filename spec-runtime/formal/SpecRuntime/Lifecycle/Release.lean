import SpecRuntime.Memory.Retirement
import SpecRuntime.Scheduler.Capacity
import SpecRuntime.Distributed.Issue

/- A narrow bridge for one rank, one charged range, one frozen attempt.
   The owner supplies a trustworthy binding of the charge and physical slot.
   The theorem checks what may follow from a receipt, never its physical truth. -/
namespace SpecRuntime.Lifecycle

variable {n : Nat} {Reader Resource : Type} [DecidableEq Reader]

structure Binding where
  key : Distributed.Key
  charge : Nat

def Route (p : Distributed.Plan n) (r : Distributed.Rank n)
    (log : Distributed.Ledger n) (why : Scheduler.Receipt) : Prop :=
  match why with
  | .cleanAbort => .clean ∈ log
  | .finalUse => .ticket r (p.key r) ∈ log
  | .isolation => False

/-- Only refund the binding whose generation has just been retired.
    Keep the charge key distinct from the possibly sparse issue number. -/
structure Release (p : Distributed.Plan n) (r : Distributed.Rank n)
    (history : List (Distributed.Event n)) (b : Binding) (cap : Scheduler.Demand Resource)
    (before after : Scheduler.Ledger Resource) (why : Scheduler.Receipt)
    (m t : Memory.State Reader) : Prop where
  identity : b.key = p.key r
  generation : b.key.slotGeneration = m.generation
  route : Route p r (Distributed.replay p history) why
  memory : Memory.Reachable m
  retired : Memory.Step m .retire t
  ledger : Scheduler.Path (Scheduler.empty cap) before
  refund : Scheduler.Step before (.refund b.charge why) after

theorem refund_safe {p : Distributed.Plan n} {r : Distributed.Rank n}
    {history : List (Distributed.Event n)} {b : Binding} {cap : Scheduler.Demand Resource}
    {before after : Scheduler.Ledger Resource} {why : Scheduler.Receipt}
    {m t : Memory.State Reader} (ok : Release p r history b cap before after why m t) :
    (p.slot r = m.generation) ∧
    (why = .cleanAbort → Distributed.Event.grant ∉ Distributed.replay p history) ∧
    (why = .finalUse → Distributed.Event.grant ∈ Distributed.replay p history) ∧
    (∀ k, ¬ Memory.Outstanding t k) ∧
    (∀ (k : Memory.Ticket Reader) u v, k.generation = b.key.slotGeneration →
      Memory.Path t u → ¬ Memory.Step u (.grant k) v ∧ ¬ Memory.Step u (.start k) v) ∧
    (∀ x, after.free x + Scheduler.charged after x = cap x) ∧
    (∀ u, Scheduler.Path after u → ∀ reason v,
      ¬ Scheduler.Step u (.refund b.charge reason) v) := by
  have inv := Distributed.reachableAudit p history
  have reached : Memory.Reachable t := .next ok.memory ok.retired
  have mode : t.mode = .reusable := by cases ok.retired; rfl
  have same : m.generation = t.generation := by cases ok.retired; rfl
  have account := Scheduler.capacity (Scheduler.Path.snoc ok.ledger ok.refund)
  refine ⟨?_, ?_, ?_, (Memory.retirement_safe reached).2 mode, ?_,
    fun x => (account.2 x).1, fun _ suffix => Scheduler.noSecondRefund ok.refund suffix⟩
  · rw [← ok.generation, ok.identity]
    rfl
  · intro h grant
    have route := ok.route
    rw [h] at route
    exact inv.exclusive grant (inv.closed route).1
  · intro h
    have route := ok.route
    rw [h] at route
    exact inv.ticketed r _ route
  · intro k u v gen later
    have old := gen.trans ok.generation
    have closed : Memory.ClosedTo t k.generation :=
      Or.inr ⟨old.trans same, by simp [mode]⟩
    exact ⟨Memory.no_grant_after_close closed later,
      Memory.no_start_after_retire ok.memory ok.retired old later⟩

private def unitCap : Scheduler.Demand Unit := fun _ => 1
private def reader : Memory.Ticket Unit := ⟨0, ()⟩

/-- Each isolated ledger accepts this trace. The memory ticket can still start. -/
theorem independentLedgers : ∃ (m : Memory.State Unit) (a : Scheduler.Ledger Unit),
    Memory.Reachable m ∧ Memory.Outstanding m reader ∧
    Scheduler.Path (Scheduler.empty unitCap) a ∧
    a.claims 0 = none ∧ Scheduler.Fits a unitCap := by
  let m₁ := Memory.record Memory.initial reader .reserved true
  let m₂ := Memory.mark m₁ reader .armed
  let a₁ := Scheduler.debit (Scheduler.empty unitCap) unitCap
  let a₂ := Scheduler.credit a₁ 0 unitCap
  refine ⟨m₂, a₂, ?_, Or.inl rfl, ?_, rfl, fun _ => Nat.le_refl 1⟩
  · have recorded : Memory.Reachable m₁ :=
      .next .refl (.register reader rfl rfl rfl)
    exact .next recorded (.grant reader rfl rfl rfl)
  · have charge : Scheduler.Path (Scheduler.empty unitCap) a₁ :=
      .snoc .refl (.grant rfl (fun _ => Nat.le_refl 1))
    exact .snoc charge (e := .refund 0 .cleanAbort)
      (.refund (d := unitCap) (Nat.lt_succ_self 0) rfl (Or.inl rfl))

private def plan : Distributed.Plan 0 := ⟨5, 37, 91, fun _ => 0⟩
private def key := plan.key 0
private def issued : List (Distributed.Event 0) := [.prepare 0 key, .grant, .ticket 0 key, .cancel]
private def aborted : List (Distributed.Event 0) := [.beginAbort, .abortAck 0 key, .clean]
private def obligation : Scheduler.Ledger Unit := Scheduler.debit (Scheduler.empty unitCap) unitCap

/-- One complete trace for each route. In the first the pre-authorized consumer
    starts after closure. The second closes an unused range. -/
theorem releaseWitness :
    (∃ (m t : Memory.State Unit), Release plan 0 issued ⟨key, 0⟩ unitCap
      obligation (Scheduler.credit obligation 0 unitCap) .finalUse m t) ∧
    (∃ (m t : Memory.State Unit), Release plan 0 aborted ⟨key, 0⟩ unitCap
      obligation (Scheduler.credit obligation 0 unitCap) .cleanAbort m t) := by
  have charged : Scheduler.Path (Scheduler.empty unitCap) obligation :=
    .snoc .refl (.grant rfl (fun _ => Nat.le_refl 1))
  have refund (why) : Scheduler.Step obligation (.refund 0 why) (Scheduler.credit obligation 0 unitCap) :=
    .refund (d := unitCap) (Nat.lt_succ_self 0) rfl (Or.inl rfl)
  constructor
  · let m₁ := Memory.record Memory.initial reader .reserved true
    let m₂ := Memory.mark m₁ reader .armed
    let m₃ := { m₂ with mode := Memory.Mode.draining }
    let m₄ := Memory.mark m₃ reader .reading
    let m₅ := Memory.mark m₄ reader .finished
    let m₆ := Memory.record m₅ reader .spent false
    have h₁ : Memory.Reachable m₁ := .next .refl (.register reader rfl rfl rfl)
    have h₂ : Memory.Reachable m₂ := .next h₁ (.grant reader rfl rfl rfl)
    have h₃ : Memory.Reachable m₃ := .next h₂ (.close rfl)
    have h₄ : Memory.Reachable m₄ := .next h₃ (.start reader rfl)
    have h₅ : Memory.Reachable m₅ := .next h₄ (.finish reader rfl)
    have h₆ : Memory.Reachable m₆ := .next h₅ (.receipt reader rfl rfl rfl)
    have empty : Memory.EmptyLedger m₆ := by
      intro k _
      simp [m₆, m₅, m₄, m₃, m₂, m₁, Memory.record, Memory.mark, Memory.initial]
    exact ⟨m₆, {m₆ with mode := .reusable}, rfl, rfl,
      by unfold Route; decide, h₆, .retire rfl empty, charged, refund _⟩
  · let m : Memory.State Unit := { Memory.initial with mode := .draining }
    have h : Memory.Reachable m := .next .refl (.close rfl)
    exact ⟨m, {m with mode := .reusable}, rfl, rfl,
      by unfold Route; decide, h, .retire rfl (fun _ _ => rfl), charged, refund _⟩

end SpecRuntime.Lifecycle
