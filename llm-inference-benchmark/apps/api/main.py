"""Application FastAPI de la console de banc.

La fabrique ``create_app`` ne touche ni PostgreSQL ni le système de fichiers
au moment de l'import : elle monte les routes de lecture sur le catalogue 035
et laisse chaque requête décider de la dégradation. Sans DSN, la console
reste servie mais le kanban est vide et ``/api/snapshot`` répond 503 tant
qu'aucun document n'a été construit par la sonde 039.

Les mutations de cartes et le cycle de vie du planificateur sont ajoutés par
l'étape 041 dans ce même module.
"""

from __future__ import annotations

import json
import logging
import re
from collections.abc import Iterable, Mapping
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Any

import psycopg
from fastapi import Body, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, Response

from apps.engine.constants import DATASETS_SETTINGS_PATH, PROJECT_ROOT
from apps.engine.domains.benchmarks.dataset import load_datasets_from_yml
from apps.engine.domains.campaigns.packing import campaign_plan
from apps.engine.domains.campaigns.profiles import (
    DEFAULT_CAMPAIGN_FILE,
    FIXTURE_CAMPAIGN_FILE,
    campaign_summary,
    load_campaign_profiles,
)
from apps.engine.domains.dashboard.catalog import get_benchmark_catalog
from apps.engine.domains.dashboard.compare_benchmarks import (
    ComparisonSeriesQuery,
    build_compare_page_data,
    build_comparison_series_response,
)
from apps.engine.domains.dashboard.dataset_champions import (
    build_dataset_champions_page_data,
)
from apps.engine.domains.dashboard.datasets import get_dataset_cards
from apps.engine.domains.dashboard.deployment_config import (
    DeploymentConfigQuery,
    build_deployment_config,
)
from apps.engine.domains.dashboard.intelligence_vs_throughput import build_intelligence_view
from apps.engine.domains.dashboard.models import (
    build_model_card_detail,
    build_models_page,
    get_model_cards,
)
from apps.engine.domains.dashboard.new_benchmark import (
    BenchCardFlagsRequest,
    CreateBenchCardRequest,
    MoveBenchCardRequest,
    build_bench_card_payload,
    build_new_benchmark_page_data,
)
from apps.engine.domains.dashboard.snapshot import SnapshotService
from apps.engine.domains.dashboard.sustainable_throughput import (
    SustainableAssessmentRequest,
    build_sustainable_assessment,
    build_sustainable_throughput_page_data,
)
from apps.engine.domains.exceptions import CardRuleViolation
from apps.engine.domains.scheduling.board import (
    BoardError,
    CardNotFoundError,
    cancel_card,
    configured_datasets_file,
    create_card,
    default_workload_names,
    delete_card,
    garage_card,
    load_card,
    load_cards,
    place_card,
    requeue_card,
    set_blocked,
    unplace_card,
)
from apps.engine.domains.scheduling.dropzone import DropzoneError, inspect_manifest
from apps.engine.domains.scheduling.tick import BenchScheduler
from apps.engine.infra.postgres import UnsupportedMetricsSchema
from apps.engine.models.benchmark_catalog import BenchmarkCatalog
from apps.engine.settings import ProjectSettings

__all__ = ["PUBLIC_DIR", "create_app"]

logger = logging.getLogger(__name__)

#: Répertoire du bundle SPA construit par 050. Absent au point 040 : la
#: fabrique répond alors 503 sur la racine, sans jamais fabriquer de HTML.
PUBLIC_DIR = PROJECT_ROOT / "apps" / "web" / "public"

_META_TAG = re.compile(r"<meta\b[^>]*>", re.IGNORECASE)
_META_CONTENT = re.compile(r"(\bcontent\s*=\s*)([\"'])(.*?)\2", re.IGNORECASE | re.DOTALL)
_META_NAME = re.compile(r"\bname\s*=\s*([\"'])(.*?)\1", re.IGNORECASE | re.DOTALL)


