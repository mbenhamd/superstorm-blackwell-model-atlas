#!/usr/bin/env python3
"""Exercise two isolated substitutions in a synchronous, scalar C++23 CPU slice.

Only the compiler, linker and local processes run. All times are input data.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "skeleton"
MANIFEST = (ROOT.parents[2] / "architecture/modules.csv" if ROOT.name == "changes"
            else ROOT / "modules.csv")
UNITS = {
    "inspect": "tools/inspect/main.cpp", "regions": "lib/plan/rewrite/regions.cpp",
    "serve": "apps/serve/main.cpp", "owner": "lib/replica/owner.cpp",
    "fixed": "lib/policy/fixed.cpp", "deadlines": "lib/policy/deadlines.cpp",
    "rank": "lib/rank/bind.cpp", "cpu": "tests/cpu/main.cpp",
    "attention": "../attention/attention.cpp", "dense": "../attention/dense.cpp",
    "divided": "../attention/divided.cpp",
}
LINK = {
    "inspect": ("inspect", "regions"),
    "serve-fixed": ("serve", "owner", "fixed"),
    "serve-deadlines": ("serve", "owner", "deadlines"),
    "cpu-dense": ("cpu", "rank", "attention", "dense"),
    "cpu-divided": ("cpu", "rank", "attention", "divided"),
}


def require(ok: bool, error: str) -> None:
    if not ok:
        raise SystemExit("FAIL  " + error)


class Edges:
    """Check direct local includes, then what the compiler actually read."""

    def __init__(self) -> None:
        self.owner: dict[Path, str] = {}
        self.allow: dict[str, set[str]] = {}
        with MANIFEST.open(newline="") as src:
            for row in csv.DictReader(src):
                module = row["target"]
                self.owner[SRC / row["directory"]] = module
                self.allow[module] = set(row["allowed_direct"].split())
        # Test-only entry and reference. No new runtime target in the manifest.
        self.owner[SRC / "tests/cpu"] = "driver"
        self.owner[ROOT / "attention"] = "witness"
        self.allow.update(driver={"sr_layout", "sr_rank", "witness"}, witness=set())
        self.closure = {k: v.copy() for k, v in self.allow.items()}
        for targets in self.closure.values():
            while (new := set().union(*(self.allow[t] for t in targets)) - targets):
                targets.update(new)
        require(self.allow["sr_policy"] == {"sr_base", "sr_work"}, "policy import budget")
        for path in SRC.rglob("*"):
            if path.suffix not in {".hpp", ".cpp"}:
                continue
            parent = self.target(path)
            for inc in re.findall(r'^\s*#\s*include\s*"([^"]+)"', path.read_text(), re.M):
                local = next((p for p in (path.parent / inc, SRC / inc, ROOT / "attention" / inc)
                              if p.is_file()), None)
                require(local is not None, f"unresolved local include {inc}")
                child = self.target(local.resolve())
                require(child == parent or child in self.allow[parent],
                        f"{path.name} imports {child} from {parent}")

    def target(self, source: Path) -> str:
        for folder in source.parents:
            if folder in self.owner:
                return self.owner[folder]
        raise SystemExit(f"FAIL  file outside slice {source}")

    def compiled(self, source: str, depfile: Path) -> set[str]:
        parent = self.target((SRC / source).resolve())
        body = depfile.read_text().replace("\\\n", " ").split(":", 1)[1]
        # On macOS -MMD also emits this non-header SDK metadata file.
        files = [Path(dep) for dep in shlex.split(body)]
        actual = {self.target((SRC / dep).resolve()) for dep in files
                  if not (dep.is_absolute() and dep.parent.suffix == ".sdk"
                          and dep.name == "SDKSettings.json")}
        require(parent in actual, f"{source} absent from compiler dependencies")
        return actual - self.closure[parent] - {parent}


def fingerprint(p: Path) -> tuple[int, int, str]:
    st = p.stat()
    return st.st_ino, st.st_mtime_ns, hashlib.sha256(p.read_bytes()).hexdigest()


def build(cxx: str, tmp: Path, flags: list[str], details: bool) -> None:
    edges = Edges()
    objs = {n: tmp / (n + ".o") for n in UNITS}

    def compile_one(name: str, out: Path, *extra: str) -> set[str]:
        dep = out.with_suffix(".d")
        subprocess.run([cxx, "-std=c++23", "-Wall", "-Wextra", "-Wpedantic", "-Werror",
                        "-Wconversion", *flags, "-I.", "-I../attention", "-MMD", "-MF", str(dep),
                        "-MT", name, *extra, "-c", UNITS[name], "-o", str(out)],
                       cwd=SRC, check=True, timeout=90)
        return edges.compiled(UNITS[name], dep)

    for name, path in objs.items():
        bad = compile_one(name, path)
        require(not bad, f"{name} compiler dependency outside closure {bad}")
    # Deliberately introduce a model header without changing a source file.
    bad = compile_one("deadlines", tmp / "wrong.o", "-include", "lib/schema/ops/attention.hpp")
    require(bad == {"sr_math"}, f"missing or incorrect violation {bad}")
    markers = {n: fingerprint(p) for n, p in objs.items()}
    for binary, parts in LINK.items():
        subprocess.run([cxx, *flags, *(str(objs[n]) for n in parts), "-o", str(tmp / binary)],
                       cwd=SRC, check=True, timeout=90)
        if details:
            print("LINK ", binary, "<-", " ".join(n + ".o" for n in parts))
    require(markers == {n: fingerprint(p) for n, p in objs.items()}, "object replaced")
    for a, b in [("fixed", "deadlines"), ("dense", "divided")]:
        require(markers[a][-1] != markers[b][-1], "identical alternatives " + a)
    print("PASS  11 translation units | 5 executables | policy -> sr_math mutation caught")


def replay(tmp: Path, details: bool) -> None:
    def run(name: str, *args, status: int = 0) -> list[str]:
        command = [str(tmp / name), *map(str, args)]
        r = subprocess.run(command, capture_output=True, text=True, timeout=30)
        require(r.returncode == status and not r.stderr and (not status or not r.stdout),
                f"{name} {args} expected {status} got {r.returncode}\n{r.stdout}{r.stderr}")
        return r.stdout.split()

    def prepare(cap: int) -> tuple[int, ...]:
        fields = tuple(map(int, run("inspect", 1, 1, 1, cap)))
        require(fields == (1000 + cap, cap), "unexpected plan")
        return fields

    for args in [(2, 1, 1, 192), (1, 2, 1, 192), (1, 1, 0, 192), (1, 1, 1, 256)]:
        run("inspect", *args, status=3)
    for args in [(1, 1, 1), (1, 1, "1x", 64), ("2147483648", 1, 1, 64)]:
        run("inspect", *args, status=2)
    plan = prepare(192)
    base = (7, 192, 9000, 1000, 2000, 4000, 7000, 10000, -1)

    def verify(plan_fields, case, sizes, label):
        epoch, pending = case[:2]
        for rule, n in zip(("fixed", "deadlines"), sizes, strict=True):
            step = tuple(map(int, run("serve-" + rule, *plan_fields, *case)))
            require(step == (plan_fields[0], epoch, pending, n), f"{rule} {label} {step}")
            # A: exp(scores) = (1,1,6). B: each causal row is an arithmetic mean.
            values = [j % 7 - 3 for j in range(n)]
            expected = [10.0] + [sum(values[:i]) / i for i in range(1, n + 1)]
            for method in ("dense", "divided"):
                output = run("cpu-" + method, *plan_fields, epoch, pending, n, *step)
                require(len(output) == len(expected) and all(
                    abs(float(x) - y) <= 2e-11 for x, y in zip(output, expected, strict=True)),
                    f"CPU oracle {rule}/{method} {label}")
                if details and label == "default":
                    print(f"ROW   {rule:9} {method:7} A={float(output[0]):g} B={n} rows verified")
        if details:
            print(f"STEP  {label:14} fixed={sizes[0]} deadlines={sizes[1]}")

    trials = [
        ("default", plan, base, (64, 128)),
        ("nonmonotone", plan, (*base[:6], 9000, 7000, -1), (64, 192)),
        ("larger guard", plan, (*base[:3], 3000, *base[4:]), (64, 64)),
        ("at limit", plan, (7, 192, 8000, *base[3:]), (64, 128)),
        ("decode only", plan, (7, 192, 3000, *base[3:]), (0, 0)),
        ("unprofiled", plan, (*base[:6], -1, -1, -1), (64, 64)),
        ("missing 64", plan, (*base[:5], -1, *base[6:]), (0, 128)),
        ("empty", plan, (7, 0, *base[2:]), (0, 0)),
        ("limited", prepare(64), base, (64, 64)),
        ("limited 128", prepare(128), (*base[:2], 20000, *base[3:]), (64, 128)),
        ("last 23", plan, (7, 23, *base[2:-1], 3500), (23, 23)),
        ("short", plan, (7, 67, *base[2:]), (64, 64)),
    ]
    for label, p, case, expected_pair in trials:
        verify(p, case, expected_pair, label)
    for rule in ("serve-fixed", "serve-deadlines"):
        for bad in [(0, *base[1:]), (7, -1, *base[2:]), (7, 192, 999, *base[3:]),
                    (7, 192, 2999, *base[3:]), (*base[:4], -1, *base[5:]),
                    (*base[:3], -1, *base[4:]), (*base[:-1], -2)]:
            run(rule, *plan, *bad, status=3)
        # A mixed shape can fit while the required fallback misses its deadline.
        run(rule, *plan, 7, 256, 100, 10, 91, 20, 20, 20, -1, status=3)
        run(rule, 1064, 192, *base, status=3)
        run(rule, *plan, *base[:-1], status=2)
    for cpu in ("cpu-dense", "cpu-divided"):
        for bad in [(1192, 6, 192, 128), (1064, 7, 192, 128), (1192, 7, 191, 128),
                    (1192, 7, 192, 192), (1192, 7, 192, 0)]:
            run(cpu, *plan, 7, 192, 128, *bad, status=3)
        for pending, n in [(192, 129), (192, -1), (65, 128), (7, 6)]:
            run(cpu, *plan, 7, pending, n, plan[0], 7, pending, n, status=3)
        run(cpu, 1064, 64, 7, 192, 128, 1064, 7, 192, 128, status=3)
        run(cpu, 1064, 64, 7, 192, 128, status=2)
    print(f"PASS  {len(trials)} workloads x 2 policies x 2 attention implementations | "
          "rows checked | stale or substituted step refused")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--details", action="store_true", help="show link inputs and decisions")
    p.add_argument("--sanitizers", action="store_true", help="repeat with ASan and fatal UBSan")
    args = p.parse_args()
    cxx = shutil.which(os.environ.get("CXX", "c++"))
    require(cxx is not None, "C++23 compiler missing, set CXX")
    print(subprocess.check_output([cxx, "--version"], text=True).splitlines()[0], flush=True)
    profiles = {"release": ["-O2", "-DNDEBUG"]}
    if args.sanitizers:
        profiles["asan-ubsan"] = ["-O1", "-g", "-fsanitize=address,undefined",
                                 "-fno-sanitize-recover=all", "-fno-omit-frame-pointer"]
    for name, flags in profiles.items():
        with tempfile.TemporaryDirectory(prefix="sillage-slice-") as folder:
            print("BUILD", name)
            build(cxx, Path(folder), flags, args.details)
            replay(Path(folder), args.details)
    print("PASS  CPU slice | 12 x 4 | two link substitutions | independent scalar oracle | no device")


if __name__ == "__main__":
    main()
