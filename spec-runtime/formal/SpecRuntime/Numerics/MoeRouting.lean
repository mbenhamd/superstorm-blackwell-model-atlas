import Std

/-! MoE expert-slot placement and capacity accounting (MOE-01).
    Proves that sequential global slot assignment:
    - preserves batch length and five-way disposition conservation
      (accepted, dropped, padded, replayed, rerouted),
    - respects per-index request-to-disposition fidelity (MatchesReq) and
      saturation justification (no spurious reroutes or drops while capacity
      remains on the requested primary or fallback expert),
    - keeps every allocated slot (accepted or rerouted) strictly below its
      expert's capacity, assigns pairwise-distinct slots per expert, and bounds
      per-expert occupancy by capacity.
    Preserves the independent multi-rank last-slot collision counterexample.
-/
namespace SpecRuntime.Numerics.MoeRouting

/-- Incoming routing entry before global expert-slot assignment. -/
inductive RouteReq where
  | route (rank token expert : Nat) (fallback : Option Nat)
  | pad
  | replay (rank token expert : Nat)
  deriving DecidableEq

/-- Explicit five-way disposition accounting for every batch entry. -/
inductive Disposition where
  | accepted (expert slot : Nat)
  | dropped (expert : Nat)
  | padded
  | replayed (expert : Nat)
  | rerouted (altExpert slot : Nat)
  deriving DecidableEq

/-- Request-to-disposition fidelity: every output disposition matches its input
    request kind and declared primary/fallback expert. -/
def MatchesReq : RouteReq → Disposition → Prop
  | .pad, d => d = .padded
  | .replay _ _ e, d => d = .replayed e
  | .route _ _ e fb, d =>
    (∃ s, d = .accepted e s) ∨
    (∃ alt s, fb = some alt ∧ d = .rerouted alt s) ∨
    d = .dropped e

/-- Extract the physical (expert, slot) pair whenever an entry consumes a slot. -/
def assignedSlot : Disposition → Option (Nat × Nat)
  | .accepted e s => some (e, s)
  | .rerouted e s => some (e, s)
  | .dropped _ | .padded | .replayed _ => none

def incOcc (occ : Nat → Nat) (e : Nat) : Nat → Nat :=
  fun x => if x = e then occ x + 1 else occ x

def assignOne (cap occ : Nat → Nat) : RouteReq → Disposition × (Nat → Nat)
  | .pad => (.padded, occ)
  | .replay _ _ e => (.replayed e, occ)
  | .route _ _ e fb =>
    if occ e < cap e then
      (.accepted e (occ e), incOcc occ e)
    else
      match fb with
      | some alt =>
        if occ alt < cap alt then
          (.rerouted alt (occ alt), incOcc occ alt)
        else
          (.dropped e, occ)
      | none => (.dropped e, occ)

def assignFrom (cap occ : Nat → Nat) : List RouteReq → List Disposition × (Nat → Nat)
  | [] => ([], occ)
  | req :: rest =>
    let (d, occ1) := assignOne cap occ req
    let (ds, occ2) := assignFrom cap occ1 rest
    (d :: ds, occ2)

def assignBatch (cap : Nat → Nat) (reqs : List RouteReq) : List Disposition :=
  (assignFrom cap (fun _ => 0) reqs).1

def countAccepted (ds : List Disposition) : Nat :=
  ds.countP fun d => match d with | .accepted _ _ => true | _ => false

def countDropped (ds : List Disposition) : Nat :=
  ds.countP fun d => match d with | .dropped _ => true | _ => false

def countPadded (ds : List Disposition) : Nat :=
  ds.countP fun d => match d with | .padded => true | _ => false

def countReplayed (ds : List Disposition) : Nat :=
  ds.countP fun d => match d with | .replayed _ => true | _ => false

def countRerouted (ds : List Disposition) : Nat :=
  ds.countP fun d => match d with | .rerouted _ _ => true | _ => false

def countExpertSlots (ds : List Disposition) (e : Nat) : Nat :=
  ds.countP fun d =>
    match assignedSlot d with
    | some (e', _) => decide (e' = e)
    | none => false

private theorem assignFrom_length (cap occ : Nat → Nat) (reqs : List RouteReq) :
    (assignFrom cap occ reqs).1.length = reqs.length := by
  induction reqs generalizing occ with
  | nil => rfl
  | cons req rest ih =>
    simp only [assignFrom]
    exact congrArg Nat.succ (ih (assignOne cap occ req).2)

