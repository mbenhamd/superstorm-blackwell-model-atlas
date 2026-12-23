"""Tests du cycle de vie Git des manifestes (031)."""

from __future__ import annotations

import hashlib
import subprocess
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
import yaml

from apps.engine.domains.scheduling import dropzone
from apps.engine.models.bench_card import BenchBoardName
from apps.engine.models.manifest_inspection import ManifestInspection

MANIFEST: dict[str, Any] = {
    "apiVersion": "serving.kserve.io/v1beta1",
    "kind": "InferenceService",
    "metadata": {
        "name": "qwen3-8",
        "labels": {"node-pool": "b300-pool"},
    },
    "spec": {
        "predictor": {
            "maxReplicas": 1,
            "model": {
                "runtime": "vllm-openai-v0.8.1",
                "storageUri": "s3://models/Qwen/Qwen3-8B",
                "args": [
                    "--served-model-name=qwen3-8-fp8",
                    "--tensor-parallel-size",
                    "2",
                    "--max-model-len=8192",
                    "--quantization=fp8",
                ],
                "resources": {
                    "limits": {"cpu": "8", "memory": "32Gi", "nvidia.com/gpu": "2"},
                    "requests": {"cpu": "4", "memory": "16Gi"},
                },
            },
        }
    },
    "status": {"url": "http://qwen3-8.default.example.com"},
}


def _write_manifest(path: Path, manifest: dict[str, Any] | None = None) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(yaml.safe_dump(manifest or MANIFEST, sort_keys=False), encoding="utf-8")
    return path


def _git(*args: str, cwd: Path | None = None) -> str:
    return subprocess.run(
        ["git", *args],
        cwd=str(cwd) if cwd is not None else None,
        check=True,
        text=True,
        capture_output=True,
    ).stdout.strip()


def _git_repo_with_remote(tmp_path: Path) -> tuple[Path, Path, str]:
    remote = tmp_path / "remote.git"
    _git("init", "--bare", str(remote))
    seed = tmp_path / "seed"
    seed.mkdir()
    _git("init", "-b", "main", cwd=seed)
    _git("config", "user.name", "Test", cwd=seed)
    _git("config", "user.email", "test@example.invalid", cwd=seed)
    (seed / "README.md").write_text("publication\n", encoding="utf-8")
    _git("add", "README.md", cwd=seed)
    _git("commit", "-m", "seed", cwd=seed)
    _git("remote", "add", "origin", str(remote), cwd=seed)
    _git("push", "-u", "origin", "main", cwd=seed)
    branch = _git("branch", "--show-current", cwd=seed)
    return remote, seed, branch


def _settings(tmp_path: Path, remote: Path, **overrides: Any) -> SimpleNamespace:
    values = {
        "workspace_root": tmp_path,
        "git_remote": str(remote),
        "git_branch": "main",
        "git_author_name": "Test Committer",
        "git_author_email": "committer@example.invalid",
    }
    values.update(overrides)
    return SimpleNamespace(**values)


def _checkout(settings: SimpleNamespace, tmp_path: Path) -> Path:
    return dropzone.clone_dropzone(settings, tmp_path / "checkout")


def test_normalized_manifest_path_rejects_escapes(tmp_path: Path) -> None:
    assert dropzone.normalized_manifest_path("qwen3.yaml") == Path("qwen3.yaml")
    assert dropzone.normalized_manifest_path("arm") == Path("arm/manifest.yaml")
    with pytest.raises(dropzone.DropzoneError):
        dropzone.normalized_manifest_path("../qwen3.yaml")
    with pytest.raises(dropzone.DropzoneError):
        dropzone.normalized_manifest_path(tmp_path / "qwen3.yaml")
    with pytest.raises(dropzone.DropzoneError):
        dropzone.normalized_manifest_path("qwen3.txt")


def test_arm_name_is_derived_and_normalized() -> None:
    assert dropzone.arm_directory_name("Qwen3_8.yaml") == "qwen3-8"
    assert dropzone.arm_directory_name("drop-zone/bench/qwen3-8/manifest.yaml") == "qwen3-8"
    assert dropzone.arm_directory_name("garage/testing/qwen3-8/manifest.yaml") == "qwen3-8"


