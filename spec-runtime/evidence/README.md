[Design](../specifications/release.md) · [Register](claims.yaml) · [Review lock](baseline.json) · [Procedure](../rfc/0001-verification.md) · [Rebuild](../tools/verify/README.md)

# Evidence that can travel with a claim

The [register](claims.yaml) is the authoritative classification for this workstream. It uses the JSON subset of YAML 1.2 with unique keys, no execution tags and no parser dependency. One row describes one conclusion at its stated scope. It includes a stable ID, priority, owning document, assumptions, counterexample, gap and reversal condition. Grouped Lean declarations include supporting facts and controls. A lemma, control or compiler-generated theorem is not a separate engineering guarantee.

| Status | Count | What supports it here |
| --- | ---: | --- |
| PROVEN | 19 | [Nine Lean contracts](../specifications/README.md), 109 named declarations across 12 registered modules including controls, replay and [independent AI statement review](../reviews/formal-statements.md). |
| MODEL_CHECKED | 2 | [Archived finite results](counterexamples/finite.json) regenerated from [all bounded inputs](../tools/verify/finite.py). |
| TESTED | 2 | [Host memory fixture](../tests/check_memory.py) and [adaptive speculation & refund host fixture](../tests/check_speculation_policy.py) rebuilt in the verification run. |
| SOURCED | 1 | [Pinned Lean implementations and release](sources/lean.md). |
| MEASURED | 0 | No evidence adapter or raw service run. The [measurement policy](benchmarks/README.md) blocks this promotion. |
| HYPOTHESIS | 4 | The [withdrawal policy](../adr/0005-local-retention.md), [host comparison](../bench/architecture-duel.md), [client API decision](../adr/0002-public-api.md) and [planning screen](../specifications/service-capacity.md) still need their own experiments. |
| UNKNOWN | 10 | [Live restart evidence](../rfc/0005-restart-traces.md), [physical correspondence](../specifications/release.md), vendor qualification, [live publication](../specifications/serving.md), [complete benchmark evidence](../rfc/0002-benchmark-admission.md), [artifact eligibility](../specifications/catalog.md), [policy enforcement](../adr/0003-service-policy.md), [installed client results](../rfc/0003-client-validation.md), [media feasibility](../adr/0004-visual-generation.md) and [job durability](../rfc/0004-media-jobs.md) remain open. |

[KV-03](../specifications/retention.md) adds one reviewed mathematical claim with 18 declarations. The [finite comparison](../tests/conformance/changes/retention/README.md) stays scoped to its two-waiter inputs. It does not promote a host or performance claim. The [planning model](../formal/SpecRuntime/Qualification/Screen.lean) is replayed with the source inventory. Its arithmetic lemmas are candidate support for LOAD-01. The [independent statement review](../reviews/serving-screen.md) describes the scope. The 91 previously registered declarations keep their classifications. No host result or deployment claim is promoted by this change.

These are evidence types, not levels on a single ladder. A proved theorem cannot upgrade a host result, a paper cannot upgrade a service objective and successful tests cannot remove an unmodeled premise. Create separate records for the mathematical law, code behavior, source characterization and device result.

## Governance

The [baseline](baseline.json) records source hashes, registered theorem type fingerprints, allowed axioms actually used, claim statuses and replay exclusions. Drift demands inspection even if logically harmless. Compare against a separately trusted revision. A candidate and a replacement baseline supplied by the same author are insufficient for approval.

All documents in the new specifications, ADR and RFC directories must refer to registered IDs. The scope map serves as their index. Historical research, source tables and design chapters retain their earlier evidence labels. Migrate material guarantees when changed. No automated scan can decide that an untagged sentence is important, verify a citation's meaning or infer whether a formal premise describes reality. Independent review owns those decisions.
