import Std

/-! A single physical range. A reader ID names one lease, including its
    issue, rank and ordinal. The same reader can hold several distinct leases. -/
namespace SpecRuntime.Memory

structure Ticket (R : Type) where
  generation : Nat
  id : R
  deriving DecidableEq

inductive Mode where
  | issuing | draining | reusable
  deriving DecidableEq

inductive Use where
  | fresh | reserved | armed | reading | finished | spent
  deriving DecidableEq

structure State (R : Type) where
  generation : Nat
  mode : Mode
  pending : Ticket R → Bool
  /-- Semantic history, including actual device use, distinct from the pending ledger. -/
  use : Ticket R → Use

variable {R : Type}

def initial : State R := ⟨0, .issuing, fun _ => false, fun _ => .fresh⟩

def Outstanding (s : State R) (k : Ticket R) : Prop :=
  s.use k = .armed ∨ s.use k = .reading

def EmptyLedger (s : State R) : Prop :=
  ∀ k, k.generation = s.generation → s.pending k = false

def ClosedTo (s : State R) (g : Nat) : Prop :=
  g < s.generation ∨ (g = s.generation ∧ s.mode ≠ .issuing)

variable [DecidableEq R]

def mark (s : State R) (k : Ticket R) (u : Use) : State R :=
  { s with use := fun j => if j = k then u else s.use j }

def record (s : State R) (k : Ticket R) (u : Use) (b : Bool) : State R :=
  { mark s k u with pending := fun j => if j = k then b else s.pending j }

inductive Event (R : Type) where
  | register (k : Ticket R) | grant (k : Ticket R) | start (k : Ticket R)
  | finish (k : Ticket R) | receipt (k : Ticket R) | withdraw (k : Ticket R)
  | close | retire | reissue

/-- Accepted transitions. Rejected messages change no state. The finish event
    assumes a truthful last-use signal for exactly this operation. -/
inductive Step (s : State R) : Event R → State R → Prop where
  | register (k : Ticket R) (m : s.mode = .issuing) (g : k.generation = s.generation)
      (fresh : s.use k = .fresh) :
      Step s (.register k) (record s k .reserved true)
  | grant (k : Ticket R) (m : s.mode = .issuing) (g : k.generation = s.generation)
      (pre : s.use k = .reserved) :
      Step s (.grant k) (mark s k .armed)
  | start (k : Ticket R) (pre : s.use k = .armed) :
      Step s (.start k) (mark s k .reading)
  | finish (k : Ticket R) (pre : s.use k = .reading) :
      Step s (.finish k) (mark s k .finished)
  | receipt (k : Ticket R) (g : k.generation = s.generation)
      (due : s.pending k = true) (ready : s.use k = .finished) :
      Step s (.receipt k) (record s k .spent false)
  | withdraw (k : Ticket R) (pre : s.use k = .reserved) :
      Step s (.withdraw k) (record s k .spent false)
  | close (m : s.mode = .issuing) :
      Step s .close { s with mode := .draining }
  | retire (m : s.mode = .draining) (empty : EmptyLedger s) :
      Step s .retire { s with mode := .reusable }
  | reissue (m : s.mode = .reusable) :
      Step s .reissue { s with generation := s.generation + 1, mode := .issuing }

inductive Path (first : State R) : State R → Prop where
  | refl : Path first first
  | next {s t : State R} {e : Event R} (before : Path first s) (step : Step s e t) :
      Path first t

def Reachable (s : State R) : Prop := Path initial s

/-- Include both the interval before permission and any delay from physical
    completion until receipt processing. -/
def Tracked (u : Use) : Prop := u ≠ .fresh ∧ u ≠ .spent

def Covered (s : State R) : Prop :=
  ∀ k, Tracked (s.use k) →
    s.pending k = true ∧ k.generation = s.generation ∧ s.mode ≠ .reusable

variable {s t u : State R} {k : Ticket R} {e : Event R} {g : Nat}

private theorem preserveMark (h : Covered s) (pre : Tracked (s.use k)) (v : Use) :
    Covered (mark s k v) := by
  intro j hj
  by_cases eq : j = k
  · subst j
    exact h k pre
  · exact h j (by simpa [mark, eq] using hj)

