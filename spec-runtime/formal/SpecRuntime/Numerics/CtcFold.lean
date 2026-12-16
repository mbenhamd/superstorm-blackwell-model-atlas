import Std

/-! Greedy CTC chunk-fold invariance and collapse correctness for speech and OCR (CTC-01).
    1. Defines an independent declarative greedy CTC collapse reference
       (`collapseRuns` followed by dropping blanks `none`).
    2. Proves universally that streaming `ctcFold` matches declarative `ctcCollapse`
       and that folding any binary split or finite chunk partition with carried
       previous raw frame label (preserving blank as explicit state) equals
       single-pass folding and declarative collapse over the concatenated frames.
    3. Preserves the distinguishing chunk-boundary counterexample: carrying only
       the last emitted non-blank label across chunk boundaries passes on a
       single contiguous chunk `[A, blank, A]` yet conflates `[A] ++ [A]` and
       `[A, blank] ++ [A]` into `[1]` instead of `[1, 1]`.
-/
namespace SpecRuntime.Numerics.CtcFold

/-- One raw greedy frame: `none` denotes CTC blank, `some tok` denotes a token. -/
abbrev Frame := Option Nat

/-- Independent declarative greedy CTC step 1: collapse consecutive identical
    raw frames (including consecutive blanks). -/
def collapseRuns : List Frame → List Frame
  | [] => []
  | [x] => [x]
  | x :: y :: rest =>
    if x = y then collapseRuns (y :: rest) else x :: collapseRuns (y :: rest)

/-- Independent declarative greedy CTC reference: collapse adjacent equal raw
    frames, then drop all blank (`none`) frames. -/
def ctcCollapse (xs : List Frame) : List Nat :=
  (collapseRuns xs).filterMap id

/-- Advance greedy CTC by one frame while preserving blank as explicit state. -/
def ctcStep (prevRaw : Frame) (cur : Frame) : List Nat × Frame :=
  match cur with
  | none => ([], none)
  | some a => if prevRaw = some a then ([], some a) else ([a], some a)

/-- Fold a chunk of raw frames from an initial carried raw frame label. -/
def ctcFold (prevRaw : Frame) : List Frame → List Nat × Frame
  | [] => ([], prevRaw)
  | f :: fs =>
    let r1 := ctcStep prevRaw f
    let r2 := ctcFold r1.2 fs
    (r1.1 ++ r2.1, r2.2)

/-- Fold a list of frame chunks sequentially by threading the carried raw label. -/
def ctcFoldChunks (prevRaw : Frame) : List (List Frame) → List Nat × Frame
  | [] => ([], prevRaw)
  | c :: cs =>
    let r1 := ctcFold prevRaw c
    let r2 := ctcFoldChunks r1.2 cs
    (r1.1 ++ r2.1, r2.2)

private theorem collapseRuns_cons_some (b : Nat) (fs : List Frame) :
    ∃ tail, ctcCollapse (some b :: fs) = b :: tail := by
  induction fs with
  | nil => exact ⟨[], rfl⟩
  | cons g gs ih =>
    by_cases hbg : some b = g
    · subst hbg
      simpa [ctcCollapse, collapseRuns] using ih
    · exact ⟨ctcCollapse (g :: gs), by simp [ctcCollapse, collapseRuns, hbg]⟩

private theorem ctcFold_from_prev (prevRaw : Frame) (xs : List Frame) :
    (ctcFold prevRaw xs).1 =
      (match prevRaw with
       | none => ctcCollapse xs
       | some a =>
         match ctcCollapse (some a :: xs) with
         | _ :: rest => rest
         | [] => []) := by
  induction xs generalizing prevRaw with
  | nil =>
    cases prevRaw <;> rfl
  | cons f fs ih =>
    cases prevRaw with
    | none =>
      cases f with
      | none =>
        have hstep : (ctcFold none (none :: fs)).1 = (ctcFold none fs).1 := rfl
        rw [hstep, ih none]
        cases fs with
        | nil => rfl
        | cons g gs =>
          cases g with
          | none => simp [ctcCollapse, collapseRuns]
          | some b => simp [ctcCollapse, collapseRuns]
      | some b =>
        have hstep : (ctcFold none (some b :: fs)).1 = b :: (ctcFold (some b) fs).1 := rfl
        rw [hstep, ih (some b)]
        obtain ⟨tail, htail⟩ := collapseRuns_cons_some b fs
        dsimp only
        rw [htail]
    | some a =>
      cases f with
      | none =>
        have hstep : (ctcFold (some a) (none :: fs)).1 = (ctcFold none fs).1 := rfl
        rw [hstep, ih none]
        have hne : (some a : Frame) ≠ none := Option.some_ne_none a
        have hcoll : ctcCollapse (some a :: none :: fs) = a :: ctcCollapse (none :: fs) := by
          simp [ctcCollapse, collapseRuns, hne]
        dsimp only
        rw [hcoll]
        cases fs with
        | nil => rfl
        | cons g gs =>
          cases g with
          | none => simp [ctcCollapse, collapseRuns]
          | some b => simp [ctcCollapse, collapseRuns]
      | some b =>
        by_cases hab : a = b
        · subst hab
          have hstep : (ctcFold (some a) (some a :: fs)).1 = (ctcFold (some a) fs).1 := by
            simp [ctcFold, ctcStep]
          rw [hstep, ih (some a)]
          simp [ctcCollapse, collapseRuns]
        · have hne : (some a : Frame) ≠ some b := fun h => hab (Option.some.inj h)
          have hstep : (ctcFold (some a) (some b :: fs)).1 = b :: (ctcFold (some b) fs).1 := by
            simp [ctcFold, ctcStep, hne]
          rw [hstep, ih (some b)]
          have hcoll : ctcCollapse (some a :: some b :: fs) = a :: ctcCollapse (some b :: fs) := by
            simp [ctcCollapse, collapseRuns, hne]
          dsimp only
          rw [hcoll]
          obtain ⟨tail, htail⟩ := collapseRuns_cons_some b fs
          rw [htail]

