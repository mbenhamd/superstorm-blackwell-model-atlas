[Home](../README.md) · [Deployment](../runtime/deploy/artifacts.md) · [Measurement](../bench/statistics.md)

# Operator tools and configuration contracts

These are proposed interfaces. There are no commands installed by this repository. A useful deployment should explain what it chose, why a request was refused and what would change under a different allocation.

| Proposed surface | Input and output | Example failure that must be actionable |
| --- | --- | --- |
| `inspect` | Read-only artifact inventory, normalized architecture, operation and state coverage, scales and missing keys | Projection widths match but grouped gates are laid out incorrectly. Show the tensor and transform. |
| `plan` | Model and deployment profiles plus a target receipt produce eligible plan families, per-rank peaks, actual fallback and a stable digest | Rank 3 lacks the requested scale mode. Show the alternative and its quality requirements. |
| `doctor` | Compare the effective pod, loaded image, architecture objects, local capacity, topology and route against the plan | The main image has the requested target but one dependent library supplies no eligible kernel. |
| `serve` | Bind only validated plans, expose streaming, readiness, drain, metrics and admitted revision | Refuse a stale digest before ready. Report worker phase and recovery scope. |
| `explain` | Given a redacted attempt and issue identity, reconstruct the scheduling choice, rejected alternatives and credit deltas | A long prompt matched 8,192 positions yet required replay. Identify the missing group. |
| `replay` | Select mechanical trace, live agent or targeted failure schedule and verify plan identity | A model or tool revision changed. Reject the paired comparison or create a new campaign. |
| `compare` | Group immutable attempts by campaign and allocation. Calculate paired effects and unknowns. | A faster row lacks usage coverage or a matching precision. Preserve the row and mark it ineligible. |

## Shape the deployment without silent changes

Separate immutable model facts, provider capability, site ceilings, deployment policy and per-request choices. A user can select a smaller output cap or permitted sampler. A request cannot expand a site limit, change precision, activate an unqualified kernel or cross a sharing domain. An unknown required option fails validation. Supply an explicit compatibility report for aliases from incumbent engines. A matching flag name does not imply matching semantics.

Resolve limits by intersecting constraints. As an example, a model might permit 131,072 positions, an approved plan 65,536 and the site 49,152. With 48,000 rendered input positions and a requested 2,048 outputs, the request exceeds the 49,152 envelope by 896. Reject explicitly, or apply an already agreed capped-output policy and report its effective limit of 1,152. Never silently truncate a coding history.

Pin model, precision, topology, provider, memory geometry and graph family to the group epoch. A verified change to a policy weight can take effect at a decision boundary with its own version and trace marker. A lower capacity limit cannot revoke an active lease. Drain to a compatible point or require a new deployment.

The effective manifest records each resolved value, units, origin, allowed range, version, digest and lifetime. Keep raw tokens, customer prompts and tool arguments out of ordinary metrics. Use bounded reason codes by phase and class. Store request-level traces separately under the approved retention and access controls.

## Record hybrid cache defaults before comparing engines

When `doctor` or `compare` records a baseline run against an incumbent engine, capture the resolved hybrid-cache controls explicitly rather than assuming CLI flags or defaults match across versions:

- **vLLM 0.35.0** ([engine notes](../research/engines/vllm.md)): record `--prefix-match-unit`, `--prefix-cache-retention-interval`, `--enable-mamba-shared-prefix-checkpoint`, `--cache-aware-admission-window`, CPU offload eviction policy and whether `OffloadingConnector` events cover SWA/chunked-local groups. Track `vllm:kv_offload_cpu_chunk_evictions_total` split by `ever_used` as a host-churn signal alongside engine-level executed-token counters ([restart trace](../rfc/0005-restart-traces.md)).
- **SGLang 1.0.0** ([engine notes](../research/engines/sglang.md)): record `--hybrid-cache-checkpoints-level`, `--mamba-full-memory-ratio`, `--enable-unified-memory`, active eviction policy (`lru`, `state_cost` or `joint_lru`), whether `extra_buffer_lazy` activated, and the exact router binary and mode (`power_of_two`, `cache_aware` or session affinity).

A matching option name across engines or releases does not establish equivalent physical block sizes, checkpoint intervals or eviction semantics. Preserve effective cache bytes after rounding alongside every paired result.

## Offline research automation

For systematic external literature and upstream-source audits, [deep_research.py](deep_research.py) launches parallel Gemini Deep Research Interactions API tasks into a directory outside the repository so raw web outputs are independently verified before entering design notes (see the [December 2026 audit](../research/frontier/deep-research-2026.md)). Never commit API credentials or unverified raw transcripts into the tree. Run [check_code_safeguards.py](../tests/check_code_safeguards.py) for Tier-0 C11/C++23 ABI hermeticity, strict compiler-warning, unsigned-overflow sanitizer and workflow-pin checks.
