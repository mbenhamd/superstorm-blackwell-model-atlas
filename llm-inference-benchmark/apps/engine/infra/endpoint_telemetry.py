"""Optional prefix-cache resets and serving-engine measurements for a ladder level.

An injected client supplies trusted transport and hooks. HTTPS bearer requests
require an owned client because a borrowed client's TLS policy is opaque.
"""

import logging
import math
import os
import re
import ssl
from collections.abc import Generator
from contextlib import closing, contextmanager, nullcontext
from contextvars import ContextVar
from dataclasses import dataclass, field
from threading import Lock
from typing import Final, Literal
from urllib.parse import urlsplit

import httpx
from loguru import logger
from pydantic import BaseModel, ConfigDict, Field, RootModel, field_validator

from apps.engine.infra.endpoint_probe import EndpointProbeError, endpoint_token
from apps.engine.models.run_identity import engine_family_of as parse_runtime_engine_family

EngineFamily = Literal["vllm", "sglang", "qvac-grid", "unknown"]
SERVER_TELEMETRY_SIDECAR_FILENAME: Final = "server_telemetry.json"
VLLM_FLUSH_CACHE_PATH: Final = "/reset_prefix_cache"
SGLANG_FLUSH_CACHE_PATH: Final = "/flush_cache"
METRICS_PATH: Final = "/metrics"
DEFAULT_TELEMETRY_TIMEOUT_SECONDS: Final = 10.0
HTTP_OK_STATUS: Final = 200
MAX_METRICS_BYTES: Final = 8 * 1024 * 1024

VLLM_SPEC_ACCEPTED_METRIC: Final = "vllm:spec_decode_num_accepted_tokens_total"
VLLM_SPEC_DRAFTS_METRIC: Final = "vllm:spec_decode_num_drafts_total"
SGLANG_SPEC_ACCEPT_LENGTH_METRIC: Final = "sglang:spec_accept_length"
VLLM_PREFIX_CACHE_HITS_METRIC: Final = "vllm:prefix_cache_hits_total"
VLLM_LEGACY_PREFIX_CACHE_HITS_METRIC: Final = "vllm:gpu_prefix_cache_hits_total"
VLLM_PREFIX_CACHE_QUERIES_METRIC: Final = "vllm:prefix_cache_queries_total"
VLLM_LEGACY_PREFIX_CACHE_QUERIES_METRIC: Final = "vllm:gpu_prefix_cache_queries_total"
SGLANG_CACHE_HIT_RATE_METRIC: Final = "sglang:cache_hit_rate"
TRACKED_PROMETHEUS_METRICS: Final = frozenset(
    {
        VLLM_SPEC_ACCEPTED_METRIC,
        VLLM_SPEC_DRAFTS_METRIC,
        SGLANG_SPEC_ACCEPT_LENGTH_METRIC,
        VLLM_PREFIX_CACHE_HITS_METRIC,
        VLLM_LEGACY_PREFIX_CACHE_HITS_METRIC,
        VLLM_PREFIX_CACHE_QUERIES_METRIC,
        VLLM_LEGACY_PREFIX_CACHE_QUERIES_METRIC,
        SGLANG_CACHE_HIT_RATE_METRIC,
    }
)

# Labels can contain spaces, closing braces, escaped quotes and backslashes.
_METRIC_NAME: Final = re.compile(r"[a-zA-Z_:][a-zA-Z0-9_:]*")
PROMETHEUS_SAMPLE_PATTERN: Final = re.compile(
    r'(?:\{((?:[^}"\\]|"(?:\\.|[^"\\])*")*)\})?'
    r"\s+([+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)"
    r"(?:\s+[+-]?[0-9]+)?$"
)
_LABEL_PATTERN: Final = re.compile(r'\s*([a-zA-Z_]\w*)\s*=\s*"((?:\\["\\n]|[^"\\])*)"\s*(?:,|$)')
_GAUGES: Final = {SGLANG_SPEC_ACCEPT_LENGTH_METRIC, SGLANG_CACHE_HIT_RATE_METRIC}
type _Labels = tuple[tuple[str, str], ...]
type _Series = dict[_Labels, float]


