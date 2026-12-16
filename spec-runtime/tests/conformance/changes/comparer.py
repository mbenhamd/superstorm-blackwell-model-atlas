#!/usr/bin/env python3
"""Compare two pinned PyTorch merge helpers and two C++23 CPU reductions.

Optional independent run. Use -IB with a trusted Python that has PyTorch.
Only two source blobs with the exact reviewed SHA-256 are eligible. No GPU,
network fetch, repository checkout, server package startup or model download.
"""
from __future__ import annotations

import argparse
import ast
import hashlib
import math
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from typing import Optional

import torch

SRC = Path(__file__).resolve().parent / "attention"
VLLM = ("4cc0dd4cb95e7cbe783e2532778520cfda95b914",
        "vllm/v1/attention/ops/merge_attn_states.py",
        "707091471dc94f33944a701075e91e0cd0023149a51f069462cf9ef1e999722b",
        "_merge_attn_states_torch", 9, 68)
SGLANG = ("168f85b3a1d85935da845cef2dd7fdd777329db1",
          "python/sglang/kernels/aot/tests/test_merge_state_v2.py",
          "3ddd2878317f6a011520269d4dc495e951080b7d9902c298fa366801413b13b5",
          "merge_state_torch", 12, 44)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read_function(directory, record):
    rev, rel, digest, symbol, first, last = record
    source = subprocess.check_output(["git", "--no-replace-objects", "-C", str(directory),
                                      "cat-file", "blob", f"{rev}:{rel}"],
                                     env={**os.environ, "GIT_NO_LAZY_FETCH": "1"}, timeout=30)
    require(hashlib.sha256(source).hexdigest() == digest, f"unreviewed {rel}")
    matches = [f for f in ast.parse(source, rel).body if isinstance(f, ast.FunctionDef) and f.name == symbol]
    require(len(matches) == 1 and (matches[0].lineno, matches[0].end_lineno) == (first, last)
            and not matches[0].decorator_list, f"unexpected definition {symbol}")
    ns = {"torch": torch, "Optional": Optional}
    # Reviewed functions only. The files' module bodies and imports are not run.
    exec(compile(ast.Module(body=matches, type_ignores=[]), rel, "exec", dont_inherit=True, optimize=0), ns)
    return ns[symbol]


def run_cpp(tmp, records):
    cxx = shutil.which(os.environ.get("CXX", "c++"))
    require(cxx, "C++23 compiler missing")
    data = [str(len(records))]
    for masses, values, cut in records:
        flat = [v for row in values for v in row]
        row = [len(masses), cut, len(values[0]), *map(math.log, masses), *flat]
        data.append(" ".join(map(str, row)))
    for variant in ("dense", "divided"):
        exe = tmp / variant
        subprocess.run([cxx, "-std=c++23", "-O2", "-DNDEBUG", str(SRC / "corpus.cpp"),
                        str(SRC / "attention.cpp"), str(SRC / (variant + ".cpp")), "-o", str(exe)], check=True)
        out = subprocess.run([str(exe)], input="\n".join(data) + "\n", text=True,
                             capture_output=True, check=True, timeout=60)
        rows = [list(map(float, s.split())) for s in out.stdout.splitlines()]
        require(len(records) == len(rows) and not out.stderr, "missing C++ row")
        yield variant, rows


def average(weights, rows):
    # Direct integer oracle. The exponentials of log(weights) are the weights.
    return [sum(x * w for x, w in zip(col, weights, strict=True)) / sum(weights)
            for col in zip(*rows, strict=True)]


def error(result, reference):
    diffs = [abs(x - y) for x, y in zip(result, reference, strict=True)]
    require(diffs and all(map(math.isfinite, diffs)), "non-finite output")
    return max(diffs)


def cases():
    yield 1, 1, 1, [([1, 1, 6], [[2], [6], [12]], 2)]
    for t, h, width in ((1, 1, 1), (2, 2, 4), (2, 3, 7), (3, 2, 8)):
        for cut in (1, 2, 3):
            for seed in range(8):
                rows = []
                for i in range(t * h):
                    masses = [1 + (seed * 7 + i * 5 + j * 3) % 17 for j in range(4)]
                    values = [[(seed * 5 + j * 11 + i * 7 + d * 3) % 49 - 24 for d in range(width)]
                              for j in range(4)]
                    rows.append((masses, values, cut))
                yield t, h, width, rows


