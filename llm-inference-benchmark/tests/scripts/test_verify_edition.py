"""Tests du vérificateur d'inventaire de l'édition AMD-01."""

from __future__ import annotations

import hashlib
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

from scripts.quality.verify_edition import (
    EXIT_DRIFT,
    EXIT_INVALID,
    EXIT_OK,
    EXIT_REFERENCE,
    _classify_entries,
    _json_dump,
    _load_manifest,
    _snapshot,
    _tracked_entries,
    _worktree_drift,
    main,
    update,
    verify,
)

MISSING_REFERENCE = "deadbeef" * 5


def _run_git(root: Path, *args: str) -> str:
    result = subprocess.run(
        ["git", "-C", str(root), *args],
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    return result.stdout.strip()


def _commit(root: Path, message: str) -> str:
    _run_git(root, "add", ".")
    _run_git(root, "-c", "commit.gpgsign=false", "commit", "-q", "-m", message)
    return _run_git(root, "rev-parse", "HEAD")


def _write(root: Path, path: str, content: str) -> None:
    target = root / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding="utf-8")


def _manifest(base_commit: str, reference_status: str = "unavailable") -> dict[str, Any]:
    return {
        "schema": "benchmark-edition-manifest/1",
        "edition": {
            "id": "fixture",
            "base_commit": base_commit,
            "reference": {
                "commit": MISSING_REFERENCE,
                "status": reference_status,
                "reason": "fixture reference is absent",
            },
        },
        "owners": {
            "release": "fixture release",
            "engine": "fixture engine",
            "web": "fixture web",
            "web-build": "fixture web build",
            "data": "fixture data",
            "quality": "fixture quality",
        },
        "contracts": {
            "ok": [sys.executable, "-c", "print('ok')"],
            "fail": [sys.executable, "-c", "raise SystemExit(7)"],
            "mutate": [
                sys.executable,
                "-c",
                "from pathlib import Path; Path('uv.lock').write_text('mutated\\n')",
            ],
            "missing": ["/nonexistent/edition-contract"],
            "binary": [
                sys.executable,
                "-c",
                "import sys; sys.stderr.buffer.write(b'\\xff'); raise SystemExit(2)",
            ],
            "mutate_manifest": [
                sys.executable,
                "-c",
                "import json; from pathlib import Path; p=Path('config/edition/manifest.json'); "
                "d=json.loads(p.read_text()); d['note']='changed'; "
                "p.write_text(json.dumps(d, indent=2) + '\\n')",
            ],
        },
        "rules": [
            {
                "kind": "exact",
                "path": "apps/web/public/index.html",
                "owner": "web-build",
                "mode": "generated",
                "source": "apps/web/src/client/index.html",
            },
            {"kind": "exact", "path": "uv.lock", "owner": "release", "mode": "bytes"},
            {"kind": "exact", "path": ".gitignore", "owner": "release", "mode": "bytes"},
            {"kind": "exact", "path": "public/index.html", "owner": "engine", "mode": "bytes"},
            {
                "kind": "exact",
                "path": "apps/web/tsconfig.tsbuildinfo",
                "owner": "web-build",
                "mode": "bytes",
            },
            {
                "kind": "prefix",
                "path": "apps/engine/",
                "owner": "engine",
                "mode": "contract",
                "contract": "ok",
            },
            {
                "kind": "prefix",
                "path": "apps/web/src/",
                "owner": "web",
                "mode": "contract",
                "contract": "ok",
            },
            {"kind": "prefix", "path": "apps/web/", "owner": "web", "mode": "bytes"},
            {"kind": "prefix", "path": "data/", "owner": "data", "mode": "bytes"},
            {
                "kind": "prefix",
                "path": "tests/",
                "owner": "quality",
                "mode": "contract",
                "contract": "ok",
            },
        ],
        "inventory": [],
        "locks": {},
    }


@pytest.fixture
def edition_repo(tmp_path: Path) -> tuple[Path, Path]:
    return _edition_fixture(tmp_path / "edition")


