#!/usr/bin/env python3
"""Tier-0/Tier-1 automated cleaner-code, ABI, thread-safety, unsigned-overflow and workflow safeguards.

Operationalizes verified CI and formal-checker safeguards for spec-runtime
without touching evidence/baseline.json. Pure Python 3.10+ standard library.
"""
from __future__ import annotations

import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]

DISALLOWED_LEAN = re.compile(
    r"\b(sorry|sorryAx|admit|axiom|unsafe|partial|native_decide|"
    r"set_option|run_tac|run_cmd|extern|implemented_by)\b"
)
FORBIDDEN_C_ABI_TOKENS = re.compile(
    r"(?:#\s*include\s*[<\"](?:cuda|hip|nccl|rccl|rocm|vector|string|memory|span|optional|functional|expected|iostream|map|set|unordered_map)"
    r"|\bstd::|\bnamespace\b|\bclass\s+\w+|\btry\b|\bcatch\b|\bthrow\b)"
)
FORBIDDEN_PY_DESER = re.compile(
    r"\b(?:pickle|cloudpickle|dill|marshal)\s*\.|\bimport\s+(?:pickle|cloudpickle|dill|marshal)\b"
    r"|\byaml\.load\s*\(|\beval\s*\("
)
FORBIDDEN_PY_EXEC = re.compile(r"\bexec\s*\(")
# Single reviewed locked AST-function extractor in tests/conformance/changes/comparer.py.
ALLOWED_AST_EXEC = {"tests/conformance/changes/comparer.py"}


def require(ok: bool, msg: str) -> None:
    if not ok:
        raise ValueError(msg)


def run(cmd: list[str], cwd: Path, env: dict[str, str] | None = None,
        expect_fail: bool = False) -> subprocess.CompletedProcess[str]:
    proc = subprocess.run(cmd, cwd=cwd, env=env, text=True, capture_output=True, timeout=120)
    if expect_fail:
        require(proc.returncode != 0, f"expected failure but succeeded: {cmd}")
        return proc
    require(proc.returncode == 0, f"command failed ({proc.returncode}): {cmd}\n{proc.stdout[-800:]}\n{proc.stderr[-1200:]}")
    return proc


def check_github_action_pins_text(text: str, label: str) -> int:
    count = 0
    for m in re.finditer(r"^\s*-?\s*uses:\s*([^\s#]+)", text, re.M):
        ref = m.group(1).strip().strip("'\"")
        if ref.startswith("./"):
            continue
        count += 1
        require(
            bool(re.search(r"@[0-9a-f]{40}$", ref)),
            f"{label}: unpinned GitHub Action reference {ref!r} (require 40-hex commit SHA)",
        )
    return count


def check_workflows() -> int:
    wf_dir = ROOT / ".github/workflows"
    total = 0
    for wf in sorted(wf_dir.glob("*.yml")):
        total += check_github_action_pins_text(wf.read_text(encoding="utf-8"), str(wf.relative_to(ROOT)))
    # Negative control: mutable @v4 tag must be refused.
    try:
        check_github_action_pins_text("steps:\n  - uses: actions/checkout@v4\n", "negative")
    except ValueError:
        pass
    else:
        raise AssertionError("mutable GitHub Action tag accepted")
    return total


def check_agent_skills() -> int:
    skills_root = ROOT / ".agents/skills"
    checked = 0
    for skill_dir in sorted(p for p in skills_root.iterdir() if p.is_dir()):
        skill_md = skill_dir / "SKILL.md"
        meta_yaml = skill_dir / "agents/openai.yaml"
        require(skill_md.is_file(), f"missing {skill_md.relative_to(ROOT)}")
        require(meta_yaml.is_file(), f"missing {meta_yaml.relative_to(ROOT)}")
        text = skill_md.read_text(encoding="utf-8")
        m_name = re.search(r"^name:\s*([A-Za-z0-9_-]+)\s*$", text, re.M)
        require(m_name is not None and m_name.group(1) == skill_dir.name,
                f"skill frontmatter name mismatch in {skill_md.relative_to(ROOT)}")
        require(bool(re.search(r"^description:\s*\S+", text, re.M)),
                f"missing description in {skill_md.relative_to(ROOT)}")
        checked += 1
    require(checked > 0, "no agent skills found")
    return checked


