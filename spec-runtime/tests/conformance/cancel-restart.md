# A worked cancellation and restart trace

This case connects cache ownership, host queues, submission and distributed recovery. The expected observations are review requirements. No device run is implied.

| Order | Event | Required ledger state |
| --- | --- | --- |
| 1 | Epoch 7, issue 41 prepares graph A. Rank 1 rejects it before any launch ticket is possible. | Close 41 and abort on all contacted ranks. Retain claims until each confirms release. Preserve independent retirements and invalidate stale snapshots. |
| 2 | After all abort receipts, the owner chooses eager plan B as issue 42. A delayed duplicate positive prepare from rank 0 for 41 arrives. | Discard it from issue 42. A replan needs a new issue even when the sequence position is unchanged. |
| 3 | Rows R and S in 42 reserve read rights to the same prefix page. | One physical key and two distinct read lease IDs. The page has a separate cache hold if still indexed. |
| 4 | All ranks prepare. Mark 42 potentially issued. Rank 0 returns its result. The rank 1 result is missing. | The entire group is uncertain. No retry under a fresh issue can spend its storage. Query status or retire the group. |
| 5 | The owner accepts R’s cancellation before commitment. A duplicate rank 0 result arrives. | At most one cancellation outcome. Suppress R. The duplicate satisfies no new phase. S is still unresolved. |
| 6 | Peer progress times out and the supervisor replaces the group with epoch 8. | Fail S once in epoch 7. Fence or isolate old mappings and peer access. A new counter alone cannot prove physical isolation. |
| 7 | Slot, page and issue numbers recur in epoch 8. An old retirement arrives. | Match only the isolated old ledger where retained. Never decrement a live epoch 8 counter. |

Repeat with healthy peers and commit before accepting cancellation. The already committed prefix stays committed. Then let all results arrive first but accept cancellation before commit. Suppress publication in that case. Force both orders while the output consumer is paused and while a graph binding remains cached.

**Conservation test.** Every issued read obligation ends in exactly one retirement or an outstanding quarantine entry. Even with a surviving owner the safety bound is at most one terminal. Require progress or an explicit failure transition separately. Loss of the owner can leave delivery unknown. A receipt can acknowledge work without granting permission to reuse bytes.
