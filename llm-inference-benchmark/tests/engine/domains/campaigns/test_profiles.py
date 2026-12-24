"""Qualification locale des profils de campagne MI355X.

Les tests parcourent le CSV réel sans lancer d'appel, puis appliquent les
fixtures locales à un manifeste déjà démarré. Un profil en attente doit rester
visible avec son motif et être refusé avant tout travail.
"""

from __future__ import annotations

import csv
import hashlib
import json
from pathlib import Path
from typing import Any

import pytest
import yaml

from apps.engine.constants import PROJECT_ROOT
from apps.engine.domains.benchmarks.database import _system_config_of
from apps.engine.domains.benchmarks.deployments import read_and_parse_deployment_file
from apps.engine.domains.campaigns.profiles import (
    DEFAULT_CAMPAIGN_FILE,
    FIXTURE_CAMPAIGN_FILE,
    CampaignProfile,
    CampaignProfileError,
    apply_campaign_profile,
    campaign_snapshot,
    campaign_summary,
    load_campaign_profile,
    load_campaign_profiles,
)
from apps.engine.domains.scheduling.dropzone import validate_manifest
from apps.engine.models.metadata import SystemMetadata
from apps.engine.models.run_identity import runtime_config_of
from scripts.backfill_results import normalize_experiment
from scripts.mi355x import match_atlas, predictor_fragment

REAL_CAMPAIGN = PROJECT_ROOT / DEFAULT_CAMPAIGN_FILE
FIXTURES = PROJECT_ROOT / FIXTURE_CAMPAIGN_FILE


def test_real_campaign_traverses_every_profile() -> None:
    profiles = load_campaign_profiles(REAL_CAMPAIGN)
    assert len(profiles) == 94
    assert [profile.profile_id for profile in profiles] == [
        f"MI-{index:03d}" for index in range(1, 105) if index not in {*range(56, 64), 75, 81}
    ]
    assert all(profile.profile_id for profile in profiles)


def _service(profile: CampaignProfile) -> dict[str, Any]:
    return {
        "kind": "InferenceService",
        "status": {"url": "https://service.invalid"},
        **predictor_fragment(profile, f"{profile.engine_family}-v1.0.0"),
    }


def test_full_campaign_through_garage_cli_and_backfill(tmp_path: Path) -> None:
    profiles = load_campaign_profiles()
    path = tmp_path / "manifest.yaml"
    identities = set()
    for profile in profiles:
        if not profile.ready:
            assert profile.pending_reason
            with pytest.raises(ValueError):
                predictor_fragment(profile, "vllm-v1.0.0")
            with pytest.raises(CampaignProfileError, match="en attente"):
                apply_campaign_profile(SystemMetadata(), profile)
            continue
        payload = yaml.safe_dump(_service(profile)).replace("\n", "\r\n").encode()
        path.write_bytes(payload)
        garage = validate_manifest(path)
        metadata = read_and_parse_deployment_file(path)
        assert metadata == garage
        assert metadata.manifest_sha256 == hashlib.sha256(payload).hexdigest()
        assert metadata.request_model_name == profile.served_model_name
        assert metadata.gpu_type == "MI355X"
        updated = apply_campaign_profile(metadata, profile)
        config = _system_config_of(updated)
        runtime = runtime_config_of(config).model_dump(mode="json")
        assert runtime["campaign_recipe_sha256"] == profile.launch_digest
        exported = normalize_experiment(
            {
                "model_name": updated.model_identity,
                "gpu_type": updated.gpu_type,
                "num_gpus": updated.num_gpus,
                "max_system_replicas": 1,
                "runtime_version": updated.runtime_version,
                "runtime_config": runtime,
                "benchmark_tool": "guidellm",
                "run_date": "2026-01-01",
                "system_config": config,
                "dataset": "unique-prompts-smoke",
                "dataset_config": {},
            }
        )
        assert exported["system_config"]["manifest_sha256"] == metadata.manifest_sha256
        extra = exported["system_config"]["extra_args"]
        assert extra["campaign_profile"] == profile.profile_id
        assert extra["campaign_revision"] == profile.revision
        assert extra["campaign_image"] == profile.image
        assert extra["campaign_engine"] == profile.engine
        assert "service.invalid" not in json.dumps(exported)
        assert exported["identity_hash"] not in identities
        identities.add(exported["identity_hash"])
    assert len(identities) == 87


