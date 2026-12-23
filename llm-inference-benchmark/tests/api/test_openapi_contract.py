"""Contrat de schéma OpenAPI de la console.

Le jeu d'opérations est volontairement inline : aucun artefact doré à
régénérer, la liste est la spécification publique de l'API.
"""

from __future__ import annotations

from apps.api.main import create_app

PUBLIC_OPERATIONS = frozenset(
    {
        ("GET", "/api/meta"),
        ("GET", "/api/snapshot"),
        ("GET", "/api/datasets"),
        ("GET", "/api/sustainable-page"),
        ("POST", "/api/deployment-config"),
        ("POST", "/api/sustainable-assessment"),
        ("GET", "/api/compare-page"),
        ("POST", "/api/comparison-series"),
        ("GET", "/api/intelligence-page"),
        ("GET", "/api/dataset-champions"),
        ("GET", "/api/models"),
        ("GET", "/api/model-card/{key}"),
        ("GET", "/api/new-benchmark-page"),
        ("GET", "/api/bench-manifest-inspect"),
        ("GET", "/api/campaign-profiles"),
        ("GET", "/api/campaign-plan"),
        ("GET", "/api/bench-cards"),
        ("GET", "/api/bench-cards/{id}"),
        ("POST", "/api/bench-cards"),
        ("POST", "/api/bench-cards/{id}/move"),
        ("POST", "/api/bench-cards/{id}/flags"),
        ("POST", "/api/bench-cards/{id}/cancel"),
        ("POST", "/api/bench-cards/{id}/requeue"),
        ("POST", "/api/bench-cards/{id}/garage"),
        ("DELETE", "/api/bench-cards/{id}"),
    }
)


def _operations() -> set[tuple[str, str]]:
    schema = create_app().openapi()
    return {
        (method.upper(), path)
        for path, operations in schema["paths"].items()
        for method in operations
        if method.lower() in {"get", "post", "put", "patch", "delete"}
    }


def test_openapi_operation_set_matches_public_contract() -> None:
    assert _operations() == set(PUBLIC_OPERATIONS)


def test_openapi_has_no_hidden_public_operations() -> None:
    assert len(PUBLIC_OPERATIONS) == 25
    assert len(_operations()) == len(PUBLIC_OPERATIONS)
