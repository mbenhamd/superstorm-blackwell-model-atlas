# Experiments that could reverse the decision

The [single-replica withdrawal study](restore-study.md) tests the waiting queue first. Record the [decision revision](../rfc/0005-restart-traces.md), observed first forward and client completion. Keep dynamic policies and multi-replica placement in separate arms.

Tail fairness and total work need independent tests. In a single-GPU study of agent scheduling, researchers found that cache retention could improve throughput while severely worsening the slowest agents' delay relative to isolated service. Its normalized p99 slowdown is fair-share adjusted and requires the definitions and active worker counts of that study. Report separately a simpler raw slowdown. Track per-session inference and queue time divided by measured or calibrated isolated inference time. Exclude external tool waits from this slowdown, retain them in wall completion, and publish the oldest unfinished age. [S12](https://arxiv.org/pdf/2611.23558)

## Isolate the source of a gain

| Comparison | Evidence that would change the design |
| --- | --- |
| One replica, fixed placement | Compare LRU, timed retention, branch checkpoints, overlap-based placement and bounded joint eviction. If measured wins vanish after fixing placement, prioritize router integration. [S01](https://arxiv.org/html/2611.34584v1) [S03](https://arxiv.org/html/2511.02230v7) [S07](https://arxiv.org/html/2411.19379v1) [S08](https://arxiv.org/html/2605.05219v1) |
| Same model, fixed memory | Cross checkpoint selection with full replay versus validated gap repair. Separately test live record buffering and lossy resting copies. Attribute any extra available memory explicitly. [S04](https://developer.nvidia.com/blog/replayssm-rethinking-state-storage-for-faster-hybrid-model-decoding/) [S05](https://arxiv.cnoctave.top/pdf/2612.07603) [S06](https://arxiv.org/html/2611.00391v1) |
| Multiple replicas | Include sticky sessions, least load and exact prefix routing under equal telemetry. Delay hints and force simultaneous tool returns. Log pre-arrival loss, queue eviction and transport delay separately. [S02](https://arxiv.org/html/2612.14344v1) [S13](https://vllm.ai/blog/2026-09-08-vllm-agentx) |

## A controlled interaction test

Cross the proposed retention rule off and on with adaptive admission off and on. Fix the best tuned controls in the off cells. For each paired block let G be qualifying sessions per GPU-hour. Report G11 minus G10 minus G01 plus G00. This contrast tests whether the combined change adds more than the isolated gains. Also compare G11 directly with each simpler alternative. Positive interaction alone cannot establish superiority.

Replay the supplied 19-turn workload with its original tool gaps, shuffled gaps, edited histories, no-return calls and new traffic. Run an open-loop arm with fixed arrivals and a separate closed-loop arm with fixed active programs. Measure offered work in both. The latter must preserve the causal timing of tool results. Hold independent fresh-background arrivals fixed. Split by complete task history before fitting predictions. Repeat on each vendor at equal budgets. Prefer a simpler policy if the paired confidence interval lies entirely within the predeclared equivalence margin, or if fresh waits, slowdown tails, errors or quality breach the agreed limits.

## What an agent benchmark can actually prove

The performance question is whether a returning tool call can resume cheaply enough to finish more complete tasks while independent jobs continue to make progress. Three recent experiments isolate different pieces of this question. Their results are published observations under other conditions. None measures this runtime.

### Read the comparator carefully

PARK evaluated Step 3.7 Flash on two TP8 H200 replicas for three hours. Its strongest competing policy on turn-intensive software tasks used a port of SGLang routing inside vLLM. On longer Terminal-Bench generations the shortest queue won among the alternatives. PARK changed admission and local eviction too. Attributing the entire difference to the router would be unjustified. [S01](https://arxiv.org/html/2611.34584v1)

| Published experiment | Observation | Implication |
| --- | --- | --- |
| PARK, one TP8 replica, 30 measured minutes [S01](https://arxiv.org/html/2611.34584v1) | Changing idle eviction raised output from 2,326 to 3,179 tokens/s. Prior-prefix loss fell from 13.26% to 2.17%. | Rebuild work is worth isolating. Mean ITL was still 39.9 ms. This result cannot demonstrate compliance with either proposed tail limit. |
| Tandem, two H100s, Llama 3.1 8B, BeyondSWE [S02](https://arxiv.org/html/2612.14344v1) | At 80 concurrent programs, 1,864 completed versus 1,129 for the best baseline. At 20, vLLM completed 1,657 versus Tandem's 1,640. | Evaluate the crossover under pressure. Count unfinished programs and their age. |

The cited Tandem experiment spans six hours with 240 GiB total host offload, pooled for Tandem and private for the baselines. MORI was the strongest control at concurrency 80. Tandem replays recorded output lengths and pauses while appending the generated history. That preserves continuity but misses an important case here. Repository edits and prompt compaction can invalidate an earlier prefix. Run an append-only control and a separate replay preserving actual divergence positions. [S02](https://arxiv.org/html/2612.14344v1)

### Separate waiting from recomputation

Li et al. [S03](https://arxiv.org/html/2511.02230v7) assign a retention lifetime using both reload cost and queueing after a tool call. Keep these terms distinct in the trace. A cache entry can disappear between routing, arrival and dispatch. Record the recoverable position at all three points and classify losses by interval. A placement error and a local eviction demand different interventions. [S02](https://arxiv.org/html/2612.14344v1) [S03](https://arxiv.org/html/2511.02230v7)
