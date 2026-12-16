# Free bytes can still lead to deadlock

A rolling allocator that asks each resource pool independently whether *some* row can finish may approve a batch in which **no single row** can finish. Treat feasibility as a vector over ranks, state classes, staging and other scarce resources. This is a restricted adaptation of a safe completion order from the Banker's algorithm. [A16](https://www.cs.utexas.edu/~EWD/transcriptions/EWD06xx/EWD623.html)

## A two-row counterexample

Each pool has capacity two. A holds (1,0) and may need (0,2) more. B holds (0,1) and may need (2,0) more. Available capacity is (1,1). Pool zero would finish A first. Pool one would finish B first. Neither sequence can obtain both requirements at once.

For the conservative control, start with the actual available vector. Select a row whose remaining worst-case requirement fits coordinate by coordinate. Simulate its completion by adding back its existing holdings. Repeat until all rows finish or progress stops. Additional temporary grants return when the row finishes, so they contribute no net increment. With nonnegative release-only holdings and fixed upper bounds, completing any eligible row cannot remove a later choice.

## Bounded enumeration

[resource-orders.csv](../../../bench/evidence/resource-orders.csv) contains every pair of labeled rows with two pools of capacity two. Each of four vectors contains two integers in 0 to 2. Require the total current holding to fit and each row's own holding plus remaining need to fit. There are 31 valid assignments per pool and 961 jointly. In each pool, 20 permit either order, five require A first, five require B first and one permits neither. The conflicting pairs count is 2 × 5 × 5 = 50. For example, to reproduce the enumeration, iterate both holdings from zero to two, skip sums above two, then independently range each need from zero to two minus that row’s holding.

| Test | Accepted states | Interpretation |
| --- | --- | --- |
| Independent local choice in each pool | 900 | 50 states pass with incompatible choices. |
| One joint completion order | 850 | Either A then B or B then A can finish. |
| Neither test | 61 | At least one pool cannot make its own first choice. |

For a larger batch, use a conservative fast path with a maintained witness, then perform a bounded rescan after a resource change. When the test cannot establish safety, defer, reduce the batch or require an independently reserved recovery path. Avoid scanning every queue candidate against every rank on every token.

The result assumes no future arrivals, nonpreemptible rows, no shared-page aliasing, independent integer pools and no fragmentation. In the actual runtime treat an evicted shared page as free only after its last owner, require a fitting extent and prove cooperative group progress at collective boundaries. The enumeration is a counterexample to a local rule, not a full liveness proof.
