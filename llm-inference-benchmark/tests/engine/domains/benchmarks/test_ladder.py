"""Tests de l'échelle de concurrence et de sa fusion de rapports."""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast

import pytest
from guidellm.benchmark import BenchmarkScenario
from guidellm.schemas.scheduler.constraints import (
    MaxDurationConstraintArgs,
    MaxRequestsConstraintArgs,
)

from apps.engine.domains.benchmarks import bench, ladder
from apps.engine.domains.benchmarks.progress import BenchRunProgress
from apps.engine.infra import file_loader
from apps.engine.infra.file_loader import (
    DEFAULT_GUIDELLM_TOKENIZER_PATH,
    guidellm_output_directory,
    set_guidellm_output_directory,
)
from apps.engine.models.bench_progress import BenchWorkItem
from apps.engine.models.dataset import Dataset, DatasetConfig, GuidellmOverrides
from apps.engine.models.sustainable_throughput import (
    EXPECTATIONS_BY_NAME,
    LatencyPerformanceExpectation,
)
from apps.engine.models.sweep_stop import SweepStopRecord, load_sweep_stop_record

_METADATA = SimpleNamespace(version=2, guidellm_version="0.8.1")


@pytest.fixture(autouse=True)
def _restore_output_directory() -> Any:
    previous = guidellm_output_directory()
    yield
    set_guidellm_output_directory(previous)


@pytest.fixture
def merged_report_class(monkeypatch: pytest.MonkeyPatch) -> type[Any]:
    monkeypatch.setattr(ladder, "GenerativeBenchmarksReport", _MergedReport)
    return _MergedReport


def _scenario(
    streams: tuple[int, ...] = (1, 2, 4),
    constraints: list[Any] | None = None,
) -> BenchmarkScenario:
    spec: dict[str, Any] = {
        "backend": {
            "kind": "openai_http",
            "target": "http://example.test",
            "model": "test-model",
        },
        "data": [{"kind": "synthetic_text", "prompt_tokens": 8, "output_tokens": 2}],
        "profile": {"kind": "concurrent", "streams": list(streams)},
    }
    if constraints is not None:
        spec["constraints"] = constraints
    return BenchmarkScenario.model_validate({"spec": spec})


def _streams(configuration: BenchmarkScenario) -> list[int]:
    return list(cast(Any, configuration.spec.profile).streams)


def _measured(level: int) -> SimpleNamespace:
    return SimpleNamespace(
        config={"strategy": {"max_concurrency": level}},
        scheduler_state=SimpleNamespace(end_processing_constraints={"max_duration": True}),
    )


def _level_report(level: int) -> SimpleNamespace:
    return SimpleNamespace(
        benchmarks=[_measured(level)],
        conclusions=[f"conclusion-{level}"],
        metadata=_METADATA,
        level=level,
    )


class _Runner:
    def __init__(self, reports: list[Any], error: BaseException | None = None) -> None:
        self.reports = list(reports)
        self.error = error
        self.configs: list[BenchmarkScenario] = []
        self.envs: list[Any] = []
        self.directories: list[Path] = []

    def __call__(
        self,
        configuration: BenchmarkScenario,
        env_variables: Any = None,
    ) -> Any:
        self.configs.append(configuration)
        self.envs.append(env_variables)
        self.directories.append(guidellm_output_directory())
        if self.error is not None:
            raise self.error
        if not self.reports:
            raise AssertionError("le faux lanceur n'a plus de rapport à rendre")
        return self.reports.pop(0)


class _Gate:
    def __init__(
        self,
        stop_after: int | None = None,
        *,
        fail_record: bool = False,
        expectation: Any = None,
    ) -> None:
        self.stop_after = stop_after
        self.fail_record = fail_record
        self.expectation = expectation or SimpleNamespace(name="frontier")
        self.assessments: list[Any] = []
        self.recorded: list[Any] = []

    def record(self, report: Any) -> Any:
        if self.fail_record:
            raise RuntimeError("échec de la porte")
        self.recorded.append(report)
        level = int(getattr(report, "level", len(self.assessments) + 1))
        assessment = SimpleNamespace(
            concurrency=level,
            passed=level == 1,
            ttft_p95_ms=float(level),
            itl_p95_ms=float(level) / 2,
            prefill_tokens_per_second=100.0 * level,
        )
        self.assessments.append(assessment)
        return assessment

    def should_stop(self) -> bool:
        return self.stop_after is not None and len(self.assessments) >= self.stop_after


