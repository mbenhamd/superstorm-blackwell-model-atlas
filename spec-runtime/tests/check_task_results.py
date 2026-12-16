#!/usr/bin/env python3
"""Offline semantic acceptance fixtures for the proposed HTTP task API.

This file intentionally uses no network, service, credential, or third-party
dependency.  It checks client interpretation, not server interoperability.
"""

from dataclasses import dataclass, replace
import csv
import math
from pathlib import Path


class Rejected(ValueError):
    pass


@dataclass(frozen=True)
class Profile:
    name: str
    transport: str | None
    path: str | None
    request: str | None
    response: str | None
    disposition: str


def _profiles() -> tuple[Profile, ...]:
    rows = []
    for name in (f"G{i:02d}" for i in range(1, 12)):
        rows.append(Profile(name, "POST", "/v1/chat/completions", "chat.text.v1", "chat.events.v1", "candidate"))
    rows.extend([
        Profile("E01", "POST", "/v1/embeddings", "dense.text.v1", "dense.indexed.v1", "candidate"),
        Profile("E02", "POST", "/v1/encode", "encode.heads.v1", "encode.multihead.v1", "candidate"),
        Profile("E03", "POST", "/v1/encode", "encode.page.v1", "encode.ragged.v1", "candidate"),
        Profile("E04", "POST", "/v1/encode", "encode.media.v1", "encode.provenance.v1", "candidate"),
        Profile("E05", "POST", "/v1/rerank", "rank.pairs.v1", "rank.indexed.v1", "candidate"),
        Profile("S01", "POST", "/v1/audio/transcriptions", "audio.file.v1", "audio.transcript.v1", "candidate"),
        Profile("S02", "POST", "/v1/audio/transcriptions", "audio.file.en.v1", "audio.ctc.v1", "candidate"),
        Profile("S03", "WS", "/v1/transcribe", "speech.pcm.en.v1", "speech.revisions.v1", "candidate"),
        Profile("S04", None, None, None, None, "reference"),
        Profile("O01", "POST", "/v1/documents", "ocr.raster.v1", "ocr.lines.v1", "candidate"),
        Profile("O02", None, None, None, None, "reference"),
        Profile("O03", "POST", "/v1/documents", "ocr.page.v1", "ocr.text.v1", "candidate"),
        Profile("M01", "POST", "/v1/chat/completions", "chat.image.v1", "chat.events.v1", "candidate"),
        Profile("M02", "POST", "/v1/chat/completions", "chat.video.v1", "chat.events.v1", "candidate"),
        Profile("M03", "POST", "/v1/chat/completions", "chat.image.v1", "chat.events.v1", "candidate"),
        Profile("M04", None, None, None, None, "internal"),
        Profile("X01", None, None, None, None, "internal"),
    ])
    return tuple(rows)


PROFILES = _profiles()
BY_NAME = {p.name: p for p in PROFILES}
PROFILE_CSV = Path(__file__).resolve().parents[1] / "runtime" / "adapters" / "http" / "profiles.csv"


def reject_if(condition: bool, message: str) -> None:
    if condition:
        raise Rejected(message)


def require(condition: bool, message: str) -> None:
    if not condition:
        raise RuntimeError(message)


def read_profile_csv() -> dict[str, Profile]:
    with PROFILE_CSV.open(newline="") as handle:
        rows = list(csv.DictReader(handle))
    names = [row["profile"] for row in rows]
    require(len(names) == len(set(names)), "profile CSV has duplicate keys")
    return {
        row["profile"]: Profile(
            row["profile"], row["transport"] or None, row["path"] or None,
            row["request_schema"] or None, row["response_schema"] or None,
            row["disposition"],
        )
        for row in rows
    }


def discover(aliases, wanted):
    reject_if(not wanted or any(not isinstance(a, str) or not a.strip() for a in aliases),
              "invalid alias")
    reject_if(len(aliases) != len(set(aliases)) or wanted not in aliases, "no unique alias")
    return wanted


