"""Registre des datasets déclarés et construction des fichiers JSONL.

Le registre reste volontairement indépendant d'un fournisseur de stockage :
les spécifications décrivent un objet source par sa clé, son ETag, son
empreinte SHA-256, sa taille et un nom de cache. La construction d'un fichier
est déterministe ; une divergence d'empreinte est refusée avant tout usage.

Les caches de sources distantes vivent hors des dossiers de run, sous
``datasets/cache``. Les fichiers de charge, eux, sont reconstruits dans le
dossier de run et ne sont jamais téléversés.
"""

from __future__ import annotations

import hashlib
import os
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

from apps.engine.constants import PROJECT_ROOT, WORKLOAD_SEED_DEFAULT
from apps.engine.domains.benchmarks.datasets_v3 import (
    EvalBuildReport,
    PerfBuildReport,
    build_eval_dataset,
    build_perf_dataset,
)
from apps.engine.domains.benchmarks.datasets_v3.eval_builder import (
    EVAL_JSONL_FILE_NAME,
    EVAL_MANIFEST_FILE_NAME,
)
from apps.engine.domains.benchmarks.datasets_v3.perf_builder import PerfBuildParams
from apps.engine.domains.benchmarks.datasets_v3.perf_workloads import (
    PERF_WORKLOAD_SHAPES,
    PerfWorkloadBuildReport,
    build_perf_workload_dataset,
)
from apps.engine.domains.benchmarks.datasets_v3.spec import (
    EVAL_DOCFINQA_SOURCE_SHA256,
    EVAL_DOCFINQA_SOURCE_SIZE_BYTES,
    EVAL_SMOKE_MAX_DOC_TOKENS,
)
from apps.engine.infra.s3_fetcher import S3FetchError, fetch_pinned_object
from apps.engine.models.dataset import Dataset
from apps.engine.settings import ProjectSettings

__all__ = [
    "DOCFINQA_CACHE_DIR_NAME",
    "EVAL_DATASET_FILE_NAME",
    "EVAL_SMOKE_DATASET_FILE_NAME",
    "EVAL_SMOKE_WORKLOAD_NAME",
    "EVAL_WORKLOAD_NAME",
    "FILE_DATASET_BUILDERS",
    "FILE_DATASET_SEED",
    "GRADED_WORKLOADS",
    "GRADED_WORKLOAD_MIN_MODEL_LEN",
    "PERF_DATASET_FILE_NAME",
    "SELECT_ALL_KEYWORD",
    "BuiltFileDataset",
    "DatasetDriftError",
    "SourceObjectSpec",
    "build_declared_file_dataset",
    "derive_dataset_seed",
    "load_datasets_from_yml",
    "select_datasets",
]

#: Sélection explicite de tous les datasets déclarés.
SELECT_ALL_KEYWORD = "all"

#: Graine des datasets fichier : elle ne dépend pas de ``derive_dataset_seed``.
FILE_DATASET_SEED = 42

PERF_DATASET_FILE_NAME = "perf.jsonl"
EVAL_DATASET_FILE_NAME = EVAL_JSONL_FILE_NAME
EVAL_SMOKE_DATASET_FILE_NAME = "agentic_code_long_v3_eval_sm.jsonl"

EVAL_WORKLOAD_NAME = "agentic-code-long-v3-eval"
EVAL_SMOKE_WORKLOAD_NAME = "agentic-code-long-v3-eval-sm"

#: Cache des sources épinglées, hors des dossiers de run.
DOCFINQA_CACHE_DIR_NAME = "datasets/cache"

#: Workloads notés ; un run refuse de les noter avec un contexte trop court.
GRADED_WORKLOADS: frozenset[str] = frozenset({EVAL_WORKLOAD_NAME, EVAL_SMOKE_WORKLOAD_NAME})

#: Plancher de ``max_model_len`` par workload noté. Le workload complet exige
#: le budget GLM de 400 k tokens ; le smoke reste sous le plafond de document
#: de 110 k, avec la marge du template et des réponses.
GRADED_WORKLOAD_MIN_MODEL_LEN: dict[str, int] = {
    EVAL_WORKLOAD_NAME: 400_000,
    EVAL_SMOKE_WORKLOAD_NAME: 131_072,
}


class DatasetDriftError(ValueError, RuntimeError):
    """Le contenu construit ne correspond pas à l'empreinte déclarée."""


