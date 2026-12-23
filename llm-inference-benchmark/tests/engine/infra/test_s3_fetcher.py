"""Tests de la récupération S3 signée et épinglée."""

from __future__ import annotations

import hashlib
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import Mock

import pytest
import requests

from apps.engine.infra import s3_fetcher
from apps.engine.infra.s3_fetcher import (
    EMPTY_SHA256,
    S3FetchError,
    fetch_pinned_object,
    sigv4_get_headers,
    verify_pins,
)

ENDPOINT = "http://minio.example:9000"
BUCKET = "bench"
KEY = "models/weights.bin"
ACCESS_KEY = "AKIAIOSFODNN7EXAMPLE"
SECRET_KEY = "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY"
CONTENT = b"poids-de-modele" * 64
CONTENT_SHA256 = hashlib.sha256(CONTENT).hexdigest()
SIGNATURE_NOW = datetime(2024, 5, 17, 12, 34, 56, tzinfo=UTC)
EXPECTED_AUTHORIZATION = (
    "AWS4-HMAC-SHA256 "
    "Credential=AKIAIOSFODNN7EXAMPLE/20240517/us-east-1/s3/aws4_request, "
    "SignedHeaders=host;x-amz-content-sha256;x-amz-date, "
    "Signature=24ff70b1db0aac6e94069de4d780ea63d129233c3c4e75e0bc8accb4601cd46e"
)


class FakeResponse:
    """Faux ``requests.Response`` streamé, sans réseau."""

    def __init__(
        self,
        chunks: list[bytes],
        *,
        status_code: int = 200,
        etag: str | None = None,
        fail_after: int | None = None,
    ) -> None:
        self.status_code = status_code
        self.headers: dict[str, str] = {} if etag is None else {"ETag": etag}
        self.chunk_sizes: list[int | None] = []
        self.closed = False
        self._chunks = chunks
        self._fail_after = fail_after

    def iter_content(self, chunk_size: int | None = None) -> Iterator[bytes]:
        self.chunk_sizes.append(chunk_size)
        for index, chunk in enumerate(self._chunks):
            if self._fail_after is not None and index == self._fail_after:
                raise requests.ConnectionError("flux coupé")
            yield chunk

    def close(self) -> None:
        self.closed = True


class ObservingResponse(FakeResponse):
    """Faux réponse qui observe le répertoire au premier morceau."""

    def __init__(self, directory: Path, destination: Path, chunks: list[bytes]) -> None:
        super().__init__(chunks)
        self._directory = directory
        self._destination = destination
        self.seen: list[Path] = []

    def iter_content(self, chunk_size: int | None = None) -> Iterator[bytes]:
        self.seen = list(self._directory.iterdir())
        yield from super().iter_content(chunk_size=chunk_size)


def _install_response(monkeypatch: pytest.MonkeyPatch, response: FakeResponse) -> Mock:
    get = Mock(return_value=response)
    monkeypatch.setattr(s3_fetcher.requests, "get", get)
    return get


def _fetch(
    destination: Path,
    *,
    ca_bundle: str | Path | None = None,
    expected_etag: str | None = None,
    expected_sha256: str = CONTENT_SHA256,
    expected_size: int | None = len(CONTENT),
) -> Path:
    return fetch_pinned_object(
        endpoint=ENDPOINT,
        bucket=BUCKET,
        key=KEY,
        destination=destination,
        access_key=ACCESS_KEY,
        secret_key=SECRET_KEY,
        ca_bundle=ca_bundle,
        expected_etag=expected_etag,
        expected_sha256=expected_sha256,
        expected_size=expected_size,
    )


def test_sigv4_get_headers_matches_fixed_vector() -> None:
    headers = sigv4_get_headers(
        "minio.example:9000",
        "/bench/models/weights.bin",
        ACCESS_KEY,
        SECRET_KEY,
        now=SIGNATURE_NOW,
    )

    assert headers == {
        "host": "minio.example:9000",
        "x-amz-content-sha256": EMPTY_SHA256,
        "x-amz-date": "20240517T123456Z",
        "Authorization": EXPECTED_AUTHORIZATION,
    }
    assert SECRET_KEY not in repr(headers)