private theorem endLease (h : Covered s) (k : Ticket R) :
    Covered (record s k .spent false) := by
  intro j hj
  by_cases eq : j = k
  · subst j
    simp [Tracked, record, mark] at hj
  · simpa [record, mark, eq] using h j (by simpa [record, mark, eq] using hj)

theorem covered (reach : Reachable s) : Covered s := by
  induction reach with
  | refl => simp [Covered, initial, Tracked]
  | next _ step ih =>
    cases step with
    | register k m g _ =>
      intro j hj
      by_cases eq : j = k
      · subst j
        simp [record, mark, g, m]
      · simpa [record, mark, eq] using ih j (by simpa [record, mark, eq] using hj)
    | grant _ _ _ pre | start _ pre | finish _ pre =>
      exact preserveMark ih (by simp [Tracked, pre]) _
    | receipt k _ _ _ | withdraw k _ => exact endLease ih k
    | close _ =>
      intro j hj
      obtain ⟨due, cur, _⟩ := ih j hj
      exact ⟨due, cur, by simp⟩
    | retire _ empty =>
      intro j hj
      obtain ⟨due, cur, _⟩ := ih j hj
      exact False.elim (by simp [empty j cur] at due)
    | reissue m =>
      intro j hj
      exact False.elim ((ih j hj).2.2 m)

/-- MEM-01. Release checks current debts only. Its safety covers every key,
    including an authorized read which has yet to start. -/
theorem retirement_safe (reach : Reachable s) :
    (∀ k, Outstanding s k → s.pending k = true) ∧
    (s.mode = .reusable → ∀ k, ¬ Outstanding s k) := by
  have inv (k) (active : Outstanding s k) := covered reach k (by
    rcases active with armed | reading
    · simp [Tracked, armed]
    · simp [Tracked, reading])
  exact ⟨fun j hj => (inv j hj).1, fun m j hj => (inv j hj).2.2 m⟩

theorem grant_precharged (reach : Reachable s) (authorized : Step s (.grant k) t) :
    s.pending k = true := by
  cases authorized with
  | grant _ _ _ pre => exact (covered reach k (by simp [Tracked, pre])).1

theorem start_precharged (reach : Reachable s) (began : Step s (.start k) t) :
    s.pending k = true ∧ k.generation = s.generation ∧ s.mode ≠ .reusable := by
  cases began with
  | start _ pre => exact covered reach k (by simp [Tracked, pre])

theorem stays_closed (closed : ClosedTo s g) (future : Path s t) : ClosedTo t g := by
  induction future with
  | refl => exact closed
  | next _ step ih =>
    cases step with
    | register | grant | start | finish | receipt | withdraw => exact ih
    | close | retire =>
      rcases ih with older | ⟨same, _⟩
      · exact Or.inl older
      · exact Or.inr ⟨same, by simp⟩
    | reissue =>
      apply Or.inl
      have le := ih.elim Nat.le_of_lt (fun h => Nat.le_of_eq h.1)
      exact Nat.lt_succ_of_le le

/-- MEM-02. Closing admission bars future grants on this generation even
    through arbitrary future cycles of retirement and reissue. -/
theorem no_grant_after_close (closed : ClosedTo s k.generation) (future : Path s t) :
    ¬ Step t (.grant k) u := by
  intro grant
  cases grant with
  | grant _ m gen _ =>
    rcases stays_closed closed future with older | ⟨_, shut⟩
    · exact (Nat.ne_of_lt older) gen
    · exact shut m

theorem stale_receipt (old : k.generation ≠ s.generation) : ¬ Step s (.receipt k) t := by
  intro h
  cases h with
  | receipt _ gen _ _ => exact old gen

private theorem remainsSpent (done : s.use k = .spent) (later : Path s t) :
    t.use k = .spent := by
  induction later with
  | refl => exact done
  | next _ step ih =>
    cases step with
    | register j _ _ h | grant j _ _ h | start j h | finish j h =>
      by_cases eq : k = j
      · subst j
        simp [ih] at h
      · simp [record, mark, eq, ih]
    | receipt j _ _ _ | withdraw j _ =>
      by_cases eq : k = j
      · subst j
        simp [record, mark]
      · simp [record, mark, eq, ih]
    | close | retire | reissue => exact ih

