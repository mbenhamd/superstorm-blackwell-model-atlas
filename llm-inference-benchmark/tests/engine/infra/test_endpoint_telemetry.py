"""Offline contract checks for engine telemetry and cache control."""

import logging
import math
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import Mock

import httpx
import pytest
from pydantic import ValidationError

from apps.engine.infra import endpoint_telemetry as telemetry
from apps.engine.infra.endpoint_telemetry import (
    EngineTelemetrySnapshot,
    LevelServerTelemetry,
    ServerTelemetrySidecar,
    compute_telemetry_delta,
    flush_prefix_cache,
    parse_prometheus_telemetry,
    scrape_engine_telemetry,
)

TARGET = "https://service.example"


@pytest.fixture(autouse=True)
def telemetry_log(monkeypatch: pytest.MonkeyPatch) -> Mock:
    log = Mock()
    monkeypatch.setattr(telemetry, "logger", log)
    return log


@pytest.fixture(autouse=True)
def isolate_http(monkeypatch: pytest.MonkeyPatch) -> None:
    def reject_network(*args: object, **kwargs: object) -> None:
        pytest.fail("Tests require an HTTP mock")

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", reject_network)
    monkeypatch.delenv("BENCH_ENDPOINT_API_KEY", raising=False)
    monkeypatch.delenv("BENCH_ENDPOINT_AUTH_ORIGIN", raising=False)


def test_sum_counters_average_gauges_and_prefer_current_names_even_at_zero() -> None:
    snapshot = parse_prometheus_telemetry(
        r"""
        # TYPE vllm:spec_decode_num_accepted_tokens_total counter
        vllm:spec_decode_num_accepted_tokens_total{model="a\"} b",worker="0"} 2e1 1234
        vllm:spec_decode_num_accepted_tokens_total{model="c\\d"} 5
        vllm:spec_decode_num_drafts_total 10
        vllm:prefix_cache_hits_total{worker="0"} 0
        vllm:gpu_prefix_cache_hits_total 100
        vllm:gpu_prefix_cache_queries_total{worker="0"} 80
        vllm:gpu_prefix_cache_queries_total{worker="1"} 20
        sglang:spec_accept_length{worker="0"} 2
        sglang:spec_accept_length{worker="1"} 3
        sglang:cache_hit_rate 0.25
        sglang:cache_hit_rate 0.75
        """
    )
    assert snapshot == EngineTelemetrySnapshot(25, 10, 2.5, 0, 100, 0.5)


def test_ignore_unknown_malformed_and_nonfinite_samples_without_inventing_zeros() -> None:
    snapshot = parse_prometheus_telemetry(
        """
        # HELP sglang:spec_accept_length unavailable
        sglang:spec_accept_length_other 123
        sglang:spec_accept_length{worker="incomplete} 8
        sglang:spec_accept_length not-a-number
        sglang:cache_hit_rate NaN
        vllm:prefix_cache_hits_total +Inf
        vllm:prefix_cache_queries_total 1e308
        vllm:prefix_cache_queries_total 1e308
        vllm:spec_decode_num_drafts_total -Inf
        """
    )
    assert snapshot == EngineTelemetrySnapshot()


def test_delta_prefers_interval_counters_to_rolling_gauges() -> None:
    before = EngineTelemetrySnapshot(100, 40, 4, 60, 200, 0.8)
    after = EngineTelemetrySnapshot(106, 44, 5, 61, 204, 0.9)
    assert compute_telemetry_delta(before, after) == LevelServerTelemetry(2.5, 0.25)
    zero = EngineTelemetrySnapshot(100, 42, 4, 60, 201, 0.8)
    assert compute_telemetry_delta(before, zero) == LevelServerTelemetry(1.0, 0.0)