def test_destinations_keep_board_and_dropzone_prefix() -> None:
    assert dropzone.dropzone_location("qwen3-8.yaml", BenchBoardName.TESTING) == Path(
        "drop-zone/testing/qwen3-8"
    )
    assert dropzone.dropzone_location("garage/testing/qwen3-8/manifest.yaml") == Path(
        "drop-zone/testing/qwen3-8"
    )
    assert dropzone.dropzone_destination("qwen3-8.yaml", "bench") == Path(
        "drop-zone/bench/qwen3-8/manifest.yaml"
    )
    assert dropzone.garage_destination("qwen3-8.yaml", "testing") == Path(
        "garage/testing/qwen3-8/manifest.yaml"
    )
    assert str(dropzone.dropzone_destination("qwen3-8.yaml")).startswith("drop-zone/")


def test_board_affinity_reads_node_affinity() -> None:
    testing = {
        "metadata": {"name": "x"},
        "spec": {
            "predictor": {
                "affinity": {
                    "nodeAffinity": {
                        "requiredDuringSchedulingIgnoredDuringExecution": {
                            "nodeSelectorTerms": [
                                {
                                    "matchExpressions": [
                                        {
                                            "key": "node-pool",
                                            "operator": "In",
                                            "values": ["testing-pool"],
                                        }
                                    ]
                                }
                            ]
                        }
                    }
                }
            }
        },
    }
    assert dropzone.board_affinity_of([testing]) is BenchBoardName.TESTING
    assert dropzone.board_affinity_of([MANIFEST]) is BenchBoardName.BENCH
    explicit = {"metadata": {"labels": {"benchmark/board": "testing"}}}
    assert dropzone.board_affinity_of(explicit) is BenchBoardName.TESTING


def test_validate_and_inspect_manifest(tmp_path: Path) -> None:
    path = _write_manifest(tmp_path / "garage" / "bench" / "qwen3-8" / "manifest.yaml")
    settings = SimpleNamespace(workspace_root=tmp_path)

    metadata = dropzone.validate_manifest(path, settings=settings)
    inspection = dropzone.inspect_manifest(path, settings=settings)

    assert metadata.model_identity == "qwen3-8-fp8"
    assert isinstance(inspection, ManifestInspection)
    assert inspection.suggested_model_identity == "qwen3-8b-fp8"
    assert inspection.declared_name == "qwen3-8"


def test_validate_manifest_rejects_an_outside_path(tmp_path: Path) -> None:
    outside = _write_manifest(tmp_path.parent / "outside" / "qwen3.yaml")
    settings = SimpleNamespace(workspace_root=tmp_path)

    with pytest.raises(dropzone.DropzoneError):
        dropzone.validate_manifest(outside, settings=settings)


def test_validate_manifest_lists_naming_violations(tmp_path: Path) -> None:
    manifest = yaml.safe_load(yaml.safe_dump(MANIFEST))
    manifest["spec"]["predictor"]["model"]["args"][0] = "--served-model-name=qwen3-8-kvfp8"
    path = _write_manifest(tmp_path / "qwen3.yaml", manifest)

    with pytest.raises(ValueError, match="nom de modèle invalide"):
        dropzone.validate_manifest(path)


def test_configure_clone_identity_uses_operator_settings(tmp_path: Path) -> None:
    clone = tmp_path / "clone"
    clone.mkdir()
    _git("init", cwd=clone)
    settings = SimpleNamespace(
        git_author_name="Operator Name",
        git_author_email="operator@example.invalid",
    )

    dropzone.configure_clone_identity(clone, settings=settings)

    assert _git("config", "user.name", cwd=clone) == "Operator Name"
    assert _git("config", "user.email", cwd=clone) == "operator@example.invalid"


