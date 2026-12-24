"""Formateurs de requêtes chat-completions pour GuideLLM.

La sélection est pilotée par la CAPACITÉ de l'endpoint, jamais par le nom du
modèle : une sonde qui accepte le corps standard garde le formateur natif, une
sonde qui le refuse reçoit la variante compatible. Les variantes unique-prefix
ajoutent un nonce dérivé d'un UUID4 pour limiter la réutilisation du cache KV.
"""

from __future__ import annotations

import uuid
from typing import Any, cast
from urllib.parse import urlsplit

from guidellm.backends import Backend
from guidellm.backends.openai import (
    ChatCompletionsRequestHandler,
    OpenAIHTTPBackend,
)
from guidellm.backends.openai.request_handlers import (
    OpenAIRequestHandlerFactory,
    TextCompletionsRequestHandler,
)
from guidellm.schemas import (
    GenerationRequest,
    GenerationRequestArguments,
    GenerationResponse,
)
from guidellm.schemas.backends import OpenAIHTTPBackendArgs
from guidellm.utils.dict import deep_filter
from pydantic import PrivateAttr, SecretStr

from apps.engine.constants import SESSION_AFFINITY_HEADER
from apps.engine.infra.endpoint_probe import EndpointProbeError, endpoint_token
from apps.engine.infra.guidellm_dag_memory import (
    install_dag_history_compaction,
    restore_dag_history_compaction,
)
from apps.engine.models.dataset import Dataset

__all__ = [
    "CHAT_COMPLETIONS_REQUEST_TYPE",
    "COMPLETIONS_REQUEST_TYPE",
    "CompatReasoningChatCompletionsRequestHandler",
    "CompatReasoningUniquePrefixChatCompletionsRequestHandler",
    "CompatUniquePrefixChatCompletionsRequestHandler",
    "HandlerOverrideOpenAIHTTPBackend",
    "OpenAIBackendArgs",
    "ReasoningChatCompletionsRequestHandler",
    "ReasoningUniquePrefixChatCompletionsRequestHandler",
    "UniquePrefixChatCompletionsRequestHandler",
    "UniquePrefixCompatReasoningChatCompletionsRequestHandler",
    "UniquePrefixReasoningChatCompletionsRequestHandler",
    "UniquePrefixTextCompletionsRequestHandler",
    "attach_request_handlers",
    "resolve_request_handlers",
]

CHAT_COMPLETIONS_REQUEST_TYPE = "/v1/chat/completions"
COMPLETIONS_REQUEST_TYPE = "/v1/completions"


def _configure_endpoint_auth(backend: OpenAIHTTPBackendArgs) -> None:
    """Give GuideLLM the same origin-bound credential as the HTTP probes."""
    try:
        token = endpoint_token(str(backend.target))
    except EndpointProbeError as exc:
        raise ValueError(str(exc)) from exc
    if token:
        backend.api_key = SecretStr(token)
        backend.follow_redirects = False
    if urlsplit(str(backend.target)).scheme.lower() == "https":
        backend.verify = True


class OpenAIBackendArgs(OpenAIHTTPBackendArgs):
    """Arguments du backend OpenAI qui transportent la table des formateurs.

    Le champ privé survit au pickling : chaque worker reconstruit ainsi la même
    chaîne de formateurs que le processus principal.
    """

    _request_handlers: dict[str, type[Any]] = PrivateAttr(default_factory=dict)


class ReasoningChatCompletionsRequestHandler(ChatCompletionsRequestHandler):
    """Formateur natif qui accepte une réponse contenant seulement du raisonnement.

    GuideLLM compte déjà les jetons de raisonnement ; la validation par défaut
    rejette pourtant une réponse dont le texte et les jetons d'usage manquent.
    """

    def format(
        self, data: GenerationRequest, history: Any = None, **kwargs: Any
    ) -> GenerationRequestArguments:
        """Route each turn to the same session without mutating caller headers."""
        arguments = super().format(data, history=history, **kwargs)
        session_id = history[0][0].request_id if history else data.request_id
        headers = dict(arguments.headers or {})
        if session_id and not any(k.lower() == SESSION_AFFINITY_HEADER.lower() for k in headers):
            headers[SESSION_AFFINITY_HEADER] = session_id
            arguments.headers = headers
        return arguments

    def post_validation(self, response: GenerationResponse) -> None:
        """Accepte un raisonnement non vide même si l'usage est omis."""
        reasoning = getattr(response, "reasoning_text", None)
        if isinstance(reasoning, str) and reasoning.strip():
            return
        super().post_validation(response)


