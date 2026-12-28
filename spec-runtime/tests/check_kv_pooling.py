"""Finite examples for the B300 research notes. No serving engine or device."""

import argparse
import csv
import hashlib
import io
import math
from pathlib import Path
from statistics import median

# File identities for the optional, read-only recheck of the public summaries.
# The pinned repository and URLs are recorded in the atlas source registry.
FLEET = "3b56b7a159c97fb6be2fa6799772442c1bf927e8eb6f635929e503a939731dbb"
HOST = "d68ab55e4d34da8e641748b75ea1e31420c7834e9137286863d70cff6c471e7d"


def check(ok, label):
    if not ok:
        raise ValueError(label)


def check_placement():
    # Physical capacity after fixed costs, in GiB. Leased idle pages cannot be reclaimed.
    def headroom(leased):
        idle = 6
        return 32 - (11 + 12 + 3 + idle) + (idle - leased)

    check(headroom(2) < 5 <= headroom(0), "retirement changes admission")
    # Keep-mode sufficient miss certificate, equation 2. Passing does not guarantee a hit.
    check(142 * 2100 <= 300000 < 143 * 2100, "return plus earlier contexts")
    # Atrium, sections 6.2 and 6.5, Table 12. Hit rates in basis points.
    actual, oracle = 9518, 9578
    check(round(100 * actual / oracle, 2) == 99.37, "hit ratio")
    check(round((10000 - actual) / (10000 - oracle), 3) == 1.142, "miss work")
    check(round(100 * (77972 / 73173 - 1), 2) == 6.56, "near equal user speed")
    check(round(100 * (113.3 / 87.5 - 1), 1) == 29.5, "TTFT-constrained peaks")
    # UnifiedSparse, equation 3 and Figures 13–14.
    times = [(20, 5), (5, 20)]
    check(sum(r - local for local, r in times) == 0, "balanced totals")
    check(sum(max(0, r - local) for local, r in times) == 15, "exposed microseconds")
    check(round(100 * (1 - 13.6 / 23.6), 1) == 42.4, "concurrency lost")
    check(round(100 * (1.21 / 1.04 - 1), 1) == 16.3, "prefill interference")


def check_estimation():
    # RetroInferV2, equations 7–9. Two opposite keys have zero mean.
    def masses(key, query):
        coordinates = [k * q for k, q in zip(key, query, strict=True)]
        logit = sum(coordinates) / math.sqrt(len(key))
        diagonal = sum(x**2 for x in coordinates) / (2 * len(key))
        return 2 * math.cosh(logit), 2 * (1 + diagonal)

    exact, v2 = masses([1], [1])
    check(2 < v2 == 3 < exact, "scalar correction")
    # Values +1 and -1 sum to zero. The exact softmax favors +1.
    output = (math.exp(1) - math.exp(-1)) / exact
    check(math.isclose(output, math.tanh(1)) and output > 0.76, "value correlation")
    exact, v2 = masses([1, 1], [1, -1])
    check(exact == 2 < v2 == 3, "omitted off-diagonal cancellation")
    # Table 1, equal model weights. Whole hundredths of an accuracy point.
    ruler = [
        (7566, 7488, 7515),
        (6813, 6721, 6800),
        (7900, 7739, 7735),
        (8390, 8331, 8353),
    ]
    longbench = [
        (3838, 3837, 3837),
        (3624, 3587, 3622),
        (3311, 3277, 3306),
        (3974, 3922, 3958),
    ]
    for rows, expected in [(ruler, 31.8), (longbench, 80.6)]:
        full, first, second = map(sum, zip(*rows))
        check(
            round(100 * (second - first) / (full - first), 1) == expected,
            "mean gap closed",
        )
    check(round(100 * (1 - 20.75 / 51.15), 2) == 59.43, "common batch latency")


def rows_at(root, path, digest):
    data = (root / "reproduce" / "analysis" / path).read_bytes()
    check(hashlib.sha256(data).hexdigest() == digest, f"unexpected CSV bytes in {path}")
    return list(
        csv.DictReader(io.StringIO(data.decode("utf-8"), newline=""), strict=True)
    )


def cohort(rows, size, **filters):
    subset = [r for r in rows if all(r[k] == v for k, v in filters.items())]
    check(
        len(subset) == len({r["seed"] for r in subset}) == size, f"seeds for {filters}"
    )
    return subset


def middle(rows, column):
    return median(float(r[column]) for r in rows)


def check_summaries(root):
    host = rows_at(root, "hicache/hicache_per_run.csv", HOST)
    check(
        len(host) == 32 and all(float(r["completed_frac"]) == 1 for r in host),
        "host cohort",
    )
    medians, waits = {}, {}
    for tier in ("gpu_300k", "hicache_32gib"):
        for condition in ("NB", "B60", "B200", "CAP24"):
            group = cohort(host, 4, tier=tier, condition=condition)
            key = tier, condition
            medians[key] = middle(group, "med_lat_lower_s")
            waits[key] = middle(group, "gate_wait_gt1s_pct")
            print(
                tier,
                condition,
                "median / p95 (s)",
                round(medians[key], 3),
                round(middle(group, "p95_lat_lower_s"), 3),
                "high-hit runs",
                sum(r["high_hit_state"] == "True" for r in group),
            )
    gpu, dram = "gpu_300k", "hicache_32gib"
    check(
        round(medians[gpu, "B60"] / medians[dram, "B60"], 2) == 20.69,
        "60-session burst",
    )
    check(
        round(medians[dram, "B200"] / medians[dram, "CAP24"], 2) == 23.41,
        "add gate with host",
    )
    check(
        round(medians[gpu, "CAP24"] / medians[dram, "CAP24"], 2) == 1.16,
        "add host with gate",
    )
    check(
        round(waits[gpu, "CAP24"] / waits[dram, "CAP24"], 2) == 4.48, "wait share ratio"
    )

    fleet = rows_at(root, "fleet_cost/cohorts.csv", FLEET)
    times = {}
    counts = None
    for arm, expected in [("S4", 480), ("E4", 773), ("EC4", 0)]:
        group = cohort(fleet, 3, arm=arm)
        sizes = {r["seed"]: int(r["n"]) for r in group}
        if counts is None:
            counts = sizes
        check(sizes == counts and sum(sizes.values()) == 13642, "fleet cohort sizes")
        unfinished = sum(int(r["n"]) - int(r["finished"]) for r in group)
        check(unfinished == expected, "unfinished sessions")
        times[arm] = middle(group, "median_lower")
        check(times[arm] == middle(group, "median_upper"), "median bounds differ")
        shares = [
            round(100 * middle(group, f"fraction_completed_by_{s}s"), 1)
            for s in (300, 600, 1200)
        ]
        print(
            arm,
            "median (s)",
            round(times[arm], 2),
            "p95 bounds (s)",
            round(middle(group, "p95_lower"), 3),
            round(middle(group, "p95_upper"), 3),
            "completion (%)",
            shares,
            "unfinished",
            unfinished,
        )
    check(round(times["E4"] / times["EC4"], 2) == 6.35, "fleet median ratio")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--thrashing", type=Path, help="prefix-cache-thrashing checkout at 8c5f5c7"
    )
    args = parser.parse_args()
    check_placement()
    check_estimation()
    print("PASS  host examples and paper arithmetic")
    if args.thrashing:
        check_summaries(args.thrashing)
        print("PASS  published host and fleet summaries, no GPU replay")


if __name__ == "__main__":
    main()
