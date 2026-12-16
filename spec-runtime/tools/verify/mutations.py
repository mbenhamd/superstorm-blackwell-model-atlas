#!/usr/bin/env python3
"""Check that selected harmful changes defeat specific, unchanged Lean proofs.

Run with Python 3 and the repository's pinned lean on PATH. First compile the
intact modules. For each probe also require a concrete Lean example of the
mutated behavior. Only errors in the expected proof body count as detections.
These probes test sensitivity. They do not prove completeness of the models.
"""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile


FORMAL = Path(__file__).resolve().parents[2] / "formal"
PIN = "leanprover/lean4:v4.24.0"


@dataclass(frozen=True)
class Probe:
    name: str
    module: str
    old: str
    new: str
    theorem: str
    witness: str
    expected: str


PROBES = (
    Probe("erase a missing dependency", "KVCache/Retention",
          "(db k).isSome && decide (k ∉ out)", "(db 1).isSome && decide (k ∉ out)",
          "available_iff",
          "example : available (fun k => if k = 1 then some ⟨0, 3, by decide, true⟩ else none) [] ⟨4, [⟨4, [99]⟩]⟩ 4 = true := by decide",
          "unsolved goals"),
    Probe("count the same allocation twice", "KVCache/Retention",
          "needs.all (fun c => decide (c.bytes ≤ bytesOn db out c.pool))",
          "needs.all (fun c => decide (c.bytes ≤ (out.map (contribution db c.pool)).sum))",
          "allowed_exact",
          "example : allowed (fun _ => some ⟨0, 3, by decide, true⟩) [⟨0, 5⟩] [1, 1] = true := by decide",
          "unsolved goals"),
    Probe("accept a deficit on only one rank", "KVCache/Retention",
          "needs.all (fun c => decide", "needs.any (fun c => decide",
          "allowed_exact",
          "example : allowed (fun _ => none) [⟨0, 0⟩, ⟨1, 1⟩] [] = true := by decide",
          "unsolved goals"),
    Probe("uncharged registration", "Memory/Retirement",
          "record s k .reserved true", "record s k .reserved false", "covered",
          """example : Step (initial : State Nat) (.register ⟨0, 0⟩)
              (record initial ⟨0, 0⟩ .reserved false) :=
            .register _ rfl rfl rfl""",
          "unsolved goals"),
    Probe("reissue without increment", "Memory/Retirement",
          "generation := s.generation + 1", "generation := s.generation", "stays_closed",
          """example : Step { (initial : State Nat) with mode := .reusable } .reissue initial :=
            .reissue rfl""",
          "Type mismatch"),
    Probe("infer zero from a deeper hit", "KVCache/Prefix",
          "if ok 0 then some 0 else none", "if ok 1 then some 0 else none", "predecessor_exact",
          "example : predecessor (fun i => i == 1) 0 = some 0 := by decide",
          "Tactic `assumption` failed"),
    Probe("write into next child", "KVCache/Prefix",
          ":= base + child * stride + lane", ":= base + child * stride + lane + 1", "before_next",
          "example : address 8 4 0 3 = 12 := by decide",
          "omega could not prove the goal:"),
    Probe("overbook one unit", "Scheduler/Capacity",
          "∀ r, d r ≤ s.free r", "∀ r, d r ≤ s.free r + 1", "conservation",
          "example : Fits (empty (fun _ : Unit => 0)) (fun _ => 1) := fun _ => Nat.le_refl _",
          "omega could not prove the goal:"),
    Probe("keep admission open after fault", "Scheduler/Capacity",
          "Step s .fault { s with frozen := true }", "Step s .fault { s with frozen := false }",
          "quarantine",
          "example : Step (empty (fun _ : Unit => 1)) .fault (empty (fun _ => 1)) := .fault",
          "Tactic `rfl` failed: The left-hand side"),
    Probe("accept stale plan", "Distributed/Issue",
          "e ∉ s ∧ matchesPlan p e ∧", "e ∉ s ∧ (matchesPlan p e || true) ∧", "staleIgnored",
          """example : step (⟨1, 0, 0, fun _ => 0⟩ : Plan 0) [] (.prepare 0 ⟨0,0,0,0⟩)
              = [.prepare 0 ⟨0,0,0,0⟩] := by decide""",
          "unsolved goals"),
    Probe("commit on tickets alone", "Distributed/Issue",
          ".commit => decide (∀ r, result r", ".commit => decide (∀ r, ticket r", "updateAudit",
          """example : enabled (⟨0, 0, 0, fun _ => 0⟩ : Plan 0)
              [.ticket 0 ⟨0,0,0,0⟩] .commit = true := by decide""",
          "Application type mismatch: The argument"),
    Probe("accept all proposals", "Speculation/Correction",
          "List.replicate (min p q) (i, true)", "List.replicate q (i, true)", "localCounts",
          "example : (0,true) ∈ proposals [(0,1),(1,0)] 0 := by decide",
          "omega could not prove the goal:"),
    Probe("reverse residual", "Speculation/Correction",
          "List.replicate (p-q) i", "List.replicate (q-p) i", "localCounts",
          "example : residual [(0,1),(1,0)] 0 = [0] := by decide",
          "omega could not prove the goal:"),
    Probe("drop kept-rejection residual in filteredOutcomes", "Speculation/Adaptive",
          "else if x.2 then List.replicate (s * n) x.1\n    else repeatList n rs",
          "else if x.2 then List.replicate (s * n) x.1\n    else []", "tokenFilteredBias",
          "example : (filteredOutcomes [(2, 1), (1, 2), (1, 1)] 0).length = 12 := by decide",
          "Tactic `decide` proved that the proposition"),
    Probe("shrink ragged arena stride by one", "Speculation/Adaptive",
          "rowIdx * cap + pos",
          "rowIdx * (cap - 1) + pos", "raggedArenaDisjoint",
          "example : flatSlot 4 0 3 = flatSlot 4 1 0 := by decide",
          "omega could not prove the goal:"),
    Probe("truncate seventh decimal in adsd_collapse K=7", "Speculation/Adaptive",
          "⟨12333330, 2520⟩, ⟨12333333, 2540⟩",
          "⟨12333330, 2520⟩, ⟨12333330, 2540⟩", "adsdZeroDominates",
          "example : (nfpCollapse[6]?.map StepPlan.tau) = (nfpCollapse[7]?.map StepPlan.tau) := by decide",
          "Tactic `decide` proved that the proposition"),
    Probe("log wrong generation on retire", "Lifecycle/JointRelease",
          "| .retire => (a, (s.mem a).generation) :: s.retiredLog",
          "| .retire => (a, (s.mem a).generation + 1) :: s.retiredLog", "jointInv_step",
          """example :
              let s0 : JointState 0 Unit Bool := JointState.initial (fun _ => 1)
              let a : AllocationId 0 := ⟨0, 1, 0, 64⟩
              let s1 := { s0 with mem := updateMem s0.mem a { Memory.initial with mode := .draining } }
              JointStep s1 (.memStep a .retire)
                { s1 with
                  mem := updateMem s1.mem a { Memory.initial with mode := .reusable }
                  retiredLog := (a, 1) :: s1.retiredLog } := by
            intro s0 a s1
            exact .memStep a .retire (by
              change Memory.Step (updateMem s0.mem a { Memory.initial with mode := .draining } a)
                .retire { Memory.initial with mode := .reusable }
              simp only [updateMem, ↓reduceIte]
              exact .retire rfl (fun _ _ => rfl))""",
          "Application type mismatch: The argument"),
    Probe("refund without derived retirement of bound obligations", "Lifecycle/JointRelease",
          "(allRetired : ∀ o ∈ rec.obligations, (o.alloc, o.key.slotGeneration) ∈ s.retiredLog)",
          "(allRetired : ∀ o ∈ rec.obligations, o.alloc = o.alloc)", "jointRefundSafe",
          """example :
              let s0 : JointState 0 Unit Bool := JointState.initial (fun _ => 1)
              let p : Distributed.Plan 0 := ⟨1, 1, 1, fun _ => 0⟩
              let a : AllocationId 0 := ⟨0, 1, 0, 64⟩
              let r : OwnerRecord 0 Bool := ⟨p, 0, fun _ => 1, [⟨a, p.key 0⟩]⟩
              let l1 := Scheduler.debit s0.ledger (fun _ => 1)
              let s : JointState 0 Unit Bool :=
                { s0 with
                  ledger := l1
                  issueLog := fun _ => [.beginAbort, .abortAck 0 (p.key 0), .clean]
                  records := updateRec s0.records 0 (some r)
                  retiredLog := [] }
              JointStep s (.refund 0 .cleanAbort)
                { s with ledger := Scheduler.credit l1 0 (fun _ => 1)
                         records := updateRec s.records 0 none } := by
            intro s0 p a r l1 s
            exact .refund (rec := r) 0 .cleanAbort (by simp [s, updateRec]) (Or.inl rfl) (by intro _; rfl)
              (by
                intro o ho
                simp only [r, List.mem_cons, List.not_mem_nil, or_false] at ho
                subst ho
                change Distributed.Event.clean ∈ Distributed.replay p [.beginAbort, .abortAck 0 (p.key 0), .clean]
                decide)
              (fun _ _ => rfl)
              (.refund (by decide)
                (by change (Scheduler.debit (Scheduler.empty (fun _ => 1)) (fun _ => 1)).claims 0 = some (fun _ => 1)
                    simp [Scheduler.debit, Scheduler.empty, Scheduler.put])
                (Or.inl rfl))""",
          "Application type mismatch: The argument"),
    Probe("invert nearest quantization bracket", "Numerics/Quantization",
          "if absDiff x ((s : Int) * lo) ≤ absDiff x ((s : Int) * hi) then lo else hi",
          "if absDiff x ((s : Int) * hi) ≤ absDiff x ((s : Int) * lo) then lo else hi",
          "nearestErrorBound",
          "example : blockNearest 4 0 4 1 = 4 := by decide",
          "omega could not prove the goal:"),
    Probe("break absDiff with addition", "Numerics/Quantization",
          "def absDiff (a b : Int) : Nat := (a - b).natAbs",
          "def absDiff (a b : Int) : Nat := (a + b).natAbs", "nearestErrorBound",
          "example : absDiff 4 4 = 8 := by decide",
          "omega could not prove the goal:"),
    Probe("omit dropped entries from disposition conservation", "Numerics/MoeRouting",
          "ds.countP fun d => match d with | .dropped _ => true | _ => false",
          "ds.countP fun d => match d with | .dropped _ => false | _ => false", "partition_sum",
          "example : countDropped [.dropped 0] = 0 := by decide",
          "omega could not prove the goal:"),
    Probe("hardcode primary expert to zero", "Numerics/MoeRouting",
          "(.accepted e (occ e), incOcc occ e)",
          "(.accepted 0 (occ e), incOcc occ e)", "assignOne_spec",
          "example : assignBatch (fun _ => 2) [.route 0 0 1 none] = [.accepted 0 0] := by decide",
          "Application type mismatch: The argument"),
    Probe("forget to increment expert occupancy", "Numerics/MoeRouting",
          "if x = e then occ x + 1 else occ x",
          "if x = e then occ x else occ x", "assignOne_spec",
          "example : assignBatch (fun _ => 2) [.route 0 0 0 none, .route 1 0 0 none] = [.accepted 0 0, .accepted 0 0] := by decide",
          "unsolved goals"),
    Probe("drop blank from carried CTC state", "Numerics/CtcFold",
          "| none => ([], none)",
          "| none => ([], prevRaw)", "ctcFold_from_prev",
          "example : ctcFold none [some 1, none, some 1] = ([1], some 1) := by decide",
          "Type mismatch"),
    Probe("drop loss transition", "Qualification/Screen",
          "has xs .normal && has xs .transition && has xs .degraded",
          "has xs .normal && has xs .normal && has xs .degraded", "covers",
          "example : complete [⟨1, .normal, true, some 5⟩, ⟨1, .degraded, true, some 5⟩] = true := by decide",
          "Type mismatch"),
    Probe("credit the reserve as extra capacity", "Qualification/Screen",
          "l * (10000 - reserve)", "l * (10000 + reserve)", "everyBound",
          "example : checkOne ⟨7, 25000, 2800⟩ 2000 ⟨7, .transition, true, some 35000⟩ = true := by decide",
          "Application type mismatch: The argument"),
    Probe("emit duplicate adjacent CTC labels", "Numerics/CtcFold",
          "if prevRaw = some a then ([], some a) else ([a], some a)",
          "if prevRaw = some a then ([a], some a) else ([a], some a)", "ctcFold_from_prev",
          "example : ctcFold none [some 1, some 1] = ([1, 1], some 1) := by decide",
          "unsolved goals"),
)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def lean(compiler, cwd, *args, lean_path=None):
    env = dict(os.environ, ELAN_TOOLCHAIN=PIN)
    if lean_path:
        env["LEAN_PATH"] = str(lean_path)
    else:
        env.pop("LEAN_PATH", None)
    return subprocess.run([compiler, *args], cwd=cwd, env=env, capture_output=True,
                          timeout=90, text=True, encoding="utf-8")


