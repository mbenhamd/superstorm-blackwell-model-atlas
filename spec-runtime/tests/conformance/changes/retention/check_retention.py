#!/usr/bin/env python3
"""Compare the C++23 implementation, the executable Lean definitions and a bit-mask oracle."""
from argparse import ArgumentParser
from itertools import product
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
FORMAL = HERE.parents[3] / "formal"
GRID = list(product((0, 2, 4), (0, 2, 4), range(4), range(2), range(4),
                    (0, 4, 5), (0, 7), range(2)))
# Bit i represents ID i + 1. No integer in this list relies on ID lookup code.
MENU = [0b001001, 0b000011, 0b001100, 0b100000, 0b000001, 0b010000, 0b1000000,
        0b101010, 0b100011, 0b101100, 0b001010, 0]


def oracle(row):
    ca, cb, cold, extra, pin, x, y, rev = row
    blocked = 0b11000000 | 0b010000 | (pin & 1) | ((pin & 2) << 1)

    def saved(removed):
        # Encode legal preconditions directly, without scanning directory objects,
        # alternatives or depths. ID 5 is readable and cannot be withdrawn.
        left = 0 if cold & 1 else None
        right = 0 if cold & 2 else None
        if ca >= 2 and not removed & 2:
            left = 2
            if ca == 4 and (not removed & 1 or (extra and not removed & 32)):
                left = 4
        if cb >= 1 and not removed & 8:
            right = 4 if cb == 4 and not removed & 4 else 1
        return None if left is None or right is None else left + right

    initial = saved(0)
    ranked = []
    for i, mask in enumerate(MENU[::-1] if rev else MENU):
        credit = 3 * (mask & 5).bit_count() + 2 * (mask & 10).bit_count()
        if mask & blocked or credit < x or (y and not mask & 32):
            continue
        end = saved(mask)
        if initial is not None and end is not None:
            ranked.append((initial - end, i))
    if not ranked:
        return "-"
    loss, index = min(ranked)
    return f"{index},{loss}"


def run(cmd, cwd, env=None):
    call = subprocess.run(cmd, cwd=cwd, env=env, text=True, capture_output=True, timeout=100)
    if call.returncode or call.stderr:
        raise RuntimeError(f"{cmd!r} ({call.returncode})\n{call.stdout[-900:]}\n{call.stderr[-1800:]}")
    return call.stdout


def compare(name, expected, raw):
    got = raw.splitlines()
    if len(got) != len(expected):
        raise ValueError(f"{name} returned {len(got)} of {len(expected)} rows")
    for row, actual, wanted in zip(GRID, got, expected, strict=True):
        if actual != wanted:
            raise ValueError(f"{name} grid {row} returned {actual}, expected {wanted}")


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--sanitizers", action="store_true", help="repeat with ASan and UBSan")
    args = parser.parse_args()
    expected = [oracle(x) for x in GRID]
    refused = expected.count("-")
    if len(expected) != 3456 or not 0 < refused < len(expected):
        raise ValueError("matrix missing success or refusal")
    with tempfile.TemporaryDirectory(prefix="sr-retention-") as temp:
        dest = Path(temp)
        for f in ("retention.cpp", "retention.hpp", "Matrix.lean"):
            shutil.copyfile(HERE / f, dest / f)
        # Rebuild just the two formal modules. Never accept an existing local .olean.
        env = {k: v for k, v in os.environ.items()
               if not k.startswith(("LEAN_", "LAKE_", "ELAN_TOOLCHAIN"))}
        env["LEAN_PATH"] = str(dest)
        env["ELAN_TOOLCHAIN"] = (FORMAL / "lean-toolchain").read_text().strip()
        if not run(["lean", "--version"], dest, env).startswith("Lean (version 4.24.0,"):
            raise ValueError("expected Lean 4.24.0")
        for stem in ("Prefix", "Retention"):
            base = Path("SpecRuntime/KVCache") / stem
            (dest / base.parent).mkdir(parents=True, exist_ok=True)
            shutil.copyfile(FORMAL / base.with_suffix(".lean"), dest / base.with_suffix(".lean"))
            run(["lean", "-DwarningAsError=true", "-o", str(base.with_suffix(".olean")),
                 str(base.with_suffix(".lean"))], dest, env)
        compare("Lean", expected, run(["lean", "-DwarningAsError=true", "--run", "Matrix.lean"], dest, env))
        cxx = os.environ.get("CXX", "c++")
        common = [cxx, "-std=c++23", "-Wall", "-Wextra", "-Wpedantic", "-Wconversion", "-Werror"]
        run([*common, "-O3", "-DNDEBUG", "retention.cpp", "-o", "selector"], dest)
        print(run(["./selector"], dest).strip())
        compare("C++23", expected, run(["./selector", "--matrix"], dest))
        if args.sanitizers:
            flags = ["-O1", "-g", "-fsanitize=address,undefined", "-fno-omit-frame-pointer",
                     "-fno-sanitize-recover=all"]
            run([*common, *flags, "retention.cpp", "-o", "instrumented"], dest)
            instrumented = dict(os.environ)
            if sys.platform == "darwin":
                instrumented["ASAN_OPTIONS"] = "detect_leaks=0"
                print("Darwin sanitizer run excludes LeakSanitizer")
            compare("instrumented", expected, run(["./instrumented", "--matrix"], dest, instrumented))
            print("PASS  ASan and UBSan")
    print(f"PASS  KV-03 | Lean, C++23 and bit masks | {len(expected)} cases | "
          f"{len(expected)-refused} choices, {refused} refusals")


if __name__ == "__main__":
    main()