@dataclass(frozen=True)
class SourceObjectSpec:
    """Description provider-neutral d'un objet source épinglé.

    ``etag`` peut être absent si le fournisseur ne l'expose pas ; le SHA-256
    et la taille restent les épingles de contenu obligatoires.
    """

    key: str
    etag: str | None
    sha256: str
    size_bytes: int
    cache_file_name: str
    dataset_path: str


@dataclass(frozen=True)
class BuiltFileDataset:
    """Résultat d'une construction ou d'une vérification de dataset fichier."""

    path: Path
    sha256: str
    dataset_name: str = ""
    expected_sha256: str = ""
    manifest_path: Path | None = None
    rebuilt: bool = False

    @property
    def dataset_path(self) -> Path:
        """Alias du chemin du JSONL construit."""
        return self.path


#: Source DocFinQA épinglée. ``dataset_path`` est relatif à la racine du
#: dépôt ; aucun compte ni point de terminaison n'est stocké ici.
DOCFINQA_SOURCE = SourceObjectSpec(
    key="datasets/docfinqa/docfinqa.jsonl",
    etag=None,
    sha256=EVAL_DOCFINQA_SOURCE_SHA256,
    size_bytes=EVAL_DOCFINQA_SOURCE_SIZE_BYTES,
    cache_file_name="docfinqa.jsonl",
    dataset_path="datasets/docfinqa/docfinqa.jsonl",
)


@dataclass(frozen=True)
class _BuildRequest:
    """Paramètres normalisés d'une construction, communs aux trois formes."""

    dataset_name: str
    dataset: Dataset
    destination: Path
    source_path: Path | None = None
    cache_dir: Path | None = None
    settings: ProjectSettings | None = None
    allow_non_canonical_source: bool = False
    random_seed: int = FILE_DATASET_SEED
    extra: dict[str, Any] = field(default_factory=dict)


def _file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def derive_dataset_seed(name: str) -> int:
    """Dérive une graine stable et distincte par nom de dataset.

    La graine reste dans l'intervalle positif de Python et ne dépend ni de
    l'ordre du YAML ni de l'environnement. Elle sert uniquement aux datasets
    synthétiques GuideLLM ; les datasets fichier utilisent ``FILE_DATASET_SEED``.
    """
    if not name:
        raise ValueError("le nom du dataset ne peut pas être vide")
    digest = hashlib.sha256(f"{WORKLOAD_SEED_DEFAULT}:{name}".encode()).digest()
    return WORKLOAD_SEED_DEFAULT + int.from_bytes(digest[:8], "big") % (2**31 - 1)


def load_datasets_from_yml(
    path: str | os.PathLike[str],
    *,
    payload: bytes | None = None,
) -> dict[str, Dataset]:
    """Charge et valide tous les datasets déclarés dans un YAML gelé.

    Le fichier accepte soit une table ``nom -> Dataset``, soit une clé
    ``datasets`` contenant cette table. Un registre vide ou une entrée non
    conforme échoue immédiatement.
    """
    settings_path = Path(path)
    if payload is None:
        if not settings_path.is_file():
            raise FileNotFoundError(f"fichier de datasets introuvable : {settings_path}")
        payload = settings_path.read_bytes()
    raw = yaml.safe_load(payload.decode("utf-8"))
    if not isinstance(raw, Mapping):
        raise ValueError(f"le fichier de datasets doit être une table : {settings_path}")
    table = raw.get("datasets", raw)
    if not isinstance(table, Mapping) or not table:
        raise ValueError("aucun dataset déclaré")
    datasets: dict[str, Dataset] = {}
    for name, payload in table.items():
        if not isinstance(name, str) or not name.strip():
            raise ValueError("chaque dataset doit avoir un nom non vide")
        if not isinstance(payload, Mapping):
            raise ValueError(f"dataset {name!r} : configuration attendue sous forme de table")
        datasets[name] = Dataset.model_validate(dict(payload))
    return datasets


