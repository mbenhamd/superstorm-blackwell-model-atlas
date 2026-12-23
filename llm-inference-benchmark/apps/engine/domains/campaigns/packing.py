"""Plan hors ligne des contrôles MI355X, sans réservation de GPU."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from apps.engine.constants import GPU_GRID_ROWS
from apps.engine.domains.campaigns.profiles import CampaignProfile, workload_issues
from apps.engine.models.dataset import Dataset

_WIDTHS = (8, 4, 2, 1)


def _priority(profile: CampaignProfile) -> tuple[int, str]:
    if profile.profile_id in ("MI-001", "MI-102"):
        return (0, profile.profile_id)
    if profile.scope in ("first pass", "publisher control"):
        return (1, profile.profile_id)
    return (2, profile.profile_id)


def _minimum_groups(widths: list[int], capacity: int) -> int:
    """Chaque groupe offre au plus floor(capacité / k) blocs de largeur k."""
    bounds = []
    for k in _WIDTHS:
        blocks = capacity // k
        if blocks:
            demand = sum(width // k for width in widths)
            bounds.append((demand + blocks - 1) // blocks)
    return max(bounds)


def campaign_plan(
    profiles: Sequence[CampaignProfile],
    registry: Mapping[str, Dataset],
    dataset: str,
    *,
    gpus: int = GPU_GRID_ROWS,
    only: Sequence[str] | None = None,
    done: Sequence[str] = (),
    fill_with: str | None = None,
    isolated: bool = False,
) -> dict[str, Any]:
    """Minimise les groupes à durée unitaire, puis remplit les places résiduelles.

    Les largeurs sont divisibles entre elles. Une fois les blocs plus larges
    placés, chaque bloc k consomme exactement une des places de taille k.
    Le placement décroissant atteint donc la borne, y compris à 3, 5, 6 ou 7 GPU.
    """
    if type(gpus) is not int or not 1 <= gpus <= GPU_GRID_ROWS:
        raise ValueError(f"capacité attendue entre 1 et {GPU_GRID_ROWS} GPU")
    if dataset not in registry or (fill_with is not None and fill_with not in registry):
        raise ValueError("workload inconnu")
    if fill_with is not None and (isolated or fill_with == dataset):
        raise ValueError("le complément exige un autre workload et un plan partagé")
    lookup = {p.profile_id: p for p in profiles}
    selected = list(lookup) if only is None else list(only)
    if len(lookup) != len(profiles) or len(set(selected)) != len(selected):
        raise ValueError("profil dupliqué")
    unknown = (set(selected) | set(done)) - lookup.keys()
    if unknown:
        raise ValueError("profils inconnus : " + ", ".join(sorted(unknown)))
    excluded: dict[str, list[str]] = {}
    ready: list[CampaignProfile] = []
    for name in selected:
        p = lookup[name]
        if name in done:
            excluded[name] = ["déjà traité"]
        elif not p.ready:
            excluded[name] = [p.pending_reason]
        elif p.hardware != "MI355X" or p.tp not in _WIDTHS:
            raise ValueError(f"{name} : empreinte MI355X invalide")
        elif p.tp > gpus:
            excluded[name] = [f"TP{p.tp} > {gpus} GPU disponibles"]
        elif issues := workload_issues(p, dataset, registry[dataset]):
            excluded[name] = issues
        else:
            ready.append(p)

    ordered = sorted(ready, key=lambda p: (-(p.tp or 0), _priority(p)))
    groups: list[list[CampaignProfile]] = []
    remaining: list[int] = []
    for p in ordered:
        width = p.tp or 0
        index = len(groups)
        if not isolated:
            index = next((i for i, free in enumerate(remaining) if free >= width), index)
        if index == len(groups):
            groups.append([])
            remaining.append(gpus)
        groups[index].append(p)
        remaining[index] -= width

    widths = [p.tp or 0 for p in ready]
    lower_bound = len(ready) if isolated else _minimum_groups(widths, gpus)
    if len(groups) != lower_bound:
        raise RuntimeError("plan de campagne non optimal")
    # Reporter les groupes incomplets pour pouvoir y glisser un second
    # workload déjà qualifié. Donner la priorité aux témoins de chaque famille.
    groups.sort(
        key=lambda group: (
            -sum(p.tp or 0 for p in group) if not isolated else 0,
            max(_priority(p) for p in group),
        )
    )

    # Un complément n'est proposé qu'après le premier passage de ce profil.
    # Chaque couple (profil, workload) apparaît au plus une fois.
    available: set[str] = set()
    waves: list[dict[str, Any]] = []
    used = 0
    for col, group in enumerate(groups):
        jobs: list[dict[str, Any]] = []
        row = 0
        for p in group:
            jobs.append(_job(p, dataset, row, col))
            row += p.tp or 0
        if fill_with and row < gpus:
            for p in ordered:
                if p.profile_id not in available or (p.tp or 0) > gpus - row:
                    continue
                if workload_issues(p, fill_with, registry[fill_with]):
                    continue
                jobs.append(_job(p, fill_with, row, col))
                available.remove(p.profile_id)
                row += p.tp or 0
        available.update(p.profile_id for p in group)
        waves.append({"wave": col + 1, "used": row, "free": gpus - row, "jobs": jobs})
        used += row
    return {
        "dataset": dataset,
        "gpus": gpus,
        "isolated": isolated,
        "primary_runs": len(ready),
        "extra_runs": sum(len(w["jobs"]) for w in waves) - len(ready),
        "minimum_waves": lower_bound,
        "primary_slots": sum(widths),
        "used_slots": used,
        "total_slots": len(groups) * gpus,
        "waves": waves,
        "excluded": excluded,
    }


def _job(p: CampaignProfile, dataset: str, row: int, col: int) -> dict[str, Any]:
    return {
        "profile": p.profile_id,
        "dataset": dataset,
        "repo": p.repo,
        "engine": p.engine,
        "tp": p.tp,
        "grid_row": row,
        "grid_col": col,
        "context": p.context_cap,
        "recipe_sha256": p.launch_digest,
    }
