[Home](../README.md) · [API](../adr/0002-public-api.md) · [Capacity](../specifications/service-capacity.md) · [Statistical protocol](../bench/statistics.md)

# RFC 0002 · Comparing a new worker before rollout

**Proposed for 0.9.1.** The benchmark owner runs trials and preserves evidence. The Sillage worker reports what happened inside one request. The deployment owner decides whether to proceed, hold or restore the previous service. No performance or availability claim follows from this proposal.

**BENCH-01 · UNKNOWN.** It remains open whether the installed path can supply comparable observations for every supported operation, including failures before measurement. Reject a release comparison if the path, input, active fleet, result population or quality criteria cannot be reconstructed. A last-success dashboard can hide three failed attempts.

## Integrate with the existing package

The following inspection targets the local `llm-inference-benchmark` source revision `54601f06aa94280d40f17a525010b8646dff9f2e`. Recheck these integration points when the package changes. They describe software behavior and proposed additions, without asserting what a cluster has installed.

| Existing source and observation | Sillage pilot requirement |
| --- | --- |
| `apps/engine/infra/endpoint_probe.py` accepts HTTP 200 on `GET /v1/models`, checks the alias if the list is nonempty and sends a chat request with streaming enabled. The canary tests the HTTP status only. | Require a nonempty listing, an exact alias and a complete response with a valid end. A 200 response with no useful content fails. Time cold startup separately. |
| `config/guidellm_settings.yml` and `apps/engine/domains/benchmarks/ladder.py` exercise increasing concurrency. | Keep these points as a closed-loop screen. Add scheduled arrivals, bursts and injected failures on a dedicated test service before planning live load. |
| `apps/api/main.py` exposes `POST /api/comparison-series` and `POST /api/sustainable-assessment`. | Read these internal projections for triage. Preserve raw trials separately. Keep the two paths outside Sillage’s inference API. |
| `DESIGN.md` section 4 and `apps/engine/domains/benchmarks/database.py` identify one experiment and replace its current points. The optional history trigger is described in `docs/adr/0009-mi355x-continuous.md`. | Enable and verify history before repetitions. Assign an independent attempt ID before scheduling, even if a run never reaches the database. Test a retry and one conflicting delivery using the [failure drill](../bench/statistics.md). |
| `apps/engine/domains/benchmarks/eval_grader.py` grades selected coding tasks. The Intelligence page displays model-level information. | Preserve task grades and reference revisions. A general model score supplies context only. Each deployed task needs direct evaluation through its own client. |

## Keep an identity at each level

1. **Experiment.** Preserve `model_name`, `gpu_type`, `num_gpus`, `max_system_replicas`, `runtime_version`, `dataset` and canonical `runtime_config`. A configured replica ceiling does not establish a live count. Record observed participating GPUs and active replicas over time or leave normalized results undefined.
2. **Trial block.** Freeze artifact, processor, profile, gateway and policy digests, node allocation, workload and seed, offered timing, cache preparation, clock boundary and allowed factor. Make `path_class` and `gateway_digest` mandatory in the separate trial key, even though neither belongs to the existing seven axes. Keep raw attempts outside the replaceable latest view. Match only like paths for a version comparison. Hold back the confirmation workloads.
3. **Attempt.** A stable study ID, paired block, arm, fresh attempt ID, sequence and content digest identify each observation. Append before dispatch. Preserve failures, cancellations, interruptions and drain status. Retries reuse an event ID only for byte-identical delivery. Count reruns separately. Cap retries in advance.
4. **Cohort.** Reconcile each offered request once as correct and on time, completed outside the contract, failed or unresolved at drain. Keep late completions in a separate recovery view. The sum must equal scheduled arrivals. A lost event invalidates the denominator. Preserve the underlying distributions and request grouping for the paired analysis.

## Diagnose the first observable difference