def test_configure_clone_identity_uses_clone_environment(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    clone = tmp_path / "clone"
    clone.mkdir()
    _git("init", cwd=clone)
    monkeypatch.setenv("GIT_AUTHOR_NAME", "Env Name")
    monkeypatch.setenv("GIT_AUTHOR_EMAIL", "env@example.invalid")

    dropzone.configure_clone_identity(clone)

    assert _git("config", "user.name", cwd=clone) == "Env Name"
    assert _git("config", "user.email", cwd=clone) == "env@example.invalid"


def test_clone_dropzone_refuses_paths_outside_workspace(tmp_path: Path) -> None:
    remote, _seed, _branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)

    with pytest.raises(dropzone.DropzoneError):
        dropzone.clone_dropzone(settings, tmp_path.parent / "clone")


def test_deploy_manifest_is_idempotent_and_pushes_only_injected(
    tmp_path: Path,
) -> None:
    remote, _seed, branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    source = _write_manifest(tmp_path / "garage" / "bench" / "qwen3-8" / "manifest.yaml")
    checkout = _checkout(settings, tmp_path)
    pushes: list[tuple[Path, str]] = []

    def push(clone: Path, current_branch: str) -> None:
        _git("push", "origin", current_branch, cwd=clone)
        pushes.append((clone, current_branch))

    first = dropzone.deploy_manifest(settings, source, checkout=checkout, push=push)
    second = dropzone.deploy_manifest(settings, source, checkout=checkout, push=push)

    assert first is not None
    assert second == first
    assert len(pushes) == 1
    assert pushes[0][1] == branch
    published = _git(
        "show",
        f"{branch}:drop-zone/bench/qwen3-8/manifest.yaml",
        cwd=remote,
    )
    assert "qwen3-8-fp8" in published
    assert _git("rev-list", "--count", branch, cwd=remote) == "2"


def test_deploy_can_keep_source_for_runner_readiness(tmp_path: Path) -> None:
    remote, _seed, _branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    source = _write_manifest(tmp_path / "garage" / "bench" / "qwen3-8" / "manifest.yaml")
    checkout = _checkout(settings, tmp_path)

    dropzone.deploy_manifest(settings, source, checkout=checkout, keep_source=True)

    assert source.is_file()
    assert (checkout / "drop-zone" / "bench" / "qwen3-8" / "manifest.yaml").is_file()


def test_deploy_manifest_does_not_push_by_default(tmp_path: Path) -> None:
    remote, _seed, branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    source = _write_manifest(tmp_path / "garage" / "bench" / "qwen3-8" / "manifest.yaml")

    checkout = _checkout(settings, tmp_path)
    sha = dropzone.deploy_manifest(settings, source, checkout=checkout)

    assert sha is not None
    assert _git("rev-list", "--count", branch, cwd=remote) == "1"


def test_garage_manifest_is_idempotent(tmp_path: Path) -> None:
    remote, _seed, branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    checkout = _checkout(settings, tmp_path)
    source = _write_manifest(checkout / "garage" / "bench" / "qwen3-8" / "manifest.yaml")

    def push(clone: Path, current_branch: str) -> None:
        _git("push", "origin", current_branch, cwd=clone)

    dropzone.deploy_manifest(settings, source, checkout=checkout, push=push)
    first = dropzone.garage_manifest(
        settings,
        "drop-zone/bench/qwen3-8/manifest.yaml",
        board="bench",
        checkout=checkout,
        push=push,
    )
    second = dropzone.garage_manifest(
        settings,
        "drop-zone/bench/qwen3-8/manifest.yaml",
        board="bench",
        checkout=checkout,
        push=push,
    )

    assert first is not None
    assert second == first
    assert (checkout / "garage" / "bench" / "qwen3-8" / "manifest.yaml").is_file()
    with pytest.raises(subprocess.CalledProcessError):
        _git("show", f"{branch}:drop-zone/bench/qwen3-8/manifest.yaml", cwd=remote)