@dataclass(frozen=True, slots=True)
class _CounterPair:
    """Matched numerator and denominator values, ordered by canonical label set."""

    metric: str
    values: tuple[tuple[_Labels, float, float], ...] = field(repr=False)


@dataclass(frozen=True, slots=True)
class EngineTelemetrySnapshot:
    """Aggregated counters and rolling gauges from a single scrape."""

    spec_accepted_tokens_total: float | None = None
    spec_drafts_total: float | None = None
    spec_accept_length_gauge: float | None = None
    prefix_cache_hits_total: float | None = None
    prefix_cache_queries_total: float | None = None
    prefix_cache_hit_rate_gauge: float | None = None
    _spec_pair: _CounterPair | None = field(default=None, repr=False, compare=False, kw_only=True)
    _cache_pair: _CounterPair | None = field(default=None, repr=False, compare=False, kw_only=True)


class LevelServerTelemetry(BaseModel):
    """Optional server measurements for a single level. Cache hits are a fraction."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True, allow_inf_nan=False)

    spec_decode_mean_acceptance_length: float | None = Field(default=None, ge=0)
    prefix_cache_hit_rate: float | None = Field(default=None, ge=0)

    def __init__(
        self,
        /,
        spec_decode_mean_acceptance_length: float | None = None,
        prefix_cache_hit_rate: float | None = None,
        **extra: object,
    ) -> None:
        # Preserve the positional constructor of the original database record.
        super().__init__(
            spec_decode_mean_acceptance_length=spec_decode_mean_acceptance_length,
            prefix_cache_hit_rate=prefix_cache_hit_rate,
            **extra,
        )

    @field_validator("prefix_cache_hit_rate")
    @classmethod
    def _check_fraction(cls, value: float | None) -> float | None:
        if value is not None and value > 1:
            raise ValueError("prefix_cache_hit_rate must be a fraction")
        return value


class ServerTelemetrySidecar(RootModel[dict[str, LevelServerTelemetry]]):
    """Map each stringified concurrency to the measurements for that level."""

    model_config = ConfigDict(frozen=True, strict=True, allow_inf_nan=False)


def engine_family_of(runtime_version: str) -> EngineFamily:
    """Prefer the parsed engine name so a flavour cannot override its protocol."""
    if not isinstance(runtime_version, str):
        return "unknown"
    normalized = (parse_runtime_engine_family(runtime_version) or runtime_version).lower()
    if "qvac" in normalized:
        return "qvac-grid"
    if "sglang" in normalized:
        return "sglang"
    if "mistralai" in normalized:
        return "unknown"
    if "vllm" in normalized:
        return "vllm"
    return "unknown"


def flush_prefix_cache(
    target_url: str,
    runtime_version: str,
    *,
    ssl_verify: str | bool = True,
    timeout_s: float = DEFAULT_TELEMETRY_TIMEOUT_SECONDS,
    client: httpx.Client | None = None,
) -> bool:
    """Request a cache reset for a supported engine. Only HTTP 2xx indicates success."""
    family = engine_family_of(runtime_version)
    if family == "vllm":
        path = VLLM_FLUSH_CACHE_PATH
    elif family in ("sglang", "qvac-grid"):
        path = SGLANG_FLUSH_CACHE_PATH
    else:
        return False
    result = _send_best_effort_request(
        "POST", target_url, path, ssl_verify=ssl_verify, timeout_s=timeout_s, client=client
    )
    return result is not None


def scrape_engine_telemetry(
    target_url: str,
    *,
    ssl_verify: str | bool = True,
    timeout_s: float = DEFAULT_TELEMETRY_TIMEOUT_SECONDS,
    client: httpx.Client | None = None,
) -> EngineTelemetrySnapshot | None:
    """Return no snapshot when the endpoint fails to serve its metrics."""
    text = _send_best_effort_request(
        "GET", target_url, METRICS_PATH, ssl_verify=ssl_verify, timeout_s=timeout_s, client=client
    )
    return parse_prometheus_telemetry(text) if text is not None else None


def _normalize_base_url(target_url: str) -> str:
    """Keep the deployment path, stripping only a terminal OpenAI API version."""
    if not isinstance(target_url, str) or any(
        char.isspace() or ord(char) < 32 or char in "\\?#" for char in target_url
    ):
        raise ValueError("Invalid endpoint URL")
    target = urlsplit(target_url)
    if (
        target.scheme not in {"https", "http"}
        or not target.hostname
        or target.username is not None
        or target.port == 0
    ):
        raise ValueError("Invalid endpoint URL")
    path = target.path.rstrip("/").removesuffix("/v1").rstrip("/")
    return target._replace(path=path).geturl()


def _build_http_client(ssl_verify: str | bool, timeout_s: float) -> httpx.Client:
    """Use the benchmark worker's trust roots unless an explicit CA file was supplied."""
    if ssl_verify is True:
        ssl_verify = os.getenv("REQUESTS_CA_BUNDLE") or os.getenv("SSL_CERT_FILE") or True
    verify = (
        ssl.create_default_context(cafile=ssl_verify) if isinstance(ssl_verify, str) else ssl_verify
    )
    return httpx.Client(verify=verify, timeout=timeout_s, follow_redirects=False, trust_env=False)


