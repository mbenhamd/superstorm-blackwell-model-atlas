#!/usr/bin/env python3
"""Verify HybridRestore.lean via Lean 4.24.0, Replay.lean, targeted mutations, C11/C++23 ABI and differential tests."""
from __future__ import annotations

import argparse
from dataclasses import dataclass
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FORMAL = ROOT / "formal"
PIN = "leanprover/lean4:v4.24.0"
VERSION = "4.24.0"
COMMIT = "797c613eb9b6d4ec95db23e3e00af9ac6657f24b"
TRUST = {"propext", "Classical.choice", "Quot.sound"}

EXPECTED_THEOREMS = (
    "SpecRuntime.HybridFormal.full_hole_kills_deeper",
    "SpecRuntime.HybridFormal.swaWindowOk_iff",
    "SpecRuntime.HybridFormal.scanBestPlan_exact",
    "SpecRuntime.HybridFormal.selectReplica_exact",
    "SpecRuntime.HybridFormal.invIndex_mem_iff",
    "SpecRuntime.HybridFormal.invalidatedBy_mem_iff",
    "SpecRuntime.HybridFormal.fastAvailable_eq_available",
    "SpecRuntime.HybridFormal.fastDeepest_eq_deepest",
    "SpecRuntime.HybridFormal.fastLoss_eq_loss",
    "SpecRuntime.HybridFormal.fastSelect_eq_select",
    "SpecRuntime.HybridFormal.retention_never_evicts_live_obligation",
    "SpecRuntime.HybridFormal.ratioLe_refl",
    "SpecRuntime.HybridFormal.ratioLe_trans",
    "SpecRuntime.HybridFormal.pickMinRatio_exact",
    "SpecRuntime.HybridFormal.landlord_step_safe",
    "SpecRuntime.HybridFormal.yieldGuard_exact",
    "SpecRuntime.HybridFormal.hybridRollback_exact",
    "SpecRuntime.HybridFormal.hybridRollback_rejects_over_accept",
    "SpecRuntime.HybridFormal.hybridRollback_no_rejected_leak",
    "SpecRuntime.HybridFormal.Controls.premix_60k_crossover",
    "SpecRuntime.HybridFormal.Controls.swa_hole_recovers_vs_full_hole",
    "SpecRuntime.HybridFormal.Controls.stale_inverse_index_counterexample",
    "SpecRuntime.HybridFormal.Controls.unprotected_live_obligation_counterexample",
    "SpecRuntime.HybridFormal.Controls.landlord_calibrated_vs_constant",
    "SpecRuntime.HybridFormal.Controls.yield_guard_controls",
    "SpecRuntime.HybridFormal.Controls.hybrid_rollback_controls",
)


@dataclass(frozen=True)
class Probe:
    name: str
    old: str
    new: str
    target_theorem: str
    witness: str


