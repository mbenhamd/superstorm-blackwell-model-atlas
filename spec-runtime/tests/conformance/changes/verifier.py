#!/usr/bin/env python3
"""Build a pair of replaceable C++23 host decisions and an attention oracle.

All output here is deterministic case data. No GPU, network, model or stopwatch.
"""
from __future__ import annotations

import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent
LABS = {
    "reprise": (("etat", "essai"), ("individuel", "collectif")),
    "attention": (("attention", "tests"), ("dense", "divided")),
}
LOCAL = "local,4,7000,2000"
PEER = "peer,8,5000,5000"
NO = "defer,-,-,-"
BASE = {
    "exposed": LOCAL, "overlap": "peer,8,2000,5000", "fresh_limit": LOCAL,
    "neither": NO, "equal_deadline": PEER, "rank_short": LOCAL,
    "other_scope": LOCAL, "group_missing": LOCAL, "wrong_price": LOCAL, "tie": LOCAL,
    "wide_cost": LOCAL, "last_logit_missing": LOCAL, "last_logit_present": "peer,12,1,1",
    "full_match_capacity": "local,15,7000,2000",
    "cold": "local,0,7000,2000", "cold_without_input": NO, "cancelled": NO, "bad_length": NO,
}


def require(ok: bool, why: str) -> None:
    if not ok:
        raise SystemExit("FAIL " + why)


def expected(name: str) -> str:
    if name in LABS["attention"][1]:
        return "weighted,10,naive,8\nchecks,2686,queries,400\n"
    rows = BASE.copy()
    if name == "individuel":
        rows.update(exposed=PEER, wide_cost="peer,8,1,4294967295")
    return ("grid,20480,4206,3840\nsix_blocks,independent,2,paired,4\n" +
            "".join(f"{key},{answer}\n" for key, answer in rows.items()) + "invalidations,10\n")


