[Statement reviews](formal-statements.md) · [Service capacity](../specifications/service-capacity.md) · [API](../specifications/serving.md) · [Benchmark](../rfc/0002-benchmark-admission.md)

# Independent challenges to the 0.9.1 proposal

Review date 15 December 2026. The supplied tree is a downloaded snapshot without Git metadata. The starting [review lock](../evidence/baseline.json) had SHA-256 `637911d1021153f8ddf7ba9d02d4ba19ee557a7a92f1dfc698dfceeb4c6af3b4`. The original verified locally. The notes below record independent AI review and the author's responses. They confer no hosted approval, device status or authority to release.

## What must fail first

Before the proof, the independent capacity reviewer specified a successful boundary case, a missing transition, an adverse repeat, a fractional excess and a failing transition with passing endpoints. The reviewer asked for a complete original phase set before claiming that additional trials cannot rescue a rejected screen. Adding previously missing evidence can change a decision.

For a demand of 25,000 milli-requests/s with 2,800 basis points of growth and a reserve of 2,000 basis points, the boundary is 40,000. Normal, transition and degraded rates of 50,000, 42,000 and 40,000 pass. Replacing the middle rate with 35,000 fails. Keeping only the normal point or accepting any one passing trial hides this failure. At reference 1,001 with one basis point of growth, a bound of 1,001 and no reserve is insufficient even though truncation would accept it.

## Model examined

The independent reviewer compiled [Qualification/Screen.lean](../formal/SpecRuntime/Qualification/Screen.lean), SHA-256 `842d1d425229f6b6e7713cccf551ff82b3345da4c9853f725a4e0605df94080a`, against Lean 4.24.0 with warnings treated as errors. It imports the shipped standard library. The reviewer checked the examples plus 15 independent controls and reproduced the weaker `all` to `any` alternative in a separate copy.

| Declaration | What the reviewer checked | What remains outside the statement |
| --- | --- | --- |
| `covers` | Every successful screen has a trial for each required phase. | Whether the failure actually occurred. |
| `everyBound` | All provided observations have the selected scope, health and a sufficient, present bound. | Who generated the observations, which ones are missing and whether the rate is statistically valid. |
| `loosenReserve` | A pass at the tighter reserve also passes at a lower reserve on that same set. | The business choice of reserve. |
| `keepFailure` | With original coverage, success after appending implies success before appending. | A caller could omit a failed trial before presenting the set. |

Two [mutation controls](../tools/verify/mutations.py) duplicate the normal phase in place of the transition or credit reserve as extra capacity. Each must produce a positive witness of the defect, then break the unchanged target proof at the expected statement. Native products require separate overflow checks. LOAD-01 remains a hypothesis, PERF-02 remains unknown and the 91 previously registered declarations are unchanged.

## Independent design review and response

- The benchmark reviewer identified a missing separation between advertised models, accepted inputs and verified deployments. The [profile mapping](../runtime/adapters/http/profiles.csv) now assigns a nonpublic disposition to M04, X01, O02 and S04. An alias still requires a separate current publication. The reviewer also distinguished a status-only canary from validation of a complete response.
- A separate AGY Neon review at xhigh challenged stale rollout identity, repeated failures hidden by retries, compounded slowdowns, mislabeled failure phases and omitted attempts. [Host controls](../tests/check_qualification.py) now check an expected attempt set, before/after live sets, rate units, failed observations and scope validity. A mixed gateway path or duplicated trial prevents an assessment. A measured shortfall remains visible if another rate is missing. The previous version and a fixed software control are distinct from the traffic reference in the capacity equation.
- The independent capacity reviewer reproduced a change of the 10% target and 1.05 guardrail without any change to the original 73 input hashes. The revised [driver](../tools/verify/check.py) locks decision inputs and exercises two threshold mutations and one transport mutation. A separate [denominator example](../bench/evidence/sensitivity.md) uses qualifying work per exposure. Latency alone cannot determine useful throughput.
- Component owners now share the [runtime documentation root](../runtime/README.md). Existing source module paths and checked-in model data stay unchanged. Compare owner text after normalizing relative link destinations, then inspect intentional semantic changes separately.

This is statement review and evidence of bounded controls. Installed client compatibility, actual history retention, clock correspondence, deployment cutover, quality, forecast error and GPU capacity all require further evidence.
