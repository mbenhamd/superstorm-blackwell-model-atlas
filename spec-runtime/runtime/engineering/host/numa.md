# Budget CPU, cache and NUMA together

An eight-GPU node can be CPU-bound even when the host appears idle. Inspect the worker's effective CPU and memory-node masks, process affinity, ancestor quotas, simultaneous multithreading siblings and throttling counters. Linux cgroup v2 distinguishes accessible CPUs from CPU bandwidth. [H09](https://docs.kernel.org/admin-guide/cgroup-v2.html)

## A quota that breaks a latency target

Assume a fair-scheduled group with 16 available logical CPUs, no burst allowance and `cpu.max` of 800000 per 100000 microseconds. The sustained ceiling is eight CPU equivalents. Sixteen busy threads could consume the allowance in roughly 50 ms, leaving approximately 50 ms before replenishment in an idealized period. A single such delay exceeds both 19 ms and 26 ms. Its frequency determines the percentile impact.

Account for all rank polling, communication helpers, tokenizer pools, networking and the coordinator. Eight continuously spinning ranks alone could exhaust this example's average budget. Compare bounded spin followed by parking against dedicated polling under the actual quota. Correlate throttled periods with the slowest rank and client stalls.

## Separate ownership from locality

Place each rank near its device where permitted. Touch anonymous staging memory on its intended NUMA node before registration when the provider allows it. Linux's default local allocation policy can be overridden. Verify actual placement and transfer time, including shared file mappings and provider-managed pinned allocations. [H10](https://docs.kernel.org/admin-guide/mm/numa_memory_policy.html)

For 4,096 candidates, a hypothetical 256-byte record array spans 1 MiB. If the eligibility pass needs just two 32-bit fields and one 64-bit deadline, dense arrays span 64 KiB. That ratio concerns storage touched by the algorithm. Actual cache traffic depends on field offsets, access order and prefetch. Compare total scan plus gather and mutation cost.

Separate independently written ring cursors and aggregate thread-local counters off the scheduling path. Confirm contention by cache-line address and member offset with supported tools such as `perf c2c` and `pahole`. Padding every request can hurt scan locality. [H11](https://www.kernel.org/doc/html/latest/kernel-hacking/false-sharing.html)
