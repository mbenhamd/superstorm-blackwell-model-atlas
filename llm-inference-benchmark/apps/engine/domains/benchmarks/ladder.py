"""Échelle de concurrence exécutée niveau par niveau hors de GuideLLM.

Chaque niveau est une invocation GuideLLM indépendante, avec son propre profil
de flux, son budget de requêtes éventuel et son répertoire de sortie. Les
rapports de niveau sont ensuite fusionnés en un seul
:class:`~guidellm.benchmark.GenerativeBenchmarksReport`, de même forme qu'une
invocation unique, afin que le stockage et la lecture en base restent
inchangés.

Le bilan de goodput est indépendant de la porte d'arrêt précoce (étape 023).
Lorsque la porte est active, chaque niveau terminé est
enregistré, et deux échecs consécutifs arrêtent l'échelle ; les niveaux sautés
ne sont ni exécutés ni fusionnés.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Final, cast

from guidellm.benchmark import BenchmarkScenario, GenerativeBenchmarksReport
from guidellm.schemas.benchmark.profiles import ConcurrentProfileArgs
from guidellm.schemas.scheduler.constraints import (
    MaxDurationConstraintArgs,
    MaxRequestsConstraintArgs,
)
from pydantic import ValidationError

from apps.engine.constants import GOODPUT_SIDECAR_FILENAME
from apps.engine.domains.benchmarks import bench as _bench
from apps.engine.domains.benchmarks.early_stop import EarlyStopGate, _level_concurrency_of
from apps.engine.domains.benchmarks.progress import BenchRunProgress
from apps.engine.infra import endpoint_telemetry as telemetry
from apps.engine.infra.file_loader import (
    default_guidellm_settings_path,
    format_json_file,
    guidellm_output_directory,
    load_guidellm_rate_grid,
    pin_guidellm_tokenizer,
    set_guidellm_output_directory,
)
from apps.engine.infra.guidellm_goodput import collect_per_request_goodput
from apps.engine.models.bench_progress import BenchWorkItem
from apps.engine.models.benchmark_sustainability import sweep_is_saturated
from apps.engine.models.dataset import Dataset
from apps.engine.models.goodput import GoodputSidecar, LevelGoodput
from apps.engine.models.sweep_stop import (
    SWEEP_STOP_SIDECAR_FILENAME,
    SweepStopLevelAssessment,
    SweepStopRecord,
)

__all__ = [
    "DURATION_BOUND_SECONDS",
    "TelemetryEndpoint",
    "build_work_plan",
    "concurrency_levels_of",
    "run_benchmark_ladder",
]

#: Durée maximale d'un niveau sans budget de requêtes déclaré.
DURATION_BOUND_SECONDS: Final[float] = 360.0


@dataclass(frozen=True, slots=True)
class TelemetryEndpoint:
    """Read-only measurement of the same deployment served to GuideLLM."""

    target: str = field(repr=False)
    runtime_version: str
    ssl_verify: str | bool = field(default=True, repr=False)

    def scrape(self) -> telemetry.EngineTelemetrySnapshot | None:
        return telemetry.scrape_engine_telemetry(self.target, ssl_verify=self.ssl_verify)


def _matches_measured_level(report: Any, level: int) -> bool:
    # A missing or ambiguous strategy cannot be attributed to this concurrency.
    if len(getattr(report, "benchmarks", None) or ()) != 1:
        return False
    try:
        return _level_concurrency_of(report.benchmarks[0]) == level
    except ValueError:
        return False


def concurrency_levels_of(
    dataset: Dataset | None,
    default_rates: Iterable[int] | None = None,
) -> list[int]:
    """Renvoie les niveaux de concurrence d'un workload, dans l'ordre croissant.

    Les clés de ``requests_per_concurrency`` priment sur la grille partagée.
    Sans budget, la grille du dataset puis la grille passée sont prioritaires.
    À défaut,
    la grille du fichier GuideLLM du dépôt sert de repli.
    """
    budgets = _declared_budgets(dataset)
    if budgets:
        return sorted(budgets)

    overrides = getattr(dataset, "guidellm_overrides", None)
    levels = (
        overrides.get("concurrencies")
        if isinstance(overrides, Mapping)
        else getattr(overrides, "concurrencies", None)
    )
    if levels:
        return sorted(set(levels))
    if default_rates is None:
        default_rates = load_guidellm_rate_grid(default_guidellm_settings_path())
    return sorted({int(rate) for rate in default_rates})


def build_work_plan(
    workloads: Mapping[str, Dataset | None] | Iterable[tuple[str, Dataset | None]],
    default_rates: Iterable[int] | None = None,
) -> list[BenchWorkItem]:
    """Construit le plan ordonné des niveaux à exécuter.

    Les datasets suivent l'ordre du mapping fourni, jamais l'ordre
    alphabétique ; pour chaque dataset, les niveaux sont croissants.
    """
    items = workloads.items() if isinstance(workloads, Mapping) else workloads
    rates = list(default_rates) if default_rates is not None else None
    plan: list[BenchWorkItem] = []
    for name, dataset in items:
        for rate in concurrency_levels_of(dataset, rates):
            plan.append(BenchWorkItem(dataset=str(name), rate=int(rate)))
    return plan


def run_benchmark_ladder(
    configuration: BenchmarkScenario,
    dataset: Dataset | None = None,
    dataset_name: str = "",
    progress: BenchRunProgress | None = None,
    env_variables: Mapping[str, str] | None = None,
    early_stop_gate: EarlyStopGate | None = None,
    default_rates: Iterable[int] | None = None,
    output_directory: str | Path | None = None,
    *,
    forced_rates: Iterable[int] | None = None,
    telemetry_endpoint: TelemetryEndpoint | None = None,
) -> GenerativeBenchmarksReport:
    """Exécute une échelle de concurrence et renvoie le rapport fusionné.

    :param configuration: scénario GuideLLM de base, avec un profil concurrent.
    :param dataset: workload optionnel, porteur des budgets de requêtes.
    :param dataset_name: nom du dataset dans le plan de progression.
    :param progress: écrivain de progression 022, optionnel.
    :param env_variables: variables d'environnement passées à chaque niveau.
    :param early_stop_gate: porte 023, désactivée par défaut.
    :param default_rates: grille de repli quand aucun budget n'est déclaré.
    :param output_directory: racine de sortie ; par défaut le répertoire courant.
    :return: un rapport unique contenant les benchmarks des niveaux mesurés.
    """
    profile = getattr(getattr(configuration, "spec", None), "profile", None)
    if not isinstance(profile, ConcurrentProfileArgs):
        received = type(profile).__name__
        raise TypeError(
            f"run_benchmark_ladder exige un profil ConcurrentProfileArgs, reçu {received}"
        )

    pin_guidellm_tokenizer(configuration)

    if forced_rates is not None:
        # Un run noté impose son unique niveau, même si le dataset déclare
        # des budgets de requêtes par concurrence.
        levels = sorted({int(level) for level in forced_rates})
    else:
        if default_rates is None:
            default_rates = profile.streams
        levels = sorted({int(level) for level in concurrency_levels_of(dataset, default_rates)})
    budgets = _declared_budgets(dataset)
    previous_directory = guidellm_output_directory()
    base_directory = Path(output_directory) if output_directory is not None else previous_directory
    base_directory.mkdir(parents=True, exist_ok=True)
    server_path = base_directory / telemetry.SERVER_TELEMETRY_SIDECAR_FILENAME
    measurements: dict[str, telemetry.LevelServerTelemetry] = {}
    if telemetry_endpoint is not None and (
        (dataset is not None and dataset.graded)
        or telemetry.engine_family_of(telemetry_endpoint.runtime_version) == "unknown"
    ):
        telemetry_endpoint = None

    goodput_path = base_directory / GOODPUT_SIDECAR_FILENAME
    goodput: dict[str, LevelGoodput] = {}
    reports: list[Any] = []
    shipped_levels: list[int] = []
    skipped_levels: list[int] = []
    stopped = False
    gate_start = len(early_stop_gate.assessments) if early_stop_gate is not None else 0

    try:
        for index, level in enumerate(levels):
            level_configuration = configuration.model_copy(deep=True)
            level_profile = cast(ConcurrentProfileArgs, level_configuration.spec.profile)
            level_profile.streams = [int(level)]
            budget = budgets.get(int(level))
            _prepare_level(level_configuration, level_profile, dataset, budget)

            level_directory = _level_directory(base_directory, level)
            level_directory.mkdir(parents=True, exist_ok=True)
            set_guidellm_output_directory(level_directory)

            if progress is not None:
                progress.start_level(dataset_name, int(level))

            try:
                before = telemetry_endpoint.scrape() if telemetry_endpoint else None
                with collect_per_request_goodput() as collector:
                    report = _report_of(run_guidellm_benchmark(level_configuration, env_variables))
                if not _matches_measured_level(report, level):
                    raise ValueError(
                        f"Missing, ambiguous or mismatched GuideLLM report for C{level}"
                    )
                benchmark = report.benchmarks[0]
                _check_completion(benchmark, level, budget, dataset)
                reports.append(report)
                if telemetry_endpoint:
                    measurement = telemetry.compute_telemetry_delta(
                        before, telemetry_endpoint.scrape()
                    )
                    if measurement.model_dump(exclude_none=True):
                        measurements[str(level)] = measurement
                summary = collector.summarize(benchmark)
                if summary is not None:
                    goodput[str(int(level))] = summary
                shipped_levels.append(int(level))

                if early_stop_gate is not None:
                    early_stop_gate.record(report)
                    if gate_start == 0:
                        stop_now = early_stop_gate.should_stop()
                    else:
                        # Une porte réutilisée peut déjà contenir les niveaux
                        # d'une échelle précédente : seule cette invocation
                        # décide de son propre arrêt.
                        stop_now = sweep_is_saturated(early_stop_gate.assessments[gate_start:])
                    if stop_now:
                        stopped = True
                        skipped_levels = [int(rate) for rate in levels[index + 1 :]]
                        if progress is not None:
                            for rate in skipped_levels:
                                progress.skip_level(dataset_name, rate)
            except BaseException:
                # Le niveau n'a pas abouti : il ne doit ni rester « courant »
                # ni passer dans les travaux terminés, et reste rejouable.
                _restore_failed_level(progress, dataset_name, int(level))
                raise

            if progress is not None:
                progress.finish_current_level()
            if stopped:
                break

        merged = _merge_reports(configuration, reports)
        merged.save_file(base_directory)
        # Keep previous evidence intact until a replacement report exists.
        for stale in (base_directory / SWEEP_STOP_SIDECAR_FILENAME, server_path, goodput_path):
            stale.unlink(missing_ok=True)
        if measurements:
            sidecar = telemetry.ServerTelemetrySidecar(root=measurements)
            server_path.write_text(
                sidecar.model_dump_json(indent=2, exclude_none=True) + "\n", encoding="utf-8"
            )
        if goodput:
            goodput_path.write_text(
                GoodputSidecar(levels=goodput).model_dump_json(indent=2) + "\n", encoding="utf-8"
            )
        if early_stop_gate is not None:
            _write_sweep_stop(
                base_directory,
                early_stop_gate,
                stopped=stopped,
                stopped_after=shipped_levels[-1] if stopped else None,
                skipped_levels=skipped_levels,
                assessments=early_stop_gate.assessments[gate_start:],
            )
    finally:
        set_guidellm_output_directory(previous_directory)

    return merged


def _restore_failed_level(
    progress: BenchRunProgress | None,
    dataset_name: str,
    level: int,
) -> None:
    """Remet un niveau interrompu dans le plan sans le marquer terminé."""
    if progress is None:
        return
    current = getattr(progress, "current_work", None)
    remaining = getattr(progress, "remaining_work", None)
    if current is None:
        return
    progress.current_work = None
    if isinstance(remaining, list):
        remaining.insert(0, current)
    else:
        # Repli pour un writer minimal qui n'expose pas le plan mutable.
        progress.skip_level(dataset_name, level)


def run_guidellm_benchmark(
    configuration: BenchmarkScenario,
    env_variables: Mapping[str, str] | None = None,
) -> GenerativeBenchmarksReport:
    """Délègue à l'invocation unique de l'étape 021.

    Ce point d'entrée module sert aussi de couture aux tests de l'échelle :
    ils peuvent remplacer ``ladder.run_guidellm_benchmark`` sans lancer
    GuideLLM.
    """
    return _bench.run_guidellm_benchmark(configuration, env_variables=env_variables)


def _declared_budgets(dataset: Dataset | None) -> dict[int, int]:
    """Extrait ``requests_per_concurrency`` d'un dataset, même brut."""
    overrides = getattr(dataset, "guidellm_overrides", None)
    if overrides is None:
        return {}
    if isinstance(overrides, Mapping):
        declared = overrides.get("requests_per_concurrency")
    else:
        declared = getattr(overrides, "requests_per_concurrency", None)
    if not declared:
        return {}
    if not isinstance(declared, Mapping):
        return {}
    return {int(level): int(count) for level, count in declared.items()}


