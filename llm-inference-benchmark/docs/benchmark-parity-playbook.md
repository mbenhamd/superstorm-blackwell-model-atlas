# Benchmark-result drift audit and remediation playbook

## Audit metadata

The 23 December 2026 audit compares generation runs for unique prompts,
multi-turn chat and agentic code. The optional long-code workload matters
because an earlier registry selected it by default. This is a technical
rewrite for the Atlas implementation. It preserves the findings, decisions,
checks and unresolved items. It does not reproduce the original patch text or
certify a line-by-line transcription.

The baseline policy requires observed successful requests, a positive prompt
length and two passing latency percentiles. A later policy adds a 99% success
gate and a 10,000 ms TTFT cap. The audit discusses both. This edition uses the
first policy throughout. See [the decision record](adr/0013-generation-parity.md)
before comparing results from another edition.

## Executive summary

A serving recipe can remain unchanged while the workload, tokenizer, time
window or denominator changes. Any of those differences can move a throughput
ranking. Rebuild and verify inputs first. Then compare a single level through
the request handler, GuideLLM report, storage and console. Only after that
comparison should two sweeps share a ranking.

The reproducibility checks below run without a serving endpoint. They establish
input identity and computation rules. A claim about serving performance still
requires a measured run on the specified hardware and software.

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

The reference inventory has 13 workloads, including three non-generation
capabilities. Atlas retains its twelve-entry registry, its `datasets` root and
its `chat` shorthand. The engine converts this shorthand to the chat
completions endpoint. This playbook covers the following four generation
inputs in [datasets.yml](../config/datasets.yml).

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

#### D2. Default selection

The previous ten defaults included long-context probes. Choose the three
default rows above for the primary comparison. Keep smoke, prefill threshold,
long-context and graded workloads opt-in. Performance runs do not establish
model quality. A graded workload requires its own pinned input and grader.

#### D3. Long-code sizing and budgets

The earlier 96-conversation input changes to 256 conversations. The long
variant has zero warmup and cooldown and a 1,800-second fallback. Where a
request budget exists it replaces the duration limit. Never report 1,800
seconds as the observed duration.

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

The local fast tokenizer is a reconstruction. Its serialized JSON has a
different digest from the reference file. Corpus parity cannot establish
equality on arbitrary strings, special-token handling or model-native chat
templates. Do not mix the accounting tokenizer with the serving model's
context or grading tokenizer.

#### D5. GuideLLM configuration

Use [the frozen profile](../config/guidellm_settings.yml) with GuideLLM
0.8.1. The default streams are 1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 160, 192,
224 and 256. The profile keeps a 360-second limit, 20% warmup and cooldown,
one PyTorch loader worker, a generative metric sample size of one, backend
validation and disabled redirects. Explicit level budgets and forced rates
can restrict the grid. A configured stream is not evidence that it ran.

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
the index of valid results. Check finite budgets separately from replay.

#### R3. Conversation affinity

The [chat handlers](../apps/engine/infra/request_handlers.py) use the first
request ID as `X-Session-Id` for subsequent turns. An explicit header wins
regardless of case. Verify that independent conversations receive distinct
IDs, that compatibility formatting preserves the header and that unique
prompt prefixes do not mutate caller-owned lists. A header can enable
routing affinity only when the serving infrastructure honors it.

#### R4. TLS and credentials

Keep HTTPS verification enabled. The harness resolves a CA bundle from
`REQUESTS_CA_BUNDLE` or `SSL_CERT_FILE` and aligns the two variables for
GuideLLM and spawned workers. Explicit run settings take precedence over
inherited settings. Restore the surrounding environment on exit. Validate
the actual certificate chain separately in each deployment. Never commit
credentials or a private trust bundle.

#### R5. Early stopping

Require a successful observation and a positive prompt length. Use the same
latency rules as the console. Preserve failed levels in the sweep, including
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

The Atlas YAML stores a turn count in `sample_requests`. The loader computes
conversation samples separately. For chat, 28,000 turn requests correspond
to 3,500 loader samples. For long code, 4,864 correspond to 256. Keep these
distinct from a per-level request limit and the metric reservoir size.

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
Optional fields include TPOT, mean output tokens per iteration and joint
goodput. Missing optional measurements stay absent. Preserve the report
without injecting derived prompt means or throughput. Atlas retains its
portable termination projection for historical sweep evidence.

The reference describes capability-exclusive payloads for generation,
embedding, rerank and decision. This edition implements the generation path.
Do not place another capability into a generation payload.

#### P2. Offline extraction

Run `uv run python -m scripts.extract_run_metrics --help` for the report
interface. The default uses the generation parser. Use `--layout typed` for
a historical flat layout. Inspect one level and its counts before processing
a whole directory. Raw results are excluded by default. A JSONL extraction
is an intermediate representation, not a portable database bundle.

