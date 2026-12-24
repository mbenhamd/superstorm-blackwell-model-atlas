"""Répartiteur du tableau de banc : un tick, des cartes, des fils.

Le planificateur est volontairement petit et synchrone : ``tick_once`` lit le
tableau une fois, purge les cartes terminées expirées, puis démarre un fil par
carte dispatchable. Les cartes restent la seule source de vérité ; un fil qui
se termine ne marque rien lui-même, le pipeline 033 écrit les transitions.

Deux tableaux (``bench`` et ``testing``) partagent la même instance mais leurs
chaînes sont indépendantes : la règle de démarrage 030 ne compare que les
cartes du même tableau. Un redémarrage ne réclame jamais une carte déjà
possédée par ce processus, mais une carte laissée en ``deploying`` ou
``benching`` par un processus mort est reprise au tick suivant.
"""

from __future__ import annotations

import inspect
import threading
import time
from collections.abc import Callable, Mapping, Sequence
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from apps.engine.domains.scheduling import board, runner
from apps.engine.domains.scheduling.grid import predecessors_finished
from apps.engine.models.bench_card import BenchCardStatus, ExecutionState

__all__ = [
    "BenchScheduler",
    "cancel_requested_cards",
    "configured_backend",
    "dispatch_enabled",
    "load_cards",
    "needs_runner",
    "purge_expired_done",
    "run_card_pipeline",
]

_DEFAULT_INTERVAL_SECONDS = 30.0
_DEFAULT_CLAIM_LEASE_SECONDS = 300.0
_DEFAULT_CLAIM_HEARTBEAT_SECONDS = 60.0
_STOP_JOIN_TIMEOUT_SECONDS = 5.0
_TERMINAL_EXECUTION_STATES = frozenset(
    {
        ExecutionState.FAILED.value,
        ExecutionState.CANCELLED.value,
        "failed",
        "cancelled",
    }
)
_DISABLED_BACKENDS = frozenset(
    {
        "disabled",
        "external",
        "k8s",
        "kubernetes",
        "none",
        "off",
        "remote",
    }
)
_SCHEDULED_STATUSES = frozenset(
    {
        BenchCardStatus.SCHEDULED.value,
        "scheduled",
        "backlog",
    }
)


# ---------------------------------------------------------------------------
# Accès souple aux cartes et à la configuration
# ---------------------------------------------------------------------------


def _field(value: Any, name: str, default: Any = None) -> Any:
    if isinstance(value, Mapping):
        return value.get(name, default)
    return getattr(value, name, default)


def _text(value: Any) -> str:
    raw = getattr(value, "value", value)
    return str(raw).strip().lower() if raw is not None else ""


def _card_id(card: Any) -> Any:
    return _field(card, "id", None)


def _is_scheduled(card: Any) -> bool:
    status = _text(_field(card, "status", None))
    return status in _SCHEDULED_STATUSES


def _is_terminal(card: Any) -> bool:
    if _text(_field(card, "status", None)) == BenchCardStatus.DONE.value:
        return True
    return _text(_field(card, "execution_state", None)) in _TERMINAL_EXECUTION_STATES


def _is_blocked(card: Any) -> bool:
    return bool(_field(card, "blocked", False))


def _cancel_requested(card: Any) -> bool:
    return bool(_field(card, "cancel_requested", False))


def configured_backend(settings: object) -> str:
    """Backend de dispatch configuré, ``local`` par défaut.

    Les installations qui délèguent l'exécution à un autre planificateur
    peuvent poser ``bench_backend``/``execution_backend`` à une valeur connue
    comme désactivée ; le tableau reste alors lisible mais aucun fil local ne
    démarre.
    """
    for name in ("bench_backend", "scheduler_backend", "execution_backend", "backend"):
        value = _field(settings, name, None)
        if value is not None and str(value).strip():
            return _text(value)
    return "local"


def dispatch_enabled(settings: object, backend: str | None = None) -> bool:
    """Vrai si ce processus doit démarrer les fils de bench."""
    selected = _text(backend) if backend is not None else configured_backend(settings)
    return selected not in _DISABLED_BACKENDS


# ---------------------------------------------------------------------------
# Dépendances injectables
# ---------------------------------------------------------------------------


def _has_postgres_dsn(settings: object) -> bool:
    value = getattr(settings, "postgres_dsn", "")
    if hasattr(value, "get_secret_value"):
        value = value.get_secret_value()
    return bool(str(value or "").strip())


def load_cards(settings: object) -> list[Any]:
    """Wrapper injectable de :func:`board.load_cards`."""
    return board.load_cards(settings)