def _constraint_kind(constraint: Any) -> str:
    """Renvoie le type d'une contrainte, modèle GuideLLM ou mapping brut."""
    if isinstance(constraint, Mapping):
        kind = constraint.get("kind") or constraint.get("type_")
    else:
        kind = getattr(constraint, "kind", None) or getattr(constraint, "type_", None)
    return str(kind) if kind is not None else ""


def _prepare_level(
    configuration: BenchmarkScenario,
    profile: ConcurrentProfileArgs,
    dataset: Dataset | None,
    budget: int | None,
) -> None:
    spec = configuration.spec
    cast(Any, spec).constraints = _level_constraints(spec.constraints, budget)
    if dataset is not None and dataset.graded:
        cast(Any, spec.metrics).sample_size = None
    if dataset is not None and dataset.file_dataset and not dataset.graded:
        # A forced rate may have no budget even on a budgeted workload.
        spec.data_loader.samples = dataset.file_dataset.conversations if budget else 0
    if budget is not None:
        # GuideLLM otherwise reinterprets a count as seconds when both limits
        # are present. Respect explicitly configured modes.
        for phase in (profile.warmup, profile.cooldown):
            if phase.mode == "prefer_duration" and "mode" not in phase.model_fields_set:
                phase.mode = "requests"


def _check_completion(
    benchmark: Any, level: int, budget: int | None, dataset: Dataset | None
) -> None:
    """Distinguish a measured failure from a cancelled or exhausted run."""
    state = getattr(benchmark, "scheduler_state", None)
    reasons = getattr(state, "end_processing_constraints", None) or {}
    if budget is not None:
        # HTTP errors are measured failures and must remain visible to the SLO.
        # Cancelled in-flight requests do not satisfy the budget.
        ok = getattr(state, "successful_requests", None)
        errors = getattr(state, "errored_requests", None)
        if (
            type(ok) is not int
            or type(errors) is not int
            or min(ok, errors) < 0
            or ok + errors < budget
            or "max_requests" not in reasons
        ):
            raise ValueError(f"Incomplete request budget at C{level}: {budget} required")
    if dataset is None or dataset.file_dataset is None:
        # A finite synthetic source can finish its declared data. A cancelled
        # invocation or an error guard alone is never evidence of completion.
        if budget is None and not ({"max_duration", "requests_exhausted"} & set(reasons)):
            raise ValueError(f"Missing completed stop condition at C{level}")
        return
    if dataset.graded:
        if "max_duration" in reasons:
            raise ValueError(f"Graded file reached time limit at C{level}")
    elif budget is None and "max_duration" not in reasons:
        raise ValueError(f"Timed file did not reach its duration limit at C{level}")