#### P3. Joint goodput

Capture per-request numerical observations before reservoir cleanup.
A request qualifies only if the same completion passes both latency tests.
Independent p95 values cannot establish the joint fraction. The sidecar
`goodput.json` maps level strings to counts and preset summaries. Reconcile
the totals with the report. Leave goodput unknown for absent observations,
inconsistent counts or an unusable time window. A level with observations
and no passing requests can have measured zero goodput.

The Atlas calculation uses inclusive overlap with the measurement window,
positive prompt tokens, more than one output token and both latency values.
For each preset it stores passing requests, passing divided by all requests
including errors and incompletes, and passing divided by measured seconds.
The exact reference helper bodies for all edge cases remain unconfirmed.
The portable reader checks the nested fields and counts. Keep this object
separate from a historical scalar request-goodput rate.

#### P4. Shared SLO presets

Python and TypeScript load [one policy file](../config/slo_presets.json).
The minimum success-rate field is retained as reference metadata. The
pinned verdict uses successful observation presence and latency.

| Preset | Prefill tokens/s | Maximum p95 ITL in ms |
|---|---:|---:|
| Classic | 1,300 | 26 |
| Low latency | 2,600 | 19 |
| Frontier | 1,000 | 50 |

For a measured mean prompt length rounded to the nearest integer with ties
to even, the p95 TTFT ceiling in milliseconds is 1,000 × prompt tokens ÷
prefill tokens per second. Both ceilings are inclusive. For example, a
26,000-token prompt at the classic preset permits 20,000 ms. Applying the
later 10,000 ms cap would change that result.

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
2. Verify that long prompts use the uncapped threshold and that a valid
   observation can pass with a success rate below 99%. Show that rate.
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

| Gate | Expected evidence |
|---|---|
| Inputs | Four pinned digests, 69,708 prompt and prefix fields, zero ID discrepancies |
| Rotation | Each of the three tasks resolves a duration and fits its admitted profiles |
| SLO | The generated fixture matches byte for byte and the web tests consume it |
| Storage | Isolated PostgreSQL import, re-export, collision and replay tests pass |
| UI | Built console passes the browser suite on narrow and wide layouts |
| Inventory | Every tracked path has the correct mode and required hash |

The PostgreSQL checks need disposable databases. Follow the
[setup instructions](../README.md#checks). Record skipped tests explicitly.
After intentional source changes, review the [edition update procedure](edition-reproduction.md)
and stage new tracked files before refreshing the inventory.

## 6. Open questions and evidence limits

- A byte-identical fast tokenizer still requires the serialized reference
  artifact or a reproducible conversion with the same digest. The corpus
  check covers ordinary text. Additional sample pairs without known source
  strings are excluded.
- Other capabilities require their original input contracts, schema migration,
  readers and fixtures. An endpoint alias is insufficient evidence.
- The local goodput window and token eligibility rules are explicit in P3.
  Validate edge cases against paired request traces before claiming exact
  equivalence with a different implementation.
- A configured GPU divisor can differ from devices actively participating in
  a scaled deployment. Store the measured total where possible.
- A local HTTP test cannot establish remote affinity, certificate trust,
  worker memory limits, scheduler recovery under failover or serving speed.
- Historical rows retain their original semantics. Re-evaluating an old sweep
  cannot recover missing measurements or levels that were never run.

## Appendix A. Drift ledger

| ID | Checkpoint | Phase | Atlas disposition |
|---|---|---|---|
| D1 | Input contracts | 2 | Four generation files pinned. Other capabilities remain open |
| D2 | Defaults | 2 | Three selected |
| D3 | Long code | 2 | 256 conversations and explicit level budgets |
| D4 | Tokenizer | 2 | ID comparison implemented. Serialized identity open |
| D5 | Configuration | 3 | Extended grid and route aliases |
| R1 | Timing | 3 | Scoped end clamp |
| R2 | Memory | 3 | Single JSONL streaming and restoration |
| R3 | Routing | 3 | Chat affinity header |
| R4 | TLS | 3 | Shared CA configuration. Deployment check open |
| R5 | Sustainability | 4 | Positive observations and rate-level handling |
| R6 | Workers | 3 | Retention, thread limits and stop handling. Production limits open |
| R7 | Sampling | 2 | Turn requests converted to conversation samples |
| R8 | Routes | 3 | Same profile as D5 |
| P1 | Payload | 4 | Generation JSONB only |
| P2 | Extraction | 4 | Default v7 and explicit typed export |
| P3 | Joint SLO | 4 | Numeric capture, sidecar and round trip. Edge equivalence open |
| P4 | Presets | 4 | Shared JSON and golden fixture |
| P5 | Identity | 4 | Sorted amendments and migration collision check |
| P6 | Verdict | 5 | Successful observation and latency checks |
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
