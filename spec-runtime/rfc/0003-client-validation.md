[Home](../README.md) · [API](../adr/0002-public-api.md) · [Service policy](../adr/0003-service-policy.md) · [Benchmark](0002-benchmark-admission.md)

# RFC 0003 · Qualify the result an application actually receives

**Proposed for 0.9.2. CLIENT-01 · UNKNOWN.** Each combination of operation, profile, client build and gateway path needs a result oracle and a failure oracle. A usable response must preserve meaning, order, finality and configured bounds. Current checks exercise decoded examples on a host. They make no claim about installed clients, latency or availability.

## Pin the controls

The [source comparison](../bench/engine-controls.md) identifies route declarations in two releases. Match method, input schema, output schema, streaming mode, errors and cancellation before attempting a timed comparison. An adapter is a separate configuration. Treat a missing common binding as unsupported. Keep direct traffic separate from requests routed through the gateway.

Start with G02 only if both controls accept the same approved GLM-5.3-Flash export, precision and processor. Separately test E01 against a specialist to challenge the assumption that a result is always a sequence of tokens. A failed common-artifact check stops that comparison. Expand one task at a time after the corresponding [catalog checks](../specifications/catalog.md).

1. Freeze immutable identities for the inputs, expected result class, model, processor, device layout, service limits, client, route, evidence scope and comparator. Preserve the preselected quality thresholds from the [task plan](../bench/tasks.md).
2. Exercise discovery with an authorized alias, an empty listing, a duplicate and a stale generation. Repeat the publication check at dispatch. Never turn the static profile matrix into a list of enabled services.
3. Run a small complete example and a failing alternative using the [result checks](../runtime/adapters/http/acceptance.md). Add real framing, split and coalesced packets, early disconnect, slow reader, cancellation, request-size limits and one unambiguous end for each transport. A saved body cannot show how a proxy buffered a stream.
4. Only then replay the same offered cohort on the controls and candidate. Keep refused and unfinished work visible. Measure client queueing and first useful output from scheduled arrival, the final observed outcome, quality and useful completions per allocated GPU-hour. Use the [statistics procedure](../bench/statistics.md). Separate cold, warm, repeated-prefix and private-only runs.
5. On a regression, first compare rendered token identities or media preprocessing digests. Then compare result structure, quality, first differing stage, queue, adopted positions, transfer, compute and time to the client. Correlate scoped opaque trial and attempt IDs. Keep raw inputs and high-cardinality identities out of exported metrics.

## Mixed traffic and stopping rule

Replay a burst of page requests while chat sessions resume and fresh queries arrive. If the workloads cannot share a valid device or service allocation, test the actual shared gateway or storage bottleneck and label the topology. Keep fixed external arrivals separate from programs that issue each turn only after the previous result. Count completed sessions under all frozen latency, quality, rejection and reliability limits. Preserve idle allocation and drain in GPU time.

For track A, the [proposed criterion](../bench/QUALIFICATION.md) is a 20% gain in qualifying sessions per allocated GPU-hour. Use the paired uncertainty rule and strongest eligible preselected control. For track B the proposal separately caps the p95 fresh queue increase at 5% at matched load. Treat missing service thresholds as unresolved. Never turn a wide interval into evidence of equivalence. If a qualified extension satisfies the full need, retain it unless a separately justified requirement remains.

## Minimum discriminating cases

| Output | Known example | Counterexample to reject |
| --- | --- | --- |
| Chat or authorized media | Useful text, finish reason, end | A successful status with a truncated event stream |
| Dense embedding | Two identical inputs retain both positions | A missing vector, wrong dimension or incompatible space |
| Multiple heads or page vectors | Requested heads and valid offsets with provenance | A missing head or an image occurrence silently reordered |
| Rerank | Distinct original indices for identical passages | A repeated index or a tie that places a larger original index first in the E05 fixture |
| OCR | A line polygon in the agreed frame or a declared text-only page | A text reader fabricates coordinates |
| Audio file | Final transcript after flush | An interim text is counted as final |
| Audio session | Acknowledgement, ordered revisions and end, including silence | Media before acknowledgement or a revision after finalization |

These are separate from discovery. The [fixture](../tests/check_task_results.py) checks the selected semantic examples and exact profile names against the CSV. It does not parse real HTTP, SSE, multipart or WebSocket frames. Semantic quality remains a separate evaluation.

## When to stop

Keep an affected alias closed if the direct route or its proposed installed path loses a required field or event. Restore the last qualified service under a fresh generation if needed. If a smaller, qualified extension to an incumbent meets the predeclared needs, stop the independent worker for that scope. If evidence is incomplete, report inconclusive and retain the original trials. [BENCH-01](0002-benchmark-admission.md), [SERVE-01](../specifications/serving.md) and [POLICY-01](../adr/0003-service-policy.md) remain open independently.
