"""Service de snapshot : cas unitaires puis intégration FastAPI.

Les cas HTTP sont ajoutés par 041 et n'utilisent que des doublures de sonde ;
aucune connexion PostgreSQL n'est ouverte.
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from apps.api.main import create_app
from apps.engine.domains.dashboard import snapshot
from apps.engine.domains.dashboard.snapshot import (
    SNAPSHOT_MIN_REFRESH_INTERVAL_S,
    SNAPSHOT_NEGATIVE_BACKOFF_S,
    SNAPSHOT_STDERR_TAIL_CHARACTERS,
    SnapshotProbeError,
    SnapshotService,
    parse_probe_document,
)


class _Clock:
    def __init__(self, now: float = 100.0) -> None:
        self.now = now

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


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


def test_parse_envelope_extracts_document_and_counts() -> None:
    stdout = '{"document": {"runs": []}, "matchedRuns": 3, "unmatchedRuns": 1}'
    wrapper, matched, unmatched = parse_probe_document(stdout)

    assert wrapper == stdout.encode()
    assert (matched, unmatched) == (3, 1)


def test_parse_snake_case_nested_counts() -> None:
    stdout = (
        '{"snapshot": {"runs": [1, 2]}, "stats": {"matched_run_count": 2, '
        '"unmatched_run_count": 4}}'
    )
    wrapper, matched, unmatched = parse_probe_document(stdout)

    assert wrapper == stdout.encode()
    assert (matched, unmatched) == (2, 4)


def test_parse_counts_inside_wrapper() -> None:
    stdout = '{"wrapper": {"matchedRuns": 5, "unmatchedRuns": 2}, "runs": []}'
    wrapper, matched, unmatched = parse_probe_document(stdout)

    assert wrapper == stdout.encode()
    assert (matched, unmatched) == (5, 2)


def test_parse_raw_document_without_counts() -> None:
    raw = b'{"runs": [], "meta": {"version": 1}}'
    wrapper, matched, unmatched = parse_probe_document(raw)

    assert wrapper == raw
    assert (matched, unmatched) == (0, 0)


def test_parse_rejects_unreadable_output() -> None:
    with pytest.raises(SnapshotProbeError):
        parse_probe_document("not json")


def test_parse_base64_document() -> None:
    stdout = '{"documentBase64": "eyJydW5zIjogW119", "matchedRuns": 0, "unmatchedRuns": 0}'
    wrapper, _, _ = parse_probe_document(stdout)

    assert wrapper == stdout.encode()


def test_parse_rejects_empty_output() -> None:
    with pytest.raises(SnapshotProbeError):
        parse_probe_document("   ")


def test_parse_accepts_json_lines() -> None:
    stdout = '{"matchedRuns": 1}\n{"document": {"runs": []}}\n'
    wrapper, matched, unmatched = parse_probe_document(stdout)

    assert wrapper == stdout.encode()
    assert matched == 1
    assert unmatched == 0


def test_constants_match_the_contract() -> None:
    assert SNAPSHOT_MIN_REFRESH_INTERVAL_S == 5
    assert SNAPSHOT_NEGATIVE_BACKOFF_S == 20
    assert SNAPSHOT_STDERR_TAIL_CHARACTERS == 400


def test_probe_environment_passes_schema_as_data(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PGOPTIONS", "-c statement_timeout=60000")
    schema = 'bench";DROP SCHEMA public;--'
    environment = SnapshotService(_settings(postgres_schema=schema))._probe_environment()
    assert environment["BENCH_SNAPSHOT_SCHEMA"] == schema
    assert environment["PGOPTIONS"] == "-c statement_timeout=60000"


def test_corpus_signature_absent_without_dsn() -> None:
    assert snapshot._corpus_signature(_settings()) is None


def test_corpus_signature_reads_count_and_max(monkeypatch: pytest.MonkeyPatch) -> None:
    executed: list[str] = []

    class _Cursor:
        def execute(self, statement: str) -> None:
            executed.append(statement)

        def fetchone(self) -> tuple[int, str]:
            return (7, "2026-11-06T10:00:00+00:00")

        def close(self) -> None:
            return None

    class _Connection:
        def cursor(self) -> _Cursor:
            return _Cursor()

        def close(self) -> None:
            return None

    monkeypatch.setattr(snapshot, "get_postgres_connection", lambda settings: _Connection())

    signature = snapshot._corpus_signature(_settings(postgres_dsn=SecretStr("postgresql://db")))

    assert signature == (7, "2026-11-06T10:00:00+00:00")
    assert "COUNT(*)" in executed[0]
    assert "MAX(updated_at)" in executed[0]


def test_service_builds_and_caches_document(monkeypatch: pytest.MonkeyPatch) -> None:
    clock = _Clock()
    probes: list[int] = []

    def probe() -> bytes:
        probes.append(1)
        return b'{"document": {"runs": []}, "matchedRuns": 2, "unmatchedRuns": 1}'

    monkeypatch.setattr(snapshot, "_corpus_signature", lambda settings: (1, "a"))
    service = SnapshotService(_settings(), probe=probe, clock=clock)

    assert service.probe_available is True
    assert service.snapshot_ready is False
    assert (
        service.request_document()
        == b'{"document": {"runs": []}, "matchedRuns": 2, "unmatchedRuns": 1}'
    )
    assert service.snapshot_ready is True
    assert (
        service.request_document()
        == b'{"document": {"runs": []}, "matchedRuns": 2, "unmatchedRuns": 1}'
    )
    assert len(probes) == 1

    summary = service.state_summary()
    assert summary.snapshot_ready is True
    assert summary.matched_runs == 2
    assert summary.unmatched_runs == 1
    assert summary.corpus_signature == (1, "a")
    assert summary.signature == "1:a"
    assert summary.last_error is None
    assert summary.stale is False
    assert summary.as_dict()["snapshot_ready"] is True


def test_service_refreshes_when_corpus_changes(monkeypatch: pytest.MonkeyPatch) -> None:
    clock = _Clock()
    signatures: list[tuple[int, str | None] | None] = [(1, "a"), (2, "b")]
    probes: list[int] = []

    def probe() -> bytes:
        probes.append(1)
        return b'{"document": {"runs": []}, "matchedRuns": 1, "unmatchedRuns": 0}'

    monkeypatch.setattr(snapshot, "_corpus_signature", lambda settings: signatures[0])
    service = SnapshotService(_settings(), probe=probe, clock=clock)
    assert service.refresh_now() is True
    assert len(probes) == 1

    clock.advance(SNAPSHOT_MIN_REFRESH_INTERVAL_S + 1)
    assert service.refresh_now() is False
    assert len(probes) == 1

    signatures[0] = (2, "b")
    clock.advance(SNAPSHOT_MIN_REFRESH_INTERVAL_S + 1)
    assert service.refresh_now() is True
    assert len(probes) == 2


def test_service_safety_ttl_forces_refresh(monkeypatch: pytest.MonkeyPatch) -> None:
    clock = _Clock()
    probes: list[int] = []

    def probe() -> bytes:
        probes.append(1)
        return b'{"document": {"runs": []}, "matchedRuns": 1, "unmatchedRuns": 0}'

    monkeypatch.setattr(snapshot, "_corpus_signature", lambda settings: (1, "a"))
    service = SnapshotService(_settings(), probe=probe, clock=clock)
    assert service.refresh_now() is True

    clock.advance(601)
    assert service.refresh_now() is True
    assert len(probes) == 2


def test_service_serves_stale_document_while_probe_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clock = _Clock()
    failing = {"value": False}

    def probe() -> bytes:
        if failing["value"]:
            raise SnapshotProbeError("sonde cassée")
        return b'{"document": {"runs": []}, "matchedRuns": 1, "unmatchedRuns": 0}'

    monkeypatch.setattr(snapshot, "_corpus_signature", lambda settings: (1, "a"))
    service = SnapshotService(_settings(), probe=probe, clock=clock)
    assert (
        service.request_document()
        == b'{"document": {"runs": []}, "matchedRuns": 1, "unmatchedRuns": 0}'
    )

    failing["value"] = True
    clock.advance(601)
    assert (
        service.request_document()
        == b'{"document": {"runs": []}, "matchedRuns": 1, "unmatchedRuns": 0}'
    )
    summary = service.state_summary()
    assert summary.snapshot_ready is True
    assert summary.stale is True
    assert summary.last_error == "snapshot probe failed"


def test_service_without_probe_degrades(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(snapshot, "_TS_PROBE_PATH", snapshot.Path("/nonexistent/probe.ts"))
    service = SnapshotService(_settings(), clock=_Clock())

    assert service.probe_available is False
    assert service.request_document() is None
    assert service.refresh_now() is False
    assert service.state_summary().snapshot_ready is False


def test_service_start_and_stop_are_idempotent(monkeypatch: pytest.MonkeyPatch) -> None:
    clock = _Clock()
    monkeypatch.setattr(snapshot, "_corpus_signature", lambda settings: (1, "a"))
    service = SnapshotService(
        _settings(snapshot_sentinel_interval_seconds=0.01),
        probe=lambda: b'{"document": {"runs": []}, "matchedRuns": 1, "unmatchedRuns": 0}',
        clock=clock,
    )

    service.start()
    service.start()
    service.stop()
    service.stop()


class _ReadySnapshot:
    snapshot_ready = True
    probe_available = True

    def start(self) -> None:
        return None

    def stop(self) -> None:
        return None

    def request_document(self) -> bytes:
        return b'{"document": {"runs": []}, "matchedRuns": 2, "unmatchedRuns": 0}'

    def state_summary(self) -> dict[str, Any]:
        return {"snapshot_ready": True, "probe_available": True}


def test_api_snapshot_is_503_without_document() -> None:
    with TestClient(create_app(_settings())) as client:
        response = client.get("/api/snapshot")

    assert response.status_code == 503
    assert response.json() == {"detail": "Snapshot unavailable"}
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["retry-after"] == "2"


def test_api_snapshot_serves_cached_document_and_meta_flips() -> None:
    app = create_app(_settings())
    app.state.snapshot_service = _ReadySnapshot()
    with TestClient(app) as client:
        response = client.get("/api/snapshot")
        meta = client.get("/api/meta")

    assert response.status_code == 200
    assert response.content.startswith(b'{"document"')
    assert response.headers["cache-control"] == "no-store"
    # Ce résumé ne dit rien de la fraîcheur : aucun en-tête ne l'invente.
    assert "x-snapshot-stale" not in response.headers
    assert meta.json()["bench_mode"] == "api"
    assert meta.json()["snapshot_ready"] is True


def test_api_snapshot_marks_a_cached_document_as_stale() -> None:
    class StaleSnapshot(_ReadySnapshot):
        def state_summary(self) -> dict[str, Any]:
            return {"snapshot_ready": True, "probe_available": True, "stale": True}

    app = create_app(_settings())
    app.state.snapshot_service = StaleSnapshot()
    with TestClient(app) as client:
        response = client.get("/api/snapshot")

    assert response.status_code == 200
    assert response.headers["x-snapshot-stale"] == "true"


def test_api_snapshot_reports_a_fresh_document_only_when_known() -> None:
    class FreshSnapshot(_ReadySnapshot):
        def state_summary(self) -> dict[str, Any]:
            return {"snapshot_ready": True, "probe_available": True, "stale": False}

    class BrokenSummary(_ReadySnapshot):
        def state_summary(self) -> dict[str, Any]:
            raise RuntimeError("résumé indisponible")

    for service, expected in ((FreshSnapshot(), "false"), (BrokenSummary(), None)):
        app = create_app(_settings())
        app.state.snapshot_service = service
        with TestClient(app) as client:
            response = client.get("/api/snapshot")
        assert response.status_code == 200
        assert response.headers.get("x-snapshot-stale") == expected