class CompatReasoningChatCompletionsRequestHandler(ReasoningChatCompletionsRequestHandler):
    """Variante pour les endpoints qui refusent les champs récents du corps."""

    def format(
        self,
        data: GenerationRequest,
        history: Any = None,
        **kwargs: Any,
    ) -> GenerationRequestArguments:
        """Conserve la charge demandée et renomme seulement le budget legacy.

        Les champs ``ignore_eos``, ``stop`` et ``stream_options`` ne sont plus
        retirés silencieusement : un endpoint qui les refuse échoue explicitement
        au lieu de mesurer une charge différente de celle demandée.
        """
        arguments = super().format(data, history=history, **kwargs)
        body = arguments.body
        if isinstance(body, dict) and "max_completion_tokens" in body:
            body["max_tokens"] = body.pop("max_completion_tokens")
        return arguments


class UniquePrefixChatCompletionsRequestHandler(ChatCompletionsRequestHandler):
    """Formateur qui ajoute un nonce court au premier texte utilisateur."""

    def format(
        self,
        data: GenerationRequest,
        history: Any = None,
        **kwargs: Any,
    ) -> GenerationRequestArguments:
        """Préfixe le premier message utilisateur par un nonce neuf."""
        arguments = super().format(data, history=history, **kwargs)
        _prepend_unique_nonce(arguments.body)
        return arguments


class ReasoningUniquePrefixChatCompletionsRequestHandler(
    ReasoningChatCompletionsRequestHandler,
    UniquePrefixChatCompletionsRequestHandler,
):
    """Combinaison raisonnement natif et préfixe unique."""


class CompatUniquePrefixChatCompletionsRequestHandler(
    CompatReasoningChatCompletionsRequestHandler,
    UniquePrefixChatCompletionsRequestHandler,
):
    """Combinaison compatibilité et préfixe unique."""


class CompatReasoningUniquePrefixChatCompletionsRequestHandler(
    CompatReasoningChatCompletionsRequestHandler,
    UniquePrefixChatCompletionsRequestHandler,
):
    """Combinaison compatibilité, raisonnement et préfixe unique."""


# Alias de lecture : le corpus nomme parfois le qualificatif avant le préfixe.
UniquePrefixReasoningChatCompletionsRequestHandler = (
    ReasoningUniquePrefixChatCompletionsRequestHandler
)
UniquePrefixCompatReasoningChatCompletionsRequestHandler = (
    CompatReasoningUniquePrefixChatCompletionsRequestHandler
)


class UniquePrefixTextCompletionsRequestHandler(TextCompletionsRequestHandler):
    """Formateur ``/v1/completions`` qui rend chaque prompt unique avec un UUID4."""

    def format(
        self,
        data: GenerationRequest,
        history: Any = None,
        **kwargs: Any,
    ) -> GenerationRequestArguments:
        """Préfixe le champ ``prompt`` par un nonce neuf."""
        arguments = super().format(data, history=history, **kwargs)
        _prepend_unique_prompt_nonce(arguments.body)
        return arguments


