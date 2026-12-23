"""Portable projection, rehydration and exact revision attribution."""

import hashlib
import json
from typing import Any

import pytest

from apps.engine.domains.dashboard.catalog import (
    CatalogExperiment,
    DashboardCatalog,
    _parse_experiment_row,
)
from apps.engine.domains.dashboard.models import _card_from_row, build_model_card_detail
from apps.engine.models.model_catalog import ModelVariant
from scripts.db.load_models import ModelsLoadError, load_models, model_rows
from scripts.db.project_atlas import project

COMMIT = "d" * 40
CURRENT = "a" * 40
ARCHIVED = "b" * 40
PIN = {"hf_id": "publisher/example", "revision": CURRENT}
OTHER = {"hf_id": "publisher/example-mxfp4", "revision": ARCHIVED}


def _source() -> tuple[dict[str, Any], list[dict[str, Any]]]:
    digest = hashlib.sha256(b"# Card").hexdigest()
    model = {
        "key": "example",
        "name": "Example",
        "company": "Publisher",
        **PIN,
        "license": "MIT",
        "layout": "MoE",
        "context": 8192,
        "evidence_status": "reference",
        "headline": "Example",
        "recommended": "Candidate",
        "config_projection": {},
        "parameter_accounting": {"scope": "unknown"},
        "lookup_aliases": ["old.example"],
        "huggingface_readme": {**PIN, "path": "companies/example/README.md", "sha256": digest},
        "additional_huggingface_readmes": [
            {**OTHER, "path": "companies/example/additional/MX/README.md", "sha256": digest}
        ],
        "variants": [{"key": "fp8", **PIN, "precision": "FP8", "status": "available"}],
        "mi355x_checkpoint_keys": ["mx"],
    }
    doc = {
        "models": [model],
        "schema_version": 1,
        "as_of": "2026-12-21",
        "mi355x_checkpoints": {"records": [{"key": "mx", **OTHER, "configuration_ids": ["amd"]}]},
    }
    common = {"model_key": "example", "tested_on_target": False, "engine_args": ["--tp", "2"]}
    return doc, [
        {
            **common,
            "id": "base",
            "variant": "fp8",
            "hf_id": PIN["hf_id"],
            "model_revision": CURRENT,
        },
        {
            **common,
            "id": "amd",
            "hardware_platform": "amd-mi355x",
            "checkpoint_key": "mx",
            "hf_id": OTHER["hf_id"],
            "model_revision": ARCHIVED,
        },
    ]


def _project(doc: dict[str, Any], configs: list[dict[str, Any]]) -> dict[str, Any]:
    files = {
        "catalog/models.json": json.dumps(doc).encode(),
        "catalog/configurations.json": json.dumps(configs).encode(),
    }
    return project(COMMIT, lambda path: files.get(path, b"# Card"))


def test_projected_model_is_portable_and_separates_references() -> None:
    document = _project(*_source())
    (row,) = model_rows(document)
    card = _card_from_row(row)
    assert card and card.model_dump(mode="json") == document["models"][0]
    detail = build_model_card_detail("old-example", [card])
    assert detail and detail.key == "example" and detail.reference_count == 2
    assert detail.baseline_tp is None and detail.family_total_b is None
    assert detail.readme_md == detail.additional_readmes[0]["content"] == "# Card"
    assert detail.additional_readmes[0]["name"] == "MX"
    assert detail.benchmark_count == 0
    base, amd = detail.reference_configurations
    assert base["hardware_platform"] == "nvidia-b300"
    assert amd["hardware_platform"] == "amd-mi355x"
    assert amd["engine_args"] == ["--tp", "2"] and amd["evidence"] == "reference"
    assert detail.checkpoints[0]["revision"] == ARCHIVED


def test_only_immutable_artifacts_attach_to_variants() -> None:
    card = _card_from_row(model_rows(_project(*_source()))[0])
    assert card

    def experiment(revision: str, **kwargs: str) -> CatalogExperiment:
        return CatalogExperiment(
            model="example-fp8",
            runtime_version="vllm-v1",
            gpu_type="AMD MI355X",
            num_gpus=2,
            max_system_replicas=1,
            system_config={"extra_args": {"campaign_revision": revision, **kwargs}},
        )

    catalog = DashboardCatalog(
        experiments=[
            experiment(CURRENT),
            experiment(ARCHIVED),
            experiment("c" * 40),
            experiment(""),
            experiment(CURRENT, hf_id="another/export"),
        ]
    )
    detail = build_model_card_detail(card, [card], catalog)
    assert detail
    published, historical, *unmatched = detail.variants
    assert published.revision == CURRENT and published.benchmark_count == 1
    assert historical.revision == ARCHIVED and historical.hf_id == OTHER["hf_id"]
    assert historical.key == "checkpoint:mx" and historical.benchmark_count == 1
    assert historical.deployments[0].measured_revision == ARCHIVED
    assert len(unmatched) == 3 and all(v.status == "unmatched" for v in unmatched)
    assert sum(item.experiment_count for item in detail.deployments) == 5