@asynccontextmanager
async def _lifespan(app: FastAPI) -> Any:
    """Démarre la sentinelle de snapshot et le planificateur si un DSN existe.

    Sans DSN, la console reste consultable mais aucun fil de planification ne
    démarre : le kanban local est volontairement inerte. Le démarrage d'une
    application contre un schéma PostgreSQL EST le démarrage du planificateur
    de ce schéma (034).
    """
    settings = getattr(app.state, "settings", None)
    service = getattr(app.state, "snapshot_service", None)
    _call_safely(getattr(service, "start", None), "démarrage de la sentinelle de snapshot")

    scheduler: Any = None
    if _dsn_text(settings):
        try:
            scheduler = BenchScheduler(settings)
            scheduler.start()
        except Exception:  # noqa: BLE001 - la console doit rester servie
            logger.warning("planificateur de banc non démarré", exc_info=True)
            scheduler = None
    app.state.scheduler = scheduler
    try:
        yield
    finally:
        _call_safely(getattr(scheduler, "stop", None), "arrêt du planificateur de banc")
        _call_safely(getattr(service, "stop", None), "arrêt de la sentinelle de snapshot")
        app.state.scheduler = None


def create_app(settings: ProjectSettings | Any | None = None) -> FastAPI:
    """Construit l'application ; aucun accès base n'a lieu à la construction."""
    resolved = settings if settings is not None else ProjectSettings()
    app = FastAPI(
        title="LLM inference benchmark console",
        description="Console de consultation des mesures du banc d'inférence.",
        version="0.1.0",
        lifespan=_lifespan,
    )
    app.state.settings = resolved
    app.state.snapshot_service = SnapshotService(resolved)
    app.state.scheduler = None

    _register_read_routes(app)
    _register_mutation_routes(app)
    _register_spa_routes(app)
    return app


