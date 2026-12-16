[Decision](../adr/0001-formal-evidence.md) · [Verifier](../tools/verify/README.md) · [Register](../evidence/claims.yaml) · [Agent contract](../AGENTS.md)

# RFC 0001 · From a proposed guarantee to release evidence

**Scope.** Apply this workflow to new and substantively revised specifications, RFCs and ADRs. A reviewed model claim, passing implementation tests and a deployable profile are three separate decisions. The first is possible in this design repository.

| Phase | Responsible role | Required output and reason to stop |
| --- | --- | --- |
| State the claim | Contract owner | Give it an ID, exact quantifiers, observations, source revision where applicable and a reversal condition. Leave it UNKNOWN or HYPOTHESIS until evidence exists. |
| Challenge the statement | Independent reviewer | First write a positive trace and a failure a weaker statement could hide. Reject vacuous reachability, missing permissions, changed denominators or silently stronger premises. |
| Formalize | Proof author | Supply machine-checked declarations and controls. Keep the observable separate from the bookkeeping that should imply it. |
| Replay and compare | Verification job | Build from clean sources, audit imports, transitive axioms and types, reproduce bounded controls and compare with the reviewed snapshot. Report changes even when Lean accepts them. |
| Decide | Reviewer independent of the author | Inspect the changed statements, definitions, controls, assumptions and unresolved boundaries. An updated hash or successful build supplies no approval. |
| Establish correspondence | Runtime and provider owners | Match every real event to a legal transition or a justified stutter, including fault paths. Reject conflicting duplicates and reordered identity evidence. |
| Qualify | Independent performance owner | Freeze quality and service definitions before collecting each vendor's raw evidence. Keep unqualified cells open. |

## Independent controls in this revision

**FIN-01 · MODEL_CHECKED.** The [finite checker](../tools/verify/finite.py) enumerates every order once per policy. X closes new permissions in this abstraction. G, D, P and H are the final use of each previously authorized reader. H is the hypothetical extra reader. The first release is early exactly when the last event falls outside the wait set. For n distinct events and k required gates the count is (n − k) × (n − 1)!. These are counts of schedules, with no workload probability attached.

| Events | Wait for | Premature returns | Witness |
| --- | --- | --- | --- |
| XGDP | XG | 12 / 24 | XG then D and P |
| XGDP | XGDP | 0 / 24 | No unfinished reader |
| XGDPH | XGDP | 24 / 120 | XGDP then H |
| XGDPH | XGDPH | 0 / 120 | No unfinished reader |

**FIN-02 · MODEL_CHECKED.** Exhaust all ordered target and proposal count-vector pairs for widths 1–4 and common totals 1–5. The rational oracle computes conditional probabilities independently of the Lean ticket representation. Among 5,783 pairs it finds 205 with no rejection, zero mismatches after residual correction, and 4,527 mismatches after unconditional target redraw on rejection. See [raw finite evidence](../evidence/counterexamples/finite.json) and the [one-step contract](../specifications/correction.md).

**HOST-01 · TESTED.** The [host driver](../tests/check_memory.py) compiles the existing C++23 memory examples with optimization, compares order counts and exercises lifetime checks. The release gate reruns this fixture. It supplies no GPU event or end-to-end conformance evidence.

## What counts as a material change

Deleting the delayed-start transition makes a proof easier while losing a real behavior. Redefining `Outstanding` can silently weaken the result without changing the displayed theorem name. Shrinking a resource coordinate set or changing the proposal after filtering has the same risk. Compare both the elaborated type and the source of every definition and assumption. For an intentional change either prove preservation of the old obligation or give the replacement a new ID and record the uncovered behavior.

The [driver](../tools/verify/check.py) compiles two deliberately weakened retirement variants. In the first it adds a generation-zero assumption. In the second it counts armed readers twice and omits active readers. Lean accepts both. The first changes the type fingerprint. The second keeps the same type fingerprint and changes the body of a referenced definition. Checking only names, type strings and axioms would miss that second regression.

The [independent review](../reviews/formal-statements.md) records the current statement checks. Future reviews must identify the exact revision and reviewer. Stop promotion when an unrelated compiler error is the only reason a negative test failed, when an evidence adapter is missing, or when the old claim is no longer represented.

## Recheck a changed operational decision

For a new service criterion, include the document that owns the threshold, the definition of its denominator, the task binding and the executable control in the reviewed inventory. Alter a real threshold in an isolated copy and verify that the changed file triggers review. Check that the prior theorem types, dependencies and classifications still match. Inspect moved owner documents individually and preserve the original revision for comparison.

The [benchmark proposal](0002-benchmark-admission.md) exercises this procedure. The [screen review](../reviews/serving-screen.md) records independent counterexamples. A new measurement path still requires a reviewed evidence adapter before any MEASURED promotion.