def _level_constraints(constraints: Iterable[Any], budget: int | None) -> list[Any]:
    """Réécrit les contraintes pour un niveau de l'échelle.

    Le premier seuil atteint arrête le niveau. Conserver la borne temporelle
    du scénario, même avec un budget, ou utiliser la durée de repli.
    """
    kept = [
        constraint for constraint in constraints if _constraint_kind(constraint) != "max_requests"
    ]
    if budget is not None:
        kept.append(MaxRequestsConstraintArgs(count=int(budget)))
    if not any(_constraint_kind(constraint) == "max_duration" for constraint in kept):
        kept.append(MaxDurationConstraintArgs(seconds=DURATION_BOUND_SECONDS))
    return kept


def _level_directory(base_directory: Path, level: int) -> Path:
    """Répertoire de sortie d'un niveau, nommé comme le contrat l'exige."""
    return base_directory / f"concurrency-{int(level):g}"


def _report_of(value: Any) -> Any:
    """Accepte un rapport ou le couple ``(rapport, sorties)`` de GuideLLM."""
    if isinstance(value, tuple) and value and not isinstance(value[0], (str, bytes)):
        return value[0]
    return value


def _merge_reports(
    configuration: BenchmarkScenario,
    reports: Iterable[Any],
) -> GenerativeBenchmarksReport:
    """Fusionne les rapports de niveau en un rapport de forme unique."""
    benchmarks: list[Any] = []
    conclusions: list[Any] = []
    metadata: Any = None

    for report in reports:
        if report is None:
            continue
        if metadata is None:
            metadata = getattr(report, "metadata", None)
        benchmarks.extend(getattr(report, "benchmarks", None) or ())
        conclusions.extend(getattr(report, "conclusions", None) or ())

    try:
        if metadata is None:
            return GenerativeBenchmarksReport(
                config=configuration,
                benchmarks=benchmarks,
                conclusions=conclusions,
            )
        return GenerativeBenchmarksReport(
            metadata=metadata,
            config=configuration,
            benchmarks=benchmarks,
            conclusions=conclusions,
        )
    except (TypeError, ValueError, ValidationError):
        if metadata is None:
            try:
                metadata = GenerativeBenchmarksReport(config=configuration).metadata
            except (TypeError, ValueError, ValidationError):
                metadata = None
        return GenerativeBenchmarksReport.model_construct(
            metadata=metadata,
            config=configuration,
            benchmarks=benchmarks,
            conclusions=conclusions,
        )


