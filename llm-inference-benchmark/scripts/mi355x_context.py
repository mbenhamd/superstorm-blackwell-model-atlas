"""Generate opt-in MI355X long-context candidates from the reviewed shortlist.

This command deliberately writes a separate campaign file.  It never mutates
the reviewed campaign or shortlist, and its generated rows are marked pending
until memory and tokenizer preflight has been completed.
"""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

from apps.engine.constants import PROJECT_ROOT
from apps.engine.domains.campaigns.profiles import load_campaign_profiles

DEFAULT_SHORTLIST = PROJECT_ROOT / "config" / "campaigns" / "mi355x_priority.csv"
DEFAULT_CAMPAIGN = PROJECT_ROOT / "config" / "campaigns" / "mi355x.csv"
DEFAULT_OUTPUT = PROJECT_ROOT / "config" / "campaigns" / "mi355x_context_optin.csv"
DEFAULT_CONTEXT_CAP = 163_840
_SHORTLIST_FIELDS = ("id", "rationale", "source_url")
_CAMPAIGN_FIELDS = (
    "id",
    "scope",
    "key",
    "repo",
    "revision",
    "engine",
    "image",
    "tp",
    "context_cap",
    "max_sequences",
    "entrypoint",
    "args_json",
    "env_json",
    "preview",
    "notes",
)


def _positive_cap(value: str) -> int:
    try:
        cap = int(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("context cap must be an integer") from exc
    if cap < 1:
        raise argparse.ArgumentTypeError("context cap must be positive")
    return cap


def _read_shortlist(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        if tuple(reader.fieldnames or ()) != _SHORTLIST_FIELDS:
            raise ValueError(f"shortlist must have fields {', '.join(_SHORTLIST_FIELDS)}")
        rows = list(reader)
    if not rows or len({row["id"] for row in rows}) != len(rows):
        raise ValueError("shortlist must contain unique, non-empty profile ids")
    return rows


def _replace_context_arg(args: list[str], engine: str, cap: int, profile_id: str) -> list[str]:
    flag = "--context-length" if engine == "sglang" else "--max-model-len"
    matches = [index for index, value in enumerate(args) if value == flag]
    if len(matches) != 1 or matches[0] + 1 >= len(args):
        raise ValueError(f"{profile_id}: expected one {flag} argument")
    result = list(args)
    result[matches[0] + 1] = str(cap)
    return result


def generate(
    *,
    shortlist_path: Path = DEFAULT_SHORTLIST,
    campaign_path: Path = DEFAULT_CAMPAIGN,
    output_path: Path = DEFAULT_OUTPUT,
    context_cap: int = DEFAULT_CONTEXT_CAP,
) -> tuple[dict[str, str], ...]:
    """Generate long-context rows and return them without scheduling anything."""
    if type(context_cap) is not int or context_cap <= 0:
        raise ValueError("context cap must be a positive integer")
    if output_path.resolve() in {shortlist_path.resolve(), campaign_path.resolve()}:
        raise ValueError("output must be separate from the input files")
    shortlist = _read_shortlist(shortlist_path)
    source_profiles = {
        profile.profile_id: profile for profile in load_campaign_profiles(campaign_path)
    }
    missing = [row["id"] for row in shortlist if row["id"] not in source_profiles]
    if missing:
        raise ValueError(f"shortlist profile(s) absent from campaign: {', '.join(missing)}")

    rows: list[dict[str, str]] = []
    for selected in shortlist:
        source_id = selected["id"]
        profile = source_profiles[source_id]
        if profile.context_cap is None:
            raise ValueError(f"{source_id}: source context cap is missing")
        if profile.context_cap >= context_cap:
            continue
        raw: dict[str, str] = {field: str(profile.raw.get(field, "")) for field in _CAMPAIGN_FIELDS}
        candidate_id = f"{source_id}-LC{context_cap}"
        raw.update(
            {
                "id": candidate_id,
                "scope": "context opt-in",
                "context_cap": str(context_cap),
                "args_json": json.dumps(
                    _replace_context_arg(
                        list(profile.args), profile.engine_family, context_cap, source_id
                    ),
                    separators=(",", ":"),
                ),
                "preview": "opt-in long-context candidate; preflight required",
                "notes": (
                    f"source_profile_id={source_id}; pending preflight; opt-in only; "
                    "run memory and tokenizer preflight before enqueue"
                ),
            }
        )
        raw["source_profile_id"] = source_id
        raw["opt_in"] = "true"
        rows.append(raw)
    if not rows:
        raise ValueError("no source profile has a smaller context cap than the requested cap")
    if len({row["id"] for row in rows}) != len(rows):
        raise ValueError("generated profile id collision")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    fields = (*_CAMPAIGN_FIELDS, "source_profile_id", "opt_in")
    with output_path.open("x", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows({field: row.get(field, "") for field in fields} for row in rows)
    return tuple(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--shortlist", type=Path, default=DEFAULT_SHORTLIST)
    parser.add_argument("--campaign", type=Path, default=DEFAULT_CAMPAIGN)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--context-cap", type=_positive_cap, default=DEFAULT_CONTEXT_CAP)
    args = parser.parse_args()
    rows = generate(
        shortlist_path=args.shortlist,
        campaign_path=args.campaign,
        output_path=args.output,
        context_cap=args.context_cap,
    )
    print(f"generated {len(rows)} opt-in candidates at {args.output}")


if __name__ == "__main__":
    main()
