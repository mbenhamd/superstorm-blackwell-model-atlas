"""Tests du chargeur YAML GuideLLM et des métadonnées système."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, cast

import pytest
import yaml

from apps.engine.constants import BENCHMARK_CONFIG_PATH
from apps.engine.infra import file_loader
from apps.engine.infra.file_loader import (
    DEFAULT_GUIDELLM_TOKENIZER_PATH,
    format_json_file,
    generate_system_metadata_from_deployment_file,
    guidellm_output_directory,
    load_guidellm_configuration_from_yml,
    load_guidellm_rate_grid,
    load_system_metadata_from_yml,
    portable_guidellm_tokenizer,
    set_guidellm_output_directory,
    write_system_metadata_to_file,
)
from apps.engine.models.dataset import Dataset, GuidellmOverrides
from apps.engine.models.metadata import SystemMetadata

GUIDELLM_SETTINGS = BENCHMARK_CONFIG_PATH / "guidellm_settings.yml"


def synthetic_dataset(**overrides: object) -> Dataset:
    """Dataset synthétique minimal, surchargeable."""
    payload: dict[str, object] = {
        "graded": False,
        "is_run_by_default": True,
        "dataset_config": {
            "conversations": 12,
            "turns": 3,
            "prompt_tokens": 128,
            "output_tokens": 16,
        },
    }
    payload.update(overrides)
    return Dataset.model_validate(payload)


def metadata(**overrides: object) -> SystemMetadata:
    """Identité système minimale avec cible et nom servi."""
    payload: dict[str, object] = {
        "target": "http://127.0.0.1:8000",
        "served_model_name": "qwen3-8-fp8",
        "model": "Qwen/Qwen3-8B",
    }
    payload.update(overrides)
    return SystemMetadata.model_validate(payload)


def test_rate_grid_reads_the_frozen_file() -> None:
    assert load_guidellm_rate_grid(GUIDELLM_SETTINGS) == [
        1,
        2,
        4,
        8,
        16,
        32,
        48,
        64,
        96,
        128,
        160,
        192,
        224,
        256,
    ]


def test_rate_grid_accepts_a_directory_and_finds_the_settings_file() -> None:
    assert load_guidellm_rate_grid(BENCHMARK_CONFIG_PATH) == load_guidellm_rate_grid(
        GUIDELLM_SETTINGS
    )


def test_rate_grid_treats_an_integer_as_one_level(tmp_path: Path) -> None:
    path = tmp_path / "guidellm.yml"
    path.write_text(
        yaml.safe_dump({"spec": {"profile": {"kind": "concurrent", "streams": 3}}}),
        encoding="utf-8",
    )

    assert load_guidellm_rate_grid(path) == [3]


def test_rate_grid_rejects_a_file_without_profile_streams(tmp_path: Path) -> None:
    path = tmp_path / "guidellm.yml"
    path.write_text(yaml.safe_dump({"spec": {"profile": {}}}), encoding="utf-8")

    with pytest.raises(ValueError, match="profile.streams"):
        load_guidellm_rate_grid(path)


def test_load_system_metadata_from_yml_reads_the_manual_sample() -> None:
    loaded = load_system_metadata_from_yml(
        BENCHMARK_CONFIG_PATH / "system_metadata" / "manual" / "system_metadata.yml"
    )

    assert isinstance(loaded, SystemMetadata)
    assert loaded.served_model_name == "qwen3-8-fp8"
    assert loaded.target == "http://127.0.0.1:8000"


def test_load_system_metadata_from_yml_applies_overrides(tmp_path: Path) -> None:
    path = tmp_path / "metadata.yml"
    path.write_text(yaml.safe_dump({"served_model_name": "a"}), encoding="utf-8")

    loaded = load_system_metadata_from_yml(path, served_model_name="b")

    assert loaded.served_model_name == "b"


def test_load_system_metadata_from_yml_rejects_a_list(tmp_path: Path) -> None:
    path = tmp_path / "metadata.yml"
    path.write_text(yaml.safe_dump(["pas", "un", "mapping"]), encoding="utf-8")

    with pytest.raises(ValueError, match="invalides"):
        load_system_metadata_from_yml(path)


def test_configuration_injects_target_model_and_synthetic_shape() -> None:
    dataset = synthetic_dataset(
        guidellm_overrides={
            "sample_requests": 36,
            "warmup": 0.1,
            "cooldown": 0.2,
            "max_tokens": 64,
            "max_seconds": 120,
            "extras": {"ignore_eos": True},
        }
    )

    configuration = load_guidellm_configuration_from_yml(GUIDELLM_SETTINGS, dataset, metadata())

    spec = configuration.spec
    backend = cast(Any, spec.backend)
    data = cast(Any, spec.data[0])
    assert backend.target == "http://127.0.0.1:8000"
    assert backend.model == "qwen3-8-fp8"
    assert backend.max_tokens == 64
    assert backend.extras is not None
    assert backend.extras.body == {"ignore_eos": True}
    assert data.kind == "synthetic_text"
    assert data.prompt_tokens == 128
    assert data.output_tokens == 16
    assert data.turns == 3
    assert spec.data_loader.samples == 12
    assert cast(Any, spec.metrics).sample_size == 36
    assert spec.profile.warmup.percent == 0.1
    assert spec.profile.cooldown.percent == 0.2
    assert cast(Any, spec.constraints[0]).kind == "max_duration"
    assert cast(Any, spec.constraints[0]).seconds == 120
    assert cast(Any, spec.seed).kind == "static"
    assert cast(Any, spec.seed).value == 42


def test_configuration_sends_the_served_name_not_the_report_alias() -> None:
    system_metadata = metadata(overwrite_served_model_name="qwen3-8-report")

    configuration = load_guidellm_configuration_from_yml(
        GUIDELLM_SETTINGS,
        synthetic_dataset(),
        system_metadata,
    )

    backend = cast(Any, configuration.spec.backend)
    assert backend.model == "qwen3-8-fp8"
    assert system_metadata.model_identity == "qwen3-8-report"


def test_configuration_injects_a_file_dataset_path(tmp_path: Path) -> None:
    path = tmp_path / "perf.jsonl"
    path.write_text("", encoding="utf-8")
    dataset = Dataset.model_validate(
        {
            "graded": False,
            "is_run_by_default": True,
            "file_dataset": {
                "conversations": 2,
                "turns": 1,
                "expected_sha256": "0" * 64,
                "prompt_tokens": 128,
                "output_tokens": 16,
            },
            "guidellm_overrides": {"sample_requests": 2},
        }
    )

    configuration = load_guidellm_configuration_from_yml(
        GUIDELLM_SETTINGS, dataset, metadata(), path
    )

    assert cast(Any, configuration.spec.data[0]).kind == "json_file"
    assert cast(Any, configuration.spec.data[0]).path == path
    assert configuration.spec.data_loader.samples == 0
    assert cast(Any, configuration.spec.metrics).sample_size == 2


def test_configuration_requires_a_path_for_a_file_dataset() -> None:
    dataset = Dataset.model_validate(
        {
            "graded": False,
            "is_run_by_default": True,
            "file_dataset": {
                "conversations": 2,
                "turns": 1,
                "expected_sha256": "0" * 64,
                "prompt_tokens": 128,
                "output_tokens": 16,
            },
        }
    )

    with pytest.raises(ValueError, match="chemin"):
        load_guidellm_configuration_from_yml(GUIDELLM_SETTINGS, dataset, metadata())


def test_configuration_keeps_global_defaults_without_overrides() -> None:
    dataset = synthetic_dataset()

    configuration = load_guidellm_configuration_from_yml(GUIDELLM_SETTINGS, dataset, metadata())

    assert configuration.spec.profile.warmup.percent == 0.2
    assert configuration.spec.profile.cooldown.percent == 0.2
    assert configuration.spec.data_loader.samples == 12


def test_configuration_uses_completion_format_when_requested() -> None:
    dataset = synthetic_dataset(request_format="completion")

    configuration = load_guidellm_configuration_from_yml(GUIDELLM_SETTINGS, dataset, metadata())

    assert cast(Any, configuration.spec.backend).request_format == "/v1/completions"


def test_output_directory_round_trips(tmp_path: Path) -> None:
    previous = guidellm_output_directory()
    try:
        set_guidellm_output_directory(tmp_path / "run")
        assert guidellm_output_directory() == tmp_path / "run"
    finally:
        set_guidellm_output_directory(previous)


def test_configuration_can_set_the_output_directory(tmp_path: Path) -> None:
    previous = guidellm_output_directory()
    try:
        load_guidellm_configuration_from_yml(
            GUIDELLM_SETTINGS,
            synthetic_dataset(),
            metadata(),
            output_directory=tmp_path / "run",
        )
        assert guidellm_output_directory() == tmp_path / "run"
    finally:
        set_guidellm_output_directory(previous)


def test_format_json_file_reads_and_rewrites(tmp_path: Path) -> None:
    source = tmp_path / "source.json"
    source.write_text(json.dumps({"b": 2, "a": 1}), encoding="utf-8")
    destination = tmp_path / "nested" / "destination.json"

    payload = format_json_file(source, destination)

    assert payload == {"a": 1, "b": 2}
    assert json.loads(destination.read_text(encoding="utf-8")) == {"a": 1, "b": 2}
    assert destination.read_text(encoding="utf-8").endswith("\n")


def test_format_json_file_accepts_a_mapping(tmp_path: Path) -> None:
    destination = tmp_path / "data.json"

    assert format_json_file({"x": 1}, destination) == {"x": 1}
    assert json.loads(destination.read_text(encoding="utf-8")) == {"x": 1}


def test_write_and_reload_system_metadata(tmp_path: Path) -> None:
    source = metadata()

    written = write_system_metadata_to_file(source, tmp_path / "out" / "metadata.yml")

    assert written.exists()
    assert load_system_metadata_from_yml(written) == source


def test_write_system_metadata_accepts_reversed_arguments(tmp_path: Path) -> None:
    source = metadata()

    written = write_system_metadata_to_file(tmp_path / "metadata.yml", source)

    assert written == tmp_path / "metadata.yml"
    assert load_system_metadata_from_yml(written) == source


def test_generate_system_metadata_delegates_to_the_scraper(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    expected = metadata()
    manifest = tmp_path / "deployment.yml"
    manifest.write_text("", encoding="utf-8")
    seen: list[Path] = []

    def fake_read(path: str | Path) -> SystemMetadata:
        seen.append(Path(path))
        return expected

    monkeypatch.setattr(file_loader, "read_and_parse_deployment_file", fake_read)

    assert generate_system_metadata_from_deployment_file(manifest) == expected
    assert seen == [manifest]


def test_configuration_pins_vendored_tokenizer_offline(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from guidellm.data.tokenizers import TokenizerRegistry

    monkeypatch.setenv("HF_HUB_OFFLINE", "1")
    monkeypatch.setenv("TRANSFORMERS_OFFLINE", "1")

    configuration = load_guidellm_configuration_from_yml(
        GUIDELLM_SETTINGS, synthetic_dataset(), metadata()
    )

    tokenizer = cast(Any, configuration.spec.tokenizer)
    assert tokenizer.model == str(DEFAULT_GUIDELLM_TOKENIZER_PATH.resolve())
    assert tokenizer.load_kwargs.get("local_files_only") is True
    assert portable_guidellm_tokenizer(configuration) == "tokenizers/cl100k_base"
    loaded = TokenizerRegistry.create(tokenizer)()
    assert loaded.encode("hello world")


def test_configuration_fails_loudly_when_vendored_tokenizer_is_missing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(file_loader, "DEFAULT_GUIDELLM_TOKENIZER_PATH", tmp_path / "absent")

    with pytest.raises(FileNotFoundError, match="tokenizer GuideLLM introuvable"):
        load_guidellm_configuration_from_yml(GUIDELLM_SETTINGS, synthetic_dataset(), metadata())

    incomplete = tmp_path / "incomplete"
    incomplete.mkdir()
    (incomplete / "tokenizer_config.json").write_text("{}", encoding="utf-8")
    monkeypatch.setattr(file_loader, "DEFAULT_GUIDELLM_TOKENIZER_PATH", incomplete)

    with pytest.raises(FileNotFoundError, match="tokenizer.json"):
        load_guidellm_configuration_from_yml(GUIDELLM_SETTINGS, synthetic_dataset(), metadata())


def test_configuration_preserves_explicit_tokenizer_and_rejects_broken_local_paths(
    tmp_path: Path,
) -> None:
    base = yaml.safe_load(GUIDELLM_SETTINGS.read_text(encoding="utf-8"))

    hf_settings = tmp_path / "hf.yml"
    hf_payload = json.loads(json.dumps(base))
    hf_payload["spec"]["tokenizer"] = {"kind": "huggingface_auto", "model": "org/custom-tok"}
    hf_settings.write_text(yaml.safe_dump(hf_payload), encoding="utf-8")
    hf_config = load_guidellm_configuration_from_yml(hf_settings, synthetic_dataset(), metadata())
    assert cast(Any, hf_config.spec.tokenizer).model == "org/custom-tok"
    assert cast(Any, hf_config.spec.tokenizer).load_kwargs == {}
    assert portable_guidellm_tokenizer(hf_config) == "org/custom-tok"

    repo_rel_settings = tmp_path / "repo_rel.yml"
    rel_payload = json.loads(json.dumps(base))
    rel_payload["spec"]["tokenizer"] = {
        "kind": "huggingface_auto",
        "model": "tokenizers/cl100k_base",
    }
    repo_rel_settings.write_text(yaml.safe_dump(rel_payload), encoding="utf-8")
    rel_config = load_guidellm_configuration_from_yml(
        repo_rel_settings, synthetic_dataset(), metadata()
    )
    assert cast(Any, rel_config.spec.tokenizer).model == str(
        DEFAULT_GUIDELLM_TOKENIZER_PATH.resolve()
    )
    assert cast(Any, rel_config.spec.tokenizer).load_kwargs.get("local_files_only") is True

    missing_local = tmp_path / "missing_local.yml"
    missing_payload = json.loads(json.dumps(base))
    missing_payload["spec"]["tokenizer"] = {
        "kind": "huggingface_auto",
        "model": str(tmp_path / "does-not-exist"),
    }
    missing_local.write_text(yaml.safe_dump(missing_payload), encoding="utf-8")
    with pytest.raises(FileNotFoundError, match="tokenizer GuideLLM introuvable"):
        load_guidellm_configuration_from_yml(missing_local, synthetic_dataset(), metadata())

    file_local = tmp_path / "file_local.yml"
    file_payload = json.loads(json.dumps(base))
    file_payload["spec"]["tokenizer"] = {
        "kind": "huggingface_auto",
        "model": str(DEFAULT_GUIDELLM_TOKENIZER_PATH / "tokenizer.json"),
    }
    file_local.write_text(yaml.safe_dump(file_payload), encoding="utf-8")
    with pytest.raises(ValueError, match="répertoire"):
        load_guidellm_configuration_from_yml(file_local, synthetic_dataset(), metadata())


def test_portable_guidellm_tokenizer_never_leaks_host_paths() -> None:
    from apps.engine.constants import PROJECT_ROOT

    assert portable_guidellm_tokenizer(DEFAULT_GUIDELLM_TOKENIZER_PATH) == "tokenizers/cl100k_base"
    assert portable_guidellm_tokenizer("/opt/private/custom-tok") == "local:custom-tok"
    assert portable_guidellm_tokenizer("~/my-tok") == "local:my-tok"
    assert portable_guidellm_tokenizer("~alice") == "local:unknown"
    assert portable_guidellm_tokenizer("C:\\Users\\alice\\private\\tok") == "local:tok"
    assert portable_guidellm_tokenizer("\\\\corp-nas\\share\\tok") == "local:tok"
    assert portable_guidellm_tokenizer("private\\tok") == "local:tok"
    assert portable_guidellm_tokenizer("FILE:/home/alice/private/tok") == "local:tok"
    assert (
        portable_guidellm_tokenizer("https://user:secret@internal.corp.example/") == "local:unknown"
    )
    assert (
        portable_guidellm_tokenizer("https://internal.corp.example/tok?token=secret#frag")
        == "local:tok"
    )
    assert portable_guidellm_tokenizer(PROJECT_ROOT) != "."
    assert portable_guidellm_tokenizer("Qwen/Qwen3-8B") == "Qwen/Qwen3-8B"
    assert portable_guidellm_tokenizer({"config": {"spec": {"tokenizer": {"model": None}}}}) is None
    # Ne jamais confondre le modèle servi (config.model) avec le tokenizer GuideLLM.
    assert portable_guidellm_tokenizer({"config": {"model": "served-model"}}) is None


def test_resolve_tokenizer_path_handles_relative_path_and_case_insensitive_file_uri(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.chdir(tmp_path)
    resolved, is_local = file_loader.resolve_guidellm_tokenizer_path(Path("tokenizers/cl100k_base"))
    assert is_local is True
    assert resolved == str(DEFAULT_GUIDELLM_TOKENIZER_PATH.resolve())

    with pytest.raises(ValueError, match="URI file:"):
        file_loader.resolve_guidellm_tokenizer_path("FILE:///etc/passwd")


def test_unknown_key_transient_phase_mapping_is_not_silently_zeroed(tmp_path: Path) -> None:
    base = yaml.safe_load(GUIDELLM_SETTINGS.read_text(encoding="utf-8"))
    base["spec"]["profile"]["warmup"] = {"seconds": 30}
    bad_yaml = tmp_path / "bad_warmup.yml"
    bad_yaml.write_text(yaml.safe_dump(base), encoding="utf-8")

    with pytest.raises(ValueError, match="seconds"):
        load_guidellm_configuration_from_yml(bad_yaml, synthetic_dataset(), metadata())


def test_overrides_without_warmup_or_cooldown_keep_global_defaults() -> None:
    dataset = synthetic_dataset(guidellm_overrides={"max_tokens": 64})

    configuration = load_guidellm_configuration_from_yml(GUIDELLM_SETTINGS, dataset, metadata())

    assert configuration.spec.profile.warmup.percent == 0.2
    assert configuration.spec.profile.cooldown.percent == 0.2


def test_zero_warmup_and_cooldown_disable_transient_phases_for_budgeted_runs(
    tmp_path: Path,
) -> None:
    dataset = synthetic_dataset(guidellm_overrides={"warmup": 0.0, "cooldown": 0.0})

    configuration = load_guidellm_configuration_from_yml(GUIDELLM_SETTINGS, dataset, metadata())

    assert configuration.spec.profile.warmup.percent is None
    assert configuration.spec.profile.warmup.value is None
    assert configuration.spec.profile.cooldown.percent is None
    assert configuration.spec.profile.cooldown.value is None
    assert configuration.spec.profile.warmup.compute_limits(4, None) == (None, None)
    assert configuration.spec.profile.cooldown.compute_limits(4, None) == (None, None)

    base = yaml.safe_load(GUIDELLM_SETTINGS.read_text(encoding="utf-8"))
    base["spec"]["profile"]["warmup"] = 0.0
    base["spec"]["profile"]["cooldown"] = 0.0
    zero_yaml = tmp_path / "zero.yml"
    zero_yaml.write_text(yaml.safe_dump(base), encoding="utf-8")
    from_yaml = load_guidellm_configuration_from_yml(zero_yaml, synthetic_dataset(), metadata())
    assert from_yaml.spec.profile.warmup.compute_limits(4, None) == (None, None)
    assert from_yaml.spec.profile.cooldown.compute_limits(4, None) == (None, None)


@pytest.mark.parametrize(
    ("name", "conversations", "requests", "tokens"),
    [
        ("unique-prompts", 4000, 4000, 500),
        ("decode-intensive", 2000, 2000, 2500),
        ("chatbot-multiturn", 3500, 28000, 256),
        ("agentic-code", 512, 24576, 512),
        ("agentic-code-long", 256, 4864, 512),
    ],
)
def test_pinned_conversation_defaults_preserve_scenario_and_stored_shape(
    tmp_path: Path, name: str, conversations: int, requests: int, tokens: int
) -> None:
    from apps.engine.domains.benchmarks.database import dataset_shape_of
    from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml

    dataset = load_datasets_from_yml(BENCHMARK_CONFIG_PATH / "datasets.yml")[name]
    assert dataset.file_dataset and dataset.file_dataset.conversations == conversations
    assert conversations * dataset.file_dataset.turns == requests
    assert dataset.file_dataset.output_tokens == tokens
    long_code = name == "agentic-code-long"
    budgets = (
        {rate: max(8, rate) * 19 for rate in (1, 2, 4, 8, 16, 32, 48, 64, 96, 128)}
        if long_code
        else {}
    )
    previous = GuidellmOverrides(
        max_seconds=1800 if long_code else 360,
        warmup=0 if long_code else 0.2,
        cooldown=0 if long_code else 0.2,
        sample_requests=requests,
        requests_per_concurrency=budgets,
        max_tokens=tokens,
        extras={"ignore_eos": True},
    )
    legacy = dataset.model_copy(update={"guidellm_overrides": previous})
    # Existing rows compare duration, output cap and extras even when the
    # installed GuideLLM would infer the same values from a pinned file.
    assert dataset_shape_of(dataset) == dataset_shape_of(legacy)
    path = tmp_path / "input.jsonl"
    spec = load_guidellm_configuration_from_yml(GUIDELLM_SETTINGS, dataset, metadata(), path).spec
    old_spec = load_guidellm_configuration_from_yml(
        GUIDELLM_SETTINGS, legacy, metadata(), path
    ).spec
    assert cast(Any, old_spec.metrics).sample_size == requests
    assert cast(Any, spec.metrics).sample_size == 1
    assert spec.model_dump(exclude={"metrics"}) == old_spec.model_dump(exclude={"metrics"})
    assert spec.data_loader.samples == (conversations if long_code else 0)
    assert (
        spec.profile.warmup.percent == spec.profile.cooldown.percent == (None if long_code else 0.2)
    )


def test_pinned_probes_use_explicit_request_budgets(tmp_path: Path) -> None:
    from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml
    from apps.engine.domains.benchmarks.ladder import concurrency_levels_of

    registry = load_datasets_from_yml(BENCHMARK_CONFIG_PATH / "datasets.yml")
    for name in [
        "unique-prompts-smoke",
        *(f"prefill-intensive-{size}k-for-slo-threshold" for size in (16, 32, 64, 128)),
    ]:
        smoke = name == "unique-prompts-smoke"
        dataset = registry[name]
        assert dataset.file_dataset and dataset.file_dataset.expected_sha256
        assert dataset.unique_prompt_prefix and not dataset.is_run_by_default
        budgets = {1: 100, 2: 150} if smoke else {8: 160}
        assert concurrency_levels_of(dataset) == list(budgets)
        assert dataset.guidellm_overrides
        assert dataset.guidellm_overrides.requests_per_concurrency == budgets
        assert dataset.guidellm_overrides.max_seconds == (300 if smoke else 3600)
        config = load_guidellm_configuration_from_yml(
            GUIDELLM_SETTINGS, dataset, metadata(), dataset_path=tmp_path / "input.jsonl"
        )
        profile = cast(Any, config.spec.profile)
        assert profile.warmup.value == profile.cooldown.value == (5 if smoke else 10)
        assert config.spec.data_loader.samples == (200 if smoke else 320)


def test_sample_reservoir_does_not_limit_input_or_clobber_extras(tmp_path: Path) -> None:
    base = yaml.safe_load(GUIDELLM_SETTINGS.read_bytes())
    base["spec"]["backend"]["extras"] = {
        "headers": {"X-Mode": "test"},
        "params": {"a": 1},
        "body": {"keep": 3, "replace": "old"},
    }
    base["spec"]["profile"]["streams"] = 8
    path = tmp_path / "settings.yml"
    path.write_text(yaml.safe_dump(base))
    dataset = synthetic_dataset(
        guidellm_overrides={"sample_requests": 2, "extras": {"replace": "new"}}
    )
    configuration = load_guidellm_configuration_from_yml(path, dataset, metadata())
    spec = configuration.spec
    assert list(cast(Any, spec.profile).streams) == load_guidellm_rate_grid(path) == [8]
    assert spec.data_loader.samples == 12
    assert cast(Any, spec.metrics).sample_size == 2
    original = cast(Any, spec.backend).extras
    assert original.headers == {"X-Mode": "test"} and original.params == {"a": 1}
    assert original.body == {"keep": 3, "replace": "new"}
    file_loader._apply_guidellm_overrides(
        configuration,
        synthetic_dataset(guidellm_overrides={"sample_requests": 4, "extras": {"extra": 1}}),
    )
    assert cast(Any, spec.metrics).sample_size == 4
    assert spec.data_loader.samples == 12
    assert cast(Any, spec.backend).extras.headers == original.headers
    assert cast(Any, spec.backend).extras.body == {**original.body, "extra": 1}
    assert "extra" not in original.body


@pytest.mark.parametrize("streams", [True, -1, 0, [], [1, 1.5], [1, False]])
def test_rate_grid_rejects_malformed_levels(tmp_path: Path, streams: Any) -> None:
    with pytest.raises(ValueError, match="streams"):
        load_guidellm_rate_grid(
            tmp_path,
            settings_payload=yaml.safe_dump({"spec": {"profile": {"streams": streams}}}).encode(),
        )


def test_graded_files_stay_finite_and_retention_is_separate(tmp_path: Path) -> None:
    from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml

    datasets = load_datasets_from_yml(BENCHMARK_CONFIG_PATH / "datasets.yml")
    for name in ("agentic-code-long-v3-eval-sm", "agentic-code-long-v3"):
        ds = datasets[name]
        spec = load_guidellm_configuration_from_yml(
            GUIDELLM_SETTINGS, ds, metadata(), tmp_path / "test.jsonl"
        ).spec
        assert spec.data_loader.samples == (300 if ds.graded else 0)
        assert cast(Any, spec.metrics).sample_size == (900 if ds.graded else 5700)