def compile_case(compiler, source, lean_path=None):
    with tempfile.TemporaryDirectory() as work:
        (Path(work) / "Probe.lean").write_text(source, encoding="utf-8")
        result = lean(compiler, work, "--json", "-j1", "-DwarningAsError=true", "Probe.lean",
                      lean_path=lean_path)
    require(not result.stderr, f"unexpected Lean stderr: {result.stderr}")
    diagnostics = [json.loads(line) for line in result.stdout.splitlines()]
    return result.returncode, diagnostics


def check_probe(compiler, source, probe, lean_path=None):
    # Cut after the target theorem to isolate the first broken invariant from
    # cascading failures. The target proof itself must be unchanged.
    target = re.search(r"(?m)^(?:private )?theorem " + re.escape(probe.theorem) + r"\b", source)
    require(target, "target theorem missing")
    before = source[:target.start()]
    require(before.count(probe.old) == 1, "mutation anchor missing or ambiguous")
    changed = before.replace(probe.old, probe.new)
    theorem = source[target.start():source.index("\n\n", target.start())]
    prefix = changed + theorem[:theorem.index(":= by")] + ":= "
    first = (prefix.count("\n") + 1, len(prefix.rsplit("\n", 1)[-1]))
    last = changed.count("\n") + theorem.count("\n") + 1
    ns_match = re.search(r"(?m)^namespace\s+(\S+)", source)
    require(ns_match, f"namespace missing in {probe.module}")
    namespace = ns_match.group(1)
    # Check the concrete behavior in its own successful compilation. A failed
    # proof cannot supply the witness via error recovery.
    witness = probe.witness.replace("example :", "theorem concreteWitness :", 1)
    require(compile_case(compiler, f"{changed}{witness}\nend {namespace}\n", lean_path) == (0, []),
            "independent witness failed")
    mutated = f"{changed}{theorem}\nend {namespace}\n"
    status, messages = compile_case(compiler, mutated, lean_path)
    require(status == 1 and messages, f"expected Lean proof failure, got exit {status}")
    for msg in messages:
        line = msg["pos"]["line"]
        heading = msg["data"].splitlines()[0]
        require(msg["severity"] == "error" and msg["fileName"] == "Probe.lean"
                and first <= (line, msg["pos"]["column"]) and line <= last
                and heading == probe.expected,
                f"unexpected diagnostic L{line} {heading}")
    return f"PASS  {probe.module}.{probe.theorem} — {probe.name}"