class _Progress:
    def __init__(self) -> None:
        self.calls: list[tuple[Any, ...]] = []

    def start_level(self, dataset: str, rate: int) -> None:
        self.calls.append(("start", dataset, rate))

    def finish_current_level(self) -> None:
        self.calls.append(("finish",))

    def skip_level(self, dataset: str, rate: int) -> None:
        self.calls.append(("skip", dataset, rate))


class _MergedReport:
    def __init__(
        self,
        *,
        metadata: Any = None,
        config: Any = None,
        benchmarks: list[Any] | None = None,
        conclusions: list[Any] | None = None,
    ) -> None:
        self.metadata = metadata
        self.config = config
        self.benchmarks = list(benchmarks or [])
        self.conclusions = list(conclusions or [])
        self.saved_to: Path | None = None

    def save_file(self, path: Path) -> Path:
        self.saved_to = Path(path)
        self.saved_to.mkdir(parents=True, exist_ok=True)
        (self.saved_to / "benchmarks.json").write_text("{}\n", encoding="utf-8")
        return self.saved_to


def _dataset(budgets: dict[int, int] | None = None) -> Dataset:
    return Dataset(
        graded=False,
        is_run_by_default=True,
        dataset_config=DatasetConfig(
            conversations=4,
            turns=1,
            prompt_tokens=8,
            output_tokens=2,
        ),
        guidellm_overrides=GuidellmOverrides(
            requests_per_concurrency=budgets or {},
        ),
    )


def test_concurrency_levels_of_budget_keys_sorts_numerically() -> None:
    dataset = _dataset({16: 5, 2: 5, 4: 5})
    assert ladder.concurrency_levels_of(dataset, [1, 8]) == [2, 4, 16]

    other = _dataset({10: 5, 2: 5})
    assert ladder.concurrency_levels_of(other, [1, 8]) == [2, 10]


