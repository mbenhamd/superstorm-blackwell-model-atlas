"""Préflight de contexte du dataset d'évaluation avant un run Guidellm.

Le JSONL d'évaluation ne stocke que le préfixe et les invites de chaque tour.
La requête réellement envoyée au SUT au tour ``n`` contient le préfixe, toutes
les invites précédentes et l'invite courante ; les réponses intermédiaires
sont générées et n'existent pas encore. Le préflight reconstitue donc la
chaîne cumulée la plus profonde, demande au SUT de la tokeniser et vérifie
qu'elle tient dans le contexte moins la réserve de réponses et de template.
"""

from __future__ import annotations

import json
import re
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import requests
from loguru import logger

from apps.engine.domains.benchmarks.datasets_v3.tokenizer import count_tokens
from apps.engine.infra.endpoint_probe import EndpointProbeError, endpoint_token

__all__ = [
    "CHAT_TEMPLATE_ALLOWANCE_TOKENS",
    "EVAL_ANSWER_MAX_TOKENS_FALLBACK",
    "EvalPreflightError",
    "PREFLIGHT_DEEPEST_ROWS",
    "preflight_eval_tokenizer",
]

CHAT_TEMPLATE_ALLOWANCE_TOKENS = 512
EVAL_ANSWER_MAX_TOKENS_FALLBACK = 64
PREFLIGHT_DEEPEST_ROWS = 10
_TOKENIZE_TIMEOUT_SECONDS = 30
_PROMPT_INDEX_PATTERN = re.compile(r"^prompt_(\d+)$")


class EvalPreflightError(ValueError):
    """Le dataset d'évaluation ne tient pas dans le contexte du SUT."""


def _prompt_indices(row: dict[str, Any]) -> list[int]:
    """Index de tours présents dans une ligne JSONL, dans l'ordre croissant."""
    indices = {
        int(match.group(1)) for key in row if (match := _PROMPT_INDEX_PATTERN.match(str(key)))
    }
    if indices:
        return sorted(indices)
    return [0] if "prompt" in row else []


def _prompt_text(row: dict[str, Any], index: int) -> str:
    """Invite d'un tour, avec repli sur la clé ``prompt`` historique."""
    value = row.get(f"prompt_{index}", row.get("prompt", ""))
    return "" if value is None else str(value)


def _cumulative_content(row: dict[str, Any], last_index: int) -> str:
    """Chaîne cumulée envoyée au tour ``last_index``."""
    prefix = str(row.get("prefix", "") or "")
    prompts = [_prompt_text(row, index) for index in range(last_index + 1)]
    return "\n\n".join(part for part in [prefix, *prompts] if part)


def _declared_score(row: dict[str, Any], last_index: int) -> int:
    """Score de classement : jetons déclarés, sinon longueur de la chaîne."""
    prefix = str(row.get("prefix", "") or "")
    declared = 0
    has_counts = False
    for index in range(last_index + 1):
        value = row.get(f"prompt_tokens_count_{index}")
        if isinstance(value, int) and not isinstance(value, bool):
            declared += value
            has_counts = True
    if has_counts:
        return declared + len(prefix) // 4
    return len(_cumulative_content(row, last_index))


def _deepest_request_contents(jsonl_path: Path, count: int) -> list[str]:
    """Retourne les ``count`` chaînes cumulées les plus profondes du JSONL.

    Chaque conversation ne contribue que par son tour le plus profond : le but
    est d'échantillonner des conversations différentes, pas de répéter dix
    fois le même document.
    """
    if count <= 0:
        return []
    path = Path(jsonl_path)
    ranked: list[tuple[int, int, str]] = []
    with path.open("r", encoding="utf-8") as handle:
        for line_number, line in enumerate(handle):
            if not line.strip():
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError as exc:
                raise EvalPreflightError(
                    f"ligne JSONL invalide à {path}:{line_number + 1} : {exc}"
                ) from exc
            if not isinstance(row, dict):
                raise EvalPreflightError(f"ligne JSONL non objet à {path}:{line_number + 1}")
            indices = _prompt_indices(row)
            if not indices:
                continue
            last_index = indices[-1]
            ranked.append(
                (
                    _declared_score(row, last_index),
                    -line_number,
                    _cumulative_content(row, last_index),
                )
            )
    ranked.sort(reverse=True)
    return [content for _, _, content in ranked[:count]]