def _edition_fixture(repository: Path, subdir: str = "") -> tuple[Path, Path]:
    root = repository / subdir
    root.mkdir(parents=True)
    _run_git(repository, "init", "-q")
    _run_git(root, "config", "user.email", "fixture@example.invalid")
    _run_git(root, "config", "user.name", "Fixture")

    _write(root, ".gitignore", "apps/web/public/assets/\npreview.html\n")
    _write(root, "uv.lock", "lock-v1\n")
    _write(root, "public/index.html", "report-template\n")
    _write(root, "apps/engine/main.py", "print('engine')\n")
    _write(root, "apps/engine/run.sh", "#!/bin/sh\necho ok\n")
    (root / "apps/engine/run.sh").chmod(0o755)
    _write(root, "apps/web/src/client/index.html", "<html>console</html>\n")
    _write(root, "apps/web/public/index.html", "<html>console</html>\n")
    _write(root, "apps/web/tsconfig.tsbuildinfo", '{"program":{}}\n')
    _write(root, "tests/test_fixture.py", "def test_ok():\n    assert True\n")
    base_commit = _commit(root, "base")

    manifest_path = root / "config/edition/manifest.json"
    manifest_path.parent.mkdir(parents=True)
    manifest_path.write_text(json.dumps(_manifest(base_commit), indent=2) + "\n", encoding="utf-8")
    _commit(root, "manifest skeleton")

    code, errors = update(root, manifest_path)
    assert code == EXIT_OK, errors
    _commit(root, "manifest inventory")
    return root, manifest_path


def _verify(root: Path, manifest_path: Path, **kwargs: Any) -> tuple[int, list[str]]:
    code, errors, _ = verify(root, manifest_path, **kwargs)
    return code, errors


def test_nested_edition_scopes_locks_and_drift_to_framework(tmp_path: Path) -> None:
    repository = tmp_path / "atlas"
    root, manifest = _edition_fixture(repository, "llm-inference-benchmark")
    _write(repository, "uv.lock", "different file in parent\n")
    _commit(repository, "atlas files")
    _write(repository, "uv.lock", "unrelated edit\n")

    assert _verify(root, manifest) == (EXIT_OK, [])
    assert update(root, manifest, check_only=True) == (EXIT_OK, [])
    snapshot = _snapshot(root, manifest)
    lock = next(row for row in snapshot["paths"] if row["path"] == "uv.lock")
    assert lock["at_revision"] == snapshot["edition"]["base_commit"]
    assert lock["blob"] == _run_git(root, "rev-parse", "HEAD:./uv.lock")

    _write(root, "uv.lock", "changed\n")
    code, errors = _verify(root, manifest)
    assert code == EXIT_DRIFT
    assert "WORKTREE_DRIFT uv.lock" in errors
    assert "LOCKED_FILE_MODIFIED uv.lock" in errors


def test_reject_arbitrary_nested_edition_root(tmp_path: Path) -> None:
    root, manifest = _edition_fixture(tmp_path / "atlas", "other-folder")
    code, errors = _verify(root, manifest)
    assert code == EXIT_INVALID
    assert "racine Git inattendue" in errors[0]


