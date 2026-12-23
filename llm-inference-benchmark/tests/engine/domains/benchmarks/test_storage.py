"""Tests du dossier local d'un run (étape 025)."""

from __future__ import annotations

import hashlib
import os
import stat
from datetime import datetime
from pathlib import Path

import pytest
import yaml

from apps.engine.domains.benchmarks import storage
from apps.engine.domains.benchmarks.storage import (
    DATASETS_FILE_NAME,
    SYSTEM_METADATA_FILE_NAME,
    RunFolderConflictError,
    UnsafePathError,
    delete_experiment_results_folder,
    generate_experiment_results_folder_path,
    prepare_experiment_results_folder,
    remove_experiment_results_folder,
    retire_experiment_results_folder,
    validate_experiment_results_folder,
)
from apps.engine.infra.file_loader import (
    GUIDELLM_SETTINGS_FILE_NAME,
    load_system_metadata_from_yml,
)
from apps.engine.models.metadata import SystemMetadata


def _metadata(**overrides: object) -> SystemMetadata:
    values: dict[str, object] = {
        "gpu_type": "B300",
        "num_gpus": 2,
        "max_system_replicas": 1,
        "runtime_version": "vllm-openai-v0.8.1",
        "served_model_name": "qwen3-8-fp8",
        "model": "Qwen/Qwen3-8B",
        "target": "http://127.0.0.1:8000",
    }
    values.update(overrides)
    return SystemMetadata.model_validate(values)


def _config_folder(tmp_path: Path, *, manual: bool = True, **metadata_overrides: object) -> Path:
    folder = tmp_path / "config"
    folder.mkdir()
    (folder / GUIDELLM_SETTINGS_FILE_NAME).write_text("spec:\n  seed: 42\n", encoding="utf-8")
    (folder / DATASETS_FILE_NAME).write_text("datasets: {}\n", encoding="utf-8")
    if manual:
        manual_folder = folder / "system_metadata" / "manual"
        manual_folder.mkdir(parents=True)
        payload = _metadata(**metadata_overrides).model_dump(mode="json", exclude_none=True)
        (manual_folder / SYSTEM_METADATA_FILE_NAME).write_text(
            yaml.safe_dump(payload, sort_keys=False, allow_unicode=True),
            encoding="utf-8",
        )
    return folder


def _complete_run_folder(path: Path) -> Path:
    path.mkdir(parents=True, exist_ok=True)
    for name in (
        DATASETS_FILE_NAME,
        GUIDELLM_SETTINGS_FILE_NAME,
        SYSTEM_METADATA_FILE_NAME,
        "benchmarks.json",
    ):
        (path / name).write_text("{}\n", encoding="utf-8")
    return path


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _mode(path: Path) -> int:
    return stat.S_IMODE(path.stat().st_mode)


def test_generate_experiment_results_folder_path_is_relative_and_storage_compatible() -> None:
    moment = datetime(2026, 2, 23, 12, 53, 4, 123456)

    path = generate_experiment_results_folder_path("a_1x2B_b", "d", moment)

    assert isinstance(path, Path)
    assert not path.is_absolute()
    assert path.parts[:4] == ("a", "1x2B", "b", "d")
    assert path.parts[4].startswith("2026_02_23_12_53_04")
    assert len(path.parts) == 5
    assert str(path).startswith("a/1x2B/b/d/2")
    assert not Path("a").exists()


def test_generate_probe_matches_contract() -> None:
    generated = generate_experiment_results_folder_path("a_1x2B_b", "d")

    assert str(generated).startswith("a/1x2B/b/d/2")


def test_generate_rejects_traversal_and_empty_components() -> None:
    bad_short_ids = ("a_.._b", "a__b", "a_1x2B", "a_1x2B_b_c", "../a_1x2B_b")
    for short_id in bad_short_ids:
        with pytest.raises(ValueError):
            generate_experiment_results_folder_path(short_id, "d")

    for dataset in ("", ".", "..", "../d", "a/b", "a\\b", " d"):
        with pytest.raises(ValueError):
            generate_experiment_results_folder_path("a_1x2B_b", dataset)