def check_c_abi_hermeticity(header: Path) -> None:
    text = header.read_text(encoding="utf-8")
    code = re.sub(r"/\*.*?\*/|//[^\n]*", " ", text, flags=re.S)
    bad = FORBIDDEN_C_ABI_TOKENS.search(code)
    require(bad is None, f"non-hermetic token in {header.relative_to(ROOT)}: {bad.group(0) if bad else ''}")
    # Negative controls: vendor header and C++ STL header must both be caught.
    for probe in ("#include <cuda_runtime.h>\n", "#include <vector>\n", "std::span<int> x;\n"):
        require(FORBIDDEN_C_ABI_TOKENS.search(probe) is not None, f"ABI scanner missed {probe!r}")


def check_lean_hygiene() -> int:
    lean_files = sorted((ROOT / "formal/SpecRuntime").rglob("*.lean")) + [
        ROOT / "tests/hybrid_formal/HybridRestore.lean",
    ]
    for path in lean_files:
        text = path.read_text(encoding="utf-8")
        code = re.sub(r"/-.*?-/|--[^\n]*", " ", text, flags=re.S)
        bad = DISALLOWED_LEAN.search(code)
        require(bad is None, f"disallowed Lean token in {path.relative_to(ROOT)}: {bad.group(0) if bad else ''}")
    # Negative controls.
    for bad_snippet in ("theorem t : True := by sorry", "theorem t : 1 = 1 := by native_decide"):
        require(DISALLOWED_LEAN.search(bad_snippet) is not None, "Lean scanner missed escape")
    return len(lean_files)


def check_python_no_unsafe_deser() -> int:
    py_files = sorted((ROOT / "tools").rglob("*.py")) + sorted((ROOT / "tests").rglob("*.py"))
    checked = 0
    for path in py_files:
        if path.resolve() == Path(__file__).resolve():
            continue
        rel = str(path.relative_to(ROOT))
        text = path.read_text(encoding="utf-8")
        code_lines = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))
        bad = FORBIDDEN_PY_DESER.search(code_lines)
        require(bad is None, f"unsafe deserialization/eval in {rel}: {bad.group(0) if bad else ''}")
        if rel not in ALLOWED_AST_EXEC:
            bad_exec = FORBIDDEN_PY_EXEC.search(code_lines)
            require(bad_exec is None, f"unexpected exec() in {rel}")
        checked += 1
    # Negative controls.
    require(FORBIDDEN_PY_DESER.search("pickle.loads(data)") is not None, "pickle scanner missed call")
    require(FORBIDDEN_PY_EXEC.search("exec(payload)") is not None, "exec scanner missed call")
    return checked


