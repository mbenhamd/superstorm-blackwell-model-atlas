#!/usr/bin/env python3
"""Check publisher labels and a synthetic rights-to-artifact join. Grants are invented."""
import argparse
import csv
from dataclasses import dataclass, fields, replace
import json
from pathlib import Path
import re
from urllib.request import urlopen


FLEET = Path(__file__).resolve().parents[1] / "models/fleet"
COLUMNS = ["id", "repository", "observed_tree_commit", "card_license", "rights_review", "source"]


def require(test, message):
    if not test:
        raise ValueError(message)


def table(file):
    with (FLEET / file).open(encoding="utf-8", newline="") as stream:
        return list(csv.DictReader(stream, strict=True))


def bind(catalog, cards):
    checkpoints = {row["id"]: row for row in catalog}
    require(len(checkpoints) == len(catalog) == len(cards) == 23, "incomplete catalog")
    remaining = set(checkpoints)
    expected = ["mit"] * 4 + ["other"] * 4 + ["mit"] * 3 + ["apache-2.0"] * 5
    expected += ["other", "other", "absent", "apache-2.0", "apache-2.0", "other", "apache-2.0"]
    for row in cards:
        i = row["id"]
        require(list(row) == COLUMNS and i in remaining, "malformed or duplicate card")
        remaining.remove(i)
        name, sha = row["repository"], row["observed_tree_commit"]
        require((name, sha) == (checkpoints[i]["repository"], checkpoints[i]["observed_tree_commit"]),
                "different source revision")
        require(re.fullmatch(r"[a-zA-Z0-9._-]+/[a-zA-Z0-9._-]+", name)
                and re.fullmatch(r"[0-9a-f]{40}", sha), "bad source identity")
        require(row["source"] == f"https://huggingface.co/api/models/{name}/revision/{sha}",
                "unexpected source")
        require(row["card_license"] == expected[int(i) - 1], "review label drift")
        require(row["rights_review"] == "pending", "no grant in design snapshot")


def online(row):
    with urlopen(row["source"], timeout=45) as stream:
        raw = json.load(stream)
    require(raw["id"] == row["repository"] and raw["sha"] == row["observed_tree_commit"],
            "online revision changed")
    label = (raw.get("cardData") or {}).get("license")
    require((label if label is not None else "absent") == row["card_license"],
            f"publisher label changed for {row['id']}")


@dataclass(frozen=True)
class Use:
    # Each nonempty reference stands for an immutable, authenticated evidence key.
    artifact: str
    processor: str
    lineage: str
    profile_revision: str
    scope: str
    purpose: str


@dataclass(frozen=True)
class Decision:
    use: Use
    approved: bool
    expires: int


def cleared(current, target, now, held):
    """Only one prerequisite to qualification. Never enables discovery by itself."""
    return (not held and all(getattr(target, f.name) for f in fields(target))
            and current is not None and current.approved is True
            and current.use == target and type(now) is type(current.expires) is int
            and 0 <= now < current.expires)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--online", action="store_true", help="compare pinned public card metadata")
    args = parser.parse_args()
    catalog, cards = table("checkpoints.csv"), table("card-licenses.csv")
    bind(catalog, cards)
    for field, value in (("id", "02"), ("observed_tree_commit", "0" * 40),
                         ("card_license", "absent"), ("source", "other"), ("rights_review", "approved")):
        try:
            bind(catalog, [{**cards[0], field: value}, *cards[1:]])
        except ValueError:
            continue
        raise RuntimeError(f"accepted changed card field {field}")
    target = Use("digest-1", "processor-A", "lineage-A", "profile-v1", "scope-1", "pilot")
    valid = Decision(target, True, 10)
    require(cleared(valid, target, 9, False), "unreachable positive control")
    for grant, t, hold in [(None, 9, False), (valid, 10, False), (valid, 9, True),
                           (replace(valid, approved=False), 9, False)]:
        require(not cleared(grant, target, t, hold), "stale or absent evidence")
    for f in fields(target):
        altered = replace(target, **{f.name: "different"})
        require(not cleared(valid, altered, 9, False), f"stale {f.name}")
        empty = replace(target, **{f.name: ""})
        require(not cleared(replace(valid, use=empty), empty, 9, False), f"empty {f.name}")
    if args.online:
        for row in cards:
            online(row)
    mode = "online" if args.online else "offline"
    print(f"PASS  {mode} card labels for {len(cards)} revisions, 5 drift cases, synthetic scope checks. No rights granted.")


if __name__ == "__main__":
    main()