def test_generate_is_unique_even_with_a_frozen_clock() -> None:
    moment = datetime(2026, 2, 23, 12, 53)

    first = generate_experiment_results_folder_path("a_1x2B_b", "d", moment)
    second = generate_experiment_results_folder_path("a_1x2B_b", "d", moment)

    assert first != second
    assert first.parent == second.parent
    assert first.name.startswith("2026_02_23_12_53")
    assert second.name.startswith("2026_02_23_12_53")


def test_generate_resolves_under_an_explicit_root(tmp_path: Path) -> None:
    root = tmp_path / "runs"

    generated = generate_experiment_results_folder_path("a_1x2B_b", "d", root=root)

    assert generated.is_absolute()
    assert generated.is_relative_to(root.resolve())
    assert not generated.exists()


def test_prepare_manual_declaration_seeds_the_folder(tmp_path: Path) -> None:
    config = _config_folder(tmp_path)
    metadata = _metadata()
    run_folder = (
        tmp_path
        / "runs"
        / "qwen3-8-fp8"
        / "1x2B300"
        / "vllm-openai-v0.8.1"
        / "d"
        / "2026_02_23_12_53"
    )

    prepared = prepare_experiment_results_folder(
        target_deployment_filepath=None,
        config_folder=config,
        experiment_results_folder=run_folder,
        system_metadata=metadata,
    )

    assert prepared == run_folder
    assert {path.name for path in run_folder.iterdir()} == {
        DATASETS_FILE_NAME,
        GUIDELLM_SETTINGS_FILE_NAME,
        SYSTEM_METADATA_FILE_NAME,
    }
    assert (run_folder / DATASETS_FILE_NAME).read_bytes() == (
        config / DATASETS_FILE_NAME
    ).read_bytes()
    assert (run_folder / GUIDELLM_SETTINGS_FILE_NAME).read_bytes() == (
        config / GUIDELLM_SETTINGS_FILE_NAME
    ).read_bytes()
    manual = config / "system_metadata" / "manual" / SYSTEM_METADATA_FILE_NAME
    assert (run_folder / SYSTEM_METADATA_FILE_NAME).read_bytes() == manual.read_bytes()
    assert load_system_metadata_from_yml(run_folder / SYSTEM_METADATA_FILE_NAME) == metadata


def test_prepare_seals_the_alternate_datasets_file(tmp_path: Path) -> None:
    config = _config_folder(tmp_path)
    alternate = tmp_path / "datasets.e2e.yml"
    alternate.write_text("datasets:\n  smoke:\n    graded: false\n", encoding="utf-8")
    run_folder = tmp_path / "runs" / "alternate"

    prepare_experiment_results_folder(
        target_deployment_filepath=None,
        config_folder=config,
        experiment_results_folder=run_folder,
        system_metadata=_metadata(),
        datasets_file=alternate,
    )

    assert (run_folder / DATASETS_FILE_NAME).read_bytes() == alternate.read_bytes()
    assert (run_folder / DATASETS_FILE_NAME).read_bytes() != (
        config / DATASETS_FILE_NAME
    ).read_bytes()


def test_prepare_seals_the_dataset_payload_snapshot(tmp_path: Path) -> None:
    config = _config_folder(tmp_path)
    run_folder = tmp_path / "runs" / "payload"
    payload = b"datasets:\n  smoke:\n    graded: false\n"

    prepare_experiment_results_folder(
        target_deployment_filepath=None,
        config_folder=config,
        experiment_results_folder=run_folder,
        system_metadata=_metadata(),
        datasets_file=tmp_path / "missing-after-read.yml",
        datasets_payload=payload,
    )

    assert (run_folder / DATASETS_FILE_NAME).read_bytes() == payload