def cancel_requested_cards(settings: object) -> list[Any]:
    """Wrapper injectable de :func:`board.cancel_requested_cards`."""
    return board.cancel_requested_cards(settings)


def purge_expired_done(settings: object, *, now: datetime | None = None) -> int:
    """Wrapper injectable de :func:`board.purge_expired_done`."""
    return board.purge_expired_done(settings, now=now)


def run_card_pipeline(
    settings: object,
    card_id: Any,
    *,
    sleep: Callable[[float], None],
    fence: Callable[[], bool] | None = None,
    owner: str | None = None,
) -> None:
    """Wrapper injectable du pipeline 033, pour les tests et l'appelant."""
    if owner is None:
        runner.run_card_pipeline(settings, card_id, sleep=sleep, fence=fence)
    else:
        runner.run_card_pipeline(settings, card_id, sleep=sleep, fence=fence, owner=owner)


# ---------------------------------------------------------------------------
# Prédicat de dispatch
# ---------------------------------------------------------------------------


def needs_runner(card: Any, cards: Sequence[Any]) -> bool:
    """Vrai si la carte peut recevoir un fil de pipeline maintenant.

    La règle est volontairement déterministe : statut planifié, carte placée,
    ni bloquée ni annulée, état d'exécution non terminal, et toutes les cartes
    des colonnes antérieures du MÊME tableau qui partagent une ligne ont quitté
    la grille (règle 030). Une carte ``deploying``/``benching`` sans fil local
    reste dispatchable : c'est la reprise après redémarrage.
    """
    if not _is_scheduled(card) or _is_terminal(card):
        return False
    if _is_blocked(card):
        return False
    if _cancel_requested(card):
        # Une annulation déjà demandée sur une carte active doit être reprise
        # même sans fil local : le pipeline replie la publication puis écrit
        # l'état terminal. Une carte encore en attente est atterrie par le
        # balayage, sans attendre un fil ni ses prédécesseurs de grille.
        return _text(_field(card, "execution_state", None)) in {
            ExecutionState.DEPLOYING.value,
            ExecutionState.BENCHING.value,
        }
    return predecessors_finished(card, list(cards))


def _invoke_runner(
    runner_callable: Callable[..., Any],
    settings: object,
    card_id: Any,
    sleep: Callable[[float], None],
    fence: Callable[[], bool] | None = None,
    owner: str | None = None,
) -> None:
    """Appelle le pipeline avec les seuls crochets qu'il accepte.

    Le contrat 033 impose ``sleep`` en mot-clé, mais les tests et certains
    déploiements injectent un runner plus simple à deux arguments. On inspecte
    donc la signature plutôt que de masquer un ``TypeError`` interne. ``fence``
    n'est transmis qu'aux runners qui le déclarent : un runner ancien continue
    de fonctionner, mais ne peut pas être interrompu sur perte de bail.
    """
    try:
        parameters = inspect.signature(runner_callable).parameters
    except (TypeError, ValueError):
        runner_callable(settings, card_id, sleep=sleep)
        return
    accepts_kwargs = any(
        parameter.kind is inspect.Parameter.VAR_KEYWORD for parameter in parameters.values()
    )
    kwargs: dict[str, Any] = {}
    positional: tuple[Any, ...] = ()
    if "sleep" in parameters:
        parameter = parameters["sleep"]
        if parameter.kind is inspect.Parameter.POSITIONAL_ONLY:
            positional = (sleep,)
        else:
            kwargs["sleep"] = sleep
    elif accepts_kwargs:
        kwargs["sleep"] = sleep
    if "fence" in parameters or (accepts_kwargs and fence is not None):
        kwargs["fence"] = fence
    if "owner" in parameters or (accepts_kwargs and owner is not None):
        kwargs["owner"] = owner
    runner_callable(settings, card_id, *positional, **kwargs)


# ---------------------------------------------------------------------------
# Planificateur
# ---------------------------------------------------------------------------


