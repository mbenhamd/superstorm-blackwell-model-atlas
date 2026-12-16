import Lean

open Lean

/- Replay each project declaration in an environment that only imports Std.
   The compiler and its pinned standard distribution are in the trust base.
   Do not load a project's metaprograms to print the audit results. -/

private def checkAxioms (env : Environment) (n : Name) : IO (Array String) := do
  let (_, s) := ((CollectAxioms.collect n).run env).run {}
  for a in s.axioms do
    unless #[`propext, `Classical.choice, `Quot.sound].contains a do
      throw <| IO.userError s!"unapproved transitive axiom {a} in {n}"
  return (s.axioms.map toString).qsort (· < ·)

def main (files : List String) : IO Unit := do
  initSearchPath (← findSysroot)
  let std ← importModules #[{module := `Std}] {}
  let mut decls : Std.HashMap Name ConstantInfo := {}
  let mut sources : Std.HashMap Name String := {}
  let mut excluded : Array String := #[]
  for file in files do
    let (md, _) ← readModuleData file
    if md.isModule then throw <| IO.userError "split modules are outside this audit"
    for dep in md.imports do
      unless [`Init, `Std].contains dep.module || (`SpecRuntime).isPrefixOf dep.module do
        throw <| IO.userError s!"unreviewed import {dep.module}"
    for ci in md.constants do
      if ci.isUnsafe || ci.isPartial then
        -- Lean generates execution-only companions for recursive definitions.
        -- Never load them into the replay environment or certify them.
        unless ci.isPartial && ci.name.getString! == "_unsafe_rec" &&
            md.constants.any (fun d => d.name == ci.name.getPrefix && !d.isUnsafe && !d.isPartial) do
          throw <| IO.userError s!"unreplayed declaration {ci.name}"
        excluded := excluded.push ci.name.toString
        continue
      if let .axiomInfo _ := ci then
        throw <| IO.userError s!"project axiom {ci.name}"
      if decls.contains ci.name || (std.find? ci.name).isSome then
        throw <| IO.userError s!"duplicate declaration {ci.name}"
      decls := decls.insert ci.name ci
      sources := sources.insert ci.name file
  let checked ← Environment.replay decls std
  for (n, ci) in decls.toList do
    let some replayed := checked.find? n | throw <| IO.userError s!"missing replay {n}"
    unless replayed.type == ci.type do throw <| IO.userError s!"changed type for {n}"
    let ax ← checkAxioms checked n
    if let .thmInfo _ := ci then
      IO.println <| Json.compress <| Json.mkObj [
        ("theorem", toJson n.toString), ("file", toJson sources[n]!),
        ("type", toJson (toString replayed.type)), ("axioms", toJson ax)]
  IO.println <| Json.compress <| Json.mkObj [("declarations", toJson decls.size),
    ("execution_only", toJson (excluded.qsort (· < ·)))]
