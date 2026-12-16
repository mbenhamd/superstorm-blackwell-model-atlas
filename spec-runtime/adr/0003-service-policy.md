[Home](../README.md) · [Client API](0002-public-api.md) · [Serving](../specifications/serving.md) · [Policy model](../runtime/adapters/http/cache-policy.md)

# ADR 0003 · Separate client quotas, device capacity and permission to reuse state

**Proposed for 0.9.2. POLICY-01 · UNKNOWN.** Sillage should run a request only when its service entitlement and physical plan both hold. Cross-request state reuse needs an additional, current permission. The [host examples](../tests/check_cache_policy.py) exercise serialized decisions. Live atomicity, distributed accounting, revocation and physical isolation remain open.

## Decision

| Decision | Owner and point of effect | If the check fails |
| --- | --- | --- |
| May this caller submit this amount of work? | The service policy owner charges a scoped attempt once. Limit requests, work units, active work and waiting independently. | Bound the wait or refuse. An entitlement failure before output can return 429. |
| Does this plan fit? | The coordinator checks every required rank, workspace, transfer and progress reserve. | Choose a legal fallback or wait within bounds. A transient capacity refusal before output can return 503. |
| May this state be read or retained? | The state owner consults current domain, content identity, generation, read and publish rights, and expiry for each effect. | Fall back to isolated computation if still authorized and feasible. Otherwise reject. |
| Can a physical range be overwritten? | The rank owner closes future uses and joins [all existing obligations](../runtime/lib/state/last-use.md). | Keep the charge until safe retirement or proved isolation. |

Use [the detailed rules](../runtime/adapters/http/cache-policy.md) for dispatch, abstention, expiry and metrics. The caller cannot select a wider cache domain. With no opt-in from policy, do not read or publish reusable cross-request state. A valid request may still maintain temporary KV for its own decoding. Re-evaluate the exact rights and deployment records described in [the catalog](../specifications/catalog.md).

## Alternatives and consequences

An application may use [HTTP Cache-Control](https://www.rfc-editor.org/rfc/rfc9111.html#section-5.2) for HTTP caching. Interpreting it as a grant on GPU memory would conflate a response representation with intermediate model state. This decision adds no client field or endpoint. A negotiated future preference could only narrow server policy.

Charging by requests alone treats a page, a long prompt and one live audio session as equally costly. Charging only the work left after reuse gives identical inputs different entitlements as a function of placement. Use declared, bounded work classes and measure actual physical work separately. A conservative envelope can waste capacity. Compare refusals and successful work under equivalent traffic before changing it.

A single shared cache without scope checks can replay an identical history after a deployment or domain change. Always-private execution remains the control. Scoped reuse adds verification cost and invalidation work. Retain it only after demonstrating correctness and a net benefit against that control.

**Distinguishing trace.** A match at time 9 gives no right to attach at expiry 10. A successful attach at 9 followed by revocation blocks new publication. A second reader may still hold the old page after the first reader completes twice. Reusing the page at revocation would violate physical lifetime.

**Reversal.** Disable cross-request reuse on any incorrect adoption or inability to propagate withdrawal. If quota accounting diverges across replicas, restrict the affected path to one authoritative owner or close it. Rerun the same fault and [trial protocol](../rfc/0003-client-validation.md) before reopening.
