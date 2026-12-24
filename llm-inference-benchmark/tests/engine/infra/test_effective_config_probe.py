from __future__ import annotations

from unittest.mock import Mock

from apps.engine.infra import effective_config_probe


def response(payload: object, status_code: int = 200) -> Mock:
    result = Mock(status_code=status_code)
    result.json.return_value = payload
    return result


def test_compare_reads_models_and_sglang_info_without_returning_raw_payload(monkeypatch) -> None:
    payloads = {
        "/v1/models": {"data": [{"id": "m", "max_model_len": 8192, "tensor_parallel_size": 8}]},
        "/server_info": {
            "dtype": "fp8",
            "speculative_algorithm": "eagle",
            "secret": "do-not-return",
        },
        "/get_server_info": {"speculative_num_steps": 5, "speculative_attention_backend": "triton"},
    }
    monkeypatch.setattr(effective_config_probe.endpoint_probe, "_request_kwargs", lambda _: {})

    def get(url, **kwargs):
        return response(payloads[next(path for path in payloads if url.endswith(path))])

    monkeypatch.setattr(effective_config_probe.requests, "get", get)

    report = effective_config_probe.compare_effective_config(
        "http://sut:8000",
        effective_config_probe.ExpectedEffectiveConfig(
            max_model_len=8192,
            kv_cache_dtype="fp8",
            tensor_parallel_size=8,
            speculative_method="eagle",
            speculative_depth=5,
            speculative_attention="triton",
        ),
    )

    assert report.available is True
    assert report.checks["kv_cache_dtype"].status == "unknown"
    assert {check.status for name, check in report.checks.items() if name != "kv_cache_dtype"} == {
        "match"
    }
    assert "secret" not in repr(report)


def test_unknown_does_not_match_and_redirects_are_disabled(monkeypatch) -> None:
    calls = []
    monkeypatch.setattr(effective_config_probe.endpoint_probe, "_request_kwargs", lambda _: {})

    def get(url, **kwargs):
        calls.append((url, kwargs))
        return response({"data": []}) if url.endswith("/v1/models") else response({}, 404)

    monkeypatch.setattr(effective_config_probe.requests, "get", get)
    report = effective_config_probe.compare_effective_config(
        "http://sut:8000",
        effective_config_probe.ExpectedEffectiveConfig(max_model_len=8192),
    )
    assert report.checks["max_model_len"].status == "unknown"
    assert all(call[1]["timeout"] == 5 for call in calls)


def test_multiple_models_require_a_filter_and_conflicts_are_unknown(monkeypatch) -> None:
    monkeypatch.setattr(effective_config_probe.endpoint_probe, "_request_kwargs", lambda _: {})
    payload = {
        "data": [
            {"id": "a", "max_model_len": 8192},
            {"id": "b", "max_model_len": 4096},
        ]
    }
    monkeypatch.setattr(
        effective_config_probe.requests,
        "get",
        lambda url, **kwargs: response(payload),
    )

    unfiltered = effective_config_probe.compare_effective_config(
        "http://sut:8000",
        effective_config_probe.ExpectedEffectiveConfig(max_model_len=8192),
    )
    assert unfiltered.checks["max_model_len"].status == "unknown"

    filtered = effective_config_probe.compare_effective_config(
        "http://sut:8000",
        effective_config_probe.ExpectedEffectiveConfig(model="b", max_model_len=4096),
    )
    assert filtered.checks["max_model_len"].status == "match"


def test_dtype_does_not_establish_kv_dtype_and_numeric_types_are_strict(monkeypatch) -> None:
    monkeypatch.setattr(effective_config_probe.endpoint_probe, "_request_kwargs", lambda _: {})
    payload = {"dtype": "fp8", "max_model_len": True}
    monkeypatch.setattr(
        effective_config_probe.requests,
        "get",
        lambda url, **kwargs: response(payload),
    )
    report = effective_config_probe.compare_effective_config(
        "http://sut:8000",
        effective_config_probe.ExpectedEffectiveConfig(kv_cache_dtype="fp8", max_model_len=1),
    )
    assert report.checks["kv_cache_dtype"].status == "unknown"
    assert report.checks["max_model_len"].status == "unknown"


def test_invalid_origin_is_unavailable_without_leaking_error(monkeypatch) -> None:
    def reject(_: str):
        raise effective_config_probe.endpoint_probe.EndpointProbeError("secret origin")

    monkeypatch.setattr(effective_config_probe.endpoint_probe, "_request_kwargs", reject)
    report = effective_config_probe.compare_effective_config(
        "http://sut:8000",
        effective_config_probe.ExpectedEffectiveConfig(max_model_len=8192),
    )
    assert report.available is False
    assert report.checks["max_model_len"].status == "unknown"
    assert "secret origin" not in repr(report)


def test_server_info_is_not_used_outside_a_unique_model_scope(monkeypatch) -> None:
    monkeypatch.setattr(effective_config_probe.endpoint_probe, "_request_kwargs", lambda _: {})
    payloads = {
        "/v1/models": {"data": [{"id": "other"}]},
        "/server_info": {"max_model_len": 8192},
        "/get_server_info": {"max_model_len": 8192},
    }
    monkeypatch.setattr(
        effective_config_probe.requests,
        "get",
        lambda url, **kwargs: response(
            payloads[next(path for path in payloads if url.endswith(path))]
        ),
    )
    report = effective_config_probe.compare_effective_config(
        "http://sut:8000",
        effective_config_probe.ExpectedEffectiveConfig(model="wanted", max_model_len=8192),
    )
    assert report.checks["max_model_len"].status == "unknown"


def test_server_info_alone_cannot_pass_when_models_are_unavailable(monkeypatch) -> None:
    monkeypatch.setattr(effective_config_probe.endpoint_probe, "_request_kwargs", lambda _: {})

    def get(url, **kwargs):
        if url.endswith("/v1/models"):
            return response({}, 503)
        return response({"max_model_len": 8192})

    monkeypatch.setattr(effective_config_probe.requests, "get", get)
    report = effective_config_probe.compare_effective_config(
        "http://sut:8000",
        effective_config_probe.ExpectedEffectiveConfig(model="wanted", max_model_len=8192),
    )
    assert report.checks["max_model_len"].status == "unknown"


def test_multi_model_server_attributes_cannot_be_attributed_by_filter(monkeypatch) -> None:
    def get(url, **kwargs):
        if url.endswith("/v1/models"):
            return response({"data": [{"id": "wanted"}, {"id": "other"}]})
        return response({"tensor_parallel_size": 4})

    monkeypatch.setattr(effective_config_probe.requests, "get", get)
    report = effective_config_probe.compare_effective_config(
        "http://127.0.0.1:8000",
        effective_config_probe.ExpectedEffectiveConfig(model="wanted", tensor_parallel_size=4),
    )
    assert report.checks["tensor_parallel_size"].status == "unknown"
