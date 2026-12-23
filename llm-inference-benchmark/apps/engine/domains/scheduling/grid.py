"""Géométrie du tableau de banc : une grille de GPU, pas un axe temporel.

Le nœud est rendu comme ``grid_rows`` lignes (huit dans la fixture de
référence) et un nombre non borné de colonnes de chaîne. Une carte occupe
``gpu_footprint`` lignes contiguës dans UNE seule colonne. La colonne est une
position dans la chaîne, pas une durée : une carte peut démarrer dès que toutes
les cartes des colonnes précédentes qui partagent une de ses lignes ont quitté
la grille. Deux cartes de lignes disjointes peuvent donc démarrer en parallèle.

Une carte terminale (``FAILED``, ``CANCELLED``, ou sans état d'exécution) ne
retient aucun GPU. Une carte ``DONE`` est également terminale, même si son
``execution_state`` n'a pas encore été remis à ``None`` par le consommateur.

Les fonctions de ce module sont pures : elles ne lisent ni la base, ni le
système de fichiers, et ne modifient jamais les cartes reçues. Les cartes
peuvent être des modèles pydantic ou des mappings ; les copies renvoyées
conservent le type d'origine quand il sait se copier.
"""

from __future__ import annotations

import copy
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from apps.engine.constants import GPU_GRID_ROWS
from apps.engine.domains.exceptions import CardRuleViolation, GpuParallelismConfigError
from apps.engine.models.bench_card import BenchCardStatus, ExecutionState

__all__ = [
    "GPU_GRID_ROWS",
    "TERMINAL_PIPELINE_STATES",
    "gpu_footprint_of_metadata",
    "insertion_shifts",
    "overlapping_blocks",
    "placed_cards",
    "predecessors_finished",
    "validate_cell_bounds",
    "validate_placement",
]

TERMINAL_PIPELINE_STATES = frozenset({ExecutionState.FAILED, ExecutionState.CANCELLED, None})

_IN_FLIGHT_STATES = frozenset({ExecutionState.DEPLOYING, ExecutionState.BENCHING})


def _field(value: Any, name: str, default: Any = None) -> Any:
    """Lit un champ sur un modèle pydantic ou un mapping."""
    if isinstance(value, Mapping):
        return value.get(name, default)
    return getattr(value, name, default)