# Filters on a parent logger do not run for records propagated by children.
_HTTP_LOGGERS = (
    "httpx",
    "httpcore",
    "httpcore.connection",
    "httpcore.http11",
    "httpcore.http2",
    "httpcore.proxy",
    "httpcore.socks",
)
_IN_TELEMETRY = ContextVar("in_endpoint_telemetry", default=False)
_FILTER_LOCK = Lock()
_filter_users = 0


def _show_other_requests(record: logging.LogRecord) -> bool:
    return not _IN_TELEMETRY.get()


@contextmanager
def _private_transport_logs() -> Generator[None]:
    """Keep URLs and transport details private only within this request's context."""
    global _filter_users
    with _FILTER_LOCK:
        if not _filter_users:
            for name in _HTTP_LOGGERS:
                logging.getLogger(name).addFilter(_show_other_requests)
        _filter_users += 1
    token = _IN_TELEMETRY.set(True)
    try:
        yield
    finally:
        _IN_TELEMETRY.reset(token)
        with _FILTER_LOCK:
            _filter_users -= 1
            if not _filter_users:
                for name in _HTTP_LOGGERS:
                    logging.getLogger(name).removeFilter(_show_other_requests)


def _send_best_effort_request(
    method: Literal["GET", "POST"],
    target_url: str,
    path: str,
    *,
    ssl_verify: str | bool,
    timeout_s: float,
    client: httpx.Client | None,
) -> str | None:
    """Return metrics text, an empty string on successful reset, or None on failure."""
    if not isinstance(timeout_s, (int, float)) or not math.isfinite(timeout_s) or timeout_s <= 0:
        return None
    if client is not None and client.is_closed:
        return None
    try:
        url = _normalize_base_url(target_url) + path
        token = endpoint_token(url)
        if token and (ssl_verify is False or (client is not None and url.startswith("https://"))):
            return None
        headers = {"Accept-Encoding": "identity"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        # A supplied client owns its transport. Never inherit its headers, query
        # parameters, cookies or authentication for a different endpoint.
        request = httpx.Request(
            method, url, headers=headers, extensions={"timeout": httpx.Timeout(timeout_s).as_dict()}
        )
        context = (
            nullcontext(client) if client is not None else _build_http_client(ssl_verify, timeout_s)
        )
        with (
            _private_transport_logs(),
            context as session,
            closing(
                session.send(request, auth=None, follow_redirects=False, stream=True)
            ) as response,
        ):
            if not response.is_success:
                logger.warning("Telemetry {} returned HTTP {}", method, response.status_code)
                return None
            if method == "POST":
                return ""
            if response.status_code != HTTP_OK_STATUS:
                return None
            # Bound the uncompressed payload before parsing. Never use a truncated scrape.
            if response.headers.get("content-encoding", "identity").lower() != "identity":
                return None
            if int(response.headers.get("content-length", "0")) > MAX_METRICS_BYTES:
                return None
            body = bytearray()
            for chunk in response.iter_bytes():
                if len(body) + len(chunk) > MAX_METRICS_BYTES:
                    return None
                body.extend(chunk)
            return body.decode("utf-8")
    except (EndpointProbeError, httpx.HTTPError, httpx.InvalidURL, OSError, ValueError) as error:
        logger.warning("Telemetry {} failed ({})", method, type(error).__name__)
        return None


def _parse_sample(line: str, offset: int) -> tuple[_Labels, float] | None:
    sample = PROMETHEUS_SAMPLE_PATTERN.match(line, offset)
    if sample is None:
        return None
    try:
        value = float(sample[2])
    except ValueError:
        return None
    if not math.isfinite(value) or value < 0:
        return None
    text = (sample[1] or "").strip()
    labels: dict[str, str] = {}
    pos = 0
    while pos < len(text):
        label = _LABEL_PATTERN.match(text, pos)
        if label is None or label[1] in labels:
            return None
        labels[label[1]] = label[2]
        pos = label.end()
    return tuple(sorted(labels.items())), value


def _match_series(counters: dict[str, _Series], numerator: str, denominator: str) -> _CounterPair:
    top = counters.get(numerator, {})
    bottom = counters.get(denominator, {})
    if top.keys() != bottom.keys():
        return _CounterPair(numerator, ())
    return _CounterPair(numerator, tuple((key, top[key], bottom[key]) for key in sorted(top)))


def parse_prometheus_telemetry(metrics_text: str) -> EngineTelemetrySnapshot:
    """Keep counter labels in memory for matching and average valid rolling gauges."""
    counters: dict[str, _Series] = {}
    invalid: set[str] = set()
    gauges: dict[str, list[float]] = {}
    for raw in metrics_text.splitlines():
        line = raw.strip()
        match = _METRIC_NAME.match(line)
        if not match or (name := match[0]) not in TRACKED_PROMETHEUS_METRICS:
            continue
        sample = _parse_sample(line, match.end())
        if name in _GAUGES:
            if sample and (name != SGLANG_CACHE_HIT_RATE_METRIC or sample[1] <= 1):
                gauges.setdefault(name, []).append(sample[1])
            continue
        values = counters.setdefault(name, {})
        if sample is None or sample[0] in values:
            # A malformed or repeated counter could hide a worker in both snapshots.
            invalid.add(name)
        else:
            values[sample[0]] = sample[1]
    for name in invalid:
        counters[name] = {}

    def counter(name: str, legacy: str = "") -> float | None:
        values = counters.get(name, counters.get(legacy))
        return _finite_or_none(sum(values.values())) if values else None

    def gauge(name: str) -> float | None:
        values = gauges.get(name)
        return _finite_or_none(sum(values) / len(values)) if values else None

    # Never join a current hit counter with a legacy query counter or vice versa.
    cache_names = (VLLM_PREFIX_CACHE_HITS_METRIC, VLLM_PREFIX_CACHE_QUERIES_METRIC)
    if not any(name in counters for name in cache_names):
        cache_names = (
            VLLM_LEGACY_PREFIX_CACHE_HITS_METRIC,
            VLLM_LEGACY_PREFIX_CACHE_QUERIES_METRIC,
        )

    return EngineTelemetrySnapshot(
        spec_accepted_tokens_total=counter(VLLM_SPEC_ACCEPTED_METRIC),
        spec_drafts_total=counter(VLLM_SPEC_DRAFTS_METRIC),
        spec_accept_length_gauge=gauge(SGLANG_SPEC_ACCEPT_LENGTH_METRIC),
        prefix_cache_hits_total=counter(
            VLLM_PREFIX_CACHE_HITS_METRIC, VLLM_LEGACY_PREFIX_CACHE_HITS_METRIC
        ),
        prefix_cache_queries_total=counter(
            VLLM_PREFIX_CACHE_QUERIES_METRIC, VLLM_LEGACY_PREFIX_CACHE_QUERIES_METRIC
        ),
        prefix_cache_hit_rate_gauge=gauge(SGLANG_CACHE_HIT_RATE_METRIC),
        _spec_pair=_match_series(counters, VLLM_SPEC_ACCEPTED_METRIC, VLLM_SPEC_DRAFTS_METRIC),
        _cache_pair=_match_series(counters, *cache_names),
    )


def _finite_or_none(value: float | None) -> float | None:
    return value if value is not None and math.isfinite(value) else None


def _compute_counter_ratio(
    before_numerator: float | None,
    after_numerator: float | None,
    before_denominator: float | None,
    after_denominator: float | None,
    *,
    before_pair: _CounterPair | None,
    after_pair: _CounterPair | None,
    fraction: bool = False,
    gauge_fallback: float | None = None,
) -> float | None:
    if (
        before_numerator is None
        or after_numerator is None
        or before_denominator is None
        or after_denominator is None
    ):
        return _finite_or_none(gauge_fallback)
    # Manually constructed aggregate snapshots represent a single unnamed series.
    before = before_pair or _CounterPair("", (((), before_numerator, before_denominator),))
    after = after_pair or _CounterPair("", (((), after_numerator, after_denominator),))
    if before.metric != after.metric or len(before.values) != len(after.values):
        return None
    numerator = denominator = 0.0
    for (old_key, old_n, old_d), (new_key, new_n, new_d) in zip(
        before.values, after.values, strict=True
    ):
        if old_key != new_key or not (0 <= old_n <= new_n and 0 <= old_d <= new_d):
            return None
        delta_n, delta_d = new_n - old_n, new_d - old_d
        if delta_d == 0 and delta_n != 0:
            return None
        if fraction and (old_n > old_d or delta_n > delta_d):
            return None
        numerator += delta_n
        denominator += delta_d
    if denominator <= 0 or not math.isfinite(denominator):
        return None
    return _finite_or_none(numerator / denominator)


def compute_telemetry_delta(
    before: EngineTelemetrySnapshot | None,
    after: EngineTelemetrySnapshot | None,
) -> LevelServerTelemetry:
    """Use counter changes over a level or the final rolling gauges where available."""
    if after is None:
        return LevelServerTelemetry()
    before = before or EngineTelemetrySnapshot()
    accepted_per_draft = _compute_counter_ratio(
        before.spec_accepted_tokens_total,
        after.spec_accepted_tokens_total,
        before.spec_drafts_total,
        after.spec_drafts_total,
        before_pair=before._spec_pair,
        after_pair=after._spec_pair,
    )
    # Each draft step also emits one target token. The gauge already includes it.
    acceptance = (
        1.0 + accepted_per_draft
        if accepted_per_draft is not None
        else _finite_or_none(after.spec_accept_length_gauge)
    )
    hit_rate = _compute_counter_ratio(
        before.prefix_cache_hits_total,
        after.prefix_cache_hits_total,
        before.prefix_cache_queries_total,
        after.prefix_cache_queries_total,
        before_pair=before._cache_pair,
        after_pair=after._cache_pair,
        fraction=True,
        gauge_fallback=after.prefix_cache_hit_rate_gauge,
    )
    # A bad sample in one series must not discard an independent valid measurement.
    if acceptance is not None and acceptance < 0:
        acceptance = None
    if hit_rate is not None and not 0 <= hit_rate <= 1:
        hit_rate = None
    return LevelServerTelemetry(
        spec_decode_mean_acceptance_length=acceptance,
        prefix_cache_hit_rate=hit_rate,
    )
