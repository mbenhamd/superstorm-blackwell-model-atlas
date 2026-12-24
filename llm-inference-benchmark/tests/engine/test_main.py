"""Tests du CLI de banc 029 : assemblage, options et helpers de glue."""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast

import pytest
from typer.testing import CliRunner

from apps.engine import main as cli
from apps.engine.constants import DATASETS_SETTINGS_PATH
from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml
from apps.engine.domains.campaigns.profiles import campaign_snapshot, load_campaign_profile
from apps.engine.infra.request_handlers import (
    CompatReasoningChatCompletionsRequestHandler,
    ReasoningChatCompletionsRequestHandler,
)
from apps.engine.models.bench_progress import BenchProgressStage
from apps.engine.models.metadata import SystemMetadata
from apps.engine.models.sustainable_throughput import EXPECTATIONS_BY_NAME
from apps.engine.settings import ProjectSettings


def _registry() -> dict[str, Any]:
    return load_datasets_from_yml(DATASETS_SETTINGS_PATH)


def _metadata(**overrides: Any) -> SystemMetadata:
    values: dict[str, Any] = {
        "gpu_type": "B200",
        "num_gpus": 8,
        "runtime_version": "vllm-openai-v0.8.1",
        "model": "Qwen/Qwen3-8B",
        "served_model_name": "qwen3-8b",
        "target": "http://sut:8000",
        "max_model_len": 200_000,
    }
    values.update(overrides)
    return SystemMetadata(**values)


class _FakeProgress:
    def __init__(self) -> None:
        self.announces: list[tuple[BenchProgressStage, str]] = []
        self.remaining_work: list[Any] = []

    def announce(self, stage: BenchProgressStage, detail: str = "") -> None:
        self.announces.append((stage, detail))


def test_help_lists_every_documented_option_without_truncation() -> None:
    options = (
        "--write-to-remote-storage",
        "--target-deployment-filepath",
        "--datasets",
        "--datasets-file",
        "--overwrite-served-model-name",
        "--metadata-override",
        "--early-stop",
        "--slo-preset",
        "--max-itl-ms",
        "--min-prefill-tok-s",
    )
    for columns in ("80", "200"):
        result = CliRunner().invoke(cli.app, ["--help"], env={"COLUMNS": columns})
        assert result.exit_code == 0
        for option in options:
            assert option in result.output, (columns, option)


def test_guidellm_report_source_points_at_the_vendored_template() -> None:
    assert cli.GUIDELLM_REPORT_TEMPLATE_PATH == Path(cli.__file__).resolve().parents[2] / (
        "public/index.html"
    )
    assert cli.GUIDELLM_REPORT_TEMPLATE_PATH.is_file()
    assert cli._guidellm_report_source() == str(cli.GUIDELLM_REPORT_TEMPLATE_PATH)


