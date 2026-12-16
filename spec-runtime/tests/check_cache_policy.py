#!/usr/bin/env python3
"""Serialized examples only. No gateway, concurrent owner, network or device."""
from dataclasses import dataclass, field, replace
from fractions import Fraction
from itertools import product
import unittest


@dataclass(frozen=True)
class Key:
    domain: str
    epoch: int
    # Short labels stand for complete, authenticated identities in this example.
    weights: str
    preprocessing: str
    context: str
    layout: str


@dataclass(frozen=True)
class Grant:
    key: Key
    expires: int
    read: bool
    publish: bool


def natural(value):
    return type(value) is int and value >= 0


def permitted(table, principal, key, now, action, *, opt_out=False, stored_until=None):
    """Call on each effect using server-resolved values. No client-supplied scope."""
    g = table.get(principal)
    if (not g or opt_out is not False or key != g.key or not natural(now)
            or not natural(g.expires) or not now < g.expires):
        return False
    if action == "read":
        return g.read is True and natural(stored_until) and now < stored_until
    return action == "publish" and g.publish is True


@dataclass(frozen=True)
class Parent:
    domain: str
    epoch: int
    expires: int
    derivation_allowed: bool
    parents: tuple[str, ...] = ()


def lineage_end(key, now, cap, roots, directory):
    """Expand immutable server-recorded dependencies. Missing or cyclic lineage fails."""
    if not natural(now) or not natural(cap) or now >= cap:
        return None
    visiting, done = set(), set()
    end = cap
    stack = [(root, False) for root in roots]
    while stack:
        entry, leave = stack.pop()
        if leave:
            visiting.remove(entry)
            done.add(entry)
        elif entry not in done:
            parent = directory.get(entry)
            if (entry in visiting or parent is None or parent.derivation_allowed is not True
                    or (parent.domain, parent.epoch) != (key.domain, key.epoch)
                    or not natural(parent.expires) or now >= parent.expires):
                return None
            end = min(end, parent.expires)
            visiting.add(entry)
            stack.append((entry, True))
            stack.extend((item, False) for item in parent.parents)
    return end


def publish_end(grants, caller, key, now, cap, dependencies, directory):
    if not natural(cap) or not permitted(grants, caller, key, now, "publish"):
        return None
    return lineage_end(key, now, min(cap, grants[caller].expires), dependencies, directory)


def attach(grants, caller, key, now, entry, directory):
    stored = directory.get(entry)
    return (stored is not None
            and permitted(grants, caller, key, now, "read", stored_until=stored.expires)
            and lineage_end(key, now, stored.expires, stored.parents, directory) is not None
            and (stored.domain, stored.epoch) == (key.domain, key.epoch))


@dataclass
class Page:
    generation: int
    obligations: set[str]
    open_for_readers: bool = True

    def complete(self, generation, lease):
        if generation == self.generation:
            self.obligations.discard(lease)

    def reusable(self):
        return not self.open_for_readers and not self.obligations


@dataclass
class Budget:
    """One scope, a 1-second tick, no future credit. Synthetic rates and caps."""
    tick: int = 0
    units: int = 12
    requests: int = 3
    active: set[str] = field(default_factory=set)
    consumed: set[str] = field(default_factory=set)

    def dispatch(self, attempt, now, deadline, cost, *, authorized=True, fits=True):
        if (not all(map(natural, (now, deadline, self.tick, cost, self.units, self.requests)))
                or now < self.tick or not 0 < cost <= 12 or self.requests > 3 or self.units > 12
                or not isinstance(attempt, str) or not attempt.strip()):
            raise ValueError("clock or unserviceable shape")
        if authorized is not True:
            return "denied"
        if attempt in self.consumed:
            return "already charged"
        if now >= deadline:
            return "expired"
        self.units = min(12, self.units + (now - self.tick) * 4)
        self.requests = min(3, self.requests + now - self.tick)
        self.tick = now
        if self.requests < 1 or self.units < cost:
            return "rate"
        if len(self.active) >= 2:
            return "active limit"
        if fits is not True:
            return "no capacity"
        # This is one serialized decision, before submission can escape.
        self.units -= cost
        self.requests -= 1
        self.active.add(attempt)
        self.consumed.add(attempt)
        return "charged"

    def retire(self, attempt, resolved):
        if resolved is True:
            self.active.discard(attempt)


