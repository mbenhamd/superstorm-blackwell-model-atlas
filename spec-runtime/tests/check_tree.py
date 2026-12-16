#!/usr/bin/env python3
"""Check repository content from a checkout or an extracted design archive."""
from collections import defaultdict
import csv
from hashlib import sha256
from pathlib import Path
import re
import subprocess
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]


def inventory():
    if (ROOT / ".git").exists():
        tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT)
        return {ROOT / n.decode("utf-8") for n in tracked.split(b"\0") if n}
    return {p for p in ROOT.rglob("*") if p.is_file()
            and p.name != ".DS_Store" and "__pycache__" not in p.parts
            and not p.is_relative_to(ROOT / "formal/.lake")}


def check(condition, message):
    if not condition:
        raise ValueError(message)


OWNERS = {"adapters", "apps", "collectives", "deploy", "engineering",
          "include", "lib", "providers", "tasks"}


def owner_paths(files):
    """Check current owner documents without constraining proposed CMake target paths."""
    present = set()
    for path in files:
        name = path.relative_to(ROOT)
        if name.suffix.casefold() != ".md":
            continue
        check(name.parts[0].casefold() not in OWNERS, f"misplaced owner document {name}")
        if len(name.parts) > 2 and name.parts[0] == "runtime":
            present.add(name.parts[1])
    check(OWNERS <= present, f"missing runtime documentation for {sorted(OWNERS - present)}")


def main():
    files = inventory()
    owner_paths(files)
    # A new owner document outside runtime must fail even with a valid incoming link.
    extra = ROOT / "providers/independent-probe.md"
    try:
        owner_paths(files | {extra})
    except ValueError as exc:
        check(str(exc) == "misplaced owner document providers/independent-probe.md", str(exc))
    else:
        raise ValueError("unscoped owner document accepted")
    edges, seen = defaultdict(set), {}
    documents = 0
    for p in sorted(files):
        name = p.relative_to(ROOT)
        check(p.resolve() == p and p.is_file(), f"missing or indirect file {name}")
        data = p.read_bytes()
        check(data.strip(), f"empty file {name}")
        digest = sha256(data).digest()
        check(digest not in seen, f"duplicate files {name} and {seen.get(digest)}")
        seen[digest] = name
        if p.suffix == ".csv":
            with p.open(encoding="utf-8", newline="") as stream:
                header, *rows = csv.reader(stream, strict=True)
            check(header and rows and len(set(header)) == len(header), f"invalid CSV {name}")
            check(all(len(row) == len(header) for row in rows), f"ragged CSV {name}")
            check(len(set(map(tuple, rows))) == len(rows), f"repeated CSV entry in {name}")
        if p.suffix != ".md":
            continue
        documents += 1
        text = data.decode("utf-8")
        check(text.count("```") % 2 == 0, f"unclosed fence {name}")
        prose = re.sub(r"```.*?```", "", text, flags=re.S)
        check(len(re.findall(r"^# ", prose, re.M)) == 1, f"document title {name}")
        check(not re.search(r"^(?:<<<<<<< |>>>>>>> |(?:Previous|Next) \d\d\.\d\d)|"
                            r"\b(?:TODO|FIXME)\b|/workspace/|\ue200", prose, re.M),
              f"unfinished reference in {name}")
        for literal in re.findall(r"`([a-z]+/[\w./-]+\.md)`", prose):
            # Migration examples in the map intentionally show the old path.
            if literal.split("/", 1)[0] in OWNERS and name != Path("runtime/README.md"):
                check(ROOT / literal in files, f"stale document path in {name}: {literal}")
        for href in re.findall(r"\]\(([^)]+)\)", prose):
            link = urlsplit(href)
            if link.scheme:
                check(link.scheme == "https" and link.hostname, f"invalid URL in {name} {href}")
                continue
            dst = (p.parent / unquote(link.path)).resolve() if link.path else p
            check(not link.netloc and dst in files, f"broken link in {name} {href}")
            edges[p].add(dst)
    pending, visited = {ROOT / "README.md"}, set()
    while pending:
        p = pending.pop()
        visited.add(p)
        pending.update(edges[p] - visited)
    check(files == visited, "unreachable " + ", ".join(str(p.relative_to(ROOT))
                                                       for p in sorted(files - visited)))
    print(f"PASS {len(files)} distinct files, {documents} Markdown documents, "
          "local links, reachability and CSV structure")


if __name__ == "__main__":
    main()
