#!/usr/bin/env python3
"""Finite analytical checks for adaptive speculative execution policies.

Offline, deterministic, zero external dependencies. Checks design laws and
counterexamples only; supplies no GPU performance or device qualification.
"""
import argparse
import csv
from fractions import Fraction
from itertools import product
import os
from pathlib import Path
import shlex
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def require(condition, detail):
    if not condition:
        raise ValueError(detail)


def check_non_unimodal_nfp():
    """Verify non-unimodal NFP/graph-bucket scheduling vs greedy early stopping."""
    regimes = {
        "normal_decay": [
            Fraction(85, 100), Fraction(80, 100), Fraction(75, 100),
            Fraction(60, 100), Fraction(45, 100), Fraction(30, 100),
            Fraction(20, 100),
        ],
        "adsd_collapse": [
            Fraction(20, 100), Fraction(15, 100), Fraction(10, 100),
            Fraction(10, 100), Fraction(10, 100), Fraction(10, 100),
            Fraction(10, 100),
        ],
    }

    def bucket_for(vrows):
        for b in (16, 32, 64, 128):
            if vrows <= b:
                return b
        raise ValueError(f"unsupported row count {vrows}")

    verify_cost = {16: Fraction(10), 32: Fraction(11), 64: Fraction(16), 128: Fraction(23)}

    def draft_cost(k):
        return Fraction(0) if k == 0 else Fraction(1) + Fraction(1, 5) * k

    computed = []
    for name, surv_steps in regimes.items():
        surv = Fraction(1)
        tau = Fraction(1)
        rows = []
        for k in range(8):
            if k > 0:
                surv *= surv_steps[k - 1]
                tau += surv
            vrows = 16 * (k + 1)
            bkt = bucket_for(vrows)
            dc = draft_cost(k)
            vc = verify_cost[bkt]
            step = dc + vc
            tps = tau / step
            waste = Fraction(k + 1 - tau, k + 1)
            rows.append((k, vrows, bkt, tau, dc, vc, step, tps, waste))
        greedy_k = 0
        for i in range(1, len(rows)):
            if rows[i][7] > rows[i - 1][7]:
                greedy_k = i
            else:
                break
        opt_k = max(range(len(rows)), key=lambda i: rows[i][7])
        max_tau_k = max(range(len(rows)), key=lambda i: rows[i][3])
        if name == "normal_decay":
            require(greedy_k == 1 and opt_k == 3 and max_tau_k == 7,
                    (greedy_k, opt_k, max_tau_k))
            # Complete-step payoff rule: tau_3/tau_1 > step_3/step_1, while tau_7/tau_3 < step_7/step_3.
            require(rows[3][3] / rows[1][3] > rows[3][6] / rows[1][6], "bucket-fill gain")
            require(rows[7][3] / rows[3][3] < rows[7][6] / rows[3][6], "vanity tau regression")
        else:
            require(greedy_k == 0 and opt_k == 0 and max_tau_k == 7,
                    (greedy_k, opt_k, max_tau_k))
            require(all(rows[k][7] < rows[0][7] for k in range(1, 8)), "K=0 dominates collapse")
        require(all(rows[k][3] > rows[k - 1][3] for k in range(1, 8)), "tau strictly increases")
        for r in rows:
            k, vrows, bkt, tau, dc, vc, step, tps, waste = r
            tau_scaled = tau * 10**7
            require(tau_scaled.denominator == 1, f"non-exact 1e7 tau {tau}")
            tau_int = tau_scaled.numerator
            tau_str = f"{tau_int // 10**7}.{tau_int % 10**7:07d}"
            computed.append([
                name, str(k), str(vrows), str(bkt),
                tau_str, f"{float(dc):.2f}", f"{float(vc):.2f}",
                f"{float(step):.2f}", f"{float(tps):.6f}", f"{float(waste):.6f}",
                str(int(k == greedy_k)), str(int(k == opt_k)), str(int(k == max_tau_k)),
            ])

    path = ROOT / "bench/evidence/speculation-tradeoffs.csv"
    with path.open(encoding="utf-8", newline="") as stream:
        header, *actual = list(csv.reader(stream, strict=True))
    require(len(header) == 13 and actual == computed, f"mismatch in {path}")
    print("PASS  non-unimodal NFP bucket counterexample (16 rows, greedy K=1 < opt K=3, max-tau K=7 loses)")


