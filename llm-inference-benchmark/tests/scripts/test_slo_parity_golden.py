"""Le témoin C_max est reproductible et le contrôle de parité détecte toute dérive."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
GENERATOR = REPO_ROOT / "scripts" / "generate_slo_parity_golden.py"
CHECKER = REPO_ROOT / "scripts" / "parity_check.py"
GOLDEN = REPO_ROOT / "apps" / "web" / "tests" / "fixtures" / "slo-parity-golden.json"


def run(*args: str, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, *args],
        check=check,
        capture_output=True,
        text=True,
        cwd=REPO_ROOT,
    )


def test_generator_reproduces_the_committed_golden(tmp_path: Path) -> None:
    out = tmp_path / "golden.json"
    result = run(str(GENERATOR), "--out", str(out))
    assert result.returncode == 0
    assert out.read_text(encoding="utf-8") == GOLDEN.read_text(encoding="utf-8")


def test_parity_check_accepts_the_committed_golden() -> None:
    result = run(str(CHECKER), "--golden", str(GOLDEN))
    assert result.returncode == 0
    assert "parity OK" in result.stdout


def test_parity_check_refuses_a_tampered_golden(tmp_path: Path) -> None:
    tampered = tmp_path / "golden.json"
    tampered.write_text(
        GOLDEN.read_text(encoding="utf-8").replace('"cmax": 4', '"cmax": 3', 1), encoding="utf-8"
    )
    result = run(str(CHECKER), "--golden", str(tampered), check=False)
    assert result.returncode == 1
    assert "golden drift" in result.stderr
