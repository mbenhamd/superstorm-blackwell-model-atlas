[Decision](../adr/0005-local-retention.md) · [Attempt identity](0002-benchmark-admission.md) · [Prefill metrics](../runtime/adapters/metrics/prefill.md) · [Executable control](../tests/check_restart_trace.py)

# RFC 0005 · Attribute prompt replay to one executed attempt

**TRACE-01 · UNKNOWN · Proposed for 0.9.6.** A cache match can disappear during admission. A legal restore can also be deliberately skipped. Capture enough evidence to tell these cases apart. Live engine and Conduit correlation, completeness and clock alignment remain unverified.

## Unit of observation

Use one logical request, trial arm and attempt ID from the [benchmark ledger](0002-benchmark-admission.md). Append the offer before dispatch. Join a single final decision revision to the first materialization of the entire prompt. Discard superseded plans from the attribution arithmetic and preserve them for diagnostics. Never sum the same prompt across tensor ranks. Keep retries, failures, partial executions and repeated work after preemption as separately linked records. A missing measurement remains unknown.

The following contract applies to a contiguous exact prefix with a single consistent view of the alternatives. All depths count rendered input positions in the same model, preprocessing, media, numerical, isolation and policy scope. Keep time and byte measurements separate. If the engine cannot expose that view, report partial coverage rather than forcing monotonically ordered data.

| Symbol | Observation at the committed revision |
| --- | --- |
| T | Entire rendered prompt length |
| H | Longest previously seen compatible prefix from authorized history, independently of what survived |
| K | Legal reuse cap for this request, including the last-logit constraint |
| B | Smaller of H and K |
| C | Deepest complete alternative ever captured within B |
| G | Deepest alternative still recoverable on any permitted and reachable tier within C |
| L | Best complete local alternative within G, or absent when no local plan exists |
| P | Positions whose forward computation the worker actually skipped, from an executed, validated plan |

Require 0 ≤ P ≤ G ≤ C ≤ B ≤ H ≤ T and 0 ≤ K ≤ T. A local execution needs a known local plan and P ≤ L ≤ G. A restored peer or host plan can exceed L. A zero value for P requires an observed full forward. The planner still needs an explicit zero alternative. A zero here is not a request to create one.

## Attribute each position once

Use half-open intervals on the prompt. Attribute an earlier shortfall before a later one. The order fixes an accounting convention and does not infer a root cause from correlation.

| Positions | Count | Interpretation |
| --- | ---: | --- |
| [0, P) | P | Forward skipped |
| [P, G) | G − P | Recoverable positions the selected plan did not use |
| [G, C) | C − G | Captured history no longer available |
| [C, B) | B − C | No compatible captured boundary at the cap |
| [B, H) | H − B | Semantics or final-logit cap |
| [H, T) | T − H | New suffix |

For the first pass, total historical replay is H − P. First-pass execution is T − P. Check the latter against an independently observed forward counter. The local shortfall G − L is a separate diagnostic and overlaps the rows above. Do not add it. Record extra forward positions after preemption and layer-specific repairs outside this identity.

For a missing snapshot use a bounded reason such as capture unavailable, last copy evicted, stale generation, incomplete window, missing recurrent state, lost reservation or deliberate recomputation. Join the evidence that supports the reason. When several explanations remain possible, keep the reason unresolved. Do not send histories, tensor bytes, user IDs or cache keys as metric labels.

## Stop conditions

Reject impossible ordering, duplicate attempt evidence, mixed decision revisions or inconsistent counters. Keep unobserved, aborted and timed-out work in the parent cohort. Report coverage before quoting ratios. Divide summed positions by their own denominators, leaving a zero denominator undefined. Stop comparative attribution when trace coverage or consent differs between arms. The [bounded checker](../tests/check_restart_trace.py) tests arithmetic and association. An installed exporter, its access rules and the complete client path still require validation.
