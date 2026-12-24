"""Routes de lecture de la console FastAPI.

Les formes de charge utile sont vérifiées sans PostgreSQL : la console doit
rester consultable et dégradable. Les routes d'écriture sont couvertes par
``test_main_new_benchmark.py``.
"""

from __future__ import annotations

import html
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

import apps.api.main as main
from apps.api.main import create_app
from apps.engine.constants import PROJECT_ROOT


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


@pytest.fixture()
def client() -> TestClient:
    return TestClient(create_app(_settings()))


def test_meta_reports_static_mode_without_snapshot(client: TestClient) -> None:
    response = client.get("/api/meta")

    assert response.status_code == 200
    payload = response.json()
    assert payload["bench_mode"] == "static"
    assert payload["benchMode"] == "static"
    assert payload["bench_board"] is True
    assert payload["snapshot_ready"] is False


def test_snapshot_is_unavailable_without_probe(client: TestClient) -> None:
    response = client.get("/api/snapshot")

    assert response.status_code == 503
    assert response.json()["detail"]


def test_datasets_returns_fourteen_cards_including_legacy_profile(
    client: TestClient,
) -> None:
    response = client.get("/api/datasets")

    assert response.status_code == 200
    cards = response.json()
    names = [card["name"] for card in cards]
    assert len(cards) == 14
    assert "decode-intensive" in names
    assert "in-avg-8000-out-500" in names
    assert len(set(names)) == len(names)
    with_buckets = [card for card in cards if card["prefix_buckets"]]
    assert with_buckets
    assert {"prefix_tokens", "prefix_count"} <= set(with_buckets[0]["prefix_buckets"][0])


def test_models_page_and_detail_are_bundled_without_database(client: TestClient) -> None:
    page = client.get("/api/models")
    assert page.status_code == 200
    payload = page.json()
    assert len(payload["models"]) >= 12
    key = payload["models"][0]["key"]

    detail = client.get(f"/api/model-card/{key}")
    assert detail.status_code == 200
    assert detail.json()["key"] == key
    assert client.get("/api/model-card/inconnu").status_code == 404


def test_sustainable_page_has_presets_and_assessment(client: TestClient) -> None:
    page = client.get("/api/sustainable-page")
    assert page.status_code == 200
    payload = page.json()
    assert payload["default_slo_preset"] == "classic"
    assert [preset["name"] for preset in payload["slo_presets"]][0] == "classic"

    assessment = client.post("/api/sustainable-assessment", json={})
    assert assessment.status_code == 200
    assert assessment.json()["slo_preset"] == "classic"


def test_compare_page_and_series(client: TestClient) -> None:
    page = client.get("/api/compare-page")
    assert page.status_code == 200
    payload = page.json()
    assert {"basket", "deployments", "dataset_options", "series_query"} <= set(payload)

    series = client.post("/api/comparison-series", json={})
    assert series.status_code == 200
    assert "series" in series.json()

    keys = [f"model_1x8xMI355X_vllm-v1.0.0_{digit * 64}" for digit in ("a", "b")]
    selected = client.get("/api/comparison-series", params={"deployment_keys": keys})
    assert selected.status_code == 200
    assert [item["deployment_key"] for item in selected.json()["series"]] == keys


def test_intelligence_and_champions_pages(client: TestClient) -> None:
    intelligence = client.get("/api/intelligence-page")
    assert intelligence.status_code == 200
    payload = intelligence.json()
    assert {"points", "reference_models", "as_of", "aa_version"} <= set(payload)

    champions = client.get("/api/dataset-champions")
    assert champions.status_code == 200
    assert "champions" in champions.json()


def test_new_benchmark_page_uses_registry_defaults(client: TestClient) -> None:
    response = client.get("/api/new-benchmark-page")

    assert response.status_code == 200
    payload = response.json()
    assert payload["cards"] == []
    assert len(payload["available_datasets"]) == 14
    assert payload["default_early_stop_mode"] == "recommended"
    assert payload["default_datasets"]
    assert set(payload["default_datasets"]) <= {
        item["name"] for item in payload["available_datasets"]
    }


def test_deployment_config_accepts_empty_query(client: TestClient) -> None:
    response = client.post("/api/deployment-config", json={})

    assert response.status_code == 200
    assert response.json()["configs"] == []


def test_manifest_inspect_validates_without_scheduling(client: TestClient) -> None:
    missing = client.get("/api/bench-manifest-inspect")
    assert missing.status_code == 422

    invalid = client.get("/api/bench-manifest-inspect", params={"manifest_path": "nope.yml"})
    assert invalid.status_code == 400

    manifest = PROJECT_ROOT / "config" / "system_metadata" / "manual" / "system_metadata.yml"
    inspected = client.get("/api/bench-manifest-inspect", params={"manifest_path": str(manifest)})
    assert inspected.status_code == 200
    payload = inspected.json()
    assert payload["suggested_model_identity"]
    assert payload["editable_metadata"]


@pytest.mark.parametrize("missing", ["index.html", "assets/app.js", "assets/styles.css"])
def test_spa_requires_a_complete_build(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, missing: str
) -> None:
    monkeypatch.setattr(main, "PUBLIC_DIR", tmp_path)
    (tmp_path / "assets").mkdir()
    for name in ("index.html", "assets/app.js", "assets/styles.css"):
        if name != missing:
            (tmp_path / name).write_text("fixture", encoding="utf-8")
    for route in ("/", "/index.html", "/models"):
        response = client.get(route)
        assert response.status_code == 503
        assert response.text == "Console build not found"
    assert client.get("/assets/unknown.js").status_code == 404


def test_spa_flips_meta_when_a_snapshot_is_ready(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    index = (
        '<!doctype html><head><meta name="bench-mode" content="static">'
        '<meta name="bench-board" content="off"></head><body>console</body>'
    )
    (tmp_path / "index.html").write_text(index, encoding="utf-8")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets/styles.css").write_text("body {}", encoding="utf-8")
    (tmp_path / "assets/app.js").write_text("console.log(1)", encoding="utf-8")
    monkeypatch.setattr(main, "PUBLIC_DIR", tmp_path)

    class _ReadySnapshot:
        snapshot_ready = True

        def start(self) -> None:
            return None

        def stop(self) -> None:
            return None

        def request_document(self) -> bytes:
            return b'{"runs": []}'

        def state_summary(self) -> dict[str, Any]:
            return {"snapshot_ready": True, "probe_available": True}

    app = create_app(_settings())
    app.state.snapshot_service = _ReadySnapshot()
    with TestClient(app) as client:
        page = client.get("/")
        assert page.status_code == 200
        assert 'name="bench-mode" content="api"' in page.text
        assert 'name="bench-board" content="on"' in page.text
        assert html.unescape("console") in page.text
        assert client.get("/index.html").text == page.text
        assert client.get("/assets/app.js").text == "console.log(1)"
        assert client.get("/api/inconnu").status_code == 404
        snapshot = client.get("/api/snapshot")
        assert snapshot.status_code == 200
        assert snapshot.content == b'{"runs": []}'
