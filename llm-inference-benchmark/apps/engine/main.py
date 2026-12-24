"""CLI de banc : fine couche typer au-dessus des domaines 017 à 028.

Le module ne contient que l'assemblage : résolution de l'identité système,
sélection des workloads, préflight des charges notées, préparation du dossier
de run, construction du dataset, configuration GuideLLM, échelle de
concurrence, notation puis persistance PostgreSQL. Chaque règle métier reste
dans son module d'origine ; le CLI se contente de l'ordonner.
"""

from __future__ import annotations

import json
import multiprocessing
import platform
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Annotated, Any, Final

import typer
from loguru import logger

from apps.engine.constants import (
    BENCHMARK_CONFIG_PATH,
    DATASETS_SETTINGS_PATH,
    GUIDELLM_MAX_WORKER_PROCESSES,
    PROJECT_ROOT,
    RUNS_PATH,
    WORKER_THREAD_CAP_ENV_VARIABLES,
)
from apps.engine.domains.benchmarks.database import (
    assert_database_readable,
    write_results_to_database,
)
from apps.engine.domains.benchmarks.dataset import (
    GRADED_WORKLOAD_MIN_MODEL_LEN,
    build_declared_file_dataset,
    load_datasets_from_yml,
    select_datasets,
)
from apps.engine.domains.benchmarks.deployments import (
    probe_and_record_request_body_amendments as _record_request_body_amendments,
)
from apps.engine.domains.benchmarks.early_stop import EarlyStopGate
from apps.engine.domains.benchmarks.eval_grader import (
    assert_eval_context_fits,
    grade_eval_run,
)
from apps.engine.domains.benchmarks.eval_preflight import preflight_eval_tokenizer
from apps.engine.domains.benchmarks.ladder import (
    TelemetryEndpoint,
    build_work_plan,
    run_benchmark_ladder,
)
from apps.engine.domains.benchmarks.progress import BenchRunProgress
from apps.engine.domains.benchmarks.storage import (
    MANUAL_SYSTEM_METADATA_RELATIVE_PATH,
    delete_experiment_results_folder,
    generate_experiment_results_folder_path,
    prepare_experiment_results_folder,
)
from apps.engine.domains.campaigns.profiles import (
    DEFAULT_CAMPAIGN_FILE,
    CampaignProfile,
    apply_campaign_profile,
    check_campaign_workloads,
    load_campaign_profile,
)
from apps.engine.domains.campaigns.profiles import campaign_snapshot as campaign_profile_snapshot
from apps.engine.infra.console_logging import reclaim_console_logging
from apps.engine.infra.endpoint_probe import EndpointProbeError, verify_served_model
from apps.engine.infra.file_loader import (
    GUIDELLM_SETTINGS_FILE_NAME,
    format_json_file,
    generate_system_metadata_from_deployment_file,
    load_guidellm_configuration_from_yml,
    load_guidellm_rate_grid,
    load_system_metadata_from_yml,
    portable_guidellm_tokenizer,
)
from apps.engine.infra.request_handlers import attach_request_handlers
from apps.engine.models.bench_progress import BenchProgressStage, BenchWorkItem
from apps.engine.models.dataset import Dataset
from apps.engine.models.metadata import (
    SystemMetadata,
    launch_standard_reasons,
    parse_metadata_override_pairs,
)
from apps.engine.models.sustainable_throughput import (
    EXPECTATIONS_BY_NAME,
    LatencyPerformanceExpectation,
)
from apps.engine.models.sweep_stop import SWEEP_STOP_SIDECAR_FILENAME
from apps.engine.settings import ProjectSettings

__all__ = [
    "GUIDELLM_REPORT_TEMPLATE_PATH",
    "MANUAL_SYSTEM_METADATA_RELATIVE_PATH",
    "WORKLOAD_OFFLINE_ENV_VARIABLES",
    "main",
]

