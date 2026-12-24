"""Tests du wrapper d'invocation GuideLLM."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any, cast

import pytest
from guidellm.benchmark import BenchmarkScenario
from guidellm.data.loaders import torch as guidellm_torch
from guidellm.scheduler.dag import DAGExecutionState

from apps.engine.domains.benchmarks import bench
from apps.engine.infra import file_loader
from apps.engine.infra.file_loader import (
    DEFAULT_GUIDELLM_TOKENIZER_PATH,
    set_guidellm_output_directory,
)
from apps.engine.infra.guidellm_streaming import StreamingDatasetsIterator


def scenario() -> BenchmarkScenario:
    return BenchmarkScenario.model_validate(
        {
            "spec": {
                "backend": {"kind": "openai_http", "target": "http://x", "model": "m"},
                "data": [{"kind": "synthetic_text", "prompt_tokens": 8, "output_tokens": 2}],
                "profile": {"kind": "concurrent", "streams": [1]},
                "outputs": [{"kind": "json"}, {"kind": "console"}],
            }
        }
    )


class FakeReport:
    """Rapport sentinelle, l'identité suffit au wrapper."""


def test_cli_bounds_load_generator_and_restores_parent_on_error(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from guidellm.settings import reload_settings, settings

    from apps.engine.main import _guidellm_environment

    set_guidellm_output_directory(tmp_path / "run")
    caps = {
        "GUIDELLM__MAX_WORKER_PROCESSES": "4",
        "OMP_NUM_THREADS": "1",
        "OPENBLAS_NUM_THREADS": "1",
        "MKL_NUM_THREADS": "1",
        "NUMEXPR_NUM_THREADS": "1",
        "TOKENIZERS_PARALLELISM": "false",
    }

    async def fail_after_reload(*args: Any, **kwargs: Any) -> None:
        assert settings.max_worker_processes == 4
        assert {key: os.environ[key] for key in caps} == caps
        raise RuntimeError("benchmark interrupted")

    monkeypatch.setattr(bench, "benchmark_generative_text", fail_after_reload)
    try:
        with monkeypatch.context() as parent:
            for key in caps:
                parent.delenv(key, raising=False)
            parent.setenv("GUIDELLM__MAX_WORKER_PROCESSES", "9")
            parent.setenv("OMP_NUM_THREADS", "2")
            reload_settings()
            with pytest.raises(RuntimeError, match="benchmark interrupted"):
                bench.run_guidellm_benchmark(scenario(), _guidellm_environment("spawn"))
            assert settings.max_worker_processes == 9
            assert os.environ["OMP_NUM_THREADS"] == "2"
            assert "MKL_NUM_THREADS" not in os.environ
    finally:
        reload_settings()


def test_run_returns_the_guidellm_report(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    set_guidellm_output_directory(tmp_path / "run")
    report = FakeReport()
    captured: dict[str, Any] = {}

    async def fake_benchmark(configuration: Any, **kwargs: Any) -> tuple[Any, list[Any]]:
        captured["configuration"] = configuration
        captured["kwargs"] = kwargs
        return report, []

    monkeypatch.setattr(bench, "benchmark_generative_text", fake_benchmark)

    assert bench.run_guidellm_benchmark(scenario()) is report
    assert captured["kwargs"] == {"progress": False, "console": None}


def test_run_creates_the_configured_output_directory(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    output = tmp_path / "nested" / "run"
    set_guidellm_output_directory(output)

    async def fake_benchmark(configuration: Any, **kwargs: Any) -> tuple[Any, list[Any]]:
        return FakeReport(), []

    monkeypatch.setattr(bench, "benchmark_generative_text", fake_benchmark)

    bench.run_guidellm_benchmark(scenario())

    assert output.is_dir()


def test_run_points_serialized_outputs_at_the_run_directory(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    output = tmp_path / "run"
    set_guidellm_output_directory(output)
    configuration = scenario()

    async def fake_benchmark(configuration: Any, **kwargs: Any) -> tuple[Any, list[Any]]:
        return FakeReport(), []

    monkeypatch.setattr(bench, "benchmark_generative_text", fake_benchmark)

    bench.run_guidellm_benchmark(configuration)

    assert cast(Any, configuration.spec.outputs[0]).path == output
    assert not hasattr(configuration.spec.outputs[1], "path")


def test_run_points_sub_benchmark_outputs_at_the_run_directory(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    output = tmp_path / "run"
    set_guidellm_output_directory(output)
    configuration = BenchmarkScenario.model_validate(
        {
            "spec": {
                "backend": {"kind": "openai_http", "target": "http://x", "model": "m"},
                "data": [{"kind": "synthetic_text", "prompt_tokens": 8, "output_tokens": 2}],
                "profile": {"kind": "concurrent", "streams": [1]},
                "outputs": [{"kind": "json"}],
            },
            "benchmarks": [
                {"outputs": [{"kind": "json", "path": "/outside-a"}]},
            ],
        }
    )

    async def fake_benchmark(configuration: Any, **kwargs: Any) -> tuple[Any, list[Any]]:
        return FakeReport(), []

    monkeypatch.setattr(bench, "benchmark_generative_text", fake_benchmark)

    bench.run_guidellm_benchmark(configuration)

    effective = configuration.get_benchmarks()
    assert cast(Any, effective[0].outputs[0]).path == output
    override = cast(dict[str, Any], configuration.benchmarks[0])
    assert override["outputs"][0]["path"] == output


def test_run_points_mapping_outputs_without_path_at_the_run_directory(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    output = tmp_path / "run"
    set_guidellm_output_directory(output)
    configuration = BenchmarkScenario.model_validate(
        {
            "spec": {
                "backend": {"kind": "openai_http", "target": "http://x", "model": "m"},
                "data": [{"kind": "synthetic_text", "prompt_tokens": 8, "output_tokens": 2}],
                "profile": {"kind": "concurrent", "streams": [1]},
                "outputs": [{"kind": "json"}],
            },
            "benchmarks": [
                {"outputs": [{"kind": "json"}]},
            ],
        }
    )

    async def fake_benchmark(configuration: Any, **kwargs: Any) -> tuple[Any, list[Any]]:
        return FakeReport(), []

    monkeypatch.setattr(bench, "benchmark_generative_text", fake_benchmark)

    bench.run_guidellm_benchmark(configuration)

    override = cast(dict[str, Any], configuration.benchmarks[0])
    assert override["outputs"][0]["path"] == output


def test_run_points_indexed_sub_benchmark_outputs_at_the_run_directory(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    output = tmp_path / "run"
    set_guidellm_output_directory(output)
    configuration = BenchmarkScenario.model_validate(
        {
            "spec": {
                "backend": {"kind": "openai_http", "target": "http://x", "model": "m"},
                "data": [{"kind": "synthetic_text", "prompt_tokens": 8, "output_tokens": 2}],
                "profile": {"kind": "concurrent", "streams": [1]},
                "outputs": [{"kind": "json"}],
            },
            "benchmarks": [
                {"outputs[0].path": "/outside-a"},
            ],
        }
    )

    async def fake_benchmark(configuration: Any, **kwargs: Any) -> tuple[Any, list[Any]]:
        return FakeReport(), []

    monkeypatch.setattr(bench, "benchmark_generative_text", fake_benchmark)

    bench.run_guidellm_benchmark(configuration)

    effective = configuration.get_benchmarks()
    assert cast(Any, effective[0].outputs[0]).path == output
    override = cast(dict[str, Any], configuration.benchmarks[0])
    assert override["outputs[0].path"] == output


def test_run_points_indexed_output_mapping_at_the_run_directory(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    output = tmp_path / "run"
    set_guidellm_output_directory(output)
    configuration = BenchmarkScenario.model_validate(
        {
            "spec": {
                "backend": {"kind": "openai_http", "target": "http://x", "model": "m"},
                "data": [{"kind": "synthetic_text", "prompt_tokens": 8, "output_tokens": 2}],
                "profile": {"kind": "concurrent", "streams": [1]},
                "outputs": [{"kind": "json"}],
            },
            "benchmarks": [
                {"outputs[0]": {"kind": "json", "path": "/outside-a"}},
            ],
        }
    )

    async def fake_benchmark(configuration: Any, **kwargs: Any) -> tuple[Any, list[Any]]:
        return FakeReport(), []

    monkeypatch.setattr(bench, "benchmark_generative_text", fake_benchmark)

    bench.run_guidellm_benchmark(configuration)

    effective = configuration.get_benchmarks()
    assert cast(Any, effective[0].outputs[0]).path == output


def test_run_activates_streaming_and_bounded_retention(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    set_guidellm_output_directory(tmp_path / "run")
    original_mark_completed = DAGExecutionState.mark_completed
    observed: dict[str, Any] = {}

    async def fake_benchmark(configuration: Any, **kwargs: Any) -> tuple[Any, list[Any]]:
        observed["iterator"] = guidellm_torch.DatasetsIterator
        observed["mark_completed"] = DAGExecutionState.mark_completed
        return FakeReport(), []

    monkeypatch.setattr(bench, "benchmark_generative_text", fake_benchmark)

    bench.run_guidellm_benchmark(scenario())

    assert observed["iterator"] is StreamingDatasetsIterator
    assert observed["mark_completed"] is not original_mark_completed
    assert guidellm_torch.DatasetsIterator is not StreamingDatasetsIterator
    assert DAGExecutionState.mark_completed is original_mark_completed


def test_run_applies_and_restores_environment_variables(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    set_guidellm_output_directory(tmp_path / "run")
    monkeypatch.setenv("BENCH_KEEP", "before")
    monkeypatch.delenv("BENCH_NEW", raising=False)
    observed: dict[str, Any] = {}

    async def fake_benchmark(configuration: Any, **kwargs: Any) -> tuple[Any, list[Any]]:
        observed["keep"] = os.environ.get("BENCH_KEEP")
        observed["new"] = os.environ.get("BENCH_NEW")
        return FakeReport(), []

    monkeypatch.setattr(bench, "benchmark_generative_text", fake_benchmark)

    bench.run_guidellm_benchmark(scenario(), {"BENCH_KEEP": "during", "BENCH_NEW": "created"})

    assert observed == {"keep": "during", "new": "created"}
    assert os.environ["BENCH_KEEP"] == "before"
    assert "BENCH_NEW" not in os.environ


def test_run_restores_state_when_the_benchmark_fails(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    set_guidellm_output_directory(tmp_path / "run")
    monkeypatch.setenv("BENCH_KEEP", "before")
    original_mark_completed = DAGExecutionState.mark_completed

    async def failing_benchmark(configuration: Any, **kwargs: Any) -> tuple[Any, list[Any]]:
        raise RuntimeError("backend down")

    monkeypatch.setattr(bench, "benchmark_generative_text", failing_benchmark)

    with pytest.raises(RuntimeError, match="backend down"):
        bench.run_guidellm_benchmark(scenario(), {"BENCH_KEEP": "during"})

    assert os.environ["BENCH_KEEP"] == "before"
    assert DAGExecutionState.mark_completed is original_mark_completed
    assert guidellm_torch.DatasetsIterator is not StreamingDatasetsIterator


def test_run_accepts_historical_aliases(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    set_guidellm_output_directory(tmp_path / "run")
    report = FakeReport()

    async def fake_benchmark(configuration: Any, **kwargs: Any) -> tuple[Any, list[Any]]:
        return report, []

    monkeypatch.setattr(bench, "benchmark_generative_text", fake_benchmark)

    assert bench.run_guidellm_benchmark(scenario=scenario()) is report
    assert bench.run_guidellm_benchmark(config=scenario()) is report


def test_run_rejects_unknown_arguments() -> None:
    with pytest.raises(TypeError, match="arguments inconnus"):
        bench.run_guidellm_benchmark(scenario(), unexpected=True)


def test_run_pins_vendored_tokenizer_when_unset(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    set_guidellm_output_directory(tmp_path / "run")
    configuration = scenario()
    assert configuration.spec.tokenizer.model is None

    async def fake_benchmark(configuration: Any, **kwargs: Any) -> tuple[Any, list[Any]]:
        return FakeReport(), []

    monkeypatch.setattr(bench, "benchmark_generative_text", fake_benchmark)

    bench.run_guidellm_benchmark(configuration)

    tokenizer = cast(Any, configuration.spec.tokenizer)
    assert tokenizer.model == str(DEFAULT_GUIDELLM_TOKENIZER_PATH.resolve())
    assert tokenizer.load_kwargs.get("local_files_only") is True


def test_run_pins_sub_benchmark_tokenizer_overrides(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    set_guidellm_output_directory(tmp_path / "run")
    configuration = BenchmarkScenario.model_validate(
        {
            "spec": {
                "backend": {"kind": "openai_http", "target": "http://x", "model": "m"},
                "data": [{"kind": "synthetic_text", "prompt_tokens": 8, "output_tokens": 2}],
                "profile": {"kind": "concurrent", "streams": [1]},
                "tokenizer": {"kind": "huggingface_auto"},
                "outputs": [{"kind": "json"}],
            },
            "benchmarks": [
                {"tokenizer.model": None},
                {"tokenizer": {"kind": "huggingface_auto", "model": None}},
            ],
        }
    )

    async def fake_benchmark(configuration: Any, **kwargs: Any) -> tuple[Any, list[Any]]:
        return FakeReport(), []

    monkeypatch.setattr(bench, "benchmark_generative_text", fake_benchmark)

    bench.run_guidellm_benchmark(configuration)

    expected = str(DEFAULT_GUIDELLM_TOKENIZER_PATH.resolve())
    first = cast(dict[str, Any], configuration.benchmarks[0])
    second = cast(dict[str, Any], configuration.benchmarks[1])
    assert first["tokenizer.model"] == expected
    assert first["tokenizer.load_kwargs"]["local_files_only"] is True
    assert second["tokenizer"]["model"] == expected
    assert second["tokenizer"]["load_kwargs"]["local_files_only"] is True
    resolved = configuration.get_benchmarks()
    assert [cast(Any, item.tokenizer).model for item in resolved] == [expected, expected]
    assert [cast(Any, item.tokenizer).load_kwargs.get("local_files_only") for item in resolved] == [
        True,
        True,
    ]


def test_run_fails_before_creating_output_dir_when_tokenizer_missing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    output = tmp_path / "never-created"
    set_guidellm_output_directory(output)
    monkeypatch.setattr(file_loader, "DEFAULT_GUIDELLM_TOKENIZER_PATH", tmp_path / "absent")

    async def unexpected(*_args: Any, **_kwargs: Any) -> tuple[Any, list[Any]]:
        raise AssertionError("benchmark_generative_text ne doit pas être lancé")

    monkeypatch.setattr(bench, "benchmark_generative_text", unexpected)

    with pytest.raises(FileNotFoundError, match="tokenizer GuideLLM introuvable"):
        bench.run_guidellm_benchmark(scenario())

    assert not output.exists()


def test_run_pins_sub_benchmark_null_and_remote_hf_overrides(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    set_guidellm_output_directory(tmp_path / "run")
    configuration = BenchmarkScenario.model_validate(
        {
            "spec": {
                "backend": {"kind": "openai_http", "target": "http://x", "model": "m"},
                "data": [{"kind": "synthetic_text", "prompt_tokens": 8, "output_tokens": 2}],
                "profile": {"kind": "concurrent", "streams": [1]},
                "tokenizer": {"kind": "huggingface_auto"},
                "outputs": [{"kind": "json"}],
            },
            "benchmarks": [
                {},
                {"tokenizer.model": "org/custom-hf-tok"},
                {"tokenizer.model": None, "tokenizer.load_kwargs": None},
            ],
        }
    )
    cast(list[Any], configuration.benchmarks).append({"tokenizer": None})

    async def fake_benchmark(configuration: Any, **kwargs: Any) -> tuple[Any, list[Any]]:
        return FakeReport(), []

    monkeypatch.setattr(bench, "benchmark_generative_text", fake_benchmark)

    bench.run_guidellm_benchmark(configuration)

    expected = str(DEFAULT_GUIDELLM_TOKENIZER_PATH.resolve())
    resolved = configuration.get_benchmarks()
    assert cast(Any, resolved[0].tokenizer).model == expected
    assert cast(Any, resolved[0].tokenizer).load_kwargs.get("local_files_only") is True
    assert cast(Any, resolved[1].tokenizer).model == "org/custom-hf-tok"
    assert cast(Any, resolved[1].tokenizer).load_kwargs.get("local_files_only") is False
    assert cast(Any, resolved[2].tokenizer).model == expected
    assert cast(Any, resolved[2].tokenizer).load_kwargs.get("local_files_only") is True
    assert cast(Any, resolved[3].tokenizer).model == expected
    assert cast(Any, resolved[3].tokenizer).load_kwargs.get("local_files_only") is True


def test_http_clients_share_run_ca_and_restore_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    from apps.engine.domains.benchmarks.bench import _temporary_environment

    monkeypatch.delenv("SSL_CERT_FILE", raising=False)
    monkeypatch.setenv("REQUESTS_CA_BUNDLE", "test-bundle")
    with _temporary_environment(None):
        assert os.environ["SSL_CERT_FILE"] == "test-bundle"
    assert "SSL_CERT_FILE" not in os.environ
