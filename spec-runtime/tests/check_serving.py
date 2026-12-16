#!/usr/bin/env python3
"""Offline contract examples. No public catalog, requests, or device evidence."""
from __future__ import annotations

import csv
from dataclasses import dataclass, fields, replace
from math import isfinite
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ROUTES = ROOT / "runtime/adapters/http/profiles.csv"
TARGETS = frozenset({"B300", "MI355X"})
# Independent expectation, including profiles that have no public wire representation.
GROUPS = {
    "chat/completions": {f"G{i:02}" for i in range(1, 12)} | {"M01", "M02", "M03"},
    "embeddings": {"E01"}, "encode": {"E02", "E03", "E04"}, "rerank": {"E05"},
    "documents": {"O01", "O03"}, "audio/transcriptions": {"S01", "S02"},
    "transcribe": {"S03"},
}
PRIVATE = {"O02": "reference", "S04": "reference", "M04": "internal", "X01": "internal"}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def table(file, key):
    with file.open(encoding="utf-8", newline="") as stream:
        rows = list(csv.DictReader(stream, strict=True))
    result = {row[key]: row for row in rows}
    require(len(rows) == len(result) and "" not in result, f"invalid identifiers in {file}")
    return result


def check_profiles(routes, profiles):
    expected = {p: "/v1/" + route for route, group in GROUPS.items() for p in group}
    require(set(routes) == set(profiles) == (expected.keys() | PRIVATE.keys()), "profile coverage")
    for profile, row in routes.items():
        claim = profiles[profile]
        if profile in PRIVATE:
            require(row["disposition"] == PRIVATE[profile], "private disposition")
            require(all(row[k] == "" for k in ("path", "transport", "request_schema",
                                                "response_schema")), "private binding")
            continue
        require(row["disposition"] == "candidate" and claim["mode"] == "native_candidate",
                "candidate is a test obligation")
        require(row["path"] == expected[profile], "wrong operation")
        require(row["transport"] == ("WS" if profile == "S03" else "POST"), "wrong transport")
        for field in ("request_schema", "response_schema"):
            require(row[field].endswith(".v1") and row[field][:-3].strip(), "missing schema")
    require(routes["E03"]["response_schema"] == "encode.ragged.v1", "lost vector shape")
    require(routes["O01"]["response_schema"] != routes["O03"]["response_schema"],
            "unjustified OCR coordinates")
    require(routes["S03"]["response_schema"] == "speech.revisions.v1", "missing revisions")
    require(routes["M01"]["request_schema"] != routes["G09"]["request_schema"],
            "implicit modality")


@dataclass(frozen=True)
class Scope:
    profile: str
    revision: str
    artifact: str
    checkpoint: str
    processor: str
    image: str
    config: str
    hardware: str
    topology: str
    path: str
    transport: str
    request_schema: str
    response_schema: str
    gateway: str
    policy: str


@dataclass(frozen=True)
class Publication:
    scope: Scope
    alias: str
    audience: str
    incarnation: int
    generation: int
    byte_limit: int
    enabled: bool
    ready: bool


@dataclass(frozen=True)
class Evidence:
    scope: Scope
    # Test double for an independently verified, same-revision pair of receipts.
    correctness: frozenset[str]
    performance_target: str
    current: bool
    gateway_events: bool
    expires_at: int = 100


def decision(live, selected, evidence, audience, length, routes, profiles, now=10):
    """Stable refusal reasons for the illustrated subset of the serving contract."""
    s = live.scope
    row = routes.get(s.profile)
    if not row or row["disposition"] != "candidate":
        return "private"
    if profiles[s.profile]["mode"] != "native_candidate":
        return "unsupported"
    if s.checkpoint == "21" or s.checkpoint not in profiles[s.profile]["checkpoint_ids"].split():
        return "artifact"
    if any(not getattr(s, f.name).strip() for f in fields(s)):
        return "incomplete"
    if any(row[k] != getattr(s, k) for k in ("transport", "path", "request_schema", "response_schema")):
        return "schema"
    if not live.enabled or not live.ready or not live.alias or not audience or audience != live.audience:
        return "hidden"
    if min(live.incarnation, live.generation) <= 0 or live != selected:
        return "stale"
    if (evidence is None or not evidence.current or evidence.scope != s
            or type(now) is not int or type(evidence.expires_at) is not int
            or not 0 <= now < evidence.expires_at):
        return "evidence"
    if evidence.correctness != TARGETS or s.hardware not in TARGETS or evidence.performance_target != s.hardware:
        return "target"
    if not evidence.gateway_events:
        return "gateway"
    if type(length) is not int or not 0 < length <= live.byte_limit:
        return "bounds"
    return "admit"


