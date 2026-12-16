# Sillage

**Inference runtime design · 0.9.6 proposal · 16 December 2026**

Sillage is a proposed C++23 worker for a model service. The goal is to finish more useful work per allocated GPU-hour while keeping answers correct and interactive requests responsive. Start by measuring tuned vLLM and SGLang on the same workload. Test the smallest useful extension before implementing a separate scheduling loop. Keep the extension if it satisfies the predeclared need.

This repository contains design contracts, model inventories, Lean models and executable host checks. There is no deployable GPU server here. The B300 and MI355X targets share correctness requirements and need separate performance results. **No serving profile is qualified.**

## Start here

**What should a worker evict?** Two withdrawals can free the same bytes. One forces two queued requests to repeat eight positions. The other preserves one complete restart and repeats four. [See the case in French](research/frontier/reprise.html) · [Read the paper and the source comparison](research/frontier/premix.md) · [Inspect the Lean proof](specifications/retention.md) · [Reproduce the CPU checks](tests/conformance/changes/retention/README.md)

The [first experiment](bench/restore-study.md) holds the model and memory budget fixed. It asks whether fewer repeated positions also reduce client wait after accounting for the planner. [The decision](adr/0005-local-retention.md) and [trace contract](rfc/0005-restart-traces.md) are proposals.

- [Trace a paper into the C++23 skeleton](architecture/host-slice.md). Follow an input from the offline inspector to a CPU calculation. Exchange one scheduling policy or attention reduction and run the same 12 cases. For the [application path](runtime/adapters/routing/compatibility.md), Conduit is the internal AIPC gateway.
- [Change one scheduling rule or one attention primitive](bench/change-cost.md). The [CPU comparison](bench/attention-merge.md) runs isolated vLLM and SGLang arithmetic on the same examples. It includes a shape-compatible mistake that changes 9 to 1.
- [Compare the two engines in source](bench/engine-controls.md). Five core paths share names, including discovery. Test each response through the actual gateway.
- [Check one model](specifications/catalog.md). Separate the 23 initial checkpoints from the four visual revisions. Rights and hardware results remain open.
- [Generate an image or a clip with sound](adr/0004-visual-generation.md). Compare Qwen-Image and MiniMax H3 with [existing executors](bench/visual-serving.md). See the [five media operations](rfc/0004-media-jobs.md).
- [Follow a request](runtime/adapters/http/cache-policy.md). A client quota, a feasible GPU reservation and permission to reuse state each need their own decision.
- [Plan the first trial](rfc/0003-client-validation.md). Start with text and a separate embedding control. The [review record](reviews/service-policy.md) lists unresolved assumptions.

## Scope of the service

[Seven core operations](runtime/adapters/http/task-api.md) cover text and multimodal answers, embeddings, structured encoding, reranking, OCR and offline or streaming speech. Two more create an image or a video. Discovery and three video management operations bring the proposed interface to **13 method and path pairs** under `/v1/`.

The [28 core cases](bench/task-profiles.csv) and [four visual cases](bench/visual-profiles.csv) give **32 test profiles**. Of these, 26 are service candidates, four are references and two are internal. A candidate is a test plan. Only authorized, available and qualified aliases may appear in discovery.

## Start with one request

An application asks for a summary. The gateway resolves the model alias. The service verifies the input and the active deployment, then selects a legal starting point in the model’s cached history. The coordinator reserves memory on each GPU. The rank workers execute the plan. The request owner publishes the answer and tracks outstanding work until each physical buffer can safely be reused.

[Trace a returning request](architecture/request-walkthrough.md) · [See the worker boundary](runtime/README.md) · [Find a document by topic](INDEX.md)

| Decision | Start here | Evidence or stopping condition |
| --- | --- | --- |
| What should we build first? | [First experiment](ROADMAP.md) · [Architecture choices](architecture/decisions.md) | [Common controls and reversal criteria](bench/architecture-duel.md) |
| Why did a matching prefix run again? | [Restore trace](rfc/0005-restart-traces.md) · [Counter definitions](runtime/adapters/metrics/prefill.md) | [Local count checker](tests/check_restart_trace.py) · [Matched study](bench/restore-study.md) |
| What may an application call? | [API decision](adr/0002-public-api.md) · [Routes and formats](runtime/adapters/http/task-api.md) | [Profile eligibility and rollback](specifications/serving.md) |
| Which files can the worker load? | [Model families](models/fleet/README.md) · [Pinned artifacts](models/fleet/checkpoints.csv) | [Weight audit](models/fleet/configuration.md). Hold export 21 pending reconciliation of 410 scale entries. |
| How do we detect a regression or plan a deployment? | [Benchmark integration](rfc/0002-benchmark-admission.md) · [Service capacity](specifications/service-capacity.md) | [Service objectives](bench/QUALIFICATION.md) · [Independent trial design](bench/statistics.md) |
| What is established? | [Claim register](evidence/README.md) · [Scope and counterexamples](specifications/README.md) | [Review procedure](rfc/0001-verification.md) · [Implementation gaps](tests/conformance/failures.md) |

## Reproduce the checks

Use Python 3.10 or later. Run from the repository root. If the system Python is older, invoke the installed interpreter explicitly, for example `python3.12 tools/check.py quick`. The first command is local and needs only the Python standard library. The second also builds the C++23 fixtures and replays all registered Lean statements with the [pinned toolchain](formal/README.md). The reference host is Linux x86-64 with GCC 14.

```sh
python3 tools/check.py quick
python3 tools/check.py
```

Run `python3 -B tests/conformance/changes/pipeline.py --details` to see which objects change. To inspect just the restart and attention cases, run `python3 -B tests/conformance/changes/verifier.py --details`. The [optional comparison](bench/attention-merge.md) also needs PyTorch and two local repositories.

For the optional online metadata audit, use `python3 tests/check_configs.py --online`, `python3 tests/check_weights.py --online`, `python3 tests/check_catalog.py --online` and `python3 tests/check_visual_profiles.py --online`. These checks read public configurations, indices, bounded header ranges and publisher card labels. A successful metadata comparison does not authorize loading a model.

For a separate local codec check, run `python3 tests/check_media_files.py` with FFmpeg and ffprobe installed. It creates temporary synthetic media. The [review notes](reviews/visual-serving.md) explain what these checks leave open.

[Contribution rules](CONTRIBUTING.md) · [Instructions for agents](AGENTS.md) · [Verification details](tools/verify/README.md) · [Check runner](tools/check.py)