def select_datasets(
    datasets: Mapping[str, Dataset],
    names: str | Iterable[str] | None,
) -> dict[str, Dataset]:
    """Sélectionne des datasets par défaut, par nom ou avec ``all``.

    ``None`` retient les datasets marqués ``is_run_by_default``. ``all`` est
    exclusif avec une sélection nommée. Un nom inconnu ou une sélection vide
    échoue bruyamment.
    """
    if not datasets:
        raise ValueError("aucun dataset disponible")

    if names is None:
        selected = {
            name: dataset for name, dataset in datasets.items() if dataset.is_run_by_default
        }
        if not selected:
            raise ValueError("aucun dataset marqué is_run_by_default")
        return selected

    requested: list[str]
    if isinstance(names, str):
        requested = [names]
    else:
        requested = [str(name) for name in names]
    if not requested:
        raise ValueError("la sélection de datasets est vide")
    if SELECT_ALL_KEYWORD in requested:
        if len(requested) != 1:
            raise ValueError("'all' ne se combine pas avec des noms de datasets")
        return dict(datasets)

    unknown = sorted({name for name in requested if name not in datasets})
    if unknown:
        raise ValueError(f"datasets inconnus : {', '.join(unknown)}")
    return {name: datasets[name] for name in requested}


def build_declared_file_dataset(
    dataset: Dataset | str | None = None,
    dataset_name: str | Dataset | None = None,
    destination: str | os.PathLike[str] | None = None,
    *,
    name: str | None = None,
    run_folder: str | os.PathLike[str] | None = None,
    output_dir: str | os.PathLike[str] | None = None,
    output_path: str | os.PathLike[str] | None = None,
    source_path: str | os.PathLike[str] | None = None,
    cache_dir: str | os.PathLike[str] | None = None,
    settings: ProjectSettings | None = None,
    allow_non_canonical_source: bool = False,
    random_seed: int = FILE_DATASET_SEED,
) -> BuiltFileDataset:
    """Construit ou vérifie le fichier d'un dataset déclaré.

    Les deux premiers arguments peuvent être fournis dans l'ordre
    ``(nom, Dataset)`` ou ``(Dataset, nom)`` ; ``destination``, ``run_folder``
    ou ``output_dir`` désignent le dossier de run. Un fichier existant dont
    l'empreinte diverge est refusé, jamais silencieusement remplacé.
    """
    request = _normalize_build_request(
        dataset=dataset,
        dataset_name=dataset_name,
        destination=destination,
        name=name,
        run_folder=run_folder,
        output_dir=output_dir,
        output_path=output_path,
        source_path=source_path,
        cache_dir=cache_dir,
        settings=settings,
        allow_non_canonical_source=allow_non_canonical_source,
        random_seed=random_seed,
    )
    builder = FILE_DATASET_BUILDERS.get(request.dataset_name)
    if builder is not None:
        return _assert_built_against_pin(request, builder(request))
    if request.dataset_name in PERF_WORKLOAD_SHAPES:
        return _assert_built_against_pin(request, _build_synthetic_perf_workload(request))
    raise ValueError(f"aucun constructeur pour le dataset {request.dataset_name!r}")


def _assert_built_against_pin(
    request: _BuildRequest,
    built: BuiltFileDataset,
) -> BuiltFileDataset:
    """Refuse un résultat dont l'empreinte diverge de l'épingle déclarée.

    Le contrôle est refait au niveau du répartiteur : un constructeur
    monkeypatché par un test de dérive ne peut pas contourner l'épingle.
    """
    expected = _expected_sha_of(request)
    if expected is not None and built.sha256.lower() != expected:
        raise DatasetDriftError(
            f"dataset {request.dataset_name!r} : empreinte construite {built.sha256} "
            f"au lieu de {expected}"
        )
    return built


def _normalize_build_request(
    *,
    dataset: Dataset | str | None,
    dataset_name: str | Dataset | None,
    destination: str | os.PathLike[str] | None,
    name: str | None,
    run_folder: str | os.PathLike[str] | None,
    output_dir: str | os.PathLike[str] | None,
    output_path: str | os.PathLike[str] | None,
    source_path: str | os.PathLike[str] | None,
    cache_dir: str | os.PathLike[str] | None,
    settings: ProjectSettings | None,
    allow_non_canonical_source: bool,
    random_seed: int,
) -> _BuildRequest:
    first = dataset
    second = dataset_name
    if isinstance(first, str) and isinstance(second, Dataset):
        resolved_name = first
        resolved_dataset = second
    elif isinstance(first, Dataset):
        resolved_dataset = first
        resolved_name = second if isinstance(second, str) else (name or "")
    elif isinstance(first, str):
        resolved_name = first
        if isinstance(second, Dataset):
            resolved_dataset = second
        else:
            raise ValueError("le Dataset doit être fourni avec son nom")
    else:
        raise ValueError("un Dataset ou son nom est requis")

    resolved_name = name or resolved_name
    if not resolved_name:
        raise ValueError("le nom du dataset ne peut pas être vide")
    target = _destination_for(resolved_name, destination, run_folder, output_dir, output_path)
    return _BuildRequest(
        dataset_name=resolved_name,
        dataset=resolved_dataset,
        destination=target,
        source_path=Path(source_path) if source_path is not None else None,
        cache_dir=Path(cache_dir) if cache_dir is not None else None,
        settings=settings,
        allow_non_canonical_source=allow_non_canonical_source,
        random_seed=random_seed,
    )