def _prepend_unique_prompt_nonce(body: Any) -> None:
    """Insère un UUID4 neuf au début de chaque prompt texte d'une requête completion.

    Ne mute jamais une liste de prompts en place afin qu'une liste partagée ou
    rejouée ne reçoive pas plusieurs nonces accumulés.
    """
    if not isinstance(body, dict) or "prompt" not in body:
        return
    prompt = body["prompt"]
    if isinstance(prompt, str):
        body["prompt"] = f"{uuid.uuid4()} {prompt}"
    elif isinstance(prompt, list):
        if any(isinstance(item, str) for item in prompt):
            body["prompt"] = [
                f"{uuid.uuid4()} {item}" if isinstance(item, str) else item for item in prompt
            ]
    elif prompt is None:
        body["prompt"] = str(uuid.uuid4())


def _prepend_unique_nonce(body: Any) -> None:
    """Préfixe le texte en place dans le flux sans modifier les messages source."""
    if not isinstance(body, dict) or not isinstance(messages := body.get("messages"), list):
        return
    for index, message in enumerate(messages):
        if not isinstance(message, dict) or message.get("role") != "user":
            continue
        content = message.get("content")
        nonce = f"[{uuid.uuid4().hex[:8]}] "
        if isinstance(content, str):
            updated = nonce + content
        elif isinstance(content, list):
            updated = content.copy()
            for position, part in enumerate(content):
                if (
                    isinstance(part, dict)
                    and part.get("type") == "text"
                    and isinstance(part.get("text"), str)
                ):
                    updated[position] = {**part, "text": nonce + part["text"]}
                    break
            else:
                continue
        else:
            continue
        body["messages"] = messages.copy()
        body["messages"][index] = {**message, "content": updated}
        return


def resolve_request_handlers(
    supports_standard_body: bool,
    unique_prompt_prefix: bool = False,
) -> dict[str, type[Any]]:
    """Renvoie la table des formateurs adaptée à la capacité observée.

    :param supports_standard_body: résultat de la sonde d'amendements.
    :param unique_prompt_prefix: le dataset interdit tout préfixe partagé.
    """
    if unique_prompt_prefix:
        handler = (
            ReasoningUniquePrefixChatCompletionsRequestHandler
            if supports_standard_body
            else CompatReasoningUniquePrefixChatCompletionsRequestHandler
        )
        return {
            CHAT_COMPLETIONS_REQUEST_TYPE: handler,
            COMPLETIONS_REQUEST_TYPE: UniquePrefixTextCompletionsRequestHandler,
        }
    handler = (
        ReasoningChatCompletionsRequestHandler
        if supports_standard_body
        else CompatReasoningChatCompletionsRequestHandler
    )
    return {CHAT_COMPLETIONS_REQUEST_TYPE: handler}


def attach_request_handlers(
    configuration: Any,
    dataset: Dataset | None = None,
    supports_standard_body: bool = True,
    **aliases: Any,
) -> Any:
    """Attache la table des formateurs au backend d'une configuration GuideLLM.

    ``configuration`` peut être un :class:`BenchmarkScenario`, ses arguments de
    backend, ou l'arbre ``spec`` brut. La fonction renvoie l'objet reçu pour
    rester composable dans les appelants.
    """
    configuration = aliases.pop("guidellm_configuration", configuration)
    configuration = aliases.pop("config", configuration)
    dataset = aliases.pop("workload", dataset)
    supports_standard_body = aliases.pop("supports_body", supports_standard_body)
    supports_standard_body = aliases.pop("probe_accepted", supports_standard_body)
    if aliases:
        unknown = ", ".join(sorted(aliases))
        raise TypeError(f"arguments inconnus pour attach_request_handlers : {unknown}")

    if isinstance(dataset, bool) and supports_standard_body is True:
        supports_standard_body = dataset
        dataset = None

    unique_prefix = bool(dataset.unique_prompt_prefix) if dataset is not None else False
    handlers = resolve_request_handlers(
        bool(supports_standard_body),
        unique_prompt_prefix=unique_prefix,
    )

    backend = _backend_of(configuration)
    if backend is None:
        raise ValueError("configuration GuideLLM sans backend à décorer")
    if isinstance(backend, dict):
        backend["_request_handlers"] = handlers
    else:
        _configure_endpoint_auth(backend)
        backend._request_handlers = handlers
    return configuration


