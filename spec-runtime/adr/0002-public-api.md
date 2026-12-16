[Home](../README.md) · [Serving contract](../specifications/serving.md) · [Wire formats](../runtime/adapters/http/task-api.md) · [Decision history](0001-formal-evidence.md)

# ADR 0002 · One client API version with explicit task contracts

**Proposed for Sillage 0.9.1.** The API owner maintains the routes. The platform owner controls publication. No existing gateway deployment changes as a result of this document.

## Decision and reason

Use `/v1/` for all proposed client paths, including discovery. A client keeps one base URL and chooses an operation by its desired output. The [route table](../runtime/adapters/http/task-api.md) distinguishes three compatibility targets from four project extensions. The extension names in the previous design under `/runtime/v1/` were proposals. There is no implicit redirect, alias or dual publication. If an installation has already adopted them, inventory callers, qualify an explicit translation, set a retirement date and measure remaining traffic first.

**API-01 · HYPOTHESIS.** A stable base URL with a tested schema per task will permit existing clients to keep their request paths where semantics agree. Test actual clients through the installed gateway. Capture supported fields, ordering, stream termination, cancellation, upload limits and errors. A working chat request cannot qualify a microphone stream. Change the recommendation if path collisions, schema rewrites or buffering prevent faithful delivery.

| Choice | Operational consequence | Decision |
| --- | --- | --- |
| Expose one generic `POST /v1/` | Every request would need a new discriminator, and clients would lose their existing operation paths. | Keep one version prefix and distinct operations. |
| Separate namespace for every extension | Makes ownership visible in a URL but creates two routing conventions. | Reserve a separate namespace for a demonstrated conflict. |
| Route by operation, then bind an exact profile | One alias may name several qualified capabilities. Each input and result still requires a contract. | Adopt for the pilot, subject to client tests. |

## Extension proposed in 0.9.3

Keep the seven core contracts above. The [visual decision](0004-visual-generation.md) adds two creation operations under the same prefix. The [video job lifecycle](../rfc/0004-media-jobs.md) adds status, download and cancellation. Together with discovery this gives thirteen method and path pairs. Test each proposed client separately.

## Compatibility and rollback

- Treat fields, units, order, errors and final events as part of the interface. Add optional fields only after old-reader tests. A mandatory field, incompatible score or changed revision law needs a new negotiated schema or a major route version. Never silently reinterpret an existing payload.
- Discovery is filtered by current authority. Never publish a profile solely because a reader recognizes the architecture. A listing can expire between lookup and use. Repeat the [binding check](../specifications/serving.md) immediately before admission.
- Keep the existing gateway and model service boundaries. The cluster may assign different pools to speech, document and generation traffic. The benchmark keeps its own internal API. Control traffic never consumes an inference route.
- Roll back routing under a fresh generation. Stop admissions on the rejected generation, drain or explicitly terminate active streams and preserve outstanding resource claims. Run the same discovery and completion probes on the restored path.

**Open evidence.** The cross-vendor implementation and installed gateway remain untested. The least-cost control is a versioned gateway adapter in front of the current service. Prefer it if it preserves the same semantics, quality and service objectives at lower operational cost.