def test_changed_garage_survives_retraction_without_publishing_edits(tmp_path: Path) -> None:
    remote, _seed, branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    checkout = _checkout(settings, tmp_path)
    path = "garage/bench/qwen3-8/manifest.yaml"
    source = _write_manifest(checkout / path)
    initial = source.read_bytes()
    _git("add", path, cwd=checkout)
    _git("commit", "-m", "garage", cwd=checkout)
    dropzone.deploy_manifest(settings, source, checkout=checkout, keep_source=True)
    edited = initial + b"# next experiment\n"
    source.write_bytes(edited)
    published = "drop-zone/bench/qwen3-8/manifest.yaml"
    dropzone.garage_manifest(settings, published, checkout=checkout)
    assert source.read_bytes() == edited
    assert _git("show", f"{branch}:{path}", cwd=checkout) == initial.decode().strip()
    assert not (checkout / published).exists()
    assert not _git("ls-tree", "HEAD", "--", published, cwd=checkout)


def test_pinned_deploy_retry_uses_the_committed_destination(tmp_path: Path) -> None:
    remote, _seed, _branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    source = _write_manifest(tmp_path / "garage/bench/qwen3-8/manifest.yaml")
    checkout = _checkout(settings, tmp_path)
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    first = dropzone.deploy_manifest(settings, source, checkout=checkout)
    assert not source.exists()
    assert (
        dropzone.deploy_manifest(
            settings, source, checkout=checkout, expected_manifest_sha256=digest
        )
        == first
    )
    destination = checkout / "drop-zone/bench/qwen3-8/manifest.yaml"
    destination.unlink()
    assert (
        dropzone.deploy_manifest(
            settings, source, checkout=checkout, expected_manifest_sha256=digest
        )
        == first
    )
    assert hashlib.sha256(destination.read_bytes()).hexdigest() == digest
    destination.write_bytes(b"edited")
    with pytest.raises(dropzone.DropzoneError, match="publication différente"):
        dropzone.deploy_manifest(
            settings,
            source,
            checkout=checkout,
            expected_manifest_sha256=hashlib.sha256(b"edited").hexdigest(),
        )


def test_git_line_ending_filter_cannot_change_published_bytes(tmp_path: Path) -> None:
    remote, _seed, _branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    checkout = _checkout(settings, tmp_path)
    (checkout / ".gitattributes").write_text("*.yaml text eol=lf\n")
    source = _write_manifest(tmp_path / "garage/bench/qwen3-8/manifest.yaml")
    source.write_bytes(source.read_bytes().replace(b"\n", b"\r\n"))
    with pytest.raises(dropzone.DropzoneError, match="filtre Git"):
        dropzone.deploy_manifest(
            settings, source, checkout=checkout, push=lambda *_: pytest.fail("unexpected push")
        )
    assert source.exists()
    assert not _git("ls-tree", "HEAD", "--", "drop-zone", cwd=checkout)


def test_missing_published_working_copy_still_requires_a_git_deletion(tmp_path: Path) -> None:
    remote, _seed, _branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    checkout = _checkout(settings, tmp_path)
    source = _write_manifest(checkout / "garage/bench/qwen3-8/manifest.yaml")
    dropzone.deploy_manifest(settings, source, checkout=checkout, keep_source=True)
    published = "drop-zone/bench/qwen3-8/manifest.yaml"
    (checkout / published).unlink()
    dropzone.garage_manifest(settings, published, checkout=checkout)
    assert source.exists()
    assert not _git("ls-tree", "HEAD", "--", published, cwd=checkout)


def test_retract_retry_preserves_next_untracked_edit_after_push_failure(tmp_path: Path) -> None:
    remote, _seed, _branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    checkout = _checkout(settings, tmp_path)
    source = _write_manifest(checkout / "garage/bench/qwen3-8/manifest.yaml")
    dropzone.deploy_manifest(settings, source, checkout=checkout, keep_source=True)
    edit = source.read_bytes() + b"# next\n"
    source.write_bytes(edit)
    published = "drop-zone/bench/qwen3-8/manifest.yaml"

    def fail_push(*_args: Any) -> None:
        raise RuntimeError("push failed")

    with pytest.raises(RuntimeError, match="push failed"):
        dropzone.garage_manifest(settings, published, checkout=checkout, push=fail_push)
    assert not (checkout / published).exists()
    for _ in range(2):
        dropzone.garage_manifest(settings, published, checkout=checkout)
        assert not _git("ls-tree", "HEAD", "--", "garage", "drop-zone", cwd=checkout)
        assert source.read_bytes() == edit