#: Modèle HTML autonome transmis à GuideLLM pour le rapport de run.
GUIDELLM_REPORT_TEMPLATE_PATH: Final[Path] = PROJECT_ROOT / "public" / "index.html"

#: Variables qui gardent la construction des workloads hors du réseau.
WORKLOAD_OFFLINE_ENV_VARIABLES: Final[dict[str, str]] = {
    "HF_HUB_OFFLINE": "1",
    "TRANSFORMERS_OFFLINE": "1",
}

_SLO_PRESET_NAMES: Final[tuple[str, ...]] = ("classic", "low_latency", "frontier")
_DEFAULT_SLO_PRESET: Final[str] = "frontier"


@dataclass(frozen=True)
class _BenchmarkInvocation:
    """Paramètres résolus d'une invocation de banc, partagés par les datasets."""

    settings: ProjectSettings
    system_metadata: SystemMetadata
    write_to_remote_storage: bool
    early_stop_expectation: LatencyPerformanceExpectation | None
    target_deployment_filepath: Path | None = None
    datasets_file: Path | None = None
    datasets_payload: bytes | None = None
    campaign_profile: str | None = None
    single_client: bool = False
    allow_metric_shrink: bool = False
    server_telemetry: bool = True
    settings_payload: bytes | None = field(default=None, repr=False)


def _guidellm_report_source() -> str:
    """Chemin du modèle de rapport transmis à GuideLLM."""
    return str(GUIDELLM_REPORT_TEMPLATE_PATH)


def _resolve_system_metadata(
    target_deployment_filepath: str | Path | None = None,
    overwrite_served_model_name: str | None = None,
    metadata_override: Sequence[str] | None = None,
    *,
    metadata_overrides: Sequence[str] | None = None,
    config_folder: str | Path | None = None,
) -> SystemMetadata:
    """Résout l'identité système depuis un manifeste ou le YAML manuel.

    Les surcharges et le nom servi forcé ne s'appliquent qu'au chemin scrapé :
    un YAML manuel est déjà la déclaration de l'opérateur et reste verbatim.
    Le manifeste scrapé passe par la norme de lancement de 005, qui refuse une
    identité incomplète.
    """
    folder = Path(config_folder) if config_folder is not None else BENCHMARK_CONFIG_PATH
    if target_deployment_filepath:
        metadata = generate_system_metadata_from_deployment_file(target_deployment_filepath)
        if overwrite_served_model_name:
            metadata.overwrite_served_model_name = str(overwrite_served_model_name)
        pairs = metadata_overrides if metadata_overrides is not None else metadata_override
        overrides = parse_metadata_override_pairs(list(pairs or ()))
        return SystemMetadata.from_k8_deployment_resources(metadata, **overrides)

    manual_path = folder / MANUAL_SYSTEM_METADATA_RELATIVE_PATH
    return load_system_metadata_from_yml(manual_path)


def _apply_campaign_recipe(
    metadata: SystemMetadata,
    profile_id: str,
    campaign_file: str | Path | None = None,
    *,
    profile: CampaignProfile | None = None,
) -> SystemMetadata:
    """Applique une recette de campagne prête et revalide la norme de lancement."""
    selected = profile or load_campaign_profile(profile_id, campaign_file or DEFAULT_CAMPAIGN_FILE)
    updated = apply_campaign_profile(metadata, selected)
    reasons = launch_standard_reasons(updated)
    if reasons:
        raise ValueError(f"profil {selected.profile_id} non publiable : " + " ; ".join(reasons))
    return updated