def _register_read_routes(app: FastAPI) -> None:
    @app.get("/api/meta")
    def api_meta(request: Request) -> dict[str, Any]:
        service = _snapshot_service(request)
        summary = _state_summary(service)
        ready = bool(summary.get("snapshot_ready", False))
        catalog = _catalog(request)
        payload = {
            "bench_mode": "api" if ready else "static",
            "bench_board": True,
            "benchMode": "api" if ready else "static",
            "benchBoard": True,
            "snapshot_ready": ready,
            "snapshot": summary,
            "catalog_size": len(getattr(catalog, "experiments", ()) or ()),
        }
        return payload

    @app.get("/api/snapshot")
    def api_snapshot(request: Request) -> Response:
        service = _snapshot_service(request)
        document = _request_document(service)
        if document is None:
            return JSONResponse(
                status_code=503,
                content={"detail": "Snapshot unavailable"},
                headers={"Cache-Control": "no-store", "Retry-After": "2"},
            )
        headers = {"Cache-Control": "no-store"}
        # La fraîcheur n'est annoncée que si le service l'établit : un résumé
        # absent ou en échec ne prouve pas qu'un document est à jour.
        stale = _state_summary(service).get("stale")
        if isinstance(stale, bool):
            headers["X-Snapshot-Stale"] = "true" if stale else "false"
        return Response(content=document, media_type="application/json", headers=headers)

    @app.get("/api/datasets")
    def api_datasets(request: Request) -> list[Any]:
        cards = _dataset_cards(request)
        return [_dataset_payload(card) for card in cards]

    @app.get("/api/sustainable-page")
    def api_sustainable_page(
        request: Request,
        slo_preset: str | None = None,
        performance_mode: str | None = None,
    ) -> dict[str, Any]:
        catalog = _catalog(request)
        preset = slo_preset or performance_mode or "classic"
        page = build_sustainable_throughput_page_data(catalog, slo_preset=preset)
        return page.model_dump(mode="json")

    @app.post("/api/deployment-config")
    def api_deployment_config(
        request: Request, body: Annotated[Any | None, Body()] = None
    ) -> dict[str, Any]:
        catalog = _catalog(request)
        query = _deployment_query(body)
        response = build_deployment_config(query, catalog=catalog)
        return response.model_dump(mode="json")

    @app.post("/api/sustainable-assessment")
    def api_sustainable_assessment(
        request: Request, body: Annotated[Any | None, Body()] = None
    ) -> dict[str, Any]:
        catalog = _catalog(request)
        assessment_request = _assessment_request(body)
        response = build_sustainable_assessment(catalog, assessment_request)
        return response.model_dump(mode="json")

    @app.get("/api/compare-page")
    def api_compare_page(request: Request) -> dict[str, Any]:
        return build_compare_page_data(_catalog(request)).model_dump(mode="json")

    @app.post("/api/comparison-series")
    def api_comparison_series(
        request: Request,
        body: Annotated[Any | None, Body()] = None,
        deployment_keys: list[str] | None = None,
        dataset: str | None = None,
        slo_preset: str | None = None,
        performance_mode: str | None = None,
        max_itl_ms: float | None = None,
        min_prefill_speed_tok_s: float | None = None,
    ) -> dict[str, Any]:
        catalog = _catalog(request)
        query = _series_query(body)
        response = build_comparison_series_response(
            catalog,
            query,
            deployment_keys=deployment_keys,
            dataset=dataset,
            slo_preset=slo_preset or performance_mode,
            max_itl_ms=max_itl_ms,
            min_prefill_speed_tok_s=min_prefill_speed_tok_s,
        )
        return response.model_dump(mode="json")

    @app.get("/api/comparison-series", include_in_schema=False)
    def api_comparison_series_get(
        request: Request,
        deployment_keys: list[str] | None = None,
        dataset: str | None = None,
        slo_preset: str | None = None,
        performance_mode: str | None = None,
        max_itl_ms: float | None = None,
        min_prefill_speed_tok_s: float | None = None,
    ) -> dict[str, Any]:
        return api_comparison_series(
            request,
            None,
            request.query_params.getlist("deployment_keys") or deployment_keys,
            dataset,
            slo_preset,
            performance_mode,
            max_itl_ms,
            min_prefill_speed_tok_s,
        )

    @app.get("/api/intelligence-page")
    def api_intelligence_page(
        request: Request,
        dataset: str | None = None,
        slo_preset: str | None = None,
        performance_mode: str | None = None,
    ) -> dict[str, Any]:
        page = build_intelligence_view(
            _catalog(request),
            dataset=dataset,
            slo_preset=slo_preset or performance_mode,
        )
        return page.model_dump(mode="json")

    @app.get("/api/dataset-champions")
    def api_dataset_champions(
        request: Request,
        datasets: list[str] | None = None,
        slo_preset: str | None = None,
        performance_mode: str | None = None,
    ) -> dict[str, Any]:
        selected = _split_values(datasets)
        page = build_dataset_champions_page_data(
            _catalog(request),
            datasets=selected,
            slo_preset=slo_preset or performance_mode,
        )
        return page.model_dump(mode="json")

    @app.get("/api/models")
    def api_models(
        request: Request,
        slo_preset: str | None = None,
        performance_mode: str | None = None,
    ) -> dict[str, Any]:
        cards = _model_cards(request)
        page = build_models_page(
            cards,
            _catalog(request),
            slo_preset=slo_preset or performance_mode,
        )
        return page.model_dump(mode="json")

    @app.get("/api/model-card/{key}")
    def api_model_card(
        request: Request,
        key: str,
        slo_preset: str | None = None,
        performance_mode: str | None = None,
    ) -> dict[str, Any]:
        detail = build_model_card_detail(
            key,
            _model_cards(request),
            _catalog(request),
            slo_preset=slo_preset or performance_mode,
        )
        if detail is None:
            raise HTTPException(status_code=404, detail="Model card not found")
        return detail.model_dump(mode="json")

    @app.get("/api/new-benchmark-page")
    def api_new_benchmark_page(request: Request) -> dict[str, Any]:
        settings = _settings(request)
        cards = _board_cards(settings)
        available = _dataset_cards(request)
        names = [_dataset_name(card) for card in available]
        defaults = _default_datasets(settings, names)
        page = build_new_benchmark_page_data(cards, available, defaults)
        return page.model_dump(mode="json")

    @app.get("/api/campaign-plan")
    def api_campaign_plan(
        request: Request,
        dataset: str = "unique-prompts-smoke",
        gpus: int = 8,
        isolated: bool = False,
        fill_with: str | None = None,
    ) -> dict[str, Any]:
        """Simule la grille de la campagne sans placer de carte ni lancer de service."""
        registry = configured_datasets_file(_settings(request)) or DATASETS_SETTINGS_PATH
        try:
            return campaign_plan(
                load_campaign_profiles(DEFAULT_CAMPAIGN_FILE),
                load_datasets_from_yml(registry),
                dataset,
                gpus=gpus,
                isolated=isolated,
                fill_with=fill_with,
                only=request.query_params.getlist("only") or None,
                done=request.query_params.getlist("done"),
            )
        except OSError as error:
            raise HTTPException(
                status_code=503, detail="Registre de campagne indisponible"
            ) from error
        except ValueError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error

    @app.get("/api/campaign-profiles")
    def api_campaign_profiles(request: Request, fixtures: bool = False) -> dict[str, Any]:
        """Profils de campagne, y compris les lignes en attente et leur motif."""
        source = FIXTURE_CAMPAIGN_FILE if fixtures else DEFAULT_CAMPAIGN_FILE
        try:
            profiles = load_campaign_profiles(source)
            registry = configured_datasets_file(_settings(request)) or DATASETS_SETTINGS_PATH
            workloads = load_datasets_from_yml(registry)
        except OSError as error:
            raise HTTPException(
                status_code=503, detail="Registre de datasets indisponible"
            ) from error
        except ValueError as error:
            raise HTTPException(status_code=400, detail=str(error)) from error
        return {
            "source": source.name,
            "summary": campaign_summary(profiles),
            "datasets": list(workloads),
            "profiles": [profile.as_dict(workloads) for profile in profiles],
        }

    @app.get("/api/bench-manifest-inspect")
    def api_bench_manifest_inspect(
        request: Request,
        manifest_path: str | None = None,
        path: str | None = None,
        manifest: str | None = None,
        metadata_overrides: str | None = None,
    ) -> dict[str, Any]:
        selected = manifest_path or path or manifest
        if not selected:
            raise HTTPException(status_code=422, detail="manifest_path is required")
        overrides = _parse_overrides(metadata_overrides)
        try:
            inspection = inspect_manifest(
                selected,
                _settings(request),
                metadata_overrides=overrides,
            )
        except (DropzoneError, ValueError, OSError) as error:
            raise HTTPException(status_code=400, detail=str(error)) from error
        return inspection.model_dump(mode="json")