def check_strict_cpp_and_clang_safeguards() -> str:
    cc = os.environ.get("CC", "cc")
    cxx = os.environ.get("CXX", "c++")
    ver_out = run([cxx, "--version"], ROOT).stdout
    is_clang = "clang" in ver_out.lower()

    strict_warnings = [
        "-Wall", "-Wextra", "-Wpedantic", "-Wconversion", "-Wsign-conversion",
        "-Wshadow", "-Wundef", "-Wnull-dereference", "-Wformat=2",
        "-Wold-style-cast", "-Woverloaded-virtual", "-Werror",
    ]
    c_abi_header = ROOT / "tests/hybrid_formal/sr_abi_interop.h"
    check_c_abi_hermeticity(c_abi_header)

    with tempfile.TemporaryDirectory(prefix="sr-safeguards-") as tmp:
        d = Path(tmp)
        # 1) Strict C11 compile of sr_abi_interop.h
        c_probe = d / "c_abi.c"
        c_probe.write_text('#include "sr_abi_interop.h"\nint main(void) { return 0; }\n', encoding="utf-8")
        run([cc, "-std=c11", "-Wall", "-Wextra", "-Wpedantic", "-Wshadow", "-Wundef",
             "-Wconversion", "-Werror", "-I", str(c_abi_header.parent), "-fsyntax-only", str(c_probe)], d)

        # 2) Strict C++23 warning profile on hybrid_restore.cpp & retention.cpp
        bin_hyb = d / "hybrid_strict"
        run([cxx, "-std=c++23", *strict_warnings, "-O2", "-DNDEBUG",
             "-I", str(c_abi_header.parent),
             str(ROOT / "tests/hybrid_formal/hybrid_restore.cpp"), "-o", str(bin_hyb)], d)
        run([str(bin_hyb)], d)

        bin_ret = d / "retention_strict"
        run([cxx, "-std=c++23", *strict_warnings, "-O2", "-DNDEBUG",
             str(ROOT / "tests/conformance/changes/retention/retention.cpp"), "-o", str(bin_ret)], d)
        run([str(bin_ret)], d)

        # 3) Clang-only formal compiler safeguards:
        #    (a) -fsanitize=unsigned-integer-overflow (catches silent unsigned wrap!)
        #    (b) -Wthread-safety capability proof + unlocked-access negative control!
        clang_note = "gcc-profile"
        if is_clang:
            san_env = dict(os.environ)
            if sys.platform == "darwin":
                san_env["ASAN_OPTIONS"] = "detect_leaks=0"
            bin_uovf = d / "hybrid_uovf"
            run([cxx, "-std=c++23", *strict_warnings, "-O1", "-g",
                 "-fsanitize=address,undefined,unsigned-integer-overflow",
                 "-fno-sanitize-recover=all", "-fno-omit-frame-pointer",
                 "-I", str(c_abi_header.parent),
                 str(ROOT / "tests/hybrid_formal/hybrid_restore.cpp"), "-o", str(bin_uovf)], d)
            run([str(bin_uovf)], d, san_env)
            run([str(bin_uovf), "--matrix"], d, san_env)

            # Negative control: prove unsigned-integer-overflow sanitizer DOES catch an unchecked wrap.
            wrap_cpp = d / "wrap_probe.cpp"
            wrap_cpp.write_text(
                "#include <cstdint>\n#include <limits>\n"
                "volatile std::uint64_t a = std::numeric_limits<std::uint64_t>::max();\n"
                "int main() { std::uint64_t x = a + 1u; return x == 0 ? 0 : 1; }\n",
                encoding="utf-8",
            )
            bin_wrap = d / "wrap_probe"
            run([cxx, "-std=c++23", "-O1", "-g", "-fsanitize=unsigned-integer-overflow",
                 "-fno-sanitize-recover=all", str(wrap_cpp), "-o", str(bin_wrap)], d)
            run([str(bin_wrap)], d, expect_fail=True)

            # Clang Thread Safety Analysis positive + negative probe for single-owner state.
            ts_good = d / "ts_good.cpp"
            ts_bad = d / "ts_bad.cpp"
            ts_header = (
                '#define CAPABILITY(x) __attribute__((capability(x)))\n'
                '#define GUARDED_BY(x) __attribute__((guarded_by(x)))\n'
                '#define ACQUIRE(...) __attribute__((acquire_capability(__VA_ARGS__)))\n'
                '#define RELEASE(...) __attribute__((release_capability(__VA_ARGS__)))\n'
                'struct CAPABILITY("mutex") OwnerLock {\n'
                '    void lock() ACQUIRE() {}\n'
                '    void unlock() RELEASE() {}\n'
                '};\n'
                'struct SingleOwnerState {\n'
                '    OwnerLock mu;\n'
                '    int live_leases GUARDED_BY(mu) = 0;\n'
                '};\n'
            )
            ts_good.write_text(
                ts_header + "int main() { SingleOwnerState s; s.mu.lock(); s.live_leases += 1; s.mu.unlock(); return 0; }\n",
                encoding="utf-8",
            )
            ts_bad.write_text(
                ts_header + "int main() { SingleOwnerState s; s.live_leases += 1; return 0; }\n",
                encoding="utf-8",
            )
            run([cxx, "-std=c++23", "-Wthread-safety", "-Werror", "-fsyntax-only", str(ts_good)], d)
            run([cxx, "-std=c++23", "-Wthread-safety", "-Werror", "-fsyntax-only", str(ts_bad)], d, expect_fail=True)
            clang_note = "clang+unsigned-overflow+thread-safety"

    return clang_note


def main() -> None:
    wf_pins = check_workflows()
    skills = check_agent_skills()
    lean_n = check_lean_hygiene()
    py_n = check_python_no_unsafe_deser()
    cpp_mode = check_strict_cpp_and_clang_safeguards()
    print(
        f"PASS  code safeguards | workflows={wf_pins} pinned actions | skills={skills} valid | "
        f"lean={lean_n} clean | py={py_n} zero-pickle | cpp={cpp_mode} strict+ABI-hermetic"
    )


if __name__ == "__main__":
    main()