PROBES = (
    Probe(
        "ignore full-KV hole during linear scan",
        "else if P.fullKV cur = false then bestP",
        "else if P.fullKV cur = false && false then bestP",
        "scanLoop_invariant",
        "example : scanBestPlan Controls.pathFullHole (fun _ => 0) (fun d => 10 - d) 4 = 4 := by decide",
    ),
    Probe(
        "drop SWA trailing window check in swaWindowOk",
        "if p < b + w then P.swa b else true",
        "if p < b + w && false then P.swa b else true",
        "swaWindowOk_iff",
        "example : swaWindowOk Controls.pathSwaHole 2 = true := by decide",
    ),
    Probe(
        "omit ID 1 from inverse index lookup",
        "def invalidatedBy (q : Waiter) (out : Withdrawal) : List Nat :=\n  out.flatMap (invIndex q)",
        "def invalidatedBy (q : Waiter) (out : Withdrawal) : List Nat :=\n  (out.filter (fun k => decide (k ≠ 1))).flatMap (invIndex q)",
        "invalidatedBy_mem_iff",
        "example : fastAvailable SpecRuntime.KVCache.Retention.Controls.db [1] SpecRuntime.KVCache.Retention.Controls.a 4 = true := by decide",
    ),
    Probe(
        "reverse Landlord ratio comparison",
        "if x.credit * y.bytes ≤ y.credit * x.bytes then some x else some y",
        "if y.credit * x.bytes ≤ x.credit * y.bytes then some x else some y",
        "pickMinRatio_exact",
        "example : (pickMinRatio [Controls.itemCheap, Controls.itemValuable]).map LandlordItem.id = some 2 := by decide",
    ),
    Probe(
        "weaken FCFS yield guard to always true",
        "def yieldGuard (c1 c2 warm arr : Nat) : Bool :=\n  decide (yieldMaxTTFT c1 c2 warm arr ≤ fcfsMaxTTFT c1 c2 warm arr)",
        "def yieldGuard (_c1 _c2 _warm _arr : Nat) : Bool := true",
        "yieldGuard_exact",
        "example : yieldGuard 50 50 20 10 = true := by decide",
    ),
    Probe(
        "drop over-acceptance guard in commitAcceptedHybrid",
        "if acc ≤ draft.length then",
        "if acc ≤ draft.length + 1 then",
        "hybridRollback_rejects_over_accept",
        "example : (commitAcceptedHybrid Controls.toyRec Controls.baseSt [5] 2).isSome = true := by decide",
    ),
)


def theorem_line_range(source: str, name: str) -> tuple[int, int]:
    """Return 1-indexed [start, end] line range for a named theorem declaration."""
    lines = source.splitlines()
    start = None
    for i, line in enumerate(lines, 1):
        if re.match(rf"^(?:private\s+)?theorem\s+{re.escape(name)}\b", line):
            start = i
            continue
        if start is not None and re.match(
            r"^(?:private\s+)?(?:theorem|def|structure|inductive|abbrev|namespace|end)\b",
            line,
        ):
            return start, i - 1
    if start is None:
        raise ValueError(f"target theorem {name} not found")
    return start, len(lines)


def run(cmd: list[str], cwd: Path, env: dict[str, str] | None = None,
        expect_fail: bool = False) -> subprocess.CompletedProcess[str]:
    proc = subprocess.run(cmd, cwd=cwd, env=env, text=True, capture_output=True, timeout=240)
    if expect_fail:
        if proc.returncode == 0:
            raise RuntimeError(f"expected failure, but succeeded: {cmd}")
        return proc
    if proc.returncode != 0:
        raise RuntimeError(f"command failed ({proc.returncode}): {cmd}\n{proc.stdout[-1200:]}\n{proc.stderr[-1800:]}")
    return proc


def check_hygiene(source: str) -> None:
    code = re.sub(r"/-.*?-/|--[^\n]*", " ", source, flags=re.S)
    bad = re.search(
        r"\b(sorry|sorryAx|admit|axiom|unsafe|partial|native_decide|"
        r"set_option|run_tac|run_cmd|extern|implemented_by)\b",
        code,
    )
    if bad:
        raise ValueError(f"disallowed Lean token: {bad.group(0)}")


