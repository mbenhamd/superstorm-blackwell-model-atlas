"""Récupération d'un objet S3 immuable, signé SigV4 et vérifié par épingles."""

from __future__ import annotations

import hashlib
import hmac
import os
import tempfile
from contextlib import suppress
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import quote, urlsplit

import requests

S3_REGION = "us-east-1"
S3_SERVICE = "s3"
SIGNING_ALGORITHM = "AWS4-HMAC-SHA256"
EMPTY_SHA256 = hashlib.sha256(b"").hexdigest()
FETCH_TIMEOUT_SECONDS = 60
CHUNK_SIZE_BYTES = 1024 * 1024
TEMP_SUFFIX = ".part"


class S3FetchError(RuntimeError):
    """Erreur levée lorsqu'un objet S3 ne peut pas être récupéré ou vérifié."""


def _canonical_uri(object_path: str) -> str:
    """Encode le chemin pour l'URL et le canonical request SigV4."""
    return quote(object_path or "/", safe="/-_.~")


def _object_path(bucket: str, key: str, prefix: str = "") -> str:
    """Construit un chemin path-style sans double slash aux jonctions."""
    head = "/".join(part for part in (prefix.strip("/"), bucket.strip("/")) if part)
    tail = key.lstrip("/")
    if head and tail:
        return f"/{head}/{tail}"
    if head:
        return f"/{head}/"
    if tail:
        return f"/{tail}"
    return "/"


def _as_utc(now: datetime | None) -> datetime:
    """Normalise l'horodatage injecté en UTC (un datetime naïf est supposé UTC)."""
    moment = datetime.now(UTC) if now is None else now
    if moment.tzinfo is None:
        return moment.replace(tzinfo=UTC)
    return moment.astimezone(UTC)


def _hmac_sha256(key: bytes, message: str) -> bytes:
    return hmac.new(key, message.encode("utf-8"), hashlib.sha256).digest()


def _signing_key(secret_key: str, date_stamp: str) -> bytes:
    key = _hmac_sha256(f"AWS4{secret_key}".encode(), date_stamp)
    key = _hmac_sha256(key, S3_REGION)
    key = _hmac_sha256(key, S3_SERVICE)
    return _hmac_sha256(key, "aws4_request")