def test_missing_snapshots_use_only_final_gauges() -> None:
    counters = EngineTelemetrySnapshot(6, 2, None, 50, 100)
    gauges = EngineTelemetrySnapshot(spec_accept_length_gauge=2.0, prefix_cache_hit_rate_gauge=0.0)
    assert compute_telemetry_delta(None, counters) == LevelServerTelemetry()
    assert compute_telemetry_delta(gauges, None) == LevelServerTelemetry()
    assert compute_telemetry_delta(None, gauges) == LevelServerTelemetry(2.0, 0.0)
    assert compute_telemetry_delta(counters, gauges) == LevelServerTelemetry(2.0, 0.0)


@pytest.mark.parametrize(
    "after",
    [
        EngineTelemetrySnapshot(2, 5, None, 50, 101),
        EngineTelemetrySnapshot(10, 2, None, 51, 100),
        EngineTelemetrySnapshot(10, 1, None, 51, 99),
        EngineTelemetrySnapshot(10, math.inf, None, 75, 110),
        EngineTelemetrySnapshot(spec_accept_length_gauge=-2, prefix_cache_hit_rate_gauge=1.1),
        EngineTelemetrySnapshot(
            spec_accept_length_gauge=math.inf, prefix_cache_hit_rate_gauge=math.nan
        ),
    ],
)
def test_reset_empty_and_invalid_intervals_stay_missing(after: EngineTelemetrySnapshot) -> None:
    before = EngineTelemetrySnapshot(6, 2, None, 51, 100)
    assert compute_telemetry_delta(before, after) == LevelServerTelemetry()


def test_reset_with_gauges_preserves_only_the_independent_acceptance_gauge() -> None:
    before = EngineTelemetrySnapshot(10, 8, None, 100, 200)
    after = EngineTelemetrySnapshot(1, 1, 3.5, 10, 20, 0.5)
    assert compute_telemetry_delta(before, after) == LevelServerTelemetry(3.5, None)


def test_invalid_hit_rate_preserves_acceptance_and_does_not_get_clamped() -> None:
    before = parse_prometheus_telemetry(
        "vllm:gpu_prefix_cache_hits_total 20\nvllm:gpu_prefix_cache_queries_total 50"
    )
    after = parse_prometheus_telemetry(
        "vllm:prefix_cache_hits_total 26\nvllm:prefix_cache_queries_total 55\n"
        "vllm:gpu_prefix_cache_queries_total 75\nsglang:spec_accept_length 2.5"
    )
    assert before.prefix_cache_hits_total == 20
    assert after.prefix_cache_queries_total == 55
    assert compute_telemetry_delta(before, after) == LevelServerTelemetry(2.5, None)


def _worker(worker: str, numerator: int | str, denominator: int | str) -> str:
    return (
        f'vllm:prefix_cache_hits_total{{worker="{worker}"}} {numerator}\n'
        f'vllm:prefix_cache_queries_total{{worker="{worker}"}} {denominator}\n'
        f'vllm:spec_decode_num_accepted_tokens_total{{worker="{worker}"}} {numerator}\n'
        f'vllm:spec_decode_num_drafts_total{{worker="{worker}"}} {denominator}\n'
    )


@pytest.mark.parametrize(
    ("before", "after"),
    [
        (_worker("a", 10, 20), _worker("b", 20, 40)),
        (_worker("a", 10, 20), _worker("a", 20, 40) + _worker("b", 20, 40)),
        (_worker("a", 10, 20) + _worker("b", 5, 10), _worker("a", 30, 60)),
        # A reset and an impossible increment can be hidden by another worker.
        (_worker("a", 10, 20) + _worker("b", 10, 20), _worker("a", 1, 2) + _worker("b", 30, 60)),
        (_worker("a", 10, 20) + _worker("b", 10, 20), _worker("a", 11, 20) + _worker("b", 20, 60)),
        (_worker("a", 1, 2), _worker("a", 2, 4) + _worker("a", 3, 5)),
    ],
)
def test_incomparable_worker_counters_stay_missing(before: str, after: str) -> None:
    assert (
        compute_telemetry_delta(
            parse_prometheus_telemetry(before), parse_prometheus_telemetry(after)
        )
        == LevelServerTelemetry()
    )