class BenchScheduler:
    """Boucle de tick et propriétaires des fils de pipeline.

    ``runner`` et ``sleep`` sont injectables pour les tests et pour un
    déploiement qui remplace le pipeline. ``start``/``stop`` sont idempotents ;
    ``tick_once`` peut être appelé seul, ce qui rend la boucle testable sans
    attente.
    """

    def __init__(
        self,
        settings: object,
        runner: Callable[..., Any] | None = None,
        *,
        sleep: Callable[[float], None] | None = None,
        interval_seconds: float = _DEFAULT_INTERVAL_SECONDS,
        backend: str | None = None,
        claim: Callable[..., bool] | None = None,
        release: Callable[..., bool] | None = None,
        renew: Callable[..., bool] | None = None,
        lease_seconds: float = _DEFAULT_CLAIM_LEASE_SECONDS,
        heartbeat_seconds: float = _DEFAULT_CLAIM_HEARTBEAT_SECONDS,
    ) -> None:
        self._settings = settings
        self._runner = runner
        self._sleep = sleep
        self._interval_seconds = max(0.0, float(interval_seconds))
        self._backend = backend
        self._lock = threading.Lock()
        self._running: set[Any] = set()
        self._threads: set[threading.Thread] = set()
        self._loop_thread: threading.Thread | None = None
        self._stop_event: threading.Event | None = None
        self._owner_id = str(uuid4())
        self._lease_seconds = max(0.01, float(lease_seconds))
        self._heartbeat_seconds = max(0.01, min(float(heartbeat_seconds), self._lease_seconds / 2))
        persistent = _has_postgres_dsn(settings)
        self._claim_callable = (
            claim if claim is not None else (board.claim_card if persistent else None)
        )
        self._release_callable = (
            release if release is not None else (board.release_claim if persistent else None)
        )
        self._renew_callable = (
            renew if renew is not None else (board.renew_claim if persistent else None)
        )

    # -- état observable ----------------------------------------------------

    @property
    def running_card_ids(self) -> set[Any]:
        """Copie des identifiants actuellement possédés par ce planificateur."""
        with self._lock:
            return set(self._running)

    @property
    def started(self) -> bool:
        thread = self._loop_thread
        return bool(thread is not None and thread.is_alive())

    @property
    def backend(self) -> str:
        return (
            _text(self._backend)
            if self._backend is not None
            else configured_backend(self._settings)
        )

    @property
    def dispatch_enabled(self) -> bool:
        return dispatch_enabled(self._settings, self._backend)

    # -- cycle de vie -------------------------------------------------------

    def start(self) -> BenchScheduler:
        """Démarre la boucle de tick si elle n'est pas déjà active."""
        with self._lock:
            if self._loop_thread is not None and self._loop_thread.is_alive():
                return self
            stop_event = threading.Event()
            self._stop_event = stop_event
            thread = threading.Thread(
                target=self._loop,
                args=(stop_event,),
                name="bench-scheduler",
                daemon=True,
            )
            self._loop_thread = thread
            thread.start()
        return self

    def stop(self) -> None:
        """Arrête la boucle de tick ; les fils de pipeline restent responsables.

        Un bench peut durer des heures : ``stop`` ne l'attend pas et ne le tue
        pas. Le redémarrage du processus est le mécanisme de reprise ; les
        cartes ``deploying``/``benching`` seront reprises par un nouveau
        planificateur.
        """
        with self._lock:
            stop_event = self._stop_event
            loop_thread = self._loop_thread
            self._loop_thread = None
            if stop_event is not None:
                stop_event.set()
        if loop_thread is not None and loop_thread is not threading.current_thread():
            loop_thread.join(timeout=_STOP_JOIN_TIMEOUT_SECONDS)

    # -- boucle -------------------------------------------------------------

    def _loop(self, stop_event: threading.Event) -> None:
        while not stop_event.is_set():
            try:
                self.tick_once(datetime.now(UTC))
            except Exception:
                # Un tick ne doit jamais tuer la boucle : la base peut être
                # momentanément indisponible, le tick suivant réessaiera.
                pass
            stop_event.wait(self._interval_seconds)

    # -- tick ---------------------------------------------------------------

    def tick_once(self, now: datetime | None = None) -> list[Any]:
        """Purge, lit le tableau et démarre un fil par carte dispatchable.

        Renvoie les identifiants effectivement réclamés pendant ce tick. Une
        carte déjà possédée est ignorée, même si elle apparaît deux fois dans
        la lecture ou si deux ticks se chevauchent.
        """
        moment = now if now is not None else datetime.now(UTC)
        try:
            purge_expired_done(self._settings, now=moment)
        except Exception:
            # La purge est une maintenance : son échec ne doit pas empêcher
            # de démarrer les cartes déjà prêtes.
            pass
        try:
            cancel_requested_cards(self._settings)
        except Exception:
            # Le balayage est une maintenance : une base momentanément
            # indisponible ne doit pas arrêter le tick.
            pass
        if not self.dispatch_enabled:
            return []
        try:
            cards = load_cards(self._settings) or []
        except Exception:
            return []
        claimed: list[Any] = []
        for card in cards:
            if not needs_runner(card, cards):
                continue
            card_id = _card_id(card)
            if card_id is None:
                continue
            if self._start_card(card_id):
                claimed.append(card_id)
        return claimed

    def _claim_card(self, card_id: Any) -> bool:
        if self._claim_callable is None:
            return True
        try:
            return bool(
                self._claim_callable(
                    self._settings,
                    card_id,
                    self._owner_id,
                    lease_seconds=self._lease_seconds,
                )
            )
        except Exception:
            # Une base momentanément indisponible ne doit pas être interprétée
            # comme une réservation réussie.
            return False

    def _release_card(self, card_id: Any) -> None:
        if self._release_callable is None:
            return
        try:
            self._release_callable(self._settings, card_id, self._owner_id)
        except Exception:
            # Le bail expirera de lui-même ; ne pas masquer l'erreur du runner.
            pass

    def _renew_card(self, card_id: Any) -> bool | None:
        """Renouvelle le bail ; ``None`` signale une erreur transitoire."""
        if self._renew_callable is None:
            return True
        try:
            return bool(
                self._renew_callable(
                    self._settings,
                    card_id,
                    self._owner_id,
                    lease_seconds=self._lease_seconds,
                )
            )
        except Exception:
            # Une erreur transitoire ne doit pas arrêter le battement : le bail
            # reste valide tant que le prochain renouvellement aboutit.
            return None

    def _heartbeat(
        self,
        card_id: Any,
        stop_event: threading.Event,
        claim_lost: threading.Event,
        lease: dict[str, float],
    ) -> None:
        """Renouvelle le bail et signale sa perte au pipeline.

        ``lease["deadline"]`` est l'échéance conservatrice du bail confirmé.
        Elle est calculée à partir du début de la requête de renouvellement, et
        non de sa réponse : la base a commité après ce début, donc la vraie
        échéance est au moins aussi tardive. Le fence lit cette échéance
        directement, ce qui arrête le pipeline même si un renouvellement est
        bloqué en cours de route.
        """
        while not stop_event.wait(self._heartbeat_seconds):
            if time.monotonic() >= lease["deadline"]:
                claim_lost.set()
                return
            started = time.monotonic()
            renewed = self._renew_card(card_id)
            if renewed is True:
                lease["deadline"] = started + self._lease_seconds
                continue
            if renewed is False or time.monotonic() >= lease["deadline"]:
                claim_lost.set()
                return

    def _start_card(self, card_id: Any) -> bool:
        try:
            with self._lock:
                generation = self._stop_event
                if card_id in self._running or (generation and generation.is_set()):
                    return False
                self._running.add(card_id)
        except TypeError:
            return False
        # L'échéance est calculée avant la requête : la base commité après ce
        # point, donc son expiration réelle est au moins aussi tardive.
        claim_deadline = time.monotonic() + self._lease_seconds
        if not self._claim_card(card_id):
            with self._lock:
                self._running.discard(card_id)
            return False
        # A database claim can outlive stop() or a restart. Serialize the
        # handoff with stop and release a stale claim outside the mutex.
        with self._lock:
            if generation is self._stop_event and not (generation and generation.is_set()):
                thread = threading.Thread(
                    target=self._run_card,
                    args=(card_id, claim_deadline),
                    name=f"bench-card-{card_id}",
                    daemon=True,
                )
                self._threads.add(thread)
                try:
                    thread.start()
                    return True
                except Exception:
                    self._threads.discard(thread)
            self._running.discard(card_id)
        self._release_card(card_id)
        return False

    def _run_card(self, card_id: Any, claim_deadline: float | None = None) -> None:
        heartbeat_stop = threading.Event()
        claim_lost = threading.Event()
        lease = {
            "deadline": (
                claim_deadline
                if claim_deadline is not None
                else time.monotonic() + self._lease_seconds
            )
        }
        heartbeat_thread: threading.Thread | None = None
        heartbeat_started = False
        try:
            if self._renew_callable is not None:
                heartbeat_thread = threading.Thread(
                    target=self._heartbeat,
                    args=(card_id, heartbeat_stop, claim_lost, lease),
                    name=f"bench-claim-{card_id}",
                    daemon=True,
                )
                heartbeat_thread.start()
                heartbeat_started = True
            runner_callable = self._runner or run_card_pipeline
            sleep = self._sleep or time.sleep
            _invoke_runner(
                runner_callable,
                self._settings,
                card_id,
                sleep,
                fence=lambda: not claim_lost.is_set() and time.monotonic() < lease["deadline"],
                owner=self._owner_id,
            )
        except Exception:
            # 033 ne lève pas ; si un runner injecté le fait, le fil meurt
            # proprement et la carte sera reprise au tick suivant.
            pass
        finally:
            heartbeat_stop.set()
            if heartbeat_started and heartbeat_thread is not None:
                heartbeat_thread.join(timeout=1.0)
            self._release_card(card_id)
            with self._lock:
                self._running.discard(card_id)
                self._threads.discard(threading.current_thread())