def _validate_campaign_snapshot(
    profile_id: str | None,
    campaign_file: str | Path | None,
    expected_json: str | None,
    manifest_sha256: str | None = None,
) -> CampaignProfile | None:
    """Refuse un enfant dont le CSV ne correspond plus à l'empreinte de la carte.

    La recette validée est renvoyée pour être appliquée telle quelle : une
    seconde lecture du CSV rouvrirait la fenêtre de dérive que l'empreinte
    ferme justement.
    """
    expected: dict[str, Any] | None = None
    if expected_json:
        if not profile_id:
            raise ValueError("--campaign-snapshot exige --campaign-profile")
        try:
            parsed = json.loads(expected_json)
        except json.JSONDecodeError as exc:
            raise ValueError(f"--campaign-snapshot illisible : {exc}") from exc
        if not isinstance(parsed, dict):
            raise ValueError("--campaign-snapshot doit être un objet JSON")
        expected = parsed
    if not profile_id:
        return None
    profile = load_campaign_profile(profile_id, campaign_file or DEFAULT_CAMPAIGN_FILE)
    if expected is not None and campaign_profile_snapshot(profile, manifest_sha256) != expected:
        raise ValueError(f"profil {profile.profile_id} modifié depuis la création de la carte")
    return profile


def _probe_and_record_request_body_amendments(metadata: SystemMetadata) -> dict[str, Any]:
    """Sonde l'endpoint et enregistre le corps réellement accepté (004/006)."""
    return _record_request_body_amendments(metadata)


def _load_selected_workloads(
    selection: str | Iterable[str] | None = None,
    datasets_path: str | Path | None = None,
    **aliases: Any,
) -> dict[str, Dataset]:
    """Charge le registre 017 puis applique la sélection du CLI.

    ``None`` garde les workloads marqués par défaut ; ``all`` prend tout ;
    une liste de noms est acceptée telle quelle ou séparée par des virgules.
    """
    if "datasets" in aliases:
        selection = aliases.pop("datasets")
    if "datasets_settings_path" in aliases:
        datasets_path = aliases.pop("datasets_settings_path")
    registry_payload = aliases.pop("registry_payload", None)
    if aliases:
        unknown = ", ".join(sorted(aliases))
        raise TypeError(f"arguments inconnus pour la sélection des workloads : {unknown}")

    registry = load_datasets_from_yml(
        datasets_path or DATASETS_SETTINGS_PATH,
        payload=registry_payload,
    )
    normalized: str | list[str] | None
    if isinstance(selection, str):
        normalized = selection
    elif selection is None:
        normalized = None
    else:
        values: list[str] = []
        for raw in selection:
            values.extend(part.strip() for part in str(raw).split(",") if part.strip())
        normalized = values
    return select_datasets(registry, normalized)


def _verify_campaign_served_model(metadata: SystemMetadata) -> None:
    """Refuse une recette dont le modèle servi ne peut pas être prouvé.

    Une liste ``/v1/models`` vide n'est pas une preuve : lancer la campagne
    mesurerait peut-être un autre modèle que celui de la recette.
    """
    try:
        observed = verify_served_model(metadata.target, metadata.request_model_name)
    except EndpointProbeError as exc:
        raise ValueError(f"modèle servi invérifiable : {exc}") from exc
    if not observed:
        raise ValueError(
            "modèle servi invérifiable : /v1/models ne publie aucun modèle ; "
            f"attendu {metadata.request_model_name!r}"
        )
    logger.info(f"modèle servi vérifié : {metadata.request_model_name}")


def _assert_graded_workloads_fit_context(
    workloads: Mapping[str, Dataset],
    metadata: SystemMetadata,
) -> None:
    """Refuse une charge notée dont le prompt dépasserait ``max_model_len``."""
    if not isinstance(workloads, Mapping):
        raise TypeError("_assert_graded_workloads_fit_context attend un mapping de workloads")
    if not isinstance(metadata, SystemMetadata):
        raise TypeError("_assert_graded_workloads_fit_context attend un SystemMetadata")
    for name, dataset in workloads.items():
        if not dataset.graded:
            continue
        if dataset.file_dataset is None:
            raise ValueError(f"workload noté {name} : un workload noté exige un file_dataset")
        floor = GRADED_WORKLOAD_MIN_MODEL_LEN.get(name)
        if floor is None:
            raise ValueError(f"seuil de contexte inconnu pour le workload noté {name}")
        try:
            assert_eval_context_fits(metadata, floor)
        except ValueError as exc:
            raise ValueError(f"workload noté {name} : {exc}") from exc