def test_recover_garage_preserves_committed_crlf_bytes(tmp_path: Path) -> None:
    remote, _seed, branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    checkout = _checkout(settings, tmp_path)
    path = "garage/bench/qwen3-8/manifest.yaml"
    source = _write_manifest(checkout / path)
    payload = source.read_bytes().replace(b"\n", b"\r\n")
    assert b"\r\n" in payload
    source.write_bytes(payload)
    _git("config", "core.autocrlf", "false", cwd=checkout)
    _git("add", path, cwd=checkout)
    _git("commit", "-m", "preserve CRLF", cwd=checkout)
    _git("push", "origin", branch, cwd=checkout)
    source.unlink()
    dropzone.garage_manifest(
        settings, "drop-zone/bench/qwen3-8/manifest.yaml", board="bench", checkout=checkout
    )
    assert source.read_bytes() == payload


def test_garage_after_kept_source_unpublishes_the_manifest(tmp_path: Path) -> None:
    remote, _seed, branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    checkout = _checkout(settings, tmp_path)
    source = _write_manifest(checkout / "garage" / "bench" / "qwen3-8" / "manifest.yaml")
    _git("add", "garage/bench/qwen3-8/manifest.yaml", cwd=checkout)
    _git("commit", "-m", "garage: qwen3-8", cwd=checkout)

    def push(clone: Path, current_branch: str) -> None:
        _git("push", "origin", current_branch, cwd=clone)

    push(checkout, branch)
    # Le runner garde la source pour ses contrôles : garage et drop-zone
    # sont alors commités avec les mêmes octets au moment du repli.
    dropzone.deploy_manifest(settings, source, checkout=checkout, push=push, keep_source=True)
    _git("show", f"{branch}:drop-zone/bench/qwen3-8/manifest.yaml", cwd=remote)

    dropzone.garage_manifest(
        settings,
        "drop-zone/bench/qwen3-8/manifest.yaml",
        board="bench",
        checkout=checkout,
        push=push,
    )

    assert source.is_file()
    assert not (checkout / "drop-zone" / "bench" / "qwen3-8" / "manifest.yaml").exists()
    with pytest.raises(subprocess.CalledProcessError):
        _git("show", f"{branch}:drop-zone/bench/qwen3-8/manifest.yaml", cwd=remote)
    _git("show", f"{branch}:garage/bench/qwen3-8/manifest.yaml", cwd=remote)


def test_garage_after_kept_source_commits_an_edited_garage(tmp_path: Path) -> None:
    remote, _seed, branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    checkout = _checkout(settings, tmp_path)
    source = _write_manifest(checkout / "garage" / "bench" / "qwen3-8" / "manifest.yaml")
    _git("add", "garage/bench/qwen3-8/manifest.yaml", cwd=checkout)
    _git("commit", "-m", "garage: qwen3-8", cwd=checkout)

    def push(clone: Path, current_branch: str) -> None:
        _git("push", "origin", current_branch, cwd=clone)

    push(checkout, branch)
    edited = source.read_text(encoding="utf-8") + "# révision locale\n"
    source.write_text(edited, encoding="utf-8")
    dropzone.deploy_manifest(settings, source, checkout=checkout, push=push, keep_source=True)

    dropzone.garage_manifest(
        settings,
        "drop-zone/bench/qwen3-8/manifest.yaml",
        board="bench",
        checkout=checkout,
        push=push,
    )

    # Le manifeste réellement publié est celui qui doit rester au garage.
    garaged = _git("show", f"{branch}:garage/bench/qwen3-8/manifest.yaml", cwd=remote)
    assert garaged == edited.strip()
    with pytest.raises(subprocess.CalledProcessError):
        _git("show", f"{branch}:drop-zone/bench/qwen3-8/manifest.yaml", cwd=remote)


