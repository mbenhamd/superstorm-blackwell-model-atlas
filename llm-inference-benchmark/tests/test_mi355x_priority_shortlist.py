"""Contract checks for the reviewed MI355X recipe shortlist."""

from __future__ import annotations

import csv
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).parents[1]
CAMPAIGN = ROOT / "config" / "campaigns" / "mi355x.csv"
PRIORITY = ROOT / "config" / "campaigns" / "mi355x_priority.csv"


def _read(path: Path) -> list[dict[str, str]]:
    with path.open(newline="") as handle:
        return list(csv.DictReader(handle))


def test_priority_shortlist_covers_each_eligible_weight_once() -> None:
    campaign = _read(CAMPAIGN)
    priority = _read(PRIORITY)
    by_id = {row["id"]: row for row in campaign}
    assert len(priority) == len({row["id"] for row in priority})
    assert {row["id"] for row in priority} <= set(by_id)

    groups: defaultdict[tuple[str, str], list[dict[str, str]]] = defaultdict(list)
    for row in campaign:
        groups[(row["repo"], row["revision"])].append(row)

    eligible = {
        identity
        for identity, rows in groups.items()
        if not {row["engine"] for row in rows} <= {"max"}
    }
    selected = {(by_id[row["id"]]["repo"], by_id[row["id"]]["revision"]) for row in priority}
    assert selected == eligible
    assert len(priority) == len(selected)


def test_priority_shortlist_is_recipe_only_and_excludes_removed_models() -> None:
    assert set(_read(PRIORITY)[0]) == {"id", "rationale", "source_url"}
    for row in _read(PRIORITY):
        rationale = row["rationale"].lower()
        assert "dataset" not in rationale
        assert "glm-5.2" not in rationale
        assert "inkling" not in rationale
        assert "flash-next" not in rationale
    assert all(row["source_url"].startswith(("https://",)) for row in _read(PRIORITY))


def test_model_card_links_point_to_the_selected_weights_and_revision() -> None:
    by_id = {row["id"]: row for row in _read(CAMPAIGN)}
    for entry in _read(PRIORITY):
        row = by_id[entry["id"]]
        source = entry["source_url"]
        if source.startswith("https://huggingface.co/"):
            root = f"https://huggingface.co/{row['repo']}"
            assert source in {
                f"{root}/blob/{row['revision']}/README.md",
                f"{root}/tree/{row['revision']}",
            }
