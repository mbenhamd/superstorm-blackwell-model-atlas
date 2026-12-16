#!/usr/bin/env python3
"""Independent, synthetic controls for service qualification. No deployment decision."""
from __future__ import annotations

from dataclasses import dataclass, replace
from fractions import Fraction
from itertools import product

BASIS = 10_000
PHASES = ("normal", "transition", "degraded")


def require(ok, context):
    if not ok:
        raise ValueError(context)


@dataclass(frozen=True)
class Observation:
    scope: str
    phase: str
    healthy: bool
    rate: int | None  # Whole-service rate, in milli-requests per second.


def screen(scope, reference, growth, reserve, trials):
    """Match the Lean predicate on valid inputs and distinguish reasons for holding."""
    if (type(scope) is not str or not scope.strip() or scope.strip() != scope
            or any(type(n) is not int for n in (reference, growth, reserve))
            or reference <= 0 or growth < 0 or not 0 <= reserve < BASIS):
        return "invalid"
    rows = tuple(trials)
    if any(x.scope != scope or x.phase not in PHASES or type(x.healthy) is not bool
           or (x.rate is not None and (type(x.rate) is not int or x.rate < 0)) for x in rows):
        return "invalid"
    if not all(x.healthy for x in rows):
        return "unhealthy"
    demand = reference * (BASIS + growth)
    if any(x.rate is not None and demand > x.rate * (BASIS - reserve) for x in rows):
        return "insufficient"
    if {x.phase for x in rows} != set(PHASES) or any(x.rate is None for x in rows):
        return "incomplete"
    return "replay"


def compare(reference, candidate, alert_bp, ceiling, offered, outcomes):
    """Single paired point only. Quality and coverage precede the relative alert."""
    if (type(offered) is not int or offered <= 0 or len(outcomes) != 4
            or any(type(x) is not int or x < 0 for x in outcomes) or sum(outcomes) != offered):
        return "incomplete"
    if any(type(x) is not int or x < 0 for x in (reference, candidate, alert_bp, ceiling)):
        return "incomplete"
    if reference == 0:
        return "incomplete"
    # This fixture requires every offered case to complete correctly and on time.
    if outcomes[0] != offered or candidate > ceiling:
        return "hold"
    if candidate * BASIS > reference * (BASIS + alert_bp):
        return "investigate"
    return "screen-only"


def capacity_checks():
    def phases(n, t, d):
        return [Observation("service-a", p, True, l) for p, l in zip(PHASES, (n, t, d), strict=True)]

    good = phases(50_000, 42_000, 40_000)

    def verify(expected, trials, reference=25_000, growth=2800, reserve=2000):
        observed = screen("service-a", reference, growth, reserve, trials)
        require(observed == expected, (observed, expected, trials))

    verify("replay", good)
    verify("insufficient", phases(50_000, 35_000, 35_000))
    verify("insufficient", phases(50_000, 35_000, 40_000))
    verify("insufficient", good + [replace(good[1], rate=35_000)])
    verify("insufficient", phases(1001, 1001, 1001), 1001, 1, 0)
    verify("insufficient", good, reserve=2001)
    verify("unhealthy", good + [replace(good[0], healthy=False)])
    for index in range(3):
        verify("incomplete", good[:index] + good[index + 1:])
        verify("incomplete", good + [replace(good[index], rate=None)])
    verify("invalid", good + [replace(good[0], scope="other")])
    verify("invalid", good + [replace(good[2], rate=-1)])
    verify("invalid", good, reserve=10_000)
    verify("invalid", good, growth=-1)
    verify("invalid", good, reference=0)
    verify("invalid", good, reference=True)
    verify("unhealthy", good + [replace(good[1], healthy=False, rate=None)])
    verify("insufficient", phases(35_000, 42_000, None))
    verify("insufficient", phases(35_000, 42_000, 40_000)[:2])
    verify("insufficient", phases(50_000, 42_000, 39_999))
    for bad_scope in (None, 1, "", " ", " scope"):
        require(screen(bad_scope, 25_000, 2800, 2000, good) == "invalid", "invalid scope")
    # Independent Fraction oracle. Include products wider than 64 bits.
    count = 0
    for ref, g, r, rate in product((1, 1001, 25_000, 2**64), (0, 1, 2800, 10_001),
                                    (0, 1, 2000, 9999), (0, 1, 1001, 40_000, 2**65)):
        demand = ref * (1 + Fraction(g, BASIS))
        allowed = rate * (1 - Fraction(r, BASIS))
        verify("replay" if demand <= allowed else "insufficient", phases(rate, rate, rate), ref, g, r)
        count += 1
    return count


@dataclass(frozen=True)
class Receipt:
    attempt: str
    point: Observation
    live_before: frozenset[str]
    live_after: frozenset[str]
    path_class: str
    gateway_digest: str
    unit: str = "milli-requests/s"

    def trial_key(self):
        return self.point.scope, self.path_class, self.gateway_digest, self.attempt