def queue(now, deadline, depth, bound):
    if not all(map(natural, (now, deadline, depth, bound))):
        raise ValueError("invalid waiting envelope")
    if now >= deadline:
        return "expired"
    return "wait" if 0 <= depth < bound else "full"


def retry(exposed, safe_to_repeat, attempts_left, now, deadline):
    return (exposed is False and safe_to_repeat is True
            and all(map(natural, (attempts_left, now, deadline)))
            and attempts_left > 0 and now < deadline)


def rates(rows):
    """One row per logical request in the chosen cohort. None means a missing counter."""
    seen, hits, total, adopted, missing = set(), 0, 0, 0, 0
    for request, positions, reused in rows:
        if request in seen or type(positions) is not int or positions < 0:
            raise ValueError("duplicate or invalid length")
        seen.add(request)
        total += positions
        if reused is None:
            missing += 1
            continue
        if type(reused) is not int or not 0 <= reused <= positions:
            raise ValueError("invalid adoption")
        hits += int(reused > 0)
        adopted += reused
    return (len(seen) - missing, len(seen),
            Fraction(hits, len(seen)) if seen and not missing else None,
            Fraction(adopted, total) if total and not missing else None)


def offered_rates(offered, results):
    """Known workload sizes, one disposition and one first-use count per offered id."""
    if set(offered) != set(results):
        raise ValueError("unreconciled cohort")
    full, eligible, counts = [], [], {}
    for key, length in offered.items():
        state, adopted = results[key]
        if state not in {"eligible", "opted out", "refused", "ineligible", "unknown"}:
            raise ValueError("unclassified request")
        if state == "unknown":
            if adopted is not None:
                raise ValueError("unresolved observation")
        elif state != "eligible" and (type(adopted) is not int or adopted != 0):
            raise ValueError("a known non-adoption must be evidenced as zero")
        row = (key, length, adopted)
        counts[state] = counts.get(state, 0) + 1
        full.append(row)
        if state == "eligible":
            eligible.append(row)
    return rates(full), rates(eligible), counts


def group_ready(expected, plan, prepared):
    """Single decision for the group. A missing or divergent prepare blocks issue."""
    return bool(expected) and set(prepared) == set(expected) and all(
        item == plan for item in prepared.values())


