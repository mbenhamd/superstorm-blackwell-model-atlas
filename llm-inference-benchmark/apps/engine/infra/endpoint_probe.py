"""Sonde de disponibilité d'un endpoint d'inférence compatible OpenAI."""

from __future__ import annotations

import ipaddress
import os
from typing import Any
from urllib.parse import urlsplit

import requests

MODELS_PATH = "/v1/models"
PROBE_TIMEOUT_SECONDS = 10
CHAT_COMPLETIONS_REQUEST_TYPE = "/v1/chat/completions"
CANARY_TIMEOUT_SECONDS = 120
ENDPOINT_API_KEY_ENV = "BENCH_ENDPOINT_API_KEY"
ENDPOINT_AUTH_ORIGIN_ENV = "BENCH_ENDPOINT_AUTH_ORIGIN"

# Reconstitution locale : les quatre amendements de corps que le banc applique
# pour vérifier le support du streaming et des options d'usage.
STANDARD_BODY_AMENDMENTS: tuple[dict[str, Any], ...] = (
    {"stream": True},
    {"stream_options": {"include_usage": True}},
    {"temperature": 0.0},
    {"max_tokens": 1},
)


class EndpointProbeError(RuntimeError):
    """Erreur levée lorsqu'une sonde d'endpoint ne peut pas conclure."""


def endpoint_token(target: str) -> str:
    """Constrain the worker credential to a single explicitly configured origin."""
    token = os.environ.get(ENDPOINT_API_KEY_ENV, "").strip()
    if not token:
        return ""
    try:
        origin = urlsplit(os.environ.get(ENDPOINT_AUTH_ORIGIN_ENV, "").strip())
        actual = urlsplit(target)
        # Accessing port validates the numeric range before a request is built.
        if origin.port != actual.port:
            raise EndpointProbeError(f"{ENDPOINT_AUTH_ORIGIN_ENV} missing or does not match target")
    except ValueError:
        raise EndpointProbeError("invalid endpoint origin") from None
    local_http = False
    if actual.hostname:
        try:
            local_http = ipaddress.ip_address(actual.hostname).is_loopback
        except ValueError:
            local_http = actual.hostname.lower() == "localhost"
    if (
        origin.scheme not in {"https", "http"}
        or (origin.scheme == "http" and not local_http)
        or not origin.hostname
        or origin.username is not None
        or origin.path not in ("", "/")
        or origin.query
        or origin.fragment
        or actual.query
        or actual.fragment
        or actual.username is not None
        or actual.scheme != origin.scheme
        or actual.netloc.lower() != origin.netloc.lower()
        or any(char in target for char in ("\\", "\r", "\n", "\t"))
    ):
        raise EndpointProbeError(f"{ENDPOINT_AUTH_ORIGIN_ENV} missing or does not match target")
    return token


def _request_kwargs(target: str) -> dict[str, Any]:
    token = endpoint_token(target)
    if not token:
        return {}
    return {"allow_redirects": False, "headers": {"Authorization": f"Bearer {token}"}}


def endpoint_ready(target: str) -> bool:
    """Renvoie True si GET /v1/models répond 200 ; tout le reste attend encore."""
    try:
        response = requests.get(
            f"{target.rstrip('/')}{MODELS_PATH}",
            timeout=PROBE_TIMEOUT_SECONDS,
            **_request_kwargs(target),
        )
    except (requests.RequestException, EndpointProbeError):
        return False
    return response.status_code == 200


def served_model_ids(target: str) -> tuple[str, ...]:
    """Lit les identifiants servis par ``GET /v1/models``.

    Un serveur qui ne publie pas la liste renvoie un tuple vide : l'appelant
    doit alors signaler la vérification comme indisponible, pas comme réussie.
    """
    try:
        response = requests.get(
            f"{target.rstrip('/')}{MODELS_PATH}",
            timeout=PROBE_TIMEOUT_SECONDS,
            **_request_kwargs(target),
        )
    except requests.RequestException as exc:
        raise EndpointProbeError(f"liste des modèles indisponible: {exc}") from exc
    if response.status_code != 200:
        raise EndpointProbeError(f"liste des modèles refusée: HTTP {response.status_code}")
    try:
        payload = response.json()
    except ValueError as exc:
        raise EndpointProbeError("liste des modèles illisible: JSON invalide") from exc
    data = payload.get("data") if isinstance(payload, dict) else None
    if data is None:
        # ``data: null`` et l'absence de champ décrivent tous deux une liste
        # non publiée ; un champ présent d'un autre type est en revanche une
        # réponse malformée qu'il ne faut pas confondre avec « indisponible ».
        return ()
    if not isinstance(data, list):
        raise EndpointProbeError("liste des modèles illisible: data n'est pas une liste")
    return tuple(
        str(item.get("id")).strip()
        for item in data
        if isinstance(item, dict) and str(item.get("id") or "").strip()
    )


def verify_served_model(target: str, expected: str) -> tuple[str, ...]:
    """Vérifie que le nom envoyé figure dans ``/v1/models``.

    Renvoie les identifiants observés ; lève si la liste est lisible mais ne
    contient pas le nom attendu. Une liste vide reste un cas « non vérifiable »
    que l'appelant signale explicitement.
    """
    wanted = expected.strip()
    observed = served_model_ids(target)
    if observed and wanted not in observed:
        raise EndpointProbeError(
            f"modèle servi absent de /v1/models : attendu {wanted!r}, observé {observed!r}"
        )
    return observed


def probe_standard_body_support(target: str, model: str) -> dict[str, Any]:
    """Vérifie que l'endpoint accepte les amendements standard du banc.

    Le bundle CA éventuel passe par REQUESTS_CA_BUNDLE : aucun Session ni
    argument ``verify`` n'est créé ici.
    """
    body: dict[str, Any] = {
        "model": model,
        "messages": [{"role": "user", "content": "ping"}],
    }
    for amendment in STANDARD_BODY_AMENDMENTS:
        body.update(amendment)
    try:
        response = requests.post(
            f"{target.rstrip('/')}{CHAT_COMPLETIONS_REQUEST_TYPE}",
            json=body,
            timeout=CANARY_TIMEOUT_SECONDS,
            **_request_kwargs(target),
        )
    except requests.RequestException as exc:
        raise EndpointProbeError(f"sonde indisponible: {exc}") from exc
    if response.status_code != 200:
        raise EndpointProbeError(f"sonde refusée: HTTP {response.status_code}")
    return body