def _as_positive_int(value: Any, label: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise CardRuleViolation(f"{label} doit être un entier, reçu {value!r}")
    if value < 1:
        raise CardRuleViolation(f"{label} doit être strictement positif, reçu {value!r}")
    return value


def _as_grid_rows(grid_rows: Any) -> int:
    if isinstance(grid_rows, bool) or not isinstance(grid_rows, int) or grid_rows < 1:
        raise CardRuleViolation(f"le nombre de lignes de grille est invalide : {grid_rows!r}")
    return grid_rows


def _resolve_grid_rows(grid_rows: int | None) -> int:
    """Résout la capacité à l'appel, pour que la configuration reste mutable."""
    return _as_grid_rows(GPU_GRID_ROWS if grid_rows is None else grid_rows)


def _is_card_collection(value: Any) -> bool:
    return isinstance(value, Sequence) and not isinstance(value, (str, bytes, Mapping))


def _state_of(card: Any) -> Any:
    state = _field(card, "execution_state", None)
    return getattr(state, "value", state)


def _is_done(card: Any) -> bool:
    status = _field(card, "status", None)
    return getattr(status, "value", status) == BenchCardStatus.DONE.value


def is_terminal(card: Any) -> bool:
    """Vrai si la carte ne retient plus de GPU."""
    state = _field(card, "execution_state", None)
    return (
        state in TERMINAL_PIPELINE_STATES
        or _state_of(card) in {"failed", "cancelled"}
        or _is_done(card)
    )


def _is_in_flight(card: Any) -> bool:
    state = _field(card, "execution_state", None)
    return state in _IN_FLIGHT_STATES or _state_of(card) in {"deploying", "benching"}


def _row_of(card: Any) -> int | None:
    value = _field(card, "grid_row", None)
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _col_of(card: Any) -> int | None:
    value = _field(card, "grid_col", None)
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _footprint_of(card: Any, default: int | None = None) -> int:
    value = _field(card, "gpu_footprint", default)
    if value is None:
        raise CardRuleViolation("la carte ne déclare pas gpu_footprint")
    return _as_positive_int(value, "gpu_footprint")


def _card_identity(card: Any) -> Any:
    identity = _field(card, "id", None)
    return identity if identity is not None else id(card)


def _row_span(card: Any) -> tuple[int, int] | None:
    row = _row_of(card)
    if row is None:
        return None
    return row, row + _footprint_of(card)


def _rows_overlap(first: Any, second: Any) -> bool:
    first_span = _row_span(first)
    second_span = _row_span(second)
    if first_span is None or second_span is None:
        return False
    return max(first_span[0], second_span[0]) < min(first_span[1], second_span[1])


def _same_board(first: Any, second: Any) -> bool:
    """Ne compare que des cartes du même tableau quand le champ existe."""
    first_board = _field(first, "board", None)
    second_board = _field(second, "board", None)
    if first_board is None or second_board is None:
        return True
    return getattr(first_board, "value", first_board) == getattr(
        second_board, "value", second_board
    )


def _with_grid(card: Any, grid_row: int, grid_col: int) -> Any:
    """Copie une carte avec une nouvelle position, sans muter l'originale."""
    if isinstance(card, Mapping):
        updated = dict(card)
        updated["grid_row"] = grid_row
        updated["grid_col"] = grid_col
        return updated
    model_copy = getattr(card, "model_copy", None)
    if callable(model_copy):
        return model_copy(update={"grid_row": grid_row, "grid_col": grid_col})
    cloned = copy.copy(card)
    try:
        cloned.grid_row = grid_row  # type: ignore[attr-defined]
        cloned.grid_col = grid_col  # type: ignore[attr-defined]
    except (AttributeError, TypeError):
        return card
    return cloned


def gpu_footprint_of_metadata(
    metadata: Any,
    *,
    grid_rows: int | None = None,
) -> int:
    """Empreinte d'un déploiement : ``num_gpus × max_system_replicas``.

    Les bras ne traversent jamais un nœud : une empreinte doit être une
    puissance de deux au plus égale au nombre de lignes de la grille.
    """
    rows = _resolve_grid_rows(grid_rows)
    num_gpus = _field(metadata, "num_gpus", None)
    replicas = _field(metadata, "max_system_replicas", 1)
    if num_gpus is None:
        raise GpuParallelismConfigError("num_gpus est obligatoire pour calculer l'empreinte")
    if replicas is None:
        replicas = 1
    footprint = _as_positive_int(num_gpus, "num_gpus") * _as_positive_int(
        replicas, "max_system_replicas"
    )
    capacity = min(rows, 8)
    if footprint > capacity:
        raise GpuParallelismConfigError(
            f"l'empreinte {footprint} dépasse la capacité de {capacity} lignes (out of bounds)"
        )
    if footprint & (footprint - 1):
        raise GpuParallelismConfigError(
            f"l'empreinte {footprint} n'est pas une puissance de deux (power of two)"
        )
    return footprint


def validate_cell_bounds(
    footprint: int,
    grid_row: int,
    grid_col: int,
    grid_rows: int | None = None,
) -> None:
    """Vérifie qu'un bloc tient dans la grille, sinon lève ``CardRuleViolation``."""
    rows = _resolve_grid_rows(grid_rows)
    size = _as_positive_int(footprint, "footprint")
    if size > rows:
        raise CardRuleViolation(f"l'empreinte {size} dépasse les {rows} lignes de la grille")
    if isinstance(grid_row, bool) or not isinstance(grid_row, int) or grid_row < 0:
        raise CardRuleViolation(f"grid_row doit être un entier positif ou nul, reçu {grid_row!r}")
    if isinstance(grid_col, bool) or not isinstance(grid_col, int) or grid_col < 0:
        raise CardRuleViolation(f"grid_col doit être un entier positif ou nul, reçu {grid_col!r}")
    if grid_row + size > rows:
        raise CardRuleViolation(
            f"le bloc de {size} lignes à partir de la ligne {grid_row} dépasse la grille de {rows}"
        )


def _placement_arguments(
    first: Any,
    args: tuple[Any, ...],
    *,
    card: Any,
    cards: Any,
    footprint: int | None,
    grid_row: int | None,
    grid_col: int | None,
) -> tuple[Any, Sequence[Any] | None, int, int, int]:
    """Normalise les formes d'appel courantes sans imposer un ordre fragile."""
    candidate = card
    collection = cards
    numbers: list[int] = []
    values = (first, *args)
    for value in values:
        if isinstance(value, bool):
            numbers.append(int(value))
        elif isinstance(value, int):
            numbers.append(value)
        elif _is_card_collection(value):
            if collection is None:
                collection = value
            elif candidate is None:
                candidate = value
        elif candidate is None:
            candidate = value
        elif collection is None:
            collection = [value]

    if footprint is not None or grid_row is not None or grid_col is not None:
        size = footprint if footprint is not None else _footprint_of(candidate)
        row = grid_row if grid_row is not None else _row_of(candidate)
        col = grid_col if grid_col is not None else _col_of(candidate)
        if row is None or col is None:
            raise CardRuleViolation("la carte n'est pas placée sur la grille")
        return candidate, collection, size, row, col
    if len(numbers) >= 3:
        size, row, col = numbers[-3], numbers[-2], numbers[-1]
    elif len(numbers) == 2:
        if candidate is None:
            raise CardRuleViolation("une carte est requise pour déduire l'empreinte")
        row, col = numbers
        size = _footprint_of(candidate)
    elif len(numbers) == 1:
        size, row, col = numbers[0], 0, 0
    else:
        if candidate is None:
            raise CardRuleViolation("validate_placement exige une carte ou une empreinte")
        size = _footprint_of(candidate)
        row = _row_of(candidate)
        col = _col_of(candidate)
        if row is None or col is None:
            raise CardRuleViolation("la carte n'est pas placée sur la grille")
    return candidate, collection, size, row, col


def validate_placement(
    first: Any = None,
    *args: Any,
    card: Any = None,
    cards: Sequence[Any] | None = None,
    footprint: int | None = None,
    grid_row: int | None = None,
    grid_col: int | None = None,
    grid_rows: int | None = None,
) -> None:
    """Valide une carte et son insertion dans la grille.

    Les formes acceptées sont ``validate_placement(card)``,
    ``validate_placement(card, grid_row, grid_col)``,
    ``validate_placement(cards, card, grid_row, grid_col)`` et la forme
    explicite ``validate_placement(cards, footprint, grid_row, grid_col)``.
    Un chevauchement avec un bloc en vol est refusé ; un chevauchement avec un
    bloc en attente est autorisé, car :func:`insertion_shifts` le décalera.
    """
    candidate, collection, size, row, col = _placement_arguments(
        first,
        args,
        card=card,
        cards=cards,
        footprint=footprint,
        grid_row=grid_row,
        grid_col=grid_col,
    )
    rows = _resolve_grid_rows(grid_rows)
    validate_cell_bounds(size, row, col, grid_rows=rows)
    if candidate is not None and _is_in_flight(candidate):
        raise CardRuleViolation("insertion refusée : la carte cible est déjà en vol (in flight)")
    if collection is None:
        return
    for other in overlapping_blocks(collection, size, row, col, grid_rows=rows):
        if candidate is not None and _card_identity(other) == _card_identity(candidate):
            continue
        if _is_in_flight(other):
            raise CardRuleViolation(
                "insertion refusée : un bloc en vol occupe déjà une des cellules visées (in flight)"
            )
    # La cascade peut rencontrer un bloc en vol qu'aucun chevauchement direct
    # ne révélait : le préflight doit refuser l'insertion complète.
    insertion_shifts(
        collection,
        footprint=size,
        grid_row=row,
        grid_col=col,
        grid_rows=rows,
        card=candidate,
    )


def overlapping_blocks(
    cards: Any,
    footprint: Any,
    grid_row: int | None = None,
    grid_col: int | None = None,
    grid_rows: int | None = None,
) -> list[Any]:
    """Cartes non terminales qui occupent une cellule du bloc proposé.

    Forme principale ``overlapping_blocks(cards, footprint, row, col)`` ;
    ``overlapping_blocks(card, cards)`` est également acceptée. Les colonnes
    sont sans borne à droite ; seule la verticale est bornée par
    ``grid_rows``. Les cartes terminales sont ignorées : leurs cellules sont
    libres même si le consommateur ne les a pas encore retirées du tableau.
    """
    rows = _resolve_grid_rows(grid_rows)
    if not _is_card_collection(cards):
        target = cards
        collection = footprint
        if not _is_card_collection(collection):
            raise CardRuleViolation("overlapping_blocks exige une collection de cartes")
        return overlapping_blocks(
            collection,
            target,
            grid_row,
            grid_col,
            rows,
        )
    if not isinstance(footprint, int) or isinstance(footprint, bool):
        target = footprint
        footprint = _footprint_of(target)
        grid_row = _row_of(target) if grid_row is None else grid_row
        grid_col = _col_of(target) if grid_col is None else grid_col
    size = _as_positive_int(footprint, "footprint")
    if isinstance(grid_row, bool) or not isinstance(grid_row, int) or grid_row < 0:
        raise CardRuleViolation(f"grid_row invalide : {grid_row!r}")
    if isinstance(grid_col, bool) or not isinstance(grid_col, int) or grid_col < 0:
        raise CardRuleViolation(f"grid_col invalide : {grid_col!r}")
    target = {"grid_row": grid_row, "grid_col": grid_col, "gpu_footprint": size}
    overlapping: list[Any] = []
    for card in cards:
        if is_terminal(card):
            continue
        row = _row_of(card)
        col = _col_of(card)
        if row is None or col is None or col != grid_col:
            continue
        if _rows_overlap(target, card):
            overlapping.append(card)
    return overlapping


def _shift_arguments(
    first: Any,
    args: tuple[Any, ...],
    *,
    card: Any,
    cards: Any,
    footprint: int | None,
    grid_row: int | None,
    grid_col: int | None,
) -> tuple[Any, Sequence[Any] | None, int, int, int]:
    """Normalise les formes ``(cards, card, row, col)`` et ``(card, cards)``."""
    candidate = card
    collection = cards
    numbers: list[int] = []
    for value in (first, *args):
        if isinstance(value, bool):
            continue
        if isinstance(value, int):
            numbers.append(value)
        elif _is_card_collection(value):
            if collection is None:
                collection = value
            elif candidate is None:
                candidate = value
        elif candidate is None:
            candidate = value
        elif collection is None:
            collection = [value]
    if footprint is not None or grid_row is not None or grid_col is not None:
        size = footprint if footprint is not None else _footprint_of(candidate)
        row = grid_row if grid_row is not None else _row_of(candidate)
        col = grid_col if grid_col is not None else _col_of(candidate)
        if row is None or col is None:
            raise CardRuleViolation("la carte n'est pas placée sur la grille")
        return candidate, collection, size, row, col
    if len(numbers) >= 3:
        size, row, col = numbers[-3], numbers[-2], numbers[-1]
    elif len(numbers) == 2:
        if candidate is None:
            raise CardRuleViolation("une carte est requise pour déduire l'empreinte")
        size, row, col = _footprint_of(candidate), numbers[0], numbers[1]
    elif len(numbers) == 1:
        size, row, col = numbers[0], 0, 0
    else:
        if candidate is None:
            raise CardRuleViolation("une carte ou une empreinte est requise")
        size = _footprint_of(candidate)
        row = _row_of(candidate)
        col = _col_of(candidate)
        if row is None or col is None:
            raise CardRuleViolation("la carte n'est pas placée sur la grille")
    return candidate, collection, size, row, col


def insertion_shifts(
    first: Any = None,
    *args: Any,
    card: Any = None,
    cards: Sequence[Any] | None = None,
    footprint: int | None = None,
    grid_row: int | None = None,
    grid_col: int | None = None,
    grid_rows: int | None = None,
) -> list[Any]:
    """Calcule les copies des blocs à décaler pour insérer une cible.

    Chaque bloc en attente qui chevauche la cible recule d'une colonne ; le
    décalage se propage aux blocs qu'il rencontre à sa nouvelle position. Un
    bloc en vol refuse l'insertion (l'API le traduira en 409). Un bloc bloqué
    est décalé comme les autres et conserve son drapeau ``blocked``. Les
    lignes ne changent jamais et aucune colonne n'est bornée à droite.
    """
    rows = _resolve_grid_rows(grid_rows)
    candidate, collection, size, row, col = _shift_arguments(
        first,
        args,
        card=card,
        cards=cards,
        footprint=footprint,
        grid_row=grid_row,
        grid_col=grid_col,
    )
    validate_cell_bounds(size, row, col, grid_rows=rows)
    target_id = _card_identity(candidate) if candidate is not None else None
    shifted: dict[Any, Any] = {}
    pending: list[tuple[Any, int, int, int]] = [(candidate, size, row, col)]
    board = collection if collection is not None else []

    while pending:
        current, current_size, current_row, current_col = pending.pop(0)
        for other in overlapping_blocks(
            board, current_size, current_row, current_col, grid_rows=rows
        ):
            other_id = _card_identity(other)
            if target_id is not None and other_id == target_id:
                continue
            if other_id in shifted:
                continue
            if _is_in_flight(other):
                raise CardRuleViolation(
                    "insertion refusée : un bloc en vol ne peut pas être décalé (in flight)"
                )
            new_col = _col_of(other)
            other_row = _row_of(other)
            if new_col is None or other_row is None:
                continue
            moved = _with_grid(other, other_row, new_col + 1)
            shifted[other_id] = moved
            pending.append((moved, _footprint_of(moved), other_row, new_col + 1))
    return list(shifted.values())


def placed_cards(cards: Iterable[Any]) -> list[Any]:
    """Cartes effectivement sur la grille et non terminales, dans l'ordre reçu."""
    placed: list[Any] = []
    for card in cards:
        if is_terminal(card):
            continue
        if _row_of(card) is None or _col_of(card) is None:
            continue
        placed.append(card)
    return placed


def predecessors_finished(card: Any, cards: Sequence[Any]) -> bool:
    """Règle de démarrage du répartiteur.

    Toutes les cartes non terminales d'une colonne strictement antérieure qui
    partagent une ligne avec ``card`` doivent avoir quitté la grille. Les cartes
    des colonnes suivantes, les cartes terminales et les lignes disjointes ne
    bloquent pas le démarrage. Une carte non placée ne peut pas démarrer.
    """
    if _row_of(card) is None or _col_of(card) is None:
        return False
    if is_terminal(card):
        return False
    target_col = _col_of(card)
    if target_col is None:
        return False
    for other in placed_cards(cards):
        if _card_identity(other) == _card_identity(card):
            continue
        if not _same_board(card, other):
            continue
        other_col = _col_of(other)
        if other_col is None or other_col >= target_col:
            continue
        if _rows_overlap(card, other):
            return False
    return True