def test_concurrency_levels_of_falls_back_to_default_rates_and_yml(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dataset = _dataset()
    assert ladder.concurrency_levels_of(dataset, [8, 1, 4]) == [1, 4, 8]
    assert ladder.concurrency_levels_of(None, [4, 2]) == [2, 4]

    monkeypatch.setattr(ladder, "load_guidellm_rate_grid", lambda path: [16, 2])
    monkeypatch.setattr(ladder, "default_guidellm_settings_path", lambda: Path("x.yml"))
    assert ladder.concurrency_levels_of(None, None) == [2, 16]


def test_build_work_plan_preserves_mapping_order_and_sorts_levels() -> None:
    workloads = {
        "zeta": _dataset({16: 5, 2: 5}),
        "alpha": _dataset({8: 5, 1: 5}),
    }
    plan = ladder.build_work_plan(workloads, [1, 2])
    assert plan == [
        BenchWorkItem(dataset="zeta", rate=2),
        BenchWorkItem(dataset="zeta", rate=16),
        BenchWorkItem(dataset="alpha", rate=1),
        BenchWorkItem(dataset="alpha", rate=8),
    ]


def test_build_work_plan_accepts_iterable_and_empty_mapping() -> None:
    workloads = [("only", _dataset({4: 5, 1: 5}))]
    assert ladder.build_work_plan(workloads) == [
        BenchWorkItem(dataset="only", rate=1),
        BenchWorkItem(dataset="only", rate=4),
    ]
    assert ladder.build_work_plan({}) == []


def test_build_work_plan_reuses_a_generator_of_default_rates() -> None:
    workloads = {"first": _dataset(), "second": _dataset()}
    plan = ladder.build_work_plan(workloads, (rate for rate in [8, 2]))
    assert plan == [
        BenchWorkItem(dataset="first", rate=2),
        BenchWorkItem(dataset="first", rate=8),
        BenchWorkItem(dataset="second", rate=2),
        BenchWorkItem(dataset="second", rate=8),
    ]


def test_one_invocation_per_level_deep_copies_and_restores_output(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1, 2, 4))
    runner = _Runner([_level_report(1), _level_report(2), _level_report(4)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    previous = tmp_path / "previous"
    set_guidellm_output_directory(previous)

    base = tmp_path / "run"
    ladder.run_benchmark_ladder(configuration, output_directory=base)

    assert [_streams(config) for config in runner.configs] == [[1], [2], [4]]
    assert len({id(config) for config in runner.configs}) == 3
    assert runner.directories == [
        base / "concurrency-1",
        base / "concurrency-2",
        base / "concurrency-4",
    ]
    assert all(directory.is_dir() for directory in runner.directories)
    assert _streams(configuration) == [1, 2, 4]
    assert guidellm_output_directory() == previous


def test_level_configuration_is_isolated_from_caller_and_siblings(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1, 2))
    seen: list[list[int]] = []

    def runner(level_configuration: BenchmarkScenario, env_variables: Any = None) -> Any:
        seen.append(_streams(level_configuration))
        cast(Any, level_configuration.spec.profile).streams = [999]
        return _level_report(seen[-1][0])

    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    ladder.run_benchmark_ladder(configuration, output_directory=tmp_path / "run")

    assert _streams(configuration) == [1, 2]
    assert seen == [[1], [2]]


def test_budget_replaces_request_count_and_keeps_duration(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario(
        (1, 2),
        constraints=[
            MaxRequestsConstraintArgs(count=999),
            MaxDurationConstraintArgs(seconds=120),
        ],
    )
    runner = _Runner([_budget_report(2, 7)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)

    ladder.run_benchmark_ladder(
        configuration,
        dataset=_dataset({2: 7}),
        output_directory=tmp_path / "run",
    )

    assert runner.configs[0].spec.constraints == [
        MaxDurationConstraintArgs(seconds=120),
        MaxRequestsConstraintArgs(count=7),
    ]


def test_unbudgeted_levels_are_duration_bound(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1,), constraints=[])
    runner = _Runner([_level_report(1)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)

    ladder.run_benchmark_ladder(
        configuration,
        dataset=_dataset(),
        output_directory=tmp_path / "run",
    )

    assert runner.configs[0].spec.constraints == [
        MaxDurationConstraintArgs(seconds=ladder.DURATION_BOUND_SECONDS)
    ]


def test_unbudgeted_level_keeps_an_existing_duration(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1,), constraints=[MaxDurationConstraintArgs(seconds=120)])
    runner = _Runner([_level_report(1)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)

    ladder.run_benchmark_ladder(
        configuration,
        dataset=_dataset(),
        output_directory=tmp_path / "run",
    )

    assert runner.configs[0].spec.constraints == [MaxDurationConstraintArgs(seconds=120)]


def test_forced_rates_override_declared_budgets(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1, 2, 4))
    dataset = _dataset({2: 5, 4: 5}).model_copy(update={"graded": True})
    runner = _Runner([_level_report(1)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)

    ladder.run_benchmark_ladder(
        configuration,
        dataset=dataset,
        output_directory=tmp_path / "run",
        forced_rates=[1],
    )

    assert [_streams(item) for item in runner.configs] == [[1]]


def test_ladder_never_sets_max_concurrency(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1, 2))
    runner = _Runner([_level_report(1), _level_report(2)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)

    ladder.run_benchmark_ladder(configuration, output_directory=tmp_path / "run")

    for level_configuration in runner.configs:
        assert not hasattr(level_configuration.spec, "strategy")
        assert not hasattr(level_configuration.spec.profile, "max_concurrency")


def test_non_concurrent_profile_raises_type_error(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configuration = SimpleNamespace(spec=SimpleNamespace(profile=SimpleNamespace()))
    runner = _Runner([])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)

    with pytest.raises(TypeError, match="ConcurrentProfileArgs"):
        ladder.run_benchmark_ladder(cast(Any, configuration), output_directory=tmp_path / "run")
    assert runner.configs == []


def test_none_configuration_raises_type_error() -> None:
    with pytest.raises(TypeError, match="ConcurrentProfileArgs"):
        ladder.run_benchmark_ladder(cast(Any, None))


def test_merge_preserves_order_shape_and_base_config(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1, 2, 4))
    reports = [_level_report(1), _level_report(2), _level_report(4)]
    runner = _Runner(reports)
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)

    merged = ladder.run_benchmark_ladder(
        configuration,
        output_directory=tmp_path / "run",
    )

    assert merged.config is configuration
    assert merged.benchmarks == [
        _measured(1),
        _measured(2),
        _measured(4),
    ]
    assert merged.conclusions == [
        "conclusion-1",
        "conclusion-2",
        "conclusion-4",
    ]
    assert merged.metadata is _METADATA
    assert cast(Any, merged).saved_to == tmp_path / "run"
    assert (tmp_path / "run" / "benchmarks.json").is_file()


def test_zero_levels_save_an_empty_report_without_invoking_runner(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1,))
    runner = _Runner([])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)

    merged = ladder.run_benchmark_ladder(
        configuration,
        dataset=_dataset(),
        default_rates=[],
        output_directory=tmp_path / "run",
    )

    assert runner.configs == []
    assert merged.benchmarks == []
    assert cast(Any, merged).saved_to == tmp_path / "run"


