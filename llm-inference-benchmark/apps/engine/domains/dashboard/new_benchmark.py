"""Charge utile du kanban « New benchmark ».

Les cartes persistées (032) sont exposées telles quelles, augmentées des
fenêtres d'affichage calculées depuis les horodatages du pipeline. Les
requêtes de création et de déplacement valident les axes de la grille et
refusent les corrections d'identité qui viseraient le nom servi ou la cible.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import date, datetime
from typing import Any

from pydantic import AliasChoices, BaseModel, ConfigDict, Field, field_validator, model_validator

from apps.engine.models.bench_card import BenchBoardName, BenchCard, BenchCardStatus, ExecutionState
from apps.engine.models.bench_progress import BenchProgressReport
from apps.engine.models.early_stop_settings import EarlyStopMode, EarlyStopSettings
from apps.engine.models.sustainable_throughput import SloPreset, build_slo_presets

__all__ = [
    "BenchCardFlagsRequest",
    "BenchCardPayload",
    "CreateBenchCardRequest",
    "DisplayWindow",
    "MoveBenchCardRequest",
    "NewBenchmarkPageData",
    "build_bench_card_payload",
    "build_new_benchmark_page_data",
    "card_display_windows",
]

_REFUSED_OVERRIDE_KEYS = frozenset({"served_model_name", "target"})


class DisplayWindow(BaseModel):
    """Fenêtre temporelle affichable d'une carte."""

    model_config = ConfigDict(extra="allow")

    start: str | None = None
    end: str | None = None
    label: str = ""

    def __getitem__(self, key: str | int) -> Any:
        if key == 0:
            return self.start
        if key == 1:
            return self.end
        return getattr(self, str(key))

    def __iter__(self) -> Any:
        yield self.start
        yield self.end

    def __eq__(self, other: object) -> bool:
        if isinstance(other, Mapping):
            return self.model_dump() == dict(other)
        if isinstance(other, tuple):
            return (self.start, self.end) == other
        return super().__eq__(other)

    @property
    def duration_seconds(self) -> float | None:
        if not self.start or not self.end:
            return None
        try:
            start = datetime.fromisoformat(self.start)
            end = datetime.fromisoformat(self.end)
        except ValueError:
            return None
        return end.timestamp() - start.timestamp()


class BenchCardPayload(BaseModel):
    """Une carte du tableau, sérialisable par l'API."""

    model_config = ConfigDict(extra="allow")

    id: Any = None
    slug: str = ""
    manifest_path: str = ""
    status: BenchCardStatus = BenchCardStatus.SCHEDULED
    position: int = 0
    board: BenchBoardName = BenchBoardName.BENCH
    datasets: list[str] = Field(default_factory=list)
    gpu_footprint: int = 1
    metadata_overrides: dict[str, Any] = Field(default_factory=dict)
    campaign_profile: str | None = None
    campaign_source: str | None = None
    campaign_snapshot: dict[str, Any] = Field(default_factory=dict)
    grid_row: int | None = None
    grid_col: int | None = None
    scheduled_start_at: datetime | None = None
    execution_state: ExecutionState = ExecutionState.PENDING
    deploy_started_at: datetime | None = None
    bench_started_at: datetime | None = None
    finished_at: datetime | None = None
    error_note: str | None = None
    progress: BenchProgressReport | None = None
    early_stop_settings: EarlyStopSettings = Field(default_factory=EarlyStopSettings)
    blocked: bool = False
    cancel_requested: bool = False
    garage_after_bench: bool = True
    created_at: datetime | None = None
    updated_at: datetime | None = None
    display_windows: dict[str, DisplayWindow] = Field(default_factory=dict)

    @property
    def window(self) -> dict[str, DisplayWindow]:
        return self.display_windows

    @property
    def display_window(self) -> dict[str, DisplayWindow]:
        return self.display_windows

    @property
    def windows(self) -> dict[str, DisplayWindow]:
        return self.display_windows

    @property
    def is_terminal(self) -> bool:
        return (
            self.execution_state in {ExecutionState.FAILED, ExecutionState.CANCELLED}
            or self.status == BenchCardStatus.DONE
        )

    @property
    def is_running(self) -> bool:
        return self.execution_state in {ExecutionState.DEPLOYING, ExecutionState.BENCHING}


class NewBenchmarkPageData(BaseModel):
    """Charge utile de ``/api/new-benchmark-page``."""

    model_config = ConfigDict(extra="allow")

    cards: list[BenchCardPayload] = Field(default_factory=list)
    available_datasets: list[dict[str, Any]] = Field(default_factory=list)
    default_datasets: list[str] = Field(default_factory=list)
    early_stop_modes: list[str] = Field(
        default_factory=lambda: [mode.value for mode in EarlyStopMode]
    )
    default_early_stop_mode: str = EarlyStopMode.RECOMMENDED.value
    slo_presets: list[SloPreset] = Field(default_factory=build_slo_presets)

    @property
    def datasets(self) -> list[str]:
        return [str(item.get("name", "")) for item in self.available_datasets if item.get("name")]

    @property
    def board(self) -> list[BenchCardPayload]:
        return self.cards

    @property
    def workloads(self) -> list[dict[str, Any]]:
        return self.available_datasets

    @property
    def default_workloads(self) -> list[str]:
        return self.default_datasets

    @property
    def workload_options(self) -> list[str]:
        return self.datasets