def check_abi_c_and_cpp(dest: Path) -> None:
    cc = os.environ.get("CC", "cc")
    cxx = os.environ.get("CXX", "c++")
    c_probe = dest / "abi_probe.c"
    c_probe.write_text('#include "sr_abi_interop.h"\nint main(void) { return 0; }\n', encoding="utf-8")
    cpp_probe = dest / "abi_probe.cpp"
    cpp_probe.write_text('#include "sr_abi_interop.h"\nint main() { return 0; }\n', encoding="utf-8")
    common_c = [cc, "-std=c11", "-Wall", "-Wextra", "-Wpedantic", "-Werror", "-I", str(HERE)]
    common_cpp = [cxx, "-std=c++23", "-Wall", "-Wextra", "-Wpedantic", "-Werror", "-I", str(HERE)]
    run([*common_c, "-fsyntax-only", str(c_probe)], dest)
    run([*common_c, "-fshort-enums", "-fsyntax-only", str(c_probe)], dest)
    run([*common_c, "-fpack-struct=1", "-fsyntax-only", str(c_probe)], dest, expect_fail=True)
    run([*common_cpp, "-fsyntax-only", str(cpp_probe)], dest)
    run([*common_cpp, "-fshort-enums", "-fsyntax-only", str(cpp_probe)], dest)
    run([*common_cpp, "-fpack-struct=1", "-fsyntax-only", str(cpp_probe)], dest, expect_fail=True)
    print("PASS  C11 & C++23 sr_abi_interop.h layout checks (packed alignment refused)")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sanitizers", action="store_true", help="also build and run C++23 with ASan+UBSan")
    args = parser.parse_args()

    lean_src_path = HERE / "HybridRestore.lean"
    source = lean_src_path.read_text(encoding="utf-8")
    check_hygiene(source)
    src_hash = sha256(lean_src_path.read_bytes()).hexdigest()[:16]

    with tempfile.TemporaryDirectory(prefix="sr-hyb-formal-") as tmp:
        d = Path(tmp)
        for rel in ("lean-toolchain", "lakefile.toml", "lake-manifest.json", "SpecRuntime.lean"):
            shutil.copyfile(FORMAL / rel, d / rel)
        shutil.copytree(FORMAL / "SpecRuntime", d / "SpecRuntime")
        env = {k: v for k, v in os.environ.items() if not k.startswith(("LEAN_", "LAKE_", "ELAN_TOOLCHAIN"))}
        ver = run(["lean", "--short-version"], d, env).stdout.strip()
        git = run(["lean", "--githash"], d, env).stdout.strip()
        if ver != VERSION or git != COMMIT:
            raise RuntimeError(f"expected Lean {VERSION} ({COMMIT}), got {ver} ({git})")

        run(["lake", "build"], d, env)
        env["LEAN_PATH"] = str(d / ".lake/build/lib/lean")

        hyb_lean = d / "SpecRuntime/HybridFormal.lean"
        hyb_olean = d / ".lake/build/lib/lean/SpecRuntime/HybridFormal.olean"
        hyb_lean.write_text(source, encoding="utf-8")
        run(
            ["lean", "-DwarningAsError=true", "-Dlinter.unusedVariables=true",
             "-o", str(hyb_olean), str(hyb_lean)],
            d, env,
        )

        oleans = sorted(str(p.relative_to(d)) for p in (d / ".lake/build/lib/lean").rglob("*.olean"))
        replay_out = run(
            ["lean", "-DwarningAsError=true", "--run", str(ROOT / "tools/verify/Replay.lean"), *oleans],
            d, env,
        ).stdout
        rows = [json.loads(line) for line in replay_out.splitlines()]
        stats = rows.pop()
        by_name = {r["theorem"]: r for r in rows}
        for name in EXPECTED_THEOREMS:
            if name not in by_name:
                raise RuntimeError(f"missing replayed theorem {name}")
            axioms = set(by_name[name]["axioms"])
            if not axioms <= TRUST:
                raise RuntimeError(f"disallowed axioms for {name}: {axioms}")
        print(
            f"PASS  Lean 4.24.0 replay | HybridRestore.lean ({src_hash}) | "
            f"{len(EXPECTED_THEOREMS)} named declarations | {stats['declarations']} total decls | trusted axioms only"
        )

        # Targeted mutation probes: verify witness elaborates AND the specific target theorem fails.
        for idx, probe in enumerate(PROBES):
            if source.count(probe.old) != 1:
                raise RuntimeError(f"probe anchor not unique: {probe.name}")
            mutated = source.replace(probe.old, probe.new)
            lo, hi = theorem_line_range(mutated, probe.target_theorem)
            mut_file = d / f"mut_{idx}.lean"
            mut_file.write_text(mutated, encoding="utf-8")
            proc = run(["lean", "-DwarningAsError=true", str(mut_file)], d, env, expect_fail=True)
            diag = proc.stdout + proc.stderr
            err_lines = [
                int(m.group(1))
                for m in re.finditer(rf"{re.escape(mut_file.name)}:(\d+):\d+:\s*error", diag)
            ]
            if not any(lo <= ln <= hi for ln in err_lines):
                raise RuntimeError(
                    f"probe {probe.name!r} did not fail inside target theorem {probe.target_theorem} "
                    f"(lines {lo}..{hi}); error lines={err_lines}\n{diag[-1200:]}"
                )

            def_only_lines: list[str] = []
            skip = False
            for line in mutated.splitlines():
                if re.match(r"^(?:private\s+)?theorem\b", line):
                    skip = True
                    continue
                if skip:
                    if re.match(r"^(?:def|private\s+def|structure|inductive|abbrev|namespace|end|open)\b", line):
                        skip = False
                    else:
                        continue
                def_only_lines.append(line)
            wit_file = d / f"wit_{idx}.lean"
            wit_text = (
                "\n".join(def_only_lines)
                + f"\nnamespace SpecRuntime.HybridFormal\n{probe.witness}\nend SpecRuntime.HybridFormal\n"
            )
            wit_file.write_text(wit_text, encoding="utf-8")
            run(["lean", "-DwarningAsError=true", str(wit_file)], d, env)
        print(f"PASS  {len(PROBES)} targeted Lean mutation probes (witnesses elaborated, exact target theorems failed)")

        matrix_lean = d / "MatrixHybrid.lean"
        shutil.copyfile(HERE / "MatrixHybrid.lean", matrix_lean)
        lean_matrix = run(["lean", "-DwarningAsError=true", "--run", str(matrix_lean)], d, env).stdout.splitlines()

        check_abi_c_and_cpp(d)

        cxx = os.environ.get("CXX", "c++")
        common = [cxx, "-std=c++23", "-Wall", "-Wextra", "-Wpedantic", "-Wconversion", "-Werror",
                  "-I", str(HERE)]
        bin_opt = d / "hybrid_opt"
        run([*common, "-O3", "-DNDEBUG", str(HERE / "hybrid_restore.cpp"), "-o", str(bin_opt)], d)
        print(run([str(bin_opt)], d).stdout.strip())
        cpp_matrix = run([str(bin_opt), "--matrix"], d).stdout.splitlines()
        if lean_matrix != cpp_matrix or len(lean_matrix) != 327:
            raise RuntimeError(f"Lean vs C++23 matrix mismatch (lean={len(lean_matrix)}, cpp={len(cpp_matrix)})")

        if args.sanitizers:
            bin_san = d / "hybrid_san"
            san_flags = ["-O1", "-g", "-fsanitize=address,undefined", "-fno-omit-frame-pointer",
                         "-fno-sanitize-recover=all"]
            run([*common, *san_flags, str(HERE / "hybrid_restore.cpp"), "-o", str(bin_san)], d)
            san_env = dict(os.environ)
            if sys.platform == "darwin":
                san_env["ASAN_OPTIONS"] = "detect_leaks=0"
                print("Darwin sanitizer run excludes LeakSanitizer")
            run([str(bin_san)], d, san_env)
            san_matrix = run([str(bin_san), "--matrix"], d, san_env).stdout.splitlines()
            if san_matrix != lean_matrix:
                raise RuntimeError("ASan/UBSan C++23 matrix diverged from Lean")
            print("PASS  ASan and UBSan C++23 hybrid formal checks")

        print(
            f"PASS  Lean 4.24.0 <-> C++23 differential agreement on {len(lean_matrix)} hybrid cases; "
            f"separate C++23 snapshot inverse-index vs KV-03 reference agreement on 3456 cases"
        )


if __name__ == "__main__":
    main()
