# HTTP task-result acceptance proposal

Status — operational proposal. `CLIENT-01` remains **UNKNOWN**. This fixture
defines client-side semantic checks, but does not claim that a client, gateway,
or worker has been tested. It adds no frozen wire fields.

## Scope and admission

This fixture covers the seven core inference operations. [`GET /v1/models`](task-api.md) is discovery.
The [visual cases](../../../rfc/0004-media-jobs.md) have separate receipt, file and lifetime checks. A non-empty authorized alias is necessary before a request is
selected. An empty or ambiguous result is a fail-closed “not available” state.
The selected alias, operation, profile and response schema must agree with the
publication binding before media or stream bytes are accepted. The [CSV profile
matrix](profiles.csv) is a test catalogue, not a serving allowlist.

The acceptance fixture names all 28 core profiles. It exercises at least
one typed result for each operation and keeps the remaining profiles in the
catalogue so that a route/schema swap cannot silently reduce coverage.

| Operation | Typed acceptance cases |
| --- | --- |
| `POST /v1/chat/completions` | G01 and M01 have different input schemas. A decoded text stream needs useful content, a finish reason and one end |
| `POST /v1/embeddings` | E01 one dense vector per ordered input, including duplicates |
| `POST /v1/audio/transcriptions` | S01 final transcript after flush, partial transcript is not final |
| `POST /v1/documents` | O01 lines with polygons and named frame, O03 text-only result |
| `POST /v1/encode` | E02 requested multiple heads, E03 ragged offsets, E04 ordered provenance |
| `POST /v1/rerank` | E05 score per original passage index, including duplicate passages |
| `WebSocket /v1/transcribe` | S03 open/ACK before audio, provisional replacement, final and one end |

## Semantic checks and fail-closed cases

Clients should validate the result semantics before marking a request
successful. A chat stream may contain partial content, but must end with one
finish reason and one terminal end marker. Truncation, duplicate end markers,
or content after end are incomplete. A speech session must acknowledge the
negotiated open record before media, apply replacements only to their declared
base, freeze final intervals, and emit one terminal event. Silence still gets a
flush/final/end decision. A disconnect is not success.

Embeddings are indexed dense vectors. Preserve input order and duplicates and
reject a head-set or ragged result. Encoding is different. Named requested
heads, per-item provenance, and (for E03) validated ragged offsets are part of
the result. Ranking scores refer to original passage indices. Every index must
occur once, duplicates in the input remain distinct, and non-finite or
unnegotiated scores fail. For the [E05 example](task-api.md), sort by descending score, then by ascending original index. Two identical passages with score 0.8 must keep the order 0, 1. OCR O01 requires ordered lines, polygons, and a named
coordinate frame. O03 is text-only and must not be upgraded to coordinates.

The standalone [fixture](../../../tests/check_task_results.py) is deliberately
synthetic. It models one source interval for speech and individual decoded properties for other operations. Its negative cases cover cross-route/schema swaps, missing or extra
terminal events, ACK ordering, duplicate ranking indices, and OCR/embedding
shape confusion. It can be used as a pre-admission contract screen. It cannot
qualify a model, establish performance, or prove direct/gateway
interoperability.

## Evidence boundary

Record any future client/gateway run separately under `CLIENT-01`. Do not turn
this fixture’s passing output into an observation. A profile remains closed
until its exact artifact, processor, route, schema, gateway path, limits,
correctness evidence, and publication generation are independently bound.