def _configure_multiprocessing_start_method() -> str:
    """Fixe le contexte de démarrage compatible avec les workers GuideLLM."""
    method = "forkserver" if platform.system() == "Linux" else "spawn"
    multiprocessing.set_start_method(method, force=True)
    return method


def _resolve_early_stop_expectation(
    early_stop: bool = False,
    slo_preset: str = _DEFAULT_SLO_PRESET,
    max_itl_ms: float | None = None,
    min_prefill_tok_s: float | None = None,
    **aliases: Any,
) -> LatencyPerformanceExpectation | None:
    """Construit l'attente SLO de la porte 023, ou ``None`` sans opt-in.

    Les deux seuils personnalisés vont ensemble ou pas du tout ; un preset
    inconnu est refusé en listant les noms valides. La porte n'est jamais
    construite ici pour un workload noté : l'appelant la désactive.
    """
    if "preset" in aliases:
        slo_preset = aliases.pop("preset")
    if "max_itl" in aliases:
        max_itl_ms = aliases.pop("max_itl")
    if "min_prefill" in aliases:
        min_prefill_tok_s = aliases.pop("min_prefill")
    if aliases:
        unknown = ", ".join(sorted(aliases))
        raise TypeError(f"arguments inconnus pour l'arrêt anticipé : {unknown}")

    has_itl = max_itl_ms is not None
    has_prefill = min_prefill_tok_s is not None
    if has_itl != has_prefill:
        raise ValueError("--max-itl-ms et --min-prefill-tok-s vont ensemble ou pas du tout")

    expectation = EXPECTATIONS_BY_NAME.get(str(slo_preset))
    if expectation is None:
        valid = ", ".join(sorted(EXPECTATIONS_BY_NAME))
        raise ValueError(f"preset SLO inconnu : {slo_preset!r} ; valeurs valides : {valid}")
    if not early_stop:
        return None
    if has_itl and has_prefill:
        assert max_itl_ms is not None and min_prefill_tok_s is not None
        if max_itl_ms <= 0 or min_prefill_tok_s <= 0:
            raise ValueError("les seuils d'arrêt anticipé doivent être strictement positifs")
        return LatencyPerformanceExpectation(
            name="custom",
            min_prefill_speed_tok_s=float(min_prefill_tok_s),
            max_itl_ms=float(max_itl_ms),
            description="Seuils personnalisés du CLI",
        )

    return expectation


def _work_plan_for(
    workloads: Mapping[str, Dataset],
    *,
    single_client: bool = False,
    default_rates: Iterable[int] | None = None,
) -> list[BenchWorkItem]:
    """Plan de travail cohérent avec l'exécution : un seul niveau noté."""
    plan = build_work_plan(workloads, default_rates)
    filtered: list[BenchWorkItem] = []
    for item in plan:
        dataset = workloads[item.dataset]
        if (dataset.graded or single_client) and item.rate != 1:
            continue
        filtered.append(item)
    present = {(item.dataset, item.rate) for item in filtered}
    for name, dataset in workloads.items():
        if (dataset.graded or single_client) and (name, 1) not in present:
            filtered.append(BenchWorkItem(dataset=name, rate=1))
    return filtered


def _guidellm_environment(multiprocessing_method: str) -> dict[str, str]:
    """Variables d'environnement du sous-processus GuideLLM."""
    return {
        "GUIDELLM__LOGGING__CONSOLE_LOG_LEVEL": "DEBUG",
        "GUIDELLM__LOGGING__DISABLED": "false",
        "GUIDELLM__LOGGING__CLEAR_LOGGERS": "false",
        "GUIDELLM__REPORT_GENERATION__SOURCE": _guidellm_report_source(),
        "GUIDELLM__MP_CONTEXT_TYPE": multiprocessing_method,
        "GUIDELLM__MAX_WORKER_PROCESSES": str(GUIDELLM_MAX_WORKER_PROCESSES),
        **WORKER_THREAD_CAP_ENV_VARIABLES,
        **WORKLOAD_OFFLINE_ENV_VARIABLES,
    }