@pytest.mark.parametrize(
    "field", ["image", "command", "args", "env", "revision", "replicas", "gpu"]
)
def test_changed_manifest_cannot_claim_a_recipe(tmp_path: Path, field: str) -> None:
    profile = load_campaign_profile("MI-001")
    service = _service(profile)
    predictor = service["spec"]["predictor"]
    container = predictor["containers"][0]
    if field == "image":
        container["image"] = "vllm/vllm-openai-rocm:latest"
    elif field == "command":
        container["command"] = ["other"]
    elif field == "args":
        container["args"].append("--monokernel")
    elif field == "env":
        container["env"][0]["value"] = "changed"
    elif field == "revision":
        service["metadata"]["annotations"]["benchmark.io/model-revision"] = "f" * 40
    elif field == "gpu":
        container["resources"] = {"limits": {"amd.com/gpu": "4"}}
    else:
        predictor["maxReplicas"] = 2
    path = tmp_path / "manifest.yaml"
    path.write_text(yaml.safe_dump(service))
    with pytest.raises(ValueError):
        apply_campaign_profile(validate_manifest(path), profile)


@pytest.mark.parametrize("resource", ["cpu", "other.invalid/gpu", "nvidia.com/gpu"])
def test_campaign_cannot_relabel_another_resource_as_amd(tmp_path: Path, resource: str) -> None:
    service = _service(load_campaign_profile("MI-001"))
    container = service["spec"]["predictor"]["containers"][0]
    service["metadata"]["annotations"]["benchmark/gpu-resource"] = resource
    container["resources"] = {"limits": {resource: "8"}}
    path = tmp_path / "manifest.yaml"
    path.write_text(yaml.safe_dump(service))
    with pytest.raises(ValueError, match="amd.com/gpu"):
        validate_manifest(path)


@pytest.mark.parametrize("arm,fixture", [("MI-091", "FIX-MS-VLLM"), ("MI-093", "FIX-MS-SGLANG")])
def test_local_fixture_cannot_override_a_pinned_launch(
    tmp_path: Path, arm: str, fixture: str
) -> None:
    service = _service(load_campaign_profile(arm))
    service["metadata"]["annotations"]["benchmark.io/model-revision"] = "f" * 40
    path = tmp_path / "manifest.yaml"
    path.write_text(yaml.safe_dump(service))
    with pytest.raises(CampaignProfileError, match="lancement annoté"):
        apply_campaign_profile(validate_manifest(path), load_campaign_profile(fixture, FIXTURES))


def test_card_snapshot_covers_launch_and_manifest_bytes(tmp_path: Path) -> None:
    from apps.engine.main import _validate_campaign_snapshot

    profile = load_campaign_profile("MI-001")
    path = tmp_path / "manifest.yaml"
    path.write_text(yaml.safe_dump(_service(profile)))
    digest = validate_manifest(path).manifest_sha256
    snapshot = campaign_snapshot(profile, digest)
    assert "env" not in snapshot and "args" not in snapshot
    assert (
        _validate_campaign_snapshot(profile.profile_id, None, json.dumps(snapshot), digest)
        == profile
    )
    path.write_bytes(path.read_bytes() + b"\n")
    with pytest.raises(ValueError, match="modifié"):
        _validate_campaign_snapshot(
            profile.profile_id, None, json.dumps(snapshot), validate_manifest(path).manifest_sha256
        )
    assert (
        campaign_snapshot(load_campaign_profile("MI-003"))["launch_sha256"]
        != snapshot["launch_sha256"]
    )


def test_bad_pins_topology_and_duplicate_ids_are_refused(tmp_path: Path) -> None:
    with REAL_CAMPAIGN.open() as handle:
        row = next(csv.DictReader(handle))
    path = tmp_path / "campaign.csv"
    for key, bad in [
        ("revision", "main"),
        ("image", "repo:latest"),
        ("args_json", row["args_json"].replace("/model", "repo/model")),
        ("args_json", json.dumps([*json.loads(row["args_json"]), "--revision", "main"])),
        ("tp", "16"),
        ("max_sequences", "2"),
        ("context_cap", "4096"),
    ]:
        with path.open("w") as handle:
            writer = csv.DictWriter(handle, fieldnames=list(row))
            writer.writeheader()
            writer.writerow({**row, key: bad})
        assert not load_campaign_profiles(path)[0].ready
    with path.open("a") as handle:
        csv.DictWriter(handle, fieldnames=list(row)).writerow(row)
    with pytest.raises(CampaignProfileError, match="dupliqué"):
        load_campaign_profiles(path)