/-- A new read by the same consumer needs a distinct lease identity, even in
    the same generation. An old receipt cannot be applied twice. -/
theorem receipt_once {v : State R} (paid : Step s (.receipt k) t) (later : Path t u) :
    ¬ Step u (.register k) v ∧ ¬ Step u (.receipt k) v ∧ ¬ Step u (.start k) v := by
  have done : t.use k = .spent := by
    cases paid
    simp [record, mark]
  have terminal := remainsSpent done later
  refine ⟨?_, ?_, ?_⟩ <;> intro h <;> cases h <;> simp_all

private theorem extend (reach : Reachable s) (later : Path s t) : Reachable t := by
  induction later with
  | refl => exact reach
  | next _ step ih => exact Path.next ih step

/-- Starts can occur after closure, but never on a retired generation,
    including in the interval after the physical range was reassigned. -/
theorem no_start_after_retire {v : State R} (reach : Reachable s)
    (retired : Step s .retire t) (old : k.generation = s.generation)
    (later : Path t u) : ¬ Step u (.start k) v := by
  have persistent : k.generation < u.generation ∨
      (k.generation = u.generation ∧ u.mode = .reusable) := by
    induction later with
    | refl =>
      cases retired
      exact Or.inr ⟨old, rfl⟩
    | next _ step ih =>
      cases step with
      | register | grant | start | finish | receipt | withdraw => exact ih
      | close m | retire m =>
        rcases ih with older | ⟨_, free⟩
        · exact Or.inl older
        · simp [free] at m
      | reissue =>
        exact Or.inl (Nat.lt_succ_of_le (ih.elim Nat.le_of_lt (fun h => Nat.le_of_eq h.1)))
  intro started
  obtain ⟨_, cur, live⟩ := start_precharged (extend (Path.next reach retired) later) started
  exact persistent.elim (fun lt => Nat.ne_of_lt lt cur) (fun h => live h.2)

/-- Any finite number of distinct readers can be simultaneously armed. -/
theorem arm_many (readers : List R) (nd : readers.Nodup) :
    ∃ a : State R, Reachable a ∧ a.mode = .issuing ∧ a.generation = 0 ∧
      ∀ r, a.use ⟨0, r⟩ = if r ∈ readers then .armed else .fresh := by
  induction readers with
  | nil => exact ⟨initial, Path.refl, rfl, rfl, by simp [initial]⟩
  | cons r rs ih =>
    obtain ⟨fresh, tail⟩ := List.nodup_cons.mp nd
    obtain ⟨a, reachable, mode, gen, desc⟩ := ih tail
    let ticket : Ticket R := ⟨0, r⟩
    let booked := record a ticket .reserved true
    have book : Step a (.register ticket) booked :=
      .register ticket mode gen.symm (by simpa [ticket, fresh] using desc r)
    have spend : Step booked (.grant ticket) (mark booked ticket .armed) :=
      .grant ticket mode gen.symm (by simp [booked, record, mark])
    refine ⟨_, Path.next (Path.next reachable book) spend, mode, gen, ?_⟩
    intro x
    by_cases same : x = r
    · subst x
      simp [ticket, mark]
    · simp [ticket, booked, record, mark, same, desc]
/-- A reader already authorized at close may start afterwards. If a broken
    release check omits this reader, all checked obligations look clear. -/
theorem forgotten_reader (r : R) :
    ∃ a b : State R, Reachable a ∧ a.mode = .draining ∧
      (∀ j, j ≠ ⟨0, r⟩ → a.pending j = false) ∧ ¬ EmptyLedger a ∧
      Outstanding a ⟨0, r⟩ ∧ Step a (.start ⟨0, r⟩) b ∧ b.use ⟨0, r⟩ = .reading ∧
      b.use ⟨1, r⟩ = .fresh := by
  let k : Ticket R := ⟨0, r⟩
  let booked := record initial k .reserved true
  let armed := mark booked k .armed
  let closed := { armed with mode := Mode.draining }
  have book : Reachable booked := Path.next .refl (.register k rfl rfl rfl)
  have grant : Reachable armed := Path.next book (.grant k rfl rfl (by simp [booked, record, mark]))
  have close : Reachable closed := Path.next grant (.close rfl)
  have ready : closed.use k = .armed := by simp [closed, armed, mark]
  refine ⟨closed, mark closed k .reading, close, rfl, ?_, ?_, Or.inl ready,
          .start k ready, by simp [k, mark], by simp [k, closed, armed, booked, record, mark, initial]⟩
  · intro j other
    simp [closed, armed, booked, record, initial, mark, k, other]
  · intro empty
    have := empty k rfl
    simp [closed, armed, booked, record, mark] at this

