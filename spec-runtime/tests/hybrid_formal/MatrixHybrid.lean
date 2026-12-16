import SpecRuntime.HybridFormal

open SpecRuntime.HybridFormal

/-! Executable differential matrix calling the checked Lean 4 definitions in
    `HybridRestore.lean` for comparison against C++23 (`hybrid_restore.cpp`). -/

def bitSet (mask b : Nat) : Bool :=
  if b == 0 then false else ((mask >>> (b - 1)) &&& 1) == 1

def main : IO Unit := do
  -- Part A: 192 single-path hybrid scan cases (4 x 4 x 2 x 2 x 3: fullKV vs recurrent vs SWA).
  let prefill : Nat → Nat
    | 0 => 300 | 1 => 260 | 2 => 220 | 3 => 180 | 4 => 100 | 5 => 20 | _ => 0
  for fullMask in [0b11111, 0b11011, 0b11101, 0b01111] do
   for recMask in [0b11111, 0b10010, 0b11000, 0b00100] do
    for swaMask in [0b11111, 0b11101] do
     for swaW in [none, some 2] do
      for t5 in [0, 35, 95] do
       let p : HybridPath := ⟨bitSet fullMask, bitSet recMask, bitSet swaMask, swaW⟩
       let xfer : Nat → Nat := fun d => if d == 5 then t5 else 0
       let d := scanBestPlan p xfer prefill 5
       IO.println s!"SCAN,{d},{serviceCost xfer prefill d}"

  -- Part B: 108 FCFS chunk-yield guard cases.
  for c1 in [10, 30, 50] do
   for c2 in [10, 30, 50] do
    for w in [5, 20, 40] do
     for arr in [0, 5, 10, 30] do
      IO.println s!"YIELD,{yieldGuard c1 c2 w arr}"

  -- Part C: 27 exact integer Landlord min-ratio selections.
  for c0 in [2, 6, 20] do
   for c1 in [10, 30, 100] do
    for c2 in [5, 15, 50] do
     let items : List LandlordItem :=
       [⟨1, 2, by decide, c0⟩, ⟨2, 10, by decide, c1⟩, ⟨3, 5, by decide, c2⟩]
     match pickMinRatio items with
     | none => IO.println "LAND,-"
     | some v => IO.println s!"LAND,{v.id}"
