import SpecRuntime.KVCache.Retention
open SpecRuntime.KVCache.Retention

/- This executable test calls the checked definitions. Only the model in
   formal/ is a proof input. Rows here are bounded conformance evidence. -/
def directory (pins : Nat) : Directory := fun k =>
  (Controls.db k).map fun r =>
    { r with evictable := r.evictable && !(k == 1 && pins % 2 == 1) &&
        !(k == 3 && pins / 2 == 1) }

def main : IO Unit := do
  for ca in [0, 2, 4] do
   for cb in [0, 2, 4] do
    for cold in [0, 1, 2, 3] do
     for extra in [false, true] do
      for pin in [0, 1, 2, 3] do
       for x in [0, 4, 5] do
        for y in [0, 7] do
         for rev in [false, true] do
          let a : Waiter := ⟨ca, [⟨4, [5,1,2]⟩, ⟨2, [5,2]⟩, ⟨3, [99]⟩] ++
            (if extra then [⟨4, [5,6,2]⟩] else []) ++
            (if cold % 2 == 1 then [⟨0, []⟩] else [])⟩
          let b : Waiter := ⟨cb, [⟨4, [5,3,4]⟩, ⟨1, [5,4]⟩, ⟨2, []⟩] ++
            (if cold / 2 == 1 then [⟨0, []⟩] else [])⟩
          let offers : List Withdrawal := [[1,4], [1,2], [3,4], [6], [1,1], [5], [99],
            [2,4,6], [1,2,6], [3,4,6], [2,4], []]
          let menu := if rev then offers.reverse else offers
          match choose (score (directory pin) [⟨0,x⟩, ⟨1,y⟩] [a,b]) menu with
          | none => IO.println "-"
          | some (victims, cost) => IO.println s!"{menu.idxOf victims},{cost}"