def test_sigv4_get_headers_treats_naive_datetime_as_utc() -> None:
    aware = sigv4_get_headers(
        "minio.example:9000",
        "/bench/models/weights.bin",
        ACCESS_KEY,
        SECRET_KEY,
        now=SIGNATURE_NOW,
    )
    naive = sigv4_get_headers(
        "minio.example:9000",
        "/bench/models/weights.bin",
        ACCESS_KEY,
        SECRET_KEY,
        now=SIGNATURE_NOW.replace(tzinfo=None),
    )

    assert aware == naive


def test_verify_pins_accepts_matching_pins() -> None:
    verify_pins(
        etag='"abc"',
        sha256="empreinte",
        size=3,
        expected_etag="abc",
        expected_sha256="empreinte",
        expected_size=3,
    )


def test_verify_pins_accepts_uppercase_sha256_pin() -> None:
    verify_pins(
        etag=None,
        sha256="empreinte",
        size=3,
        expected_etag=None,
        expected_sha256="EMPREINTE",
        expected_size=3,
    )


def test_verify_pins_accepts_absent_optional_pins() -> None:
    verify_pins(
        etag=None,
        sha256="empreinte",
        size=3,
        expected_etag=None,
        expected_sha256="empreinte",
        expected_size=None,
    )


@pytest.mark.parametrize(
    ("etag", "expected_etag"),
    [
        ('"abc"', "abc"),
        ("abc", '"abc"'),
        ('"abc"', '"abc"'),
        ('  "abc"  ', "abc"),
    ],
)
def test_verify_pins_normalizes_etag_quotes(etag: str, expected_etag: str) -> None:
    verify_pins(
        etag=etag,
        sha256="empreinte",
        size=3,
        expected_etag=expected_etag,
        expected_sha256="empreinte",
        expected_size=3,
    )


def test_verify_pins_rejects_etag_mismatch() -> None:
    with pytest.raises(S3FetchError, match="ETag"):
        verify_pins(
            etag='"autre"',
            sha256="empreinte",
            size=3,
            expected_etag="attendu",
            expected_sha256="empreinte",
            expected_size=3,
        )


def test_verify_pins_rejects_absent_etag_when_expected() -> None:
    with pytest.raises(S3FetchError, match="ETag absent"):
        verify_pins(
            etag=None,
            sha256="empreinte",
            size=3,
            expected_etag="attendu",
            expected_sha256="empreinte",
            expected_size=3,
        )


def test_verify_pins_rejects_sha256_mismatch() -> None:
    with pytest.raises(S3FetchError, match="SHA-256"):
        verify_pins(
            etag=None,
            sha256="obtenu",
            size=3,
            expected_etag=None,
            expected_sha256="attendu",
            expected_size=3,
        )


def test_verify_pins_rejects_size_mismatch() -> None:
    with pytest.raises(S3FetchError, match="taille"):
        verify_pins(
            etag=None,
            sha256="empreinte",
            size=2,
            expected_etag=None,
            expected_sha256="empreinte",
            expected_size=3,
        )