class CreateBenchCardRequest(BaseModel):
    """Création d'une carte depuis le formulaire de planification."""

    model_config = ConfigDict(extra="allow")

    manifest_path: str = Field(
        ...,
        validation_alias=AliasChoices("manifest_path", "manifest", "path", "manifestPath"),
    )
    datasets: list[str] = Field(..., min_length=1)
    board: BenchBoardName | None = None
    metadata_overrides: dict[str, Any] = Field(default_factory=dict)
    campaign_profile: str | None = Field(
        default=None,
        validation_alias=AliasChoices("campaign_profile", "campaignProfile"),
    )
    campaign_source: str | None = Field(
        default=None,
        validation_alias=AliasChoices("campaign_source", "campaignSource"),
    )
    early_stop_settings: EarlyStopSettings = Field(
        default_factory=EarlyStopSettings,
        validation_alias=AliasChoices("early_stop_settings", "early_stop", "earlyStopSettings"),
    )
    garage_after_bench: bool = Field(
        default=True,
        validation_alias=AliasChoices("garage_after_bench", "garage", "garageAfterBench"),
    )

    @field_validator("metadata_overrides")
    @classmethod
    def _refuse_identity_overrides(cls, value: dict[str, Any]) -> dict[str, Any]:
        refused = sorted(set(value) & _REFUSED_OVERRIDE_KEYS)
        if refused:
            raise ValueError(
                "les corrections d'identité ne peuvent pas viser " + ", ".join(refused)
            )
        return value

    @field_validator("campaign_profile")
    @classmethod
    def _clean_campaign_profile(cls, value: str | None) -> str | None:
        cleaned = str(value).strip() if value is not None else ""
        return cleaned or None

    @field_validator("campaign_source")
    @classmethod
    def _clean_campaign_source(cls, value: str | None) -> str | None:
        cleaned = str(value).strip().lower() if value is not None else ""
        if cleaned and cleaned not in {"campaign", "fixtures"}:
            raise ValueError("campaign_source doit valoir campaign ou fixtures")
        return cleaned or None

    @model_validator(mode="after")
    def _campaign_pair_is_complete(self) -> CreateBenchCardRequest:
        if self.campaign_source and not self.campaign_profile:
            raise ValueError("campaign_source exige campaign_profile")
        return self

    @field_validator("datasets")
    @classmethod
    def _clean_datasets(cls, value: list[str]) -> list[str]:
        cleaned = [str(item).strip() for item in value if str(item).strip()]
        if not cleaned:
            raise ValueError("au moins un jeu de données est requis")
        return list(dict.fromkeys(cleaned))


class MoveBenchCardRequest(BaseModel):
    """Déplacement d'une carte sur une cellule ou vers le backlog."""

    model_config = ConfigDict(extra="allow")

    grid_row: int | None = Field(default=None, ge=0)
    grid_col: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def _cell_is_both_axes_or_neither(self) -> MoveBenchCardRequest:
        if (self.grid_row is None) != (self.grid_col is None):
            raise ValueError(
                "grid_row et grid_col doivent être fournis ensemble ou tous deux absents"
            )
        return self

    @property
    def cell_is_both_axes_or_neither(self) -> bool:
        return (self.grid_row is None) == (self.grid_col is None)


class BenchCardFlagsRequest(BaseModel):
    """Drapeaux modifiables d'une carte."""

    model_config = ConfigDict(extra="allow")

    blocked: bool = False
    cancel_requested: bool = False
    garage_after_bench: bool | None = None


def card_display_windows(card: BenchCard | Mapping[str, Any] | Any) -> dict[str, DisplayWindow]:
    """Fenêtres déployeur/banc/totale affichées sur la carte.

    Les horodatages absents restent ``None`` : une carte en backlog n'a pas de
    fenêtre commencée. ``finished_at`` n'est jamais inventé.
    """
    created = _datetime(_field(card, "created_at"))
    scheduled = _datetime(_field(card, "scheduled_start_at")) or created
    deploy = _datetime(_field(card, "deploy_started_at"))
    bench = _datetime(_field(card, "bench_started_at"))
    finished = _datetime(_field(card, "finished_at"))
    return {
        "deploy": DisplayWindow(
            start=_iso(scheduled),
            end=_iso(deploy),
            label="Mise en route",
        ),
        "bench": DisplayWindow(
            start=_iso(bench or deploy),
            end=_iso(finished),
            label="Banc",
        ),
        "total": DisplayWindow(
            start=_iso(scheduled),
            end=_iso(finished),
            label="Total",
        ),
    }