def _write_sweep_stop(
    base_directory: Path,
    gate: EarlyStopGate,
    *,
    stopped: bool,
    stopped_after: int | None,
    skipped_levels: list[int],
    assessments: Iterable[Any] | None = None,
) -> Path:
    """Écrit le sidecar d'arrêt à côté du ``benchmarks.json`` fusionné."""
    if assessments is None:
        assessments = getattr(gate, "assessments", None) or ()
    levels = [
        SweepStopLevelAssessment(
            concurrency=int(assessment.concurrency),
            passed=bool(getattr(assessment, "passed", False)),
            ttft_p95_ms=getattr(assessment, "ttft_p95_ms", None),
            itl_p95_ms=getattr(assessment, "itl_p95_ms", None),
            prefill_tokens_per_second=getattr(assessment, "prefill_tokens_per_second", None),
        )
        for assessment in assessments
    ]

    expectation = getattr(gate, "expectation", None)
    expectation_name = getattr(expectation, "name", None) if expectation is not None else None
    if not expectation_name:
        expectation_name = str(expectation) if expectation is not None else ""
    max_itl_ms = getattr(expectation, "max_itl_ms", None) if expectation is not None else None
    min_prefill_speed_tok_s = (
        getattr(expectation, "min_prefill_speed_tok_s", None) if expectation is not None else None
    )

    reason = ""
    if stopped:
        skipped = ", ".join(str(level) for level in skipped_levels) or "aucun"
        reason = (
            "deux niveaux consécutifs sous le SLO ; "
            f"arrêt après la concurrence {stopped_after} ; "
            f"niveaux sautés : {skipped}"
        )

    record = SweepStopRecord(
        stopped=stopped,
        reason=reason,
        expectation=str(expectation_name),
        max_itl_ms=max_itl_ms,
        min_prefill_speed_tok_s=min_prefill_speed_tok_s,
        stopped_after=stopped_after,
        skipped_levels=list(skipped_levels),
        levels=levels,
    )
    payload = record.model_dump(mode="json")

    destination = base_directory / SWEEP_STOP_SIDECAR_FILENAME
    format_json_file(payload, destination)
    return destination
