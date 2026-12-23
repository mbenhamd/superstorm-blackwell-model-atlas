"""Routes d'écriture des cartes de banc et cycle de vie du planificateur.

Toutes les opérations de base sont remplacées par des doublures : aucun test
ne touche un PostgreSQL partagé. Les six refus 409 du contrat sont couverts
explicitement, ainsi que la présence conditionnelle du planificateur.
"""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any
from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

import apps.api.main as main
from apps.api.main import create_app
from apps.engine.domains.exceptions import CardRuleViolation
from apps.engine.domains.scheduling.board import BoardError, CardNotFoundError
from apps.engine.domains.scheduling.dropzone import DropzoneError
from apps.engine.models.bench_card import BenchBoardName, BenchCardStatus, ExecutionState
from apps.engine.models.early_stop_settings import EarlyStopSettings

CARD_ID = "11111111-1111-4111-8111-111111111111"


def _settings(**overrides: Any) -> SimpleNamespace:
    values: dict[str, Any] = {
        "postgres_dsn": SecretStr(""),
        "postgres_schema": "",
        "snapshot_probe_binary": "/nonexistent/snapshot-probe",
        "snapshot_subprocess_timeout_seconds": 45.0,
        "snapshot_sentinel_interval_seconds": 30.0,
        "snapshot_safety_ttl_seconds": 600.0,
    }
    values.update(overrides)
    return SimpleNamespace(**values)


def _card(**overrides: Any) -> SimpleNamespace:
    now = datetime(2026, 11, 6, 12, 0, tzinfo=UTC)
    values: dict[str, Any] = {
        "id": UUID(CARD_ID),
        "slug": "qwen3-8-27b-bf16-vllm",
        "manifest_path": "/tmp/manifest.yaml",
        "status": BenchCardStatus.SCHEDULED,
        "position": 1,
        "board": BenchBoardName.BENCH,
        "datasets": ["unique-prompts"],
        "gpu_footprint": 1,
        "metadata_overrides": {},
        "grid_row": 0,
        "grid_col": 0,
        "scheduled_start_at": None,
        "execution_state": ExecutionState.PENDING,
        "deploy_started_at": None,
        "bench_started_at": None,
        "finished_at": None,
        "error_note": None,
        "progress": None,
        "early_stop_settings": EarlyStopSettings(),
        "blocked": False,
        "cancel_requested": False,
        "garage_after_bench": True,
        "created_at": now,
        "updated_at": now,
    }
    values.update(overrides)
    return SimpleNamespace(**values)


class _Scheduler:
    def __init__(self, running: set[str] | None = None) -> None:
        self.running_card_ids = running or set()
        self.started = False
        self.stopped = False

    def start(self) -> None:
        self.started = True

    def stop(self) -> None:
        self.stopped = True


@pytest.fixture()
def app() -> Any:
    return create_app(_settings())


@pytest.fixture()
def client(app: Any) -> TestClient:
    return TestClient(app)