def test_match_atlas_rejects_runtime_drift(tmp_path: Path) -> None:
    p = load_campaign_profile("MI-102")
    path = tmp_path / "catalog.json"
    ref = dict(
        id="test",
        hardware_platform="amd-mi355x",
        engine=p.engine,
        hf_id=p.repo,
        model_revision=p.revision,
        engine_image=p.image,
        engine_entrypoint=p.entrypoint,
        engine_args=p.args,
        engine_env=p.env,
        tensor_parallel_size=p.tp,
        gpu_count=p.tp,
        context_cap=p.context_cap,
        data_parallel_size=1,
    )
    path.write_text(json.dumps([ref]))
    assert match_atlas(path, (p,)) == {"test": "MI-102"}
    path.write_text(json.dumps([{**ref, "engine_env": {}}]))
    with pytest.raises(ValueError):
        match_atlas(path, (p,))


def test_pending_profile_keeps_its_reason_and_is_never_runnable() -> None:
    profiles = {profile.profile_id: profile for profile in load_campaign_profiles(REAL_CAMPAIGN)}
    pending = profiles["MI-078"]
    assert not pending.ready
    assert pending.status == "pending"
    assert pending.pending_reason
    assert "atom" in pending.pending_reason
    with pytest.raises(CampaignProfileError, match="en attente"):
        apply_campaign_profile(SystemMetadata(), pending)


def test_real_campaign_exposes_ready_deepseek_and_mistral_recipes() -> None:
    profiles = {profile.profile_id: profile for profile in load_campaign_profiles(REAL_CAMPAIGN)}
    deepseek = profiles["MI-023"]
    mistral_vllm = profiles["MI-091"]
    mistral_sglang = profiles["MI-093"]
    assert deepseek.ready and deepseek.engine_family == "vllm"
    assert deepseek.tp == 2 and deepseek.context_cap == 16384
    assert deepseek.family == "deepseek"
    assert mistral_vllm.ready and mistral_vllm.engine_family == "vllm"
    assert mistral_vllm.family == "mistral"
    assert mistral_sglang.ready and mistral_sglang.engine_family == "sglang"
    assert mistral_sglang.max_model_len == 16384
    assert mistral_sglang.max_sequences == 1


def test_fixture_campaign_covers_two_families_and_two_engines() -> None:
    profiles = load_campaign_profiles(FIXTURES)
    assert {profile.family for profile in profiles} == {"deepseek", "mistral"}
    assert {profile.engine_family for profile in profiles} == {"vllm", "sglang"}
    assert all(profile.ready for profile in profiles)
    summary = campaign_summary(profiles)
    assert summary == {
        "total": 3,
        "ready": 3,
        "pending": 0,
        "families": ["deepseek", "mistral"],
        "engines": ["sglang", "vllm"],
        "pending_reasons": [],
    }


def test_apply_campaign_profile_sets_effective_recipe_without_changing_target() -> None:
    profile = load_campaign_profile("FIX-MS-VLLM", FIXTURES)
    metadata = SystemMetadata(
        model="mistralai/Mistral-Medium-3.5-128B",
        served_model_name="gpt2",
        target="http://127.0.0.1:18123",
        runtime_version="vllm-openai-v0.8.1",
        gpu_type="B300",
        num_gpus=2,
    )
    updated = apply_campaign_profile(metadata, profile)
    assert updated.target == "http://127.0.0.1:18123"
    assert updated.served_model_name == "gpt2"
    assert updated.num_gpus == 2
    assert updated.tensor_parallel_size == 2
    assert updated.max_model_len == 16384
    assert updated.max_num_seqs == 1
    assert updated.quantization is None
    assert updated.overwrite_served_model_name == "mistral-medium-3.5"
    assert updated.extra_args["campaign_profile"] == "FIX-MS-VLLM"
    assert updated.extra_args["campaign_revision"] == profile.revision
    assert updated.extra_args["campaign_image"] == profile.image
    assert updated.extra_args["campaign_engine"] == "vllm"


def test_apply_campaign_profile_rejects_engine_mismatch() -> None:
    profile = load_campaign_profile("FIX-MS-SGLANG", FIXTURES)
    metadata = SystemMetadata(
        model="mistralai/Mistral-Medium-3.5-128B",
        served_model_name="gpt2",
        target="http://127.0.0.1:18123",
        runtime_version="vllm-openai-v0.8.1",
        gpu_type="B300",
        num_gpus=2,
    )
    with pytest.raises(CampaignProfileError, match="incompatible"):
        apply_campaign_profile(metadata, profile)


