[Fleet](../models/fleet/README.md) · [46 device statuses](../models/fleet/checkpoints.csv) · [Company comparison](company-study.md) · [Tests](../tests/conformance/model-import.md) · [P0 scorecards](QUALIFICATION.md)

# Turning a checkpoint inventory into a fair runtime study

The [fleet register](../models/fleet/checkpoints.csv) has one row per checkpoint with separate correctness and performance fields for each vendor. All 46 checkpoint-device pairs are untested. The dataset count is reported once per artifact. It supplies neither a quality verdict nor device evidence.

## Establish evidence in the right order

| Evidence | Required record | Valid conclusion |
| --- | --- | --- |
| Public metadata | [Observed config and tree](../models/fleet/checkpoints.csv), assigned adapter and [registry trace](../research/engines/registry-matrix.md) | A candidate loading path and named uncertainties |
| Artifact lock | Internal immutable revision, selected manifest, hashes of weights, scales, model code, renderer assets, processors, generation and prediction heads | Which bytes and effective constants will be tested |
| Import and plan | Role coverage, inverse packing, precision report, stage map, target, topology, supported buckets, measured peak and refusals | Whether a particular plan can be attempted |
| Device correctness | Independent oracle, numerical margins, first divergence, [failure suite](../tests/conformance/model-import.md), session and quality receipts | Only that target, feature set, precision and image passed |
| Paired release | Both targets correct on the same contract with no unresolved mandatory features | Common functional support |
| Performance | Raw attempts, allocations, failures, metrics, uncertainty and counterfactual | One speed judgment per qualified target and workload |

The CSV's `registry_review` describes the wrapper or alias check only. `extra_probe` points to the row-specific risk. Keep one canonical checkpoint row. Store each experiment separately in an append-only attempt record keyed by checkpoint, target, engine build, feature contract, topology, numerical profile and run ID. In that record fill `effective_artifact_id` with the approved lock, `image_digest` with an immutable image, `reference_id` with the oracle and tolerance version, `first_divergence` with the earliest failing operation, and `evidence_path` with the run record. For correctness distinguish untested, blocked, failed and passed. For performance distinguish unmeasured, inconclusive, regressed, equivalent and improved under the [statistical rules](statistics.md).

## Four parallel P0 studies

| Track | First contrasts | Change one thing | What would reverse the recommendation |
| --- | --- | --- | --- |
| A · Completed sessions per GPU-hour | 01/03 for rendering, 09 and 15 for pooled hybrid recovery, 22 for large KDA state | Sweep exact restart bundles and peer routing independently. Then enable joint scheduling. Replay real 19-turn sessions with pauses and cold arrivals. | Gains arise from prompt changes, approximate replay, truncated context or starving new sessions. |
| B · Stable offered load | 17 dense, 20/21 with different activation scaling, 12 with recurrent state | Hold exact artifact and visible delivery constant within each comparison. Sweep prefill chunk, graph shape, single-projection reuse and verification separately. | A lower kernel time leaves end-user gaps and queue instability unchanged, or violates the class policy. |
| C · Single-node useful MoE throughput | 05/08, 09/11, 18/19, 22 and 23 | Freeze logical routes for the operator test. Compare placements using actual histograms and [tile waste](../runtime/providers/expert-shapes.md). Use live routing for serving. | A faster local pack shifts work to communication, changes output quality or increases the slowest rank. |
| D · Time to qualify | Case 1 new export of an existing graph. Case 2 new supported composition. Case 3 unforeseen primitive. | Compare the same change in our reader and the least invasive incumbent extension. Measure engineering and qualification time separately. | A supposed recipe change needs core scheduler edits, new unpriced kernels or longer total effort. |

These rows are **stress choices**, not a change to the full 23-row qualification scope. Pair engine runs within a checkpoint. Comparing two checkpoints in the table isolates a design question only when their other differences are measured. No studied revision is a blind holdout. For D pre-register the next unseen approved revision, its allowed operations and evaluation tasks before receiving the implementation. Use the existing rows as rehearsals and publish reclassification from R0/R1 to R2/R3.

## Equal numerics and tuned deployments answer different questions

1. **Numerical match.** Fix original weight and activation scheme, attention and recurrent state, communication precision, prompt bytes, modality and output policy, maximal effective context, tool options, draft and accepted verification law. Use the same hardware type and allocation per comparison. If a candidate cannot honor the profile, report the gap. A software unpack path can establish feasibility and remains a separate measured implementation.
2. **Best qualified deployment.** Allow vendor-native tuning and separately approved conversions under the same quality, latency, context and reliability gates. Charge packing and startup, staging and persistent residency. Name the effective arithmetic. Measure the installed image and the best eligible alternative at frozen commits with equal tuning opportunity.
3. **Extension control.** Expose the proposed optimization inside an incumbent where practical. The decision concerns the added benefit of owning the runtime. Isolate direct worker, in-cluster and client path under the [company protocol](company-study.md).

| Real trap | Required split |
| --- | --- |
| [Qwen4 vLLM recipe](https://recipes.vllm.ai/Qwen/Qwen4-35B-A3B) for MI350X and MI355X re-quantizes the FP8 checkpoint's experts. [SGLang recipe](https://docs.sglang.io/cookbook/autoregressive/Qwen/Qwen4-35B-A3B) includes altered recurrence or cache settings in proposed launch paths. | Record actual expert format, recurrence, effective context and prefix mode. A native FP8 run cannot be paired as identical numerics with online MXFP4. |
| [Mistral Large](../models/fleet/mistral.md) has original source weights, online conversion and a separate AMD Quark export. | Three distinct artifact or effective precision records. Never transfer 19's reported data to 18. |
| [Inkling guide](https://github.com/lightseekorg/tokenspeed/blob/82ba0099ef4d4108530ee36e22b5e4c95f37b2d7/docs/recipes/inkling.md#L1-L23) uses different exports by vendor. | A B300 NVFP4 result cannot fill the requested MXFP4 cell. Record a separate tuned comparator. |
| [DeepSeek bounded replay](../models/fleet/deepseek.md) can trade quality for memory. | Exact restart and bounded reconstruction need separate eligibility, quality reports and prefix identities. |
| Target quantization (`FP8`, `MXFP4`) shrinks target verification latency faster than launch-bound drafting [F17](https://arxiv.org/abs/2505.22179). | Never project a BF16 relative speculative speedup onto an FP8 or MXFP4 fleet row even when mean accepted length `τ` matches; measure `K=0` vs. speculation per exact quantized artifact and log concurrent KV batch-slot loss. |

## Dataset holes and operator handoff

The nine unknown entries concern 18 (three), 20 (one), 22 (three) and 23 (two). First establish the actual dataset IDs and versions, sampling, templates and judge configuration for each existing entry. No names have been invented. Add receipts by dataset digest and task, with sample count, metric direction, confidence interval, excluded cases, per-task floor and signed-off quality margin. Keep operational load tests separate from capability datasets. Re-run any evidence that cannot be attributed to the actual profile.

For the supplied long workload record positions after rendering and media expansion, the prefix, generation reserve and truncation policy at every turn. A 237,000-position prompt under a 262,144 cap leaves 25,144 positions **before** any additional media, system text or output reservation. Preserve requests beyond the limit as explicit policy outcomes. Carry the [two latency classes](../architecture/requirements.md) and their open metric conventions through the run. Never infer a company SLA pass from a kernel benchmark.
