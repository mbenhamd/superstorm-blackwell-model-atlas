"""Tests de la sonde de disponibilité d'endpoint."""

from unittest.mock import Mock

import pytest
import requests

from apps.engine.infra import endpoint_probe


def test_endpoint_ready_200(monkeypatch: pytest.MonkeyPatch) -> None:
    get = Mock(return_value=Mock(status_code=200))
    monkeypatch.setattr(endpoint_probe.requests, "get", get)

    assert endpoint_probe.endpoint_ready("http://sut:8000") is True
    get.assert_called_once_with("http://sut:8000/v1/models", timeout=10)


def test_endpoint_ready_adds_bearer_header_from_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    get = Mock(return_value=Mock(status_code=200))
    monkeypatch.setattr(endpoint_probe.requests, "get", get)
    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "  secret-value  ")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", "http://127.0.0.1:8000")

    assert endpoint_probe.endpoint_ready("http://127.0.0.1:8000") is True
    get.assert_called_once_with(
        "http://127.0.0.1:8000/v1/models",
        timeout=10,
        allow_redirects=False,
        headers={"Authorization": "Bearer secret-value"},
    )


def test_endpoint_ready_rejects_a_target_outside_the_pinned_auth_origin(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "secret-value")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", "https://trusted.example")

    get = Mock()
    monkeypatch.setattr(endpoint_probe.requests, "get", get)
    assert not endpoint_probe.endpoint_ready("https://other.example")
    assert not endpoint_probe.endpoint_ready("https://trusted.example:bad")
    get.assert_not_called()
    with pytest.raises(endpoint_probe.EndpointProbeError, match="does not match"):
        endpoint_probe.served_model_ids("https://other.example")


def test_endpoint_token_rejects_credentials_over_plain_http_to_external_host(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "secret-value")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", "http://example.test")

    with pytest.raises(endpoint_probe.EndpointProbeError, match="missing or does not match"):
        endpoint_probe.endpoint_token("http://example.test")


@pytest.mark.parametrize("status", [404, 502, 503])
def test_non_200_keeps_waiting(monkeypatch: pytest.MonkeyPatch, status: int) -> None:
    monkeypatch.setattr(
        endpoint_probe.requests,
        "get",
        Mock(return_value=Mock(status_code=status)),
    )

    assert endpoint_probe.endpoint_ready("http://sut:8000") is False


@pytest.mark.parametrize(
    "error",
    [requests.ConnectionError("refus"), requests.Timeout("délai")],
)
def test_transport_errors_keep_waiting(
    monkeypatch: pytest.MonkeyPatch,
    error: requests.RequestException,
) -> None:
    def raise_error(*args: object, **kwargs: object) -> None:
        raise error

    monkeypatch.setattr(endpoint_probe.requests, "get", raise_error)

    assert endpoint_probe.endpoint_ready("http://sut:8000") is False


def test_probe_standard_body_support_posts_amendments(monkeypatch: pytest.MonkeyPatch) -> None:
    post = Mock(return_value=Mock(status_code=200))
    monkeypatch.setattr(endpoint_probe.requests, "post", post)

    body = endpoint_probe.probe_standard_body_support("http://sut:8000", "qwen3-8")

    assert body["stream"] is True
    assert body["stream_options"] == {"include_usage": True}
    args, kwargs = post.call_args
    assert args[0] == "http://sut:8000/v1/chat/completions"
    assert kwargs["timeout"] == 120
    assert "verify" not in kwargs


def test_probe_standard_body_support_rejects_non_200(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        endpoint_probe.requests,
        "post",
        Mock(return_value=Mock(status_code=400)),
    )

    with pytest.raises(endpoint_probe.EndpointProbeError):
        endpoint_probe.probe_standard_body_support("http://sut:8000", "qwen3-8")


def _models_response(payload: object, status_code: int = 200) -> Mock:
    return Mock(status_code=status_code, json=Mock(return_value=payload))


def test_served_model_ids_reads_ids_and_skips_malformed_items(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        endpoint_probe.requests,
        "get",
        Mock(
            return_value=_models_response(
                {"data": [{"id": "gpt2"}, {"id": " qwen "}, {"id": ""}, {}, "broken"]}
            )
        ),
    )

    assert endpoint_probe.served_model_ids("http://sut:8000") == ("gpt2", "qwen")


@pytest.mark.parametrize("payload", [{}, ["not-a-dict"], {"data": None}])
def test_served_model_ids_treats_an_unpublished_list_as_unavailable(
    monkeypatch: pytest.MonkeyPatch,
    payload: object,
) -> None:
    monkeypatch.setattr(
        endpoint_probe.requests, "get", Mock(return_value=_models_response(payload))
    )

    assert endpoint_probe.served_model_ids("http://sut:8000") == ()


@pytest.mark.parametrize("data", ["gpt2", {}, 1, False])
def test_served_model_ids_rejects_a_present_data_field_of_the_wrong_type(
    monkeypatch: pytest.MonkeyPatch,
    data: object,
) -> None:
    monkeypatch.setattr(
        endpoint_probe.requests, "get", Mock(return_value=_models_response({"data": data}))
    )

    with pytest.raises(endpoint_probe.EndpointProbeError, match="data n'est pas une liste"):
        endpoint_probe.served_model_ids("http://sut:8000")


def test_verify_served_model_returns_an_empty_list_as_unverifiable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        endpoint_probe.requests, "get", Mock(return_value=_models_response({"data": []}))
    )

    assert endpoint_probe.verify_served_model("http://sut:8000", "gpt2") == ()


def test_verify_served_model_rejects_an_absent_model(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        endpoint_probe.requests,
        "get",
        Mock(return_value=_models_response({"data": [{"id": "other"}]})),
    )

    with pytest.raises(endpoint_probe.EndpointProbeError, match="absent"):
        endpoint_probe.verify_served_model("http://sut:8000", "gpt2")


@pytest.mark.parametrize("origin", ["", "http://sut:8000/other", "http://user@sut:8000"])
def test_endpoint_auth_requires_an_explicit_origin(origin, monkeypatch):
    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "test-secret")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", origin)
    get = Mock()
    monkeypatch.setattr(endpoint_probe.requests, "get", get)
    with pytest.raises(endpoint_probe.EndpointProbeError):
        endpoint_probe.served_model_ids("http://sut:8000")
    get.assert_not_called()


def test_probes_normalize_trailing_slashes_and_keep_base_path(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    get = Mock(return_value=_models_response({"data": []}))
    post = Mock(return_value=Mock(status_code=200))
    monkeypatch.setattr(endpoint_probe.requests, "get", get)
    monkeypatch.setattr(endpoint_probe.requests, "post", post)
    base = "https://example.test/service///"
    assert endpoint_probe.endpoint_ready(base)
    assert endpoint_probe.served_model_ids(base) == ()
    endpoint_probe.probe_standard_body_support(base, "model")
    assert [c.args[0] for c in get.call_args_list] == ["https://example.test/service/v1/models"] * 2
    assert post.call_args.args[0] == "https://example.test/service/v1/chat/completions"
