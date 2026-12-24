# Benchmark-result drift audit and remediation playbook

## Audit metadata

The 23 December 2026 audit compares generation runs for unique prompts,
multi-turn chat and agentic code. The optional long-code workload matters
because an earlier registry selected it by default. This is a technical
rewrite for the Atlas implementation. It preserves the findings, decisions,
checks and unresolved items. It does not reproduce the original patch text or
certify a line-by-line transcription.

The 24 December recheck supersedes the earlier latency-only decision.
Require at least 99% successful requests, a positive prompt length and
both p95 latency checks. Cap the prompt-dependent TTFT limit at 10,000 ms.
See [the decision record](adr/0013-generation-parity.md) and
[the boundary cases](#c2-policy-boundary) before comparing editions.

## Executive summary

A serving recipe can remain unchanged while the workload, tokenizer, time
window or denominator changes. Any of those differences can move a throughput
ranking. Rebuild and verify inputs first. Then compare a single level through
the request handler, GuideLLM report, storage and console. Only after that
comparison should two sweeps share a ranking.

The reproducibility checks below run without a serving endpoint. They establish
input identity and computation rules. A claim about serving performance still
requires a measured run on the specified hardware and software.

### Six sources of disagreement

| Symptom | First comparison | Follow-up |
|---|---|---|
| Similar workload names, different TTFT | D1–D3, R7. Compare file digest, prefix reuse and conversation count | Check which turns actually ran |
| Same text, different token counts | D4. Compare the ordered IDs of the final rendered text | Separate the benchmark tokenizer from the server tokenizer |
| Request rate falls on a short run | R1, P5. Inspect planned end, last completion and first request | Compare like windows and count errors separately |
| Passing level with no useful traffic | R5, P3–P4. Inspect successful count, prompt length and paired completions | Recompute the level verdict and the per-request fraction separately |
| Replayed run creates a second row | P1–P2, P5. Compare the seven identity fields and the entire JSONB value | Dry-run normalization on a copy and stop on collisions |
| Console and engine disagree on capacity | P6–P8. Compare the success rule, sorted pass sequence and GPU count | Display the denominator source with the result |

Start with the [drift ledger](#appendix-a-drift-ledger) to locate a finding.
Use the [port sequence](#appendix-b-port-sequence-and-dependencies) when
adapting this edition, then run the [verification gates](#5-verification-gates).

## 1. Repository pins and audit method

1. Record the Git revision and edition inventory for both runs. Keep dirty
   changes separate. A branch name alone cannot identify the implementation.
2. Record weights revision, precision, engine build or image digest, GPU type,
   tensor parallelism, replica count, serving manifest, launch arguments and
   any request-body amendments. Retain private manifests in the approved
   deployment store. Publish only reviewed, portable configuration.
3. Record the dataset name and digest, tokenizer implementation and asset
   digest, traffic profile, budgets and selected SLO. Keep the same workload
   and policy when comparing two setups.
4. Rebuild inputs from a clean checkout. Compare parsed records and individual
   token IDs as well as file hashes. Output shape alone cannot prove equality.
5. For each changed behavior, identify a test that would fail on the old
   implementation. Check the stored record and its re-export as well as the
   in-memory result. Record unresolved conditions separately.

## 2. Drift inventory

### 2A. Datasets, tokenizer and settings

#### D1. File identity and request shape

Atlas keeps 13 entries under the `datasets` root. Equal registry sizes do
not establish equal coverage. Atlas includes three long-code variants
where the reference has embedding, rerank and decision workloads. The
`chat` shorthand selects the chat completions endpoint. These four
generation files have matching reference pins in
[datasets.yml](../config/datasets.yml).

| Workload | Default | Conversations | Turns | Turn requests | Prompt per turn | Output budget per turn | Shared prefix tokens × variants |
|---|---|---:|---:|---:|---:|---:|---|
| unique-prompts | Yes | 4,000 | 1 | 4,000 | 8,000 | 500 | None |
| chatbot-multiturn | Yes | 3,500 | 8 | 28,000 | 256 | 256 | 2,048 × 128 |
| agentic-code | Yes | 512 | 48 | 24,576 | 2,048 | 512 | 4,096 × 64 |
| agentic-code-long | No | 256 | 19 | 4,864 | 10,240 | 512 | 32,768 × 16 |

The [builder](../apps/engine/domains/benchmarks/datasets_v3/perf_workloads.py)
uses an ordered vocabulary, seed 42, offsets derived from stable keys and a
decode and recount loop. Each JSONL row carries one conversation. The prefix
is separate from its turn prompts. A change to spaces, delimiters, key order,
line endings, seed or vocabulary can change the file digest. The loader
rejects a mismatched pin. The four expected digests live in the registry.

The old synthetic configuration and a pinned file can describe the same
nominal dimensions. That does not establish that either the text or the
distribution of reusable prefixes agrees. Treat the expected digest as an
input to verification. Computing a digest from an arbitrary new build and
writing it straight back into the registry defeats this check.

| Workload | Conversation rows | Prompt fields | Prefix fields, including empty strings | Fields to verify |
|---|---:|---:|---:|---:|
| Unique | 4,000 | 4,000 | 4,000 | 8,000 |
| Chat | 3,500 | 28,000 | 3,500 | 31,500 |
| Code | 512 | 24,576 | 512 | 25,088 |
| Long code | 256 | 4,864 | 256 | 5,120 |
| Total | 8,268 | 61,440 | 8,268 | 69,708 |

These are file contents. A run can stop before consuming the file or
replay it during a timed measurement. A shared prefix is checked every time it
occurs. Counts of distinct strings will therefore be lower.

##### Optional generation probes

All six probes are opt-in files with a fresh inline prefix per request.
Use the same builder and seed as the four files above.

| Probe | Rows × turns | Input / output tokens | Concurrency → requests | Warmup / cooldown | Duration fallback |
|---|---:|---:|---|---|---:|
| unique-prompts-smoke | 200 × 1 | 1,024 / 256 | 1 → 100, 2 → 150 | 5 / 5 | 300 s |
| prefill-intensive-{16,32,64,128}k-for-slo-threshold | 320 × 1 each | 16,000 to 128,000 / 100 | 8 → 160 | 10 / 10 | 3,600 s |
| decode-intensive | 2,000 × 1 | 500 / 2,500 | Shared grid | 20% / 20% | 360 s |

Request budgets select the levels and retain the duration as a safety bound.
Absolute warmup and cooldown counts default to requests on budgeted levels unless a mode is explicit.
The reference registry sets no workload-specific override for decode.
The shared grid and 360-second limit shown above come from Atlas. The
bounded synthetic test fixture is separate.

All ten generation SHA-256 pins agree with the reference `workloads`
registry, including the complete smoke, decode and four prefill digests.
Two independent readings of the five previously uncertain strings matched
the local pins before the offline rebuild check. This verifies the generated
files against the displayed digests. The serialized tokenizer has a separate
identity check in [D4](#d4-tokenization).

##### Other capabilities

The reference lists three additional opt-in workloads with a 120-second
limit. Each uses powers of two from one client through the maximum shown.

| Reference workload | Input contract | Maximum clients |
|---|---|---:|
| `embedding-512` | 4,000 texts of 512 tokens, one per request | 64 |
| `rerank-q32-10x320` | 1,000 requests, 32-token query and ten 320-token documents | 128 |
| `decision-text-8k` | 1,000 requests with 8,000 input tokens each | 128 |

These shapes document gaps in Atlas. Enabling them requires matching corpus
builders, request and result contracts, and capability-specific persistence.
Keep the reference registry separate from the runnable `datasets` file.

#### D2. Default selection

The previous ten defaults included long-context probes. Choose the three
default rows above for the primary comparison. Keep smoke, prefill threshold,
long-context and graded workloads opt-in. Performance runs do not establish
model quality. A graded workload requires its own pinned input and grader.

#### D3. Long-code sizing and budgets

The earlier 96-conversation input changes to 256 conversations. The long
variant has zero warmup and cooldown and a 1,800-second ceiling. Each level
retains both limits. A timeout before the request count is reached invalidates
the budget. Report the observed duration separately.

| Clients | 1 | 2 | 4 | 8 | 16 | 32 | 48 | 64 | 96 | 128 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Requests | 152 | 152 | 152 | 152 | 304 | 608 | 912 | 1,216 | 1,824 | 2,432 |

Check full-history capacity before launch. The nominal long-code budget is
32,768 + 19 × (10,240 + 512) = 237,056 tokens. The shorter code workload
needs 4,096 + 48 × (2,048 + 512) = 126,976 tokens. Serving templates and
engine limits can further constrain admission. The distinct workload
`agentic-code-long-v3` retains its existing contract.

#### D4. Tokenization

The offline cl100k rank table is the reference for ordinary text. The local
fast tokenizer uses a 100,256-entry base vocabulary and five additional
special tokens. Its split operation is isolated with inversion disabled.
The installed regex engine treats a possessive suffix on the bounded digit
range differently. Check `1050`, code, whitespace, contractions, non-ASCII
text and the one-token filler ` the`. The code and contractions regression
sample has 41 tokens. The full gate compares IDs in order, even when counts
agree.

Track file identity separately from corpus agreement. These are byte lengths
and SHA-256 digests of the files, including their serialization.

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| Shared cl100k rank table | 1,681,126 | `223921b76ee99bde995b7ff738513eef100fb51d18c93597a113bcffe865b2a7` |
| Reference `tokenizer.json` | 3,031,259 | `ad173c7e7b92484c5de75a71340e1e858c0619554ee45a6ccdd7db23d9ffc3b9` |
| Atlas reconstruction | 4,233,190 | `8bdf17887a64cc2e0dcaa51022660ea0038b9cc2a18a93b2cd374948b6793e75` |

The reference digest is recorded in both D4 and the file identity gate.
The original serialized file remains unavailable. Corpus agreement cannot
establish equality on arbitrary strings, special-token IDs or model-native
chat templates. Keep the accounting tokenizer separate from the serving
model's context and grading tokenizer.

#### D5. GuideLLM configuration

Use [the frozen profile](../config/guidellm_settings.yml) with GuideLLM
0.8.1. The default streams are 1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 160, 192,
224 and 256. The profile keeps a 360-second limit, 20% warmup and cooldown,
one PyTorch loader worker, a generative metric sample size of one, backend
validation and disabled redirects. Explicit level budgets and forced rates
can restrict the grid. A configured stream is not evidence that it ran.
The CLI reads the profile once for planning, execution and the sanitized
run snapshot. Manual runs save the effective request amendments after a
successful probe, leaving the operator's input file unchanged.

### 2B. Runtime and measurement

#### R1. Measurement window

The [scoped timing hook](../apps/engine/infra/guidellm_measurement_window.py)
uses the earlier of the planned measurement end and the last observed request
end when both are known. Preserve the unknown-time sentinel. Restore the
original property after success or failure. A budgeted run can exhaust its
requests long before the duration ceiling.

#### R2. Streaming and replay

The [loader](../apps/engine/infra/guidellm_streaming.py) intercepts a single
plain JSONL file with no custom loader options. Other formats retain the
upstream deserializer. Save the original factory method before installing the
hook, delegate unsupported inputs to that saved method and restore it on exit.
Reopen the file for replay. Keep the first row available after schema
discovery. Propagate malformed rows and short reads. Worker assignment follows
the index of valid results. In a Torch worker the Hugging Face iterable
uses single-row batches to avoid a second worker split. Check finite
budgets separately from replay.

#### R3. Conversation affinity

The [chat handlers](../apps/engine/infra/request_handlers.py) use the first
request ID as `X-Session-Id` for subsequent turns. An explicit header wins
regardless of case. Verify that independent conversations receive distinct
IDs, that compatibility formatting preserves the header and that unique
prompt prefixes do not mutate caller-owned lists. A header can enable
routing affinity only when the serving infrastructure honors it.

For unique chat prompts, prepend eight lowercase hexadecimal digits from
a fresh UUID4, enclosed in brackets and followed by a space. For example,
`[ab1234cd] hello` stays in the first user text block. Preserve the number
of parts, images, system message and original input. The prefix provides
32 random bits, so collisions remain possible. Older full UUID blocks
change the rendered prompt and token count. The plain completions handler
retains its own format.

The compatibility handler renames `max_completion_tokens`. It refuses
unsupported request semantics instead of silently dropping stop conditions,
`ignore_eos` or `stream_options`. Record any endpoint-specific changes
before comparing results.

#### R4. TLS and credentials

Keep HTTPS verification enabled. The harness resolves a CA bundle from
`REQUESTS_CA_BUNDLE` or `SSL_CERT_FILE` and aligns the two variables for
GuideLLM and spawned workers. Explicit run settings take precedence over
inherited settings. Restore the surrounding environment on exit. Validate
the actual certificate chain separately in each deployment. Never commit
credentials or a private trust bundle.

#### R5. Early stopping

Require a positive prompt length and the [shared success and latency checks](#p4-shared-slo-presets).
Use the same verdict as the console. Preserve failed levels in the sweep, including
levels with no completions. Two adjacent failures terminate the search when
the early-stop gate is enabled. Record skipped levels separately. A skipped
level has no measured throughput.

For constant-rate and Poisson traffic the integer level key is the rounded
positive target arrival rate, with a minimum of one. Concurrent traffic uses
the configured concurrency. Keep arrival-rate and concurrency runs separate
even if their integer keys happen to coincide.

#### R6. Worker memory and shutdown

Compact completed DAG history on a copy so IPC still receives the original
response. Preserve generated text and timing data. Install compaction when
a backend starts and release it on shutdown, including exceptional exits.
The parent reservoir hook can coexist with the goodput hook. Restore patches
when the last scope exits.

The Python images limit native thread pools and disable tokenizer parallelism.
Their graceful shutdown timeout is five seconds. The web build image only
needs the shared policy file. A scheduler claim that returns after shutdown
must be released before starting a new pipeline. A production concurrency
limit, process memory envelope and remote retry policy still require a
deployment-specific check.

#### R7. Conversation samples versus turn requests

An ungraded file at a timed level uses an unlimited stream (`samples: 0`).
A new pass starts when the last conversation ends. Each worker takes its
share of the continuous sequence across pass boundaries. An empty stream
fails. For ungraded files Atlas defaults the prefetch factor to 64 per
worker to bound client memory. An explicit setting takes precedence.

Graded files and levels with request budgets keep the finite conversation
count. Chat contains 3,500 conversations and 28,000 turn requests per pass.
Long code contains 256 conversations and 4,864 turn requests. The metric
reservoir uses `sample_requests` independently. Grading retains all outputs.
Errors remain visible to the SLO. Cancellations do not fill a request budget.
The ladder validates the returned concurrency before publishing a merged
report. Per-level outputs left by an interrupted invocation are diagnostic
only.

Unique prompts, chat, code and decode inherit warmup and cooldown from the
shared profile. Long code keeps its own phases and level budgets. Atlas
retains explicit durations, token caps and `extras.ignore_eos` on these five
workloads because historical database comparisons include those settings.
Regression tests compare the old and new resolved scenarios and stored
shapes, including per-turn output limits in both chat handlers.

#### R8. Routes and overrides

The health alias resolves to `v1/models`. The route table also names embeddings,
rerank and systemone. Routes alone do not provide datasets, evaluators or
storage support for those capabilities. Keep `tokenizer.load_kwargs` explicit.
A local tokenizer must remain local, including after scenario copying and
worker serialization. A remote override must clear inherited local-only
settings.

### 2C. Storage, SLO and console

#### P1. Generation payload

The default writer stores common request counters, timing and rates in
typed columns and generation values in `generation_metrics` JSONB. Keep
TTFT and ITL distributions, prompt mean and available rate quantiles.
Optional values include TPOT, a positive mean number of output tokens per
iteration and joint goodput. The generation builder also accepts a
`server_telemetry` mapping keyed by reported concurrency. Supply
`LevelServerTelemetry` only for levels with matching observations.

| Server field | Atlas input contract |
|---|---|
| `spec_decode_mean_acceptance_length` | Finite nonnegative mean accepted length |
| `prefix_cache_hit_rate` | Finite fraction from zero to one inclusive |

The v7 CLI reads `GET /metrics` before and after each performance level
for recognized vLLM, SGLang and QVAC Grid deployments. It strips a final
`/v1` and preserves any deployment path. Scraping is outside the GuideLLM
timing interval. The automatic path never resets the prefix cache. Disable
it with `--no-server-telemetry`. Graded and typed runs skip collection.

- For vLLM, mean acceptance length is one plus the change in accepted
  tokens divided by the change in draft steps. The extra token comes from
  the target model. Cache hit rate is the change in hits divided by the
  change in queries. Prefer current counters over legacy GPU aliases.
- SGLang exposes rolling gauges. Use the arithmetic mean across labels of
  the final gauge when the corresponding counter ratio is unavailable.
  The gauge may cover a different time window than the level.
- A zero denominator, a counter reset or an unavailable endpoint cannot
  establish a ratio. Keep measured zeroes and omit unavailable fields.
  Shared traffic or a load balancer can invalidate attribution. Confirm
  worker affinity, units and sampling windows before comparing engines.

Atlas stores these observations in `server_telemetry.json` beside the
merged report, keyed by concurrency. An explicit mapping takes precedence
over the entire file. Invalid keys, duplicate entries and levels absent
from the report block ingestion. Older runs can omit the file. The report
stays intact and the portable termination projection remains available.

Before a persistent run the CLI checks the selected PostgreSQL layout
and an immediate, non-partial unique index for the seven identity columns.
A validated v7 payload constraint must also match the expected expression
for writes and destination backfill plans. An older named check can still
be read for export. Use a disposable restore to review schema changes.
Keep the run folder's model, hardware and runtime aligned with the saved
metadata. The report's GuideLLM version supplies tool provenance when present.
Two different recorded tokenizer IDs block replacement. A missing historical
ID cannot establish equality.

The reference describes capability-exclusive payloads for generation,
embedding, rerank and decision. This edition implements the generation path.
Do not place another capability into a generation payload.

#### P2. Offline extraction

Run `uv run python -m scripts.extract_run_metrics --help` for the report
interface. The default is `--capability generation --layout v7`. Reject
other capabilities until their payloads are supported. Use `--layout typed` for
a historical flat layout. Inspect one level and its counts before processing
a whole directory. Raw results are excluded by default. A JSONL extraction
is an intermediate representation, not a portable database bundle.

Use the separate comparison projection when auditing the original report.
Here `$REPORT` is a local `benchmarks.json` or its containing directory.

```sh
uv run python -m scripts.extract_run_metrics "$REPORT" --layout comparison
```

This returns a JSON array in report order. Each item takes concurrency
from the strategy and preserves successful, errored, incomplete and total
request counts. It reads the successful distributions directly.

| Output | Source | Unit |
|---|---|---|
| Total and output throughput | Mean of each reported rate | tokens/s |
| Request concurrency | Mean of observed request concurrency | concurrent requests |
| Request latency | Mean, median, p95 and p99 | seconds |
| TTFT and ITL | Median and p95 of each latency | milliseconds |

Use the reported median for p50 even if a separate p50 percentile exists.
`zero_latency_suspect` is true only when both TTFT and ITL medians equal
zero. An explicit null stays null. A missing required statistic causes
extraction to fail. The flag draws attention to a report for inspection.
It does not replace a measured latency, filter the row or change its SLO.
This format excludes raw results and cannot be used as a database import.
The array and CLI flag are Atlas interface choices.

#### P3. Joint goodput

Capture numerical observations for completed requests before reservoir
cleanup. Independent p95 values cannot establish the fraction that passed
both thresholds on the same request. The sidecar `goodput.json` maps level
strings to counts and preset summaries. Keep it separate from a historical
scalar request-goodput rate. An explicit `goodput_by_level` argument to
`build_generation_records` replaces the whole sidecar, even when empty.

1. Add successful, errored and incomplete requests. Leave the summary
   absent when this total is zero or no completions were observed.
2. With no measurement bounds, retain every observation. With either bound,
   require a request end time. Use it as the start if the start is missing.
   Include requests ending at or after the lower bound and starting at or
   before the upper bound. Apply only the bounds present.
3. For each preset, require a positive prompt count and a TTFT within that
   request's prompt-dependent ceiling. If ITL is present, accept it up to
   and including the preset limit. If ITL is missing, accept only a single
   output token, since that completion has no inter-token interval.
4. Save the number of retained observations as
   `evaluated_successful_requests`. This can be lower than the successful
   count, even zero. Report coverage alongside the result. Unobserved
   completions contribute no passes. Attainment is passes divided by the
   full request total, including errors and incomplete requests.
5. Divide passes by the measurement span in seconds when both bounds are
   present and the span is positive. Otherwise use the benchmark duration
   clamped at zero. Zero seconds yields zero requests/s and leaves the
   attainment fraction intact. The overall request rate uses P5 instead.

Atlas adds integrity checks. Negative latencies fail the request. Missing
or nonfinite fallback duration leaves the summary absent. Discard a sidecar
level if its total differs from the report or its evaluated count exceeds
reported successes. Reject impossible counts on portable import. These
checks go beyond the observed reference helper.

For example, consider five requests over two measured seconds. Three
completed, one errored and one was incomplete. Of the three completions,
one passed only TTFT, one passed only ITL and one passed both. With all
three observations captured, the counts are five total, three evaluated
and one passing. Attainment is 1 ÷ 5 = 20% and goodput is 1 ÷ 2 = 0.5
requests/s. Two separate counts of two latency passes would overstate
joint attainment if treated as two joint successes.

#### P4. Shared SLO presets

Python and TypeScript load [one policy file](../config/slo_presets.json).
Every level needs at least 99% success. Divide successful requests by
successful plus errored plus incomplete requests. Missing counters or a
zero denominator cannot pass. This is a level check. For individual
goodput, keep the full denominator and apply the latency limits to each
observed completion as specified in [P3](#p3-joint-goodput).

| Preset | Prefill tokens/s | Maximum p95 ITL in ms |
|---|---:|---:|
| Classic | 1,300 | 26 |
| Low latency | 2,600 | 19 |
| Frontier | 1,000 | 50 |

Round the measured mean prompt length to the nearest integer with ties
to even. The p95 TTFT ceiling in milliseconds is
`min(10,000, 1,000 × prompt tokens ÷ prefill tokens per second)`. Both
latency limits are inclusive. At 26,000 prompt tokens, Classic permits
10,000 ms. Shorter prompts still have a tighter ceiling when their
calculated limit falls below the cap.

#### P5. Timing and identity

Use the full observed scheduler request span for request rate. Divide the
successful count by the nonnegative difference between last request end and
first request start. The rate is zero for a zero span. Use the observed
nonnegative cooldown. Keep output throughput on its scored window. Historical
reports without scheduler timing can use their recorded duration in the
typed reader. Never infer a missing prompt mean from that rate on v7.

The unique experiment key combines model, GPU type, GPU count, maximum
replicas, runtime version, dataset and the runtime configuration JSONB.
Normalize request amendments to sorted strings. Keep bare flags and typed
literal distinctions. Omit null configuration values and retain any
campaign recipe digest. The 16-character short key hashes the sorted JSON
representation for display and links. PostgreSQL uses the full configuration.

Run `uv run python -m scripts.db.migrate_runtime_config_key` in dry-run mode
against a copy before mixing existing and newly written identities. Review
changes and collisions. Stop on a collision. Preserve a backup and verify a
second dry run is empty after an approved migration. Historic bundles retain
their original identities. Migrate a restored copy before comparing new
writes. Never silently re-key a published export.

Atlas writes generation-only v7. Its typed runtime fields and key
serialization differ from the multi-capability v10 format. The writer
and backfill reject the additional embedding, rerank and decision payload
columns. Keep databases separate. To compare exports, match the exact
model revision, GPU type and count, replica count, runtime build, dataset,
request policy and normalized serving parameters. A short key alone cannot
establish a match. A cross-edition migration still needs the target schema,
canonical field rules and verified test vectors.

##### Comparing the two runtime keys offline

Give the comparison tool one local UTF-8 JSON object containing the unpacked
`system_config`. Keep private metadata outside Git. Passing an experiment
wrapper or a precomputed `runtime_config` can hide the original options.
The tool rejects these wrappers. It never writes to the database.

Use scalar values in `extra_args` and avoid names that collide after case
and hyphen normalization. Pass `attention_config` and `engram_config` as
JSON object strings with unique keys. The reference reads a list of strings
for request amendments. The comparison accepts an empty Atlas object, but
rejects a populated amendment mapping to avoid dropping its values. An
empty input object is useful only as the known default test case.

```sh
uv run python -m scripts.quality.compare_runtime_identity system-config.json
```

Add `--expect-reference-key` followed by 16 lowercase hex digits to check a
known reference value. Exit status 0 means the comparison ran and any
expected key matched. Status 1 means a different reference key and 2 means
invalid input. Only the two labeled keys go to standard output.

| Reconstructed input | Atlas key | Reference key |
|---|---|---|
| Empty object | `364ba77e2b603ef4` | `7830765182d77f09` |
| SGLang options in the [comparison tests](../tests/scripts/test_compare_runtime_identity.py) | `afef5de5d9642e56` | `d057cb5befbf7365` |

The [reference codec](../apps/engine/models/reference_identity.py) encodes
26 base strings, a sorted amendment list and up to six optional fields.
It hashes sorted JSON with default spacing and omits null extensions.
Queue capacity and engine sequence limits are separate fields. Check
residual settings even when hashes agree. An alias can affect only the
residual comparison. Weight-family grouping and artifact identity also
serve different purposes.

Both examples reproduce the earlier comparison outputs. The second input
is a reconstruction from the reported options. Six other original input
fixtures remain unavailable. Imported defaults, recipe environment names
and the ordered quantization tokens are only partly evidenced. The codec
uses the observed expert-parallel default and local definitions for gaps.
Keep native identities and residual conflict checks on all write paths.

#### P6. Console verdict

Use the stored generation prompt mean when present. A missing or nonpositive
mean cannot pass. Older flat rows can use the legacy input-rate proxy only
when their contract lacks the mean field. Display success as successful
divided by successful plus errored plus incomplete. Changing the availability
of the mean must never change the success policy.

#### P7. Participating GPUs

Prefer an explicit measured total. Otherwise use the run GPU count per
replica, falling back to configuration, multiplied by the declared replica
count. An unspecified replica count defaults to one. Label configured
capacity separately from measured allocation. Reject invalid divisors.

#### P8. Sustainable capacity and regression checks

Sort levels by increasing concurrency. Track the last passing level and stop
at two consecutive failures. One isolated failure can recover. If no level
passes, capacity is unavailable. At the selected level, multiply measured
total tokens/s by 60 and the 0.8 safety margin, then divide by the participating
GPU count. Use output tokens/s for the output-only variant. Neither quantity
is the per-user decode speed. For that speed, invert positive ITL quantiles
in milliseconds using 1,000 divided by ITL. Speed p95 uses latency p05.

#### Worked capacity example

A hypothetical sweep passes at 1, fails at 2, passes at 4 and fails at
8 and 16. The failure at 2 is isolated. The pair at 8 and 16 closes the
search with `C_max = 4`. Even if a historical report contains a pass at
32, that later point cannot raise the selected capacity. Given 2,000 total
tokens/s and 500 output tokens/s at 4 clients, two replicas with two
GPUs each yield the following configured-capacity estimates.

| Quantity | Calculation | Result |
|---|---|---:|
| Sustainable total tokens/min/GPU | 2,000 × 60 × 0.8 ÷ 4 | 24,000 |
| Sustainable output tokens/min/GPU | 500 × 60 × 0.8 ÷ 4 | 6,000 |
| Per-user median decode speed at 20 ms median ITL | 1,000 ÷ 20 | 50 tokens/s |

The client count and GPU divisor happen to be equal in this example.
Changing the replica count changes the configured divisor independently
of the client count. For measured GPU totals, use the measured divisor.

## 3. Invariants to preserve

- Verify the offline rank table against its existing digest before counting
  tokens. Rebuild a representative multi-turn file twice when changing the
  generator. Check the headers, joins and shared prefixes as well as the body.
- Preserve the seven-axis unique key, campaign recipe digest and recorded
  endpoint compatibility adjustments. A shortened display key cannot
  substitute for the database key.
- Keep the base duration budget for each primary rotation task. A per-level
  request budget changes the stop condition only for its declared levels.
- Read early-stop values from the same fields used in persisted metrics.
  Preserve the measured failure that stopped the sweep.
- Keep evaluation inputs and the performance corpus separate. Verify quality
  against the applicable grader before making a quality claim.
- Never commit generated conversations, raw request traces or a database dump.
  Validate a portable export in an isolated schema before transferring it.

### Seven porting risks

| Risk | Failure mode | Required check |
|---|---|---|
| 1. Broad sustainability patch | Pulls unrelated runtime or telemetry changes into a diverged implementation | Test observation guards and traffic keys in isolation, then compare the persisted verdict |
| 2. Token filler and boundaries | Counting pieces separately misses token merges when strings are joined | Recount the full decoded field and compare IDs, including header and whitespace |
| 3. Deserializer replacement | A fallback calls the patched factory recursively or leaves a process-wide change installed | Test delegation, malformed input, restoration and a second run |
| 4. Long-code budget | Updating conversation count alone leaves a smaller turn budget or a short duration | Check 256 × 19, the per-level request map, zero transient phases and opt-in status together |
| 5. Runtime identity | Historical key-value pairs and equivalent strings persist as distinct configurations | Compare canonical JSONB, retain bare flags and refuse collisions |
| 6. Edition inventory | New paths or changed locked bytes invalidate a clean checkout | Stage the intended paths, update the inventory, review it and verify again after commit |
| 7. Rotation duration | Removing the base duration can leave the rotation planner without a budget | Resolve all primary rotation tasks independently of per-level overrides |

## 4. Phased remediation

### Phase 1. Freeze and provenance

1. Save a clean revision, dependency lockfiles, workload registry and baseline
   policy. Record the source of each measurement. Treat an unrecorded knob as
   unknown.
2. Build a comparison ledger using Appendix A. Associate each finding with a
   test, an owner and an unresolved item if applicable.
3. Group changes by dependency as in Appendix B. Keep launch settings separate
   from the measurement changes.
4. Save an existing report and a sanitized export outside the checkout for
   replay. Avoid comparing a partial run with a full ladder.
5. Exit when the original revision, inputs and schema can be recovered
   independently. Record missing artifacts instead of inventing pins.

### Phase 2. Tokenizer and dataset parity

1. Freeze the offline tokenizer and inspect the fast tokenizer configuration.
   Preserve the five cl100k special-token declarations.
2. Verify ordinary text against the offline rank table. Include short and
   long numeric strings, contractions, whitespace, multilingual text and code.
3. Recount each final rendered field after decoding and trimming. The header
   is part of the token budget. Reject an input that cannot converge.
4. Restore the three default workloads. Check the long variant's turn count,
   budget map, prefix size, maximum duration and opt-in flag.
5. Rebuild the four files and compare their exact digests. Check the number
   of JSONL rows separately from the turn budget. Verify every prefix and
   prompt, including empty prefixes.
6. Exit after the input gate passes and the inventory reflects each source
   and tokenizer change. Report the tokenizer serialization difference
   separately from corpus equivalence.

### Phase 3. Runtime and measurement parity

1. Test the timing hook for a short request-limited run, a duration-limited
   run, unknown end times and restoration after an exception.
2. Verify the deserializer with a malformed later row. A short read should
   succeed until that row is requested. Check worker splitting and replay.
3. Exercise multi-turn and unique chat requests through the actual backend.
   Check the header on the wire, including after creating a worker.
4. Compare TLS settings on the endpoint probe and the benchmark client.
   Verify the settings are restored even after a failure.
5. Load the concurrency grid and validate the resolved route table and
   tokenizer path. Inspect the active constraints for each level.
6. Check shutdown during a claim, worker shutdown exceptions and retained
   history. Verify production resource use under representative load before
   increasing parallelism.

### Phase 4. Post-processing, PostgreSQL and SLOs

1. Check the zero-success and zero-prompt cases. Keep an all-error level for
   saturation even when no joint observations are available.
2. Exercise joint goodput with one completion passing TTFT alone, another
   passing ITL alone and a third passing both. Only the third qualifies.
   Repeat with one output token and no ITL. Check inclusive boundaries,
   a missing bound, zero duration and partial coverage through replay.
3. Compare the original scheduler timestamps, the stored request span and
   the extracted rate. Check that the selected storage layout matches the
   target. Reject unknown nested fields or incompatible scalar goodput.
4. Regenerate the shared golden fixture only for a deliberate policy change.
   Review the resulting verdicts before accepting new expected values.
5. Dry-run identity migration. Test bare flags, historical pairs, decimals,
   nulls and collision refusal. Re-export a disposable import, then replay
   it and verify zero added measurements.

### Phase 5. Console parity

1. Compare Python and TypeScript on passing levels, missing observations,
   partial failures, an isolated failure followed by recovery, and a pair
   of failures followed by an apparent recovery.
2. Check the inclusive 10,000 ms and 99% boundaries. Fail either a
   10,001 ms long-prompt TTFT or 98 successes in 100 requests.
3. Check a multi-replica run with and without a measured GPU total. Verify
   both the numeric divisor and its label. Keep the aggregate rate visible.
4. Rebuild the web bundle before browser tests. Verify the capacity view,
   chart thresholds, methodology, tooltips and exported units.

## 5. Verification gates

Run the following from the benchmark directory. The full input check writes
temporary files and needs enough disk space for the largest corpus.

```sh
uv run python -m scripts.quality.verify_performance_inputs
uv run python -m scripts.mi355x_rotation
uv run python scripts/parity_check.py
uv run pytest -q
uv run ruff check apps tests scripts
uv run ruff format --check apps tests scripts
uv run ty check apps tests scripts
bun --cwd=apps/web run typecheck
bun --cwd=apps/web run test:unit
bun --cwd=apps/web run build
BENCH_BROWSER=1 bun --cwd=apps/web run test:browser
uv run python -m scripts.quality.verify_edition verify
```

Add `--include-probes` to the input command to verify the six optional
files as well. This adds 6,960 fields to the four-file total of 69,708, for 76,668 overall.

The default input command prints the identity comparison and continues
through the corpus tests. For strict G1 verification run the following
command. It exits unsuccessfully with the current reconstruction. Report
this separately even if all ordinary token IDs match.

```sh
uv run python -m scripts.quality.verify_performance_inputs --require-reference-tokenizer
```

| Gate | Expected evidence |
|---|---|
| G1. Asset identity | The rank table matches the reference. The serialized tokenizer fails the reference check |
| G2. Tokenizer | Boundary tests, four pinned dataset digests and 69,708 prompt and prefix fields with zero ID discrepancies |
| G3. Shared SLO | The generated fixture matches byte for byte |
| G4. Web | Unit tests consume the fixture. The built console passes the browser suite on narrow and wide layouts |
| G5. Sustainability | Require 99% success, positive prompt length and capped p95 latencies. Check the two-failure stop rule |
| G6. Edition | Every tracked path has the correct mode and required hash |
| G7. Datasets and storage | Check default selection, long-code sizing, request span, generation payload, paired goodput, identity, isolated PostgreSQL import, re-export, collision and replay. Other capabilities remain open |
| Rotation | Each of the three tasks resolves a duration and fits its admitted profiles |

The PostgreSQL checks need disposable databases. Follow the
[setup instructions](../README.md#checks). Record skipped tests explicitly.
After intentional source changes, review the [edition update procedure](edition-reproduction.md)
and stage new tracked files before refreshing the inventory.

## 6. Open questions and evidence limits

- A byte-identical fast tokenizer still requires the serialized reference
  artifact or a reproducible conversion with the same digest. The corpus
  check covers ordinary text. Additional sample pairs without known source
  strings are excluded.
- Other capabilities require their builders, wire contracts, schema migration,
  readers and fixtures. An endpoint alias is insufficient evidence.
- P3 covers the observed goodput helpers. A paired trace from both runtime
  versions is still needed for a direct end-to-end comparison. Confirm
  server telemetry units with a measured sample before comparing engines.
- A configured GPU divisor can differ from devices actively participating in
  a scaled deployment. Store the measured total where possible.
- A local HTTP test cannot establish remote affinity, certificate trust,
  worker memory limits, scheduler recovery under failover or serving speed.
- Historical rows retain their original semantics. Re-evaluating an old sweep
  cannot recover missing measurements or levels that were never run.

## Appendix A. Drift ledger

| ID | Checkpoint | Phase | Atlas disposition |
|---|---|---|---|
| D1 | Input contracts | 2 | Four core files and six probes match the displayed SHA-256 pins |
| D2 | Defaults | 2 | Three selected |
| D3 | Long code | 2 | 256 conversations and explicit level budgets |
| D4 | Tokenizer | 2 | ID comparison implemented. Serialized identity open |
| D5 | Configuration | 3 | Extended grid and route aliases |
| R1 | Timing | 3 | Scoped end clamp |
| R2 | Memory | 3 | Single JSONL streaming and restoration |
| R3 | Routing | 3 | Chat affinity header |
| R4 | TLS | 3 | Shared CA configuration. Deployment check open |
| R5 | Sustainability | 4 | Success floor, TTFT cap and rate-level handling |
| R6 | Workers | 3 | Retention, thread limits and stop handling. Production limits open |
| R7 | Sampling | 2 | Turn requests converted to conversation samples |
| R8 | Routes | 3 | Same profile as D5 |
| P1 | Payload | 4 | Generation JSONB and optional per-level telemetry |
| P2 | Extraction | 4 | Default v7 and explicit typed export |
| P3 | Joint SLO | 4 | Single-token completions, window boundaries and partial coverage through replay |
| P4 | Presets | 4 | Shared JSON and golden fixture |
| P5 | Identity | 4 | Sorted amendments and migration collision check |
| P6 | Verdict | 5 | 99% success floor and capped TTFT |
| P7 | GPU count | 5 | Measured total or configured fallback |
| P8 | Capacity | 5 | Two-failure boundary and edition checks |

## Appendix B. Port sequence and dependencies

| Order | Change | Preserve |
|---:|---|---|
| 1 | Session affinity | Compatibility handlers and explicit caller headers |
| 2 | Worker memory and shutdown | Worker startup, exception cleanup and lease ownership |
| 3 | Observation guards and rate levels | Existing scheduler and campaign policy |
| 4 | Paired goodput | Metric reservoir, original report and portable transfer |
| 5 | Shared presets | Pinned verdict, golden comparison and UI labels |

Keep the dataset and tokenizer prerequisites ahead of these changes. Avoid
applying unrelated gateway, telemetry or serving changes from a larger patch.

## Appendix C. Independent review checklist

### C1. Evidence and method

1. Establish what each source actually shows. Separate the pinned baseline,
   a later revision, the former Atlas behavior and the proposed change.
2. Challenge the claim with a counterexample. Compare the report and stored
   values when all requests fail, when a file is short, when a prompt is
   missing and when two identity encodings collapse to the same key.
3. Check source text against the live implementation. Prefer an executable
   boundary test to a transcription of a diff against another checkout.
4. Recheck all numeric constants, units, workload products, denominators,
   rollback limits and Git inventory. Do not mark an unexecuted integration
   or an inaccessible reference file as verified.

### C2. Policy boundary

Recompute both policies from the same ordered levels. Keep the archived
summary separate. With a 26,000-token prompt and 100% success, 15,000 ms
TTFT p95 and 20 ms ITL p95 passed Classic before the recheck. The new
ceiling rejects that level. With both latencies inside their limits,
98 successes in 100 requests now fail and 99 pass. Two consecutive
failures still end the search. Re-scoring cannot recover unmeasured levels
or infer joint request goodput from aggregate percentiles.

### C3. Corrections to check during review

- A file field is not evidence of a valid digest. Inspect the pin and rebuild.
- An excerpt with a new helper is incomplete until its imports, call sites,
  cleanup path and error handling work together.
- A per-request joint success cannot be reconstructed from a scalar rate,
  separate percentiles or a reservoir with one example.
- A normalized display hash cannot repair duplicate database identities.
- A UI fixture generated by the same code under test is insufficient.
  Inspect independent boundary cases and compare the two implementations.

### C4. Source and test locations

| Concern | Executable check |
|---|---|
| Token IDs and joins | [Tokenizer tests](../tests/engine/domains/benchmarks/test_tokenizer_parity.py) and [full corpus verifier](../scripts/quality/verify_performance_inputs.py) |
| Streaming and affinity | [Streaming tests](../tests/engine/infra/test_guidellm_streaming.py) and [request handlers](../tests/engine/infra/test_request_handlers.py) |
| Observation pairing and persistence | [Collector tests](../tests/engine/infra/test_guidellm_goodput.py) and [generation backfill](../tests/scripts/test_generation_backfill.py) |
| Extraction contracts | [GuideLLM report tests](../tests/engine/domains/benchmarks/test_guidellm_081_smoke.py) and [comparison tests](../tests/scripts/test_comparison_extract.py) |
| Identity | [Runtime key tests](../tests/engine/models/test_run_identity.py) and [migration tests](../tests/scripts/test_migrate_runtime_config_key.py) |
| Console policy | [Golden comparison](../apps/web/tests/slo-parity.test.ts) and [domain tests](../apps/web/tests/domain.test.ts) |

### C5. Decisions and remaining checks

The choices in this edition are the native registry syntax, generation v7
storage, an explicit comparator format, the pinned latency policy and a
labelled configured fallback for per-GPU rates. Reassess storage before
enabling other capabilities. See [the evidence limits](#6-open-questions-and-evidence-limits)
for the remaining tokenizer, measurement and deployment checks.

### C6. Evidence to retain

Record the revision, input hashes, test commands, pass and skip counts,
duration, and differences that could change the verdict. Keep private
request traces, environment details and raw reports outside Git. A reader
should be able to repeat the offline gates using a normal checkout.

### C7. Recheck the implementation

Review a unified diff from the actual parent of the change. Verify that
it applies to the clean parent and yields the intended tree. Reverse the
diff against that tree and compare with the parent again. This catches
missing hunks and unintended file changes. It establishes patch integrity
for that parent only. Run the tests separately to check behavior.
