#!/usr/bin/env python3
"""Check an independently maintained reviewer allowlist against GitHub review pages."""
import argparse
import json
import re
import sys


def approved(pages, sha, author, allowed):
    if not re.fullmatch(r"[a-f0-9]{40}", sha) or not re.fullmatch(r"[1-9]\d*", author):
        return False
    ids = {x.strip() for x in allowed.split(",")}
    if not ids or not all(re.fullmatch(r"[1-9]\d*", x) for x in ids):
        return False
    ids.discard(author)
    latest = {}
    for page in pages:
        for record in page:
            user = record["user"] or {}
            uid = str(user.get("id", ""))
            if user.get("type") != "User" or uid not in ids:
                continue
            if record["state"] in {"APPROVED", "CHANGES_REQUESTED", "DISMISSED"}:
                latest[uid] = (record["state"], record.get("commit_id"))
    return ("APPROVED", sha) in latest.values() and all(
        state != "CHANGES_REQUESTED" for state, _ in latest.values())


def controls():
    head = "b" * 40
    valid = {"user": {"id": 2, "type": "User"}, "state": "APPROVED", "commit_id": head}
    def check(pages, expect, author="1", allow="2,3"):
        if approved(pages, head, author, allow) != expect:
            raise ValueError(f"review policy failed on {pages}")
    check([[valid]], True)
    check([[valid]], False, author="2")
    check([[valid]], False, allow="")
    check([[valid]], False, allow="3")
    check([], False)
    check([[dict(valid, commit_id="c" * 40)]], False)
    check([[dict(valid, user={"id": 2, "type": "Bot"})]], False)
    check([[valid], [dict(valid, state="DISMISSED")]], False)
    check([[valid], [dict(valid, state="CHANGES_REQUESTED", user={"id": 3, "type": "User"})]], False)
    check([[dict(valid, state="CHANGES_REQUESTED")], [valid]], True)
    print("PASS  ten independent-review policy fixtures")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test", action="store_true")
    p.add_argument("--head", default="")
    p.add_argument("--author", default="")
    p.add_argument("--reviewers", default="")
    args = p.parse_args()
    if args.self_test:
        controls()
    elif not approved(json.load(sys.stdin), args.head, args.author, args.reviewers):
        sys.exit("Independent approval from the configured reviewers on the exact head is missing")
    else:
        print("PASS  independent approval recorded for", args.head)