def reconcile(planned, observed, full, lost, path_class, gateway_digest):
    """Match a frozen attempt-to-phase map and the observed live set on both sides."""
    if (path_class not in ("gateway", "direct") or type(gateway_digest) is not str
            or not gateway_digest.strip() or gateway_digest != gateway_digest.strip()
            or (path_class == "direct") != (gateway_digest == "none")):
        return False
    if (not planned or not full or type(lost) is not str or not lost.strip()
            or lost not in full or len(full) < 2):
        return False
    remaining = full - {lost}
    topology = {"normal": (full, full), "transition": (full, remaining),
                "degraded": (remaining, remaining)}
    seen = set()
    for row in observed:
        if (type(row.attempt) is not str or not row.attempt.strip()
                or row.attempt.strip() != row.attempt or row.attempt in seen):
            return False
        phase = planned.get(row.attempt)
        if ((row.path_class, row.gateway_digest) != (path_class, gateway_digest)
                or type(phase) is not str or phase not in topology
                or phase != row.point.phase or row.unit != "milli-requests/s"
                or topology[phase] != (row.live_before, row.live_after)):
            return False
        seen.add(row.attempt)
    return seen == planned.keys()


def screen_ledger(planned, observed, full, lost, path_class, gateway_digest, scope,
                  reference, growth, reserve):
    # Reconciliation and assessment must use exactly the same observations.
    rows = tuple(observed)
    if not reconcile(planned, rows, full, lost, path_class, gateway_digest):
        return "unreconciled"
    return screen(scope, reference, growth, reserve, (x.point for x in rows))


def trial_checks():
    full = frozenset({"a", "b", "c"})
    left = full - {"b"}
    planned = {"01": "normal", "02": "transition", "03": "degraded", "04": "transition"}
    def trial(key, before, after, rate):
        return Receipt(key, Observation("fleet", planned[key], True, rate),
                       before, after, "gateway", "g1")

    def assess(rows):
        return screen_ledger(planned, iter(rows), full, "b", "gateway", "g1",
                             "fleet", 25_000, 2800, 2000)

    trials = [trial("01", full, full, 50_000), trial("02", full, left, 42_000),
              trial("03", left, left, 40_000), trial("04", full, left, 35_000)]
    require(assess(trials) == "insufficient", "weak loss transition masked")
    passing = [*trials[:3], trial("04", full, left, 42_000)]
    require(assess(passing) == "replay", "eligible ledger")
    direct = replace(passing[-1], path_class="direct", gateway_digest="none")
    other = replace(passing[-1], gateway_digest="g2")
    for bad in (trials[:-1], passing + passing[2:3],
                passing[:3] + [replace(passing[-1], attempt=["04"])],
                passing[:3] + [replace(passing[-1], attempt=" 04")],
                passing[:3] + [replace(passing[-1], live_after=full)],
                passing[:3] + [replace(passing[-1], live_after=full - {"a"})],
                passing[:3] + [replace(passing[-1], unit="tokens/s")],
                passing[:3] + [direct], passing[:3] + [other]):
        require(assess(bad) == "unreconciled", "missing, duplicated or mislabeled trial")
    keys = {x.trial_key() for x in (passing[1], passing[-1], direct, other)}
    require(len(keys) == 4, "path or retry collision")


def baseline_screen(previous, frozen, candidate, alert_bp, ceiling, offered, outcomes,
                    engine_pass, console_pass):
    """Refuse promotion across disagreement, missing evidence or either relative alert."""
    verdicts = {compare(ref, candidate, alert_bp, ceiling, offered, outcomes)
                for ref in (previous, frozen)}
    if "hold" in verdicts or (engine_pass is False and console_pass is False):
        return "hold"
    if (type(engine_pass) is not bool or type(console_pass) is not bool
            or engine_pass != console_pass or "incomplete" in verdicts):
        return "inconclusive"
    return "investigate" if "investigate" in verdicts else "screen-only"


def comparison_checks():
    good = (1000, 0, 0, 0)
    for args, verdict in [
        ((800, 1040, 1000, 1200, 1000, good), "investigate"),
        ((800, 880, 1000, 1200, 1000, good), "screen-only"),
        ((800, 881, 1000, 1200, 1000, good), "investigate"),
        ((800, 1201, 1000, 1200, 1000, good), "hold"),
        ((800, 790, 1000, 1200, 1000, (999, 0, 1, 0)), "hold"),
        ((800, 790, 1000, 1200, 1000, (930, 30, 20, 20)), "hold"),
        ((800, 790, 1000, 1200, 1000, (930, 30, 20, 0)), "incomplete"),
        ((0, 790, 1000, 1200, 1000, good), "incomplete"),
    ]:
        require(compare(*args) == verdict, (args, verdict))
    # Every adjacent release clears a 2% alert. The frozen control catches the drift.
    scale = Fraction(203, 200)
    require(scale < Fraction(102, 100) and scale ** 5 > Fraction(107, 100), scale)
    # A version comparison has two anchors. The traffic reference in screen() is separate.
    for ref, reason in [(1061, "screen-only"), (1000, "investigate")]:
        require(compare(ref, 1077, 200, 1200, 1000, good) == reason, "cumulative drift")
    for old, frozen, engine, web, result in [
            (1061, 1000, True, True, "investigate"),
            (1061, 1061, True, Fraction(98, 100) >= Fraction(99, 100), "inconclusive"),
            (1061, 1061, False, False, "hold"),
            (1061, 1061, True, True, "screen-only"),
            (1061, None, False, False, "hold"),
            (1061, None, True, True, "inconclusive")]:
        require(baseline_screen(old, frozen, 1077, 200, 1200, 1000, good, engine, web) == result,
                "reference or policy mismatch")


if __name__ == "__main__":
    n = capacity_checks()
    trial_checks()
    comparison_checks()
    print(f"PASS  qualification examples, {n} exact rational comparisons and regression controls")