class Examples(unittest.TestCase):
    def setUp(self):
        self.k = Key("A", 7, "W", "P", "media+history", "layout")

    def test_isolation_and_scope(self):
        auth = {"caller": Grant(self.k, 10, True, True)}
        for key in [replace(self.k, **{k: v}) for k, v in
                    dict(domain="B", epoch=8, weights="X", preprocessing="Q",
                         context="edited", layout="other").items()]:
            for op in ("read", "publish"):
                self.assertFalse(permitted(auth, "caller", key, 9, op, stored_until=12))
        self.assertFalse(permitted(auth, "absent", self.k, 9, "publish"))
        self.assertFalse(permitted(auth, "caller", self.k, 9, "unknown"))

    def test_grants_and_preferences(self):
        for r, p, opt in product([True, False], repeat=3):
            auth = {"caller": Grant(self.k, 10, r, p)}
            for action, expected in (("read", r), ("publish", p)):
                actual = permitted(auth, "caller", self.k, 9, action,
                                   opt_out=opt, stored_until=11)
                self.assertEqual(actual, expected and not opt)

    def test_recheck_at_effect(self):
        auth = {"caller": Grant(self.k, 10, True, True)}
        def allowed(t, op="read", ttl=15):
            return permitted(auth, "caller", self.k, t, op, stored_until=ttl)
        self.assertTrue(allowed(9))
        self.assertFalse(allowed(10))
        self.assertFalse(allowed(9, ttl=9))
        self.assertFalse(allowed(10, "publish"))
        del auth["caller"]
        self.assertFalse(allowed(9, "publish"))
        self.assertFalse(allowed(9))

    def test_inherit_parent_deadlines(self):
        grants = {"user": Grant(self.k, 100, True, True)}
        parents = {"first": Parent("A", 7, 10, True), "second": Parent("A", 7, 60, True)}

        def end(t):
            return publish_end(grants, "user", self.k, t, 70, ["first", "second"], parents)

        self.assertEqual(end(9), 10)
        self.assertIsNone(end(10))
        self.assertEqual(publish_end(grants, "user", self.k, 9, 70, [], parents), 70)
        for changes in ({"domain": "B"}, {"epoch": 6}, {"derivation_allowed": False}):
            parents["first"] = replace(Parent("A", 7, 10, True), **changes)
            self.assertIsNone(end(9))
        del parents["first"]
        self.assertIsNone(end(9))
        grants.clear()
        self.assertIsNone(publish_end(grants, "user", self.k, 9, 70, [], parents))

    def test_transitive_withdrawal(self):
        grants = {"user": Grant(self.k, 100, True, True)}
        entries = {"ancestor": Parent("A", 7, 10, True),
                   "left": Parent("A", 7, 60, True, ("ancestor",)),
                   "right": Parent("A", 7, 40, True, ("ancestor",))}
        # The direct dependencies do not list the shared ancestor.
        roots = ("left", "right")
        end = publish_end(grants, "user", self.k, 8, 70, roots, entries)
        self.assertEqual(end, 10)
        entries["child"] = Parent("A", 7, end, True, roots)
        self.assertTrue(attach(grants, "user", self.k, 8, "child", entries))
        self.assertFalse(attach(grants, "user", self.k, 10, "child", entries))
        entries["ancestor"] = replace(entries["ancestor"], derivation_allowed=False)
        self.assertFalse(attach(grants, "user", self.k, 9, "child", entries))
        self.assertIsNone(publish_end(grants, "user", self.k, 9, 70, roots, entries))
        entries["ancestor"] = Parent("A", 7, 10, True, ("left",))
        self.assertIsNone(publish_end(grants, "user", self.k, 9, 70, roots, entries))
        del entries["ancestor"]
        self.assertFalse(attach(grants, "user", self.k, 9, "child", entries))

    def test_close_then_drain(self):
        page = Page(8, {"first", "second", "copy", "replay"})
        page.open_for_readers = False
        for g, token in [(8, "first"), (8, "first"), (7, "second"),
                         (8, "copy"), (8, "replay")]:
            page.complete(g, token)
            self.assertFalse(page.reusable())
        page.complete(8, "second")
        self.assertTrue(page.reusable())
        self.assertFalse(Page(8, set()).reusable())

    def test_rate_is_not_a_slot(self):
        b = Budget()
        self.assertEqual(b.dispatch("short", 0, 5, 3), "charged")
        self.assertEqual(b.dispatch("long", 0, 5, 8), "charged")
        self.assertEqual(b.dispatch("next", 0, 5, 3), "rate")
        b.retire("short", False)
        spare = Budget(units=1)
        self.assertEqual(spare.dispatch("next", 0, 5, 3), "rate")
        self.assertEqual(b.dispatch("next", 1, 5, 3), "active limit")
        b.retire("short", True)
        b.retire("short", True)
        self.assertEqual(b.active, {"long"})
        self.assertEqual(b.dispatch("next", 1, 5, 3, fits=False), "no capacity")
        self.assertEqual((b.units, b.requests), (5, 2))
        self.assertEqual(b.dispatch("next", 1, 5, 3), "charged")
        self.assertEqual(b.dispatch("next", 1, 5, 3), "already charged")
        self.assertEqual((b.units, b.requests), (2, 1))
        b.retire("long", True)
        self.assertEqual(b.dispatch("late", 9, 12, 12, fits=False), "no capacity")
        self.assertEqual((b.units, b.requests), (12, 3))

    def test_discrete_time_and_cost(self):
        for invalid in [True, -1, 0.5, float("nan"), float("inf")]:
            b = Budget(requests=0)
            for args in [(invalid, 20, 1), (0, invalid, 1), (0, 20, invalid)]:
                with self.assertRaises(ValueError):
                    b.dispatch("a", *args)
            self.assertEqual((b.requests, b.units, b.active), (0, 12, set()))
            with self.assertRaises(ValueError):
                queue(0, invalid, 0, 2)
            self.assertFalse(retry(False, True, 1, invalid, 10))
            self.assertFalse(permitted({"a": Grant(self.k, 10, True, True)},
                                       "a", self.k, invalid, "publish"))

    def test_request_burst(self):
        b = Budget()
        for attempt in ("a", "b", "c"):
            self.assertEqual(b.dispatch(attempt, 0, 20, 1), "charged")
            b.retire(attempt, True)
        self.assertEqual(b.dispatch("d", 0, 20, 1), "rate")
        self.assertEqual(b.dispatch("d", 1, 20, 1), "charged")
        for cost in [-1, 0, 13, True]:
            with self.assertRaises(ValueError):
                b.dispatch("e", 1, 20, cost)
        with self.assertRaises(ValueError):
            b.dispatch("e", 0, 20, 1)

    def test_queue_and_retry(self):
        b = Budget()
        self.assertEqual(queue(8, 10, 0, 1), "wait")
        self.assertEqual(queue(8, 10, 1, 1), "full")
        self.assertEqual(queue(10, 10, 0, 1), "expired")
        self.assertEqual(b.dispatch("x", 9, 10, 2, authorized=False), "denied")
        self.assertEqual(b.dispatch("x", 10, 10, 2), "expired")
        self.assertEqual((b.requests, b.units), (3, 12))
        self.assertTrue(retry(False, True, 1, 9, 10))
        for args in [(True, True, 1, 9), (False, False, 1, 9), (False, True, 0, 9),
                     (False, True, 1, 10)]:
            self.assertFalse(retry(*args, 10))

    def test_group_disagreement(self):
        plan = (self.k, 512, 8)
        self.assertTrue(group_ready({0, 1}, plan, {0: plan, 1: plan}))
        for invalid in [{}, {0: plan}, {0: plan, 1: (self.k, 0, 8)},
                        {0: plan, 1: (self.k, 512, 7)}]:
            self.assertFalse(group_ready({0, 1}, plan, invalid))

    def test_changing_the_denominator(self):
        # Equivalent offered trace. A wins per offered position, B per eligible position.
        offered = {"first": 500_000, "second": 500_000}
        a = offered_rates(offered, {"first": ("eligible", 400_000), "second": ("eligible", 0)})
        b = offered_rates(offered, {"first": ("eligible", 350_000), "second": ("ineligible", 0)})
        self.assertEqual((a[0][-1], b[0][-1]), (Fraction(2, 5), Fraction(7, 20)))
        self.assertEqual((a[1][-1], b[1][-1]), (Fraction(2, 5), Fraction(7, 10)))
        self.assertEqual(b[2], {"eligible": 1, "ineligible": 1})
        hold = offered_rates(offered, {"first": ("refused", 0), "second": ("unknown", None)})
        self.assertEqual(hold[0], (1, 2, None, None))
        with self.assertRaises(ValueError):
            offered_rates(offered, {"first": ("opted out", 0)})
        with self.assertRaises(ValueError):
            offered_rates(offered, {"first": ("opted out", 1), "second": ("refused", 0)})

    def test_measurement(self):
        a, b = ("a", 4096, 3072), ("b", 4096, 0)
        self.assertEqual(rates([a, b]), (2, 2, Fraction(1, 2), Fraction(3, 8)))
        self.assertEqual(rates([a, ("b", 4096, None)]), (1, 2, None, None))
        self.assertEqual(rates([]), (0, 0, None, None))
        self.assertEqual(rates([("z", 0, 0)]), (1, 1, 0, None))
        for rows in [[a, a], [("x", 3, 4)], [("x", 3, -1)], [("x", 3, True)]]:
            with self.assertRaises(ValueError):
                rates(rows)


if __name__ == "__main__":
    result = unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(Examples))
    if not result.wasSuccessful():
        raise SystemExit(1)
    print(f"PASS  {result.testsRun} serialized policy examples. No isolation or hardware claim.")