def test_progress_emits_two_lines_per_shipped_level(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1, 2, 4))
    runner = _Runner([_level_report(1), _level_report(2), _level_report(4)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    progress = _Progress()

    ladder.run_benchmark_ladder(
        configuration,
        dataset_name="unique-prompts",
        progress=cast(Any, progress),
        output_directory=tmp_path / "run",
    )

    assert progress.calls == [
        ("start", "unique-prompts", 1),
        ("finish",),
        ("start", "unique-prompts", 2),
        ("finish",),
        ("start", "unique-prompts", 4),
        ("finish",),
    ]


def test_progress_skips_levels_after_a_gate_stop(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1, 2, 4, 8))
    runner = _Runner([_level_report(1), _level_report(2)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    progress = _Progress()
    gate = _Gate(stop_after=2)

    merged = ladder.run_benchmark_ladder(
        configuration,
        dataset_name="agentic-code",
        progress=cast(Any, progress),
        early_stop_gate=cast(Any, gate),
        output_directory=tmp_path / "run",
    )

    assert progress.calls == [
        ("start", "agentic-code", 1),
        ("finish",),
        ("start", "agentic-code", 2),
        ("skip", "agentic-code", 4),
        ("skip", "agentic-code", 8),
        ("finish",),
    ]
    assert merged.benchmarks == [_measured(1), _measured(2)]
    assert [report.level for report in gate.recorded] == [1, 2]


def test_reused_gate_stops_only_on_assessments_from_this_invocation(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((2, 3, 4))
    runner = _Runner([_level_report(2), _level_report(3)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    gate = _Gate(stop_after=0)
    gate.assessments.extend(
        [
            SimpleNamespace(concurrency=1, passed=False),
            SimpleNamespace(concurrency=2, passed=False),
        ]
    )

    merged = ladder.run_benchmark_ladder(
        configuration,
        early_stop_gate=cast(Any, gate),
        output_directory=tmp_path / "run",
    )

    assert merged.benchmarks == [_measured(2), _measured(3)]
    assert [report.level for report in gate.recorded] == [2, 3]
    assert not (tmp_path / "run" / "concurrency-4").exists()
    payload = json.loads((tmp_path / "run" / "sweep_stop.json").read_text(encoding="utf-8"))
    assert [level["concurrency"] for level in payload["levels"]] == [2, 3]


def test_gate_stop_writes_sidecar_and_omits_skipped_levels(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1, 2, 4, 8))
    runner = _Runner([_level_report(1), _level_report(2)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    base = tmp_path / "run"

    merged = ladder.run_benchmark_ladder(
        configuration,
        early_stop_gate=cast(Any, _Gate(stop_after=2)),
        output_directory=base,
    )

    assert merged.benchmarks == [_measured(1), _measured(2)]
    assert not (base / "concurrency-4").exists()
    assert not (base / "concurrency-8").exists()

    payload = json.loads((base / "sweep_stop.json").read_text(encoding="utf-8"))
    assert payload["stopped"] is True
    assert payload["expectation"] == "frontier"
    assert payload["stopped_after"] == 2
    assert payload["skipped_levels"] == [4, 8]
    assert "concurrence 2" in payload["reason"]
    assert "4, 8" in payload["reason"]
    assert [level["concurrency"] for level in payload["levels"]] == [1, 2]
    assert (base / "benchmarks.json").is_file()


def test_gate_without_stop_still_writes_a_complete_sidecar(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1, 2))
    runner = _Runner([_level_report(1), _level_report(2)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    base = tmp_path / "run"

    ladder.run_benchmark_ladder(
        configuration,
        early_stop_gate=cast(Any, _Gate(stop_after=None)),
        output_directory=base,
    )

    payload = json.loads((base / "sweep_stop.json").read_text(encoding="utf-8"))
    assert payload["stopped"] is False
    assert payload["stopped_after"] is None
    assert payload["skipped_levels"] == []
    assert [level["concurrency"] for level in payload["levels"]] == [1, 2]


def test_no_gate_writes_no_sidecar(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1,))
    runner = _Runner([_level_report(1)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    base = tmp_path / "run"

    ladder.run_benchmark_ladder(configuration, output_directory=base)

    assert not (base / "sweep_stop.json").exists()


def test_runner_failure_restores_output_directory_and_writes_nothing(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1,))
    runner = _Runner([], error=RuntimeError("boom"))
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    previous = tmp_path / "previous"
    set_guidellm_output_directory(previous)
    base = tmp_path / "run"

    with pytest.raises(RuntimeError, match="boom"):
        ladder.run_benchmark_ladder(configuration, output_directory=base)

    assert guidellm_output_directory() == previous
    assert not (base / "benchmarks.json").exists()
    assert not (base / "sweep_stop.json").exists()


def test_gate_failure_propagates_and_restores_output_directory(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1,))
    runner = _Runner([_level_report(1)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    previous = tmp_path / "previous"
    set_guidellm_output_directory(previous)
    base = tmp_path / "run"

    with pytest.raises(RuntimeError, match="échec de la porte"):
        ladder.run_benchmark_ladder(
            configuration,
            early_stop_gate=cast(Any, _Gate(fail_record=True)),
            output_directory=base,
        )

    assert guidellm_output_directory() == previous
    assert not (base / "benchmarks.json").exists()


def test_output_directory_defaults_to_global(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1,))
    runner = _Runner([_level_report(1)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    base = tmp_path / "global"
    set_guidellm_output_directory(base)

    ladder.run_benchmark_ladder(configuration)

    assert runner.directories == [base / "concurrency-1"]
    assert guidellm_output_directory() == base


def test_default_rates_come_from_scenario_streams(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((8, 2))
    runner = _Runner([_level_report(2), _level_report(8)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)

    ladder.run_benchmark_ladder(configuration, output_directory=tmp_path / "run")

    assert [_streams(config) for config in runner.configs] == [[2], [8]]


def test_runner_may_return_a_report_and_outputs_tuple(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1,))
    report = _level_report(1)
    monkeypatch.setattr(
        ladder,
        "run_guidellm_benchmark",
        lambda configuration, env_variables=None: (report, []),
    )

    merged = ladder.run_benchmark_ladder(
        configuration,
        output_directory=tmp_path / "run",
    )

    assert merged.benchmarks == [_measured(1)]


def test_merge_falls_back_for_non_pydantic_benchmarks() -> None:
    configuration = _scenario((1,))
    marker = object()
    report = SimpleNamespace(
        benchmarks=[marker],
        conclusions=[],
        metadata=None,
    )

    merged = ladder._merge_reports(configuration, [report])

    assert merged.benchmarks == [marker]
    assert merged.config is configuration
    assert merged.metadata.version == 2


def test_seam_delegates_to_bench_module(monkeypatch: pytest.MonkeyPatch) -> None:
    configuration = _scenario((1,))
    expected = object()
    calls: list[tuple[Any, Any]] = []

    def fake_bench(configuration: Any, env_variables: Any = None) -> Any:
        calls.append((configuration, env_variables))
        return expected

    monkeypatch.setattr(bench, "run_guidellm_benchmark", fake_bench)

    assert ladder.run_guidellm_benchmark(configuration, {"A": "B"}) is expected
    assert calls == [(configuration, {"A": "B"})]


def test_ungated_run_removes_stale_sweep_stop_sidecar(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1,))
    runner = _Runner([_level_report(1)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    base = tmp_path / "run"
    base.mkdir()
    (base / "sweep_stop.json").write_text('{"stopped": true}\n', encoding="utf-8")

    ladder.run_benchmark_ladder(configuration, output_directory=base)

    assert not (base / "sweep_stop.json").exists()


def test_runner_failure_restores_failed_level_in_progress_plan(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1, 2))
    runner = _Runner([], error=RuntimeError("boom"))
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    progress = BenchRunProgress(
        [BenchWorkItem(dataset="", rate=1), BenchWorkItem(dataset="", rate=2)]
    )

    with pytest.raises(RuntimeError, match="boom"):
        ladder.run_benchmark_ladder(
            configuration,
            progress=progress,
            output_directory=tmp_path / "run",
        )

    assert progress.current_work is None
    assert progress.completed_work == []
    assert progress.remaining_work == [
        BenchWorkItem(dataset="", rate=1),
        BenchWorkItem(dataset="", rate=2),
    ]


def test_gate_stop_records_custom_slo_thresholds_and_round_trips(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1, 2, 4, 8))
    runner = _Runner([_level_report(1), _level_report(2)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    custom = LatencyPerformanceExpectation(
        name="custom",
        min_prefill_speed_tok_s=1250.0,
        max_itl_ms=33.5,
        description="Seuils personnalisés",
    )
    base = tmp_path / "run"

    ladder.run_benchmark_ladder(
        configuration,
        early_stop_gate=cast(Any, _Gate(stop_after=2, expectation=custom)),
        output_directory=base,
    )

    loaded = load_sweep_stop_record(base)
    assert loaded.stopped is True
    assert loaded.expectation == "custom"
    assert loaded.max_itl_ms == 33.5
    assert loaded.min_prefill_speed_tok_s == 1250.0
    assert loaded.stopped_after == 2
    assert loaded.skipped_levels == [4, 8]
    assert [level.concurrency for level in loaded.levels] == [1, 2]
    assert SweepStopRecord.model_validate(loaded.model_dump(mode="json")) == loaded


def test_gate_stop_records_preset_slo_thresholds(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1, 2))
    runner = _Runner([_level_report(1), _level_report(2)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    base = tmp_path / "run"

    ladder.run_benchmark_ladder(
        configuration,
        early_stop_gate=cast(
            Any, _Gate(stop_after=None, expectation=EXPECTATIONS_BY_NAME["frontier"])
        ),
        output_directory=base,
    )

    loaded = load_sweep_stop_record(base)
    assert loaded.stopped is False
    assert loaded.expectation == "frontier"
    assert loaded.max_itl_ms == 50.0
    assert loaded.min_prefill_speed_tok_s == 1000.0
    assert loaded.stopped_after is None
    assert loaded.skipped_levels == []


def test_ladder_pins_tokenizer_on_configuration_and_levels(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
) -> None:
    configuration = _scenario((1, 2))
    runner = _Runner([_level_report(1), _level_report(2)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)

    merged = ladder.run_benchmark_ladder(configuration, output_directory=tmp_path / "run")

    expected = str(DEFAULT_GUIDELLM_TOKENIZER_PATH.resolve())
    assert merged.config.spec.tokenizer.model == expected
    assert [config.spec.tokenizer.model for config in runner.configs] == [expected, expected]


def test_ladder_fails_loudly_when_vendored_tokenizer_missing(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configuration = _scenario((1, 2))
    runner = _Runner([_level_report(1)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    monkeypatch.setattr(file_loader, "DEFAULT_GUIDELLM_TOKENIZER_PATH", tmp_path / "absent")

    with pytest.raises(FileNotFoundError, match="tokenizer GuideLLM introuvable"):
        ladder.run_benchmark_ladder(configuration, output_directory=tmp_path / "run")

    assert runner.configs == []


def _budget_report(level: int, count: int, stopped: str = "max_requests") -> SimpleNamespace:
    report = _level_report(level)
    report.benchmarks = [
        SimpleNamespace(
            config=_measured(level).config,
            scheduler_state=SimpleNamespace(
                processed_requests=count,
                successful_requests=count,
                errored_requests=0,
                end_queuing_constraints={"max_requests": True},
                end_processing_constraints={stopped: True},
            ),
        )
    ]
    return report


@pytest.mark.parametrize(
    ("count", "reason"), [(6, "max_requests"), (7, "max_duration"), (3, "requests_exhausted")]
)
def test_unfinished_budget_cannot_be_merged(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    merged_report_class: type[Any],
    count: int,
    reason: str,
) -> None:
    runner = _Runner([_budget_report(2, count, reason)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    with pytest.raises(ValueError, match="Incomplete request budget"):
        ladder.run_benchmark_ladder(
            _scenario(), dataset=_dataset({2: 7}), output_directory=tmp_path
        )
    assert not (tmp_path / "benchmarks.json").exists()


def test_explicit_workload_grid_and_forced_file_levels(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, merged_report_class: type[Any]
) -> None:
    from apps.engine.constants import BENCHMARK_CONFIG_PATH
    from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml
    from apps.engine.infra.file_loader import load_guidellm_configuration_from_yml

    custom = _dataset().model_copy(
        update={"guidellm_overrides": GuidellmOverrides(concurrencies=[8, 2])}
    )
    assert ladder.concurrency_levels_of(custom, [1]) == [2, 8]
    dataset = load_datasets_from_yml(BENCHMARK_CONFIG_PATH / "datasets.yml")[
        "prefill-intensive-16k-for-slo-threshold"
    ]
    from apps.engine.models.metadata import SystemMetadata

    configuration = load_guidellm_configuration_from_yml(
        BENCHMARK_CONFIG_PATH,
        dataset,
        SystemMetadata(target="https://example.test", served_model_name="model"),
        dataset_path=tmp_path / "perf.jsonl",
    )
    runner = _Runner([_budget_report(1, 200, "max_duration"), _budget_report(8, 160)])
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", runner)
    ladder.run_benchmark_ladder(
        configuration, dataset=dataset, forced_rates=[1, 8], output_directory=tmp_path
    )
    timed, budgeted = [scenario.spec for scenario in runner.configs]
    assert timed.data_loader.samples == 0
    assert budgeted.data_loader.samples == 320
    assert configuration.spec.data_loader.samples == 320
    assert cast(Any, budgeted.profile).warmup.compute_limits(160, 3600) == (None, 10)
    assert cast(Any, budgeted.profile).cooldown.compute_limits(160, 3600) == (None, 10)
    assert cast(Any, timed.profile).warmup.compute_limits(None, 3600) == (10, None)


def test_server_telemetry_brackets_only_measured_levels(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, merged_report_class: type[Any]
) -> None:
    events: list[str] = []
    samples = iter(
        [
            ladder.telemetry.EngineTelemetrySnapshot(
                prefix_cache_hits_total=5, prefix_cache_queries_total=10
            ),
            ladder.telemetry.EngineTelemetrySnapshot(
                prefix_cache_hits_total=5, prefix_cache_queries_total=20
            ),
            None,
            ladder.telemetry.EngineTelemetrySnapshot(spec_accept_length_gauge=2.5),
        ]
    )
    endpoint = ladder.TelemetryEndpoint("https://example.test/v1", "sglang", "trusted.pem")
    assert endpoint.target not in repr(endpoint)

    def scrape(url: str, *, ssl_verify: str) -> Any:
        assert url == endpoint.target and ssl_verify == endpoint.ssl_verify
        events.append("scrape")
        return next(samples)

    def run(config: BenchmarkScenario, _env: Any) -> Any:
        level = _streams(config)[0]
        events.append(str(level))
        report = _level_report(level)
        report.benchmarks = [_measured(level)]
        return report

    monkeypatch.setattr(ladder.telemetry, "scrape_engine_telemetry", scrape)
    monkeypatch.setattr(ladder.telemetry, "flush_prefix_cache", lambda *_a, **_k: pytest.fail())
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", run)
    ladder.run_benchmark_ladder(
        _scenario(),
        early_stop_gate=cast(Any, _Gate(stop_after=2)),
        output_directory=tmp_path,
        telemetry_endpoint=endpoint,
    )
    assert events == ["scrape", "1", "scrape", "scrape", "2", "scrape"]
    assert json.loads((tmp_path / "server_telemetry.json").read_text()) == {
        "1": {"prefix_cache_hit_rate": 0.0},
        "2": {"spec_decode_mean_acceptance_length": 2.5},
    }


@pytest.mark.parametrize(
    "mode", ["disabled", "unknown", "empty", "wrong_rate", "unavailable", "failed"]
)
def test_server_telemetry_never_reuses_stale_or_unattributed_measurements(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, merged_report_class: type[Any], mode: str
) -> None:
    saved = tmp_path / "server_telemetry.json"
    saved.write_text('{"1":{"prefix_cache_hit_rate":0.95}}')
    report = _level_report(1)
    report.benchmarks = [] if mode == "empty" else [_measured(2 if mode == "wrong_rate" else 1)]

    def scrape(*_a: Any, **_k: Any) -> Any:
        assert mode not in {"disabled", "unknown"}
        if mode != "unavailable":
            return ladder.telemetry.EngineTelemetrySnapshot(spec_accept_length_gauge=2.5)

    monkeypatch.setattr(ladder.telemetry, "scrape_engine_telemetry", scrape)
    error = RuntimeError("interrupted") if mode == "failed" else None
    monkeypatch.setattr(ladder, "run_guidellm_benchmark", _Runner([report], error=error))
    endpoint = ladder.TelemetryEndpoint(
        "https://example.test", "custom" if mode == "unknown" else "vllm"
    )

    def run() -> None:
        ladder.run_benchmark_ladder(
            _scenario((1,)),
            output_directory=tmp_path,
            telemetry_endpoint=None if mode == "disabled" else endpoint,
        )

    if error is not None:
        with pytest.raises(RuntimeError, match="interrupted"):
            run()
    elif mode in {"empty", "wrong_rate"}:
        with pytest.raises(ValueError, match="GuideLLM report"):
            run()
    else:
        run()
    assert saved.exists() == (mode in {"empty", "wrong_rate", "failed"})


def test_completed_failure_is_evidence_but_cancelled_work_is_not() -> None:
    benchmark = _budget_report(1, 10).benchmarks[0]
    state = benchmark.scheduler_state
    state.successful_requests = 0
    state.errored_requests = 10
    ladder._check_completion(benchmark, 1, 10, None)
    state.errored_requests = 9
    state.cancelled_requests = 1
    with pytest.raises(ValueError, match="Incomplete"):
        ladder._check_completion(benchmark, 1, 10, None)


def test_timed_file_exhaustion_and_graded_timeout_are_incomplete() -> None:
    from apps.engine.constants import BENCHMARK_CONFIG_PATH
    from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml

    dataset = load_datasets_from_yml(BENCHMARK_CONFIG_PATH / "datasets.yml")["unique-prompts"]
    for invalid in [None, SimpleNamespace(), _budget_report(1, 5, "max_errors").benchmarks[0]]:
        with pytest.raises(ValueError, match="Timed file"):
            ladder._check_completion(invalid, 1, None, dataset)
    with pytest.raises(ValueError, match="Timed file"):
        ladder._check_completion(
            _budget_report(1, 3, "requests_exhausted").benchmarks[0], 1, None, dataset
        )
    with pytest.raises(ValueError, match="Graded file"):
        ladder._check_completion(
            _budget_report(1, 3, "max_duration").benchmarks[0],
            1,
            None,
            dataset.model_copy(update={"graded": True}),
        )


def test_incomplete_synthetic_level_is_not_a_completed_measurement() -> None:
    with pytest.raises(ValueError, match="Missing completed stop"):
        ladder._check_completion(SimpleNamespace(), 1, None, None)
    with pytest.raises(ValueError, match="Missing completed stop"):
        ladder._check_completion(
            _budget_report(1, 1, "max_errors").benchmarks[0], 1, None, _dataset()
        )
    ladder._check_completion(
        _budget_report(1, 4, "requests_exhausted").benchmarks[0], 1, None, _dataset()
    )