def sigv4_get_headers(
    host: str,
    object_path: str,
    access_key: str,
    secret_key: str,
    now: datetime | None = None,
) -> dict[str, str]:
    """Construit les en-têtes SigV4 déterministes d'un GET S3 sans corps.

    ``now`` permet d'injecter un horodatage UTC pour les vecteurs de test. Le
    secret ne figure jamais dans les en-têtes : seule la signature en dérive.
    """
    moment = _as_utc(now)
    amz_date = moment.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = amz_date[:8]
    canonical_uri = _canonical_uri(object_path)
    canonical_headers = f"host:{host}\nx-amz-content-sha256:{EMPTY_SHA256}\nx-amz-date:{amz_date}\n"
    signed_headers = "host;x-amz-content-sha256;x-amz-date"
    canonical_request = (
        f"GET\n{canonical_uri}\n\n{canonical_headers}\n{signed_headers}\n{EMPTY_SHA256}"
    )
    scope = f"{date_stamp}/{S3_REGION}/{S3_SERVICE}/aws4_request"
    string_to_sign = (
        f"{SIGNING_ALGORITHM}\n{amz_date}\n{scope}\n"
        f"{hashlib.sha256(canonical_request.encode('utf-8')).hexdigest()}"
    )
    signature = hmac.new(
        _signing_key(secret_key, date_stamp),
        string_to_sign.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    authorization = (
        f"{SIGNING_ALGORITHM} Credential={access_key}/{scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )
    return {
        "host": host,
        "x-amz-content-sha256": EMPTY_SHA256,
        "x-amz-date": amz_date,
        "Authorization": authorization,
    }


def _normalize_etag(etag: str | None) -> str | None:
    """Retire les espaces et les guillemets qui entourent un ETag opaque."""
    if etag is None:
        return None
    return etag.strip().strip('"')


def verify_pins(
    *,
    etag: str | None,
    sha256: str,
    size: int,
    expected_etag: str | None,
    expected_sha256: str,
    expected_size: int | None,
) -> None:
    """Vérifie les épingles ETag, SHA-256 et taille d'un objet téléchargé.

    ``expected_etag`` et ``expected_size`` peuvent être absents ; le SHA-256
    reste obligatoire. Toute divergence lève ``S3FetchError``.
    """
    if expected_etag is not None:
        actual_etag = _normalize_etag(etag)
        expected = _normalize_etag(expected_etag)
        if actual_etag is None:
            raise S3FetchError(f"ETag absent de la réponse S3 (attendu {expected!r})")
        if actual_etag != expected:
            raise S3FetchError(f"ETag inattendu: {actual_etag!r} (attendu {expected!r})")
    if sha256.lower() != expected_sha256.lower():
        raise S3FetchError(f"SHA-256 inattendu: {sha256} (attendu {expected_sha256})")
    if expected_size is not None and size != expected_size:
        raise S3FetchError(f"taille inattendue: {size} octets (attendu {expected_size})")


def _request_target(endpoint: str, bucket: str, key: str) -> tuple[str, str, str]:
    """Renvoie l'URL path-style, l'hôte de signature et le chemin canonique."""
    parts = urlsplit(endpoint)
    if parts.scheme not in {"http", "https"} or not parts.netloc:
        raise S3FetchError(f"endpoint S3 invalide: {endpoint!r}")
    prefix = parts.path.rstrip("/")
    object_path = _object_path(bucket, key, prefix)
    url = f"{parts.scheme}://{parts.netloc}{_canonical_uri(object_path)}"
    return url, parts.netloc, object_path


def _create_temp_beside(destination: Path) -> Path:
    """Crée un fichier temporaire unique dans le répertoire de la destination."""
    file_descriptor, name = tempfile.mkstemp(
        dir=destination.parent,
        prefix=f".{destination.name}.",
        suffix=TEMP_SUFFIX,
    )
    os.close(file_descriptor)
    return Path(name)


def fetch_pinned_object(
    *,
    endpoint: str,
    bucket: str,
    key: str,
    destination: str | os.PathLike[str],
    access_key: str,
    secret_key: str,
    ca_bundle: str | os.PathLike[str] | None = None,
    expected_etag: str | None = None,
    expected_sha256: str,
    expected_size: int | None = None,
) -> Path:
    """Télécharge un objet S3 en streaming, vérifie ses épingles puis le publie.

    Le corps est écrit dans un fichier temporaire du répertoire de destination,
    haché au fil de l'eau, puis renommé atomiquement après vérification. Un
    échec supprime le temporaire et laisse la destination intacte.
    """
    destination_path = Path(destination)
    url, host, object_path = _request_target(endpoint, bucket, key)
    headers = sigv4_get_headers(host, object_path, access_key, secret_key)
    try:
        if ca_bundle is None:
            response = requests.get(
                url,
                headers=headers,
                stream=True,
                timeout=FETCH_TIMEOUT_SECONDS,
            )
        else:
            response = requests.get(
                url,
                headers=headers,
                stream=True,
                timeout=FETCH_TIMEOUT_SECONDS,
                verify=os.fspath(ca_bundle),
            )
    except requests.RequestException as exc:
        raise S3FetchError(f"requête S3 impossible: {exc}") from exc

    temp_path: Path | None = None
    try:
        if response.status_code != 200:
            raise S3FetchError(f"réponse S3 inattendue: HTTP {response.status_code}")
        etag = response.headers.get("ETag")
        try:
            temp_path = _create_temp_beside(destination_path)
        except OSError as exc:
            raise S3FetchError(f"fichier temporaire impossible: {exc}") from exc
        digest = hashlib.sha256()
        size = 0
        try:
            with temp_path.open("wb") as handle:
                for chunk in response.iter_content(chunk_size=CHUNK_SIZE_BYTES):
                    if not chunk:
                        continue
                    digest.update(chunk)
                    size += len(chunk)
                    handle.write(chunk)
                handle.flush()
                os.fsync(handle.fileno())
        except Exception as exc:
            raise S3FetchError(f"téléchargement S3 interrompu: {exc}") from exc
        verify_pins(
            etag=etag,
            sha256=digest.hexdigest(),
            size=size,
            expected_etag=expected_etag,
            expected_sha256=expected_sha256,
            expected_size=expected_size,
        )
        try:
            os.replace(temp_path, destination_path)
        except OSError as exc:
            raise S3FetchError(f"renommage atomique impossible: {exc}") from exc
        temp_path = None
        return destination_path
    finally:
        with suppress(Exception):
            response.close()
        if temp_path is not None:
            with suppress(OSError):
                temp_path.unlink(missing_ok=True)