def _backend_of(configuration: Any) -> Any:
    """Extrait l'objet backend d'un scénario, de ses arguments ou d'un dict."""
    if configuration is None:
        return None
    if isinstance(configuration, dict):
        spec = configuration.get("spec", configuration)
        if isinstance(spec, dict):
            return spec.get("backend")
        return None
    spec = getattr(configuration, "spec", None)
    if spec is not None:
        return getattr(spec, "backend", None)
    return getattr(configuration, "backend", configuration)


class HandlerOverrideOpenAIHTTPBackend(OpenAIHTTPBackend):
    """Backend OpenAI qui applique la table de formateurs portée par ses args.

    Sans cette sous-classe, GuideLLM recréerait ses formateurs natifs dans
    chaque worker et les chaînes compat/unique-prefix disparaîtraient.
    """

    def __init__(self, arguments: OpenAIHTTPBackendArgs):
        # GuideLLM resolves dotted sub-benchmark overrides into a fresh backend
        # after ``attach_request_handlers`` ran. Re-apply origin-bound auth at
        # this final construction boundary so an override cannot move a bearer
        # token to another target or re-enable redirects.
        _configure_endpoint_auth(arguments)
        super().__init__(arguments)
        self._compacting = False

    async def process_startup(self) -> None:
        await super().process_startup()
        install_dag_history_compaction()
        self._compacting = True

    async def process_shutdown(self) -> None:
        try:
            await super().process_shutdown()
        finally:
            if self._compacting:
                self._compacting = False
                restore_dag_history_compaction()

    async def _prepare_resolve_request(
        self,
        request: GenerationRequest,
        history: list[tuple[GenerationRequest, GenerationResponse | None]] | None = None,
    ) -> tuple[Any, GenerationRequestArguments, dict[str, Any]]:
        """Prépare la requête en injectant les formateurs attachés."""
        request_path = self._args.api_routes.get(self._args.request_format)
        if request_path is None:
            raise ValueError(f"Unsupported request format '{self._args.request_format}'")

        overrides = getattr(self._args, "_request_handlers", None)
        request_handler = OpenAIRequestHandlerFactory.create(
            self._args.request_format,
            handler_overrides=overrides,
        )
        arguments: GenerationRequestArguments = request_handler.format(
            data=request,
            history=history,
            model=(await self.default_model()),
            stream=self._args.stream,
            extras=self._args.extras,
            max_tokens=self._args.max_tokens,
            server_history=self._args.server_history,
            multiturn_reasoning=self._args.multiturn_reasoning,
        )

        request_url = f"{self._args.target}/{request_path}"
        request_files = (
            {
                key: tuple(value) if isinstance(value, list) else value
                for key, value in arguments.files.items()
            }
            if arguments.files
            else None
        )
        deep_filter(arguments.body or {}, lambda _, value: value is not None)
        request_json = arguments.body if not request_files else None
        request_data = arguments.body if request_files else None

        request_kwargs: dict[str, Any] = {
            "url": request_url,
            "method": arguments.method or "POST",
            "params": arguments.params,
            "headers": self._build_headers(arguments.headers),
            "json": request_json,
            "data": request_data,
            "files": request_files,
        }
        return request_handler, arguments, request_kwargs


# Le remplacement est volontairement global : GuideLLM résout le backend par
# son registre, y compris dans les workers issus de ``spawn``.
Backend.registry = Backend.registry or {}
Backend.registry["openai_http"] = HandlerOverrideOpenAIHTTPBackend


def backend_override_is_installed() -> bool:
    """Indique si le registre GuideLLM pointe vers le backend décoré."""
    registry = Backend.registry
    if registry is None:
        return False
    return registry.get("openai_http") is HandlerOverrideOpenAIHTTPBackend


def _handler_for(body: Any) -> Any:
    """Petit utilitaire de diagnostic : formateur effectivement attaché."""
    if isinstance(body, dict):
        return body.get("_request_handlers")
    return cast(Any, getattr(body, "_request_handlers", None))