def pytorch(vfunc, sfunc, t, h, width, rows):
    def part(prefix):
        values, logs = [], []
        for masses, vec, cut in rows:
            region = slice(None, cut) if prefix else slice(cut, None)
            values.append(average(masses[region], vec[region]))
            logs.append(math.log(sum(masses[region])))
        return (torch.tensor(values, dtype=torch.float32).reshape(t, h, width),
                torch.tensor(logs, dtype=torch.float32).reshape(t, h))

    left, a = part(True)
    right, b = part(False)
    vo = torch.empty_like(left)
    vlse = torch.empty_like(a.T.contiguous())
    # vLLM LSE is [heads, tokens]. SGLang test helper takes [tokens, heads].
    vfunc(vo, left, a.T.contiguous(), right, b.T.contiguous(), vlse)
    so, slse = sfunc(left, a.clone(), right, b.clone())
    wanted = [math.log(sum(w)) for w, _, _ in rows]
    for logs in (vlse.T, slse):
        require(error(logs.flatten().tolist(), wanted) < 1e-5, "LSE differs")
    for result in (vo, so):
        require(tuple(result.shape) == (t, h, width), "output dimensions")
    return vo.reshape(t * h, width).tolist(), so.reshape(t * h, width).tolist()


def wrong_axis(vfunc, sfunc):
    # Deliberately break OUR adapter. Both axes have length 2, so the shape survives.
    a = torch.tensor([[1., 1.], [9., 1.]]).log()
    b = torch.tensor([[1., 9.], [1., 1.]]).log()
    left = torch.zeros(2, 2, 1)
    right = torch.full_like(left, 10.0)
    good, bad = torch.empty_like(left), torch.empty_like(left)
    vfunc(good, left, a.T.contiguous(), right, b.T.contiguous())
    vfunc(bad, left, a, right, b)
    ref, _ = sfunc(left, a, right, b)
    require(torch.allclose(good, ref) and
            abs(good[0, 1, 0].item() - 9) < 1e-5 and abs(bad[0, 1, 0].item() - 1) < 1e-5,
            "square-axis negative control")
    print("NEGATIVE  wrong test adapter at token=0 head=1  expected=9  observed=1")


def wrong_log_base(vfunc, sfunc):
    # A normalized prefix of weight 1 has value 0. Weight 4 has value 10.
    # The same adapter mistake is applied to both natural-log consumers.
    left = torch.zeros(1, 1, 1)
    right = torch.full_like(left, 10.0)
    zero = torch.zeros(1, 1)
    log2_mass = torch.tensor([[2.0]])
    for convert in (False, True):
        mass = log2_mass * math.log(2) if convert else log2_mass
        output = torch.empty_like(left)
        vfunc(output, left, zero, right, mass)
        ref, _ = sfunc(left, zero.clone(), right, mass.clone())
        expected = 8.0 if convert else 10 / (1 + math.exp(-2))
        require(torch.allclose(output, ref) and abs(output.item() - expected) < 1e-5,
                "log-base control")
        if not convert:
            require(abs(output.item() - 8) > 0.8, "wrong base unnoticed")
            print(f"NEGATIVE  log2 passed as ln  expected=8  observed={output.item():.6f}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("vllm", type=Path)
    parser.add_argument("sglang", type=Path)
    args = parser.parse_args()
    torch.set_num_threads(1)
    torch.set_default_device("cpu")
    print(f"Host only | torch={torch.__version__} | one thread | FP32 merge vs FP64 C++")
    vfunc = read_function(args.vllm, VLLM)
    sfunc = read_function(args.sglang, SGLANG)
    records, vo, so = [], [], []
    batches = 0
    for t, h, w, rows in cases():
        v, s = pytorch(vfunc, sfunc, t, h, w, rows)
        records.extend(rows)
        vo.extend(v)
        so.extend(s)
        batches += 1
    require(batches == 97 and len(records) == 409, "case inventory")
    print(f"Inputs | batches={batches} | query-head pairs={len(records)}")
    expected = [average(m, x) for m, x, _ in records]
    with tempfile.TemporaryDirectory(prefix="sillage-compare-") as tmp:
        for label, rows, tolerance in (("vLLM CPU helper", vo, 1e-5),
                                        ("SGLang test helper", so, 1e-5),
                                        *((name, out, 2e-11) for name, out in run_cpp(Path(tmp), records))):
            worst = max(error(got, want) for got, want in zip(rows, expected, strict=True))
            require(worst <= tolerance, label + " differs")
            print(f"PASS  {label}  example={rows[0][0]:.7g}  max_abs={worst:.7g}  limit={tolerance:.1g}")
    wrong_axis(vfunc, sfunc)
    wrong_log_base(vfunc, sfunc)
    print("PASS  isolated formula helpers, no upstream server, model or GPU")


if __name__ == "__main__":
    main()
