#!/usr/bin/env python3
"""Check one last-use rule over finite, once-only event orders. Python 3.9+."""
import argparse
import itertools
import json
import string


def evaluate(events, wait, edges):
    """Treat every legal sequence as one case, with no probability attached."""
    total = early = 0
    witness = None
    for order in itertools.permutations(events):
        position = {event: i for i, event in enumerate(order, 1)}
        if any(position[a] >= position[b] for a, b in edges):
            continue
        total += 1
        release = max(position[event] for event in wait)
        if release < len(events):
            early += 1
            if witness is None:
                witness = dict(order="".join(order), release_after=release,
                               missing="".join(order[release:]))
    if not total:
        raise ValueError("the ordering constraints are inconsistent")
    return dict(events=events, wait=wait, before=edges, orders=total,
                early=early, witness=witness)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--events", default="XGDP", help="all required signals, each once")
    parser.add_argument("--wait", default="XG", help="signals the candidate actually waits for")
    parser.add_argument("--before", action="append", default=[], metavar="AB",
                        help="require A before B (repeatable)")
    parser.add_argument("--strict", action="store_true", help="exit 1 for any early release")
    args = parser.parse_args()
    if not 1 <= len(args.events) <= 8 or not set(args.events) <= set(string.ascii_uppercase):
        parser.error("use 1 to 8 distinct uppercase ASCII letters")
    if len(set(args.events)) != len(args.events):
        parser.error("duplicate signal in --events")
    if not args.wait or not set(args.wait) <= set(args.events) or len(set(args.wait)) != len(args.wait):
        parser.error("--wait must be a nonempty subset with no duplicates")
    for pair in args.before:
        if len(pair) != 2 or pair[0] == pair[1] or not set(pair) <= set(args.events):
            parser.error("each --before must be two distinct letters from --events")
    try:
        result = evaluate(args.events, args.wait, args.before)
    except ValueError as exc:
        parser.error(str(exc))
    print(json.dumps(result, sort_keys=True))
    return int(args.strict and result["early"] > 0)


if __name__ == "__main__":
    raise SystemExit(main())