def check_history_gate_exactness():
    """Verify F_{t-1}-measurable gating preserves target law while token-conditioned filtering biases it."""
    # All 3-token distributions with denominator 4: 15 valid distributions -> 225 ordered pairs.
    dists = [
        (Fraction(a, 4), Fraction(b, 4), Fraction(c, 4))
        for a, b, c in product(range(5), repeat=3)
        if a + b + c == 4
    ]
    require(len(dists) == 15, len(dists))

    def exact_spec_step(p, q):
        acc = [min(pi, qi) for pi, qi in zip(p, q)]
        rem = [max(Fraction(0), pi - qi) for pi, qi in zip(p, q)]
        rej = sum(rem)
        if rej == 0:
            return tuple(acc)
        return tuple(acc[i] + rej * (rem[i] / rej) for i in range(3))

    # Any history-only gate chooses draft K_t in {0, 1} with probability g(h_{<t}) in [0, 1],
    # independent of the current sampled draft token. Check g in {0, 1/4, 1/2, 3/4, 1}.
    checked_history = 0
    for p, q in product(dists, repeat=2):
        spec = exact_spec_step(p, q)
        require(spec == p, (p, q, spec))
        for g in (Fraction(0), Fraction(1, 4), Fraction(1, 2), Fraction(3, 4), Fraction(1)):
            mixed = tuple((1 - g) * p[i] + g * spec[i] for i in range(3))
            require(mixed == p, (p, q, g, mixed))
            checked_history += 1

    # Contrast: drop token 1 whenever drafted (inspecting current sampled token) and redraw from target p.
    # For fair binary (1/2, 1/2, 0), dropping token 1 yields (3/4, 1/4, 0) instead of (1/2, 1/2, 0).
    checked_filtered = 0
    biased = 0
    for p, q in product(dists, repeat=2):
        if q[1] == 0:
            continue
        checked_filtered += 1
        rem = [max(Fraction(0), pi - qi) for pi, qi in zip(p, q)]
        rej_total = sum(rem)
        out = [Fraction(0), Fraction(0), Fraction(0)]
        for j in range(3):
            out[j] += q[1] * p[j]
        for i in (0, 2):
            if q[i] == 0:
                continue
            acc_mass = min(p[i], q[i])
            rej_mass = q[i] - acc_mass
            out[i] += acc_mass
            if rej_mass > 0:
                for j in range(3):
                    out[j] += rej_mass * (rem[j] / rej_total)
        require(sum(out) == 1, (p, q, out))
        if tuple(out) != p:
            biased += 1
        if p == (Fraction(1, 2), Fraction(1, 2), Fraction(0)) and q == p:
            require(tuple(out) == (Fraction(3, 4), Fraction(1, 4), Fraction(0)), out)
    require(checked_history == 1125 and checked_filtered == 150 and biased == 107,
            (checked_history, checked_filtered, biased))
    print(f"PASS  F_{{t-1}} history gate exact on {checked_history} pairs; "
          f"token-filtered control biased on {biased}/{checked_filtered} pairs")


def check_adsd_circuit_breaker():
    """Verify per-stream history-only circuit breaker isolates ADSD collapse without starving peers."""
    # Exact sliding window of last W=4 committed rounds, enter K=0 when mean alpha < 0.35,
    # probe-recover only after cooldown C=8 steps (hysteresis).
    window_size = 4
    trip_threshold = Fraction(35, 100)
    cooldown_steps = 8

    def simulate(stream_alphas):
        k_choices = []
        history = []
        cooldown = 0
        for realized_alpha in stream_alphas:
            # Decision for step t depends ONLY on committed history < t (F_{t-1}-measurable).
            if cooldown > 0:
                k = 0
                cooldown -= 1
            elif len(history) == window_size and sum(history) / window_size < trip_threshold:
                k = 0
                cooldown = cooldown_steps - 1
                history.clear()
            else:
                k = 3
            k_choices.append(k)
            if k > 0:
                history.append(realized_alpha)
                if len(history) > window_size:
                    history.pop(0)
        return k_choices

    # Adversarial tenant suffers acceptance collapse to 0.15; healthy peer stays at 0.80;
    # transient hard span (steps 0..3 at 0.15) recovers after cooldown when acceptance returns to 0.80.
    adv = simulate([Fraction(15, 100)] * 20)
    peer = simulate([Fraction(80, 100)] * 20)
    recovered = simulate([Fraction(15, 100)] * 12 + [Fraction(80, 100)] * 8)
    require(adv[:4] == [3, 3, 3, 3] and adv[4:12] == [0] * 8, adv)
    require(peer == [3] * 20, peer)
    require(recovered[4:12] == [0] * 8 and recovered[12:] == [3] * 8, recovered)
    # Wasted draft steps bounded: adversarial stream drafts only 8/20 steps vs 20/20 unfiltered.
    require(sum(1 for k in adv if k > 0) == 8 and sum(1 for k in peer if k > 0) == 20, (adv, peer))
    print("PASS  per-stream ADSD circuit breaker isolates collapse (8/20), keeps peer K=3, and recovers after cooldown")