/-- CTC-01 (part 1 — Declarative collapse semantics). Single-pass `ctcFold none`
    computes exact greedy CTC collapse (collapse adjacent equal raw frames, then
    drop blanks). -/
theorem ctcFold_eq_collapse (xs : List Frame) :
    (ctcFold none xs).1 = ctcCollapse xs :=
  ctcFold_from_prev none xs

/-- CTC-01 (part 2 — Binary chunk invariance). Folding two chunks with the
    carried previous raw label equals folding their concatenation. -/
theorem ctcFold_append (prevRaw : Frame) (xs ys : List Frame) :
    let r1 := ctcFold prevRaw xs
    let r2 := ctcFold r1.2 ys
    ctcFold prevRaw (xs ++ ys) = (r1.1 ++ r2.1, r2.2) := by
  induction xs generalizing prevRaw with
  | nil => simp [ctcFold]
  | cons f fs ih =>
    simp only [List.cons_append, ctcFold]
    have htail := ih (ctcStep prevRaw f).2
    rw [htail]
    simp [List.append_assoc]

/-- CTC-01 (part 3 — Arbitrary finite chunking equals declarative greedy CTC
    collapse). Threading the raw label across any chunk list matches both
    single-pass `ctcFold` and declarative `ctcCollapse chunks.flatten`. -/
theorem ctcFold_flatten (prevRaw : Frame) (chunks : List (List Frame)) :
    ctcFoldChunks prevRaw chunks = ctcFold prevRaw chunks.flatten := by
  induction chunks generalizing prevRaw with
  | nil => rfl
  | cons c cs ih =>
    simp only [ctcFoldChunks, List.flatten_cons]
    rw [ctcFold_append, ih]

theorem ctcFoldChunks_eq_collapse (chunks : List (List Frame)) :
    (ctcFoldChunks none chunks).1 = ctcCollapse chunks.flatten := by
  rw [ctcFold_flatten, ctcFold_eq_collapse]

/-- Nontrivial reachable positive witness across three chunks with repeated
    tokens, interior blanks and cross-chunk boundaries. -/
theorem ctcWitness :
    let c1 : List Frame := [some 1, some 1, none]
    let c2 : List Frame := [some 1, some 2]
    let c3 : List Frame := [some 2, none, some 2]
    ctcFoldChunks none [c1, c2, c3] = ([1, 1, 2, 2], some 2) ∧
    ctcCollapse (c1 ++ c2 ++ c3) = [1, 1, 2, 2] := by decide

/-- Broken chunk-boundary streaming decoder: runs exact `ctcFold` INSIDE each
    chunk, but carries only the last emitted non-blank label across chunk
    boundaries (dropping any trailing blank state). -/
def lastEmittedCarry (prevEmitted : Option Nat) (emitted : List Nat) : Option Nat :=
  match emitted.getLast? with
  | some tok => some tok
  | none => prevEmitted

def chunkByLastEmitted (lastEmitted : Option Nat) : List (List Frame) → List Nat
  | [] => []
  | c :: cs =>
    let out := (ctcFold lastEmitted c).1
    out ++ chunkByLastEmitted (lastEmittedCarry lastEmitted out) cs

/-- Distinguishing counterexample for CTC-01:
    Carrying only the last emitted non-blank label across chunk boundaries
    passes on a single contiguous chunk `[[A, blank, A]]` (`[1, 1]`), yet
    conflates `[A]` and `[A, blank]` into the identical carried state `some 1`,
    erroneously emitting `[1]` instead of `[1, 1]` on `[[A, blank], [A]]`. -/
theorem emittedStateConflation :
    let aOnly : List Frame := [some 1]
    let aBlank : List Frame := [some 1, none]
    let tail : List Frame := [some 1]
    let singleChunk : List (List Frame) := [[some 1, none, some 1]]
    let exactAA := ctcFoldChunks none [aOnly, tail]
    let exactABA := ctcFoldChunks none [aBlank, tail]
    -- Exact ctcFold distinguishes [A] vs [A, blank] states and outputs:
    exactAA.1 = [1] ∧ exactABA.1 = [1, 1] ∧
    (ctcFold none aOnly).2 ≠ (ctcFold none aBlank).2 ∧
    -- Boundary-only bug passes on single contiguous chunk [A, blank, A]:
    chunkByLastEmitted none singleChunk = [1, 1] ∧
    -- Yet conflates carried state after [A] vs [A, blank] and fails across the split:
    lastEmittedCarry none (ctcFold none aOnly).1 = lastEmittedCarry none (ctcFold none aBlank).1 ∧
    chunkByLastEmitted none [aBlank, tail] = [1] ∧
    chunkByLastEmitted none [aBlank, tail] ≠ exactABA.1 := by decide

end SpecRuntime.Numerics.CtcFold