def test_prepare_effective_metadata_wins_over_manual_yaml(tmp_path: Path) -> None:
    config = _config_folder(tmp_path, target="http://nested")
    metadata = _metadata(target="http://effective").model_copy(
        update={"tensor_parallel_size": 2, "overwrite_served_model_name": "recorded"}
    )
    run_folder = tmp_path / "runs" / "effective"

    prepare_experiment_results_folder(
        target_deployment_filepath=None,
        config_folder=config,
        experiment_results_folder=run_folder,
        system_metadata=metadata,
        write_effective_metadata=True,
    )

    loaded = load_system_metadata_from_yml(run_folder / SYSTEM_METADATA_FILE_NAME)
    assert loaded.target == "http://effective"
    assert loaded.tensor_parallel_size == 2
    assert loaded.overwrite_served_model_name == "recorded"


def test_prepare_manual_metadata_comes_from_nested_path_not_top_level_decoy(tmp_path: Path) -> None:
    config = _config_folder(tmp_path, target="http://nested")
    decoy = _metadata(target="http://decoy")
    (config / SYSTEM_METADATA_FILE_NAME).write_text(
        yaml.safe_dump(decoy.model_dump(mode="json", exclude_none=True), sort_keys=False),
        encoding="utf-8",
    )
    run_folder = tmp_path / "run"

    prepare_experiment_results_folder(None, config, run_folder, _metadata(target="http://passed"))

    loaded = load_system_metadata_from_yml(run_folder / SYSTEM_METADATA_FILE_NAME)
    assert loaded.target == "http://nested"


def test_prepare_deployment_serializes_the_invocation_metadata(tmp_path: Path) -> None:
    config = _config_folder(tmp_path, manual=False)
    metadata = _metadata(target="http://sentinel:8000")
    run_folder = tmp_path / "run"

    prepare_experiment_results_folder(
        str(tmp_path / "missing-deployment.yml"),
        config,
        run_folder,
        metadata,
    )

    assert load_system_metadata_from_yml(run_folder / SYSTEM_METADATA_FILE_NAME) == metadata
    assert not (run_folder / "missing-deployment.yml").exists()
    assert not (run_folder / "deployment.yml").exists()


def test_prepare_refuses_missing_manual_metadata_before_creating_the_folder(tmp_path: Path) -> None:
    config = _config_folder(tmp_path, manual=False)
    run_folder = tmp_path / "run"

    with pytest.raises(FileNotFoundError, match="manuelles"):
        prepare_experiment_results_folder(None, config, run_folder, _metadata())

    assert not run_folder.exists()


def test_prepare_refuses_missing_configuration_before_creating_the_folder(tmp_path: Path) -> None:
    config = _config_folder(tmp_path)
    (config / DATASETS_FILE_NAME).unlink()
    run_folder = tmp_path / "run"

    with pytest.raises(FileNotFoundError, match="configuration"):
        prepare_experiment_results_folder(None, config, run_folder, _metadata())

    assert not run_folder.exists()


def test_prepare_redacts_the_settings_api_key(tmp_path: Path) -> None:
    config = _config_folder(tmp_path)
    (config / GUIDELLM_SETTINGS_FILE_NAME).write_text(
        "spec:\n  backend:\n    kind: openai_http\n    api_key: SENTINEL\n    target: http://x\n",
        encoding="utf-8",
    )
    run_folder = tmp_path / "run"

    prepare_experiment_results_folder(None, config, run_folder, _metadata())

    snapshot = (run_folder / GUIDELLM_SETTINGS_FILE_NAME).read_text(encoding="utf-8")
    assert "SENTINEL" not in snapshot
    assert "api_key" not in snapshot
    assert "openai_http" in snapshot


def test_prepare_is_idempotent_and_preserves_existing_results(tmp_path: Path) -> None:
    config = _config_folder(tmp_path)
    run_folder = tmp_path / "run"

    prepare_experiment_results_folder(None, config, run_folder, _metadata())
    benchmarks = run_folder / "benchmarks.json"
    benchmarks.write_text('{"benchmarks": []}\n', encoding="utf-8")
    prepare_experiment_results_folder(None, config, run_folder, _metadata())

    assert benchmarks.read_text(encoding="utf-8") == '{"benchmarks": []}\n'
    assert {path.name for path in run_folder.iterdir()} == {
        "benchmarks.json",
        DATASETS_FILE_NAME,
        GUIDELLM_SETTINGS_FILE_NAME,
        SYSTEM_METADATA_FILE_NAME,
    }


