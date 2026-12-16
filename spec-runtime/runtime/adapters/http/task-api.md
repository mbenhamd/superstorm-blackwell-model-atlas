[API decision](../../../adr/0002-public-api.md) · [Admission](../../../specifications/serving.md) · [Profile bindings](profiles.csv) · [Task semantics](../../lib/schema/task-contracts.md) · [Backpressure](../../lib/replica/backpressure.md)

# Nine inference operations under one version prefix

These are proposals. **No profile is enabled by this repository.** `GET /v1/models` lists authorized and currently available aliases. An empty list means no eligible model for this caller. The benchmark must also find the requested alias. Keep the compatibility response narrow. The deployment catalog separately binds profile IDs, revisions, limits and negotiated schemas. A list of names cannot describe all input combinations. The discovery handler resolves eligible publications under the same authority as admission. It must not enumerate the profile fixture file.

## Seven core operations

| Transport and path | Request | Result and finality | Candidate profiles |
| --- | --- | --- | --- |
| `POST /v1/chat/completions` | JSON with ordered messages, tools and explicitly allowed media | A complete answer or ordered server-sent events with finish reason and end marker. Preserve tool argument order and cancellation. | G01–G11, M01–M03 |
| `POST /v1/embeddings` | JSON text items, role and embedding model | One indexed dense vector per item in the requested space. Preserve duplicates, order, dimensions and truncation policy. | E01 |
| `POST /v1/audio/transcriptions` | Multipart file, model and language | Final transcript after flush. Negotiate segmentation, silence and timing precision. Never infer word times. | S01, S02 |
| `POST /v1/documents` | Bounded multipart page and declared output profile | Synchronous typed page result. O01 returns ordered lines and polygons in a named frame. O03 provides text only. An empty page is still a page. | O01, O03 |
| `POST /v1/encode` | JSON with ordered, bounded text or image inputs and named heads | Return requested heads and per-item provenance. Preserve ragged offsets for token vectors, lexical indices and declared late-interaction scoring. | E02–E04 |
| `POST /v1/rerank` | JSON query and ordered candidate passages | One scalar per original passage index in a declared score space. Specify tie order and score normalization. | E05 |
| `WebSocket /v1/transcribe` | Acknowledged bidirectional session with ordered audio | Provisional replacements, final segments and one terminal event. | S03 |

The first three paths target existing client formats. The other four use Sillage contracts. A shared path such as `/v1/rerank` does not imply matching request fields or score semantics. The [profile matrix](profiles.csv) assigns every core profile to a candidate route or a nonpublic disposition. It is not a serving allowlist.

## Two generation operations and video management

A multimodal chat request can describe a boat in a photograph. A generation request can create the photograph or a clip with sound. Use the [media bindings](generation.csv) and [lifetime protocol](../../../rfc/0004-media-jobs.md) for the latter.

| Method and route | Client request | Proposed success |
| --- | --- | --- |
| `POST /v1/images/generations` | I02, Qwen-Image. One prompt in JSON. | HTTP 200 with a bounded PNG in `data[0].b64_json`. Decode the entire result. |
| `POST /v1/videos` | V02, MiniMax H3. A multipart prompt and a scoped idempotency key. | HTTP 202 after durable acceptance. The returned ID starts tracking. |
| `GET /v1/videos/{id}` | Inspect a job. | An authorized current status, with digest and length for a complete file. |
| `GET /v1/videos/{id}/content` | Download a completed job. | A complete MP4 verified on the client, with synchronized stereo sound. |
| `POST /v1/videos/{id}/cancel` | Request cancellation. | The serialized winner. A completed job remains completed. |

There are nine inference operations, one discovery operation and three management operations. These are proposed bindings. The [upstream comparison](../../../bench/visual-serving.md) identifies differences in request formats, deletion and cancellation.

## Cases with no public binding

| Profile | Why it stays closed | Evidence needed to reconsider |
| --- | --- | --- |
| M04 | The model consumes discrete acoustic codes with text. A waveform upload would change its meaning. | Validate the code vocabulary, feature provenance, placement and a separate typed client contract. |
| X01 | OCR followed by embedding is a composition. The parent must join by page and span even if results arrive in reverse order. | Test sealed page membership, both stage versions, ordered reconstruction and cancellation across handoff. |
| O02 | A multipage layout can revise a prior block. The layout reader is unresolved. | A specialist control and a qualified continuation or complete bounded result. |
| S04 | The duration-aware speech reader is unbound. | A specialist control, duration trace and qualified reader. |
| I01, V01 | The FLUX and Wan profiles exercise controlled numerical examples. | Define and qualify a separate [service contract](../../../adr/0004-visual-generation.md) before considering a public route. |

Export 21 remains on strict import hold. G09 and M01 also mention a different candidate, export 20. A clean index for 20 cannot release 21.

## Proposed ranking fixture

For the E05 fixture, bind an alias to the exact pair-scoring revision and return an indexed list sorted by descending score. Break ties by ascending original index. A client must preserve duplicates. These illustrative bodies are a design example. The synthetic scores do not estimate model quality.

```json
{"model":"rank-demo","query":"Which room?","documents":["Archive","Room B","Archive"]}
```

```json
{"results":[{"index":1,"score":0.9},{"index":0,"score":0.2},{"index":2,"score":0.2}]}
```

Reject a non-finite score, missing index, duplicate index or a result with an unnegotiated normalization. The [contract fixture](../../../tests/check_serving.py) also checks an empty chat result and truncated terminal events.

## Live speech protocol proposal

Negotiate `sillage.stt.v1` at upgrade. The client sends an open record with profile, codec, sample rate, channel count, language and revision mode. The service validates them, supplies session identity and limits, and acknowledges before any audio. Reject an unsupported setting before accepting media. Each bounded binary frame carries the next sequence number and a source sample interval. Check length and clock continuity. Reject gaps unless an explicit discontinuity has been accepted.

Server events identify the session, channel, source interval, event sequence and replacement base. A new provisional revision may replace only its declared current base. A final segment freezes that interval. End of input flushes pending state and yields final spans followed by a distinct end, including for silence. Cancel or disconnect closes input and requests cancellation of outstanding work. Do not treat a broken connection as successful completion. The first protocol version has no implicit resume. A reconnect starts a new session.

## Errors and installation tests

Reject malformed inputs, unknown or ambiguous profiles, unavailable backends, capacity exhaustion and illegal outputs distinctly. Before any bytes, return an appropriate typed error. After publication starts, use the negotiated terminal error or an incomplete transport outcome. Bound output bytes and elements before serialization. Retry only when repeat safety and exposure are known. Maintain separate committed and observed cursors.

Exercise actual client versions against both a direct test service and the installed gateway. Test media limits, binary frames, buffering, slow readers, deadlines, cancellation propagation, stale route generations and one terminal outcome. Keep unsupported routes private. Deploy document jobs only after a durable job owner and status contract exist. Do not export prompts, images, waveforms or user identifiers in metrics.

## Before exposing a path

Check the [pinned route comparison](../../../bench/engine-controls.md), [result examples](acceptance.md), [policy boundaries](cache-policy.md) and [installed trial plan](../../../rfc/0003-client-validation.md). A path name or a complete schema row alone cannot qualify a client.
