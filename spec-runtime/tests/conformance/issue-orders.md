[Design](../../architecture/concepts.md) · [Issue protocol](../../runtime/lib/replica/issue-protocol.md) · [Stream handling](../../runtime/lib/replica/backpressure.md) · [Order counts](../../bench/evidence/issue-orders.csv)

# Cancellation can win before the last reader is done

An instant mock worker can find backpressure problems. It cannot demonstrate safe reuse by itself. We enumerated event orders for an already-authorized two-rank step. The first exercise had a hidden dependency between the ranks. Independent review caught it, so both versions are retained with their exact scope.

## Finite model

Each history contains eleven distinct events, each occurring exactly once. A smaller index means earlier in the observed total order. Events model observations at a common authority. The model assumes eventual arrival of every receipt. There is no crash, duplicate, retry, lost ticket, transport overflow or reordering inside a single event.

| Symbol | Meaning | Required predecessors |
| --- | --- | --- |
| P0, P1 | Both prepared | None |
| S | Mark the whole issue potentially launched before dispatch | P0 and P1 |
| T0, T1 | Ticket received at that rank | S |
| R0, R1 | Durable result receipt, including independent metadata | Local Ti, or both tickets for the collective scenario |
| F0, F1 | Proof of all final uses for that rank's resource, including any peers | Local Ti, or both tickets for the collective scenario |
| C | Owner accepts a cancellation or observes that this issue already resolved | S |
| K | Ordered decision attempt after the two results | R0 and R1 |

C before K suppresses publication. K before C makes the step logically visible in this model. Visibility here means committed to the output path. Transport delivery can still lag. R and F need not arrive together. For a conservative whole-issue slot including the decision record, release only after K and both F. If a separate resource is proven independent, its own lease may retire earlier. A result still pointing into a resource counts as a reader, so its F cannot have been established until that dependency is gone.

## Results and independent check

Let F be the later of F0 and F1 and R the later of R0 and R1. A proposed release at X fails the last-use check if X precedes F. Every figure is an **order count**, with no assumed probability or duration. [CSV](../../bench/evidence/issue-orders.csv) groups equivalent outcomes. The collective orders are a subset of the independent orders. Never add the totals.

| Admissible order | Histories | Published / suppressed | Unsafe at K | Unsafe at R | Unsafe at earlier of C and K | F before R |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Collective ticket barrier | 1,280 | 240 / 1,040 | 512 | 896 | 1,024 | 384 |
| Independent local completion | 2,112 | 392 / 1,720 | 832 | 1,472 | 1,688 | 640 |

To reproduce, start with an empty list. At each node append each unused event whose predecessors are present, once per branch. At every leaf compare the positions above. The collective count has a direct check. There are two prepare orders and two ticket orders. Arrange R0, R1, F0, F1 and K with K after both results, giving 5! / 3 choices. Insert C into any of eight slots after S, including before the first ticket. That yields 1,280. The relaxed case also admits `P0 P1 S T0 R0 F0 C T1 R1 F1 K`. Under this ordering the other ticket has not arrived when cancellation wins.

Remove C for a second check. After both prepares and S, seven events remain. In the independent case choose the first ticket after S, with two choices. That rank has its own result and fence available. The other rank still requires a ticket. Counting all valid orders of those remaining events gives 66 choices for each first ticket, then eight C positions and two preparation orders. This gives 2,112 in total. The public CSV retains separate fence-before-result bins so a reviewer can test both directions of the race.

## What “one extra step” would require

Let the **checked frontier** be the most recent output position the stop detector has consumed in sequence order. A device completion or a send into a slow queue does not advance it. Suppose each issue may commit up to four positions. Three successive issues can be sent one at a time while the detector is backlogged. Even with a single outstanding GPU ticket at a time, the owner can still be twelve positions behind.

A service choosing a strict bound must meter authorizations against unchecked output as well as device slots. For a guaranteed bound of one unchecked issue, reserve credit before a possible output and return it only when the owner incorporates the detector's decision. A stop in that issue can waste later positions of the same issue. If a second unchecked issue is allowed to hide latency, document that looser bound. Split UTF-8 and stop strings across token and output-chunk boundaries. Retain the ambiguous suffix before streaming. This still does not promise a wall-clock deadline or undo work authorized before an external cancel arrived.

**Reject the simulation as release proof.** Next inject a stuck receiver after S, duplicate prepare, stale epoch, full output lane, early network close and a late fence. A lost proof leads to quarantine or proven isolation. Record generated-stop position, owner-observed cancel, final allowed ticket, last visible byte and physical retirement separately.