def build_deps(work):
    """Build pristine project .oleans into a temporary directory for multi-module probes."""
    for p in FORMAL.rglob("*"):
        if p.is_relative_to(FORMAL / ".lake") or not p.is_file():
            continue
        if p.suffix == ".lean" or p.name in {"lean-toolchain", "lakefile.toml", "lake-manifest.json"}:
            rel = p.relative_to(FORMAL)
            (work / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(p, work / rel)
    lake = shutil.which("lake")
    require(lake, "pinned lake required on PATH")
    env = {k: v for k, v in os.environ.items()
           if not k.startswith(("LEAN_", "LAKE_", "ELAN_TOOLCHAIN"))}
    res = subprocess.run([lake, "build"], cwd=work, env=env, capture_output=True, text=True, timeout=180)
    require(res.returncode == 0, f"lake build failed: {res.stderr[-1200:]}\n{res.stdout[-1200:]}")
    return work / ".lake/build/lib/lean"


def main():
    argparse.ArgumentParser(description=__doc__).parse_args()
    require((FORMAL / "lean-toolchain").read_text().strip() == PIN, "Lean pin changed")
    compiler = shutil.which("lean")
    require(compiler, "pinned lean required on PATH")
    with tempfile.TemporaryDirectory() as work:
        version = lean(compiler, work, "--version")
        require(version.returncode == 0 and version.stdout.startswith("Lean (version 4.24.0,"),
                "expected Lean 4.24.0")
    sources = {}
    imports_map = {}
    counts = Counter(p.module for p in PROBES)
    require(len(counts) == 12 and counts["KVCache/Retention"] >= 3 and min(counts.values()) >= 2 and counts["Qualification/Screen"] >= 2,
            "missing mutation coverage")
    for module in sorted(counts):
        source = (FORMAL / "SpecRuntime" / (module + ".lean")).read_text(encoding="utf-8")
        imps = re.findall(r"(?m)^import (.*)$", source)
        require(imps and all(i == "Std" or i.startswith("SpecRuntime.") for i in imps),
                f"{module} imports changed")
        sources[module] = source
        imports_map[module] = imps
    with tempfile.TemporaryDirectory(prefix="sr-mut-deps-") as dep_work:
        dep_path = build_deps(Path(dep_work))
        path_for = {m: (None if imports_map[m] == ["Std"] else dep_path) for m in sources}
        with ThreadPoolExecutor(max_workers=4) as pool:
            baselines = {m: pool.submit(compile_case, compiler, s, path_for[m])
                         for m, s in sources.items()}
            for module, future in baselines.items():
                require(future.result() == (0, []), f"{module} failed pristine compilation")
            tests = [(p, pool.submit(check_probe, compiler, sources[p.module], p, path_for[p.module]))
                     for p in PROBES]
            failures = []
            for p, future in tests:
                try:
                    print(future.result())
                except ValueError as exc:
                    failures.append(f"{p.name} — {exc}")
            require(not failures, "\n".join(failures))
    print(f"{len(sources)} clean modules, {len(PROBES)} harmful changes witnessed and rejected")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, IndexError, subprocess.SubprocessError) as error:
        sys.exit(f"FAIL  {error}")