def _register_mutation_routes(app: FastAPI) -> None:
    """Routes d'écriture du kanban : toutes renvoient la page rafraîchie."""

    @app.get("/api/bench-cards")
    def api_bench_cards(request: Request, board: str | None = None) -> list[dict[str, Any]]:
        cards = _board_cards(_settings(request))
        selected = str(board).strip().lower() if board else ""
        if selected:
            cards = [card for card in cards if _card_board(card) == selected]
        return [_card_payload(card) for card in cards]

    @app.get("/api/bench-cards/{id}")
    def api_bench_card(request: Request, id: str) -> dict[str, Any]:
        card = _load_card_or_404(_settings(request), id)
        return _card_payload(card)

    @app.post("/api/bench-cards", status_code=201)
    def api_create_bench_card(request: Request, body: CreateBenchCardRequest) -> dict[str, Any]:
        settings = _settings(request)
        try:
            created = create_card(
                settings,
                body.manifest_path,
                body.datasets,
                board=body.board,
                metadata_overrides=body.metadata_overrides,
                early_stop_settings=body.early_stop_settings,
                garage_after_bench=body.garage_after_bench,
                campaign_profile=body.campaign_profile,
                campaign_source=body.campaign_source,
            )
        except psycopg.errors.UniqueViolation as error:
            raise HTTPException(status_code=409, detail=_conflict_detail(error)) from error
        except CardNotFoundError as error:
            raise HTTPException(status_code=404, detail=str(error)) from error
        except CardRuleViolation as error:
            raise HTTPException(status_code=400, detail=str(error)) from error
        except BoardError as error:
            status = 409 if _looks_like_conflict(error) else 400
            raise HTTPException(status_code=status, detail=str(error)) from error
        except (DropzoneError, OSError, ValueError) as error:
            raise HTTPException(status_code=400, detail=str(error)) from error
        except Exception as error:  # noqa: BLE001 - l'API ne fuit pas de trace
            logger.warning("création de carte impossible", exc_info=True)
            raise HTTPException(status_code=500, detail="Card creation failed") from error
        page = _new_benchmark_page(request)
        page["created_card_id"] = str(created.id)
        return page

    @app.post("/api/bench-cards/{id}/move")
    def api_move_bench_card(
        request: Request,
        id: str,
        body: MoveBenchCardRequest,
    ) -> dict[str, Any]:
        settings = _settings(request)
        try:
            if body.grid_row is None or body.grid_col is None:
                unplace_card(settings, id)
            else:
                place_card(settings, id, body.grid_row, body.grid_col)
        except CardNotFoundError as error:
            raise HTTPException(status_code=404, detail=str(error)) from error
        except (CardRuleViolation, BoardError) as error:
            raise HTTPException(status_code=409, detail=str(error)) from error
        except (DropzoneError, OSError, ValueError) as error:
            raise HTTPException(status_code=400, detail=str(error)) from error
        except Exception as error:  # noqa: BLE001
            logger.warning("déplacement de carte impossible", exc_info=True)
            raise HTTPException(status_code=500, detail="Card move failed") from error
        return _new_benchmark_page(request)

    @app.post("/api/bench-cards/{id}/flags")
    def api_bench_card_flags(
        request: Request,
        id: str,
        body: BenchCardFlagsRequest,
    ) -> dict[str, Any]:
        settings = _settings(request)
        provided = body.model_fields_set
        try:
            if "blocked" in provided:
                if body.blocked and _card_is_running(request, id):
                    raise HTTPException(
                        status_code=409,
                        detail="une carte en cours ne peut pas être bloquée",
                    )
                set_blocked(settings, id, body.blocked)
            if "cancel_requested" in provided and body.cancel_requested:
                cancel_card(settings, id)
            if body.garage_after_bench is not None:
                garage_card(
                    settings,
                    id,
                    garage_after_bench=bool(body.garage_after_bench),
                )
        except HTTPException:
            raise
        except CardNotFoundError as error:
            raise HTTPException(status_code=404, detail=str(error)) from error
        except (CardRuleViolation, BoardError) as error:
            raise HTTPException(status_code=409, detail=str(error)) from error
        except (DropzoneError, OSError, ValueError) as error:
            raise HTTPException(status_code=400, detail=str(error)) from error
        except Exception as error:  # noqa: BLE001
            logger.warning("mise à jour des drapeaux impossible", exc_info=True)
            raise HTTPException(status_code=500, detail="Card flags failed") from error
        return _new_benchmark_page(request)

    @app.post("/api/bench-cards/{id}/cancel")
    def api_cancel_bench_card(request: Request, id: str) -> dict[str, Any]:
        settings = _settings(request)
        try:
            cancel_card(settings, id)
        except CardNotFoundError as error:
            raise HTTPException(status_code=404, detail=str(error)) from error
        except (CardRuleViolation, BoardError) as error:
            raise HTTPException(status_code=409, detail=str(error)) from error
        except (DropzoneError, OSError, ValueError) as error:
            raise HTTPException(status_code=400, detail=str(error)) from error
        except Exception as error:  # noqa: BLE001
            logger.warning("annulation de carte impossible", exc_info=True)
            raise HTTPException(status_code=500, detail="Card cancel failed") from error
        return _new_benchmark_page(request)

    @app.post("/api/bench-cards/{id}/requeue")
    def api_requeue_bench_card(request: Request, id: str) -> dict[str, Any]:
        settings = _settings(request)
        if _card_is_running(request, id):
            raise HTTPException(
                status_code=409,
                detail="une carte en cours ne peut pas être remise en attente",
            )
        try:
            requeue_card(settings, id)
        except CardNotFoundError as error:
            raise HTTPException(status_code=404, detail=str(error)) from error
        except (CardRuleViolation, BoardError) as error:
            raise HTTPException(status_code=409, detail=str(error)) from error
        except (DropzoneError, OSError, ValueError) as error:
            raise HTTPException(status_code=400, detail=str(error)) from error
        except Exception as error:  # noqa: BLE001
            logger.warning("reprise de carte impossible", exc_info=True)
            raise HTTPException(status_code=500, detail="Card requeue failed") from error
        return _new_benchmark_page(request)

    @app.post("/api/bench-cards/{id}/garage")
    def api_garage_bench_card(request: Request, id: str) -> dict[str, Any]:
        settings = _settings(request)
        if _card_is_running(request, id):
            raise HTTPException(
                status_code=409,
                detail="une carte en cours ne peut pas être rangée",
            )
        try:
            garage_card(settings, id, garage_after_bench=False)
        except CardNotFoundError as error:
            raise HTTPException(status_code=404, detail=str(error)) from error
        except (CardRuleViolation, BoardError) as error:
            raise HTTPException(status_code=409, detail=str(error)) from error
        except (DropzoneError, OSError, ValueError) as error:
            raise HTTPException(status_code=400, detail=str(error)) from error
        except Exception as error:  # noqa: BLE001
            logger.warning("rangement de carte impossible", exc_info=True)
            raise HTTPException(status_code=500, detail="Card garage failed") from error
        return _new_benchmark_page(request)

    @app.delete("/api/bench-cards/{id}")
    def api_delete_bench_card(request: Request, id: str) -> dict[str, Any]:
        settings = _settings(request)
        if _card_is_running(request, id):
            raise HTTPException(
                status_code=409,
                detail="une carte en cours ne peut pas être supprimée",
            )
        try:
            deleted = delete_card(settings, id)
        except CardNotFoundError as error:
            raise HTTPException(status_code=404, detail=str(error)) from error
        except (CardRuleViolation, BoardError) as error:
            raise HTTPException(status_code=409, detail=str(error)) from error
        except (DropzoneError, OSError, ValueError) as error:
            raise HTTPException(status_code=400, detail=str(error)) from error
        except Exception as error:  # noqa: BLE001
            logger.warning("suppression de carte impossible", exc_info=True)
            raise HTTPException(status_code=500, detail="Card delete failed") from error
        if deleted is False:
            raise HTTPException(status_code=404, detail="carte absente")
        return _new_benchmark_page(request)