def wire_examples():
    """Fixture-specific checks on decoded events. No I/O or generic SSE parser."""
    def chat(events):
        # The canary requests usage. Exactly one terminal marker must end the stream.
        kinds = [kind for kind, _ in events]
        return (len(events) >= 4 and kinds[-3:] == ["finish", "usage", "end"]
                and all(k == "content" for k in kinds[:-3])
                and any(text.strip() for _, text in events[:-3])
                and events[-3][1] in {"stop", "length"} and events[-1][1] == "[DONE]")

    def ranking(items, expected):
        # Known synthetic scores by original input position, including duplicate passages.
        if len(items) != len(expected):
            return False
        for index, score in items:
            if (type(index) is not int or not 0 <= index < len(expected)
                    or type(score) not in (int, float) or not isfinite(score)
                    or score != expected[index]):
                return False
        return [i for i, _ in items] == sorted(range(len(expected)), key=lambda i: (-expected[i], i))

    stream = [("content", "B"), ("finish", "stop"), ("usage", "1"), ("end", "[DONE]")]
    require(chat(stream), "unreadable complete response")
    for broken in ([], stream[:-1], stream + stream[-1:], stream[1:],
                   [("content", " ")] + stream[1:], stream[:2] + stream[-1:]):
        require(not chat(broken), ("incomplete or empty 200 accepted", broken))
    # One segment on one negotiated speech channel. Each provisional replacement
    # must name the current base. A finalized segment can only be followed by end.
    def speech(events):
        revision, final, ended = 0, False, False
        for kind, base in events:
            if ended or base != revision:
                return False
            if kind == "replace" and not final:
                revision += 1
            elif kind == "final" and not final:
                final = True
            elif kind == "end" and final:
                ended = True
            else:
                return False
        return ended

    valid = [("replace", 0), ("replace", 1), ("final", 2), ("end", 2)]
    require(speech(valid) and speech([("final", 0), ("end", 0)]), "speech success or silence")
    for broken in (valid[:-1], [valid[0], valid[0], *valid[2:]],
                   [*valid[:-1], ("replace", 2), ("end", 3)], [*valid, valid[-1]]):
        require(not speech(broken), ("invalid revision or terminal", broken))

    expected = [0.2, 0.9, 0.2]
    ranked = [(1, 0.9), (0, 0.2), (2, 0.2)]
    require(ranking(ranked, expected), "valid ranking refused")
    for broken in (ranked[:-1], ranked[:2] + ranked[1:2], [ranked[0], ranked[2], ranked[1]],
                   [(0, 0.9), (1, 0.2), (2, 0.2)], [(1, float("nan")), *ranked[1:]]):
        require(not ranking(broken, expected), ("bad association", broken))


def main():
    wire_examples()
    routes = table(ROUTES, "profile")
    profiles = table(ROOT / "bench/task-profiles.csv", "id")
    check_profiles(routes, profiles)
    # Alter one field at a time. An unrelated error must not count as a rejection.
    for key, change, reason in [
        ("M04", {"path": "/v1/audio/transcriptions"}, "private binding"),
        ("X01", {"disposition": "candidate"}, "private disposition"),
        ("O02", {"path": "/v1/documents"}, "private binding"),
        ("S04", {"path": "/v1/audio/transcriptions"}, "private binding"),
        ("E03", {"path": "/v1/embeddings"}, "wrong operation"),
        ("E05", {"path": "/v1/embeddings"}, "wrong operation"),
        ("S03", {"transport": "POST"}, "wrong transport"),
        ("O03", {"response_schema": routes["O01"]["response_schema"]}, "unjustified OCR coordinates"),
        ("M01", {"request_schema": routes["G09"]["request_schema"]}, "implicit modality"),
    ]:
        try:
            check_profiles({**routes, key: {**routes[key], **change}}, profiles)
        except ValueError as exc:
            require(str(exc) == reason, (reason, str(exc)))
        else:
            raise ValueError(f"{key} wrongly accepted {change}")

    s = Scope("M01", "r1", "synthetic-a", "20", "processor-a", "runtime-a", "config-a",
              "B300", "2x", "/v1/chat/completions", "POST", "chat.image.v1", "chat.events.v1",
              "gateway-a", "policy-a")
    live = Publication(s, "demo", "team", 1, 7, 64, True, True)
    e = Evidence(s, TARGETS, "B300", True, True)
    checks = 0

    def expect(reason, current=live, selected=live, proof=e, audience="team", length=64, matrix=profiles):
        nonlocal checks
        actual = decision(current, selected, proof, audience, length, routes, matrix)
        require(actual == reason, (reason, actual))
        checks += 1

    expect("admit")
    expect("hidden", audience="other")
    expect("hidden", current=replace(live, enabled=False))
    expect("hidden", current=replace(live, ready=False))
    expect("bounds", length=65)
    expect("bounds", length=0)
    expect("bounds", length=-1)
    expect("evidence", proof=None)
    expect("evidence", proof=replace(e, current=False))
    expect("evidence", proof=replace(e, expires_at=10))
    expect("target", proof=replace(e, correctness=frozenset({"B300"})))
    expect("target", proof=replace(e, performance_target="MI355X"))
    expect("evidence", proof=None, matrix={**profiles, "M01": {
        **profiles["M01"], "b300_correctness": "passed"}})
    for field in fields(s):
        expect("evidence", proof=replace(e, scope=replace(s, **{field.name: "different"})))
    for field, value, reason in [("checkpoint", "21", "artifact"), ("checkpoint", "19", "artifact"),
                                 ("path", "/v1/embeddings", "schema"), ("revision", "", "incomplete")]:
        changed = replace(live, scope=replace(s, **{field: value}))
        expect(reason, changed, changed, replace(e, scope=changed.scope))
    for p in PRIVATE:
        expect("private", current=replace(live, scope=replace(s, profile=p)))
    # Fresh publication of unchanged content can bind the existing valid evidence.
    restored = replace(live, generation=9)
    expect("stale", current=restored)
    expect("stale", current=replace(live, incarnation=2))
    expect("admit", restored, restored)
    audio = replace(s, profile="S03", checkpoint="external", artifact="synthetic-b",
                    path="/v1/transcribe", transport="WS", request_schema="speech.pcm.en.v1",
                    response_schema="speech.revisions.v1")
    stream = replace(live, scope=audio)
    expect("admit", stream, stream, replace(e, scope=audio))
    expect("gateway", stream, stream, replace(e, scope=audio, gateway_events=False))
    print(f"PASS  {len(routes)} profiles, 7 routes, 4 nonpublic, 9 mapping mutations, "
          f"{checks} synthetic admission cases, chat, speech and ranking fixtures")


if __name__ == "__main__":
    main()
