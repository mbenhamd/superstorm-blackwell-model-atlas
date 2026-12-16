#!/usr/bin/env python3
"""Independent finite checks. Print deterministic JSON on success, fail closed on mismatch."""

from fractions import Fraction
from itertools import permutations, product
import json
from math import comb, factorial


def require(ok, detail):
    if not ok:
        raise ValueError(detail)


def retirement(events, wait_for, expected):
    """One range. X closes new grants. Every other letter ends one prior use."""
    observed = set()
    early = 0
    witness = None
    gates = set(wait_for)
    require("X" in gates and gates <= set(events), (events, wait_for))
    for order in permutations(events):
        observed.add(order)
        pending = set(events) - {"X"}
        seen = set()
        for step, event in enumerate(order, 1):
            seen.add(event)
            if event != "X":
                pending.remove(event)
            if gates <= seen:
                require(pending == set(order[step:]), order)
                if pending:
                    early += 1
                    if witness is None:
                        witness = {
                            "order": "".join(order),
                            "release_after": step,
                            "outstanding": sorted(pending),
                        }
                break
        else:
            raise ValueError(("gate never fired", order))
    require(len(observed) == factorial(len(events)), events)
    # A release is premature precisely when the last event is outside the gates.
    require(early == (len(events) - len(gates)) * factorial(len(events) - 1), events)
    require(early == expected, (events, wait_for, early))
    return {"events": events, "wait_for": wait_for, "orders": len(observed),
            "early": early, "witness": witness}


def weights(total, width):
    """All ordered nonnegative vectors summing to total, including zero support."""
    if width == 1:
        yield (total,)
        return
    for head in range(total + 1):
        for tail in weights(total - head, width - 1):
            yield (head,) + tail


def conditional_law(target, proposal):
    """Compute unconditional output using rational conditional probabilities."""
    n = sum(target)
    require(len(target) == len(proposal) and n == sum(proposal) and n > 0,
            (target, proposal))
    p = tuple(Fraction(x, n) for x in target)
    q = tuple(Fraction(x, n) for x in proposal)
    accepted = tuple(b * min(1, a / b) if b else Fraction(0)
                     for a, b in zip(p, q, strict=True))
    reject = 1 - sum(accepted)
    residual = tuple(max(a - b, Fraction(0)) for a, b in zip(p, q, strict=True))
    normalizer = sum(residual)
    require(normalizer == reject and (reject == 0) == (p == q), (target, proposal))
    if reject:
        replacement = tuple(x / normalizer for x in residual)
        require(sum(replacement) == 1, (target, proposal))
        corrected = tuple(a + reject * b for a, b in zip(accepted, replacement, strict=True))
    else:
        corrected = accepted
    # Deliberate fault. Draw again from the entire target after rejecting.
    redraw = tuple(a + reject * b for a, b in zip(accepted, p, strict=True))
    require(corrected == p and sum(redraw) == 1, (target, proposal))
    return reject, corrected, redraw


def sampling():
    pairs = zero = biased = 0
    for width in range(1, 5):
        for total in range(1, 6):
            vectors = list(weights(total, width))
            require(len(set(vectors)) == len(vectors) == comb(total + width - 1, width - 1),
                    (total, width))
            for p, q in product(vectors, repeat=2):
                reject, corrected, redraw = conditional_law(p, q)
                pairs += 1
                zero += reject == 0
                biased += corrected != redraw
    require((pairs, zero, biased) == (5783, 205, 4527), (pairs, zero, biased))
    p, q = (1, 1), (2, 0)
    reject, corrected, redraw = conditional_law(p, q)
    require(reject == Fraction(1, 2) and redraw == (Fraction(3, 4), Fraction(1, 4)),
            "wrong negative witness")
    return {
        "vocabulary_inclusive": [1, 4],
        "common_total_inclusive": [1, 5],
        "ordered_pairs": pairs,
        "zero_rejection": zero,
        "correction_mismatches": 0,
        "target_redraw_mismatches": biased,
        "witness": {
            "target_counts": p,
            "proposal_counts": q,
            "reject_probability": str(reject),
            "corrected_law": list(map(str, corrected)),
            "target_redraw_law": list(map(str, redraw)),
        },
    }


def main():
    report = {
        "retirement": [
            retirement("XGDP", "XG", 12),
            retirement("XGDP", "XGDP", 0),
            retirement("XGDPH", "XGDP", 24),
            retirement("XGDPH", "XGDPH", 0),
        ],
        "sampling": sampling(),
    }
    print(json.dumps(report, sort_keys=True, separators=(",", ":")))


if __name__ == "__main__":
    main()