def test_resolve_system_metadata_manual_file_stays_verbatim(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    manual = tmp_path / "system_metadata" / "manual" / "system_metadata.yml"
    manual.parent.mkdir(parents=True)
    manual.write_text(
        "gpu_type: B200\n"
        "num_gpus: 8\n"
        "runtime_version: vllm-openai-v0.8.1\n"
        "model: Qwen/Qwen3-8B\n"
        "served_model_name: qwen3-8b\n"
        "target: http://sut:8000\n",
        encoding="utf-8",
    )

    metadata = cli._resolve_system_metadata(
        None,
        overwrite_served_model_name="ignored-name",
        metadata_override=["num_gpus=1"],
        config_folder=tmp_path,
    )

    assert metadata.num_gpus == 8
    assert metadata.served_model_name == "qwen3-8b"
    assert metadata.overwrite_served_model_name == ""


def test_resolve_system_metadata_scraped_applies_overrides_and_enforces_standard(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        cli,
        "generate_system_metadata_from_deployment_file",
        lambda _path: _metadata(num_gpus=8),
    )

    metadata = cli._resolve_system_metadata(
        "deployment.yaml",
        overwrite_served_model_name="custom-name",
        metadata_override=["num_gpus=4", "gpu_type=H100"],
    )

    assert metadata.num_gpus == 4
    assert metadata.gpu_type == "H100"
    assert metadata.model_identity == "custom-name"


def test_apply_campaign_recipe_preserves_endpoint_and_applies_fixture() -> None:
    fixtures = Path("config/campaigns/local-fixtures.csv")
    updated = cli._apply_campaign_recipe(
        _metadata(
            num_gpus=2,
            model="mistralai/Mistral-Medium-3.5-128B",
            overwrite_served_model_name="gpt2-fp8",
        ),
        "FIX-MS-VLLM",
        fixtures,
    )
    assert updated.target == "http://sut:8000"
    assert updated.num_gpus == 2
    assert updated.tensor_parallel_size == 2
    assert updated.max_model_len == 16384
    assert updated.quantization is None
    assert updated.extra_args["campaign_profile"] == "FIX-MS-VLLM"


def test_campaign_snapshot_mismatch_is_refused_before_any_call() -> None:
    fixtures = Path("config/campaigns/local-fixtures.csv")
    profile = load_campaign_profile("FIX-MS-VLLM", fixtures)
    expected = campaign_snapshot(profile)
    cli._validate_campaign_snapshot("FIX-MS-VLLM", fixtures, json.dumps(expected))

    expected["revision"] = "ancienne"
    with pytest.raises(ValueError, match="modifié"):
        cli._validate_campaign_snapshot("FIX-MS-VLLM", fixtures, json.dumps(expected))


def test_validated_campaign_profile_is_reused_by_the_recipe(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fixtures = Path("config/campaigns/local-fixtures.csv")
    loaded = load_campaign_profile("FIX-MS-VLLM", fixtures)
    calls: list[tuple[object, ...]] = []

    def fake_load(*args: object, **kwargs: object) -> object:
        calls.append(args)
        return loaded

    monkeypatch.setattr(cli, "load_campaign_profile", fake_load)
    validated = cli._validate_campaign_snapshot(
        "FIX-MS-VLLM", fixtures, json.dumps(campaign_snapshot(loaded))
    )
    updated = cli._apply_campaign_recipe(
        _metadata(num_gpus=2, model="mistralai/Mistral-Medium-3.5-128B"),
        "FIX-MS-VLLM",
        fixtures,
        profile=validated,
    )

    assert calls == [("FIX-MS-VLLM", fixtures)]
    assert updated.extra_args["campaign_profile"] == "FIX-MS-VLLM"
    assert updated.tensor_parallel_size == 2


def test_apply_campaign_recipe_refuses_pending_profile_before_any_call() -> None:
    with pytest.raises(ValueError, match="MI-078.*en attente"):
        cli._apply_campaign_recipe(_metadata(), "MI-078", Path("config/campaigns/mi355x.csv"))


def test_resolve_system_metadata_refuses_request_bearing_override(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        cli,
        "generate_system_metadata_from_deployment_file",
        lambda _path: _metadata(),
    )

    with pytest.raises(ValueError, match="served_model_name"):
        cli._resolve_system_metadata("deployment.yaml", metadata_override=["served_model_name=x"])


def test_load_selected_workloads_accepts_a_sealed_registry(tmp_path: Path) -> None:
    payload = DATASETS_SETTINGS_PATH.read_bytes()

    workloads = cli._load_selected_workloads(
        "agentic-code",
        tmp_path / "absent.yml",
        registry_payload=payload,
    )

    assert set(workloads) == {"agentic-code"}


def test_load_selected_workloads_default_all_and_named() -> None:
    default = cli._load_selected_workloads()
    assert set(default) == {"unique-prompts", "chatbot-multiturn", "agentic-code"}

    every = cli._load_selected_workloads("all")
    assert len(every) == len(_registry())

    named = cli._load_selected_workloads(["agentic-code-long-v3-eval-sm"])
    assert list(named) == ["agentic-code-long-v3-eval-sm"]


def test_e2e_dataset_fixture_stays_bounded_and_opt_in() -> None:
    fixture = Path(cli.__file__).resolve().parents[2] / "config" / "datasets.e2e.yml"
    datasets = load_datasets_from_yml(fixture)

    assert list(datasets) == ["unique-prompts-smoke"]
    overrides = datasets["unique-prompts-smoke"].guidellm_overrides
    assert overrides is not None
    assert overrides.max_seconds == 20.0
    assert overrides.warmup == 0.0
    assert overrides.cooldown == 0.0
    assert overrides.sample_requests == 20
    assert overrides.requests_per_concurrency == {1: 4, 2: 4}


def test_assert_graded_workloads_fit_context_checks_only_graded(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[tuple[SystemMetadata, int]] = []

    def fake_assert(metadata: SystemMetadata, floor: int) -> None:
        calls.append((metadata, floor))

    monkeypatch.setattr(cli, "assert_eval_context_fits", fake_assert)
    metadata = _metadata()
    registry = _registry()
    workloads = {
        "agentic-code-long-v3-eval": registry["agentic-code-long-v3-eval"],
        "agentic-code-long-v3-eval-sm": registry["agentic-code-long-v3-eval-sm"],
        "agentic-code": registry["agentic-code"],
    }

    cli._assert_graded_workloads_fit_context(workloads, metadata)

    assert [floor for _, floor in calls] == [
        cli.GRADED_WORKLOAD_MIN_MODEL_LEN["agentic-code-long-v3-eval"],
        cli.GRADED_WORKLOAD_MIN_MODEL_LEN["agentic-code-long-v3-eval-sm"],
    ]


def test_configure_multiprocessing_start_method_uses_forkserver_on_linux(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    observed: list[tuple[str, bool]] = []
    monkeypatch.setattr(cli.platform, "system", lambda: "Linux")
    monkeypatch.setattr(
        cli.multiprocessing,
        "set_start_method",
        lambda method, force=False: observed.append((method, force)),
    )

    assert cli._configure_multiprocessing_start_method() == "forkserver"
    assert observed == [("forkserver", True)]


def test_configure_multiprocessing_start_method_uses_spawn_elsewhere(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    observed: list[tuple[str, bool]] = []
    monkeypatch.setattr(cli.platform, "system", lambda: "Darwin")
    monkeypatch.setattr(
        cli.multiprocessing,
        "set_start_method",
        lambda method, force=False: observed.append((method, force)),
    )

    assert cli._configure_multiprocessing_start_method() == "spawn"
    assert observed == [("spawn", True)]


def test_resolve_early_stop_expectation_returns_none_without_opt_in() -> None:
    assert cli._resolve_early_stop_expectation(False, "classic") is None


def test_resolve_early_stop_expectation_uses_preset() -> None:
    assert cli._resolve_early_stop_expectation(True, "classic") == EXPECTATIONS_BY_NAME["classic"]


def test_resolve_early_stop_expectation_builds_custom_pair() -> None:
    expectation = cli._resolve_early_stop_expectation(True, "frontier", 12.5, 2500)

    assert expectation is not None
    assert expectation.name == "custom"
    assert expectation.max_itl_ms == 12.5
    assert expectation.min_prefill_speed_tok_s == 2500.0


def test_resolve_early_stop_expectation_refuses_half_a_pair() -> None:
    with pytest.raises(ValueError, match="ensemble"):
        cli._resolve_early_stop_expectation(True, max_itl_ms=12.5)


def test_resolve_early_stop_expectation_lists_valid_presets() -> None:
    with pytest.raises(ValueError, match="classic, frontier, low_latency"):
        cli._resolve_early_stop_expectation(True, "unknown")


def test_resolve_early_stop_expectation_validates_the_preset_without_opt_in() -> None:
    with pytest.raises(ValueError, match="preset SLO inconnu"):
        cli._resolve_early_stop_expectation(False, "unknown")


def test_guidellm_environment_contains_logging_report_and_offline_settings() -> None:
    environment = cli._guidellm_environment("spawn")

    assert environment["GUIDELLM__LOGGING__CONSOLE_LOG_LEVEL"] == "DEBUG"
    assert environment["GUIDELLM__LOGGING__DISABLED"] == "false"
    assert environment["GUIDELLM__LOGGING__CLEAR_LOGGERS"] == "false"
    assert environment["GUIDELLM__REPORT_GENERATION__SOURCE"] == str(
        cli.GUIDELLM_REPORT_TEMPLATE_PATH
    )
    assert environment["GUIDELLM__MP_CONTEXT_TYPE"] == "spawn"
    assert environment["HF_HUB_OFFLINE"] == "1"
    assert environment["TRANSFORMERS_OFFLINE"] == "1"


def test_work_plan_keeps_one_rate_for_graded_workloads() -> None:
    workloads = {
        "agentic-code": _registry()["agentic-code"],
        "agentic-code-long-v3-eval-sm": _registry()["agentic-code-long-v3-eval-sm"],
    }

    plan = cli._work_plan_for(workloads)

    graded_rates = [item.rate for item in plan if item.dataset == "agentic-code-long-v3-eval-sm"]
    assert graded_rates == [1]
    assert any(item.dataset == "agentic-code" for item in plan)


def test_load_configuration_disables_metric_sampling_for_graded(
    tmp_path: Path,
) -> None:
    dataset = _registry()["agentic-code-long-v3-eval-sm"]
    invocation = cli._BenchmarkInvocation(
        settings=ProjectSettings(_env_file=None),
        system_metadata=_metadata(),
        write_to_remote_storage=False,
        early_stop_expectation=None,
    )
    dataset_path = tmp_path / "eval.jsonl"
    dataset_path.write_text("", encoding="utf-8")

    configuration = cli._load_configuration(invocation, dataset, dataset_path, tmp_path)

    assert configuration.spec.metrics.sample_size is None
    handlers = configuration.spec.backend._request_handlers
    assert handlers["/v1/chat/completions"] is ReasoningChatCompletionsRequestHandler


def test_load_configuration_uses_compat_handlers_for_manual_amendments(
    tmp_path: Path,
) -> None:
    dataset = _registry()["agentic-code"]
    metadata = _metadata()
    metadata.request_body_amendments = {"ignore_eos": True}
    invocation = cli._BenchmarkInvocation(
        settings=ProjectSettings(_env_file=None),
        system_metadata=metadata,
        write_to_remote_storage=False,
        early_stop_expectation=None,
    )

    configuration = cli._load_configuration(invocation, dataset, tmp_path / "perf.jsonl", tmp_path)

    handlers = configuration.spec.backend._request_handlers
    assert handlers["/v1/chat/completions"] is CompatReasoningChatCompletionsRequestHandler


def test_load_configuration_keeps_native_handlers_after_a_successful_probe(
    tmp_path: Path,
) -> None:
    dataset = _registry()["agentic-code"]
    metadata = _metadata()
    metadata.request_body_amendments = {"stream": True, "stream_options": {"include_usage": True}}
    metadata.mark_standard_body_probe_accepted()
    invocation = cli._BenchmarkInvocation(
        settings=ProjectSettings(_env_file=None),
        system_metadata=metadata,
        write_to_remote_storage=False,
        early_stop_expectation=None,
    )

    configuration = cli._load_configuration(invocation, dataset, tmp_path / "perf.jsonl", tmp_path)

    handlers = configuration.spec.backend._request_handlers
    assert handlers["/v1/chat/completions"] is ReasoningChatCompletionsRequestHandler


def test_prepare_run_folder_returns_the_folder_resolved_by_storage(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    invocation = cli._BenchmarkInvocation(
        settings=ProjectSettings(_env_file=None),
        system_metadata=_metadata(),
        write_to_remote_storage=False,
        early_stop_expectation=None,
    )
    generated = tmp_path / "generated"
    resolved = tmp_path / "resolved"
    monkeypatch.setattr(cli, "generate_experiment_results_folder_path", lambda *a, **k: generated)
    monkeypatch.setattr(cli, "prepare_experiment_results_folder", lambda *a, **k: resolved)

    assert cli._prepare_run_folder(invocation, "dataset") == resolved


def test_run_dataset_benchmark_graded_preflights_and_grades(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    dataset = _registry()["agentic-code-long-v3-eval-sm"]
    invocation = cli._BenchmarkInvocation(
        settings=ProjectSettings(_env_file=None),
        system_metadata=_metadata(),
        write_to_remote_storage=True,
        early_stop_expectation=EXPECTATIONS_BY_NAME["classic"],
    )
    folder = tmp_path / "run"
    folder.mkdir()
    calls: dict[str, Any] = {}

    monkeypatch.setattr(cli, "_prepare_run_folder", lambda *_a, **_k: folder)
    monkeypatch.setattr(
        cli, "_build_dataset_file", lambda *_a, **_k: (tmp_path / "eval.jsonl", "abc")
    )
    monkeypatch.setattr(
        cli,
        "_load_configuration",
        lambda *_a, **_k: SimpleNamespace(
            spec=SimpleNamespace(metrics=SimpleNamespace(sample_size=None))
        ),
    )
    monkeypatch.setattr(
        cli,
        "preflight_eval_tokenizer",
        lambda *args, **kwargs: calls.setdefault("preflight", (args, kwargs)),
    )
    monkeypatch.setattr(
        cli,
        "run_benchmark_ladder",
        lambda *args, **kwargs: calls.setdefault("ladder", (args, kwargs)),
    )
    monkeypatch.setattr(cli, "format_json_file", lambda *_a, **_k: None)
    monkeypatch.setattr(
        cli,
        "grade_eval_run",
        lambda *args, **kwargs: calls.setdefault("grade", (args, kwargs)),
    )
    monkeypatch.setattr(
        cli,
        "_persist_results",
        lambda *args, **kwargs: calls.setdefault("persist", (args, kwargs)),
    )
    progress = _FakeProgress()

    result = cli._run_dataset_benchmark(
        invocation,
        "agentic-code-long-v3-eval-sm",
        dataset,
        cast(Any, progress),
        multiprocessing_method="spawn",
    )

    assert result == folder
    assert calls["preflight"][0][0] == "http://sut:8000"
    assert calls["preflight"][0][2] == 200_000
    assert calls["ladder"][0][6] == [1]
    assert calls["ladder"][0][5] is None
    assert calls["ladder"][1]["forced_rates"] == [1]
    assert calls["ladder"][1]["telemetry_endpoint"] is None
    assert calls["grade"][0][0] == folder
    assert calls["grade"][0][1] == "chat"
    assert calls["persist"][0][1] == folder
    stages = [stage for stage, _ in progress.announces]
    assert stages == [
        BenchProgressStage.DATASET,
        BenchProgressStage.GRADING,
        BenchProgressStage.PERSISTING,
    ]


@pytest.mark.parametrize("single_client", [True, False])
@pytest.mark.parametrize(("layout", "collect"), [("typed", True), ("v7", True), ("v7", False)])
def test_run_dataset_benchmark_perf_builds_gate_and_skips_grading(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, single_client: bool, layout: Any, collect: bool
) -> None:
    dataset = _registry()["agentic-code"]
    invocation = cli._BenchmarkInvocation(
        settings=ProjectSettings(_env_file=None, postgres_metrics_layout=layout),
        server_telemetry=collect,
        system_metadata=_metadata(),
        write_to_remote_storage=False,
        early_stop_expectation=EXPECTATIONS_BY_NAME["classic"],
        single_client=single_client,
    )
    folder = tmp_path / "run"
    folder.mkdir()
    calls: dict[str, Any] = {}

    monkeypatch.setattr(cli, "_prepare_run_folder", lambda *_a, **_k: folder)
    monkeypatch.setattr(
        cli, "_build_dataset_file", lambda *_a, **_k: (tmp_path / "perf.jsonl", "def")
    )
    monkeypatch.setattr(
        cli,
        "_load_configuration",
        lambda *_a, **_k: SimpleNamespace(
            spec=SimpleNamespace(metrics=SimpleNamespace(sample_size=1))
        ),
    )
    monkeypatch.setattr(
        cli,
        "run_benchmark_ladder",
        lambda *args, **kwargs: calls.setdefault("ladder", (args, kwargs)),
    )
    monkeypatch.setattr(cli, "format_json_file", lambda *_a, **_k: None)
    monkeypatch.setattr(cli, "grade_eval_run", lambda *_a, **_k: pytest.fail("pas de notation"))
    monkeypatch.setattr(cli, "_persist_results", lambda *_a, **_k: None)
    progress = _FakeProgress()

    cli._run_dataset_benchmark(
        invocation,
        "agentic-code",
        dataset,
        cast(Any, progress),
        multiprocessing_method="spawn",
    )

    gate = calls["ladder"][0][5]
    assert gate is not None
    assert gate.expectation == EXPECTATIONS_BY_NAME["classic"]
    expected = [1] if single_client else None
    assert calls["ladder"][0][6] == expected
    assert calls["ladder"][1]["forced_rates"] == expected
    endpoint = calls["ladder"][1]["telemetry_endpoint"]
    if collect and layout == "v7":
        assert endpoint.target == invocation.system_metadata.target
        assert endpoint.runtime_version == invocation.system_metadata.runtime_version
    else:
        assert endpoint is None
    plan = cli._work_plan_for({"agentic-code": dataset}, single_client=single_client)
    assert ([item.rate for item in plan] == [1]) == single_client
    stages = [stage for stage, _ in progress.announces]
    assert stages == [BenchProgressStage.DATASET, BenchProgressStage.PERSISTING]


def test_persist_results_is_a_noop_without_remote_storage(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    invocation = cli._BenchmarkInvocation(
        settings=ProjectSettings(_env_file=None),
        system_metadata=_metadata(),
        write_to_remote_storage=False,
        early_stop_expectation=None,
    )
    monkeypatch.setattr(
        cli, "write_results_to_database", lambda *_a, **_k: pytest.fail("pas d'écriture")
    )
    monkeypatch.setattr(
        cli, "delete_experiment_results_folder", lambda *_a, **_k: pytest.fail("pas de retraite")
    )

    cli._persist_results(invocation, tmp_path)


def test_persist_results_writes_then_retires_the_local_folder(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    invocation = cli._BenchmarkInvocation(
        settings=ProjectSettings(_env_file=None),
        system_metadata=_metadata(),
        write_to_remote_storage=True,
        early_stop_expectation=None,
    )
    calls: list[str] = []
    monkeypatch.setattr(cli, "assert_database_readable", lambda _s: calls.append("readable"))
    monkeypatch.setattr(
        cli, "write_results_to_database", lambda folder, _s: calls.append(f"write:{folder}")
    )
    monkeypatch.setattr(
        cli,
        "delete_experiment_results_folder",
        lambda folder, **kwargs: calls.append(f"delete:{folder}:{kwargs}"),
    )

    cli._persist_results(invocation, tmp_path)

    assert calls == [
        "readable",
        f"write:{tmp_path}",
        f"delete:{tmp_path}:{{'committed': True}}",
    ]


def test_persist_results_keeps_the_folder_when_the_write_fails(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    invocation = cli._BenchmarkInvocation(
        settings=ProjectSettings(_env_file=None),
        system_metadata=_metadata(),
        write_to_remote_storage=True,
        early_stop_expectation=None,
    )

    def failing_write(*_args: Any, **_kwargs: Any) -> None:
        raise RuntimeError("base indisponible")

    monkeypatch.setattr(cli, "assert_database_readable", lambda _s: None)
    monkeypatch.setattr(cli, "write_results_to_database", failing_write)
    monkeypatch.setattr(
        cli, "delete_experiment_results_folder", lambda *_a, **_k: pytest.fail("pas de retraite")
    )

    with pytest.raises(RuntimeError, match="base indisponible"):
        cli._persist_results(invocation, tmp_path)


def test_persist_results_confirms_sweep_stop_persistence_before_deleting(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "sweep_stop.json").write_text('{"stopped": true}\n', encoding="utf-8")
    invocation = cli._BenchmarkInvocation(
        settings=ProjectSettings(_env_file=None),
        system_metadata=_metadata(),
        write_to_remote_storage=True,
        early_stop_expectation=None,
    )
    calls: list[tuple[str, Any]] = []
    monkeypatch.setattr(
        cli, "assert_database_readable", lambda _s: calls.append(("readable", None))
    )
    monkeypatch.setattr(
        cli, "write_results_to_database", lambda folder, _s: calls.append(("write", folder))
    )
    monkeypatch.setattr(
        cli,
        "delete_experiment_results_folder",
        lambda folder, **kwargs: calls.append(("delete", (folder, kwargs))),
    )

    cli._persist_results(invocation, tmp_path)

    assert calls == [
        ("readable", None),
        ("write", tmp_path),
        ("delete", (tmp_path, {"committed": True, "sweep_stop_persisted": True})),
    ]


def test_persist_results_keeps_sweep_stop_folder_when_write_is_refused(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sidecar = tmp_path / "sweep_stop.json"
    sidecar.write_text('{"stopped": true, "stopped_after": 2}\n', encoding="utf-8")
    invocation = cli._BenchmarkInvocation(
        settings=ProjectSettings(_env_file=None),
        system_metadata=_metadata(),
        write_to_remote_storage=True,
        early_stop_expectation=None,
    )

    def failing_write(*_args: Any, **_kwargs: Any) -> None:
        raise ValueError("paliers supprimés")

    monkeypatch.setattr(cli, "assert_database_readable", lambda _s: None)
    monkeypatch.setattr(cli, "write_results_to_database", failing_write)
    monkeypatch.setattr(
        cli, "delete_experiment_results_folder", lambda *_a, **_k: pytest.fail("pas de retraite")
    )

    with pytest.raises(ValueError, match="paliers supprimés"):
        cli._persist_results(invocation, tmp_path)

    assert sidecar.is_file()


@pytest.mark.parametrize("force_c1", [False, True])
def test_main_wires_options_and_runs_each_selected_workload(
    force_c1: bool,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    metadata = _metadata()
    datasets_file = tmp_path / "datasets.yml"
    datasets_file.write_text("datasets:\n  agentic-code:\n    graded: false\n", encoding="utf-8")
    settings = ProjectSettings(_env_file=None)
    workload = _registry()["agentic-code"]
    progress = _FakeProgress()
    captured: dict[str, Any] = {}

    monkeypatch.setattr(cli, "ProjectSettings", lambda: settings)
    monkeypatch.setattr(
        cli, "assert_database_readable", lambda x: captured.setdefault("database", x)
    )
    monkeypatch.setattr(cli, "BenchRunProgress", lambda: progress)
    monkeypatch.setattr(cli, "_resolve_system_metadata", lambda *a, **k: metadata)
    monkeypatch.setattr(
        cli, "_probe_and_record_request_body_amendments", lambda m: captured.setdefault("probe", m)
    )

    def fake_load_selected(
        selection: Any,
        datasets_file: Any = None,
        **kwargs: Any,
    ) -> dict[str, Any]:
        captured["selection"] = selection
        captured["datasets_file"] = datasets_file
        captured["registry_payload"] = kwargs.get("registry_payload")
        return {"agentic-code": workload}

    monkeypatch.setattr(cli, "_load_selected_workloads", fake_load_selected)
    monkeypatch.setattr(
        cli,
        "_assert_graded_workloads_fit_context",
        lambda workloads, m: captured.setdefault("assert", (workloads, m)),
    )

    def fake_expectation(*args: Any) -> Any:
        captured["expectation"] = args
        return EXPECTATIONS_BY_NAME["classic"]

    monkeypatch.setattr(cli, "_resolve_early_stop_expectation", fake_expectation)

    def fake_work_plan(
        workloads: Any, *, single_client: bool, default_rates: list[int]
    ) -> list[Any]:
        assert default_rates == cli.load_guidellm_rate_grid(cli.BENCHMARK_CONFIG_PATH)
        assert single_client is force_c1
        captured["plan"] = workloads
        return []

    monkeypatch.setattr(cli, "_work_plan_for", fake_work_plan)
    monkeypatch.setattr(
        cli, "reclaim_console_logging", lambda: captured.setdefault("reclaim", True)
    )
    monkeypatch.setattr(cli, "_configure_multiprocessing_start_method", lambda: "spawn")
    monkeypatch.setattr(
        cli,
        "_run_dataset_benchmark",
        lambda *args, **kwargs: captured.setdefault("run", (args, kwargs)),
    )

    result = CliRunner().invoke(
        cli.app,
        [
            *(["--single-client", "--no-server-telemetry"] if force_c1 else []),
            "--write-to-remote-storage",
            "--target-deployment-filepath",
            "manifest.yaml",
            "--overwrite-served-model-name",
            "custom-name",
            "--metadata-override",
            "num_gpus=4",
            "--early-stop",
            "--slo-preset",
            "classic",
            "--datasets",
            "agentic-code",
            "--datasets-file",
            str(datasets_file),
        ],
        terminal_width=200,
    )

    assert result.exit_code == 0, result.output
    assert captured["database"] is settings
    assert captured["probe"] is metadata
    assert captured["selection"] == ["agentic-code"]
    assert captured["datasets_file"] == datasets_file
    assert captured["registry_payload"] == datasets_file.read_bytes()
    assert captured["assert"] == ({"agentic-code": workload}, metadata)
    assert captured["expectation"] == (True, "classic", None, None)
    assert captured["reclaim"] is True
    run_args, run_kwargs = captured["run"]
    invocation = run_args[0]
    assert invocation.single_client is force_c1
    assert invocation.settings is settings
    assert invocation.write_to_remote_storage is True
    assert invocation.server_telemetry is not force_c1
    assert invocation.early_stop_expectation == EXPECTATIONS_BY_NAME["classic"]
    assert invocation.target_deployment_filepath == Path("manifest.yaml")
    assert invocation.datasets_file == datasets_file
    assert run_args[1] == "agentic-code"
    assert run_kwargs["multiprocessing_method"] == "spawn"
    stages = [stage for stage, _ in progress.announces]
    assert stages == [BenchProgressStage.PREPARING] * 3


def test_campaign_recipe_refuses_an_empty_served_model_list(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    metadata = _metadata(served_model_name="ds")
    monkeypatch.setattr(cli, "verify_served_model", lambda target, expected: ())

    with pytest.raises(ValueError, match="/v1/models ne publie aucun modèle"):
        cli._verify_campaign_served_model(metadata)


def test_graded_context_refusal_names_the_workload(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    registry = _registry()
    workloads = {"agentic-code-long-v3-eval": registry["agentic-code-long-v3-eval"]}
    monkeypatch.setattr(
        cli,
        "assert_eval_context_fits",
        lambda metadata, floor: (_ for _ in ()).throw(ValueError("contexte insuffisant")),
    )

    with pytest.raises(ValueError, match="workload noté agentic-code-long-v3-eval"):
        cli._assert_graded_workloads_fit_context(workloads, _metadata())


def test_build_dataset_file_skips_builder_for_synthetic_workloads(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    registry = _registry()
    invocation = cli._BenchmarkInvocation(
        settings=ProjectSettings(_env_file=None),
        system_metadata=_metadata(),
        write_to_remote_storage=False,
        early_stop_expectation=None,
    )
    called: list[str] = []

    def fake_builder(**kwargs: Any) -> Any:
        called.append(str(kwargs["dataset_name"]))
        return SimpleNamespace(path=tmp_path / "perf.jsonl", sha256="a" * 64)

    monkeypatch.setattr(cli, "build_declared_file_dataset", fake_builder)

    e2e = load_datasets_from_yml(DATASETS_SETTINGS_PATH.with_name("datasets.e2e.yml"))
    synthetic_path, synthetic_sha = cli._build_dataset_file(
        invocation, "unique-prompts-smoke", e2e["unique-prompts-smoke"], tmp_path
    )
    assert (synthetic_path, synthetic_sha) == (None, "")
    assert called == []

    file_path, file_sha = cli._build_dataset_file(
        invocation, "agentic-code-long-v3", registry["agentic-code-long-v3"], tmp_path
    )
    assert file_path == tmp_path / "perf.jsonl"
    assert file_sha == "a" * 64
    assert called == ["agentic-code-long-v3"]


def test_graded_synthetic_workload_is_refused_with_value_error() -> None:
    from apps.engine.models.dataset import Dataset

    synthetic_graded = Dataset.model_validate(
        {
            "graded": True,
            "is_run_by_default": False,
            "dataset_config": {
                "conversations": 2,
                "turns": 1,
                "prompt_tokens": 16,
                "output_tokens": 8,
            },
        }
    )
    with pytest.raises(ValueError, match="exige un file_dataset"):
        cli._assert_graded_workloads_fit_context(
            {"agentic-code-long-v3-eval-sm": synthetic_graded}, _metadata()
        )


def test_persist_results_forwards_allow_metric_shrink_opt_in(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    invocation = cli._BenchmarkInvocation(
        settings=ProjectSettings(_env_file=None),
        system_metadata=_metadata(),
        write_to_remote_storage=True,
        early_stop_expectation=None,
        allow_metric_shrink=True,
    )
    seen: list[dict[str, Any]] = []
    monkeypatch.setattr(cli, "assert_database_readable", lambda _s: None)
    monkeypatch.setattr(
        cli,
        "write_results_to_database",
        lambda folder, _s, **kwargs: seen.append(kwargs),
    )
    monkeypatch.setattr(cli, "delete_experiment_results_folder", lambda *_a, **_k: None)

    cli._persist_results(invocation, tmp_path)

    assert seen == [{"allow_metric_shrink": True}]


def test_main_incompatible_storage_aborts_before_endpoint_probes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def incompatible(_settings: ProjectSettings) -> None:
        raise RuntimeError("incompatible generation schema")

    monkeypatch.setattr(cli, "_resolve_system_metadata", lambda *_a, **_k: _metadata())
    monkeypatch.setattr(cli, "assert_database_readable", incompatible)
    monkeypatch.setattr(cli, "_probe_and_record_request_body_amendments", lambda *_a: pytest.fail())
    monkeypatch.setattr(cli, "_run_dataset_benchmark", lambda *_a, **_k: pytest.fail())
    result = CliRunner().invoke(
        cli.app, ["--write-to-remote-storage", "--datasets", "agentic-code"]
    )
    assert isinstance(result.exception, RuntimeError)
    assert "incompatible generation schema" in str(result.exception)


@pytest.mark.parametrize("effective", [{}, {"max_tokens": 64}])
def test_manual_run_snapshots_effective_request_amendments(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, effective: dict[str, int]
) -> None:
    config = tmp_path / "config"
    manual = config / cli.MANUAL_SYSTEM_METADATA_RELATIVE_PATH
    manual.parent.mkdir(parents=True)
    original = _metadata(request_body_amendments={"max_tokens": 1}).model_dump_json()
    manual.write_text(original)
    (config / "guidellm_settings.yml").write_text("spec: {}\n")
    (config / "datasets.yml").write_text("datasets: {}\n")
    monkeypatch.setattr(cli, "BENCHMARK_CONFIG_PATH", config)
    metadata = cli._resolve_system_metadata()
    metadata.request_body_amendments = effective
    metadata.mark_standard_body_probe_accepted()
    invocation = cli._BenchmarkInvocation(ProjectSettings(_env_file=None), metadata, False, None)
    run = cli._prepare_run_folder(invocation, "agentic-code", run_root=tmp_path / "runs")
    saved = cli.load_system_metadata_from_yml(run / manual.name)
    assert saved.request_body_amendments == effective
    assert manual.read_text() == original


def test_settings_are_captured_once_for_plan_snapshot_and_execution(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    dataset = _registry()["unique-prompts"]
    settings_name = cli.GUIDELLM_SETTINGS_FILE_NAME
    profile = (
        (cli.BENCHMARK_CONFIG_PATH / settings_name)
        .read_bytes()
        .replace(
            b"    kind: openai_http", b"    kind: openai_http\n    api_key: ephemeral-test-value"
        )
    )
    settings = tmp_path / settings_name
    settings.write_bytes(profile)
    (tmp_path / "datasets.yml").write_text("datasets: {}\n")
    monkeypatch.setattr(cli, "BENCHMARK_CONFIG_PATH", tmp_path)
    invocation = cli._BenchmarkInvocation(
        ProjectSettings(_env_file=None),
        _metadata(),
        False,
        None,
        target_deployment_filepath=Path("deployment.yml"),
        settings_payload=profile,
    )
    settings.write_text("spec: {}\n")
    rates = cli.load_guidellm_rate_grid(settings, settings_payload=profile)
    folder = cli._prepare_run_folder(invocation, "unique-prompts", run_root=tmp_path / "runs")
    settings.unlink()
    scenario = cli._load_configuration(invocation, dataset, tmp_path / "perf.jsonl", folder)
    assert scenario.spec.profile.streams == rates
    assert scenario.spec.profile.warmup.percent == 0.2
    assert scenario.spec.backend.api_key
    assert "ephemeral-test-value" not in repr(invocation)
    saved = folder / settings_name
    assert "api_key" not in saved.read_text()
    assert "ephemeral-test-value" not in saved.read_text()
    assert cli.load_guidellm_rate_grid(saved) == rates