def _destination_for(
    dataset_name: str,
    destination: str | os.PathLike[str] | None,
    run_folder: str | os.PathLike[str] | None,
    output_dir: str | os.PathLike[str] | None,
    output_path: str | os.PathLike[str] | None,
) -> Path:
    candidate = destination if destination is not None else output_path
    if candidate is None:
        candidate = run_folder if run_folder is not None else output_dir
    if candidate is None:
        raise ValueError("un dossier de run ou un chemin de sortie est requis")
    path = Path(candidate)
    if path.suffix:
        return path
    file_name = _file_name_for(dataset_name)
    return path / file_name


def _file_name_for(dataset_name: str) -> str:
    if dataset_name == EVAL_WORKLOAD_NAME:
        return EVAL_DATASET_FILE_NAME
    if dataset_name == EVAL_SMOKE_WORKLOAD_NAME:
        return EVAL_SMOKE_DATASET_FILE_NAME
    return PERF_DATASET_FILE_NAME


def _expected_sha_of(request: _BuildRequest) -> str | None:
    file_dataset = request.dataset.file_dataset
    if file_dataset is None:
        return None
    expected = file_dataset.expected_sha256.lower()
    # Une empreinte nulle signale une source non reconstruite (recon) : elle
    # n'est pas une épingle de contenu et ne doit pas faire échouer un rebuild
    # explicite depuis une source locale fournie par l'appelant.
    return None if set(expected) == {"0"} else expected


def _verify_existing_or_rebuild(
    request: _BuildRequest,
    *,
    expected_sha256: str | None,
) -> BuiltFileDataset | None:
    """Vérifie un fichier existant ; le refuse s'il diverge de l'épingle."""
    target = request.destination
    if not target.is_file():
        return None
    actual = _file_sha256(target)
    if expected_sha256 is not None and actual != expected_sha256:
        raise DatasetDriftError(
            f"dataset {request.dataset_name!r} : empreinte {actual} au lieu de {expected_sha256}"
        )
    return BuiltFileDataset(
        path=target,
        sha256=actual,
        dataset_name=request.dataset_name,
        expected_sha256=expected_sha256 or "",
        rebuilt=False,
    )


def _build_perf_workload(request: _BuildRequest) -> BuiltFileDataset:
    """Construit le JSONL de performance v3 canonique (300 conversations)."""
    target = request.destination
    expected = _expected_sha_of(request)
    existing = _verify_existing_or_rebuild(request, expected_sha256=expected)
    if existing is not None:
        return existing
    report: PerfBuildReport = build_perf_dataset(
        PerfBuildParams(
            workload_name="agentic-code-long-v3",
            dataset_path=target,
            output_path=target,
            random_seed=request.random_seed,
        )
    )
    return _checked_result(request, report.path, report.sha256, expected)


def _build_synthetic_perf_workload(request: _BuildRequest) -> BuiltFileDataset:
    """Construit un workload synthétique seed-only à partir de sa forme."""
    target = request.destination
    expected = _expected_sha_of(request)
    existing = _verify_existing_or_rebuild(request, expected_sha256=expected)
    if existing is not None:
        return existing
    report: PerfWorkloadBuildReport = build_perf_workload_dataset(
        target,
        request.dataset_name,
        random_seed=request.random_seed,
        shape=PERF_WORKLOAD_SHAPES[request.dataset_name],
    )
    return _checked_result(request, report.output_path, report.output_sha256, expected)