def test_failed_commit_rolls_back_the_owned_destination(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    remote, _seed, _branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    checkout = _checkout(settings, tmp_path)
    source = _write_manifest(checkout / "garage" / "bench" / "qwen3-8" / "manifest.yaml")
    monkeypatch.setattr(
        dropzone,
        "_commit",
        lambda *args, **kwargs: (_ for _ in ()).throw(RuntimeError("commit failed")),
    )

    with pytest.raises(RuntimeError):
        dropzone.deploy_manifest(settings, source, checkout=checkout)

    assert source.is_file()
    assert not (checkout / "drop-zone" / "bench" / "qwen3-8" / "manifest.yaml").exists()
    assert checkout.is_dir()


def test_publication_requires_an_explicit_checkout(tmp_path: Path) -> None:
    remote, _seed, _branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    source = _write_manifest(tmp_path / "garage" / "bench" / "qwen3-8" / "manifest.yaml")

    with pytest.raises(dropzone.DropzoneError, match="checkout"):
        dropzone.deploy_manifest(settings, source)


def test_existing_endpoint_mode_requires_no_git_configuration() -> None:
    settings = SimpleNamespace(deployment_mode="existing_endpoint")

    assert dropzone.deploy_manifest(settings, "qwen3.yaml") is None
    assert dropzone.garage_manifest(settings, "qwen3.yaml") is None


def test_git_push_lock_is_a_lock() -> None:
    assert dropzone.GIT_PUSH_LOCK.acquire(blocking=False)
    dropzone.GIT_PUSH_LOCK.release()


def test_deploy_is_idempotent_after_garage_source_is_removed(tmp_path: Path) -> None:
    remote, _seed, branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    source = _write_manifest(tmp_path / "garage" / "bench" / "qwen3-8" / "manifest.yaml")

    def push(clone: Path, current_branch: str) -> None:
        _git("push", "origin", current_branch, cwd=clone)

    checkout = _checkout(settings, tmp_path)
    first = dropzone.deploy_manifest(settings, source, checkout=checkout, push=push)
    assert not source.exists()
    second = dropzone.deploy_manifest(settings, source, checkout=checkout, push=push)

    assert second == first
    assert _git("rev-list", "--count", branch, cwd=remote) == "2"
    assert (
        _git("log", "-1", "--format=%an <%ae>", branch, cwd=remote)
        == "Test Committer <committer@example.invalid>"
    )


def test_destinations_accept_a_settings_first_call(tmp_path: Path) -> None:
    settings = SimpleNamespace(dropzone_directory="published", garage_directory="stored")

    assert dropzone.dropzone_destination(settings, "qwen3-8.yaml") == Path(
        "published/bench/qwen3-8/manifest.yaml"
    )
    assert dropzone.garage_destination(settings, "qwen3-8.yaml") == Path(
        "stored/bench/qwen3-8/manifest.yaml"
    )
    assert dropzone.dropzone_location(settings) == Path("published")


def test_invalid_branch_is_refused(tmp_path: Path) -> None:
    remote, _seed, _branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote, git_branch="-unsafe")

    with pytest.raises(dropzone.DropzoneError, match="branche"):
        dropzone.clone_dropzone(settings, tmp_path / "clone")


def test_explicit_checkout_is_not_deleted(tmp_path: Path) -> None:
    remote, _seed, branch = _git_repo_with_remote(tmp_path)
    checkout = tmp_path / "checkout"
    checkout_settings = _settings(tmp_path, remote)
    dropzone.clone_dropzone(checkout_settings, checkout)
    settings = _settings(tmp_path, remote, checkout_path=checkout)
    source = _write_manifest(checkout / "garage" / "bench" / "qwen3-8" / "manifest.yaml")

    dropzone.deploy_manifest(settings, source)

    assert checkout.is_dir()
    assert (checkout / "drop-zone" / "bench" / "qwen3-8" / "manifest.yaml").is_file()
    assert _git("rev-list", "--count", branch, cwd=checkout) == "2"