def test_matched_workers_allow_idle_series_and_label_reordering_without_exposing_labels() -> None:
    first = _worker("a", 10, 20) + _worker("b", 20, 40) + _worker("c", 1, 2)
    last = _worker("c", 1, 2) + _worker("b", 22, 46) + _worker("a", 11, 24)
    before = parse_prometheus_telemetry(first.replace("{", '{model="example",'))
    after = parse_prometheus_telemetry(last.replace("}", ',model="example"}'))
    measured = compute_telemetry_delta(before, after)
    assert measured == LevelServerTelemetry(1.3, 0.3)
    for text in (
        repr(before),
        repr(after),
        ServerTelemetrySidecar({"4": measured}).model_dump_json(),
    ):
        assert "worker" not in text and "example" not in text


@pytest.mark.parametrize("bad", ["NaN", "inf", "unknown", "1_0", "-1", "1e500"])
def test_a_malformed_counter_on_both_scrapes_cannot_create_a_partial_result(bad: str) -> None:
    invalid = _worker("b", bad, 20)
    before = parse_prometheus_telemetry(_worker("a", 10, 20) + invalid)
    after = parse_prometheus_telemetry(_worker("a", 12, 24) + invalid)
    assert compute_telemetry_delta(before, after) == LevelServerTelemetry()


def test_reject_unmatched_numerator_and_denominator_but_keep_independent_metric() -> None:
    before = _worker("a", 10, 20) + 'vllm:prefix_cache_queries_total{worker="b"} 10'
    after = _worker("a", 12, 24) + 'vllm:prefix_cache_queries_total{worker="b"} 14'
    assert compute_telemetry_delta(
        parse_prometheus_telemetry(before), parse_prometheus_telemetry(after)
    ) == LevelServerTelemetry(1.5, None)


def test_consistent_legacy_counters_work_but_mixed_or_changed_aliases_do_not() -> None:
    first, last = _worker("a", 10, 20), _worker("a", 12, 24)
    before = parse_prometheus_telemetry(first.replace("prefix_cache", "gpu_prefix_cache"))
    after = parse_prometheus_telemetry(last.replace("prefix_cache", "gpu_prefix_cache"))
    assert compute_telemetry_delta(before, after) == LevelServerTelemetry(1.5, 0.5)
    assert compute_telemetry_delta(
        before, parse_prometheus_telemetry(last)
    ) == LevelServerTelemetry(1.5, None)
    mixed = [
        parse_prometheus_telemetry(text.replace("prefix_cache_hits", "gpu_prefix_cache_hits"))
        for text in (first, last)
    ]
    assert compute_telemetry_delta(mixed[0], mixed[1]) == LevelServerTelemetry(1.5, None)


def test_exclude_invalid_gauges_before_averaging() -> None:
    snapshot = parse_prometheus_telemetry(
        "sglang:spec_accept_length -2\nsglang:spec_accept_length 2.5\n"
        "sglang:cache_hit_rate 1.1\nsglang:cache_hit_rate -1\nsglang:cache_hit_rate 0.25"
    )
    assert compute_telemetry_delta(None, snapshot) == LevelServerTelemetry(2.5, 0.25)


def test_sidecar_round_trip_preserves_explicit_zero_and_missing_values() -> None:
    levels = ServerTelemetrySidecar({"4": LevelServerTelemetry(None, 0.0)})
    payload = levels.model_dump_json(exclude_none=True)
    assert payload == '{"4":{"prefix_cache_hit_rate":0.0}}'
    assert ServerTelemetrySidecar.model_validate_json(payload) == levels