def test_manifest_matches_index_and_verify_passes(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo
    code, errors = _verify(root, manifest_path)

    assert code == EXIT_OK
    assert errors == []
    manifest = _load_manifest(manifest_path)
    tracked = _run_git(root, "ls-files").splitlines()
    assert len(manifest["inventory"]) == len(tracked) - 1
    assert "config/edition/manifest.json" not in manifest["inventory"]
    assert "config/edition/manifest.json" not in manifest["locks"]


def test_unexpected_tracked_path_fails(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    _write(root, "scratch.txt", "unexpected\n")
    _run_git(root, "add", "-f", "scratch.txt")
    _commit(root, "unexpected")

    code, errors = _verify(root, manifest_path)

    assert code == EXIT_DRIFT
    assert "UNEXPECTED_TRACKED_PATH scratch.txt" in errors


def test_locked_file_modified_fails(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    _write(root, "uv.lock", "lock-v2\n")

    code, errors = _verify(root, manifest_path)

    assert code == EXIT_DRIFT
    assert "LOCKED_FILE_MODIFIED uv.lock" in errors
    assert "WORKTREE_DRIFT uv.lock" in errors


def test_locked_file_mode_change_reports_worktree_drift(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo
    (root / "uv.lock").chmod(0o755)

    code, errors = _verify(root, manifest_path)

    assert code == EXIT_DRIFT
    assert "WORKTREE_DRIFT uv.lock" in errors


def test_update_existing_bytes_file_does_not_anchor_old_revision(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo
    _write(root, "uv.lock", "lock-v2\n")
    _run_git(root, "add", "uv.lock")
    _write(root, "uv.lock", "lock-v3\n")

    code, errors = update(root, manifest_path)
    assert code == EXIT_OK, errors
    manifest = _load_manifest(manifest_path)
    lock = manifest["locks"]["uv.lock"]
    base_commit = manifest["edition"]["base_commit"]
    assert lock["git_blob"] == _run_git(root, "rev-parse", ":uv.lock")
    assert lock["sha256"] == hashlib.sha256(b"lock-v2\n").hexdigest()
    assert (root / "uv.lock").read_text(encoding="utf-8") == "lock-v3\n"
    assert lock["at_revision"] is None

    code, errors = update(root, manifest_path, at_revision=base_commit)
    assert code == EXIT_OK, errors
    assert _load_manifest(manifest_path)["locks"]["uv.lock"]["at_revision"] is None


def test_generated_drift_fails(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    _write(root, "apps/web/public/index.html", "<html>tampered</html>\n")

    code, errors = _verify(root, manifest_path)

    assert code == EXIT_DRIFT
    assert any(
        error.startswith("GENERATED_FILE_DRIFT apps/web/public/index.html") for error in errors
    )


def test_staged_generated_drift_is_reported_with_clean_worktree(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo
    generated = root / "apps/web/public/index.html"
    original = generated.read_bytes()
    _write(root, "apps/web/public/index.html", "<html>staged tamper</html>\n")
    _run_git(root, "add", "apps/web/public/index.html")
    generated.write_bytes(original)

    code, errors = _verify(root, manifest_path)

    assert code == EXIT_DRIFT
    assert any(
        error.startswith("GENERATED_FILE_DRIFT apps/web/public/index.html") for error in errors
    )


def test_worktree_drift_keeps_literal_arrow_in_filename(
    edition_repo: tuple[Path, Path],
) -> None:
    root, _ = edition_repo
    _write(root, "a -> b", "one\n")
    _commit(root, "literal arrow filename")
    _write(root, "a -> b", "two\n")

    errors = _worktree_drift(root, "config/edition/manifest.json")

    assert "WORKTREE_DRIFT a -> b" in errors


def test_update_rejects_missing_saved_anchor(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo
    manifest = _load_manifest(manifest_path)
    manifest["locks"]["uv.lock"]["at_revision"] = "0" * 40
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    _commit(root, "missing anchor")

    code, errors = update(root, manifest_path)

    assert code == EXIT_INVALID
    assert "AT_REVISION_UNAVAILABLE uv.lock " + "0" * 40 in errors


def test_generated_source_drift_fails(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    _write(root, "apps/web/src/client/index.html", "<html>new source</html>\n")

    code, errors = _verify(root, manifest_path)

    assert code == EXIT_DRIFT
    assert any(
        error.startswith("GENERATED_FILE_DRIFT apps/web/public/index.html") for error in errors
    )


def test_missing_historical_reference_is_explicit(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo
    code, errors = _verify(root, manifest_path)
    assert code == EXIT_OK
    assert errors == []

    code, errors = _verify(root, manifest_path, require_reference=True)
    assert code == EXIT_REFERENCE
    assert any(error.startswith("HISTORICAL_REFERENCE_UNAVAILABLE") for error in errors)


def test_require_reference_still_reports_inventory_drift(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo
    _write(root, "uv.lock", "modified\n")

    code, errors, status = verify(root, manifest_path, require_reference=True)

    assert code == EXIT_REFERENCE
    assert "LOCKED_FILE_MODIFIED uv.lock" in errors
    assert status["status"] == "reference_unavailable"


def test_reference_status_mismatch_fails(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    manifest = _load_manifest(manifest_path)
    manifest["edition"]["reference"]["status"] = "available"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    _commit(root, "wrong reference status")

    code, errors = _verify(root, manifest_path)

    assert code == EXIT_DRIFT
    assert any("REFERENCE_STATUS_MISMATCH" in error for error in errors)


def test_snapshot_is_deterministic_and_ignores_build_outputs(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo
    first = _json_dump(_snapshot(root, manifest_path))
    _write(root, "apps/web/public/assets/app.js", "generated\n")
    _write(root, "preview.html", "generated\n")
    second = _json_dump(_snapshot(root, manifest_path))

    assert first == second
    assert _json_dump(json.loads(first)) == first


def test_same_tail_has_distinct_owners(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    manifest = _load_manifest(manifest_path)
    rows, errors = _classify_entries(
        manifest,
        _tracked_entries(root),
        manifest_relative="config/edition/manifest.json",
    )

    assert errors == []
    assert rows["public/index.html"]["owner"] == "engine"
    assert rows["public/index.html"]["mode"] == "bytes"
    assert rows["apps/web/public/index.html"]["owner"] == "web-build"
    assert rows["apps/web/public/index.html"]["mode"] == "generated"
    assert rows["apps/engine/run.sh"]["git_mode"] == "100755"


def test_update_rejects_unowned_path(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    _write(root, "scratch.txt", "unexpected\n")
    _run_git(root, "add", "-f", "scratch.txt")

    code, errors = update(root, manifest_path)

    assert code == EXIT_INVALID
    assert "UNOWNED_PATH scratch.txt" in errors


def test_update_rejects_assume_unchanged(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    _run_git(root, "update-index", "--assume-unchanged", "uv.lock")

    code, errors = update(root, manifest_path)

    assert code == EXIT_INVALID
    assert "UNSUPPORTED_INDEX_FLAG uv.lock flag=h" in errors


def test_update_rejects_skip_worktree(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    _run_git(root, "update-index", "--skip-worktree", "uv.lock")

    code, errors = update(root, manifest_path)

    assert code == EXIT_INVALID
    assert "UNSUPPORTED_INDEX_FLAG uv.lock flag=S" in errors


def test_update_rejects_symlink(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    (root / "linked").symlink_to("uv.lock")
    _run_git(root, "add", "linked")

    code, errors = update(root, manifest_path)

    assert code == EXIT_INVALID
    assert "UNSUPPORTED_TRACKED_MODE linked mode=120000 stage=0" in errors


def test_update_rejects_gitlink(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    head = _run_git(root, "rev-parse", "HEAD")
    _run_git(
        root,
        "update-index",
        "--add",
        "--cacheinfo",
        "160000",
        head,
        "vendor/submodule",
    )

    code, errors = update(root, manifest_path)

    assert code == EXIT_INVALID
    assert "UNSUPPORTED_TRACKED_MODE vendor/submodule mode=160000 stage=0" in errors


def test_update_rejects_unmerged_entry(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    blob = _run_git(root, "hash-object", "-w", "uv.lock")
    result = subprocess.run(
        ["git", "-C", str(root), "update-index", "--index-info"],
        input=f"100644 {blob} 1\tconflict.txt\n",
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr

    code, errors = update(root, manifest_path)

    assert code == EXIT_INVALID
    assert "UNSUPPORTED_TRACKED_MODE conflict.txt mode=100644 stage=1" in errors


def test_contracts_are_executable(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    code, errors = _verify(root, manifest_path, contracts=["ok"])
    assert code == EXIT_OK
    assert errors == []

    code, errors = _verify(root, manifest_path, contracts=["fail"])
    assert code == EXIT_DRIFT
    assert any(error.startswith("CONTRACT_FAILED fail") for error in errors)


def test_contract_mutation_is_detected(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo

    code, errors = _verify(root, manifest_path, contracts=["mutate"])

    assert code == EXIT_DRIFT
    assert "LOCKED_FILE_MODIFIED uv.lock" in errors


def test_manifest_change_during_contracts_is_reported(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo

    code, errors = _verify(root, manifest_path, contracts=["mutate_manifest"])

    assert code == EXIT_DRIFT
    assert "MANIFEST_CHANGED_DURING_CONTRACTS config/edition/manifest.json" in errors


def test_manifest_assume_unchanged_is_rejected(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo
    _run_git(root, "update-index", "--assume-unchanged", "config/edition/manifest.json")

    code, errors = _verify(root, manifest_path)

    assert code == EXIT_DRIFT
    assert "MANIFEST_UNSUPPORTED_INDEX_FLAG config/edition/manifest.json flag=h" in errors


def test_contract_invalid_utf8_is_reported(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo

    code, errors = _verify(root, manifest_path, contracts=["binary"])

    assert code == EXIT_DRIFT
    assert any(error.startswith("CONTRACT_FAILED binary rc=2:") for error in errors)


def test_non_string_git_mode_is_a_manifest_error(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo
    manifest = _load_manifest(manifest_path)
    manifest["locks"]["uv.lock"]["git_mode"] = []
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    _commit(root, "invalid lock mode")

    code, errors = _verify(root, manifest_path)

    assert code == EXIT_INVALID
    assert any("git_mode doit être une chaîne" in error for error in errors)


def test_contract_launch_failure_is_reported(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo

    code, errors = _verify(root, manifest_path, contracts=["missing"])

    assert code == EXIT_DRIFT
    assert any(error.startswith("CONTRACT_FAILED missing launch:") for error in errors)


def test_update_does_not_anchor_a_mode_change_to_old_revision(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo
    manifest = _load_manifest(manifest_path)
    base_commit = manifest["edition"]["base_commit"]
    (root / "uv.lock").chmod(0o755)
    _commit(root, "make lock executable")

    code, errors = update(root, manifest_path, at_revision=base_commit)
    assert code == EXIT_OK, errors
    lock = _load_manifest(manifest_path)["locks"]["uv.lock"]
    assert lock["git_mode"] == "100755"
    assert lock["at_revision"] is None


def test_update_repairs_a_stale_sha256(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    manifest = _load_manifest(manifest_path)
    manifest["locks"]["uv.lock"]["sha256"] = "0" * 64
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    _commit(root, "corrupt lock digest")

    code, errors = update(root, manifest_path)
    assert code == EXIT_OK, errors
    assert _load_manifest(manifest_path)["locks"]["uv.lock"]["sha256"] != "0" * 64

    _commit(root, "repair lock digest")
    assert _verify(root, manifest_path)[0] == EXIT_OK


def test_update_preserves_an_unrelated_temporary_file(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo
    _write(root, "uv.lock", "lock-v2\n")
    _commit(root, "change locked file")
    draft = manifest_path.with_name(manifest_path.name + ".tmp")
    draft.write_text("pre-existing draft\n", encoding="utf-8")

    code, errors = update(root, manifest_path)

    assert code == EXIT_OK, errors
    assert draft.read_text(encoding="utf-8") == "pre-existing draft\n"


def test_invalid_manifest_encoding_is_a_manifest_error(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo
    manifest_path.write_bytes(b"\xff\xfe")

    code, errors, _ = verify(root, manifest_path)

    assert code == EXIT_INVALID
    assert any(error.startswith("manifeste non UTF-8:") for error in errors)


def test_update_recovers_a_missing_lock(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    manifest = _load_manifest(manifest_path)
    del manifest["locks"]["uv.lock"]
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    _commit(root, "remove lock")

    code, errors = update(root, manifest_path)
    assert code == EXIT_OK, errors
    assert "uv.lock" in _load_manifest(manifest_path)["locks"]

    _commit(root, "restore lock")
    assert _verify(root, manifest_path)[0] == EXIT_OK


def test_manifest_self_reference_is_rejected(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    manifest = _load_manifest(manifest_path)
    manifest["inventory"].append("config/edition/manifest.json")
    manifest["inventory"].sort()
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    _commit(root, "self reference")

    code, errors = _verify(root, manifest_path)

    assert code == EXIT_INVALID
    assert any("manifeste" in error and "inventory" in error for error in errors)


def test_new_contract_path_requires_manifest_update(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo
    _write(root, "apps/engine/new.py", "VALUE = 1\n")
    _commit(root, "new contract path")
    assert _verify(root, manifest_path)[0] == EXIT_DRIFT

    code, errors = update(root, manifest_path)
    assert code == EXIT_OK, errors
    _commit(root, "inventory new contract path")
    assert _verify(root, manifest_path)[0] == EXIT_OK


def test_new_bytes_path_gets_a_lock(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    _write(root, "data/new.json", '{"value": 1}\n')
    _commit(root, "new bytes path")

    code, errors = update(root, manifest_path)
    assert code == EXIT_OK, errors
    manifest = _load_manifest(manifest_path)
    assert manifest["locks"]["data/new.json"]["at_revision"] is None
    _commit(root, "inventory new bytes path")
    assert _verify(root, manifest_path)[0] == EXIT_OK

    head = _run_git(root, "rev-parse", "HEAD")
    code, errors = update(root, manifest_path, at_revision=head)
    assert code == EXIT_OK, errors
    assert _load_manifest(manifest_path)["locks"]["data/new.json"]["at_revision"] == head
    _commit(root, "anchor new bytes path")
    assert _verify(root, manifest_path)[0] == EXIT_OK


def test_update_repairs_an_invalid_existing_anchor(
    edition_repo: tuple[Path, Path],
) -> None:
    root, manifest_path = edition_repo
    _write(root, "uv.lock", "lock-v2\n")
    _commit(root, "change locked file")
    assert update(root, manifest_path)[0] == EXIT_OK
    _commit(root, "refresh lock")
    manifest = _load_manifest(manifest_path)
    base_commit = manifest["edition"]["base_commit"]
    manifest["locks"]["uv.lock"]["at_revision"] = base_commit
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    _commit(root, "stale anchor")

    code, errors = update(root, manifest_path)

    assert code == EXIT_OK, errors
    assert _load_manifest(manifest_path)["locks"]["uv.lock"]["at_revision"] is None


def test_update_preserves_an_existing_anchor(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    manifest = _load_manifest(manifest_path)
    base_commit = manifest["edition"]["base_commit"]
    assert manifest["locks"]["uv.lock"]["at_revision"] == base_commit
    head = _run_git(root, "rev-parse", "HEAD")

    code, errors = update(root, manifest_path, at_revision=head)

    assert code == EXIT_OK, errors
    assert _load_manifest(manifest_path)["locks"]["uv.lock"]["at_revision"] == base_commit


def test_dirty_non_locked_source_is_reported(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    _write(root, "apps/engine/main.py", "print('changed')\n")

    code, errors = _verify(root, manifest_path)

    assert code == EXIT_DRIFT
    assert "WORKTREE_DRIFT apps/engine/main.py" in errors


def test_update_check_detects_stale_manifest(edition_repo: tuple[Path, Path]) -> None:
    root, manifest_path = edition_repo
    assert update(root, manifest_path, check_only=True)[0] == EXIT_OK
    _write(root, "apps/engine/new.py", "VALUE = 1\n")
    _commit(root, "new contract path")
    before = manifest_path.read_bytes()

    code, errors = update(root, manifest_path, check_only=True)

    assert code == EXIT_DRIFT
    assert errors == ["MANIFEST_STALE"]
    assert manifest_path.read_bytes() == before


def test_cli_json_invalid_manifest(
    edition_repo: tuple[Path, Path], capsys: pytest.CaptureFixture[str]
) -> None:
    root, manifest_path = edition_repo
    manifest_path.write_bytes(b"\xff\xfe")

    code = main(["--root", str(root), "--manifest", str(manifest_path), "verify", "--json"])
    captured = capsys.readouterr()

    assert code == EXIT_INVALID
    payload = json.loads(captured.out)
    assert payload["status"] == "invalid"
    assert any(error.startswith("manifeste non UTF-8:") for error in payload["errors"])


def test_cli_json_require_reference(
    edition_repo: tuple[Path, Path], capsys: pytest.CaptureFixture[str]
) -> None:
    root, manifest_path = edition_repo

    code = main(
        [
            "--root",
            str(root),
            "--manifest",
            str(manifest_path),
            "verify",
            "--json",
            "--require-reference",
        ]
    )
    captured = capsys.readouterr()

    assert code == EXIT_REFERENCE
    payload = json.loads(captured.out)
    assert payload["status"] == "reference_unavailable"
    assert any(error.startswith("HISTORICAL_REFERENCE_UNAVAILABLE") for error in payload["errors"])


def test_cli_json_verify(
    edition_repo: tuple[Path, Path], capsys: pytest.CaptureFixture[str]
) -> None:
    root, manifest_path = edition_repo
    code = main(["--root", str(root), "--manifest", str(manifest_path), "verify", "--json"])
    captured = capsys.readouterr()

    assert code == EXIT_OK
    payload = json.loads(captured.out)
    assert payload["status"] == "ok"
    assert payload["reference"]["declared"] == "unavailable"
    assert payload["errors"] == []
