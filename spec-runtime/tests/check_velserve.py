"""Finite arithmetic for the VelServe reading. No scheduler or device is run."""

from fractions import Fraction
from itertools import pairwise
from math import ceil, isclose
from statistics import quantiles


def check(ok, label):
    if not ok:
        raise ValueError(label)


def first_crossing(samples, target):
    """Only interpolate a bracket. Later recoveries do not move the first crossing."""
    for (x0, y0), (x1, y1) in pairwise(samples):
        if y0 >= target > y1:
            return x0 + (x1 - x0) * (y0 - target) / (y0 - y1)
    return None


def check_capacity():
    # Table H.1, Mixed. Table D.1 gives the rounded crossing.
    points = [
        (0.6, 99.3),
        (0.8, 98.4),
        (1.0, 99.6),
        (1.2, 97.5),
        (1.4, 96.4),
        (1.6, 87.3),
    ]
    crossing = first_crossing(points, 90)
    check(round(crossing, 2) == 1.54, "Qwen crossing")
    check(first_crossing(points[:-1], 90) is None, "No extrapolation")
    check(first_crossing(points + [(1.8, 95)], 90) == crossing, "Recovery fixture")
    # Table K.1. Percentages, subject to rounding in the source.
    check(isclose(35.1 - 15.6, 19.5) and isclose(35.1 / 15.6, 2.25), "Main split")
    check(isclose(44.7 - 14.7, 30) and isclose(71.7 - 75.3, -3.6), "Gate pair")
    first, streaming, joint = 75.1, 45.3, 35.1
    misses = first - joint, streaming - joint, 100 - first - streaming + joint
    check(tuple(round(x, 1) for x in misses) == (40, 10.2, 14.7), "Split misses")
    check(isclose(90 - first, 14.9), "TTFT improvement still required")
    print(f"Qwen p99 crossing {crossing:.4f} requests/s. Split gain 19.5 points.")


def check_calibration():
    # Eq. 2 with beta = 1/2, alpha = 0.99, k = 0.
    for tokens, expected in [(300, 180_000), (512, 307_200)]:
        eta = Fraction(1, 200 * tokens)
        check(ceil(3 / eta) == expected, "Starting floor")
        check((200_000 * eta >= 3) == (tokens == 300), "Residual window")
        print(
            f"{tokens} tokens: {float(eta) * 1e6:.2f} overruns per million, "
            f"{expected:,} observations before the floor can lift."
        )

    # Synthetic pricing in ms. The acceptance check includes delivery and margin.
    def cost(prompt_tokens):
        return 10 + 0.75 * 16 + 0.25 * prompt_tokens + 48 + 5

    nominal = (150 - 5 - 48 - 10) / 0.25
    weighted = nominal - 16 * (0.75 / 0.25)
    plain = nominal - 16
    check(weighted == 300 and cost(weighted) <= 150 < cost(weighted + 1), "Boundary")
    check(plain == 332 and cost(plain) == 158, "Plain count fails")
    print("Synthetic prefill: 300 positions fit, 332 consume 158 ms.")


def check_percentile():
    # Section III-F counts a late-gap allowance using a floor rank. Hold the
    # number of slow joins fixed and change only their duration.
    gaps = 600 - 1
    lower, remainder = divmod(99 * (gaps - 1), 100)
    k = gaps - 1 - lower
    check((lower, remainder, k) == (592, 2, 6), "Floor rank")
    for stall, expected in [(182, 23.24), (8000, 179.6)]:
        values = [20] * (gaps - k) + [stall] * k
        linear = quantiles(values, n=100, method="inclusive")[98]
        check(values[lower] == 20 and isclose(linear, expected), "Linear p99")
        check((linear <= 150) == (stall == 182), "Verdict depends on magnitude")
        print(f"Six gaps of {stall} ms: floor p99 20 ms, linear p99 {linear:.2f} ms.")


if __name__ == "__main__":
    check_capacity()
    check_calibration()
    check_percentile()