def _build_eval_workload(request: _BuildRequest) -> BuiltFileDataset:
    """Construit le dataset d'évaluation complet et son manifeste."""
    return _rebuild_eval(request, max_doc_tokens=None)


def _build_eval_sm_workload(request: _BuildRequest) -> BuiltFileDataset:
    """Construit le dataset d'évaluation smoke, limité à 110 k tokens."""
    return _rebuild_eval(request, max_doc_tokens=EVAL_SMOKE_MAX_DOC_TOKENS)


def _rebuild_eval(request: _BuildRequest, *, max_doc_tokens: int | None) -> BuiltFileDataset:
    """Construit un dataset d'évaluation depuis une source locale ou S3."""
    expected = _expected_sha_of(request)
    existing = _verify_existing_or_rebuild(request, expected_sha256=expected)
    if existing is not None:
        return existing

    source = _resolve_eval_source(request)
    manifest = request.destination.with_name(EVAL_MANIFEST_FILE_NAME)
    kwargs: dict[str, Any] = {}
    if max_doc_tokens is not None:
        kwargs["max_doc_tokens"] = max_doc_tokens
    report: EvalBuildReport = build_eval_dataset(
        source,
        request.destination,
        manifest,
        **kwargs,
    )
    result = _checked_result(request, report.output_path, report.output_sha256, expected)
    return BuiltFileDataset(
        path=result.path,
        sha256=result.sha256,
        dataset_name=result.dataset_name,
        expected_sha256=result.expected_sha256,
        manifest_path=Path(report.manifest_path),
        rebuilt=True,
    )


def _resolve_eval_source(request: _BuildRequest) -> Path:
    """Trouve la source DocFinQA locale, dans le cache, ou la télécharge."""
    if request.source_path is not None:
        if not request.source_path.is_file():
            raise FileNotFoundError(f"source d'évaluation introuvable : {request.source_path}")
        return request.source_path

    cache_root = request.cache_dir
    if cache_root is None:
        cache_root = PROJECT_ROOT / DOCFINQA_CACHE_DIR_NAME
    cached = cache_root / DOCFINQA_SOURCE.cache_file_name
    if cached.is_file():
        return cached

    settings = request.settings or ProjectSettings()
    if not settings.s3_endpoint or not settings.s3_bucket:
        raise FileNotFoundError(
            "source DocFinQA absente : fournir --source ou configurer le cache S3"
        )
    cached.parent.mkdir(parents=True, exist_ok=True)
    try:
        return fetch_pinned_object(
            endpoint=settings.s3_endpoint,
            bucket=settings.s3_bucket,
            key=DOCFINQA_SOURCE.key,
            destination=cached,
            access_key=settings.s3_access_key.get_secret_value(),
            secret_key=settings.s3_secret_key.get_secret_value(),
            ca_bundle=settings.resolved_aws_ca_bundle(),
            expected_etag=DOCFINQA_SOURCE.etag,
            expected_sha256=DOCFINQA_SOURCE.sha256,
            expected_size=DOCFINQA_SOURCE.size_bytes,
        )
    except S3FetchError as exc:
        raise RuntimeError(f"récupération de la source DocFinQA impossible : {exc}") from exc


def _checked_result(
    request: _BuildRequest,
    path: Path,
    actual_sha256: str,
    expected_sha256: str | None,
) -> BuiltFileDataset:
    if expected_sha256 is not None and actual_sha256 != expected_sha256:
        raise DatasetDriftError(
            f"dataset {request.dataset_name!r} : empreinte construite {actual_sha256} "
            f"au lieu de {expected_sha256}"
        )
    return BuiltFileDataset(
        path=path,
        sha256=actual_sha256,
        dataset_name=request.dataset_name,
        expected_sha256=expected_sha256 or "",
        rebuilt=True,
    )


#: Constructeurs des datasets fichier (non synthétiques) déclarés.
FILE_DATASET_BUILDERS: dict[str, Any] = {
    "agentic-code-long-v3": _build_perf_workload,
    EVAL_WORKLOAD_NAME: _build_eval_workload,
    EVAL_SMOKE_WORKLOAD_NAME: _build_eval_sm_workload,
}


#: Alias historiques utilisés par les tests de reconstruction.
SYNTHETIC_PERF_WORKLOAD_NAMES: tuple[str, ...] = tuple(PERF_WORKLOAD_SHAPES)