Record a bounded diagnostic code, stage timing, prefill and decode work, queue depth, retained and recomputed positions, KV occupancy, evictions, active ranks, retries and final disposition. Link a restricted trace by attempt and request. Never place unique IDs, prompts, audio or page contents in metric labels. Compare durations within one monotonic clock. For cross-host attribution require synchronized clocks and an uncertainty bound or paired path measurements. An observed delay does not identify a cause.

| Signal | Alternative explanations | Distinguishing replay |
| --- | --- | --- |
| Slower first content with unchanged input | Admission backlog, lost KV reuse, slower prefill or buffered streaming | Compare scheduled versus dispatched arrivals, queue and first visible content. Replay a fixed prefix cold and warm, then bypass the gateway in a separate test. |
| OCR reads SALLE A instead of SALLE B | Transformed image, different processor, model error or wrong output association | Use a known page and ordered regions. Check sample identity and processor digest through each path. Any mismatch on this mandatory case stops the rollout. |
| A search result moves down | Wrong space, lost duplicate, order mismatch or changed score | Freeze the corpus and labels. Check indexed dimensions and top-k recall. Verify pair scores by original input index. |
| A transcript changes after finalization | Resampling, dropped audio or an invalid replacement | Replay chunk boundaries and silence. Check word error rate, finality, sample offsets and flush delay. Reject revisions of a final segment. |
| A multimodal answer ignores the image | Lost input or incorrect placement | Compare a question with the correct image, a swapped image and a deliberately absent required image. Inspect the first divergent stage. |

## Resolve competing verdicts

The package’s Python `assess_level` uses a success flag and inclusive p95 bounds. Its Classic first-token ceiling in milliseconds is `1,000 × prompt_tokens / 1,300` and its inter-token ceiling is 26 ms. The web `measurePoint` derives effective prompt length from rates and also checks successful divided by successful plus errored plus incomplete. Keep both readings. At equality the strict thresholds in the original [infrastructure brief](../architecture/requirements.md) can differ. The benchmark owner freezes one versioned policy, population, inequality and clock before a comparison. The raw cohort assessed under that policy controls eligibility. Until differences are explained, a disagreement or a missing value is inconclusive and blocks publication. The dashboard cannot upgrade a failed measurement.

A fictional pair at concurrency 32 illustrates the gap. A 1,560-token prompt gives 1,200 ms. With p95 inter-token latency of 19 ms, first-token p95 values of 800 and 1,040 ms both pass that local calculation. The second is 30% slower. An illustrative 10% alert on first content would start at 880 ms. The alert is separate from the proposed 5% fresh-queue guardrail in [qualification](../bench/QUALIFICATION.md). Neither proves a replicable change on one trial.

Compare each candidate against **both the previous version and a frozen accepted control**. Five successive 1.5% slowdowns compound to about 7.7%. Report absolute values, paired ratios and uncertainty. Keep every eligible attempt, including a failed last block. Never retry until a preferred result appears. Apply [predeclared decision rules](../bench/statistics.md) to a fresh confirmation set.

A deterministic contract violation blocks that profile immediately. Incomplete evidence or a provisional performance alert triggers investigation. A clean comparison can only move to the [capacity and failure replay](../specifications/service-capacity.md). A deployment owner still needs a rollback drill and a separate release decision.

## Reproduce the boundary without a service

The [optional bridge](../tests/check_benchmark_bridge.py) exercises the installed Python library against synthetic points. From this repository use a trusted, clean checkout of the pinned package with its development dependencies installed. Set `BENCH` to its root. The command imports local library code, makes no inference requests and needs no credentials.

```sh
"$BENCH/.venv/bin/python" -B tests/check_benchmark_bridge.py "$BENCH"
```

For the proposed end-to-end canary consume the negotiated event stream. Require useful content for this fixture, one finish reason, any requested usage record and exactly one end marker in order. A truncated 200 must fail. A tool-only or silence fixture needs its own declared completion criteria.

The pinned chat canary has no equivalent E05 reranking client in this exercise. Before scheduling E05, implement a client that sends the declared query and passages, checks score semantics and matches indices to originals. The [local contract examples](../tests/check_serving.py) exercise a possible decoded result. They do not establish wire interoperability.