def test_prepare_refuses_to_pair_existing_results_with_another_configuration(
    tmp_path: Path,
) -> None:
    config = _config_folder(tmp_path)
    run_folder = tmp_path / "run"
    prepare_experiment_results_folder(None, config, run_folder, _metadata())
    benchmarks = run_folder / "benchmarks.json"
    benchmarks.write_text('{"benchmarks": [{"run": "old"}]}\n', encoding="utf-8")
    old_settings = (run_folder / GUIDELLM_SETTINGS_FILE_NAME).read_bytes()
    (config / DATASETS_FILE_NAME).write_text("datasets:\n  changed: {}\n", encoding="utf-8")

    with pytest.raises(RunFolderConflictError, match="autre configuration"):
        prepare_experiment_results_folder(None, config, run_folder, _metadata())

    assert benchmarks.read_text(encoding="utf-8") == '{"benchmarks": [{"run": "old"}]}\n'
    assert (run_folder / GUIDELLM_SETTINGS_FILE_NAME).read_bytes() == old_settings


def test_prepare_refuses_results_without_their_input_generation(tmp_path: Path) -> None:
    config = _config_folder(tmp_path)
    run_folder = tmp_path / "run"
    run_folder.mkdir()
    (run_folder / "benchmarks.json").write_text('{"benchmarks": []}\n', encoding="utf-8")

    with pytest.raises(RunFolderConflictError, match="incomplet"):
        prepare_experiment_results_folder(None, config, run_folder, _metadata())