def _new_benchmark_page(request: Request) -> dict[str, Any]:
    """Page du formulaire kanban rafraîchie après une mutation."""
    settings = _settings(request)
    cards = _board_cards(settings)
    available = _dataset_cards(request)
    names = [_dataset_name(card) for card in available]
    defaults = _default_datasets(settings, names)
    page = build_new_benchmark_page_data(cards, available, defaults)
    return page.model_dump(mode="json")


def _card_payload(card: Any) -> dict[str, Any]:
    return build_bench_card_payload(card).model_dump(mode="json")


def _dataset_payload(card: Any) -> Any:
    dump = getattr(card, "model_dump", None)
    if callable(dump):
        return dump(mode="json")
    return card


def _dataset_name(card: Any) -> str:
    if isinstance(card, str):
        return card
    if isinstance(card, Mapping):
        return str(card.get("name", ""))
    return str(getattr(card, "name", ""))


def _card_board(card: Any) -> str:
    value = getattr(card, "board", "")
    return str(getattr(value, "value", value)).strip().lower()


def _load_card_or_404(settings: Any, card_id: str) -> Any:
    try:
        return load_card(settings, card_id)
    except CardNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except (DropzoneError, OSError, ValueError) as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except Exception as error:  # noqa: BLE001
        logger.warning("carte de banc indisponible", exc_info=True)
        raise HTTPException(status_code=503, detail="Board unavailable") from error