def check_draft_kv_slot_ledger():
    """Verify exact draft-KV batch-slot cannibalization on Qwen3.8-27B (models/qwen3_5/contract.md)."""
    KiB, MiB, GiB = 1 << 10, 1 << 20, 1 << 30
    pool = 160 * GiB
    # Exact target bytes from models/qwen3_5/contract.md (BF16 full KV + compact FP32/BF16 linear state).
    target_kv_per_pos = 16 * 2 * 4 * 256 * 2
    target_rec_per_seq = 48 * (3 * 10240 * 2 + 48 * 128 * 128 * 4)
    require(target_kv_per_pos == 64 * KiB and target_rec_per_seq == 153944064, "Qwen3.8-27B target")

    drafters = {
        "target_only": (0, 0, 0),
        "zero_kv_lora": (1408 * MiB, 0, 0),              # 384 MiB adapter + 1024 MiB graph
        "single_layer_head": (1920 * MiB, 4 * KiB, 0),   # 896 MiB head + 1024 MiB graph + 1 KV layer
        "constant_mem": (1920 * MiB, 0, 32 * MiB),       # 896 MiB + 1024 MiB graph + 32 MiB window
        "full_kv_1b": (3584 * MiB, 32 * KiB, 0),         # 2560 MiB weights + 1024 MiB graph + 32 KiB/pos
    }

    expected_floor = {
        16384: {"target_only": 139, "zero_kv_lora": 138, "single_layer_head": 131, "constant_mem": 134, "full_kv_1b": 95},
        65536: {"target_only": 38, "zero_kv_lora": 38, "single_layer_head": 35, "constant_mem": 37, "full_kv_1b": 25},
        237000: {"target_only": 10, "zero_kv_lora": 10, "single_layer_head": 10, "constant_mem": 10, "full_kv_1b": 7},
    }
    for ctx, want in expected_floor.items():
        for name, (static_b, dkv_pos, dconst) in drafters.items():
            per_seq = target_rec_per_seq + ctx * (target_kv_per_pos + dkv_pos) + dconst
            slots = (pool - static_b) // per_seq
            require(slots == want[name], (ctx, name, slots, want[name]))
    # At 237k context, full-KV external drafter loses 3 of 10 integer slots (30.0% capacity loss).
    require(expected_floor[237000]["full_kv_1b"] == 7 and expected_floor[237000]["zero_kv_lora"] == 10, "237k slots")
    print("PASS  Qwen3.8-27B draft-KV slot ledger verified across 16k/64k/237k (full-KV loses 3/10 slots at 237k)")


def check_quantization_and_gpu_normalization():
    """Verify quantization speedup compression and dedicated-GPU throughput/GPU dilution."""
    # Quantization accelerates target verification from tv to tv/q (q > 1) while launch-bound draft td stays fixed.
    # Relative speedup S(tv) = tau * tv / (td + tv) is strictly increasing in tv -> shrinking tv lowers S!
    tau, td = Fraction(3), Fraction(2)
    s_bf16 = tau * Fraction(10) / (td + Fraction(10))
    s_quant = tau * Fraction(5) / (td + Fraction(5))
    require(s_bf16 == Fraction(5, 2) and s_quant == Fraction(15, 7) and s_quant < s_bf16, (s_bf16, s_quant))
    # Synthetic completed work counts in equal windows at a fixed quality floor.
    # An additional drafter counts even when it spends part of the window idle.
    def per_gpu_ratio(candidate_work, control_work, candidate_gpus, control_gpus):
        return Fraction(candidate_work * control_gpus, control_work * candidate_gpus)
    one = per_gpu_ratio(18, 10, 2, 1)
    four = per_gpu_ratio(13, 10, 5, 4)
    require(one == Fraction(9, 10) < 1 and four == Fraction(26, 25), (one, four))
    # Both finish the same 10 arrivals. A latency improvement cannot create work.
    same_arrivals = per_gpu_ratio(10, 10, 2, 1)
    require(same_arrivals == Fraction(1, 2) != one, same_arrivals)
    print("PASS  quantization sensitivity and useful work per allocated GPU (0.90x, 1.04x, 0.50x)")


