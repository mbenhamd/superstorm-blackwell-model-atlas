"""Invocation unique de GuideLLM 0.8.1 pour un niveau de benchmark.

Cette couche reste volontairement mince : les appelants (024 pour l'échelle de
concurrence, 029 pour le CLI) choisissent le dataset, attachent les formateurs
de requêtes (020) et fixent le répertoire de sortie. Ici, on prépare ce
répertoire, on active le streaming des données et le bornage mémoire des
conversations, on applique les variables d'environnement demandées, puis on
lance ``benchmark_generative_text``.
"""

from __future__ import annotations

import asyncio
import os
from collections.abc import Generator, Mapping
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from guidellm.benchmark import (
    BenchmarkScenario,
    GenerativeBenchmarksReport,
    benchmark_generative_text,
)
from guidellm.settings import reload_settings
from guidellm.utils.console import Console

from apps.engine.infra.file_loader import (
    guidellm_output_directory,
    pin_guidellm_tokenizer,
)
from apps.engine.infra.guidellm_measurement_window import bounded_measurement_window
from apps.engine.infra.guidellm_multiturn_memory import bounded_multiturn_retention
from apps.engine.infra.guidellm_streaming import streaming_request_loader

__all__ = ["run_guidellm_benchmark"]


def run_guidellm_benchmark(
    configuration: BenchmarkScenario | None = None,
    env_variables: Mapping[str, str] | None = None,
    *,
    console: Console | None = None,
    progress: bool = False,
    **aliases: Any,
) -> GenerativeBenchmarksReport:
    """Exécute un benchmark GuideLLM et renvoie son rapport complet.

    :param configuration: scénario validé, avec backend, données et sorties.
    :param env_variables: variables à poser pendant l'exécution, puis restaurer.
    :param console: console GuideLLM optionnelle.
    :param progress: active le suivi console natif de GuideLLM.
    :return: le :class:`GenerativeBenchmarksReport` produit.
    """
    configuration = aliases.pop("scenario", configuration)
    configuration = aliases.pop("config", configuration)
    env_variables = aliases.pop("environment", env_variables)
    if aliases:
        unknown = ", ".join(sorted(aliases))
        raise TypeError(f"arguments inconnus pour run_guidellm_benchmark : {unknown}")
    if configuration is None:
        raise TypeError("run_guidellm_benchmark exige une configuration GuideLLM")

    pin_guidellm_tokenizer(configuration)
    output_directory = guidellm_output_directory()
    output_directory.mkdir(parents=True, exist_ok=True)
    _point_outputs_at(configuration, output_directory)

    with (
        _temporary_environment(env_variables),
        bounded_measurement_window(),
        streaming_request_loader(),
        bounded_multiturn_retention(),
    ):
        reload_settings()
        report, _ = asyncio.run(
            benchmark_generative_text(
                configuration,
                progress=progress,
                console=console,
            )
        )
    return report


def _set_output_path(output: Any, directory: Path) -> None:
    """Pointe une sortie, modèle ou mapping, vers le répertoire du run."""
    if isinstance(output, Mapping):
        output["path"] = directory
    elif hasattr(output, "path"):
        output.path = directory


def _outputs_in(value: Any) -> list[Any]:
    """Liste les sorties d'une valeur de configuration, liste ou mapping indexé."""
    if isinstance(value, Mapping):
        return [item for item in value.values() if isinstance(item, Mapping)]
    if isinstance(value, (list, tuple)):
        return list(value)
    return []


def _is_indexed_output_path(key: str) -> bool:
    """Reconnaît ``outputs.0.path`` et ``outputs[0].path``."""
    if not key.startswith("outputs"):
        return False
    return key.endswith(".path") and (key.startswith("outputs.") or key.startswith("outputs["))


def _point_outputs_at(configuration: BenchmarkScenario, directory: Path) -> None:
    """Dirige les sorties effectives vers le répertoire du run.

    GuideLLM résout chaque sortie au moment de l'exécution ; sans ce réglage,
    les fichiers atterriraient dans le répertoire courant du processus. La
    configuration globale et les surcharges de chaque sous-benchmark sont
    couvertes, y compris les surcharges indexées ``outputs[0].path``.
    """
    outputs = getattr(getattr(configuration, "spec", None), "outputs", None)
    for output in _outputs_in(outputs):
        _set_output_path(output, directory)

    for override in getattr(configuration, "benchmarks", None) or ():
        if not isinstance(override, Mapping):
            continue
        for key in list(override):
            if not isinstance(key, str):
                continue
            if _is_indexed_output_path(key):
                override[key] = directory
                continue
            if key == "outputs":
                for output in _outputs_in(override[key]):
                    _set_output_path(output, directory)
                continue
            if key.startswith("outputs.") or key.startswith("outputs["):
                value = override[key]
                if isinstance(value, Mapping):
                    _set_output_path(value, directory)


@contextmanager
def _temporary_environment(
    variables: Mapping[str, str] | None,
) -> Generator[None]:
    """Pose des variables d'environnement et restaure l'état précédent."""
    # Requests and HTTPX consult different CA variables. Keep the trust
    # roots identical in the parent and spawned workers for this run only.
    variables = dict(variables or {})
    bundle = variables.get("REQUESTS_CA_BUNDLE") or variables.get("SSL_CERT_FILE")
    bundle = bundle or os.getenv("REQUESTS_CA_BUNDLE") or os.getenv("SSL_CERT_FILE")
    if bundle:
        variables.update(REQUESTS_CA_BUNDLE=bundle, SSL_CERT_FILE=bundle)
    if not variables:
        yield
        return

    previous: dict[str, str | None] = {key: os.environ.get(key) for key in variables}
    try:
        os.environ.update({str(key): str(value) for key, value in variables.items()})
        yield
    finally:
        for key, value in previous.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        reload_settings()
