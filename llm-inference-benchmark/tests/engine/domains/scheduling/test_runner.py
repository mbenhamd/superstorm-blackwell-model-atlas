"""Tests du pipeline d'une carte de banc (033)."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from uuid import uuid4

import pytest

from apps.engine.domains.benchmarks.progress import BENCH_PROGRESS_MARKER
from apps.engine.domains.scheduling import runner
from apps.engine.models.bench_card import (
    BenchBoardName,
    BenchCard,
    BenchCardStatus,
    ExecutionState,
)
from apps.engine.models.bench_progress import BenchProgressReport, BenchProgressStage
from apps.engine.models.early_stop_settings import EarlyStopMode, EarlyStopSettings


def _card(**overrides: Any) -> BenchCard:
    now = datetime.now(UTC)
    values: dict[str, Any] = {
        "id": uuid4(),
        "slug": "qwen3-8",
        "manifest_path": "/tmp/manifest.yaml",
        "status": BenchCardStatus.SCHEDULED,
        "position": 1,
        "board": BenchBoardName.BENCH,
        "datasets": ["unique-prompts"],
        "gpu_footprint": 2,
        "metadata_overrides": {"gpu_type": "B300"},
        "early_stop_settings": EarlyStopSettings(mode=EarlyStopMode.RECOMMENDED),
        "created_at": now,
        "updated_at": now,
    }
    values.update(overrides)
    return BenchCard.model_validate(values)


def _settings(tmp_path: Path, **overrides: Any) -> SimpleNamespace:
    values: dict[str, Any] = {
        "bench_log_path": tmp_path / "bench.log",
        "inference_endpoint": "http://bench.local",
        "deployment_mode": "publish",
    }
    values.update(overrides)
    return SimpleNamespace(**values)


class _FakeProcess:
    """Processus factice : écrit des lignes puis renvoie les codes fournis."""

    def __init__(
        self,
        *,
        stream: Any = None,
        lines: tuple[str, ...] = (),
        codes: tuple[int | None, ...] = (0,),
        pid: int = 12345,
        on_poll: Any = None,
    ) -> None:
        self._stream = stream
        self._codes = list(codes) or [0]
        self._last: int | None = None
        self.pid = pid
        self.returncode: int | None = None
        self.killed = False
        self.waited = False
        self._on_poll = on_poll
        if stream is not None:
            for line in lines:
                stream.write(line)
            stream.flush()

    def poll(self) -> int | None:
        if self._on_poll is not None:
            self._on_poll()
        code = self._codes.pop(0) if len(self._codes) > 1 else self._codes[0]
        self._last = code
        self.returncode = code
        return code

    def wait(self, timeout: float | None = None) -> int:
        self.waited = True
        if self.returncode is None:
            self.returncode = -15
        return self.returncode

    def kill(self) -> None:
        self.killed = True
        self.returncode = -9


def _progress_line(stage: BenchProgressStage = BenchProgressStage.PREPARING) -> str:
    report = BenchProgressReport(stage=stage, detail="étape")
    return f"résumé{BENCH_PROGRESS_MARKER}{report.model_dump_json()}\n"


def _install_markers(
    monkeypatch: pytest.MonkeyPatch,
    card: BenchCard,
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]],
) -> None:
    for name in (
        "mark_deploying",
        "mark_benching",
        "mark_progress",
        "mark_failed",
        "mark_done",
        "mark_cancelled",
    ):

        def marker(*args: Any, _name: str = name, **kwargs: Any) -> BenchCard:
            calls.append((_name, args[2:], kwargs))
            return card

        monkeypatch.setattr(runner, name, marker)


def _install_popen(
    monkeypatch: pytest.MonkeyPatch,
    *,
    lines: tuple[str, ...] = (),
    codes: tuple[int | None, ...] = (0,),
    on_poll: Any = None,
) -> dict[str, Any]:
    captured: dict[str, Any] = {}

    def fake_popen(command: list[str], **kwargs: Any) -> _FakeProcess:
        captured["command"] = command
        captured["kwargs"] = kwargs
        process = _FakeProcess(
            stream=kwargs.get("stdout"),
            lines=lines,
            codes=codes,
            on_poll=on_poll,
        )
        captured["process"] = process
        return process

    monkeypatch.setattr(runner.subprocess, "Popen", fake_popen)
    return captured


# ---------------------------------------------------------------------------
# Commande de banc
# ---------------------------------------------------------------------------


def test_build_bench_command_recommended() -> None:
    command = runner.build_bench_command(
        "/tmp/manifest.yaml",
        ["unique-prompts", "agentic-code"],
        {"gpu_type": "B300", "num_gpus": 2},
        EarlyStopSettings(mode=EarlyStopMode.RECOMMENDED),
    )
    assert command[0].endswith("python") or command[0].endswith("python3")
    assert command[1:3] == ["-m", "apps.engine.main"]
    assert "--write-to-remote-storage" in command
    assert command[command.index("--target-deployment-filepath") + 1] == "/tmp/manifest.yaml"
    assert command.count("--datasets") == 2
    assert command[command.index("--datasets") + 1] == "unique-prompts"
    assert command[command.index("--metadata-override") + 1] == "gpu_type=B300"
    assert "--early-stop" in command
    assert "--slo-preset" not in command
    assert "--max-itl-ms" not in command


def test_build_bench_command_custom_and_disabled() -> None:
    custom = EarlyStopSettings(
        mode=EarlyStopMode.CUSTOM,
        custom_max_itl_ms=12.5,
        custom_min_prefill_tok_s=900.0,
    )
    command = runner.build_bench_command("/tmp/m.yaml", [], {}, custom)
    assert command.count("--early-stop") == 1
    assert command[command.index("--max-itl-ms") + 1] == "12.5"
    assert command[command.index("--min-prefill-tok-s") + 1] == "900.0"
    disabled = runner.build_bench_command(
        "/tmp/m.yaml", [], {}, EarlyStopSettings(mode=EarlyStopMode.DISABLED)
    )
    assert "--early-stop" not in disabled
    assert "--max-itl-ms" not in disabled


def test_build_bench_command_accepts_mapping_and_bool() -> None:
    command = runner.build_bench_command(
        Path("/tmp/m.yaml"),
        None,
        {"enabled": True, "label": "x"},
        {"mode": "disabled"},
    )
    assert "enabled=true" in command
    assert "label=x" in command
    assert "--early-stop" not in command


def test_build_bench_command_forwards_campaign_source() -> None:
    command = runner.build_bench_command(
        "/tmp/manifest.yaml",
        ["unique-prompts-smoke"],
        {},
        campaign_profile="FIX-MS-VLLM",
        campaign_source="fixtures",
    )
    assert command[command.index("--campaign-profile") + 1] == "FIX-MS-VLLM"
    assert command[command.index("--campaign-file") + 1] == str(
        runner.PROJECT_ROOT / "config/campaigns/local-fixtures.csv"
    )
    assert not any("campaign_profile=" in item for item in command)


def test_build_bench_command_forwards_the_card_snapshot() -> None:
    command = runner.build_bench_command(
        "/tmp/manifest.yaml",
        ["unique-prompts-smoke"],
        {},
        campaign_profile="FIX-MS-VLLM",
        campaign_source="fixtures",
        expected_campaign_snapshot={"id": "FIX-MS-VLLM", "tp": 2},
    )
    payload = json.loads(command[command.index("--campaign-snapshot") + 1])
    assert payload == {"id": "FIX-MS-VLLM", "tp": 2}
    with pytest.raises(ValueError, match="campaign_source exige"):
        runner.build_bench_command("/tmp/m.yaml", [], {}, campaign_source="fixtures")


def test_campaign_preflight_refuses_a_changed_recipe(monkeypatch: pytest.MonkeyPatch) -> None:
    card = _card(
        campaign_profile="FIX-MS-VLLM",
        campaign_source="fixtures",
        campaign_snapshot={"id": "FIX-MS-VLLM", "revision": "old"},
    )
    monkeypatch.setattr(
        runner.dropzone,
        "validate_manifest",
        lambda *args, **kwargs: SimpleNamespace(manifest_sha256=None),
    )
    monkeypatch.setattr(
        runner,
        "resolve_campaign_recipe",
        lambda *args, **kwargs: (
            SimpleNamespace(),
            SimpleNamespace(profile_id="FIX-MS-VLLM", status="ready"),
        ),
    )
    monkeypatch.setattr(
        runner, "campaign_snapshot", lambda profile, manifest_sha256: {"id": "FIX-MS-VLLM"}
    )

    with pytest.raises(Exception, match="modifié"):
        runner._campaign_preflight(object(), card)


def test_preflight_block_failure_does_not_enter_the_failure_cleanup(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    target = _card(campaign_profile="FIX-MS-VLLM", campaign_source="fixtures")
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, target, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args, **kwargs: target)
    monkeypatch.setattr(runner, "bench_log_path", lambda *args, **kwargs: tmp_path / "bench.log")
    monkeypatch.setattr(runner, "existing_endpoint_mode", lambda settings: True)
    failure = RuntimeError("profil modifié")

    def fail_preflight(*args: Any, **kwargs: Any) -> None:
        raise failure

    monkeypatch.setattr(runner, "_campaign_preflight", fail_preflight)
    blocked: list[dict[str, Any]] = []
    monkeypatch.setattr(
        runner.board,
        "block_card",
        lambda *args, **kwargs: blocked.append(kwargs) or target,
    )

    runner.run_card_pipeline(object(), target.id, sleep=lambda _: None, owner="owner-a")

    assert blocked == [{"owner": "owner-a", "keep_placement": False}]
    assert calls == []


def test_preflight_block_claim_loss_is_not_turned_into_a_failure(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    target = _card(campaign_profile="FIX-MS-VLLM", campaign_source="fixtures")
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, target, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args, **kwargs: target)
    monkeypatch.setattr(runner, "bench_log_path", lambda *args, **kwargs: tmp_path / "bench.log")
    monkeypatch.setattr(runner, "existing_endpoint_mode", lambda settings: True)
    failure = RuntimeError("profil modifié")

    def fail_preflight(*args: Any, **kwargs: Any) -> None:
        raise failure

    monkeypatch.setattr(runner, "_campaign_preflight", fail_preflight)
    monkeypatch.setattr(
        runner.board,
        "block_card",
        lambda *args, **kwargs: (_ for _ in ()).throw(runner.board.BoardError("bail perdu")),
    )

    runner.run_card_pipeline(object(), target.id, sleep=lambda _: None, owner="owner-a")

    assert calls == []


def test_build_bench_command_forwards_alternate_datasets_file() -> None:
    command = runner.build_bench_command(
        "/tmp/manifest.yaml",
        ["unique-prompts-smoke"],
        {},
        datasets_file="config/datasets.e2e.yml",
    )
    assert command[command.index("--datasets-file") + 1] == "config/datasets.e2e.yml"
    assert command.index("--datasets-file") > command.index("--datasets")


# ---------------------------------------------------------------------------
# Chemins et modes
# ---------------------------------------------------------------------------


def test_bench_log_path_explicit_file_and_directory(tmp_path: Path) -> None:
    card = _card()
    assert runner.bench_log_path(_settings(tmp_path), card) == tmp_path / "bench.log"
    directory = tmp_path / "logs"
    directory.mkdir()
    assert runner.bench_log_path(_settings(tmp_path, bench_log_path=directory), card) == (
        directory / "bench.log"
    )


def test_bench_log_path_default_uses_runs_path(tmp_path: Path) -> None:
    card = _card(slug="a/b")
    path = runner.bench_log_path(
        _settings(tmp_path, bench_log_path=None, runs_path=tmp_path / "runs"), card
    )
    assert path == tmp_path / "runs" / "a-b" / "bench.log"


def test_existing_endpoint_mode_variants() -> None:
    assert runner.existing_endpoint_mode(SimpleNamespace(deployment_mode="existing"))
    assert runner.existing_endpoint_mode(SimpleNamespace(existing_endpoint=True))
    assert not runner.existing_endpoint_mode(SimpleNamespace(deployment_mode="publish"))
    assert not runner.existing_endpoint_mode(SimpleNamespace())


def test_readiness_target_prefers_settings_and_falls_back_to_manifest(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    card = _card(manifest_path=str(tmp_path / "manifest.yaml"))
    assert runner.readiness_target(_settings(tmp_path), card) == "http://bench.local"
    monkeypatch.setattr(
        runner,
        "read_and_parse_deployment_file",
        lambda path: SimpleNamespace(target="http://manifest.local/"),
    )
    settings = _settings(tmp_path, inference_endpoint=None)
    assert runner.readiness_target(settings, card) == "http://manifest.local"


def test_should_cancel_reads_card(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    card = _card(cancel_requested=True)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    assert runner.should_cancel(_settings(tmp_path), card.id) is True


# ---------------------------------------------------------------------------
# Succès
# ---------------------------------------------------------------------------


def test_happy_path_publishes_benchmarks_garages_and_marks_done(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    card = _card()
    settings = _settings(tmp_path)
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: False)
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: True)
    deployed: list[dict[str, Any]] = []
    monkeypatch.setattr(
        runner,
        "deploy_manifest",
        lambda settings, path, *, board=None, **kwargs: deployed.append({"board": board, **kwargs}),
    )
    monkeypatch.setattr(runner, "garage_manifest", lambda *args, **kwargs: None)
    popen = _install_popen(monkeypatch, lines=(_progress_line(),))
    runner.run_card_pipeline(settings, card.id, sleep=lambda seconds: None)

    names = [name for name, _, _ in calls]
    assert names.index("mark_deploying") < names.index("mark_benching") < names.index("mark_done")
    assert deployed == [
        {"board": card.board, "keep_source": True, "expected_manifest_sha256": None}
    ]
    assert popen["kwargs"]["cwd"] == str(runner.PROJECT_ROOT)
    assert popen["kwargs"]["start_new_session"] is True
    assert popen["command"][0].endswith("python") or popen["command"][0].endswith("python3")
    stages = [
        args[0].stage
        for name, args, _ in calls
        if name == "mark_progress" and isinstance(args[0], BenchProgressReport)
    ]
    assert BenchProgressStage.DEPLOYING in stages
    assert BenchProgressStage.AWAITING_ROUTE in stages
    assert BenchProgressStage.GARAGING in stages
    assert BenchProgressStage.PREPARING in stages


def test_happy_path_reports_progress_and_garage_before_done(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    card = _card()
    settings = _settings(tmp_path)
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: False)
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: True)
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: None)
    monkeypatch.setattr(runner, "garage_manifest", lambda *args, **kwargs: None)
    _install_popen(monkeypatch, lines=(_progress_line(),))

    runner.run_card_pipeline(settings, card.id, sleep=lambda seconds: None)

    names = [name for name, _, _ in calls]
    assert names.index("mark_benching") < names.index("mark_done")
    garage_index = next(
        index
        for index, (name, args, _) in enumerate(calls)
        if name == "mark_progress"
        and args
        and isinstance(args[0], BenchProgressReport)
        and args[0].stage is BenchProgressStage.GARAGING
    )
    assert names.index("mark_done") > garage_index


def test_existing_endpoint_mode_skips_publication(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    card = _card()
    settings = _settings(tmp_path, deployment_mode="existing")
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: False)
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: True)
    deployed: list[Any] = []
    garaged: list[Any] = []
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: deployed.append(1))
    monkeypatch.setattr(runner, "garage_manifest", lambda *args, **kwargs: garaged.append(1))
    _install_popen(monkeypatch)

    runner.run_card_pipeline(settings, card.id, sleep=lambda seconds: None)

    assert deployed == []
    assert garaged == []
    assert "mark_done" in [name for name, _, _ in calls]


def test_unchecked_card_is_not_garaged(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    card = _card(garage_after_bench=False)
    settings = _settings(tmp_path)
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: False)
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: True)
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: None)
    garaged: list[Any] = []
    monkeypatch.setattr(runner, "garage_manifest", lambda *args, **kwargs: garaged.append(1))
    _install_popen(monkeypatch)

    runner.run_card_pipeline(settings, card.id, sleep=lambda seconds: None)

    assert garaged == []
    assert "mark_done" in [name for name, _, _ in calls]


def test_garage_flag_changed_during_bench_is_honoured(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    card = _card(garage_after_bench=True)
    latest = _card(id=card.id, garage_after_bench=False)
    sequence = [card, latest]

    def load(*args: Any) -> BenchCard:
        return sequence.pop(0) if sequence else latest

    settings = _settings(tmp_path)
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", load)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: False)
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: True)
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: None)
    garaged: list[Any] = []
    monkeypatch.setattr(runner, "garage_manifest", lambda *args, **kwargs: garaged.append(1))
    _install_popen(monkeypatch)

    runner.run_card_pipeline(settings, card.id, sleep=lambda seconds: None)

    assert garaged == []
    assert "mark_done" in [name for name, _, _ in calls]


def test_terminal_card_is_ignored(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    card = _card(execution_state=ExecutionState.FAILED)
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    runner.run_card_pipeline(_settings(tmp_path), card.id, sleep=lambda seconds: None)
    assert calls == []


# ---------------------------------------------------------------------------
# Échecs
# ---------------------------------------------------------------------------


def test_process_failure_garages_before_failure_note_and_keeps_tail(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    card = _card()
    settings = _settings(tmp_path)
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: False)
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: True)
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: None)
    garaged: list[Any] = []
    monkeypatch.setattr(runner, "garage_manifest", lambda *args, **kwargs: garaged.append(1))
    _install_popen(monkeypatch, lines=("boom tail\n",), codes=(1,))

    runner.run_card_pipeline(settings, card.id, sleep=lambda seconds: None)

    assert garaged == [1]
    failure = next(call for call in calls if call[0] == "mark_failed")
    note = failure[1][0]
    assert "code 1" in note
    assert "boom tail" in note
    assert failure[2]["cleanup_error"] is None
    names = [name for name, _, _ in calls]
    assert names.index("mark_failed") > names.index("mark_progress", names.index("mark_benching"))


def test_garage_failure_after_success_records_cleanup_error(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    card = _card()
    settings = _settings(tmp_path)
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: False)
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: True)
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: None)

    def failing_garage(*args: Any, **kwargs: Any) -> None:
        raise RuntimeError("garage cassé")

    monkeypatch.setattr(runner, "garage_manifest", failing_garage)
    _install_popen(monkeypatch)

    runner.run_card_pipeline(settings, card.id, sleep=lambda seconds: None)

    failure = next(call for call in calls if call[0] == "mark_failed")
    assert failure[2]["cleanup_error"] == "garage cassé"
    assert "repli du manifeste échoué" in failure[1][0]
    assert "mark_done" not in [name for name, _, _ in calls]


def test_failure_garage_error_keeps_original_note_and_cleanup(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    card = _card()
    settings = _settings(tmp_path)
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: False)
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: True)
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: None)

    def failing_garage(*args: Any, **kwargs: Any) -> None:
        raise RuntimeError("repli impossible")

    monkeypatch.setattr(runner, "garage_manifest", failing_garage)
    _install_popen(monkeypatch, lines=("cause première\n",), codes=(2,))

    runner.run_card_pipeline(settings, card.id, sleep=lambda seconds: None)

    failure = next(call for call in calls if call[0] == "mark_failed")
    note = failure[1][0]
    assert "code 2" in note
    assert "cause première" in note
    assert failure[2]["cleanup_error"] == "repli impossible"


def test_readiness_timeout_uses_persisted_anchor(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    old = datetime.now(UTC) - timedelta(hours=3)
    card = _card(deploy_started_at=old)
    settings = _settings(tmp_path)
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: False)
    probed: list[str] = []
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: probed.append(target) or False)
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: None)
    monkeypatch.setattr(runner, "garage_manifest", lambda *args, **kwargs: None)

    runner.run_card_pipeline(settings, card.id, sleep=lambda seconds: None)

    failure = next(call for call in calls if call[0] == "mark_failed")
    assert "route indisponible" in failure[1][0]
    assert probed == ["http://bench.local"]
    assert "mark_benching" not in [name for name, _, _ in calls]


def test_watchdog_uses_persisted_bench_anchor(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    old = datetime.now(UTC) - timedelta(hours=13)
    card = _card(bench_started_at=old)
    settings = _settings(tmp_path)
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: False)
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: True)
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: None)
    monkeypatch.setattr(runner, "garage_manifest", lambda *args, **kwargs: None)
    popen = _install_popen(monkeypatch)

    runner.run_card_pipeline(settings, card.id, sleep=lambda seconds: None)

    failure = next(call for call in calls if call[0] == "mark_failed")
    assert "garde de banc" in failure[1][0]
    assert "command" not in popen


def test_pipeline_never_raises_when_card_cannot_load(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    def broken(*args: Any, **kwargs: Any) -> BenchCard:
        raise RuntimeError("postgres indisponible")

    monkeypatch.setattr(runner, "load_card", broken)
    runner.run_card_pipeline(_settings(tmp_path), uuid4(), sleep=lambda seconds: None)


# ---------------------------------------------------------------------------
# Annulation
# ---------------------------------------------------------------------------


def test_cancel_before_deploy_marks_cancelled_without_publication(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    card = _card()
    settings = _settings(tmp_path)
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: True)
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: pytest.fail("publié"))

    runner.run_card_pipeline(settings, card.id, sleep=lambda seconds: None)

    assert [name for name, _, _ in calls] == ["mark_cancelled"]


def test_cancel_requested_active_card_is_garaged_then_cancelled_after_runner_loss(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    card = _card(execution_state=ExecutionState.BENCHING, cancel_requested=True)
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    garaged: list[tuple[Any, ...]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: True)
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: pytest.fail("publié"))
    monkeypatch.setattr(
        runner,
        "garage_manifest",
        lambda *args, **kwargs: garaged.append((args, kwargs)) or None,
    )

    runner.run_card_pipeline(_settings(tmp_path), card.id, sleep=lambda seconds: None)

    assert garaged
    assert garaged[0][0][1] == card.manifest_path
    assert garaged[0][1] == {"board": card.board}
    assert [name for name, _, _ in calls] == ["mark_cancelled"]


def test_lost_claim_stops_without_writing_a_terminal_state(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    card = _card()
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda settings, card_id: card)
    settings = _settings(tmp_path)

    runner.run_card_pipeline(
        settings,
        card.id,
        sleep=lambda seconds: None,
        fence=lambda: False,
    )

    assert calls == []


def test_fence_loss_during_cancellation_skips_terminal_write(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    card = _card()
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda settings, card_id: card)
    state = {"lost": False}

    def cancelled(*args: Any, **kwargs: Any) -> bool:
        state["lost"] = True
        return True

    monkeypatch.setattr(runner, "should_cancel", cancelled)
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: pytest.fail("publié"))

    runner.run_card_pipeline(
        _settings(tmp_path),
        card.id,
        sleep=lambda seconds: None,
        fence=lambda: not state["lost"],
    )

    names = [name for name, _, _ in calls]
    assert "mark_cancelled" not in names
    assert "mark_failed" not in names


def test_fence_loss_during_generic_failure_skips_terminal_write(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    card = _card()
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda settings, card_id: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: False)
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: True)
    state = {"lost": False}

    def failing_deploy(*args: Any, **kwargs: Any) -> None:
        state["lost"] = True
        raise RuntimeError("déploiement cassé")

    monkeypatch.setattr(runner, "deploy_manifest", failing_deploy)

    runner.run_card_pipeline(
        _settings(tmp_path),
        card.id,
        sleep=lambda seconds: None,
        fence=lambda: not state["lost"],
    )

    names = [name for name, _, _ in calls]
    assert "mark_failed" not in names
    assert "mark_done" not in names


def test_fence_loss_during_garage_failure_skips_terminal_write(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    card = _card()
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda settings, card_id: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: False)
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: True)
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: None)
    state = {"lost": False}

    def failing_garage(*args: Any, **kwargs: Any) -> None:
        state["lost"] = True
        raise RuntimeError("garage cassé")

    monkeypatch.setattr(runner, "garage_manifest", failing_garage)
    _install_popen(monkeypatch)

    runner.run_card_pipeline(
        _settings(tmp_path),
        card.id,
        sleep=lambda seconds: None,
        fence=lambda: not state["lost"],
    )

    names = [name for name, _, _ in calls]
    assert "mark_failed" not in names
    assert "mark_done" not in names


def test_cancel_during_readiness_marks_cancelled(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    card = _card()
    settings = _settings(tmp_path)
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    checks = iter([False, True])
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: next(checks, True))
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: False)
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: None)

    runner.run_card_pipeline(settings, card.id, sleep=lambda seconds: None)

    names = [name for name, _, _ in calls]
    assert "mark_cancelled" in names
    assert "mark_failed" not in names


def test_cancel_after_publication_garages_before_marking_cancelled(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    card = _card()
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    state = {"cancel": False, "garaged": 0}

    def deploying(*args: Any, **kwargs: Any) -> BenchCard:
        calls.append(("mark_deploying", args[2:], kwargs))
        return card.model_copy(update={"execution_state": ExecutionState.DEPLOYING})

    monkeypatch.setattr(runner, "mark_deploying", deploying)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: state["cancel"])
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: True)

    def deploy(*args: Any, **kwargs: Any) -> None:
        state["cancel"] = True

    monkeypatch.setattr(runner, "deploy_manifest", deploy)

    def garage(*args: Any, **kwargs: Any) -> None:
        state["garaged"] += 1

    monkeypatch.setattr(runner, "garage_manifest", garage)

    runner.run_card_pipeline(_settings(tmp_path), card.id, sleep=lambda seconds: None)

    names = [name for name, _, _ in calls]
    assert state["garaged"] == 1
    assert "mark_cancelled" in names


def test_cancel_after_publication_blocks_when_garage_fails(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    card = _card()
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    blocked: list[tuple[tuple[Any, ...], dict[str, Any]]] = []

    def deploying(*args: Any, **kwargs: Any) -> BenchCard:
        calls.append(("mark_deploying", args[2:], kwargs))
        return card.model_copy(update={"execution_state": ExecutionState.DEPLOYING})

    monkeypatch.setattr(runner, "mark_deploying", deploying)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    state = {"cancel": False}
    monkeypatch.setattr(runner, "should_cancel", lambda *args: state["cancel"])
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: True)

    def deploy(*args: Any, **kwargs: Any) -> None:
        state["cancel"] = True

    monkeypatch.setattr(runner, "deploy_manifest", deploy)
    monkeypatch.setattr(
        runner,
        "garage_manifest",
        lambda *args, **kwargs: (_ for _ in ()).throw(RuntimeError("disque plein")),
    )
    monkeypatch.setattr(
        runner.board,
        "block_card",
        lambda *args, **kwargs: blocked.append((args, kwargs)) or card,
    )

    runner.run_card_pipeline(_settings(tmp_path), card.id, sleep=lambda seconds: None)

    assert "mark_cancelled" not in [name for name, _, _ in calls]
    assert blocked
    assert blocked[0][1]["keep_placement"] is True
    assert "annulation en attente" in blocked[0][0][2]


def test_cancel_during_bench_kills_process_group_and_marks_cancelled(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    card = _card()
    settings = _settings(tmp_path)
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    state = {"cancel": False}
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: state["cancel"])
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: True)
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: None)
    monkeypatch.setattr(runner, "garage_manifest", lambda *args, **kwargs: None)

    def on_poll() -> None:
        state["cancel"] = True

    popen = _install_popen(monkeypatch, codes=(None,), on_poll=on_poll)
    killed: list[tuple[int, int]] = []
    monkeypatch.setattr(runner.os, "killpg", lambda pid, sig: killed.append((pid, sig)))
    monkeypatch.setattr(runner.os, "getpgid", lambda pid: pid)

    runner.run_card_pipeline(settings, card.id, sleep=lambda seconds: None)

    assert popen["process"].returncode == -15
    assert killed
    assert "mark_cancelled" in [name for name, _, _ in calls]
    assert "mark_failed" not in [name for name, _, _ in calls]


# ---------------------------------------------------------------------------
# Journal tordu
# ---------------------------------------------------------------------------


def test_torn_trailing_line_stays_pending(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    card = _card()
    settings = _settings(tmp_path)
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, card, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args: card)
    monkeypatch.setattr(runner, "should_cancel", lambda *args: False)
    monkeypatch.setattr(runner, "endpoint_ready", lambda target: True)
    monkeypatch.setattr(runner, "deploy_manifest", lambda *args, **kwargs: None)
    monkeypatch.setattr(runner, "garage_manifest", lambda *args, **kwargs: None)
    line = _progress_line(BenchProgressStage.BENCHMARKING)
    _install_popen(monkeypatch, lines=(line, "ligne tordue"))

    runner.run_card_pipeline(settings, card.id, sleep=lambda seconds: None)

    reports = [
        args[0]
        for name, args, _ in calls
        if name == "mark_progress" and isinstance(args[0], BenchProgressReport)
    ]
    assert any(report.stage is BenchProgressStage.BENCHMARKING for report in reports)
    assert "mark_done" in [name for name, _, _ in calls]


def _preflight_failure_pipeline(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    *,
    execution_state: ExecutionState = ExecutionState.BENCHING,
    garage_after_bench: bool = True,
    existing_endpoint: bool = False,
    garage_error: Exception | None = None,
    block_error: Exception | None = None,
    preflight_error: Exception | None = None,
    fence: Any = None,
) -> tuple[list[tuple[str, tuple[Any, ...], dict[str, Any]]], list[Any], list[Any]]:
    target = _card(
        campaign_profile="FIX-MS-VLLM",
        campaign_source="fixtures",
        execution_state=execution_state,
        garage_after_bench=garage_after_bench,
    )
    calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []
    _install_markers(monkeypatch, target, calls)
    monkeypatch.setattr(runner, "load_card", lambda *args, **kwargs: target)
    monkeypatch.setattr(runner, "bench_log_path", lambda *args, **kwargs: tmp_path / "bench.log")
    monkeypatch.setattr(runner, "existing_endpoint_mode", lambda settings: existing_endpoint)
    failure = preflight_error or RuntimeError("profil modifié")

    def fail_preflight(*args: Any, **kwargs: Any) -> None:
        raise failure

    monkeypatch.setattr(runner, "_campaign_preflight", fail_preflight)
    garaged: list[Any] = []

    def fake_garage(*args: Any, **kwargs: Any) -> None:
        garaged.append((args, kwargs))
        if garage_error is not None:
            raise garage_error

    monkeypatch.setattr(runner, "garage_manifest", fake_garage)
    blocked: list[Any] = []

    def fake_block(*args: Any, **kwargs: Any) -> BenchCard:
        blocked.append((args, kwargs))
        if block_error is not None:
            raise block_error
        return target

    monkeypatch.setattr(runner.board, "block_card", fake_block)
    runner.run_card_pipeline(
        object(), target.id, sleep=lambda _: None, owner="owner-a", fence=fence
    )
    return calls, garaged, blocked


def test_preflight_failure_garages_a_resumed_card_before_blocking(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    calls, garaged, blocked = _preflight_failure_pipeline(monkeypatch, tmp_path)

    assert len(garaged) == 1
    assert garaged[0][0][1] == "/tmp/manifest.yaml"
    assert len(blocked) == 1
    note = blocked[0][0][2]
    assert "campagne non publiable" in note
    assert "profil modifié" in note
    assert blocked[0][1] == {"owner": "owner-a", "keep_placement": False}
    assert not any(
        name in {"mark_deploying", "mark_benching", "mark_failed"} for name, _, _ in calls
    )


def test_preflight_failure_does_not_garage_a_pending_card(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    calls, garaged, blocked = _preflight_failure_pipeline(
        monkeypatch,
        tmp_path,
        execution_state=ExecutionState.PENDING,
    )

    assert garaged == []
    assert len(blocked) == 1
    assert blocked[0][1]["keep_placement"] is False
    assert calls == []


def test_preflight_does_not_garage_when_the_source_manifest_is_missing(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    _, garaged, blocked = _preflight_failure_pipeline(
        monkeypatch,
        tmp_path,
        preflight_error=runner.dropzone.DropzoneError("manifeste introuvable : /tmp/manifest.yaml"),
    )

    assert garaged == []
    assert len(blocked) == 1
    assert "manifeste introuvable" in blocked[0][0][2]
    assert blocked[0][1]["keep_placement"] is True


def test_preflight_failure_skips_garage_in_existing_endpoint_mode(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    _, garaged, blocked = _preflight_failure_pipeline(monkeypatch, tmp_path, existing_endpoint=True)

    assert garaged == []
    assert len(blocked) == 1
    assert blocked[0][1]["keep_placement"] is False


def test_preflight_failure_skips_garage_when_the_card_disables_it(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    _, garaged, blocked = _preflight_failure_pipeline(
        monkeypatch,
        tmp_path,
        garage_after_bench=False,
    )

    assert garaged == []
    assert len(blocked) == 1
    assert blocked[0][1]["keep_placement"] is True


def test_preflight_garage_failure_is_retained_in_the_block_note(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    _, garaged, blocked = _preflight_failure_pipeline(
        monkeypatch,
        tmp_path,
        garage_error=runner.dropzone.DropzoneError("manifeste publié introuvable"),
    )

    assert len(garaged) == 1
    assert len(blocked) == 1
    assert "manifeste publié introuvable" in blocked[0][0][2]
    assert blocked[0][1]["keep_placement"] is True


def test_preflight_garage_is_skipped_when_the_fence_is_lost(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    _, garaged, blocked = _preflight_failure_pipeline(
        monkeypatch,
        tmp_path,
        fence=lambda: False,
    )

    assert garaged == []
    assert blocked == []


def test_preflight_claim_loss_does_not_reverse_the_garage(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    calls, garaged, blocked = _preflight_failure_pipeline(
        monkeypatch,
        tmp_path,
        block_error=runner.board.BoardError("bail perdu"),
    )

    assert len(garaged) == 1
    assert len(blocked) == 1
    assert not any(
        name in {"mark_deploying", "mark_benching", "mark_failed"} for name, _, _ in calls
    )
