[Review decision](../../../architecture/execution.md) · [Earlier mixed workloads](mixed-work.md) · [Visual workload](../../tasks/visual/README.md) · [All ten schedules](../../../bench/evidence/yields.csv) · [Reproduce](../../../tests/conformance/extensions.md)

# Price the wait until another request can actually start

**Decision.** Keep dedicated execution pools as the control. For shared execution, the plan must expose where a new request can actually enter. Include the longest indivisible part of the final decoder, outstanding graph replays and queued copies. A fast resume operation cannot shorten a kernel that is already running.

[GenServe v2, Tables 7 and 8](https://arxiv.org/html/2604.04335v2#S6.T7) gives a useful scale check. At sequence parallelism eight it reports 0.868 ms resume overhead and a 781.15 ms base 720p step. A request arriving 1 ms into a step of that duration, waiting on that same exclusive group with no earlier yield, waits about 780 ms just to reach the boundary. This subtraction illustrates a conditional wait. It does not estimate scheduling delay on our hardware. The paper's image and video mix cannot establish a latency guarantee for live transcripts or text.

## A decision the policy can make without knowing a model

| Input to policy | Producer | Recheck before issue |
| --- | --- | --- |
| Candidate ID, allowed next cut, participating ranks, occupation and transition costs with units | Prepared region plus per-device observations | Project the same cut and order on all ranks. Reject a capture that spans the promised yield. |
| Earliest possible foreground demand, service and remaining public budget | Admission policy for this traffic class | Include output flush, previously authorized launch backlog, switch cost and clock uncertainty. |
| Peak bytes through the next release and capacity for required successors | State owner and terminal path | Include resident stopped jobs and the worst mandatory flush. Reserve a progress route before taking the first step. |
| Remaining deadline, opportunity to delay, accumulated service and uncertainty | Parent and scheduling ledger | Bound starvation under successive arrivals. A missed prediction cannot authorize a semantic shortcut. |

For a single exclusive lane let B be remaining budget at arrival, A the protected service including switching in, R the residual occupation until handover, and J an allowance for other exposed delay. Require R + A + J ≤ B under a declared bound to claim protection. A forecast or a p99 alone supports an experiment. A true guarantee also needs an arrival envelope, a bounded queue and a service bound. With simultaneous claims, solve against the joint reservation calendar. Spare memory on one rank cannot cover another rank's late arrival.

## A finite reversal

All times below are synthetic ticks. Consider one background job with sixteen ordered iterations of four ticks each. A graph may cover g successive iterations with one extra tick per invocation, yielding only between invocations. Its final stage is either one interval of 21 ticks or five intervals of five ticks. Only use the second mode if its output is qualified. The background deadline is 106. One urgent job arrives at every possible integer offset from 0 to 105 in separate trials. It has 12 ticks to finish, takes four ticks including switch-in, and wins ties at boundaries. If work remains, add one tick to restore the background, including the case of foreground arrival at zero. No restoration is due after completion.

The [enumerator](../../../tests/check_extensions.py) searches the first available boundary. For an independent check, an interval of length L loses max(0, L − 9) integer arrivals. Only arrivals strictly after its start wait. The sum of waiting times contributed by that interval is L(L − 1)/2. Foreground results below include trials that failed the background deadline.

| Iterations per launch | Final intervals | Background alone | Worst urgent response | Urgent on time / 106 | Both on time / 106 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 16 | 1 | 86 | 68 | 38 | 38 |
| 4 | 5 | 93 | 20 | 74 | 74 |
| 2 | 1 | 93 | 24 | 94 | 94 |
| 2 | 5 | 97 | 12 | 106 | 106 |
| 1 | 5 | 105 | 8 | 106 | 5 |

The seemingly ideal choice **fails a finer test**. Place the arrival at 0.5. A two-iteration group lasts nine ticks. The urgent job starts at 9 and finishes at 13, taking 12.5. There are eight such misses among 212 half-tick arrivals, one per group. None of the ten configurations covers all half-tick arrivals for both jobs. A discretized scheduling solver needs conservative rounding of occupation and arrival uncertainty.

For one iteration per launch and five final intervals, write dispatch overhead as h. The busy-case background time is 64 + 16h + 25 + 5. To fit 106, h must be at most 0.75. At that value, the largest interval is five, so even an arrival just inside a boundary fits the foreground bound in this model. All 212 sensitivity cases pass. This identifies a specific cost to measure before implementing a complex optimizer. With no proof of that reduction, protect the live lane separately or decline the shared placement.

## Test the cause before investing in dynamic parallelism

1. Measure the strongest dedicated partition, matched shared execution without interruption, fixed legal yields, then a deadline-aware policy over those same cuts. Include processor and client time. Keep clocks and offers identical.
2. Hold memory layout and parallel degree fixed. Introduce degree changes only after pricing reshard, group availability, communication order, reader lifetimes, captured graph variants and altered numerical reductions. Never infer feasibility from the number of free devices.
3. Sweep arrivals immediately before and after each cut, repeated bursts, missed transfers, a slow rank, provider backpressure, terminal encoding and a stopped output channel. If already queued launches cannot be retracted, include them in R. Check the [four company outcomes](../../../architecture/requirements.md) and each protected task separately.
4. Keep sharing disabled when it relies on a changed quality profile, an unbounded interval or hidden rejection. A throughput win with worse deadline-qualified service on an agreed protected workload fails that comparison.
