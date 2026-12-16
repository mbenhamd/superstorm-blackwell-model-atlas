[Design](../../../architecture/routes.md) · [Task contracts](../schema/task-contracts.md) · [Controls](../../../research/engines/task-systems.md) · [Enumerated cases](../../../bench/evidence/mixed-tasks.csv)

# Can a shared execution lane protect a live transcript?

**Decision.** Share admission and measurement machinery across workloads. Keep a separate ready queue per compatible operation and resource group. Start with independently placed execution pools. Trial sharing on a device only after joint residency, interference and completion have been measured. A shared product API does not require simultaneous GPU residency of every model.

## Why ordinary token batching is insufficient

The next chunk of speech has an expected arrival. A vision span may be indivisible. A document can release new recognition work after detection. An embedding may return megabytes promptly or just a single vector. These demands cannot be turned into equivalent tokens with a model-independent multiplier.

1. **Filter first.** Dependencies ready, live state versions, legal cut, batch compatibility, enough control and output credits, topology order, per-rank memory and a progress route. Policies can only choose among the resulting alternatives. Never truncate a page or cut a bidirectional span to improve a queue metric.
2. **Estimate exposed time.** Use a device-specific distribution conditional on implementation, precision, padded shape, cache class, batch composition, copies, processor contention and collective skew. Price the occupied interval until the next safe yield. Use measured high quantiles for a guard and retain prediction error by bucket. Adding stage p99s does not produce an end-to-end p99.
3. **Choose service.** Propagate the next externally meaningful due time backward through remaining dependencies. Use slack after the proposed work, per-tenant service deficits, age and starvation limits to choose a ready cohort. Keep one conservative direct lane for imminent deadlines. A delayed or missing input prediction expires. Reconsider the next chunk before using the gap.
4. **Validate and issue.** The [reservation owner](../state/reservation.md) rechecks actual capacity, versions and escape paths. After permission, a higher-priority arrival does not interrupt an indivisible region. If an admitted target is at risk, apply the documented overload policy and record the miss. Never manufacture a successful partial output.
5. **Observe both ends.** Track age from available input and from offered arrival, queued bytes, service time, completed good work, stage starvation, refused requests and the slowest class. Correct for missing observations when downstream pressure stops dispatch. Keep an independent no-sharing control.

## A reproducible counterexample

This is a finite **synthetic** exercise on one serialized, nonpreemptive lane. Time is integral in abstract ticks. Assume all model weights resident, zero switching overhead and no memory contention. This intentionally optimistic assumption isolates the scheduler. A real device must first pass the full resource proof. The fixtures are equally enumerated cases, with no claimed likelihood.

| Work in tie order | Release | Duration | Due | Legal cut |
| --- | --- | --- | --- | --- |
| T · text decode step | 0 | 2 | 6 | End of step |
| S · live speech chunk | Actual z | 2 | z + 3 | End of chunk |
| E · embedding | 0 | e ∈ {2,4,6} | 14 | End of batch |
| V · indivisible vision prefill | 0 | v ∈ {4,6,8} | 16 | End of span |
| O · page detection | 0 | 2 | d ∈ {16,19,23} | Emits n ∈ {0,1,2,3} regions |
| R · recognition of first wave | After O, if n > 0 | 2 for one region, 3 for two | d | End of wave |
| U · third region | After R, only if n = 3 | 2 | d | End of wave |

The page closes after its last required operation, including detection alone for n = 0. Ties use the listed order. Completion at the deadline succeeds. A forecasting policy knows nominal speech release r ∈ {2,…,8}. Actual release z is r plus one of −2, −1, 0, +1, +2. It observes an arrival at the start of the corresponding tick. Online methods learn n only on detection. Test all 7 × 3 × 3 × 4 × 3 = 756 combinations for each shift. Keep working after a missed deadline so all misses remain observable.