def test_unknown_profile_lists_examples() -> None:
    with pytest.raises(CampaignProfileError, match="inconnu"):
        load_campaign_profile("MI-999", REAL_CAMPAIGN)


def test_apply_campaign_profile_rejects_a_foreign_weight_family() -> None:
    profile = load_campaign_profile("FIX-MS-VLLM", FIXTURES)
    metadata = SystemMetadata(
        runtime_version="vllm-openai-v0.8.1",
        num_gpus=2,
        model="deepseek-ai/DeepSeek-V3",
    )

    with pytest.raises(CampaignProfileError, match="famille de poids"):
        apply_campaign_profile(metadata, profile)


def test_apply_campaign_profile_rejects_a_same_family_foreign_repo() -> None:
    profile = load_campaign_profile("FIX-MS-VLLM", FIXTURES)
    metadata = SystemMetadata(
        model="mistralai/Mistral-Small-3.1",
        served_model_name="gpt2",
        runtime_version="vllm-openai-v0.8.1",
        gpu_type="B300",
        num_gpus=2,
    )

    with pytest.raises(CampaignProfileError, match="dépôt de poids"):
        apply_campaign_profile(metadata, profile)


def test_apply_campaign_profile_rejects_a_foreign_hardware() -> None:
    profile = load_campaign_profile("MI-001", REAL_CAMPAIGN)
    metadata = SystemMetadata(
        model="deepseek-ai/DeepSeek-V4.1-Flash-1017",
        served_model_name="ds",
        runtime_version="vllm-openai-v0.8.1",
        gpu_type="B300",
        num_gpus=8,
    )

    with pytest.raises(CampaignProfileError, match="matériel"):
        apply_campaign_profile(metadata, profile)


def test_apply_campaign_profile_treats_an_unknown_manifest_family_as_unknown() -> None:
    profile = load_campaign_profile("FIX-MS-VLLM", FIXTURES)
    metadata = SystemMetadata(
        model="s3://models/gpt2",
        runtime_version="vllm-openai-v0.8.1",
        gpu_type="B300",
        num_gpus=2,
    )
    # gpt2 n'appartient à aucune famille connue : le refus doit venir du dépôt
    # exact, jamais d'une famille inventée à partir du nom de fichier.
    with pytest.raises(CampaignProfileError, match="dépôt de poids"):
        apply_campaign_profile(metadata, profile)


def test_apply_campaign_profile_rejects_tp_above_manifest_gpu_count() -> None:
    profile = load_campaign_profile("FIX-MS-VLLM", FIXTURES)
    metadata = SystemMetadata(
        runtime_version="vllm-openai-v0.8.1",
        gpu_type="B300",
        num_gpus=1,
    )
    with pytest.raises(CampaignProfileError, match="dépasse"):
        apply_campaign_profile(metadata, profile)


def test_apply_campaign_profile_rejects_a_context_cap_above_the_deployed_limit() -> None:
    profile = load_campaign_profile("FIX-MS-VLLM", FIXTURES)
    metadata = SystemMetadata(
        runtime_version="vllm-openai-v0.8.1",
        gpu_type="B300",
        num_gpus=2,
        max_model_len=8192,
    )
    with pytest.raises(CampaignProfileError, match="dépasse"):
        apply_campaign_profile(metadata, profile)

    lowered = apply_campaign_profile(metadata.model_copy(update={"max_model_len": 32768}), profile)
    assert lowered.max_model_len == 16384


def test_apply_campaign_profile_rejects_conflicting_manifest_tp() -> None:
    profile = load_campaign_profile("FIX-MS-VLLM", FIXTURES)
    metadata = SystemMetadata(
        runtime_version="vllm-openai-v0.8.1",
        gpu_type="B300",
        num_gpus=2,
        tensor_parallel_size=1,
    )
    with pytest.raises(CampaignProfileError, match="incompatible"):
        apply_campaign_profile(metadata, profile)