def check_ragged_batch_offsets():
    """Verify per-row committed, materialized and pending offsets under heterogeneous accepted counts."""
    # Four concurrent rows with draft depth K=3, initial materialized=committed=100,
    # realized accepted draft counts = (0, 3, 1, 2) plus 1 target replacement/bonus token each.
    init_pos = [100, 100, 100, 100]
    accepted_drafts = [0, 3, 1, 2]
    # Initial forward verified [pending_tok(100), d0(101), d1(102), d2(103)] -> 4 positions.
    # If a drafts are accepted, materialized KV covers 100 + 1 + a positions (pending token + a drafts);
    # the sampled replacement/bonus token at position 101 + a is committed but still pending materialization.
    materialized_kv = [p + 1 + a for p, a in zip(init_pos, accepted_drafts)]
    committed_tokens = [p + 2 + a for p, a in zip(init_pos, accepted_drafts)]
    pending_next_pos = list(materialized_kv)

    # Naive batch-max advancement shifts all rows by max(accepted_drafts) -> corrupts 3 of 4 rows!
    max_a = max(accepted_drafts)
    naive_pos = [p + 1 + max_a for p in init_pos]
    corrupted = sum(1 for exact, bad in zip(pending_next_pos, naive_pos) if exact != bad)
    require(materialized_kv == [101, 104, 102, 103], materialized_kv)
    require(committed_tokens == [102, 105, 103, 104], committed_tokens)
    require(corrupted == 3, corrupted)
    print("PASS  ragged-batch acceptance offsets verified (3/4 rows corrupted by naive batch-max advance)")


def check_cpp_contracts(cxx, sanitizers, tsan):
    """Build and run the standalone C++23 speculation and refund host fixture."""
    source = ROOT / "tests/conformance/speculation_contracts.cpp"
    expected_lines = [
        "PASS  C++23 ragged-batch ownership, checked views, stale-parent refusal and KV isolation",
        "PASS  C++23 non-unimodal NFP selector (K=3 > greedy K=1 & max-tau K=7) and F_{t-1} ADSD breaker",
        "PASS  C++23 joint refund controls (swapped same-gen range, missing-rank and concurrent owner)",
    ]
    modes = [["-O3", "-DNDEBUG"]]
    if sanitizers:
        modes.append(["-O1", "-g", "-fno-omit-frame-pointer", "-fno-elide-constructors",
                      "-fsanitize=address,undefined", "-fno-sanitize-recover=all"])
    if tsan:
        modes.append(["-O1", "-g", "-fno-omit-frame-pointer", "-fsanitize=thread"])
    with tempfile.TemporaryDirectory(prefix="sr-spec-") as work:
        for idx, extra in enumerate(modes):
            exe = str(Path(work) / f"spec_contracts_{idx}")
            cmd = [cxx, "-std=c++23", "-Wall", "-Wextra", "-Wpedantic", "-Wconversion",
                   "-Werror", "-D_GLIBCXX_ASSERTIONS", *extra, str(source), "-o", exe]
            print(shlex.join(cmd), flush=True)
            subprocess.run(cmd, check=True)
            out = subprocess.check_output([exe], text=True).strip().splitlines()
            require(out == expected_lines, out)
            for line in out:
                print(line)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cxx", default=os.environ.get("CXX", "g++"))
    parser.add_argument("--sanitizers", action="store_true")
    parser.add_argument("--tsan", action="store_true")
    args = parser.parse_args()
    check_non_unimodal_nfp()
    check_history_gate_exactness()
    check_adsd_circuit_breaker()
    check_draft_kv_slot_ledger()
    check_quantization_and_gpu_normalization()
    check_ragged_batch_offsets()
    check_cpp_contracts(args.cxx, args.sanitizers, args.tsan)
    print("PASS  all adaptive speculation policy checks (design models and C++23 host fixture only; no device measurements)")


if __name__ == "__main__":
    main()