def _card_is_running(request: Request, card_id: Any) -> bool:
    scheduler = getattr(request.app.state, "scheduler", None)
    if scheduler is None:
        return False
    try:
        running = scheduler.running_card_ids
        if callable(running):
            running = running()
        wanted = str(card_id)
        return any(str(identifier) == wanted for identifier in running or ())
    except Exception:  # noqa: BLE001
        return False


def _looks_like_conflict(error: BaseException) -> bool:
    text = str(error).lower()
    return any(
        token in text
        for token in (
            "existe déjà",
            "déjà planifié",
            "déjà présent",
            "already exists",
            "duplicate",
            "unique",
            "bloqu",
            "conflit",
            "conflict",
            "en cours",
        )
    )


def _conflict_detail(error: BaseException) -> str:
    return str(error) or "carte déjà présente"


def _call_safely(callback: Any, label: str) -> None:
    if not callable(callback):
        return
    try:
        callback()
    except Exception:  # noqa: BLE001 - l'arrêt ne doit jamais masquer l'erreur
        logger.warning("%s impossible", label, exc_info=True)


def _dsn_text(settings: Any) -> str:
    if settings is None:
        return ""
    value = (
        settings.get("postgres_dsn", "")
        if isinstance(settings, Mapping)
        else getattr(settings, "postgres_dsn", "")
    )
    secret = getattr(value, "get_secret_value", None)
    if callable(secret):
        try:
            value = secret()
        except Exception:  # noqa: BLE001
            return ""
    return str(value or "").strip()