def test_get_board_and_card_detail(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(main, "load_cards", lambda settings: [_card()])
    monkeypatch.setattr(main, "load_card", lambda settings, card_id: _card())

    listing = client.get("/api/bench-cards")
    assert listing.status_code == 200
    assert [item["id"] for item in listing.json()] == [CARD_ID]
    assert listing.json()[0]["display_windows"]["total"]["label"] == "Total"

    detail = client.get(f"/api/bench-cards/{CARD_ID}")
    assert detail.status_code == 200
    assert detail.json()["id"] == CARD_ID


def test_card_detail_is_404_when_absent(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def missing(settings: Any, card_id: Any) -> Any:
        raise CardNotFoundError("carte absente")

    monkeypatch.setattr(main, "load_card", missing)
    assert client.get(f"/api/bench-cards/{CARD_ID}").status_code == 404


def test_create_card_returns_refreshed_page(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    captured: dict[str, Any] = {}

    def create(settings: Any, manifest_path: str, datasets: list[str], **kwargs: Any) -> Any:
        captured.update(
            {
                "manifest_path": manifest_path,
                "datasets": datasets,
                **kwargs,
            }
        )
        return _card()

    monkeypatch.setattr(main, "create_card", create)
    monkeypatch.setattr(main, "load_cards", lambda settings: [_card()])

    response = client.post(
        "/api/bench-cards",
        json={
            "manifest_path": "drop-zone/bench/qwen/manifest.yaml",
            "datasets": ["unique-prompts", "chatbot-multiturn"],
        },
    )

    assert response.status_code == 201
    assert response.json()["cards"][0]["id"] == CARD_ID
    assert response.json()["created_card_id"] == CARD_ID
    assert captured["manifest_path"] == "drop-zone/bench/qwen/manifest.yaml"
    assert captured["datasets"] == ["unique-prompts", "chatbot-multiturn"]
    assert captured["board"] is None
    assert captured["garage_after_bench"] is True
    assert captured["early_stop_settings"].mode.value == "recommended"
    assert captured["campaign_profile"] is None
    assert captured["campaign_source"] is None


def test_create_returns_the_created_id_even_with_a_concurrent_same_manifest_card(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    concurrent = _card()
    concurrent.id = UUID("22222222-2222-4222-8222-222222222222")
    concurrent.manifest_path = "/tmp/manifest.yaml"
    created = _card()

    monkeypatch.setattr(
        main,
        "create_card",
        lambda settings, manifest_path, datasets, **kwargs: created,
    )
    monkeypatch.setattr(main, "load_cards", lambda settings: [concurrent, created])

    response = client.post(
        "/api/bench-cards",
        json={
            "manifest_path": "drop-zone/bench/qwen/manifest.yaml",
            "datasets": ["unique-prompts"],
        },
    )

    assert response.status_code == 201
    assert response.json()["created_card_id"] == CARD_ID
    assert [card["id"] for card in response.json()["cards"]] == [
        "22222222-2222-4222-8222-222222222222",
        CARD_ID,
    ]


def test_create_forwards_campaign_profile_and_source(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    captured: dict[str, Any] = {}

    def create(settings: Any, manifest_path: str, datasets: list[str], **kwargs: Any) -> Any:
        captured.update(kwargs)
        return _card()

    monkeypatch.setattr(main, "create_card", create)
    monkeypatch.setattr(main, "load_cards", lambda settings: [_card()])
    response = client.post(
        "/api/bench-cards",
        json={
            "manifest_path": "drop-zone/bench/qwen/manifest.yaml",
            "datasets": ["unique-prompts-smoke"],
            "campaignProfile": " FIX-MS-VLLM ",
            "campaignSource": "FIXTURES",
        },
    )
    assert response.status_code == 201
    assert captured["campaign_profile"] == "FIX-MS-VLLM"
    assert captured["campaign_source"] == "fixtures"
    orphan = client.post(
        "/api/bench-cards",
        json={
            "manifest_path": "drop-zone/bench/qwen/manifest.yaml",
            "datasets": ["unique-prompts-smoke"],
            "campaignSource": "fixtures",
        },
    )
    assert orphan.status_code == 422


def test_create_rejects_empty_datasets_and_identity_overrides(client: TestClient) -> None:
    empty = client.post("/api/bench-cards", json={"manifest_path": "x", "datasets": []})
    assert empty.status_code == 422

    refused = client.post(
        "/api/bench-cards",
        json={
            "manifest_path": "x",
            "datasets": ["unique-prompts"],
            "metadata_overrides": {"served_model_name": "autre"},
        },
    )
    assert refused.status_code == 422


def test_move_to_cell_and_back_to_backlog(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[tuple[str, Any]] = []

    def place(settings: Any, card_id: Any, row: int, col: int) -> Any:
        calls.append(("place", (str(card_id), row, col)))
        return _card(grid_row=row, grid_col=col)

    def unplace(settings: Any, card_id: Any) -> Any:
        calls.append(("unplace", str(card_id)))
        return _card(grid_row=None, grid_col=None)

    monkeypatch.setattr(main, "place_card", place)
    monkeypatch.setattr(main, "unplace_card", unplace)
    monkeypatch.setattr(main, "load_cards", lambda settings: [_card()])

    placed = client.post(f"/api/bench-cards/{CARD_ID}/move", json={"grid_row": 2, "grid_col": 3})
    assert placed.status_code == 200
    assert calls[0] == ("place", (CARD_ID, 2, 3))

    backlog = client.post(f"/api/bench-cards/{CARD_ID}/move", json={})
    assert backlog.status_code == 200
    assert calls[1] == ("unplace", CARD_ID)


def test_move_rejects_a_single_axis(client: TestClient) -> None:
    response = client.post(f"/api/bench-cards/{CARD_ID}/move", json={"grid_row": 1})
    assert response.status_code == 422


def test_flags_apply_only_provided_values(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[tuple[str, Any]] = []
    monkeypatch.setattr(main, "set_blocked", lambda s, c, value: calls.append(("block", value)))
    monkeypatch.setattr(main, "cancel_card", lambda s, c: calls.append(("cancel", None)))
    monkeypatch.setattr(
        main,
        "garage_card",
        lambda s, c, garage_after_bench=False: calls.append(("garage", garage_after_bench)),
    )
    monkeypatch.setattr(main, "load_cards", lambda settings: [_card()])

    response = client.post(
        f"/api/bench-cards/{CARD_ID}/flags",
        json={"blocked": True, "cancel_requested": True, "garage_after_bench": False},
    )

    assert response.status_code == 200
    assert calls == [("block", True), ("cancel", None), ("garage", False)]


def test_cancel_garage_and_delete(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []
    monkeypatch.setattr(main, "cancel_card", lambda s, c: calls.append("cancel"))
    monkeypatch.setattr(
        main,
        "garage_card",
        lambda s, c, garage_after_bench=False: calls.append(f"garage:{garage_after_bench}"),
    )
    monkeypatch.setattr(main, "delete_card", lambda s, c: calls.append("delete") or True)
    monkeypatch.setattr(main, "load_cards", lambda settings: [])

    monkeypatch.setattr(main, "requeue_card", lambda s, c: calls.append("requeue"))
    assert client.post(f"/api/bench-cards/{CARD_ID}/cancel").status_code == 200
    assert client.post(f"/api/bench-cards/{CARD_ID}/requeue").status_code == 200
    assert client.post(f"/api/bench-cards/{CARD_ID}/garage").status_code == 200
    assert client.delete(f"/api/bench-cards/{CARD_ID}").status_code == 200
    assert calls == ["cancel", "requeue", "garage:False", "delete"]


def test_mutation_404_when_card_absent(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    def missing(*args: Any, **kwargs: Any) -> Any:
        raise CardNotFoundError("carte absente")

    monkeypatch.setattr(main, "cancel_card", missing)
    monkeypatch.setattr(main, "delete_card", missing)
    assert client.post(f"/api/bench-cards/{CARD_ID}/cancel").status_code == 404
    assert client.delete(f"/api/bench-cards/{CARD_ID}").status_code == 404


# --- Six règles 409 -------------------------------------------------------


def test_create_duplicate_manifest_returns_409(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def duplicate(*args: Any, **kwargs: Any) -> Any:
        raise psycopg.errors.UniqueViolation("manifest_path existe déjà")

    monkeypatch.setattr(main, "create_card", duplicate)
    response = client.post(
        "/api/bench-cards",
        json={
            "manifest_path": "drop-zone/bench/qwen/manifest.yaml",
            "datasets": ["unique-prompts"],
        },
    )
    assert response.status_code == 409


def test_move_blocked_card_returns_409(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    def blocked(*args: Any, **kwargs: Any) -> Any:
        raise BoardError("une carte bloquée doit être débloquée avant d'être placée")

    monkeypatch.setattr(main, "place_card", blocked)
    response = client.post(f"/api/bench-cards/{CARD_ID}/move", json={"grid_row": 0, "grid_col": 0})
    assert response.status_code == 409


def test_move_into_running_block_returns_409(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def conflict(*args: Any, **kwargs: Any) -> Any:
        raise CardRuleViolation("la cellule chevauche un bloc en cours")

    monkeypatch.setattr(main, "place_card", conflict)
    response = client.post(f"/api/bench-cards/{CARD_ID}/move", json={"grid_row": 1, "grid_col": 0})
    assert response.status_code == 409


def test_block_running_card_returns_409(
    client: TestClient, app: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    app.state.scheduler = _Scheduler({CARD_ID})
    monkeypatch.setattr(main, "set_blocked", lambda *a, **k: pytest.fail("ne doit pas écrire"))
    response = client.post(f"/api/bench-cards/{CARD_ID}/flags", json={"blocked": True})
    assert response.status_code == 409


def test_garage_running_card_returns_409(
    client: TestClient, app: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    app.state.scheduler = _Scheduler({CARD_ID})
    monkeypatch.setattr(main, "garage_card", lambda *a, **k: pytest.fail("ne doit pas écrire"))
    response = client.post(f"/api/bench-cards/{CARD_ID}/garage")
    assert response.status_code == 409


def test_requeue_running_card_returns_409(
    client: TestClient, app: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    app.state.scheduler = _Scheduler({CARD_ID})
    monkeypatch.setattr(main, "requeue_card", lambda *a, **k: pytest.fail("ne doit pas écrire"))
    response = client.post(f"/api/bench-cards/{CARD_ID}/requeue")
    assert response.status_code == 409


def test_delete_running_card_returns_409(
    client: TestClient, app: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    app.state.scheduler = _Scheduler({CARD_ID})
    monkeypatch.setattr(main, "delete_card", lambda *a, **k: pytest.fail("ne doit pas écrire"))
    response = client.delete(f"/api/bench-cards/{CARD_ID}")
    assert response.status_code == 409


def test_block_active_card_owned_by_another_worker_returns_409(
    client: TestClient, app: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Le planificateur local ne connaît pas cette carte : c'est le prédicat de
    # bail en base qui doit refuser l'écriture.
    app.state.scheduler = _Scheduler(set())

    def conflict(*args: Any, **kwargs: Any) -> Any:
        raise BoardError("une carte active ne peut pas être bloquée")

    monkeypatch.setattr(main, "set_blocked", conflict)
    response = client.post(f"/api/bench-cards/{CARD_ID}/flags", json={"blocked": True})
    assert response.status_code == 409


def test_delete_active_card_owned_by_another_worker_returns_409(
    client: TestClient, app: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    app.state.scheduler = _Scheduler(set())

    def conflict(*args: Any, **kwargs: Any) -> Any:
        raise BoardError("une carte active ne peut pas être supprimée")

    monkeypatch.setattr(main, "delete_card", conflict)
    response = client.delete(f"/api/bench-cards/{CARD_ID}")
    assert response.status_code == 409


# --- Erreurs de validation et de disponibilité ---------------------------


def test_create_invalid_manifest_returns_400(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def invalid(*args: Any, **kwargs: Any) -> Any:
        raise DropzoneError("manifest illisible")

    monkeypatch.setattr(main, "create_card", invalid)
    response = client.post(
        "/api/bench-cards",
        json={"manifest_path": "nope.yaml", "datasets": ["unique-prompts"]},
    )
    assert response.status_code == 400


def test_unexpected_mutation_failure_returns_500(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(*args: Any, **kwargs: Any) -> Any:
        raise RuntimeError("panne inattendue")

    monkeypatch.setattr(main, "cancel_card", broken)
    response = client.post(f"/api/bench-cards/{CARD_ID}/cancel")
    assert response.status_code == 500


# --- Cycle de vie du planificateur --------------------------------------


def test_lifespan_starts_and_stops_scheduler_with_dsn(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    instances: list[_Scheduler] = []

    class _FakeScheduler(_Scheduler):
        def __init__(self, settings: Any) -> None:
            super().__init__()
            instances.append(self)

    monkeypatch.setattr(main, "BenchScheduler", _FakeScheduler)
    app = create_app(_settings(postgres_dsn=SecretStr("postgresql://exemple/banc")))
    with TestClient(app):
        assert app.state.scheduler is instances[0]
        assert instances[0].started is True
    assert instances[0].stopped is True


def test_lifespan_does_not_start_scheduler_without_dsn(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def forbidden(settings: Any) -> Any:
        raise AssertionError("le planificateur ne doit pas démarrer sans DSN")

    monkeypatch.setattr(main, "BenchScheduler", forbidden)
    app = create_app(_settings())
    with TestClient(app):
        assert app.state.scheduler is None


def test_campaign_profiles_show_workload_limits_and_pins(client: TestClient) -> None:
    response = client.get("/api/campaign-profiles")
    assert response.status_code == 200
    payload = response.json()
    assert payload["summary"]["ready"] == 87
    assert payload["summary"]["pending"] == 7
    assert "unique-prompts-smoke" in payload["datasets"]
    profiles = {p["id"]: p for p in payload["profiles"]}
    assert profiles["MI-102"]["single_client"] is True
    assert profiles["MI-102"]["engine"] == "sglang"
    assert "agentic-code" not in profiles["MI-102"]["workload_issues"]
    assert "agentic-code" in profiles["MI-009"]["workload_issues"]
    assert "agentic-code-long-v3-eval-sm" in profiles["MI-001"]["workload_issues"]
    assert "env" not in profiles["MI-001"] and "args" not in profiles["MI-001"]
    assert "@sha256:" in profiles["MI-001"]["image"]
    assert profiles["MI-078"]["pending_reason"]


def test_campaign_plan_is_read_only_and_respects_capacity(client: TestClient) -> None:
    response = client.get("/api/campaign-plan", params={"fill_with": "chatbot-multiturn"})
    assert response.status_code == 200
    plan = response.json()
    assert plan["minimum_waves"] == 49
    assert plan["primary_runs"] == 87 and plan["used_slots"] == 392
    small = client.get(
        "/api/campaign-plan",
        params={
            "gpus": 3,
            "only": ["MI-009", "MI-016", "MI-001", "MI-010"],
            "done": "MI-010",
        },
    ).json()
    assert small["primary_runs"] == 2 and small["waves"][0]["used"] == 3
    assert set(small["excluded"]) == {"MI-001", "MI-010"}
    for query in ("gpus=9", "only=MI-075", "dataset=absent", "fill_with=unique-prompts-smoke"):
        assert client.get("/api/campaign-plan?" + query).status_code == 422
