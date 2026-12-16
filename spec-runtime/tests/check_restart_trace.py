#!/usr/bin/env python3
"""Local diagnostic for complete first-pass observations. Does not issue inference."""
from __future__ import annotations

import argparse
from collections import Counter
from itertools import product
import json
from pathlib import Path


FIELDS = set("arm request attempt revision execution_revision plan T H K C G L P forward extra".split())
BINS = ("skipped", "plan_gap", "lost", "uncaptured", "capped", "new")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def object_once(items):
    result = {}
    for key, value in items:
        require(key not in result, "duplicate JSON key")
        result[key] = value
    return result


def attribute(row):
    require(type(row) is dict and set(row) == FIELDS, "expected one complete observation")
    for field in ("arm", "request", "attempt", "revision", "execution_revision"):
        require(type(row[field]) is str and row[field].strip(), "missing identity " + field)
    require(row["revision"] == row["execution_revision"], "mixed revisions")
    for field in ("T", "H", "K", "C", "G", "L", "P", "forward", "extra"):
        if field == "L" and row[field] is None:
            continue
        require(type(row[field]) is int and row[field] >= 0, "missing or invalid count " + field)
    t, h, k, captured, global_depth, local, p = (row[f] for f in "THKCGLP")
    b = min(h, k)
    require(p <= global_depth <= captured <= b <= h <= t and k <= t, "unordered boundaries")
    require(local is None or local <= global_depth, "impossible local restore")
    require(row["plan"] in ("local", "host", "peer", "cold"), "unknown plan")
    if row["plan"] == "local":
        require(local is not None and p <= local, "local plan lacks evidence")
    require((p == 0) == (row["plan"] == "cold"), "cold execution must be explicit")
    require(row["forward"] == t - p, "independent first-forward count disagrees")
    edges = [0, p, global_depth, captured, b, h, t]
    return dict(zip(BINS, (v-u for u, v in zip(edges, edges[1:])), strict=True))


def reconcile(rows):
    seen, materialized = set(), set()
    sums = {}
    for row in rows:
        classified = attribute(row)
        key = (row["arm"], row["request"])
        require(row["attempt"] not in seen and key not in materialized,
                "duplicate attempt or multiple first materializations")
        seen.add(row["attempt"])
        materialized.add(key)
        total = sums.setdefault(row["arm"], Counter())
        total.update(classified)
        total.update({k: row[k] for k in ("T", "H", "forward", "extra")})
        total["requests"] += 1
        if row["L"] is not None:
            total["local_observations"] += 1
            total["local_shortfall"] += row["G"] - row["L"]
    require(sums, "empty input")
    for total in sums.values():
        require(sum(total[k] for k in BINS) == total["T"], "partition mismatch")
        total["replayed"] = total["H"] - total["skipped"]
        require(total["forward"] == total["replayed"] + total["new"], "first pass mismatch")
    return sums


def rows_from(path):
    with path.open(encoding="utf-8") as stream:
        for i, line in enumerate(stream, 1):
            try:
                yield json.loads(line, object_pairs_hook=object_once)
            except ValueError as exc:
                raise ValueError(f"line {i} has invalid JSON or a duplicate key") from exc


def test():
    # Pure count identity from the supplied engineering note. No timing assumptions.
    sample = dict(arm="control", request="r", attempt="a", revision="v", execution_revision="v",
                  plan="local", T=60000, H=56000, K=59999, C=56000, G=40000, L=40000, P=40000,
                  forward=20000, extra=0)
    require(list(attribute(sample).values()) == [40000, 0, 16000, 0, 0, 4000], "60k known loss")
    alternative = dict(sample, C=40000)
    require(attribute(alternative)["uncaptured"] == 16000, "same H/P, different cause")
    remote = dict(sample, G=56000, L=40000, P=56000, forward=4000, plan="peer", extra=3)
    result = reconcile([remote])["control"]
    require(result["local_shortfall"] == 16000 and result["replayed"] == 0 and result["extra"] == 3,
            "a remote choice may exceed the local boundary without replay")
    require(attribute(dict(remote, L=None)) == attribute(remote), "optional local evidence")
    broken = [dict(sample, **change) for change in (
        {"T": 50000}, {"C": 1}, {"G": 39999}, {"K": 55999}, {"L": 40001},
        {"L": None}, {"L": 39999}, {"P": True}, {"extra": -1}, {"forward": 19999},
        {"H": None}, {"H": 56000.0}, {"plan": "cold"}, {"execution_revision": "new"},
        {"attempt": ""}, {"P": 0, "forward": 60000}, {"rank": 0})]
    bad_batches = [[r] for r in broken] + [[], [sample, dict(sample, request="another")],
                                           [sample, dict(sample, attempt="new")]]
    for batch in bad_batches:
        try:
            reconcile(batch)
        except ValueError:
            continue
        raise AssertionError("invalid input accepted")
    # Independent position-by-position attribution for all ordered depth tuples up to 6.
    count = 0
    for t, h, k, c, g, p in product(range(7), repeat=6):
        if not (p <= g <= c <= min(h, k) <= h <= t and k <= t):
            continue
        row = dict(sample, plan="local" if p else "cold", T=t, H=h, K=k, C=c, G=g, L=p,
                   P=p, forward=t-p)
        counted = Counter()
        for i in range(t):
            bucket = ("new" if i >= h else "capped" if i >= k else "uncaptured" if i >= c
                      else "lost" if i >= g else "plan_gap" if i >= p else "skipped")
            counted[bucket] += 1
        require(all(counted[key] == value for key, value in attribute(row).items()), "bad partition")
        count += 1
    print(f"PASS  {count} ordered first-pass tuples, {len(bad_batches)} refusals, remote and cold controls")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jsonl", type=Path, help="first materializations for one study block")
    args = parser.parse_args()
    if args.jsonl:
        print(json.dumps(reconcile(rows_from(args.jsonl)), ensure_ascii=False, sort_keys=True))
    else:
        test()