@pytest.mark.parametrize(
    "problem", ["orphan", "alias", "readme", "revision", "measured", "duplicate"]
)
def test_projection_rejects_broken_source(problem: str) -> None:
    doc, configs = _source()
    model = doc["models"][0]
    if problem == "orphan":
        model["mi355x_checkpoint_keys"] = []
    elif problem == "alias":
        model["lookup_aliases"] = ["Example"]
    elif problem == "readme":
        model["additional_huggingface_readmes"][0]["sha256"] = "0" * 64
    elif problem == "revision":
        configs[0]["model_revision"] = ARCHIVED
    elif problem == "measured":
        configs[0]["tested_on_target"] = True
    else:
        configs.append(configs[0])
    with pytest.raises(ValueError):
        _project(doc, configs)


@pytest.mark.parametrize(
    "problem", ["checkpoint", "artifact", "link", "revision", "content", "version", "raw"]
)
def test_revalidate_before_any_db_access(problem: str) -> None:
    doc = _project(*_source())
    card = doc["models"][0]
    raw = card["raw"]
    if problem == "checkpoint":
        raw["checkpoints"][0]["revision"] = "main"
    elif problem == "artifact":
        raw["reference_configurations"][1]["hf_id"] = "unrelated/repo"
    elif problem == "revision":
        raw["reference_configurations"][0]["model_revision"] = "latest"
    elif problem == "content":
        card["additional_readmes"][0]["content"] = "changed"
    elif problem == "link":
        raw["checkpoints"][0]["configuration_ids"] = []
    elif problem == "version":
        doc.pop("source")
    else:
        doc, _ = _source()
    with pytest.raises(ModelsLoadError):
        load_models(object(), doc, apply=True)


@pytest.mark.parametrize("repository,revision", [(None, CURRENT), ("publisher/export", "main")])
def test_variant_pins_require_both_a_repository_and_full_revision(
    repository: str | None, revision: str
) -> None:
    with pytest.raises(ValueError):
        ModelVariant(
            key="fp8", hf_id=repository, precision="FP8", status="export", revision=revision
        )


@pytest.mark.parametrize(
    ("metadata", "attached", "observed_repo"),
    [
        ({"model": PIN["hf_id"], "extra_args": {"revision": CURRENT}}, True, PIN["hf_id"]),
        (
            {
                "model": "Publisher/Example",
                "hf_id": PIN["hf_id"],
                "runtime_config": {"revision": CURRENT},
            },
            True,
            "Publisher/Example",
        ),
        ({"revision": ARCHIVED, "runtime_config": {"revision": CURRENT}}, False, None),
        ({"revision": ARCHIVED, "extra_args": {"revision": 23}}, False, None),
        (
            {"model": "other/export", "extra_args": {"campaign_revision": CURRENT}},
            False,
            "other/export",
        ),
        ({"model": PIN["hf_id"], "hf_id": "other/export", "revision": CURRENT}, False, None),
        ({"revision": CURRENT, "extra_args": {"campaign_revision": ARCHIVED}}, False, None),
        ({"model": "/model", "extra_args": {"campaign_revision": ARCHIVED}}, True, None),
    ],
)
def test_model_arguments_and_campaign_pins_must_agree(
    metadata: dict[str, Any], attached: bool, observed_repo: str | None
) -> None:
    card = _card_from_row(model_rows(_project(*_source()))[0])
    assert card
    experiment = CatalogExperiment(
        model="example-fp8",
        runtime_version="vllm-v1",
        gpu_type="AMD MI355X",
        num_gpus=2,
        max_system_replicas=1,
        system_config=metadata,
    )
    detail = build_model_card_detail(card, [card], DashboardCatalog(experiments=[experiment]))
    assert detail
    (deployment,) = detail.deployments
    assert deployment.measured_hf_id == observed_repo
    assert (deployment.resolved_hf_id is not None) == attached
    assert deployment.variant_key.startswith("unmatched:") != attached


