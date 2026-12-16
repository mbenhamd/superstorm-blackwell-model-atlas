[Decision](../adr/0002-public-api.md) · [Task profiles](../bench/task-profiles.csv) · [Profile mapping](../runtime/adapters/http/profiles.csv) · [Issue](issue.md) · [Release](release.md)

# Which request may enter a worker?

**SERVE-01 · UNKNOWN.** The intended invariant is that discovery and every admission refer to a currently authorized, enabled and qualified binding for the chosen task. This is a proposed platform contract. The [executable examples](../tests/check_serving.py) use invented records. They exercise the decision in isolation. Real gateway propagation, device correctness, cancellation and recovery remain open.

## Keep the three identities separate

| Record | Owner | Required identity and validity |
| --- | --- | --- |
| Candidate | Task author | Profile ID and revision, input combinations, response schema and terminal rules. A row in the [test matrix](../bench/task-profiles.csv) creates an obligation only. |
| Qualification | Independent test owner | One exact profile, model artifact and processor digests, runtime image and configuration, device family and topology, route and schema revision, gateway path and service policy. Bind immutable evidence for each target separately. An unresolved hold blocks that artifact. |
| Publication | Platform owner | Public alias, authorized scope, one qualification key, current service incarnation and rollout generation, hard limits, health indication and explicit enablement. Revoke on expiry, drift, topology change or withdrawal of evidence. A failed cutover creates a fresh generation. |

Only the publication record can enable a route. The mapping holds no deployment authority. Expiry is exclusive. A receipt that expires at the current decision time is invalid.

For a shared release, require correctness receipts for both device families at the same semantic revision. Each device also needs its own performance qualification for the selected deployment. An isolated pilot may run a fixture on one device without a public alias. Never transfer an evaluation between vendors or infer qualification from a passing metadata audit.

A qualification binds immutable deployment content. The rollout generation belongs to a publication and must be fresh even when the previous content is restored. The source review lock tracks the design files only. It never grants authority to a deployment.

## Admission is a new decision

1. Filter discovery to currently visible aliases. Resolve a request by alias, operation, authorized scope, input kind and negotiated profile. Zero or multiple eligible bindings must fail closed. Limit the envelope before parsing media. Cap decoded bytes, item count, dimensions, duration, output and queue time independently.
2. Before reserving any state, bind the current deployment generation, ordered inputs, processor and model digests, shape limits, terminal mode and service deadline. Compare the chosen qualification with the live worker and gateway. If a generation changes between lookup and reservation, discard the selection and resolve again.
3. The parent records `(incarnation, request, request generation, attempt, profile revision, route generation)`. Each result also carries a monotone event identity. Reject duplicates with conflicting payloads and late publications from replaced attempts. Never retry an exposed stream as a new success. A route change cannot transfer ownership of existing work.
4. After authorization, the [parent](../runtime/lib/flow/parent.md) resolves publication independently from [physical last use](../runtime/lib/state/last-use.md). Cancellation can finish the client interaction while the old rank still owns a buffer. Preserve those charges until all consumers retire or recovery isolates the old work. ISS-01 and BRG-02 cover abstract steps. REF-01 remains open for real events.

## Cutover drill

Start with alias A at generation 7 and a qualified image profile. Publish generation 8 while an earlier stream is live. A stale selection for 7 cannot admit new work. The original owner can only finish its own stream. On a quality failure stop new admissions to 8. The platform owner restores the previously qualified binding under **9** after checking the effective configuration, discovery, a complete test response and cancellation. Reconcile or quarantine remaining 8 work at a declared drain deadline. A delayed result for 8 cannot publish into 9. Reusing generation 7 would make a stale authorization appear current.

**Reversal.** Withdraw the affected alias if any request crosses those boundaries or if the gateway cannot preserve a required event. Re-enable only after repeating the failed trace on the affected path. No approval follows from this example.

## Additional checks proposed for 0.9.2

An active publication also needs [current rights](catalog.md) for the exact intended use. Verify [quota, reservation and optional reuse](../adr/0003-service-policy.md) as distinct decisions. An absent permission for cross-request state can lead to private computation. Missing rights to the model itself block the request. The [client trial](../rfc/0003-client-validation.md) covers the observed result separately.

## Visual service proposal for 0.9.3

Qualify [I02 and V02](../adr/0004-visual-generation.md) independently. Reserve the complete response path or the durable job and finishing resources before admission. Revalidate each video action against the original publication and the caller’s current authority. A retargeted alias can coexist with a still-authorized earlier job. Revocation or expiry blocks new reads even if the worker has yet to retire. Freeze a separate fallback policy for the [five proposed operations](../rfc/0004-media-jobs.md).
