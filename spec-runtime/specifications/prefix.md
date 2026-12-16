[Design](../README.md) · [Lean model](../formal/SpecRuntime/KVCache/Prefix.lean) · [Restart sets](../runtime/lib/state/restart-sets.md) · [Physical mapping](../runtime/lib/state/mapping.md) · [Claims](../evidence/claims.yaml)

# Which prefix can a child reuse, and where may it write?

**Scope.** Answer two separate questions on a frozen local snapshot. The lookup chooses a common replay boundary. An independent byte calculation lays out private tails in a reserved arena. The live serving path must still revalidate every required binding before issuing work.

| Claim | Lean declaration | Exact obligation |
| --- | --- | --- |
| KV-01 | `SpecRuntime.KVCache.restart_exact` | For any query, list of records and cap, return the greatest eligible depth at or below the cap. Return an empty answer exactly when no such depth exists. |
| KV-02 | `SpecRuntime.KVCache.tail_partition` | Given space for all equal-stride child slots, each legal child byte lies after the reserved parent and below capacity. Equal addresses imply the same child and byte lane. |

## Lookup contract

A query requires at least one component. Each need names a rank, component, generation and layout. The context names the sharing scope, model semantics, numerical lineage and epoch. At depth d the exact input history consists of the first d positions, including logical position, token ID and optional media identity. Each component must have a ready record with that need, context, depth and history. Different components may use different layouts and generations. A coordinator supplies one jointly compatible alternative at a time.

`Eligible` states the requirement by an existential record per need. The reference lookup constructs a candidate record and tests list membership. `coverage_correct` connects these two definitions. Eligibility requires d within the input length. A record for depth zero must also be explicit. Without one, failure does not silently authorize recomputation.

1. Begin at the smaller of the supplied cap and the input length. For each component find its greatest eligible predecessor at or below that same depth. A missing predecessor rules out any common solution there or below.
2. Take the minimum predecessor. The theorem `pass_bounds` shows that the minimum bounds all feasible answers from above. Equality with the current depth certifies that every component supports it.
3. Otherwise repeat at the lower depth. Each strict decrease removes at least one candidate without dropping a feasible answer. `descend_exact` proves that an initial depth c allows an exact answer in at most c + 1 passes. This counts passes only. The reference scans depth by depth. A shorter operational budget must report an incomplete search or use a separately checked fallback.

## Private byte contract

The bytes below base belong to the reserved parent, including any padding. A child i gets a stride-sized slot starting at base + i × stride, with lane j strictly below stride. Require base + count × stride ≤ capacity and i < count. Every legal byte precedes the next slot start. Comparing the earlier child to the later one rules out overlap, then subtracting the common slot origin gives lane equality. A zero stride or zero count admits no byte access.

| Lean control in `SpecRuntime.KVCache.Controls` | What it distinguishes |
| --- | --- |
| `hole` | With full attention and two sparse sets {0, 4, 12} and {0, 4, 8}, one pass at 12 returns 8. The first sparse set cannot use 8. Repeating yields 4. |
| `both_ranks` and `reject_partial` | Two matching rank records authorize depth 2. Remove rank 1, mark it unready, change its generation, scope or media, or lower the cap to 1. Each variant gives no answer. |
| `exact_end` and `lane_overrun` | With base 8, stride 4, two children and capacity 16, child 1 lane 3 ends exactly at 16. A mistaken inclusive check admits child 0 lane 4, which collides with child 1 lane 0. |

## Implementation obligations and reversal criteria

- The plan owner must enumerate every rank and component, including convolution, unfinished sparse groups and required output features. The request owner supplies the correct cap, including N−1 when fresh final logits require replay. Omitting a need or claiming a stale record is ready can produce a false hit outside this model. Use exact identities or verify digest collisions against the full records.
- The [state owner](../runtime/lib/state/reservation.md) must charge the entire allocation, and each rank must verify that distinct modeled bytes really map to distinct physical bytes. Include copy-in, scale groups, padding and vector overreads in the stride. Check machine-width products and additions before address formation. The theorem uses natural numbers and grants no right to write an existing physical alias.
- Before a child writes, pin the selected generations and copy the retained partial tail into private storage. A failed pin invalidates the plan. A concurrent eviction, remap or lost completion must follow the [issue protocol](../runtime/lib/replica/issue-protocol.md) and [last-use proof](../runtime/lib/state/last-use.md). Replay both children against a fresh forward pass with different appended tokens. Compare the parent's retained bytes after both finish.
- Reopen KV-01 for a reconstruction that can combine individually incompatible snapshots. Reopen KV-02 for variable-sized slots, shared writable tails or non-injective physical layouts. Until then, reject those routes or replan through a verified alternative. Native conformance, cross-rank visibility, numerical equivalence and service latency remain open.
