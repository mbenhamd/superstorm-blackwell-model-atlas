#!/usr/bin/env python3
"""Serialized examples for RFC 0004. No HTTP, storage engine, GPU, codec or crash proof."""
from __future__ import annotations

from dataclasses import dataclass, field, replace
from fractions import Fraction
from hashlib import sha256
from itertools import permutations
import base64
import json
import unittest


def digest(body: bytes) -> str:
    return sha256(body).hexdigest()


def fits_image(width, height, rgb, compressed, b64_size, envelope, body_cap, *,
               png_cap=6_000_000, staging_cap=24_000_000):
    """Illustrative logical sizes after RGB8 and PNG checks. No bound on allocator use."""
    # Fixed example budgets for three concurrent buffers, not recommended production limits.
    numbers = width, height, rgb, compressed, b64_size, envelope, body_cap, png_cap, staging_cap
    return (all(type(v) is int and v > 0 for v in numbers)
            and width == height == 1328 and rgb == width * height * 3
            and b64_size == 4 * ((compressed + 2) // 3)
            and compressed <= png_cap and b64_size + envelope <= body_cap
            and rgb + compressed + b64_size + envelope <= staging_cap)


@dataclass(frozen=True)
class Presentation:
    geometry: tuple = (1344, 768)
    # Intervals at the presentation layer AFTER declared trim. Counts alone are insufficient.
    video: tuple = tuple((Fraction(i, 24), Fraction(i + 1, 24)) for i in range(192))
    audio_origin: Fraction = Fraction(0)
    layout: str = "stereo"
    conversion: str = "fixture-native-stereo"
    sample_rate: int = 32000
    channels: tuple = (((0, 64000), (64000, 256000)),) * 2
    container: str = "video/mp4"


def complete(track: Presentation) -> bool:
    if (track.geometry != (1344, 768) or any(type(v) is not int for v in track.geometry)
            or type(track.audio_origin) is not Fraction or track.audio_origin != 0
            or track.layout != "stereo" or track.conversion != "fixture-native-stereo"
            or track.container != "video/mp4" or type(track.sample_rate) is not int
            or track.sample_rate != 32000 or len(track.channels) != 2 or len(track.video) != 192):
        return False
    for i, interval in enumerate(track.video):
        if (len(interval) != 2 or any(type(t) is not Fraction for t in interval)
                or interval != (Fraction(i, 24), Fraction(i + 1, 24))):
            return False
    for channel in track.channels:
        offset = 0
        for interval in channel:
            if len(interval) != 2 or any(type(t) is not int for t in interval):
                return False
            start, end = interval
            if start != offset or end <= start or end > 256000:
                return False
            offset = end
        if offset != 256000:
            return False
    return True


@dataclass(frozen=True)
class Grant:
    tenant: str = "a"
    subject: str = "1"
    publication: str = "p0"
    epoch: int = 2


@dataclass(frozen=True)
class Attempt:
    job: int
    number: int
    fence: int
    profile: str = "V02"
    artifact: str = "fixture-v1"


@dataclass(frozen=True)
class PrivateObject:
    owner: Attempt
    size: int
    sha: str
    staged_bytes: bytes
    decoded: Presentation = Presentation()


@dataclass
class Job:
    grant: Grant
    request_hash: str
    expires: int
    state: str = "queued"
    dispatch: Attempt | None = None
    published: PrivateObject | None = None
    lease_end: int = 0
    readers: set = field(default_factory=set)
    # Distinct physical uses. An old use remains live until its own exact receipt.
    debt: set = field(default_factory=set)


class Refusal(Exception):
    pass


class Ledger:
    """Single serialized owner. Integers stand for opaque IDs and monotone deadlines."""
    def __init__(self):
        self.by_key, self.jobs = {}, {}
        self.now, self.current = 0, ("p0", 2)
        self.dispatches = self.reader_serial = 0
        self.revoked = set()
        self.closed = set()

    def current_grant(self, grant):
        return (grant.publication, grant.epoch) == self.current

    def eligible(self, j):
        # A newer alias target is distinct from withdrawing the old publication.
        return (j.grant.epoch == self.current[1] and j.grant.publication not in self.revoked
                and self.now < j.expires)

    def expire(self, now):
        if type(now) is not int or now < self.now:
            raise ValueError("invalid clock")
        self.now = now
        # A bounded live index and a closed-key set stand for the durable retention policy.
        for key, jid in list(self.by_key.items()):
            if now >= self.jobs[jid].expires + 5:
                self.closed.add(key)
                del self.by_key[key]
        for j in self.jobs.values():
            if now >= j.expires and j.state in ("queued", "running"):
                j.state = "expired"

    def read(self, grant, jid):
        j = self.jobs.get(jid)
        if not (j and j.grant.tenant == grant.tenant and j.grant.subject == grant.subject
                and self.current_grant(grant) and self.eligible(j)):
            raise Refusal(404)
        return j

    def accept(self, grant, key, prompt, *, alias="clip-pilot"):
        index = (grant.tenant, grant.subject, "POST /v1/videos", key)
        fields = [alias, prompt, "1344x768", 8]
        request = digest(json.dumps(fields, ensure_ascii=False).encode("utf-8"))
        if not self.current_grant(grant) or grant.publication in self.revoked:
            raise Refusal(403)
        if index in self.closed:
            raise Refusal(409)
        if index in self.by_key:
            jid = self.by_key[index]
            j = self.jobs[jid]
            if j.request_hash != request or not self.eligible(j):
                raise Refusal(409)
            return jid
        jid = len(self.jobs) + 1
        # One logical atomic action. Keep closed keys for the whole example.
        self.jobs[jid] = Job(grant, request, self.now + 10)
        self.by_key[index] = jid
        return jid

    def launch(self, grant, jid, *, fenced_after_reconciliation=False):
        j = self.read(grant, jid)
        if j.state != ("running" if fenced_after_reconciliation else "queued"):
            raise Refusal(409)
        # Reconciliation itself is an assumption. No timeout sets this flag.
        self.dispatches += 1
        step = 1 if j.dispatch is None else j.dispatch.number + 1
        attempt = Attempt(jid, step, self.dispatches)
        j.dispatch, j.state = attempt, "running"
        j.lease_end = min(self.now + 4, j.expires)
        j.debt.update((attempt, name) for name in ("compute", "transfer", "mux"))
        return attempt

    def stop(self, grant, jid, *, failed=False, receipt=None):
        j = self.read(grant, jid)
        if failed and (receipt != j.dispatch or (j.state == "running" and self.now >= j.lease_end)):
            return j.state
        if j.state in ("queued", "running"):
            j.state = "failed" if failed else "cancelled"
        return j.state

    def commit(self, result):
        j = self.jobs.get(result.owner.job)
        if not (j and j.state == "running" and self.eligible(j)
                and self.now < j.lease_end and j.dispatch == result.owner
                and type(result.size) is int and result.size == len(result.staged_bytes) > 0
                and result.sha == digest(result.staged_bytes) and complete(result.decoded)):
            return False
        j.state, j.published = "completed", result
        return True

    def open_reader(self, grant, jid):
        j = self.read(grant, jid)
        if j.state != "completed":
            raise Refusal(409)
        self.reader_serial += 1
        j.readers.add(self.reader_serial)
        return self.reader_serial

    def transfer(self, grant, jid, token):
        j = self.read(grant, jid)
        if token not in j.readers:
            raise Refusal(404)
        return j.published.staged_bytes

    def close_reader(self, jid, token):
        self.jobs[jid].readers.remove(token)

    def content(self, grant, jid):
        token = self.open_reader(grant, jid)
        try:
            return self.transfer(grant, jid, token)
        finally:
            self.close_reader(jid, token)

    def can_reclaim(self, jid):
        j = self.jobs[jid]
        return bool(j.published and not self.eligible(j) and not j.readers and not j.debt)

    def retire(self, receipt, use):
        pending = self.jobs[receipt.job].debt
        if (receipt, use) not in pending:
            return False
        pending.remove((receipt, use))
        return True


def stage(attempt, payload=b"illustrative bytes"):
    return PrivateObject(attempt, len(payload), digest(payload), payload)


class VisualExamples(unittest.TestCase):
    def setUp(self):
        self.db, self.g = Ledger(), Grant()
        self.id = self.db.accept(self.g, "same", "boat")
        self.j = self.db.jobs[self.id]

    def error(self, code, target, *args, **kwargs):
        with self.assertRaises(Refusal) as exc:
            target(*args, **kwargs)
        self.assertEqual(exc.exception.args, (code,))

    def test_png_capacity(self):
        raw = 5290752
        for length in (raw - 1, raw, raw + 1, raw + 4096):
            size = len(base64.b64encode(bytes(length)))
            args = (1328, 1328, raw, length, size, 56)
            self.assertTrue(fits_image(*args, size + 56))
            self.assertFalse(fits_image(*args, size + 55))
            for i, bad in enumerate((1329, 1328.0, raw - 3, 0, size - 4, True)):
                self.assertFalse(fits_image(*args[:i], bad, *args[i+1:], size + 56))

    def test_fixed_encoder_limits(self):
        image = 1328, 1328, 5290752, 6_000_000, 8_000_000, 56, 9_000_000
        self.assertTrue(fits_image(*image))
        self.assertFalse(fits_image(*image, png_cap=5_999_999))
        self.assertFalse(fits_image(*image, staging_cap=19_290_807))
        self.assertFalse(fits_image(*image[:3], 6_000_001, 8_000_004, 56, 9_000_000))

    def test_reference_frame_grid(self):
        # time_request.py and resolved_plan.py at the commit in bench/visual-serving.md.
        # Illustrate the planner, not the number of frames actually emitted by any codec.
        seconds = range(4, 16)
        counts = {s: 24*s + (5 - 24*s) % 17 for s in seconds}
        self.assertEqual(counts[4], 107)
        self.assertEqual([s for s in seconds if counts[s] == 24*s], [8])
        self.assertEqual(counts[8], len(Presentation().video))
        self.assertEqual(((counts[8] - 5) // 17) * 5 + 2, 57)
        self.assertEqual((8 * 40, 8 * 32000), (320, Presentation().channels[-1][-1][1]))

    def test_video_coverage(self):
        t = Presentation()
        self.assertTrue(complete(t))
        self.assertTrue(complete(replace(t, channels=(((0, 256000),), t.channels[1]))))
        for change in (dict(geometry=(768, 1344)), dict(container="video/webm"),
                       dict(sample_rate=32000.0), dict(channels=t.channels[:1]),
                       dict(layout="mono"), dict(audio_origin=Fraction(1, 4)),
                       dict(conversion="mono-duplicated"),
                       dict(video=t.video[:-1]), dict(video=t.video[1:] + t.video[:1]),
                       dict(video=t.video[:1] + t.video[:-1]),
                       dict(video=((0., 1/24),) + t.video[1:]),
                       dict(video=t.video[:-1] + ((Fraction(191, 24), Fraction(801, 100)),))):
            self.assertFalse(complete(replace(t, **change)))
        for broken in (((0, 255999),), ((0, 256001),), ((1, 256001),),
                       ((0, 20), (21, 256000)), ((0, 20), (19, 256000)), ((0, 256000.),)):
            self.assertFalse(complete(replace(t, channels=(t.channels[0], broken))))

    def test_ambiguous_ack(self):
        self.assertEqual(self.id, self.db.accept(self.g, "same", "boat"))
        self.error(409, self.db.accept, self.g, "same", "boat ")
        self.error(409, self.db.accept, self.g, "same", "boat", alias="different")
        self.assertEqual(len(self.db.jobs), 1)
        self.db.launch(self.g, self.id)
        self.error(409, self.db.launch, self.g, self.id)
        self.assertEqual(self.db.dispatches, 1)

    def test_identity(self):
        for other in (replace(self.g, tenant="b"), replace(self.g, subject="2")):
            outside = self.db.accept(other, "same", "boat")
            self.assertNotEqual(outside, self.id)
            for op in (self.db.read, self.db.content, self.db.stop, self.db.launch):
                self.error(404, op, other, self.id)
        self.error(404, self.db.read, self.g, 999)
        self.assertEqual(self.j.state, "queued")

    def test_lost_authority(self):
        obj = stage(self.db.launch(self.g, self.id))
        self.db.current = ("p0", 3)
        self.assertFalse(self.db.commit(obj))
        for grant in (self.g, replace(self.g, epoch=3)):
            code = 403 if grant == self.g else 409
            self.error(code, self.db.accept, grant, "same", "boat")
            if code == 403:
                self.error(code, self.db.accept, grant, "new", "boat")
            self.error(404, self.db.read, grant, self.id)
        self.assertIsNone(self.j.published)

    def test_private_orphan(self):
        obj = stage(self.db.launch(self.g, self.id))
        self.error(409, self.db.content, self.g, self.id)
        for bad in (replace(obj, sha=digest(b"x")), replace(obj, size=obj.size - 1),
                    replace(obj, decoded=Presentation(channels=())),
                    replace(obj, owner=replace(obj.owner, fence=123)),
                    replace(obj, owner=replace(obj.owner, artifact="unknown"))):
            self.assertFalse(self.db.commit(bad))
            self.assertIsNone(self.j.published)
        self.assertTrue(self.db.commit(obj))
        self.assertFalse(self.db.commit(stage(obj.owner, b"other")))
        self.assertEqual(self.db.content(self.g, self.id), obj.staged_bytes)
        self.db.current = ("p1", 2)
        refreshed = replace(self.g, publication="p1")
        self.assertEqual(self.db.accept(refreshed, "same", "boat"), self.id)
        self.assertEqual(self.db.content(refreshed, self.id), obj.staged_bytes)
        self.db.revoked.add("p0")
        self.error(404, self.db.content, refreshed, self.id)
        self.error(409, self.db.accept, refreshed, "same", "boat")

    def test_independent_lease(self):
        obj = stage(self.db.launch(self.g, self.id))
        self.db.expire(4)
        self.assertEqual(self.db.read(self.g, self.id).state, "running")
        self.assertFalse(self.db.commit(obj))
        self.assertEqual(len(self.j.debt), 3)
        self.assertEqual(self.db.stop(self.g, self.id, failed=True, receipt=obj.owner), "running")
        new = self.db.launch(self.g, self.id, fenced_after_reconciliation=True)
        self.assertFalse(self.db.commit(obj))
        self.assertEqual(self.db.stop(self.g, self.id, failed=True, receipt=obj.owner), "running")
        self.assertTrue(self.db.commit(stage(new)))

    def test_open_reader_retention(self):
        for withdraw in ("expired", "revoked"):
            db = Ledger()
            jid = db.accept(self.g, "r", "boat")
            obj = stage(db.launch(self.g, jid))
            self.assertTrue(db.commit(obj))
            token = db.open_reader(self.g, jid)
            self.assertEqual(db.transfer(self.g, jid, token), obj.staged_bytes)
            self.error(404, db.transfer, self.g, jid, token + 1)
            if withdraw == "expired":
                db.expire(10)
            else:
                db.revoked.add("p0")
            self.error(404, db.transfer, self.g, jid, token)
            self.assertFalse(db.can_reclaim(jid))
            for use in ("compute", "transfer", "mux"):
                self.assertTrue(db.retire(obj.owner, use))
            self.assertFalse(db.can_reclaim(jid))
            db.close_reader(jid, token)
            self.assertTrue(db.can_reclaim(jid))
            self.assertEqual(db.jobs[jid].state, "completed")

    def test_winner(self):
        for order in permutations(("cancelled", "completed", "failed")):
            db = Ledger()
            jid = db.accept(self.g, "k", "boat")
            obj = stage(db.launch(self.g, jid))
            for outcome in order:
                if outcome == "completed":
                    self.assertEqual(db.commit(obj), order[0] == "completed")
                else:
                    db.stop(self.g, jid, failed=outcome == "failed", receipt=obj.owner)
            j = db.jobs[jid]
            self.assertEqual(db.stop(self.g, jid), order[0])
            self.assertEqual(j.published is not None, order[0] == "completed")
            self.assertEqual(len(j.debt), 3)
            self.assertEqual(db.accept(self.g, "k", "boat"), jid)
            db.expire(10)
            self.assertEqual(j.state, order[0])
            self.error(404, db.content, self.g, jid)

    def test_cancel_before_dispatch(self):
        self.assertEqual(self.db.stop(self.g, self.id), "cancelled")
        self.error(409, self.db.launch, self.g, self.id)
        self.assertEqual(self.db.dispatches, 0)

    def test_attempt_fencing(self):
        old = self.db.launch(self.g, self.id)
        current = self.db.launch(self.g, self.id, fenced_after_reconciliation=True)
        self.assertFalse(self.db.commit(stage(old)))
        self.assertEqual(self.db.stop(self.g, self.id, failed=True, receipt=old), "running")
        self.assertEqual(self.db.stop(self.g, self.id), "cancelled")
        self.assertFalse(self.db.commit(stage(current)))
        for ticket in (old, current):
            for use in ("compute", "transfer", "mux"):
                self.assertTrue(self.db.retire(ticket, use))
                self.assertFalse(self.db.retire(ticket, use))
                if ticket == old:
                    self.assertIn((current, use), self.j.debt)
        self.assertFalse(self.j.debt)

    def test_exclusive_expiry(self):
        obj = stage(self.db.launch(self.g, self.id))
        self.db.expire(9)
        self.assertEqual(self.db.read(self.g, self.id).state, "running")
        self.db.expire(10)
        self.assertEqual(self.j.state, "expired")
        self.assertFalse(self.db.commit(obj))
        self.error(404, self.db.stop, self.g, self.id)
        for prompt in ("boat", "modified"):
            self.error(409, self.db.accept, self.g, "same", prompt)
        self.db.expire(15)
        self.assertFalse(self.db.by_key)
        self.error(409, self.db.accept, self.g, "same", "boat")
        self.assertNotEqual(self.db.accept(self.g, "new", "boat"), self.id)
        self.assertEqual(len(self.j.debt), 3)
        with self.assertRaises(ValueError):
            self.db.expire(9)


if __name__ == "__main__":
    result = unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(VisualExamples))
    if not result.wasSuccessful():
        raise SystemExit(1)
    print(f"PASS  {result.testsRun} serialized media checks including all six terminal orders. No runtime qualification.")