def test_prepare_failed_metadata_write_preserves_resumable_data(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    config = _config_folder(tmp_path)
    run_folder = tmp_path / "run"
    run_folder.mkdir()
    old_metadata = run_folder / SYSTEM_METADATA_FILE_NAME
    old_metadata.write_text("old: true\n", encoding="utf-8")
    benchmarks = run_folder / "benchmarks.json"
    benchmarks.write_text('{"benchmarks": [1]}\n', encoding="utf-8")

    def failing_writer(metadata: SystemMetadata, path: str | Path) -> Path:
        target = Path(path)
        target.write_text("partial\n", encoding="utf-8")
        raise OSError("disque plein")

    monkeypatch.setattr(storage, "write_system_metadata_to_file", failing_writer)

    with pytest.raises(OSError, match="disque plein"):
        prepare_experiment_results_folder("manifest.yml", config, run_folder, _metadata())

    assert old_metadata.read_text(encoding="utf-8") == "old: true\n"
    assert benchmarks.read_text(encoding="utf-8") == '{"benchmarks": [1]}\n'
    assert not any(path.name.startswith(".prepare-") for path in run_folder.iterdir())


def test_prepare_failure_leaves_no_new_run_folder(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    config = _config_folder(tmp_path)
    run_folder = tmp_path / "runs" / "a" / "b" / "c" / "d" / "2026_02_23_12_53"

    def failing_writer(metadata: SystemMetadata, path: str | Path) -> Path:
        Path(path).write_text("partial\n", encoding="utf-8")
        raise OSError("disque plein")

    monkeypatch.setattr(storage, "write_system_metadata_to_file", failing_writer)

    with pytest.raises(OSError):
        prepare_experiment_results_folder("manifest.yml", config, run_folder, _metadata())

    assert not run_folder.exists()


def test_prepare_sets_private_permissions(tmp_path: Path) -> None:
    config = _config_folder(tmp_path)
    run_folder = tmp_path / "runs" / "a" / "b" / "c" / "d" / "2026_02_23_12_53"

    prepare_experiment_results_folder(None, config, run_folder, _metadata())

    assert _mode(run_folder) == 0o700
    for name in (DATASETS_FILE_NAME, GUIDELLM_SETTINGS_FILE_NAME, SYSTEM_METADATA_FILE_NAME):
        assert _mode(run_folder / name) == 0o600


def test_prepare_rejects_destination_outside_workspace_root(tmp_path: Path) -> None:
    config = _config_folder(tmp_path)
    root = tmp_path / "runs"
    root.mkdir()
    outside = tmp_path / "outside"

    with pytest.raises(UnsafePathError):
        prepare_experiment_results_folder(None, config, outside, _metadata(), workspace_root=root)

    assert not outside.exists()


def test_prepare_accepts_relative_destination_under_workspace_root(tmp_path: Path) -> None:
    config = _config_folder(tmp_path)
    root = tmp_path / "runs"
    root.mkdir()

    prepared = prepare_experiment_results_folder(
        None, config, Path("a/1x2B/b/d/2026_02_23_12_53"), _metadata(), workspace_root=root
    )

    assert prepared == root / "a" / "1x2B" / "b" / "d" / "2026_02_23_12_53"
    assert prepared.is_dir()


def test_prepare_refuses_symlink_destination(tmp_path: Path) -> None:
    config = _config_folder(tmp_path)
    outside = tmp_path / "outside"
    outside.mkdir()
    link = tmp_path / "run"
    link.symlink_to(outside, target_is_directory=True)

    with pytest.raises(UnsafePathError, match="symbolique"):
        prepare_experiment_results_folder(None, config, link, _metadata())

    assert not (outside / DATASETS_FILE_NAME).exists()


def test_prepare_redacts_secrets_and_nested_prompts(tmp_path: Path) -> None:
    config = _config_folder(tmp_path, manual=False)
    metadata = _metadata(
        target="http://user:SENTINEL@example.test/v1?api_key=SENTINEL&safe=1",
        extra_args={
            "api_key": "SENTINEL",
            "content": "SENTINEL",
            "answer": "SENTINEL",
            "temperature": 0.2,
        },
        request_body_amendments={
            "headers": {"Authorization": "Bearer SENTINEL"},
            "messages": [{"role": "user", "content": "SENTINEL"}],
            "body": {"temperature": 0.1},
        },
    )
    run_folder = tmp_path / "run"

    prepare_experiment_results_folder("manifest.yml", config, run_folder, metadata)

    contents = b"".join(path.read_bytes() for path in run_folder.iterdir() if path.is_file())
    assert b"SENTINEL" not in contents
    loaded = load_system_metadata_from_yml(run_folder / SYSTEM_METADATA_FILE_NAME)
    assert loaded.target == "http://example.test/v1?safe=1"
    assert loaded.extra_args == {"temperature": 0.2}
    assert loaded.request_body_amendments == {"body": {"temperature": 0.1}}


def test_prepare_redacts_sensitive_manual_metadata_but_preserves_clean_bytes(
    tmp_path: Path,
) -> None:
    config = _config_folder(tmp_path)
    run_folder = tmp_path / "run"
    prepare_experiment_results_folder(None, config, run_folder, _metadata())
    clean = config / "system_metadata" / "manual" / SYSTEM_METADATA_FILE_NAME
    assert (run_folder / SYSTEM_METADATA_FILE_NAME).read_bytes() == clean.read_bytes()

    payload = _metadata(extra_args={"api_key": "SENTINEL", "temperature": 0.3}).model_dump(
        mode="json", exclude_none=True
    )
    clean.write_text(yaml.safe_dump(payload, sort_keys=False), encoding="utf-8")
    second = tmp_path / "run-2"

    prepare_experiment_results_folder(None, config, second, _metadata())

    assert b"SENTINEL" not in (second / SYSTEM_METADATA_FILE_NAME).read_bytes()
    loaded = load_system_metadata_from_yml(second / SYSTEM_METADATA_FILE_NAME)
    assert loaded.extra_args == {"temperature": 0.3}


def test_validate_experiment_results_folder(tmp_path: Path) -> None:
    config = _config_folder(tmp_path)
    run_folder = tmp_path / "run"
    prepare_experiment_results_folder(None, config, run_folder, _metadata())

    assert validate_experiment_results_folder(run_folder) == run_folder
    with pytest.raises(FileNotFoundError, match="benchmarks"):
        validate_experiment_results_folder(run_folder, require_benchmarks=True)


def test_delete_removes_only_the_target(tmp_path: Path) -> None:
    target = _complete_run_folder(tmp_path / "run")
    sibling = tmp_path / "sibling"
    sibling.mkdir()
    (sibling / "keep.txt").write_text("keep", encoding="utf-8")

    assert delete_experiment_results_folder(target, committed=True) is None

    assert not target.exists()
    assert (sibling / "keep.txt").read_text(encoding="utf-8") == "keep"


def test_delete_refuses_missing_folder(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        delete_experiment_results_folder(tmp_path / "absent", committed=True)
    delete_experiment_results_folder(tmp_path / "absent", missing_ok=True, committed=True)


def test_delete_requires_confirmed_commit(tmp_path: Path) -> None:
    target = _complete_run_folder(tmp_path / "run")

    with pytest.raises(ValueError, match="commit"):
        retire_experiment_results_folder(target)

    with pytest.raises(ValueError, match="commit"):
        retire_experiment_results_folder(target, committed=False)

    assert target.is_dir()


def test_delete_refuses_an_incomplete_run_folder(tmp_path: Path) -> None:
    target = tmp_path / "run"
    target.mkdir()
    (target / "benchmarks.json").write_text("{}", encoding="utf-8")

    with pytest.raises(UnsafePathError, match="incomplet"):
        delete_experiment_results_folder(target, committed=True)

    assert target.is_dir()


def test_delete_aliases_and_workspace_root(tmp_path: Path) -> None:
    root = tmp_path / "runs"
    target = _complete_run_folder(root / "run")
    other = root / "other"
    other.mkdir()

    remove_experiment_results_folder(target, workspace_root=root, committed=True)

    assert not target.exists()
    assert other.is_dir()
    with pytest.raises(UnsafePathError):
        delete_experiment_results_folder(root, workspace_root=root, committed=True)


def test_delete_refuses_a_regular_file(tmp_path: Path) -> None:
    target = tmp_path / "run"
    target.write_text("not a directory", encoding="utf-8")

    with pytest.raises(NotADirectoryError):
        delete_experiment_results_folder(target, committed=True)


def test_delete_refuses_a_symlink(tmp_path: Path) -> None:
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "keep.txt").write_text("keep", encoding="utf-8")
    link = tmp_path / "run"
    link.symlink_to(outside, target_is_directory=True)

    with pytest.raises(UnsafePathError, match="symbolique"):
        delete_experiment_results_folder(link, committed=True)

    assert (outside / "keep.txt").read_text(encoding="utf-8") == "keep"


def test_configuration_files_are_copied_verbatim(tmp_path: Path) -> None:
    config = _config_folder(tmp_path)
    run_folder = tmp_path / "run"
    prepare_experiment_results_folder(None, config, run_folder, _metadata())

    for name in (DATASETS_FILE_NAME, GUIDELLM_SETTINGS_FILE_NAME):
        assert _sha256(run_folder / name) == _sha256(config / name)
    assert os.path.exists(run_folder / SYSTEM_METADATA_FILE_NAME)


def test_generate_reuses_explicit_timestamp_after_intervening_calls() -> None:
    moment = datetime(2031, 4, 5, 6, 7, 8, 900000)
    other = datetime(2031, 4, 5, 6, 7, 9, 900000)

    first = generate_experiment_results_folder_path("a_1x2B_b", "d", moment)
    generate_experiment_results_folder_path("a_1x2B_b", "d", other)
    repeated = generate_experiment_results_folder_path("a_1x2B_b", "d", moment)

    assert first != repeated
    assert first.parent == repeated.parent
    assert repeated.name.startswith(first.name)


def test_delete_rejects_workspace_relative_symlink(tmp_path: Path) -> None:
    root = tmp_path / "runs"
    root.mkdir()
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "keep.txt").write_text("keep", encoding="utf-8")
    (root / "run").symlink_to(outside, target_is_directory=True)

    with pytest.raises(UnsafePathError, match="symbolique"):
        delete_experiment_results_folder("run", workspace_root=root, committed=True)

    assert (outside / "keep.txt").read_text(encoding="utf-8") == "keep"


def test_prepare_redacts_query_when_url_has_no_path(tmp_path: Path) -> None:
    config = _config_folder(tmp_path)
    metadata = _metadata(
        target="http://user:SENTINEL@example.test?api_key=SENTINEL&safe=1",
    )
    run_folder = tmp_path / "run"

    prepare_experiment_results_folder("manifest.yml", config, run_folder, metadata)

    loaded = load_system_metadata_from_yml(run_folder / SYSTEM_METADATA_FILE_NAME)
    assert loaded.target == "http://example.test?safe=1"


def test_prepare_redacts_percent_encoded_sensitive_query_names(tmp_path: Path) -> None:
    config = _config_folder(tmp_path)
    metadata = _metadata(
        target="http://example.test/v1?pass%77ord=SENTINEL&safe=1",
    )
    run_folder = tmp_path / "run"

    prepare_experiment_results_folder("manifest.yml", config, run_folder, metadata)

    loaded = load_system_metadata_from_yml(run_folder / SYSTEM_METADATA_FILE_NAME)
    assert loaded.target == "http://example.test/v1?safe=1"
    assert b"SENTINEL" not in (run_folder / SYSTEM_METADATA_FILE_NAME).read_bytes()


def test_prepare_restores_previous_generation_when_publication_fails(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    config = _config_folder(tmp_path)
    run_folder = tmp_path / "run"
    prepare_experiment_results_folder(None, config, run_folder, _metadata())
    old = {
        name: (run_folder / name).read_bytes()
        for name in (DATASETS_FILE_NAME, GUIDELLM_SETTINGS_FILE_NAME, SYSTEM_METADATA_FILE_NAME)
    }
    # La deuxième génération doit différer de la première, sinon une
    # restauration réussie serait indiscernable d'une absence de remplacement.
    (config / GUIDELLM_SETTINGS_FILE_NAME).write_text("spec:\n  seed: 7\n", encoding="utf-8")
    (config / DATASETS_FILE_NAME).write_text("datasets:\n  changed: {}\n", encoding="utf-8")
    manual = config / "system_metadata" / "manual" / SYSTEM_METADATA_FILE_NAME
    manual.write_text(
        yaml.safe_dump(
            _metadata(num_gpus=4).model_dump(mode="json", exclude_none=True),
            sort_keys=False,
            allow_unicode=True,
        ),
        encoding="utf-8",
    )
    real_replace = os.replace
    calls = 0

    def failing_replace(source: str | bytes, destination: str | bytes) -> None:
        nonlocal calls
        # Seules les publications vers le dossier du run comptent : les
        # écritures de transit ne doivent pas déclencher l'interruption.
        if Path(os.fsdecode(destination)).parent != run_folder:
            real_replace(source, destination)
            return
        calls += 1
        if calls == 2:
            raise OSError("publication interrompue")
        real_replace(source, destination)

    monkeypatch.setattr(storage.os, "replace", failing_replace)

    with pytest.raises(OSError, match="publication"):
        prepare_experiment_results_folder(None, config, run_folder, _metadata())

    assert calls >= 2
    for name, payload in old.items():
        assert (run_folder / name).read_bytes() == payload
    assert not (run_folder / "benchmarks.json").exists()


def test_delete_refuses_folder_with_sweep_stop_until_persisted(tmp_path: Path) -> None:
    target = _complete_run_folder(tmp_path / "run")
    (target / "sweep_stop.json").write_text('{"stopped": true}\n', encoding="utf-8")

    with pytest.raises(ValueError, match="sweep_stop.json"):
        delete_experiment_results_folder(target, committed=True)
    assert target.exists()

    delete_experiment_results_folder(target, committed=True, sweep_stop_persisted=True)
    assert not target.exists()