def _dataset_shape_detail(dataset_name: str, dataset: Dataset, sha256: str) -> str:
    """Résumé humain de la forme construite, sans chemin local."""
    if dataset.dataset_config is not None:
        conversations = dataset.dataset_config.conversations
        turns = dataset.dataset_config.turns
    elif dataset.file_dataset is not None:
        conversations = dataset.file_dataset.conversations
        turns = dataset.file_dataset.turns
    else:  # pragma: no cover - Dataset interdit cette forme
        conversations = 1
        turns = 1
    digest = sha256[:12] if sha256 else "-"
    return f"{dataset_name}: {conversations} conversations, {turns} turns, sha256 {digest}"


def _prepare_run_folder(
    invocation: _BenchmarkInvocation,
    dataset_name: str,
    *,
    run_root: str | Path | None = None,
) -> Path:
    """Crée le dossier de run 025 sous la racine des résultats."""
    root = Path(run_root) if run_root is not None else RUNS_PATH
    folder = generate_experiment_results_folder_path(
        invocation.system_metadata.system_short_id,
        dataset_name,
        root=root,
    )
    return prepare_experiment_results_folder(
        invocation.target_deployment_filepath,
        BENCHMARK_CONFIG_PATH,
        folder,
        invocation.system_metadata,
        datasets_file=invocation.datasets_file,
        datasets_payload=invocation.datasets_payload,
        settings_payload=invocation.settings_payload,
        # A successful probe can also clear stale amendments from manual YAML.
        write_effective_metadata=(
            invocation.campaign_profile is not None
            or invocation.system_metadata.standard_body_probe_accepted is True
        ),
    )


def _build_dataset_file(
    invocation: _BenchmarkInvocation,
    dataset_name: str,
    dataset: Dataset,
    folder: Path,
) -> tuple[Path | None, str]:
    """Construit le JSONL d'un workload fichier (017) et renvoie son empreinte.

    Les workloads purement synthétiques (``dataset_config``) sont générés par
    GuideLLM via ``synthetic_text`` : inutile d'écrire un JSONL inutilisé sur
    disque ni de journaliser une empreinte qui ne correspondrait pas aux
    requêtes effectivement envoyées.
    """
    if dataset.file_dataset is None:
        return None, ""
    built = build_declared_file_dataset(
        dataset=dataset,
        dataset_name=dataset_name,
        destination=folder,
        settings=invocation.settings,
    )
    return built.path, built.sha256


def _supports_standard_body(metadata: SystemMetadata) -> bool:
    """Choisit le formateur natif après une sonde réussie.

    Sans sonde, des amendements explicites restent le signal historique d'un
    endpoint qui exige la variante compatible. Une sonde réussie prouve au
    contraire que le corps standard est accepté : le formateur natif conserve
    alors ``ignore_eos``, ``stop`` et ``stream_options`` demandés.
    """
    accepted = metadata.standard_body_probe_accepted
    if accepted is not None:
        return accepted
    return not metadata.request_body_amendments


def _load_configuration(
    invocation: _BenchmarkInvocation,
    dataset: Dataset,
    dataset_path: Path | None,
    folder: Path,
) -> Any:
    """Charge la configuration GuideLLM 0.8.1 du workload (019)."""
    configuration = load_guidellm_configuration_from_yml(
        BENCHMARK_CONFIG_PATH / GUIDELLM_SETTINGS_FILE_NAME,
        settings_payload=invocation.settings_payload,
        dataset=dataset,
        system_metadata=invocation.system_metadata,
        dataset_path=dataset_path,
        output_directory=folder,
    )
    attach_request_handlers(
        configuration,
        dataset,
        supports_standard_body=_supports_standard_body(invocation.system_metadata),
    )
    if dataset.graded:
        # Un run noté doit conserver toutes les requêtes : l'échantillonnage
        # de métriques ferait échouer la jointure question/réponse de 026.
        metrics = getattr(configuration.spec, "metrics", None)
        if metrics is not None:
            metrics.sample_size = None
    return configuration


