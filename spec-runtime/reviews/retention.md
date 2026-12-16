[Review process](../rfc/0001-verification.md) · [Contract](../specifications/retention.md) · [Module](../formal/SpecRuntime/KVCache/Retention.lean) · [Evidence](../evidence/README.md)

# Independent challenges to the local withdrawal rule

**16 December 2026 · Local proposal.** The extracted 0.9.5 source has no Git metadata. Its review lock SHA-256 was `2ce9b29bd5c2d10a76b76eeeaa918686de93e5082f7aef5810f83d1f632d93f5`. The unmodified offline suite passed. No hosted approval, production integration or device result is implied.

## Statement before implementation

An independent AI reviewer was asked for the observable behavior before the module was written. It required two competing equal-byte withdrawals, a missing prerequisite below a supposedly usable depth, an unavailable cold plan, duplicate physical references, a protected range, an incorrect branch and a deliberately incomplete menu. The result must compare surviving complete alternatives for the listed queue. A globally optimal future policy would be a different claim.

One point needed clarification. A protected range can remain **readable**. Its protection bars withdrawal. Identity and readiness of an entire alternative are input obligations. An ID is the canonical name of one disjoint range at one generation. Its pool encodes a rank and tier. Different IDs referring to the same physical extent violate the supplied mapping. The model cannot discover this alias.

## What was checked

The same reviewer compiled the new module from a separate source copy with Lean 4.24.0, commit `797c613eb9b6d4ec95db23e3e00af9ac6657f24b`. SHA-256 of the reviewed [source](../formal/SpecRuntime/KVCache/Retention.lean) is `e4beeb65f7bbee36135ece1b0f5b3239d0854475cf40eb3982e148a6a28038ca`. The prior [prefix module](../formal/SpecRuntime/KVCache/Prefix.lean) was reused unchanged. The imported predicate `Best` distinguishes an empty answer from a supported zero at the same cap.

| Statement | Independent challenge | Scope |
| --- | --- | --- |
| KV-03 · `removal_bound` | Read ID 5 while it is protected. Remove it in the hypothetical view and lose A's point at four. Reject its physical withdrawal. | A different menu or a changed revision needs another decision. |
| KV-03 · `loss_exact` | Lose either of two substitutes individually, then lose both. Only the joint loss is three. | Costs count lost positions per instance. There is no conversion to time. |
| KV-03 · `select_exact` | Two offers each meet a five-byte deficit. The independent computation found costs eight and four, and the selector returned the second. | A feasible minimum over offered sets. No theorem about completeness of that menu or throughput. |
| KV-03 · `no_choice_iff` | Remove A's only supported nonzero point with no cold input. Refuse both offers. Keeping A intact needs no cold input. | Full replay still needs an explicitly supplied alternative. |

The independent reviewer changed ID 5's protection in a scratch directory. The clean build succeeded and `alias_rank_pin` failed in the altered version. The additional [mutation probes](../tools/verify/mutations.py) each require a separately compiled witness for an incorrect alternative before accepting the expected proof failure. They test an unrelated ID replacing a missing prerequisite, repeated counting of one ID and an existential check across deficits.

The reviewer accepted the mathematical claim at this scope. The dependency audit for `select_exact` uses only `propext` and `Quot.sound`. The [registered statements](../evidence/claims.yaml) include supporting lemmas and fixed controls. Their count is distinct from the number of engineering claims.

## Executable correspondence

A second independent reviewer reran the [differential driver](../tests/conformance/changes/retention/README.md) with sanitizers. The Lean executable, optimized C++23 implementation and independent bit-mask oracle agreed on 3,456 inputs, including 1,720 refusals. The macOS ASan/UBSan run excludes LeakSanitizer. These are bounded observations. The first-pass accounting check separately tests 1,386 ordered tuples. Live telemetry, cross-process identities and omission of a failed attempt remain outside its scope.

A policy critique by Gemini 4 Neon at xhigh through Pi highlighted three implementation costs. A count of positions is insensitive to different attention lengths, constructing all subsets scales poorly, and a queue snapshot omits future arrivals. The [bounded policy](../runtime/lib/policy/retention.md) and [matched study](../bench/restore-study.md) therefore retain a search budget, a fresh-arrival control and a separate measurement of decision time. This critique provides no proof or approval.

## Reopen review when assumptions change

Keep RET-01 a hypothesis and TRACE-01 unknown. Recheck the claim if the snapshot mixes revisions, if a tombstone can appear readable, if positive depth can have no backing ID, if users share a range outside the approved domain or if the score starts estimating time. An implementation must still demonstrate that permits cannot escape, in-flight copies stay pinned, every dependency is complete and the selected ranges are returned only after last use. Hosted acceptance remains a separate decision under [the verification policy](../tools/verify/README.md).