def test_native_launch_identity_survives_persistence() -> None:
    from apps.engine.domains.benchmarks.database import _system_config_of
    from apps.engine.models.metadata import SystemMetadata, _parse_model_args

    card = _card_from_row(model_rows(_project(*_source()))[0])
    assert card
    for repo in [PIN["hf_id"], "other/export"]:
        args = _parse_model_args(["--model", repo, "--revision", CURRENT])
        config = _system_config_of(SystemMetadata.model_validate(args))
        experiment = CatalogExperiment(
            model="example-fp8",
            runtime_version="vllm-v1",
            gpu_type="AMD MI355X",
            num_gpus=2,
            max_system_replicas=1,
            system_config=config,
        )
        detail = build_model_card_detail(card, [card], DashboardCatalog(experiments=[experiment]))
        assert detail
        (deployment,) = detail.deployments
        assert deployment.measured_revision == CURRENT
        assert deployment.measured_hf_id == repo
        assert (deployment.variant_key == "fp8") == (repo == PIN["hf_id"])


def test_unpublished_variants_and_absent_metadata_survive_projection() -> None:
    doc, configs = _source()
    model = doc["models"][0]
    model.update(
        latest_stable_review=None, lookup_aliases=None, additional_huggingface_readmes=None
    )
    model["variants"].append({"key": "unpublished", "precision": "FP4", "status": "unavailable"})
    card = _card_from_row(model_rows(_project(doc, configs))[0])
    assert card and not card.engine_reviews and not card.additional_readmes
    assert card.variants[-1].hf_id is None and card.variants[-1].revision is None
    assert build_model_card_detail("missing", [card]) is None


def _measurement(name: str, **metadata: Any) -> DashboardCatalog:
    return DashboardCatalog(
        experiments=[
            CatalogExperiment(
                model=name,
                runtime_version="vllm-v1",
                gpu_type="AMD MI355X",
                num_gpus=2,
                max_system_replicas=1,
                system_config=metadata,
            )
        ]
    )


@pytest.mark.parametrize("name", ["historic-name-fp8", "other-quant"])
def test_name_lookup_finds_family_without_asserting_a_checkpoint(name: str) -> None:
    card = _card_from_row(model_rows(_project(*_source()))[0])
    assert card
    card = card.model_copy(
        update={
            "raw": {
                **card.raw,
                "lookup_aliases": ["historic-name"],
                "checkpoints": [
                    {"key": "other", "hf_id": "publisher/other-quant", "revision": ARCHIVED}
                ],
            }
        }
    )
    detail = build_model_card_detail(card, [card], _measurement(name))
    assert detail and detail.benchmark_count == 1
    assert detail.deployments[0].variant_key.startswith("unmatched:")
    assert detail.deployments[0].resolved_hf_id is None


def test_equal_family_name_matches_do_not_choose_a_winner() -> None:
    card = _card_from_row(model_rows(_project(*_source()))[0])
    assert card
    cards = [card.model_copy(update={"key": key}) for key in ("first", "second")]
    for item in cards:
        detail = build_model_card_detail(item, cards, _measurement("example-fp8"))
        assert detail and not detail.deployments


@pytest.mark.parametrize("metadata", [{"model": "other/export"}, {"revision": "main"}])
def test_legacy_card_never_overrides_an_explicit_unmatched_pin(metadata: dict[str, str]) -> None:
    card = _card_from_row(model_rows(_project(*_source()))[0])
    assert card
    legacy = card.model_copy(update={"raw": {}})
    detail = build_model_card_detail(legacy, [legacy], _measurement("example-fp8", **metadata))
    assert detail and detail.deployments[0].variant_key.startswith("unmatched:")


def test_runtime_label_does_not_hide_conflicting_revision_in_database_column() -> None:
    card = _card_from_row(model_rows(_project(*_source()))[0])
    assert card
    experiment = _parse_experiment_row(
        {
            "model_name": "example-fp8",
            "gpu_type": "AMD MI355X",
            "num_gpus": 2,
            "max_system_replicas": 1,
            "runtime_version": "vllm-v1",
            "runtime_config": {"label": "fast", "revision": ARCHIVED},
            "system_config": {"runtime_config": {"revision": CURRENT}},
        }
    )
    assert experiment.runtime_config == "fast"
    assert "_recorded_runtime" not in experiment.model_dump()
    detail = build_model_card_detail(card, [card], DashboardCatalog(experiments=[experiment]))
    assert detail
    (deployment,) = detail.deployments
    assert deployment.variant_key.endswith(":conflict")
    assert deployment.measured_revision is None and deployment.resolved_hf_id is None