def _run_dataset_benchmark(
    invocation: _BenchmarkInvocation,
    dataset_name: str,
    dataset: Dataset,
    progress: BenchRunProgress | None = None,
    *,
    multiprocessing_method: str | None = None,
    run_root: str | Path | None = None,
) -> Path:
    """Exécute un workload complet et renvoie le dossier de run persistable."""
    writer = progress if progress is not None else BenchRunProgress()
    writer.announce(BenchProgressStage.DATASET, f"{dataset_name}: construction du dataset")
    logger.info(f"{dataset_name}: construction du dataset")
    folder = _prepare_run_folder(invocation, dataset_name, run_root=run_root)
    dataset_path, sha256 = _build_dataset_file(invocation, dataset_name, dataset, folder)
    logger.info(_dataset_shape_detail(dataset_name, dataset, sha256))

    if dataset.graded:
        max_model_len = invocation.system_metadata.max_model_len
        if max_model_len is None:
            raise ValueError(f"max_model_len absent pour le workload noté {dataset_name}")
        if dataset_path is None:
            raise ValueError(
                f"workload noté {dataset_name} : fichier dataset absent pour le préflight"
            )
        preflight_eval_tokenizer(
            invocation.system_metadata.target,
            dataset_path,
            max_model_len,
            ca_bundle=invocation.settings.resolved_aws_ca_bundle(),
        )

    configuration = _load_configuration(invocation, dataset, dataset_path, folder)
    tokenizer_id = portable_guidellm_tokenizer(configuration)
    if tokenizer_id:
        logger.info(f"{dataset_name}: tokenizer GuideLLM : {tokenizer_id}")
    method = multiprocessing_method or _configure_multiprocessing_start_method()
    gate: EarlyStopGate | None = None
    if not dataset.graded and invocation.early_stop_expectation is not None:
        gate = EarlyStopGate(invocation.early_stop_expectation)

    force_c1 = dataset.graded or invocation.single_client
    run_benchmark_ladder(
        configuration,
        dataset,
        dataset_name,
        writer,
        _guidellm_environment(method),
        gate,
        [1] if force_c1 else None,
        folder,
        forced_rates=[1] if force_c1 else None,
        telemetry_endpoint=(
            TelemetryEndpoint(
                target=invocation.system_metadata.target,
                runtime_version=invocation.system_metadata.runtime_version,
                ssl_verify=invocation.settings.resolved_aws_ca_bundle() or True,
            )
            if invocation.server_telemetry
            and invocation.settings.postgres_metrics_layout == "v7"
            and not dataset.graded
            else None
        ),
    )

    benchmarks_path = folder / "benchmarks.json"
    if dataset.graded:
        writer.announce(BenchProgressStage.GRADING, f"{dataset_name}: notation des réponses")
        format_json_file(benchmarks_path, benchmarks_path)
        grade_eval_run(folder, dataset.request_format or "chat")
    else:
        format_json_file(benchmarks_path, benchmarks_path)

    writer.announce(BenchProgressStage.PERSISTING, f"{dataset_name}: persistance des résultats")
    if invocation.write_to_remote_storage:
        _persist_results(invocation, folder)
    return folder