/-- A complete real path in the transition system, with reuse of the same
    local reader ID under a fresh generation and a still-rejectable old receipt. -/
theorem recycle_witness (r : R) :
    ∃ a b c : State R, Reachable a ∧ Step a .retire b ∧ b.mode = .reusable ∧
      Path b c ∧ c.generation = 1 ∧ c.pending ⟨1,r⟩ = true ∧
      c.use ⟨1,r⟩ = .armed ∧ ∀ d, ¬ Step c (.receipt ⟨0,r⟩) d := by
  obtain ⟨s₁, s₂, reach, draining, other, _, _, started, reading, fresh⟩ := forgotten_reader r
  let k : Ticket R := ⟨0, r⟩
  have charged := start_precharged reach started
  have gen : k.generation = s₂.generation := by cases started; exact charged.2.1
  have due : s₂.pending k = true := by cases started; exact charged.1
  let done := mark s₂ k .finished
  let paid := record done k .spent false
  let free := { paid with mode := Mode.reusable }
  let next := { free with generation := free.generation + 1, mode := Mode.issuing }
  let k' : Ticket R := ⟨1, r⟩
  let booked := record next k' .reserved true
  have finish : Reachable done := Path.next (Path.next reach started) (.finish k reading)
  have pay : Reachable paid := Path.next finish (.receipt k gen due (by simp [done, mark]))
  have drained : paid.mode = .draining := by cases started; exact draining
  have empty : EmptyLedger paid := by
    intro j _
    by_cases same : j = k
    · simp [paid, record, same]
    · cases started
      simp [paid, done, record, mark, same]
      exact other j same
  have retired : Step paid .retire free := .retire drained empty
  have recycle : Step free .reissue next := .reissue rfl
  have cur : k'.generation = next.generation := congrArg Nat.succ gen
  have available : next.use k' = .fresh := by
    simp [next, free, paid, done, mark, record, k', k, fresh]
  have book : Step next (.register k') booked := .register k' rfl cur available
  have armed : Step booked (.grant k') (mark booked k' .armed) :=
    .grant k' rfl cur (by simp [booked, record, mark])
  refine ⟨paid, free, _, pay, retired, rfl,
    .next (.next (.next .refl recycle) book) armed, cur.symm,
    by simp [mark, booked, record, k'], by simp [mark, k'], ?_⟩
  intro d
  exact stale_receipt (by change 0 ≠ next.generation; rw [← cur]; exact Nat.zero_ne_one)

/-- A reachable state with debt admits a path through prior registration of
    the same ticket. Path is a relation, not an event log. -/
theorem debt_origin (reach : Reachable s) (due : s.pending k = true) :
    ∃ a b, Reachable a ∧ Step a (.register k) b ∧ Path b s := by
  induction reach with
  | refl => simp [initial] at due
  | @next a b e prev step ih =>
    by_cases prior : a.pending k = true
    · obtain ⟨x, y, rx, reg, path⟩ := ih prior
      exact ⟨x, y, rx, reg, .next path step⟩
    · cases step with
      | register j m g fresh =>
        by_cases same : k = j
        · subst j
          exact ⟨a, _, prev, .register k m g fresh, .refl⟩
        · simp [record, mark, same, prior] at due
      | receipt j _ _ _ | withdraw j _ =>
        by_cases same : k = j <;> simp [record, mark, same, prior] at due
      | grant | start | finish | close | retire | reissue => exact False.elim (prior due)

theorem grant_registered (reach : Reachable s) (grant : Step s (.grant k) t) :
    ∃ a b, Reachable a ∧ Step a (.register k) b ∧ Path b s :=
  debt_origin reach (grant_precharged reach grant)

end SpecRuntime.Memory