def build_bench_card_payload(card: BenchCard | Mapping[str, Any] | Any) -> BenchCardPayload:
    """Convertit une carte 032 en charge utile API, fenêtres comprises."""
    if isinstance(card, BenchCardPayload):
        return card
    if isinstance(card, Mapping):
        payload = dict(card)
    elif isinstance(card, BenchCard):
        payload = card.model_dump()
    else:
        payload = {
            "id": _field(card, "id"),
            "slug": _field(card, "slug"),
            "manifest_path": _field(card, "manifest_path"),
            "status": _field(card, "status"),
            "position": _field(card, "position"),
            "board": _field(card, "board"),
            "datasets": _field(card, "datasets"),
            "gpu_footprint": _field(card, "gpu_footprint"),
            "metadata_overrides": _field(card, "metadata_overrides"),
            "campaign_profile": _field(card, "campaign_profile"),
            "campaign_source": _field(card, "campaign_source"),
            "campaign_snapshot": _field(card, "campaign_snapshot") or {},
            "grid_row": _field(card, "grid_row"),
            "grid_col": _field(card, "grid_col"),
            "scheduled_start_at": _field(card, "scheduled_start_at"),
            "execution_state": _field(card, "execution_state"),
            "deploy_started_at": _field(card, "deploy_started_at"),
            "bench_started_at": _field(card, "bench_started_at"),
            "finished_at": _field(card, "finished_at"),
            "error_note": _field(card, "error_note"),
            "progress": _field(card, "progress"),
            "early_stop_settings": _field(card, "early_stop_settings"),
            "blocked": _field(card, "blocked"),
            "cancel_requested": _field(card, "cancel_requested"),
            "garage_after_bench": _field(card, "garage_after_bench"),
            "created_at": _field(card, "created_at"),
            "updated_at": _field(card, "updated_at"),
        }
    payload.setdefault("display_windows", card_display_windows(card))
    payload.setdefault("datasets", [])
    payload.setdefault("metadata_overrides", {})
    return BenchCardPayload.model_validate(payload)


def build_new_benchmark_page_data(
    cards: Sequence[BenchCard | Mapping[str, Any]] | None,
    available_datasets: Sequence[Any] | Mapping[str, Any] | None = None,
    default_datasets: Sequence[str] | None = None,
) -> NewBenchmarkPageData:
    """Assemble le kanban, le sélecteur de charges et ses valeurs par défaut."""
    payloads = [build_bench_card_payload(card) for card in (cards or [])]
    datasets = _dataset_options(available_datasets)
    names = [str(item["name"]) for item in datasets if item.get("name")]
    if default_datasets is None:
        default_datasets = _default_datasets(names)
    defaults = [name for name in dict.fromkeys(str(item) for item in default_datasets) if name]
    return NewBenchmarkPageData(
        cards=payloads,
        available_datasets=datasets,
        default_datasets=defaults,
        early_stop_modes=[mode.value for mode in EarlyStopMode],
        default_early_stop_mode=EarlyStopMode.RECOMMENDED.value,
        slo_presets=build_slo_presets(),
    )


def _dataset_options(
    available_datasets: Sequence[Any] | Mapping[str, Any] | None,
) -> list[dict[str, Any]]:
    if available_datasets is None:
        from apps.engine.domains.dashboard.datasets import build_dataset_cards

        available_datasets = build_dataset_cards()
    if isinstance(available_datasets, Mapping):
        available_datasets = [
            dict(value, name=key) if isinstance(value, Mapping) else {"name": key, "label": value}
            for key, value in available_datasets.items()
        ]
    result: list[dict[str, Any]] = []
    for item in available_datasets:
        if isinstance(item, str):
            result.append({"name": item, "label": item})
            continue
        if isinstance(item, Mapping):
            payload = dict(item)
        else:
            if hasattr(item, "model_dump"):
                payload = item.model_dump()
            else:
                payload = {
                    "name": getattr(item, "name", ""),
                    "label": getattr(item, "label", ""),
                    "description": getattr(item, "description", ""),
                }
        name = str(payload.get("name") or payload.get("key") or "")
        if not name:
            continue
        payload["name"] = name
        payload.setdefault("label", name)
        result.append(payload)
    return result


def _default_datasets(names: Sequence[str]) -> list[str]:
    try:
        from apps.engine.domains.scheduling.board import default_workload_names

        defaults = [name for name in default_workload_names() if name in names]
    except Exception:
        defaults = []
    if defaults:
        return defaults
    return list(names[:1])


def _field(card: object, name: str) -> Any:
    if isinstance(card, Mapping):
        return card.get(name)
    return getattr(card, name, None)


def _datetime(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return value
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day)
    if isinstance(value, str) and value.strip():
        try:
            return datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        except ValueError:
            return None
    return None


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value is not None else None