def binding(profile, row):
    expected = BY_NAME.get(profile)
    reject_if(not expected or expected.disposition != "candidate" or row != expected,
              "unbound profile or mismatched schema")


def chat_events(events):
    # This fixture expects text. Tool-only answers have another acceptance rule.
    kinds = [event.get("type") for event in events]
    reject_if(len(kinds) < 3 or kinds[-2:] != ["finish", "end"]
              or set(kinds[:-2]) != {"content"}, "incomplete text stream")
    reject_if(not all(isinstance(e.get("text"), str) for e in events[:-2])
              or not "".join(e["text"] for e in events[:-2]).strip(), "no useful content")
    reject_if(events[-2].get("reason") != "stop", "unexpected finish reason")


def finite(x):
    return type(x) in (float, int) and math.isfinite(x)


def dense_vectors(inputs, results, dimension=2):
    reject_if(not inputs or len(results) != len(inputs), "one result per input")
    for i, row in enumerate(results):
        reject_if(type(row.get("index")) is not int or row["index"] != i, "wrong occurrence")
        v = row.get("vector")
        reject_if(not isinstance(v, list) or len(v) != dimension or not all(map(finite, v)),
                  "invalid dense vector")


def final_transcript(events):
    reject_if(len(events) != 1 or events[0].get("type") != "final"
              or not isinstance(events[0].get("text"), str), "expected one final transcript")


def ocr(profile, result):
    if profile == "O03":
        reject_if(set(result) != {"text"} or not isinstance(result["text"], str), "text only")
        return
    reject_if(profile != "O01" or result.get("frame") != "page"
              or not isinstance(result.get("lines"), list), "unknown page frame")
    for line in result["lines"]:
        reject_if(not isinstance(line, dict) or not isinstance(line.get("text"), str),
                  "missing line text")
        pts = line.get("polygon")
        reject_if(not isinstance(pts, list) or len(pts) < 3
                  or any(not isinstance(p, list) or len(p) != 2 or not all(map(finite, p))
                         for p in pts), "missing polygon")


def encode(profile, result):
    # The fixture requests two BGE heads, two page items or two ordered occurrences.
    if profile == "E02":
        heads = result.get("heads")
        reject_if(not isinstance(heads, dict) or set(heads) != {"dense", "lexical"}
                  or any(not isinstance(v, list) or not v for v in heads.values()), "head set")
    elif profile == "E03":
        ix, rows = result.get("offsets"), result.get("values")
        reject_if(not isinstance(ix, list) or len(ix) != 3 or not isinstance(rows, list)
                  or any(type(i) is not int for i in ix) or ix[0] != 0
                  or any(a > b for a, b in zip(ix, ix[1:])) or ix[-1] != len(rows),
                  "ragged offsets")
    elif profile == "E04":
        order = result.get("provenance")
        reject_if(not isinstance(order, list) or any(type(i) is not int for i in order)
                  or order != [0, 1], "occurrence mismatch")
        dense_vectors(["first", "second"], result.get("vectors", []))
    else:
        raise Rejected("wrong encoding profile")


def rerank(documents, results):
    indices = [r.get("index") for r in results]
    reject_if(not documents or any(type(i) is not int for i in indices) or
              sorted(indices) != list(range(len(documents))), "original indices")
    reject_if(any(not finite(r.get("score")) for r in results), "invalid score")
    reject_if(results != sorted(results, key=lambda r: (-r["score"], r["index"])),
              "score or tie order")


def speech_session(events):
    # One source interval. The receiver tracks the base independently of the sender.
    kinds = [e.get("type") for e in events]
    reject_if(len(events) < 5 or kinds[:3] != ["open", "ack", "audio"]
              or kinds[-2] not in ("final", "silence") or kinds[-1] != "end",
              "single-interval session framing")
    current = 0
    for event in events[3:-2]:
        reject_if(event.get("type") != "revision" or type(event.get("base")) is not int
                  or event["base"] != current, "invalid replacement")
        current += 1
    reject_if(current and kinds[-2] == "silence", "unresolved partial in silence fixture")