def test_malformed_numeric_profile_stays_pending(tmp_path: Path) -> None:
    registry = tmp_path / "campaign.csv"
    registry.write_text(
        "id,scope,key,repo,revision,engine,image,tp,context_cap,max_sequences,"
        "args_json,env_json,preview,notes,recorded_model_name\n"
        "BROKEN,test,key,mistralai/Mistral-Medium-3.5-128B,abc,vllm,img:1,abc,16384,1,"
        '[],{},"","",""\n',
        encoding="utf-8",
    )
    profile = load_campaign_profile("BROKEN", registry)
    assert not profile.ready
    assert "valeurs numériques invalides : tp" in profile.pending_reason
    with pytest.raises(CampaignProfileError, match="en attente"):
        apply_campaign_profile(SystemMetadata(), profile)


def test_mi355x_workload_screen_includes_history_output_and_missing_pins() -> None:
    from apps.engine.constants import DATASETS_SETTINGS_PATH
    from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml
    from apps.engine.domains.campaigns.profiles import check_campaign_workloads

    workloads = load_datasets_from_yml(DATASETS_SETTINGS_PATH)
    small = load_campaign_profile("MI-009")
    large = load_campaign_profile("MI-102")
    assert not small.single_client and large.single_client
    check_campaign_workloads(small, {"smoke": workloads["unique-prompts-smoke"]})
    check_campaign_workloads(large, {"code": workloads["agentic-code"]})
    with pytest.raises(CampaignProfileError, match="126976 > contexte 16384"):
        check_campaign_workloads(small, {"code": workloads["agentic-code"]})
    perf = "agentic-code-long-v3"
    check_campaign_workloads(large, {perf: workloads[perf]})
    with pytest.raises(CampaignProfileError, match="237056 > contexte 16384"):
        check_campaign_workloads(small, {perf: workloads[perf]})
    evaluation = "agentic-code-long-v3-eval-sm"
    with pytest.raises(CampaignProfileError, match="empreinte du fichier absente"):
        check_campaign_workloads(large, {evaluation: workloads[evaluation]})
    with pytest.raises(CampaignProfileError, match="131072 > contexte 16384"):
        check_campaign_workloads(small, {evaluation: workloads[evaluation]})
    synthetic = load_datasets_from_yml(DATASETS_SETTINGS_PATH.with_name("datasets.e2e.yml"))
    with pytest.raises(CampaignProfileError, match="exige un fichier"):
        check_campaign_workloads(
            large,
            {"invalid": synthetic["unique-prompts-smoke"].model_copy(update={"graded": True})},
        )


@pytest.mark.parametrize(
    ("name", "tokens"),
    [("agentic-code", 126_976), ("chatbot-multiturn", 6_144), ("unique-prompts", 8_500)],
)
def test_file_workload_counts_prefix_and_all_turns_even_with_lower_global_cap(
    name: str, tokens: int
) -> None:
    from dataclasses import replace

    from apps.engine.domains.benchmarks.datasets_v3.perf_workloads import PERF_WORKLOAD_SHAPES
    from apps.engine.domains.campaigns.profiles import workload_issues
    from apps.engine.models.dataset import Dataset, FileDatasetConfig, GuidellmOverrides

    shape = PERF_WORKLOAD_SHAPES[name]
    workload = Dataset(
        graded=False,
        is_run_by_default=True,
        file_dataset=FileDatasetConfig(
            conversations=shape.conversations,
            turns=shape.turns,
            expected_sha256="ab" * 32,
            prompt_tokens=shape.prompt_tokens,
            output_tokens=shape.output_tokens,
        ),
        guidellm_overrides=GuidellmOverrides(max_tokens=1),
    )
    profile = load_campaign_profile("MI-009")
    assert workload_issues(replace(profile, context_cap=tokens), name, workload) == []
    assert workload_issues(replace(profile, context_cap=tokens - 1), name, workload) == [
        f"budget déclaré {tokens} > contexte {tokens - 1}"
    ]


def test_pinned_launch_refuses_overrides_and_does_not_trust_serialized_hashes(
    tmp_path: Path,
) -> None:
    profile = load_campaign_profile("MI-086")
    assert profile.single_client
    path = tmp_path / "manifest.yaml"
    path.write_text(yaml.safe_dump(_service(profile)))
    with pytest.raises(ValueError, match="surcharge interdite"):
        validate_manifest(path, metadata_overrides={"gpu_type": "B300"})
    raw = validate_manifest(path).model_dump()
    raw["observed_launch_sha256"] = profile.launch_digest
    with pytest.raises(CampaignProfileError, match="manifeste absent"):
        apply_campaign_profile(SystemMetadata.model_validate(raw), profile)
