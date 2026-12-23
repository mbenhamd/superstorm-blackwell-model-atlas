---
name: s3-model-serving
description: Retrieve pinned objects from an S3-compatible store with integrity checks and no embedded credentials or endpoints.
---

# S3 object retrieval

This repository may read a dataset or a model asset from an explicitly
configured S3-compatible store. It does not bake an endpoint, bucket,
credential or serving target into source, images or docs.

## Configuration

Use `ProjectSettings` (`apps/engine/settings.py`) and the aliases it declares:

- `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION` (default `us-east-1`);
- access key: `MINIO_ACCESSKEY`, `S3_ACCESS_KEY` or `AWS_ACCESS_KEY_ID`;
- secret key: `MINIO_SECRETKEY`, `S3_SECRET_KEY` or `AWS_SECRET_ACCESS_KEY`;
- optional CA bundle: `AWS_CA_BUNDLE`.

Values come from the process environment or a local `.env`; never from a
committed file. A missing endpoint or bucket is a configuration error. Do not
print a resolved secret or a signed URL.

## Retrieval contract

`apps/engine/infra/s3_fetcher.py` implements a SigV4 GET with:

- an immutable key and a required SHA-256 pin, plus optional ETag and size
  pins;
- streaming to a temporary file, verification, then an atomic rename;
- `S3FetchError` on any mismatch or HTTP failure;
- no partial file published on failure.

Use the fetcher; do not add a second S3 client. Record the SHA-256 pin for
every new object and the ETag and size when the store supplies them. Test a
wrong ETag, a wrong digest and a truncated body.

## Dry-run and verification

1. Validate the endpoint, bucket and key shape without downloading.
2. Download to a temporary directory, verify the pins, and report the size and
   digest.
3. Only after verification, publish to the configured cache path.
4. If the object is absent, report `unknown`; do not fall back to a different
   bucket, a public mirror or a neighbouring artifact.

## Serving boundary

A model server may read the verified object, but deployment topology, registry
credentials and cluster targets are outside this repository. Describe the
object interface and the verification result; never a private endpoint.