* **Shortest** chooses the shortest ready job, then earliest deadline, then listed order. **EDF** chooses the earliest deadline among ready jobs, then listed order. Neither idles when a job is ready.
* **Point guard** starts from EDF. If speech has not arrived, allow only work ending by r + 1 when possible. If none fits before r, sleep until r or the arrival, whichever comes first. If r has passed and no candidate fits, fall back to EDF. Recompute at every completion or wake. This is intentionally a brittle expiry policy.
* **Window guard** also starts from EDF. If speech has not arrived at tick t, the earliest remaining possible integer arrival is a = max(t + 1, r − 2). Permit work finishing by a + 1. If none fits, wake at a. Once the chunk arrives use EDF. The guarantee in this toy depends on one future chunk, exact costs, integer observations and the specified tie order. A continuous-time guard cannot assume a free extra tick.
* **Offline feasibility** sees all releases and child counts. From (finished set, t) try every unfinished operation whose predecessors are complete, allowing intentional idle to its release. Its finish is max(t, release) + duration. Drop branches missing a deadline. Memoize by finished set and time. A complete valid order is a witness. This is exact under the assumptions because for a fixed order moving a job earlier cannot hurt any deadline.

| Actual speech release | Cases | Any feasible order | Shortest passes | EDF passes | Point guard passes | Window guard passes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Two ticks early | 756 | 425 | 177 | 299 | 335 | 425 |
| One tick early | 756 | 412 | 162 | 258 | 363 | 376 |
| On time | 756 | 399 | 150 | 217 | 394 | 326 |
| One tick late | 756 | 381 | 132 | 183 | 200 | 261 |
| Two ticks late | 756 | 373 | 111 | 185 | 51 | 206 |

A pass means **all** jobs meet their deadlines. The [35 summary rows](../../../bench/evidence/mixed-tasks.csv) also count late speech jobs and the gains and losses versus EDF on individual cases. When the input arrives two ticks late the point guard loses 134 EDF successes. The window rule misses no speech deadlines in these trials, yet it loses 81 EDF successes while gaining 102 on that same slice. Combining all outcomes into one average conceals who paid for protection.

**Walk the reversal.** At r = 5, e = 2, v = 4, n = 2 and d = 16, EDF runs T then E, then V from 4 to 8. On-time speech finishes at 10 against a deadline of 8. The point guard instead runs O at 4 and S from 6 to 8. If speech arrives at 7, EDF's same V ends at 8 and S meets its deadline at 10. The point guard runs V from 6 to 10 after its prediction expires and loses. The window rule waits at 6 and starts S at 7, then V and R, finishing the page exactly at 16.

## A hindsight schedule can overstate the safe capacity

Regroup all 3,780 tests by the 756 tuples (r,e,v,n,d). For 337 tuples each of the five shifts has a feasible ordering when that shift is known. Only 210 allow a **single adaptive policy per tuple** to meet all deadlines for every shift when all other parameters, including n, are known. The window heuristic achieves 206 without requiring n before detection. These are counts of the chosen fixtures. [Seven grouped rows](../../../bench/evidence/arrival-window.csv) preserve the distinction.

For the second calculation, branch over legal non-speech jobs and single-tick waits while no speech is observed. At each decision point require success both if speech arrived during that interval and on the still-absent branch whenever possible. Track the earliest as-yet-unseen release. If it is more than one tick before the current time, this action cannot guarantee success. After S arrives it must run next since other actions take at least two ticks. Then schedule all remaining operations by deadline, preserving the page chain on ties. In this specific fixture that is feasibility-optimal because there are no future releases and the chain shares one deadline. The latest possible release closes the absent branch. An independent enumeration matched the counts.

**Impossibility witness.** At (3,4,4,3,19) total demand is 19 ticks, so idling loses. To cover release 1 the first job must be T or O. At time 2, if S has not arrived, covering release 3 requires the other two-tick job. At time 4, with S still absent, every remaining ready job costs at least three. None can finish by the latest speech start at 6 for release 5. Yet if release 5 is known, the schedule T at 0, E at 2, S at 6, V at 8, O at 12, R at 14 and U at 17 succeeds. This is a reason to compare guaranteed reservations, measured probabilistic service and explicit overload behavior separately.

## How this could earn a scheduler change

Measure the real interarrival distribution after jitter, resampling, CPU scheduling and batching. Replay forecast errors on held-out streams. Compare fixed isolation, incumbent dynamic batching, EDF, class aging and uncertainty-aware headroom. Include bursty simultaneous speakers, decoder continuations, repeated pages, a cache eviction and CPU starvation. Require service and quality targets for every class at equal total reserved hardware. If the protected lane spends too much time idle, reduce the longest nonpreemptible region by a legal split or keep dedicated capacity. The toy demonstrates a failure mode. Its durations, arrival bounds and winning order are unsuitable deployment defaults.
