#!/usr/bin/env python3
"""Run the repository's offline checks from any directory."""
from argparse import ArgumentParser
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
BASE = (("tests/check_tree.py",), ("tests/check_configs.py",), ("tests/check_weights.py",))
QUICK = (("tests/check_serving.py",), ("tests/check_qualification.py",),
         ("tests/check_catalog.py",), ("tests/check_task_results.py",), ("tests/check_cache_policy.py",),
         ("tests/check_visual_profiles.py",), ("tests/check_visual_jobs.py",), ("tests/check_restart_trace.py",))
# The verifier repeats these contract checks against its reviewed inventory.
FULL = (("tests/check_extensions.py", "--abi"), ("tools/verify/check.py",))


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("suite", nargs="?", choices=("quick", "full"), default="full",
                        help="quick runs Python-only fixtures, full adds C++23, ABI and Lean checks")
    args = parser.parse_args()
    if sys.version_info < (3, 10):
        parser.error("Python 3.10+ required")
    for command in BASE + (QUICK if args.suite == "quick" else FULL):
        print("+", *command, flush=True)
        status = subprocess.run([sys.executable, "-B", *command], cwd=ROOT).returncode
        if status:
            return status if status > 0 else 128 - status
    print(f"PASS  {args.suite} offline checks. No device or deployment qualification.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