@pytest.mark.parametrize(
    "fields",
    [
        {"prefix_cache_hit_rate": True},
        {"prefix_cache_hit_rate": 1.1},
        {"spec_decode_mean_acceptance_length": "1.5"},
        {"spec_decode_mean_acceptance_length": -1},
        {"spec_decode_mean_acceptance_length": math.inf},
        {"other": 1},
    ],
)
def test_sidecar_rejects_invalid_measurements(fields: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        ServerTelemetrySidecar.model_validate({"8": fields})


@pytest.mark.parametrize(
    ("runtime", "family", "path"),
    [
        ("vllm-v1.2.3-sglang", "vllm", "/reset_prefix_cache"),
        ("SGLang-v1.2.3", "sglang", "/flush_cache"),
        ("QVAC-Grid", "qvac-grid", "/flush_cache"),
    ],
)
def test_reset_uses_engine_route_and_preserves_service_path(
    runtime: str, family: str, path: str
) -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(204)

    assert telemetry.engine_family_of(runtime) == family
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        assert flush_prefix_cache(f"{TARGET}/route/v1/", runtime, timeout_s=2.0, client=client)
        assert not client.is_closed
    (request,) = requests
    assert request.method == "POST"
    assert request.url == f"{TARGET}/route{path}"
    assert request.extensions["timeout"]["read"] == 2.0
    assert "Authorization" not in request.headers


@pytest.mark.parametrize("runtime", [None, "unknown", "", "mistralai/vllm", "other-v1.2.3-vllm"])
def test_unknown_engines_make_no_cache_request(runtime: str) -> None:
    assert telemetry.engine_family_of(runtime) == "unknown"
    assert not flush_prefix_cache(TARGET, runtime)


def test_authenticated_scrape_uses_only_the_pinned_origin(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "example")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", TARGET)

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "GET"
        assert request.url == f"{TARGET}/metrics"
        assert request.headers["Authorization"] == "Bearer example"
        assert request.extensions["timeout"]["read"] == 10.0
        return httpx.Response(200, text="vllm:prefix_cache_queries_total 10")

    owned = httpx.Client(transport=httpx.MockTransport(handler))
    monkeypatch.setattr(telemetry, "_build_http_client", lambda *_: owned)
    assert scrape_engine_telemetry("https://other.example") is None
    assert not flush_prefix_cache(TARGET, "vllm", ssl_verify=False)
    assert scrape_engine_telemetry(f"{TARGET}/") == EngineTelemetrySnapshot(
        prefix_cache_queries_total=10
    )
    assert owned.is_closed


def test_https_bearer_never_uses_an_injected_transport(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "example")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", TARGET)
    with httpx.Client(verify=False) as client:
        assert scrape_engine_telemetry(TARGET, client=client) is None
        assert not flush_prefix_cache(TARGET, "vllm", client=client)


def test_loopback_bearer_requires_pinned_origin(monkeypatch: pytest.MonkeyPatch) -> None:
    target = "http://127.0.0.1:8000"
    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "example")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", target)

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["Authorization"] == "Bearer example"
        return httpx.Response(204)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        assert flush_prefix_cache(target, "vllm", client=client)
        assert not flush_prefix_cache("http://127.0.0.1:9000", "vllm", client=client)


def test_borrowed_client_does_not_forward_defaults() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.query == b""
        assert not {"authorization", "cookie", "x-api-key"}.intersection(request.headers)
        return httpx.Response(200)

    with httpx.Client(
        transport=httpx.MockTransport(handler),
        auth=("example", "example"),
        headers={"X-Api-Key": "example"},
        cookies={"session": "example"},
        params={"key": "example"},
    ) as client:
        assert scrape_engine_telemetry(TARGET, client=client) == EngineTelemetrySnapshot()
        assert flush_prefix_cache(TARGET, "sglang", client=client)