def test_card_slug_drives_arm_names_and_destinations() -> None:
    card = SimpleNamespace(
        slug="Qwen3_8",
        manifest_path="garage/bench/unrelated-name/manifest.yaml",
        board=BenchBoardName.TESTING,
    )

    assert dropzone.arm_directory_name(card) == "qwen3-8"
    assert dropzone.dropzone_destination(card) == Path("drop-zone/testing/qwen3-8/manifest.yaml")
    assert dropzone.garage_destination(card) == Path("garage/testing/qwen3-8/manifest.yaml")


def test_board_affinity_accepts_a_card_or_a_manifest_file(tmp_path: Path) -> None:
    card = SimpleNamespace(board=BenchBoardName.TESTING)
    manifest = _write_manifest(tmp_path / "manifest.yaml")

    assert dropzone.board_affinity_of(card) is BenchBoardName.TESTING
    assert dropzone.board_affinity_of(manifest) is BenchBoardName.BENCH


def test_clone_environment_merges_operator_values() -> None:
    settings = SimpleNamespace(git_clone_environment={"BENCH_CLONE_MARKER": "1"})

    environment = dropzone._clone_environment(settings, token="")

    assert environment["BENCH_CLONE_MARKER"] == "1"
    assert environment["GIT_TERMINAL_PROMPT"] == "0"


def test_explicit_checkout_refuses_a_different_branch(tmp_path: Path) -> None:
    remote, _seed, _branch = _git_repo_with_remote(tmp_path)
    checkout = tmp_path / "checkout"
    dropzone.clone_dropzone(_settings(tmp_path, remote), checkout)
    settings = _settings(tmp_path, remote, checkout_path=checkout, git_branch="other")

    with pytest.raises(dropzone.DropzoneError, match="branche"):
        dropzone.deploy_manifest(settings, "garage/bench/qwen3-8/manifest.yaml")


def test_validate_and_inspect_accept_settings_first(tmp_path: Path) -> None:
    path = _write_manifest(tmp_path / "qwen3.yaml")
    settings = SimpleNamespace(workspace_root=tmp_path)

    assert dropzone.validate_manifest(settings, path).model_identity == "qwen3-8-fp8"
    assert dropzone.inspect_manifest(settings, path).declared_name == "qwen3-8"


def test_deploy_keeps_the_testing_board_after_source_removal(tmp_path: Path) -> None:
    remote, _seed, _branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    checkout = _checkout(settings, tmp_path)
    source = _write_manifest(checkout / "garage" / "testing" / "qwen3-8" / "manifest.yaml")

    first = dropzone.deploy_manifest(settings, source, board="testing", checkout=checkout)
    second = dropzone.deploy_manifest(settings, source, board="testing", checkout=checkout)

    assert second == first
    assert (checkout / "drop-zone" / "testing" / "qwen3-8" / "manifest.yaml").is_file()


def test_commit_excludes_unrelated_staged_files(tmp_path: Path) -> None:
    remote, _seed, _branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    checkout = _checkout(settings, tmp_path)
    source = _write_manifest(checkout / "garage" / "bench" / "qwen3-8" / "manifest.yaml")
    (checkout / "private.txt").write_text("not published\n", encoding="utf-8")
    _git("add", "private.txt", cwd=checkout)

    sha = dropzone.deploy_manifest(settings, source, checkout=checkout)

    assert sha is not None
    assert _git("show", "--name-only", "--format=", sha, cwd=checkout).splitlines() == [
        "drop-zone/bench/qwen3-8/manifest.yaml"
    ]
    assert _git("status", "--short", cwd=checkout) == "A  private.txt"


