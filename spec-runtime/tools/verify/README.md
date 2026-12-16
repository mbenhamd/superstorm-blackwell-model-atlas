[Design](../../README.md) · [Lean setup](../../formal/README.md) · [Claims](../../evidence/README.md) · [Workflow](../../.github/workflows/verify.yml)

# Reproduce the verification gate

The gate also checks [KV-03](../../specifications/retention.md) on an exact menu. Run the [Lean, C++ and Python comparison](../../tests/conformance/changes/retention/README.md) independently or use the full driver. The [accounting control](../../tests/check_restart_trace.py) runs in both quick and full suites. Three additional terminated probes test missing dependencies, duplicated physical bytes and a deficit on the wrong rank.

Use the [pinned distribution](../../evidence/sources/lean.md), Python 3.10+ and GCC 14 with C++23. Put the distribution's bin directory on PATH for all commands, including subprocesses in temporary directories. The [workflow](../../.github/workflows/verify.yml) includes the exact archive checksum and extraction commands for Linux x86-64. Normal verification uses local inputs and does not fetch packages.

From the repository root run the following. The optional audit output must be a new file outside the checkout. Omit the option for the normal gate.

```sh
python3 tools/verify/check.py
python3 tools/verify/check.py --audit ../theorem-types.jsonl
```

| Check | What must happen |
| --- | --- |
| [Driver](check.py) | Verify source inventory, pinned version and commit. Copy source and Lake configuration into a temporary directory, build every listed module with warnings as errors, and require the exact compiled module set. Ignore local build products. |
| [Replay](Replay.lean) | Read the new compiled modules in a separate process. Replay project logic into a fresh environment importing Std. Reject project axioms and unexpected unsafe or partial declarations. Record compiler-generated execution companions separately. |
| Dependency audit | For every replayed constant collect transitive axioms. Permit only `propext`, `Classical.choice` and `Quot.sound`. Bind registered theorems to their module, elaborated type fingerprint and actual dependency set. |
| [Reviewer challenge](../../reviews/formal-statements.md) | Compile the extra same-generation example from the review as Lean input. The surrounding shell fragment is never executed by the driver. |
| [Finite checks](finite.py) and [host checks](../../tests/check_memory.py) | Recompute bounded witnesses byte for byte. Build and execute both C++23 host fixtures ([memory](../../tests/check_memory.py) and [adaptive speculation & joint refund](../../tests/check_speculation_policy.py)). |
| [Rejection tests](negative.py) | Require a valid compiled control. Challenge the checker with holes, a hidden dependency, an unused axiom, unsafe code and a native proof shortcut. Verify expected diagnostics. |
| [Valid but weakened statements](check.py) | Compile and replay two changes that Lean accepts. One restricts retirement to generation zero. The other drops active reads from the definition while preserving the theorem type. Require a type and source mismatch respectively. |
| [Mutation tests](mutations.py) | Compile twelve pristine formal modules, 27 independent witnesses for changed behavior and 27 altered inputs whose unchanged targeted proofs must fail for the expected reason. |
| [Review rules](review.py) | Test identity, author exclusion, head, allowlist, dismissal and blocking review examples. Check the registry and exact [baseline](../../evidence/baseline.json). |

The driver also runs [route checks](../../tests/check_serving.py), [capacity examples](../../tests/check_qualification.py), [card joins](../../tests/check_catalog.py), [client results](../../tests/check_task_results.py), [service policy](../../tests/check_cache_policy.py), [media bindings](../../tests/check_visual_profiles.py), [serialized job tests](../../tests/check_visual_jobs.py) and ten drift controls. The drift controls change two performance requirements, speech transport, an encoding schema, two rights labels, an expiry boundary, a model partition, cancellation and a dispatch lease. The [local file test](../../tests/check_media_files.py) is locked and runs separately because it needs FFmpeg. The [optional integration test](../../tests/check_benchmark_bridge.py) depends on a separate pinned checkout and is excluded from offline execution. Its source is locked.

The [C++23 slice](../../architecture/host-slice.md) exercises the proposed import boundaries on a test subtree. Its [driver](../../tests/conformance/changes/pipeline.py) checks local includes and compiler dependencies, injects a forbidden numerical import and runs twelve cases with four pairs of linked implementations. These input costs are synthetic. Device execution and the application route through Conduit remain untested.

The [change trials](../../bench/change-cost.md) add two link-time substitutions. The driver runs the [host fixtures](../../tests/conformance/changes/verifier.py) including negative controls in optimized builds. The [PyTorch source comparison](../../tests/conformance/changes/comparer.py) is locked but optional because the upstream object stores and Python packages are external. Neither check enlarges a Lean statement or certifies a GPU.

The lock is conservative. A changed definition, underlying owner contract, approved premise, type, toolchain, driver or test reopens review. A type fingerprint is SHA-256 of Lean's printed elaborated expression in this exact toolchain. It is not a test of logical equivalence. There are also named input hashes for definitions whose bodies do not occur in that expression. The lock does not prove that a new requirement was remembered.

## Propose a change without approving it

First check the trusted base. Make the smallest source change and record the independent statement assessment including the model hashes in the [review](../../reviews/formal-statements.md). Add the distinguishing counterexample. Generate the proposed lock as a new external file.

```sh
python3 tools/verify/check.py --candidate ../proposed-lock.json --audit ../proposed-types.jsonl
diff -u evidence/baseline.json ../proposed-lock.json
```

A difference is expected for a changed input. Compare against the last trusted release's lock and source, not solely the current working tree. Inspect the changes in the elaborated types and every referenced definition. Only after independent review, place the candidate in the change under review and rerun the normal check. Require approval on the final revision. An unchanged theorem name or a regenerated hash never establishes preservation of meaning.

## Hosting requirements

The repository includes a GitHub Actions workflow. No hosted integration or branch policy is installed by this design release. Establish a trusted initial base containing the [review policy](review.py) under a separate owner decision. Set repository variable `FORMAL_REVIEWER_IDS` to independent human reviewers' comma-separated numeric account IDs. Protect changes to the workflow and verifier externally. Require pull requests, current branches, stale-approval dismissal, review of the most recent changes, both checks and no direct bypass on protected branches. A bootstrap pull request without the base policy cannot certify itself.

For a changed lock or verifier the review job loads the policy from the base revision. It uses the [chronological reviews endpoint](https://docs.github.com/en/rest/pulls/reviews) and requires an allowlisted non-author approval for the exact proposed head. A later dismissal or outstanding requested change from an eligible reviewer blocks it. The [review events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) rerun the check. A push runs verification only. Account eligibility is a mechanical check. The organization remains responsible for reviewer independence and actual examination.

The trust base includes the pinned Lean kernel, standard distribution, compiled-file reader, build tools and reviewed scripts. Replay uses that same kernel. Build unreviewed sources on isolated workers without production credentials. Separate human inspection and a second independent checker are still appropriate for high-consequence guarantees.