def expect_rejected(fn, *args):
    try:
        fn(*args)
    except Rejected:
        return
    raise RuntimeError(f"counterexample accepted by {fn.__name__}")


def main():
    actual = read_profile_csv()
    require(len(PROFILES) == 28 and actual == BY_NAME, "profile CSV or expected schema drift")
    for name, row in actual.items():
        if row.disposition == "candidate":
            binding(name, row)
        else:
            expect_rejected(binding, name, row)
    for name, other in [("G01", "M01"), ("E01", "E05"), ("O01", "O03"), ("E03", "E02")]:
        expect_rejected(binding, name, replace(actual[name], request=actual[other].request))
    discover(["demo"], "demo")
    for rows in [[], ["demo", "demo"], ["other"], [""]]:
        expect_rejected(discover, rows, "demo")

    content = {"type": "content", "text": "Room B"}
    finish, end = {"type": "finish", "reason": "stop"}, {"type": "end"}
    chat_events([content, finish, end])
    for seq in [[content, finish], [finish, content, end], [content, end, finish],
                [finish, end], [content, finish, end, end]]:
        expect_rejected(chat_events, seq)
    vectors = [{"index": n, "vector": [0.1, 0.2]} for n in range(2)]
    dense_vectors(["a", "a"], vectors)
    for v in [vectors[:1], vectors[::-1], [vectors[0]] * 2,
              [vectors[0], {"index": 1, "vector": [True, 1]}],
              [vectors[0], {"index": 1, "vector": [0.1]}]]:
        expect_rejected(dense_vectors, ["a", "a"], v)
    final_transcript([{"type": "final", "text": "hello"}])
    expect_rejected(final_transcript, [{"type": "partial", "text": "hel"}])
    expect_rejected(final_transcript, [{"type": "final"}])

    line = {"text": "B", "polygon": [[0, 0], [1, 0], [1, 1]]}
    ocr("O01", {"frame": "page", "lines": [line]})
    ocr("O01", {"frame": "page", "lines": []})
    ocr("O03", {"text": "B"})
    expect_rejected(ocr, "O03", {"text": "B", "lines": []})
    for bad in [{"polygon": line["polygon"]}, {"text": "B", "polygon": [[0, 0], [1, 0]]}]:
        expect_rejected(ocr, "O01", {"frame": "page", "lines": [bad]})
    encode("E02", {"heads": {"dense": [[0.1]], "lexical": [{3: 1.0}]}})
    encode("E03", {"offsets": [0, 2, 2], "values": [[1], [2]]})
    encode("E04", {"provenance": [0, 1], "vectors": vectors})
    expect_rejected(encode, "E02", {"heads": {"dense": [[0.1]]}})
    for ix in [[0, True, 2], [0, 3, 2], [0, 1, 1]]:
        expect_rejected(encode, "E03", {"offsets": ix, "values": [[1], [2]]})
    expect_rejected(encode, "E04", {"provenance": [1, 0], "vectors": vectors})

    rank = [{"index": 1, "score": 0.9}, {"index": 0, "score": 0.2}, {"index": 2, "score": 0.2}]
    passages = ["Archive", "Room B", "Archive"]
    rerank(passages, rank)
    for bad in [[*rank[:2], rank[1]], [rank[0], rank[2], rank[1]],
                [*rank[:2], {"index": 2, "score": float("nan")}]]:
        expect_rejected(rerank, passages, bad)
    begin, ack, audio, final, silence = ({"type": t} for t in
                                         ["open", "ack", "audio", "final", "silence"])
    prefix = [begin, ack, audio]
    first, second = ({"type": "revision", "base": i} for i in range(2))
    speech_session([*prefix, first, second, final, end])
    speech_session([*prefix, silence, end])
    for seq in [[begin, audio, ack, final, end], [*prefix, second, final, end],
                [*prefix, first, first, final, end], [*prefix, final, first, end],
                [*prefix, final], [*prefix, end], [*prefix, final, end, end]]:
        expect_rejected(speech_session, seq)
    print("PASS  discovery and 7 operations, 28 exact bindings and selected semantic counterexamples")


if __name__ == "__main__":
    main()