def test_failed_push_is_retried_before_the_source_is_removed(tmp_path: Path) -> None:
    remote, _seed, branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    checkout = _checkout(settings, tmp_path)
    source = _write_manifest(checkout / "garage" / "bench" / "qwen3-8" / "manifest.yaml")
    calls: list[str] = []

    def failing(clone: Path, current_branch: str) -> None:
        calls.append("fail")
        raise RuntimeError("push failed")

    def working(clone: Path, current_branch: str) -> None:
        calls.append("ok")
        _git("push", "origin", current_branch, cwd=clone)

    with pytest.raises(RuntimeError):
        dropzone.deploy_manifest(settings, source, checkout=checkout, push=failing)
    assert source.is_file()
    assert calls == ["fail"]

    sha = dropzone.deploy_manifest(settings, source, checkout=checkout, push=working)

    assert sha is not None
    assert calls == ["fail", "ok"]
    assert not source.exists()
    assert _git("rev-list", "--count", branch, cwd=remote) == "2"


def test_failed_garage_commit_restores_the_published_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    remote, _seed, _branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    checkout = _checkout(settings, tmp_path)
    source = _write_manifest(checkout / "garage" / "bench" / "qwen3-8" / "manifest.yaml")
    dropzone.deploy_manifest(settings, source, checkout=checkout)
    published = checkout / "drop-zone" / "bench" / "qwen3-8" / "manifest.yaml"
    garage = checkout / "garage" / "bench" / "qwen3-8" / "manifest.yaml"
    monkeypatch.setattr(
        dropzone,
        "_commit",
        lambda *args, **kwargs: (_ for _ in ()).throw(RuntimeError("commit failed")),
    )

    with pytest.raises(RuntimeError):
        dropzone.garage_manifest(
            settings,
            "drop-zone/bench/qwen3-8/manifest.yaml",
            board="bench",
            checkout=checkout,
        )

    assert published.is_file()
    assert not garage.exists()
    assert _git("status", "--short", cwd=checkout) == ""


def test_detached_head_is_refused(tmp_path: Path) -> None:
    remote, _seed, _branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    checkout = _checkout(settings, tmp_path)
    _git("checkout", "--detach", "HEAD", cwd=checkout)
    source = _write_manifest(checkout / "garage" / "bench" / "qwen3-8" / "manifest.yaml")

    with pytest.raises(dropzone.DropzoneError, match="branche"):
        dropzone.deploy_manifest(settings, source, checkout=checkout)


def test_dropzone_settings_carries_the_clone_environment() -> None:
    settings = dropzone.DropzoneSettings(git_clone_environment={"MARKER": "1"})

    assert settings.git_clone_environment == {"MARKER": "1"}
    assert dropzone._clone_environment(settings, token="")["MARKER"] == "1"


def test_configure_clone_identity_reports_a_non_repository(tmp_path: Path) -> None:
    settings = SimpleNamespace(
        git_author_name="Operator Name",
        git_author_email="operator@example.invalid",
    )

    with pytest.raises(dropzone.DropzoneError, match="dépôt"):
        dropzone.configure_clone_identity(tmp_path, settings=settings)


def test_deploy_rejects_manifest_drift_before_and_during_git_refresh(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    remote, _seed, _branch = _git_repo_with_remote(tmp_path)
    settings = _settings(tmp_path, remote)
    source = _write_manifest(tmp_path / "garage" / "bench" / "qwen3-8" / "manifest.yaml")
    checkout = _checkout(settings, tmp_path)
    with pytest.raises(dropzone.DropzoneError, match="modifié"):
        dropzone.deploy_manifest(
            settings, source, checkout=checkout, expected_manifest_sha256="a" * 64
        )
    digest = dropzone.validate_manifest(source).manifest_sha256
    original = dropzone._refresh_branch

    def change_after_refresh(clone: Path, branch: str, **kwargs: Any) -> None:
        original(clone, branch, **kwargs)
        source.write_bytes(source.read_bytes() + b"\n")

    monkeypatch.setattr(dropzone, "_refresh_branch", change_after_refresh)
    with pytest.raises(dropzone.DropzoneError, match="modifié pendant"):
        dropzone.deploy_manifest(
            settings, source, checkout=checkout, expected_manifest_sha256=digest
        )
    assert source.is_file()
    assert not (checkout / "drop-zone" / "bench" / "qwen3-8" / "manifest.yaml").exists()