def _persist_results(invocation: _BenchmarkInvocation, folder: str | Path) -> None:
    """Vérifie la base, écrit le run puis retire le dossier local après commit.

    Le préflight précède l'écriture ; un échec laisse le dossier intact et donc
    reprenable (contrat 025). Quand ``sweep_stop.json`` est présent, la
    retraite n'est confirmée qu'après son écriture dans la ligne d'expérience.
    """
    if not invocation.write_to_remote_storage:
        return
    assert_database_readable(invocation.settings)
    run_folder = Path(folder)
    has_sweep_stop = (run_folder / SWEEP_STOP_SIDECAR_FILENAME).is_file()
    if invocation.allow_metric_shrink:
        write_results_to_database(run_folder, invocation.settings, allow_metric_shrink=True)
    else:
        write_results_to_database(run_folder, invocation.settings)
    if has_sweep_stop:
        delete_experiment_results_folder(
            run_folder,
            committed=True,
            sweep_stop_persisted=True,
        )
    else:
        delete_experiment_results_folder(run_folder, committed=True)


app = typer.Typer(
    add_completion=False,
    no_args_is_help=True,
    rich_markup_mode=None,
    help="Exécute un banc GuideLLM et persiste ses résultats PostgreSQL.",
)


@app.command()
def main(
    write_to_remote_storage: Annotated[
        bool,
        typer.Option(
            "--write-to-remote-storage",
            help="Écrit les résultats dans PostgreSQL après le run.",
        ),
    ] = False,
    target_deployment_filepath: Annotated[
        Path | None,
        typer.Option(
            "--target-deployment-filepath",
            help=(
                "Manifeste k8s du SUT ; absent, lit le YAML manuel "
                "de config/system_metadata/manual."
            ),
        ),
    ] = None,
    datasets: Annotated[
        list[str] | None,
        typer.Option(
            "--datasets",
            help="Workloads à exécuter (défaut, 'all', ou noms répétés).",
        ),
    ] = None,
    datasets_file: Annotated[
        Path | None,
        typer.Option(
            "--datasets-file",
            help=(
                "Registre de workloads alternatif ; absent, lit config/datasets.yml. "
                "Sert aux fixtures locales, jamais à élargir le registre gelé."
            ),
        ),
    ] = None,
    campaign_profile: Annotated[
        str | None,
        typer.Option(
            "--campaign-profile",
            help=(
                "Identifiant de recette (ex. MI-023) appliqué au manifeste ; "
                "un profil en attente est refusé avant tout appel."
            ),
        ),
    ] = None,
    campaign_file: Annotated[
        Path | None,
        typer.Option(
            "--campaign-file",
            help=(
                "CSV de campagne alternatif ; absent, lit config/campaigns/mi355x.csv. "
                "Les fixtures locales utilisent config/campaigns/local-fixtures.csv."
            ),
        ),
    ] = None,
    campaign_snapshot_json: Annotated[
        str | None,
        typer.Option(
            "--campaign-snapshot",
            help=(
                "Empreinte JSON de la recette validée par la carte ; refuse "
                "un CSV modifié avant l'appel."
            ),
        ),
    ] = None,
    overwrite_served_model_name: Annotated[
        str | None,
        typer.Option(
            "--overwrite-served-model-name",
            help="Nom enregistré qui remplace le nom servi du manifeste.",
        ),
    ] = None,
    metadata_override: Annotated[
        list[str] | None,
        typer.Option(
            "--metadata-override",
            help="Correction field=value du manifeste (répétable).",
        ),
    ] = None,
    early_stop: Annotated[
        bool,
        typer.Option(
            "--early-stop",
            help="Active la porte d'arrêt précoce des sweeps de performance.",
        ),
    ] = False,
    slo_preset: Annotated[
        str,
        typer.Option(
            "--slo-preset",
            help="Preset SLO de la porte : classic, low_latency ou frontier.",
        ),
    ] = _DEFAULT_SLO_PRESET,
    max_itl_ms: Annotated[
        float | None,
        typer.Option(
            "--max-itl-ms",
            help="Seuil ITL personnalisé de la porte (avec --min-prefill-tok-s).",
        ),
    ] = None,
    min_prefill_tok_s: Annotated[
        float | None,
        typer.Option(
            "--min-prefill-tok-s",
            help="Seuil de préremplissage personnalisé de la porte.",
        ),
    ] = None,
    allow_metric_shrink: Annotated[
        bool,
        typer.Option(
            "--allow-metric-shrink",
            help=(
                "Autorise explicitement le remplacement d'une cellule existante par un "
                "sweep couvrant moins de paliers de concurrence."
            ),
        ),
    ] = False,
    server_telemetry: Annotated[
        bool,
        typer.Option(
            "--server-telemetry/--no-server-telemetry",
            help="Lit /metrics avant et après chaque palier de performance compatible.",
        ),
    ] = True,
    single_client: Annotated[
        bool,
        typer.Option(
            "--single-client",
            help="Mesure une seule requête simultanée, sans modifier la grille par défaut.",
        ),
    ] = False,
) -> None:
    """Point d'entrée : résout, exécute puis persiste chaque workload sélectionné."""
    reclaim_console_logging()
    settings = ProjectSettings()
    progress = BenchRunProgress()

    progress.announce(BenchProgressStage.PREPARING, "résolution de l'identité système")
    metadata = _resolve_system_metadata(
        target_deployment_filepath,
        overwrite_served_model_name,
        metadata_override,
    )
    validated_profile = _validate_campaign_snapshot(
        campaign_profile, campaign_file, campaign_snapshot_json, metadata.manifest_sha256
    )
    if metadata.observed_launch_sha256 and not campaign_profile:
        raise ValueError("un manifeste de campagne exige --campaign-profile")
    if campaign_profile:
        metadata = _apply_campaign_recipe(
            metadata, campaign_profile, campaign_file, profile=validated_profile
        )

    progress.announce(BenchProgressStage.PREPARING, "chargement des workloads")
    datasets_source = Path(datasets_file) if datasets_file is not None else DATASETS_SETTINGS_PATH
    try:
        datasets_payload = datasets_source.read_bytes()
    except FileNotFoundError as exc:
        raise FileNotFoundError(f"fichier de datasets introuvable : {datasets_source}") from exc
    workloads = _load_selected_workloads(
        datasets,
        datasets_file,
        registry_payload=datasets_payload,
    )
    _assert_graded_workloads_fit_context(workloads, metadata)
    settings_file = BENCHMARK_CONFIG_PATH / GUIDELLM_SETTINGS_FILE_NAME
    settings_payload = settings_file.read_bytes()
    default_rates = load_guidellm_rate_grid(settings_file, settings_payload=settings_payload)
    if validated_profile:
        check_campaign_workloads(validated_profile, workloads)
    if write_to_remote_storage:
        assert_database_readable(settings)
    if validated_profile:
        _verify_campaign_served_model(metadata)
    _probe_and_record_request_body_amendments(metadata)
    expectation = _resolve_early_stop_expectation(
        early_stop,
        slo_preset,
        max_itl_ms,
        min_prefill_tok_s,
    )

    single_client = single_client or bool(validated_profile and validated_profile.single_client)
    progress.remaining_work = _work_plan_for(
        workloads, single_client=single_client, default_rates=default_rates
    )
    progress.announce(BenchProgressStage.PREPARING, "planification des niveaux")

    invocation = _BenchmarkInvocation(
        settings=settings,
        system_metadata=metadata,
        write_to_remote_storage=write_to_remote_storage,
        early_stop_expectation=expectation,
        target_deployment_filepath=target_deployment_filepath,
        datasets_file=datasets_file,
        datasets_payload=datasets_payload,
        campaign_profile=campaign_profile,
        single_client=single_client,
        allow_metric_shrink=allow_metric_shrink,
        server_telemetry=server_telemetry,
        settings_payload=settings_payload,
    )
    method = _configure_multiprocessing_start_method()
    for dataset_name, dataset in workloads.items():
        _run_dataset_benchmark(
            invocation,
            dataset_name,
            dataset,
            progress,
            multiprocessing_method=method,
        )


if __name__ == "__main__":
    app()
