#!/usr/bin/env python3
"""Exercise the spec-runtime host memory examples. Use Python 3.9+ and GCC 14+."""
import argparse
import csv
import itertools
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
SKILLS = ROOT / ".agents" / "skills"
CHECKER = SKILLS / "sr-cpp-async-retirement" / "scripts" / "check_orders.py"
SOURCE = ROOT / "tests" / "conformance" / "memory_contracts.cpp"
EVIDENCE = ROOT / "bench" / "evidence"


def check(ok, detail):
    if not ok:
        raise ValueError(detail)


def table(name):
    with (EVIDENCE / name).open(encoding="utf-8", newline="") as stream:
        return list(csv.DictReader(stream))


def original_orders():
    remaining = {"".join(p) for p in itertools.permutations("XGDP")}
    for row in table("last-use.csv"):
        key = row["observed_order"]
        check(key in remaining, f"Unexpected or repeated order {key}")
        remaining.remove(key)
        pos = max(key.index("X"), key.index("G")) + 1
        pending = "".join(sorted(key[pos:])) or "none"
        check(int(row["naive_release_position"]) == pos
              and row["unprotected_users"] == pending
              and row["naive_verdict"] == ("unsafe" if pos < 4 else "safe")
              and row["joined_release_position"] == "4"
              and row["joined_verdict"] == "safe", f"Mismatch at {key}")
    check(not remaining, f"Missing orders {sorted(remaining)}")
    print("PASS  matched all 24 original last-use rows")


def checker(args, code):
    run = subprocess.run([sys.executable, "-B", str(CHECKER), *args],
                         text=True, capture_output=True)
    check(run.returncode == code, f"Checker status for {args}: {run.returncode} {run.stderr}")
    if code == 2:
        check("error:" in run.stderr and "Traceback" not in run.stderr, "Expected usage error")
        return None
    return json.loads(run.stdout)


def count_orders():
    rows = table("memory-orders.csv")
    check(len(rows) == 6, "Expected six reference scenarios")
    expected = []
    for row in rows:
        events, wait, edge = (row[k] for k in ("events", "wait_for", "before"))
        args = ["--events", events, "--wait", wait, "--strict"]
        if edge:
            args.extend(["--before", edge])
        n, early = int(row["orders"]), int(row["early"])
        got = checker(args, 1 if early else 0)
        check((got["orders"], got["early"]) == (n, early), f"Order mismatch {row}")
        witness = got["witness"]
        if early:
            order = witness["order"]
            pos = max(order.index(x) for x in wait) + 1
            check(sorted(order) == sorted(events) and pos < len(order)
                  and pos == witness["release_after"] and order[pos:] == witness["missing"],
                  f"Invalid witness {witness}")
        else:
            check(witness is None, "Unexpected witness")
        expected.append((wait, early, n))
    for args in (["--events", "XXG"], ["--wait", "Q"], ["--before", "GG"],
                 ["--before", "DG", "--before", "GD"], ["--events", "ABCDEFGHI"]):
        checker(args, 2)
    print("PASS  six lifetime scenarios and five invalid inputs")
    return expected


def build_and_run(cxx, flags, binary, expected):
    cmd = [cxx, "-std=c++23", "-Wall", "-Wextra", "-Wpedantic", "-Wconversion",
           "-Werror", "-D_GLIBCXX_ASSERTIONS", *flags, str(SOURCE), "-o", str(binary)]
    print(shlex.join(cmd), flush=True)
    subprocess.run(cmd, check=True)
    result = subprocess.run([str(binary)], text=True, stdout=subprocess.PIPE, check=True)
    print(result.stdout, end="")
    observed = [(key, int(bad), int(total)) for key, bad, total in
                re.findall(r"^WAIT\s+(\w+)\s+(\d+)/(\d+) early", result.stdout, re.M)]
    check(observed == expected, "The C++ counts disagree with the checked order table")
    return result.stdout


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cxx", default=os.environ.get("CXX", "g++"), help="Compiler executable")
    parser.add_argument("--sanitizers", action="store_true", help="Also run ASan and UBSan")
    opts = parser.parse_args()
    original_orders()
    expected = count_orders()
    subprocess.run([opts.cxx, "--version"], check=True, stdout=sys.stdout)
    with tempfile.TemporaryDirectory(prefix="sr-memory-") as temp:
        out = Path(temp)
        result = build_and_run(opts.cxx, ["-O3", "-DNDEBUG"], out / "optimized", expected)
        if opts.sanitizers:
            if "detect_leaks=0" in os.environ.get("ASAN_OPTIONS", ""):
                print("COVERAGE  LeakSanitizer disabled by the calling environment")
            sanitized = build_and_run(opts.cxx, ["-O1", "-g", "-fno-omit-frame-pointer",
                                      "-fno-elide-constructors", "-fsanitize=address,undefined",
                                      "-fno-sanitize-recover=all"], out / "instrumented", expected)
            check(sanitized == result, "Instrumented output differs")
    print("PASS  host examples only. GPU qualification is unchanged.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as exc:
        sys.exit(f"FAIL  {exc}")