def timings() -> None:
    """Nearest-rank quantile. The widths encode simultaneous output gaps, not tokens."""
    def percentile(sample):
        return sorted(sample)[(95 * len(sample) + 99) // 100 - 1]

    steps = [12] * 19 + [30]
    for short, slow, wanted in ((1, 32, (51, 32, 30)), (32, 1, (609, 1, 12))):
        gaps = [t for t in steps for _ in range(short if t == 12 else slow)]
        require((len(gaps), gaps.count(30), percentile(gaps)) == wanted, "client p95")
        require(percentile(steps) == 12, "step p95")
        print(f"LATENCY  step_p95=12ms  slow_gaps={wanted[1]}/{wanted[0]}  client_p95={wanted[2]}ms")
    # Illustrative homogeneous GQA only. A binary GiB and MiB are used throughout.
    per_token = 2 * 32 * 8 * 128 * 2
    volume = 2048 * per_token
    isolated_ms = 1000 * volume / (32 * 2**30)
    require((per_token, volume, isolated_ms) == (131072, 268435456, 7.8125), "KV units")
    print(f"GQA  bytes_per_token={per_token}  bytes={volume}  isolated_copy_ms={isolated_ms}")


def fingerprint(paths: list[Path]):
    return [(p.stat().st_ino, p.stat().st_mtime_ns, hashlib.sha256(p.read_bytes()).digest()) for p in paths]


def check_lab(cxx: str, root: Path, lab: str, profile: str, flags: list[str], verbose: bool) -> None:
    src = ROOT / lab
    temp = root / (lab + "-" + profile)
    temp.mkdir()

    def compile_one(path: Path) -> Path:
        out = temp / (path.stem + ".o")
        subprocess.run([cxx, "-std=c++23", "-Wall", "-Wextra", "-pedantic-errors",
                        *flags, "-I", str(src), "-c", str(path), "-o", str(out)], check=True)
        return out

    common, alternatives = LABS[lab]
    objects = [compile_one(src / (f + ".cpp")) for f in common]
    mark = fingerprint(objects)

    def launch(target: str, parts: list[Path]):
        exe = temp / target
        subprocess.run([cxx, *flags, *map(str, parts), "-o", str(exe)], check=True)
        return subprocess.run([str(exe)], capture_output=True, text=True, timeout=60, check=False)

    variants = {}
    for name in alternatives:
        variants[name] = compile_one(src / (name + ".cpp"))
        out = launch(name, objects + [variants[name]])
        require(out.returncode == 0 and not out.stderr and out.stdout == expected(name),
                f"{profile}/{name} exit={out.returncode}\n{out.stdout}{out.stderr}")
        require(fingerprint(objects) == mark, "shared object replaced")
        if verbose and profile == "release":
            print(f"OBSERVED  {name}\n{out.stdout}", end="")
    print(f"PASS  {profile}  {lab}  common={'+'.join(common)}  variants={'/'.join(alternatives)}")
    if profile != "release":
        return

    # Compilable negative controls. Check the expected diagnostic, not just a failure.
    if lab == "attention":
        name = "divided"
        original = "total.add(part.peak, part.mass, part.numerator);"
        mutation = ("for (auto& x : part.numerator) x /= part.mass;\n"
                    "        total.add(0.0, 1.0, part.numerator);")
        diagnostic = "weighted example"
    else:
        name = "etat"
        original = "const bool ready = held_->frozen == now;"
        mutation = "const bool ready = !now.cancelled;"
        diagnostic = "stale after reserve"
    source = (src / (name + ".cpp")).read_text()
    require(source.count(original) == 1, f"ambiguous mutation target {name}")
    altered = temp / "control.cpp"
    altered.write_text(source.replace(original, mutation))
    mutant = compile_one(altered)
    mutant_link = objects + [mutant] if lab == "attention" else [mutant, objects[1], variants["collectif"]]
    result = launch("mutation", mutant_link)
    require(result.returncode == 1 and result.stderr.strip() == f"FAIL {diagnostic}",
            f"undetected or unexpected {name} mutation")
    print(f"PASS  rejected mutation in {name}.cpp | {diagnostic}")
    if lab == "attention":
        # Both algorithms share score(). Force the compensated path back to a
        # naive sum and require the analytic case to fail on each link.
        source = (src / "attention.cpp").read_text()
        key = "return (acc + residual) /"
        require(source.count(key) == 1, "ambiguous compensation mutation")
        altered.write_text(source.replace(key, "(void)residual; return acc /"))
        shared_bug = compile_one(altered)
        for variant in alternatives:
            result = launch("naive-" + variant, [shared_bug, objects[1], variants[variant]])
            require(result.returncode == 1 and result.stderr.strip() == "FAIL compensated score",
                    "shared score error not detected in " + variant)
        print("PASS  rejected mutation in attention.cpp | compensated score | both links")


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--sanitizers", action="store_true", help="also run AddressSanitizer and fatal UBSan")
    p.add_argument("--details", action="store_true", help="print deterministic rows returned by both binaries")
    args = p.parse_args()
    cxx = shutil.which(os.environ.get("CXX", "c++"))
    if not cxx:
        raise SystemExit("FAIL C++23 compiler missing, set CXX")
    print(subprocess.check_output([cxx, "--version"], text=True).splitlines()[0], flush=True)
    profiles = {"debug": ["-O0"], "release": ["-O2", "-DNDEBUG"]}
    if args.sanitizers:
        profiles["asan-ubsan"] = ["-O1", "-g", "-fsanitize=address,undefined",
                                 "-fno-sanitize-recover=all", "-fno-omit-frame-pointer"]
    timings()
    with tempfile.TemporaryDirectory(prefix="sillage-lab-") as tmp:
        for lab in LABS:
            for profile, flags in profiles.items():
                check_lab(cxx, Path(tmp), lab, profile, flags, args.details)
    print("PASS  host only | 20480 restart masks/caps with and without input | 18 choices per policy | "
          "2686 attention checks per variant | 3 mutations rejected")


if __name__ == "__main__":
    main()