def _register_spa_routes(app: FastAPI) -> None:
    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str, request: Request) -> Response:
        if full_path == "api" or full_path.startswith("api/"):
            return JSONResponse(status_code=404, content={"detail": "Not Found"})
        if full_path and full_path != "index.html":
            candidate = _public_file(full_path)
            if candidate is not None:
                return FileResponse(candidate)
            if full_path.startswith("assets/"):
                return PlainTextResponse("Asset not found", status_code=404)
        return _spa_index_response(snapshot_ready=_snapshot_ready(_snapshot_service(request)))


def _spa_index_response(*, snapshot_ready: bool = False) -> Response:
    """Sert ``index.html`` en appliquant les bascules de mode de la console."""
    index = PUBLIC_DIR / "index.html"
    if not all(
        (PUBLIC_DIR / name).is_file()
        for name in ("index.html", "assets/app.js", "assets/styles.css")
    ):
        return PlainTextResponse("Console build not found", status_code=503)
    html = index.read_text(encoding="utf-8", errors="replace")
    if snapshot_ready:
        html = _flip_meta(html, "bench-mode", "api")
    html = _flip_meta(html, "bench-board", "on")
    return HTMLResponse(html)


def _public_file(path: str) -> Path | None:
    if not path:
        return None
    root = PUBLIC_DIR.resolve()
    candidate = (PUBLIC_DIR / path).resolve()
    if not candidate.is_relative_to(root):
        return None
    if candidate.is_file():
        return candidate
    return None


def _flip_meta(html: str, name: str, value: str) -> str:
    """Remplace la valeur d'une balise meta, ou l'insère avant ``</head>``."""
    found = False

    def replace_tag(match: re.Match[str]) -> str:
        nonlocal found
        tag = match.group(0)
        name_match = _META_NAME.search(tag)
        if name_match is None or name_match.group(2).lower() != name.lower():
            return tag
        found = True
        if _META_CONTENT.search(tag):
            return _META_CONTENT.sub(
                lambda content: f"{content.group(1)}{content.group(2)}{value}{content.group(2)}",
                tag,
                count=1,
            )
        closing = "/>" if tag.rstrip().endswith("/>") else ">"
        body = tag.rstrip()[: -len(closing)].rstrip()
        return f'{body} content="{value}" {closing}'

    updated = _META_TAG.sub(replace_tag, html)
    if found:
        return updated
    tag = f'<meta name="{name}" content="{value}" />'
    if "</head>" in updated:
        return updated.replace("</head>", f"  {tag}\n</head>", 1)
    return f"{updated}\n{tag}\n"


def _settings(request: Request) -> Any:
    return getattr(request.app.state, "settings", None)


def _snapshot_service(request: Request) -> Any:
    service = getattr(request.app.state, "snapshot_service", None)
    if service is None:
        service = SnapshotService(_settings(request))
        request.app.state.snapshot_service = service
    return service