def test_fetch_pinned_object_streams_to_destination(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    response = FakeResponse([CONTENT[:11], CONTENT[11:]], etag='"abc123"')
    get = _install_response(monkeypatch, response)
    destination = tmp_path / "weights.bin"

    result = _fetch(destination, expected_etag="abc123")

    assert result == destination
    assert destination.read_bytes() == CONTENT
    assert [entry.name for entry in tmp_path.iterdir()] == [destination.name]
    assert response.closed is True
    assert response.chunk_sizes == [s3_fetcher.CHUNK_SIZE_BYTES]
    args, kwargs = get.call_args
    assert args[0] == f"{ENDPOINT}/{BUCKET}/{KEY}"
    assert kwargs["stream"] is True
    assert kwargs["timeout"] == s3_fetcher.FETCH_TIMEOUT_SECONDS
    assert kwargs["headers"]["x-amz-content-sha256"] == EMPTY_SHA256
    assert "verify" not in kwargs
    assert SECRET_KEY not in repr(kwargs["headers"])


def test_fetch_builds_path_style_url_without_double_slashes(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    response = FakeResponse([CONTENT])
    get = _install_response(monkeypatch, response)

    fetch_pinned_object(
        endpoint=ENDPOINT + "/",
        bucket="/bench/",
        key="/models/weights.bin",
        destination=tmp_path / "weights.bin",
        access_key=ACCESS_KEY,
        secret_key=SECRET_KEY,
        expected_sha256=CONTENT_SHA256,
        expected_size=len(CONTENT),
    )

    args, _ = get.call_args
    assert args[0] == f"{ENDPOINT}/{BUCKET}/{KEY}"


def test_temp_file_is_created_beside_destination(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    destination = tmp_path / "weights.bin"
    response = ObservingResponse(tmp_path, destination, [CONTENT])
    _install_response(monkeypatch, response)

    _fetch(destination)

    assert len(response.seen) == 1
    temporary = response.seen[0]
    assert temporary.parent == tmp_path
    assert temporary.name.startswith(f".{destination.name}.")
    assert temporary.name.endswith(".part")
    assert not temporary.exists()
    assert destination.read_bytes() == CONTENT


def test_interrupted_stream_removes_temp_and_leaves_no_destination(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    response = FakeResponse([b"debut", b"fin"], fail_after=1)
    _install_response(monkeypatch, response)
    destination = tmp_path / "weights.bin"

    with pytest.raises(S3FetchError, match="interrompu"):
        _fetch(destination)

    assert not destination.exists()
    assert list(tmp_path.iterdir()) == []
    assert response.closed is True


def test_http_error_leaves_no_destination(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    response = FakeResponse([], status_code=404)
    _install_response(monkeypatch, response)

    with pytest.raises(S3FetchError, match="HTTP 404"):
        _fetch(tmp_path / "weights.bin")

    assert list(tmp_path.iterdir()) == []
    assert response.closed is True


def test_transport_error_raises_s3_fetch_error(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    def fail_get(*args: object, **kwargs: object) -> None:
        raise requests.ConnectionError("refus")

    monkeypatch.setattr(s3_fetcher.requests, "get", fail_get)

    with pytest.raises(S3FetchError, match="requête S3 impossible"):
        _fetch(tmp_path / "weights.bin")

    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("as_string", [False, True])
def test_ca_bundle_is_passed_to_verify(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    as_string: bool,
) -> None:
    ca_bundle = tmp_path / "ca.pem"
    ca_bundle.write_text("certificat factice", encoding="utf-8")
    response = FakeResponse([CONTENT])
    get = _install_response(monkeypatch, response)
    bundle: str | Path = str(ca_bundle) if as_string else ca_bundle

    _fetch(tmp_path / "weights.bin", ca_bundle=bundle)

    _, kwargs = get.call_args
    assert kwargs["verify"] == str(ca_bundle)


def test_fetch_rejects_etag_mismatch(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    response = FakeResponse([CONTENT], etag='"autre"')
    _install_response(monkeypatch, response)
    destination = tmp_path / "weights.bin"

    with pytest.raises(S3FetchError, match="ETag"):
        _fetch(destination, expected_etag="attendu")

    assert not destination.exists()
    assert list(tmp_path.iterdir()) == []


def test_fetch_rejects_sha256_mismatch(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    response = FakeResponse([CONTENT])
    _install_response(monkeypatch, response)
    destination = tmp_path / "weights.bin"

    with pytest.raises(S3FetchError, match="SHA-256"):
        _fetch(destination, expected_sha256="0" * 64)

    assert not destination.exists()
    assert list(tmp_path.iterdir()) == []


def test_fetch_rejects_size_mismatch(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    response = FakeResponse([CONTENT])
    _install_response(monkeypatch, response)
    destination = tmp_path / "weights.bin"

    with pytest.raises(S3FetchError, match="taille"):
        _fetch(destination, expected_size=len(CONTENT) + 1)

    assert not destination.exists()
    assert list(tmp_path.iterdir()) == []


def test_failed_fetch_preserves_existing_destination(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    destination = tmp_path / "weights.bin"
    destination.write_bytes(b"ancien contenu")
    response = FakeResponse([CONTENT])
    _install_response(monkeypatch, response)

    with pytest.raises(S3FetchError, match="SHA-256"):
        _fetch(destination, expected_sha256="0" * 64)

    assert destination.read_bytes() == b"ancien contenu"
    assert [entry.name for entry in tmp_path.iterdir()] == [destination.name]
