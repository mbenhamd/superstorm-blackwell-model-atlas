#!/usr/bin/env python3
"""Exercise the actual Lean object replay gate on isolated, compiled fixtures."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
import json
import os
from pathlib import Path
import subprocess
import tempfile


REPLAY = Path(__file__).resolve().with_name("Replay.lean")
PIN = (REPLAY.parents[2] / "formal" / "lean-toolchain").read_text().strip()
STRICT = "-DwarningAsError=true"
NS = "SpecRuntime.Probe"


@dataclass(frozen=True)
class Probe:
    name: str
    source: str
    rejection: str = ""
    hole: bool = False
    audit: str = ""


CONTROL = Probe("control", "theorem proof (n : Nat) : n + 0 = n := rfl")
CASES = (
    Probe("sorry", "theorem proof : True := by sorry",
          f"unapproved transitive axiom sorryAx in {NS}.proof", hole=True),
    # Require the wrapper's name. Rejecting only the directly incomplete helper
    # would miss the transitive dependency this case is intended to exercise.
    Probe("hidden_admit", "theorem proof : True := by admit\ntheorem hidden : True := proof",
          f"unapproved transitive axiom sorryAx in {NS}.hidden", hole=True,
          audit=f"'{NS}.hidden' depends on axioms: [sorryAx]"),
    Probe("unused_axiom", "axiom magic : False\ntheorem proof : True := True.intro",
          f"project axiom {NS}.magic"),
    Probe("unsafe", "unsafe def opaqueNumber : Nat := 7\ntheorem proof : True := True.intro",
          f"unreplayed declaration {NS}.opaqueNumber"),
    # This pinned kernel fails during replay, before the axiom audit. Check
    # normal reimport and the exact generated helper to distinguish that failure
    # from a missing file, module, or ordinary dependency.
    Probe("native_decide", "theorem proof : 2 + 2 = 4 := by native_decide",
          f"(kernel) (interpreter) unknown declaration '{NS}.proof._nativeDecide_1_1'",
          audit=f"'{NS}.proof' depends on axioms: [Lean.ofReduceBool, Lean.trustCompiler]"),
)


def run(cwd, *args, status=0, expect="", stdin=None):
    proc = subprocess.run(["lean", *args], cwd=cwd, input=stdin, text=True,
                          env={**os.environ, "LEAN_PATH": str(cwd)}, timeout=90,
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    if proc.returncode != status or expect not in proc.stdout:
        raise RuntimeError(f"{cwd.name} {args} expected exit {status} and {expect!r}, "
                           f"got {proc.returncode}\n{proc.stdout}")
    return proc.stdout


def probe(root, case):
    cwd = root / case.name
    cwd.mkdir()
    (cwd / "Fixture.lean").write_text(
        f"import Std\nnamespace {NS}\n{case.source}\nend {NS}\n", encoding="utf-8")
    if case.hole:
        run(cwd, STRICT, "Fixture.lean", status=1, expect="error: declaration uses 'sorry'")
    # Compile even the incomplete fixtures so that replay has to reject real
    # objects independently of the compiler's warning policy.
    run(cwd, *([] if case.hole else [STRICT]), "-o", "Fixture.olean", "Fixture.lean",
        expect="warning: declaration uses 'sorry'" if case.hole else "")
    if case.audit:
        name = "hidden" if case.hole else "proof"
        run(cwd, STRICT, "--stdin", stdin=f"import Fixture\n#print axioms {NS}.{name}\n",
            expect=case.audit)
    output = run(cwd, STRICT, "--run", str(REPLAY), "Fixture.olean",
                 status=int(bool(case.rejection)),
                 expect=f"uncaught exception: {case.rejection}" if case.rejection else "")
    if not case.rejection:
        proof, summary = map(json.loads, output.splitlines())
        if (proof["theorem"] != f"{NS}.proof" or proof["file"] != "Fixture.olean"
                or proof["axioms"] != [] or not proof["type"]
                or summary != {"declarations": 1, "execution_only": []}):
            raise RuntimeError(f"unexpected control replay\n{output}")
    return case.name


def main():
    with tempfile.TemporaryDirectory(prefix="sr-replay-") as tmp:
        root = Path(tmp)
        (root / "lean-toolchain").write_text(PIN + "\n")
        run(root, "--version", expect=f"Lean (version {PIN.split(':v')[-1]},")
        accepted = probe(root, CONTROL)
        with ThreadPoolExecutor(max_workers=2) as pool:
            rejected = list(pool.map(lambda case: probe(root, case), CASES))
        print(json.dumps({"toolchain": PIN, "accepted": accepted, "rejected": rejected}))


if __name__ == "__main__":
    main()