def _state_summary(service: Any) -> dict[str, Any]:
    summary = getattr(service, "state_summary", None)
    if callable(summary):
        try:
            value = summary()
        except Exception:  # noqa: BLE001 - l'état ne doit pas casser /api/meta
            logger.warning("résumé de snapshot indisponible", exc_info=True)
            value = None
        if isinstance(value, Mapping):
            return dict(value)
        as_dict = getattr(value, "as_dict", None)
        if callable(as_dict):
            try:
                return dict(as_dict())
            except Exception:  # noqa: BLE001
                pass
    return {
        "probe_available": bool(getattr(service, "probe_available", False)),
        "snapshot_ready": bool(getattr(service, "snapshot_ready", False)),
    }


def _snapshot_ready(service: Any) -> bool:
    try:
        return bool(service.snapshot_ready)
    except Exception:  # noqa: BLE001
        return False


def _request_document(service: Any) -> bytes | None:
    try:
        document = service.request_document()
    except Exception:  # noqa: BLE001 - une sonde cassée dégrade en 503
        logger.warning("document de snapshot indisponible", exc_info=True)
        return None
    if isinstance(document, bytes):
        return document
    if isinstance(document, str):
        return document.encode("utf-8")
    return None


def _catalog(request: Request) -> BenchmarkCatalog:
    settings = _settings(request)
    try:
        catalog = get_benchmark_catalog(settings)
    except UnsupportedMetricsSchema as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except Exception:  # noqa: BLE001 - la console reste consultable
        logger.warning("catalogue indisponible", exc_info=True)
        return BenchmarkCatalog(experiments=[])
    return catalog


def _dataset_cards(request: Request) -> list[Any]:
    try:
        return list(get_dataset_cards(_settings(request)))
    except Exception:  # noqa: BLE001 - registre illisible : page vide
        logger.warning("cartes de datasets indisponibles", exc_info=True)
        return []


def _model_cards(request: Request) -> list[Any]:
    try:
        return list(get_model_cards(_settings(request)))
    except Exception:  # noqa: BLE001
        logger.warning("cartes de modèles indisponibles", exc_info=True)
        return []


def _board_cards(settings: Any) -> list[Any]:
    try:
        return list(load_cards(settings))
    except Exception:  # noqa: BLE001 - sans DSN le kanban reste vide
        logger.debug("cartes de banc indisponibles", exc_info=True)
        return []


def _default_datasets(settings: Any, available: Iterable[str]) -> list[str]:
    names = set(available)
    try:
        defaults = default_workload_names(settings)
    except Exception:  # noqa: BLE001
        logger.debug("workloads par défaut indisponibles", exc_info=True)
        defaults = []
    return [name for name in defaults if name in names]


def _deployment_query(body: Any) -> Any:
    if body is None:
        return DeploymentConfigQuery()
    if isinstance(body, list):
        return DeploymentConfigQuery(experiments=body)
    if isinstance(body, Mapping):
        return DeploymentConfigQuery.model_validate(body)
    return body


def _assessment_request(body: Any) -> Any:
    if body is None:
        return SustainableAssessmentRequest()
    if isinstance(body, str):
        return body
    if isinstance(body, Mapping):
        return SustainableAssessmentRequest.model_validate(body)
    return body


def _series_query(body: Any) -> ComparisonSeriesQuery | None:
    if body is None:
        return None
    if isinstance(body, list):
        return ComparisonSeriesQuery(deployment_keys=[str(item) for item in body])
    if isinstance(body, Mapping):
        return ComparisonSeriesQuery.model_validate(body)
    return None


def _parse_overrides(value: str | None) -> dict[str, Any] | None:
    if not value:
        return None
    try:
        parsed = json.loads(value)
    except json.JSONDecodeError as error:
        raise HTTPException(status_code=422, detail="metadata_overrides must be JSON") from error
    if not isinstance(parsed, dict):
        raise HTTPException(status_code=422, detail="metadata_overrides must be an object")
    return parsed


def _split_values(values: Iterable[str] | None) -> list[str] | None:
    if values is None:
        return None
    result: list[str] = []
    for value in values:
        result.extend(part.strip() for part in str(value).split(",") if part.strip())
    return list(dict.fromkeys(result)) or None
