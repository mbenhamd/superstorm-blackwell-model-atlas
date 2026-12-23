#!/usr/bin/env python3
"""Vérifie que le témoin de parité C_max correspond au moteur Python actuel.

Aucune base de données, aucun réseau : le contrôle recalcule le document attendu et compare
octet pour octet. Utilisé par `tests/scripts/test_slo_parity_golden.py` et par la CI.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from generate_slo_parity_golden import DEFAULT_OUT, build_document, render  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--golden", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args(argv)
    if not args.golden.exists():
        print(f"missing golden: {args.golden}", file=sys.stderr)
        return 1
    actual = args.golden.read_text(encoding="utf-8")
    expected = render(build_document())
    if actual != expected:
        print(f"golden drift: {args.golden}", file=sys.stderr)
        return 1
    print(f"parity OK: {args.golden}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