private theorem partition_sum (ds : List Disposition) :
    countAccepted ds + countDropped ds + countPadded ds +
      countReplayed ds + countRerouted ds = ds.length := by
  induction ds with
  | nil => rfl
  | cons d rest ih =>
    cases d <;>
      simp [countAccepted, countDropped, countPadded, countReplayed, countRerouted] at ih ⊢ <;>
      omega

private theorem assignOne_spec (cap occ : Nat → Nat) (req : RouteReq)
    (hocc : ∀ e, occ e ≤ cap e) :
    let r := assignOne cap occ req
    MatchesReq req r.1 ∧
    (∀ e, occ e ≤ r.2 e ∧ r.2 e ≤ cap e) ∧
    (∀ e s, assignedSlot r.1 = some (e, s) →
      s = occ e ∧ s < cap e ∧ r.2 e = occ e + 1 ∧ ∀ e', e' ≠ e → r.2 e' = occ e') ∧
    (assignedSlot r.1 = none → r.2 = occ) ∧
    (∀ rk tk e fb, req = .route rk tk e fb →
      ((∀ alt s, r.1 = .rerouted alt s → occ e = cap e) ∧
       (r.1 = .dropped e → occ e = cap e ∧ ∀ alt, fb = some alt → occ alt = cap alt))) := by
  cases req with
  | pad =>
    refine ⟨rfl, fun e => ⟨Nat.le_refl _, hocc e⟩,
            fun _ _ h => by simp [assignOne, assignedSlot] at h,
            fun _ => rfl, fun _ _ _ _ h => by cases h⟩
  | replay _ _ e =>
    refine ⟨rfl, fun x => ⟨Nat.le_refl _, hocc x⟩,
            fun _ _ h => by simp [assignOne, assignedSlot] at h,
            fun _ => rfl, fun _ _ _ _ h => by cases h⟩
  | route rk0 tk0 e fb =>
    dsimp only
    by_cases hlt : occ e < cap e
    · simp only [assignOne, hlt, ↓reduceIte]
      refine ⟨Or.inl ⟨occ e, rfl⟩, ?_, ?_, ?_, ?_⟩
      · intro x
        by_cases hx : x = e
        · subst hx; simp [incOcc]; omega
        · simp [incOcc, hx, hocc x]
      · intro e' s h
        simp only [assignedSlot, Option.some.injEq, Prod.mk.injEq] at h
        obtain ⟨rfl, rfl⟩ := h
        exact ⟨rfl, hlt, by simp [incOcc], fun y hy => by simp [incOcc, hy]⟩
      · intro h; simp [assignedSlot] at h
      · intro rk tk e' fb' heq
        cases heq
        exact ⟨(fun _ _ h => by cases h), (fun h => by cases h)⟩
    · have hfull : occ e = cap e := by have := hocc e; omega
      cases fb with
      | none =>
        simp only [assignOne, hlt, ↓reduceIte]
        exact ⟨Or.inr (Or.inr rfl), fun x => ⟨Nat.le_refl _, hocc x⟩,
               fun _ _ h => by simp [assignedSlot] at h,
               fun _ => trivial,
               fun _ _ _ _ heq => by
                 cases heq
                 exact ⟨(fun _ _ h => by cases h), (fun _ => ⟨hfull, fun _ h => by cases h⟩)⟩⟩
      | some alt =>
        by_cases halt : occ alt < cap alt
        · simp only [assignOne, hlt, halt, ↓reduceIte]
          refine ⟨Or.inr (Or.inl ⟨alt, occ alt, rfl, rfl⟩), ?_, ?_, ?_, ?_⟩
          · intro x
            by_cases hx : x = alt
            · subst hx; simp [incOcc]; omega
            · simp [incOcc, hx, hocc x]
          · intro e' s h
            simp only [assignedSlot, Option.some.injEq, Prod.mk.injEq] at h
            obtain ⟨rfl, rfl⟩ := h
            exact ⟨rfl, halt, by simp [incOcc], fun y hy => by simp [incOcc, hy]⟩
          · intro h; simp [assignedSlot] at h
          · intro _ _ _ _ heq
            cases heq
            exact ⟨(fun _ _ _ => hfull), (fun h => by cases h)⟩
        · have haltFull : occ alt = cap alt := by have := hocc alt; omega
          simp only [assignOne, hlt, halt, ↓reduceIte]
          exact ⟨Or.inr (Or.inr rfl), fun x => ⟨Nat.le_refl _, hocc x⟩,
                 fun _ _ h => by simp [assignedSlot] at h,
                 fun _ => trivial,
                 fun _ _ _ _ heq => by
                   cases heq
                   exact ⟨(fun _ _ h => by cases h),
                          (fun _ => ⟨hfull, fun alt' hsome => by cases hsome; exact haltFull⟩)⟩⟩

private theorem assignFrom_spec (cap occ : Nat → Nat) (reqs : List RouteReq)
    (hocc : ∀ e, occ e ≤ cap e) :
    let r := assignFrom cap occ reqs
    (∀ e, occ e + countExpertSlots r.1 e = r.2 e ∧ r.2 e ≤ cap e) ∧
    (∀ d ∈ r.1, ∀ e s, assignedSlot d = some (e, s) → occ e ≤ s ∧ s < cap e) ∧
    (∀ i j (hi : i < r.1.length) (hj : j < r.1.length) e s,
      assignedSlot (r.1[i]'hi) = some (e, s) →
      assignedSlot (r.1[j]'hj) = some (e, s) → i = j) ∧
    (∀ i (hi : i < reqs.length) (ho : i < r.1.length),
      MatchesReq (reqs[i]'hi) (r.1[i]'ho) ∧
      (∀ rk tk e fb, reqs[i]'hi = .route rk tk e fb →
        ((∀ alt s, r.1[i]'ho = .rerouted alt s → r.2 e = cap e) ∧
         (r.1[i]'ho = .dropped e → r.2 e = cap e ∧ ∀ alt, fb = some alt → r.2 alt = cap alt)))) := by
  induction reqs generalizing occ with
  | nil =>
    refine ⟨fun e => ⟨by simp [assignFrom, countExpertSlots], hocc e⟩,
            fun _ hm => by simp [assignFrom] at hm,
            fun i _ hi => by simp [assignFrom] at hi,
            fun i hi => by simp at hi⟩
  | cons req rest ih =>
    obtain ⟨hmatch1, hstep, hslot, hnone, hsat1⟩ := assignOne_spec cap occ req hocc
    have hocc1 : ∀ e, (assignOne cap occ req).2 e ≤ cap e := fun e => (hstep e).2
    obtain ⟨htailOcc, htailBound, htailInj, htailFid⟩ := ih (assignOne cap occ req).2 hocc1
    simp only [assignFrom]
    refine ⟨?_, ?_, ?_, ?_⟩
    · intro e
      have ht := htailOcc e
      cases h1 : assignedSlot (assignOne cap occ req).1 with
      | none =>
        have heq := hnone h1
        have hoccEq : (assignOne cap occ req).2 e = occ e := congrFun heq e
        have hcnt : countExpertSlots ((assignOne cap occ req).1 :: (assignFrom cap (assignOne cap occ req).2 rest).1) e =
            countExpertSlots (assignFrom cap (assignOne cap occ req).2 rest).1 e := by
          simp [countExpertSlots, h1]
        rw [hcnt, ← hoccEq]
        exact ht
      | some p =>
        obtain ⟨e0, s0⟩ := p
        obtain ⟨_, _, hinc, hoth⟩ := hslot e0 s0 h1
        by_cases he : e0 = e
        · subst he
          have hcnt : countExpertSlots ((assignOne cap occ req).1 :: (assignFrom cap (assignOne cap occ req).2 rest).1) e0 =
              countExpertSlots (assignFrom cap (assignOne cap occ req).2 rest).1 e0 + 1 := by
            simp [countExpertSlots, h1]
          rw [hcnt]
          omega
        · have hcnt : countExpertSlots ((assignOne cap occ req).1 :: (assignFrom cap (assignOne cap occ req).2 rest).1) e =
              countExpertSlots (assignFrom cap (assignOne cap occ req).2 rest).1 e := by
            simp [countExpertSlots, h1, he]
          have hsame : (assignOne cap occ req).2 e = occ e := hoth e (fun h => he h.symm)
          rw [hcnt, ← hsame]
          exact ht
    · intro d hd e s hs
      simp only [List.mem_cons] at hd
      rcases hd with rfl | hmem
      · obtain ⟨rfl, hlt, _, _⟩ := hslot e s hs
        exact ⟨Nat.le_refl _, hlt⟩
      · obtain ⟨hge, hlt⟩ := htailBound d hmem e s hs
        exact ⟨Nat.le_trans (hstep e).1 hge, hlt⟩
    · intro i j hi hj e s hsi hsj
      cases i with
      | zero =>
        cases j with
        | zero => rfl
        | succ j' =>
          simp only [List.getElem_cons_zero] at hsi
          simp only [List.getElem_cons_succ] at hsj
          obtain ⟨rfl, _, hinc, _⟩ := hslot e s hsi
          have hmem : (assignFrom cap (assignOne cap occ req).2 rest).1[j']'(Nat.lt_of_succ_lt_succ hj) ∈
              (assignFrom cap (assignOne cap occ req).2 rest).1 := List.getElem_mem _
          have hge := (htailBound _ hmem e (occ e) hsj).1
          omega
      | succ i' =>
        cases j with
        | zero =>
          simp only [List.getElem_cons_succ] at hsi
          simp only [List.getElem_cons_zero] at hsj
          obtain ⟨rfl, _, hinc, _⟩ := hslot e s hsj
          have hmem : (assignFrom cap (assignOne cap occ req).2 rest).1[i']'(Nat.lt_of_succ_lt_succ hi) ∈
              (assignFrom cap (assignOne cap occ req).2 rest).1 := List.getElem_mem _
          have hge := (htailBound _ hmem e (occ e) hsi).1
          omega
        | succ j' =>
          simp only [List.getElem_cons_succ] at hsi hsj
          exact congrArg Nat.succ (htailInj i' j' (Nat.lt_of_succ_lt_succ hi)
            (Nat.lt_of_succ_lt_succ hj) e s hsi hsj)
    · intro i hi ho
      cases i with
      | zero =>
        simp only [List.getElem_cons_zero]
        refine ⟨hmatch1, ?_⟩
        intro rk tk e fb hreq
        obtain ⟨hrr, hdr⟩ := hsat1 rk tk e fb hreq
        refine ⟨?_, ?_⟩
        · intro alt s hdis
          have hfull := hrr alt s hdis
          have h1 := (hstep e).1
          obtain ⟨ht1, ht2⟩ := htailOcc e
          omega
        · intro hdis
          obtain ⟨hfull, halt⟩ := hdr hdis
          have h1 := (hstep e).1
          obtain ⟨ht1, ht2⟩ := htailOcc e
          refine ⟨by omega, ?_⟩
          intro alt hfb
          have hfa := halt alt hfb
          have ha1 := (hstep alt).1
          obtain ⟨hta1, hta2⟩ := htailOcc alt
          omega
      | succ i' =>
        simp only [List.getElem_cons_succ]
        exact htailFid i' (Nat.lt_of_succ_lt_succ hi) (Nat.lt_of_succ_lt_succ ho)

/-- MOE-01. Global sequential assignment preserves input length, conserves all
    five dispositions, enforces per-index request fidelity (MatchesReq) and
    saturation justification (no spurious reroutes or drops while capacity remains),
    keeps every accepted or rerouted slot below expert capacity, assigns distinct
    slots per expert, and bounds total per-expert occupancy by capacity. -/
theorem globalPlacementSafe (cap : Nat → Nat) (reqs : List RouteReq) :
    let out := assignBatch cap reqs
    out.length = reqs.length ∧
    countAccepted out + countDropped out + countPadded out +
      countReplayed out + countRerouted out = reqs.length ∧
    (∀ e, countExpertSlots out e ≤ cap e) ∧
    (∀ d ∈ out, ∀ e s, assignedSlot d = some (e, s) → s < cap e) ∧
    (∀ i j (hi : i < out.length) (hj : j < out.length) e s,
      assignedSlot (out[i]'hi) = some (e, s) →
      assignedSlot (out[j]'hj) = some (e, s) → i = j) ∧
    (∀ i (hi : i < reqs.length) (ho : i < out.length),
      MatchesReq (reqs[i]'hi) (out[i]'ho) ∧
      (∀ rk tk e fb, reqs[i]'hi = .route rk tk e fb →
        ((∀ alt s, out[i]'ho = .rerouted alt s → countExpertSlots out e = cap e) ∧
         (out[i]'ho = .dropped e → countExpertSlots out e = cap e ∧
           ∀ alt, fb = some alt → countExpertSlots out alt = cap alt)))) := by
  have hlen := assignFrom_length cap (fun _ => 0) reqs
  obtain ⟨hocc, hbound, hinj, hfid⟩ := assignFrom_spec cap (fun _ => 0) reqs (fun _ => Nat.zero_le _)
  refine ⟨hlen, (partition_sum _).trans hlen, ?_, ?_, hinj, ?_⟩
  · intro e
    obtain ⟨heq, hle⟩ := hocc e
    change countExpertSlots (assignFrom cap (fun _ => 0) reqs).1 e ≤ cap e
    omega
  · intro d hd e s hs
    exact (hbound d hd e s hs).2
  · intro i hi ho
    obtain ⟨hm, hsat⟩ := hfid i hi ho
    refine ⟨hm, ?_⟩
    intro rk tk e fb hreq
    obtain ⟨hrr, hdr⟩ := hsat rk tk e fb hreq
    have hEq (x : Nat) : countExpertSlots (assignFrom cap (fun _ => 0) reqs).1 x =
        (assignFrom cap (fun _ => 0) reqs).2 x := by
      have := (hocc x).1
      omega
    refine ⟨fun alt s hdis => (hEq e).trans (hrr alt s hdis), fun hdis => ?_⟩
    obtain ⟨heFull, haltFull⟩ := hdr hdis
    exact ⟨(hEq e).trans heFull, fun alt hfb => (hEq alt).trans (haltFull alt hfb)⟩

/-- Nontrivial reachable positive witness exercising all five dispositions across
    two ranks and two experts, including BOTH primary acceptance and rerouted
    placement on the SAME expert 1 (proving distinct slots (1, 0) and (1, 1)
    across mixed dispositions) plus primary replay on expert 1. -/
theorem moeRoutingWitness :
    let cap : Nat → Nat := fun e => if e = 0 then 2 else if e = 1 then 2 else 0
    let reqs : List RouteReq := [
      .route 0 0 0 none,        -- accepted (0, 0)
      .route 1 0 1 none,        -- primary route to expert 1 -> accepted (1, 0)
      .route 1 1 0 (some 1),    -- accepted (0, 1)
      .route 0 1 0 (some 1),    -- expert 0 full -> rerouted (1, 1) on same expert 1
      .route 1 2 0 (some 1),    -- experts 0 and 1 both full -> dropped 0
      .pad,                     -- padded
      .replay 1 0 1             -- replayed 1
    ]
    let out := assignBatch cap reqs
    out = [.accepted 0 0, .accepted 1 0, .accepted 0 1, .rerouted 1 1,
           .dropped 0, .padded, .replayed 1] ∧
    countAccepted out = 3 ∧ countRerouted out = 1 ∧ countDropped out = 1 ∧
    countPadded out = 1 ∧ countReplayed out = 1 ∧
    countExpertSlots out 0 = 2 ∧ countExpertSlots out 1 = 2 := by decide

/-- Independent rank-local slot check reading the same pre-existing occupancy. -/
def localAlloc (occ cap : Nat → Nat) (e : Nat) : Option Nat :=
  if occ e < cap e then some (occ e) else none

/-- Distinguishing counterexample for MOE-01: two ranks independently observe
    occupancy 1 on expert 0 (cap 2) while expert 1 has 2 free slots (preOcc 1 = 0,
    cap 1 = 2). Aggregate spare space (4 >= 3) cannot prevent both ranks from
    colliding on slot 1 of expert 0 (combined occupancy 3 > 2), whereas global
    assignBatch admits one to (0, 1) and drops the second. -/
theorem independentRankCollision :
    let cap : Nat → Nat := fun e => if e = 0 then 2 else if e = 1 then 2 else 0
    let preOcc : Nat → Nat := fun e => if e = 0 then 1 else 0
    let r0Slot := localAlloc preOcc cap 0
    let r1Slot := localAlloc preOcc cap 0
    let globalOut := assignBatch cap [.route 0 0 0 none, .route 0 1 0 none, .route 1 0 0 none]
    preOcc 1 = 0 ∧ cap 1 = 2 ∧ cap 0 + cap 1 ≥ 3 ∧
    r0Slot = some 1 ∧ r1Slot = some 1 ∧
    preOcc 0 + 2 > cap 0 ∧
    globalOut = [.accepted 0 0, .accepted 0 1, .dropped 0] := by decide

end SpecRuntime.Numerics.MoeRouting