@pytest.mark.parametrize("status", [200, 503, None])
def test_http_logs_are_private_only_for_the_active_request(
    caplog: pytest.LogCaptureFixture, status: int | None
) -> None:
    caplog.set_level(logging.DEBUG, logger="httpcore")
    caplog.set_level(logging.INFO, logger="httpx")
    http_log = logging.getLogger("httpx")
    previous = list(http_log.filters)

    def handler(request: httpx.Request) -> httpx.Response:
        logging.getLogger("httpcore.connection").debug("connecting to %s", request.url.host)
        logging.getLogger("httpcore.http11").debug("headers: detail-marker")
        with ThreadPoolExecutor(max_workers=1) as pool:
            pool.submit(http_log.info, "unrelated request").result()
        if status is None:
            raise httpx.ReadTimeout(str(request.url), request=request)
        return httpx.Response(status)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        scrape_engine_telemetry(TARGET, client=client)
    assert http_log.filters == previous
    http_log.info("other activity")
    assert "unrelated request" in caplog.text and "other activity" in caplog.text
    assert "service.example" not in caplog.text and "detail-marker" not in caplog.text


def test_oversized_stream_never_yields_partial_measurements(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(telemetry, "MAX_METRICS_BYTES", 32)

    class OversizedStream(httpx.SyncByteStream):
        closed = False

        def __iter__(self) -> Iterator[bytes]:
            yield b"sglang:cache_hit_rate 0.5\n"
            yield b"sglang:cache_hit_rate 0.2\n"
            pytest.fail("The reader must stop at the size limit")

        def close(self) -> None:
            self.closed = True

    stream = OversizedStream()
    transport = httpx.MockTransport(lambda request: httpx.Response(200, stream=stream))
    with httpx.Client(transport=transport) as client:
        assert scrape_engine_telemetry(TARGET, client=client) is None
        assert stream.closed


@pytest.mark.parametrize("status", [307, 401, 503])
def test_http_errors_and_redirects_do_not_interrupt_a_level(status: int) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.host == "service.example"
        return httpx.Response(status, headers={"Location": "https://other.example"})

    with httpx.Client(transport=httpx.MockTransport(handler), follow_redirects=True) as client:
        assert not flush_prefix_cache(TARGET, "vllm", client=client)
        assert scrape_engine_telemetry(TARGET, client=client) is None


def test_owned_client_closes_and_redacts_timeout(
    monkeypatch: pytest.MonkeyPatch, telemetry_log: Mock
) -> None:
    def timeout(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout(f"failure-detail {request.url}", request=request)

    client = httpx.Client(transport=httpx.MockTransport(timeout))
    monkeypatch.setattr(telemetry, "_build_http_client", lambda *_: client)
    assert scrape_engine_telemetry(TARGET) is None
    assert client.is_closed
    telemetry_log.warning.assert_called_once()
    assert TARGET not in str(telemetry_log.warning.call_args)
    assert "failure-detail" not in str(telemetry_log.warning.call_args)


def test_only_http_200_is_a_snapshot() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(202, text="sglang:spec_accept_length 2.5")

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        assert scrape_engine_telemetry(TARGET, client=client) is None
    assert not flush_prefix_cache(TARGET, "vllm", client=client)


@pytest.mark.parametrize("timeout", [0.0, -1.0, math.nan, math.inf])
def test_invalid_timeouts_make_no_request(timeout: float) -> None:
    assert scrape_engine_telemetry(TARGET, timeout_s=timeout) is None
    assert not flush_prefix_cache(TARGET, "vllm", timeout_s=timeout)


def test_missing_ca_bundle_never_retries_without_tls_verification(tmp_path: Path) -> None:
    ca = str(tmp_path / "missing.pem")
    assert scrape_engine_telemetry(TARGET, ssl_verify=ca) is None
    assert not flush_prefix_cache(TARGET, "sglang", ssl_verify=ca)


@pytest.mark.parametrize(
    "target",
    [
        None,
        "",
        "/v1",
        "file:///v1",
        "https://[",
        "https://service.example:99999",
        f"{TARGET}?q=1",
        "https://user@service.example",
        f"{TARGET}#fragment",
        f"{TARGET}\\path",
    ],
)
def test_invalid_target_makes_no_request(target: str) -> None:
    assert scrape_engine_telemetry(target) is None
    assert not flush_prefix_cache(target, "vllm")
