import Std

/-! Block quantization error bounds on an exact integer grid (NUM-01).
    Separates unsaturated nearest-level rounding error (bounded by half the
    local adjacent-level spacing times the exact positive scale) from
    scale-storage error, and preserves a saturation counterexample beyond the
    largest finite level.
-/
namespace SpecRuntime.Numerics.Quantization

/-- Exact natural-number distance between two integer grid points. -/
def absDiff (a b : Int) : Nat := (a - b).natAbs

/-- Nearest code level in a bracket [lo, hi] under positive exact scale s
    (deterministic tie-breaking toward lo). -/
def blockNearest (s : Nat) (lo hi x : Int) : Int :=
  if absDiff x ((s : Int) * lo) ≤ absDiff x ((s : Int) * hi) then lo else hi

/-- NUM-01 (part 1). For any unsaturated value x inside [s * lo, s * hi] with
    lo ≤ hi, nearest rounding picks lo or hi with twice the absolute error
    bounded by s * (hi - lo), i.e., half the local adjacent-level spacing
    times the exact scale. -/
theorem nearestErrorBound (s : Nat) (lo hi x : Int)
    (ordered : lo ≤ hi)
    (lower : (s : Int) * lo ≤ x)
    (upper : x ≤ (s : Int) * hi) :
    let q := blockNearest s lo hi x
    (q = lo ∨ q = hi) ∧ 2 * absDiff x ((s : Int) * q) ≤ s * absDiff hi lo := by
  have hspan : absDiff x ((s : Int) * lo) + absDiff x ((s : Int) * hi) =
      s * absDiff hi lo := by
    have h1 : (absDiff x ((s : Int) * lo) : Int) = x - (s : Int) * lo := by
      unfold absDiff
      omega
    have h2 : (absDiff x ((s : Int) * hi) : Int) = (s : Int) * hi - x := by
      unfold absDiff
      omega
    have h3 : (absDiff hi lo : Int) = hi - lo := by
      unfold absDiff
      omega
    have hmul : ((s * absDiff hi lo : Nat) : Int) = (s : Int) * (hi - lo) := by
      rw [Int.natCast_mul, h3]
    have hsum : ((absDiff x ((s : Int) * lo) + absDiff x ((s : Int) * hi) : Nat) : Int) =
        (s : Int) * (hi - lo) := by
      rw [Int.natCast_add, h1, h2, Int.mul_sub]
      omega
    omega
  unfold blockNearest
  split
  · rename_i hle
    exact ⟨Or.inl rfl, by omega⟩
  · rename_i hgt
    exact ⟨Or.inr rfl, by omega⟩

/-- NUM-01 (part 2). Reconstructing with a stored scale s' adds at most
    |s' - s| * |q| to the absolute error, kept strictly separate from the
    local half-spacing rounding bound. -/
theorem scaleStorageErrorBound (s s' : Nat) (lo hi x : Int)
    (ordered : lo ≤ hi)
    (lower : (s : Int) * lo ≤ x)
    (upper : x ≤ (s : Int) * hi) :
    let q := blockNearest s lo hi x
    2 * absDiff x ((s' : Int) * q) ≤
      s * absDiff hi lo + 2 * (absDiff (s' : Int) (s : Int) * q.natAbs) := by
  intro q
  have hbase : 2 * absDiff x ((s : Int) * q) ≤ s * absDiff hi lo :=
    (nearestErrorBound s lo hi x ordered lower upper).2
  have htri : absDiff x ((s' : Int) * q) ≤
      absDiff x ((s : Int) * q) + absDiff ((s : Int) * q) ((s' : Int) * q) := by
    unfold absDiff
    have heq : x - (s' : Int) * q = (x - (s : Int) * q) + ((s : Int) * q - (s' : Int) * q) := by
      omega
    rw [heq]
    exact Int.natAbs_add_le _ _
  have hscale : absDiff ((s : Int) * q) ((s' : Int) * q) =
      absDiff (s' : Int) (s : Int) * q.natAbs := by
    unfold absDiff
    have hsub : (s : Int) * q - (s' : Int) * q = -(((s' : Int) - (s : Int)) * q) := by
      rw [Int.sub_mul]
      omega
    rw [hsub, Int.natAbs_neg, Int.natAbs_mul]
  omega

/-- Nontrivial reachable positive witness on MXFP4 E2M1 integer-scaled levels
    (2x grid [0, 1, 2, 3, 4, 6, 8, 12] and signed mirror with spacings 1, 2, 4):
    exercises positive top bracket [8, 12] (s=4, s'=5), spacing-2 bracket [4, 6],
    spacing-1 bracket [2, 3], and signed negative bracket [-12, -8] with s'=3 < s. -/
theorem mxfp4NonUniformWitness :
    let q1 := blockNearest 4 8 12 41
    let q2 := blockNearest 4 2 3 10
    let q3 := blockNearest 4 4 6 21
    let qNeg := blockNearest 4 (-12) (-8) (-41)
    q1 = 12 ∧ 2 * absDiff 41 (4 * q1) = 14 ∧ 14 ≤ 4 * absDiff 12 8 ∧
    2 * absDiff 41 (5 * q1) = 38 ∧ 38 ≤ 4 * absDiff 12 8 + 2 * (absDiff 5 4 * q1.natAbs) ∧
    q2 = 2 ∧ 2 * absDiff 10 (4 * q2) = 4 ∧ 4 ≤ 4 * absDiff 3 2 ∧
    q3 = 6 ∧ 2 * absDiff 21 (4 * q3) = 6 ∧ 6 ≤ 4 * absDiff 6 4 ∧
    qNeg = (-12) ∧ 2 * absDiff (-41) (4 * qNeg) = 14 ∧ 14 ≤ 4 * absDiff (-8) (-12) ∧
    2 * absDiff (-41) (3 * qNeg) = 10 ∧
    10 ≤ 4 * absDiff (-8) (-12) + 2 * (absDiff 3 4 * qNeg.natAbs) := by decide

/-- Distinguishing counterexample for NUM-01: saturating beyond the largest
    finite level (x = 60 > 4 * 12 = 48 on MXFP4 top bracket [8, 12]) violates
    the local half-spacing bound (2 * |60 - 48| = 24 > 16 = 4 * (12 - 8)). -/
theorem saturationCounterexample :
    let s : Nat := 4
    let lo : Int := 8
    let hi : Int := 12
    let x : Int := 60
    x > (s : Int) * hi ∧
    blockNearest s lo hi x = hi ∧
    2 * absDiff x ((s : Int) * hi) > s * absDiff hi lo := by decide

end SpecRuntime.Numerics.Quantization