def _sut_token_count(target_url: str, content: str, ca_bundle: str | None = None) -> int:
    """Compte les jetons via ``POST {target}/tokenize``, repli cl100k."""
    url = f"{target_url.rstrip('/')}/tokenize"
    try:
        token = endpoint_token(target_url)
    except EndpointProbeError as exc:
        raise EvalPreflightError("endpoint authentication configuration is invalid") from exc
    authenticated = bool(token)
    request_kwargs: dict[str, Any] = {
        "verify": ca_bundle or True,
        "allow_redirects": False,
    }
    if token:
        request_kwargs["headers"] = {"Authorization": f"Bearer {token}"}
    try:
        response = requests.post(
            url,
            json={"prompt": content},
            timeout=_TOKENIZE_TIMEOUT_SECONDS,
            **request_kwargs,
        )
        if 300 <= int(response.status_code) < 400:
            raise ValueError(f"redirection refusée par /tokenize : HTTP {response.status_code}")
        if authenticated and response.status_code in {401, 403}:
            raise EvalPreflightError(
                f"/tokenize refused authenticated request: HTTP {response.status_code}"
            )
        response.raise_for_status()
        payload = response.json()
        count = payload.get("count")
        if isinstance(count, int) and not isinstance(count, bool) and count >= 0:
            return count
        tokens = payload.get("tokens")
        if isinstance(tokens, Sequence) and not isinstance(tokens, (str, bytes)):
            return len(tokens)
        raise ValueError("réponse /tokenize sans count ni tokens")
    except EvalPreflightError:
        raise
    except (requests.RequestException, ValueError, TypeError, AttributeError) as exc:
        if authenticated:
            raise EvalPreflightError("authenticated /tokenize request failed") from exc
        logger.warning(
            "tokenisation SUT indisponible ({}), repli cl100k pour le préflight",
            exc,
        )
        return count_tokens(content)


def preflight_eval_tokenizer(
    target_url: str,
    jsonl_path: Path,
    max_model_len: int,
    *,
    ca_bundle: str | None = None,
    turns_per_conversation: int = 3,
    answer_max_tokens: int = EVAL_ANSWER_MAX_TOKENS_FALLBACK,
) -> None:
    """Vérifie que la requête la plus profonde tient dans le contexte du SUT."""
    if max_model_len <= 0:
        raise EvalPreflightError(f"max_model_len invalide : {max_model_len}")
    if turns_per_conversation <= 0:
        raise EvalPreflightError(f"turns_per_conversation invalide : {turns_per_conversation}")
    if answer_max_tokens < 0:
        raise EvalPreflightError(f"answer_max_tokens invalide : {answer_max_tokens}")
    contents = _deepest_request_contents(jsonl_path, PREFLIGHT_DEEPEST_ROWS)
    if not contents:
        raise EvalPreflightError(f"aucune requête exploitable dans {jsonl_path}")
    deepest = max(_sut_token_count(target_url, content, ca_bundle) for content in contents)
    budget = (
        max_model_len - turns_per_conversation * answer_max_tokens - CHAT_TEMPLATE_ALLOWANCE_TOKENS
    )
    if deepest > budget:
        raise EvalPreflightError(
            "contexte insuffisant pour l'évaluation : "
            f"requête la plus profonde={deepest} jetons, budget={budget} "
            f"(max_model_len={max_model_len}, réserve réponses="
            f"{turns_per_conversation * answer_max_tokens}, template="
            f"{CHAT_TEMPLATE_ALLOWANCE_TOKENS})"
        )
