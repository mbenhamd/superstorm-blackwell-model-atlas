[Research index](README.md) · [Session evidence](../../bench/agent-study.md) · [Eviction](../../runtime/lib/policy/retention.md)

# Which tool returns are worth protecting?

**December 28 follow-up.** [Prefix-cache thrashing](prefix-thrashing.md) measures the cost of admitting another session while others wait for tools. [Atrium](atrium.md) estimates how much additional history a shared pool can preserve. The [B300 trial](b300-kv.md) holds placement fixed to distinguish these effects.

**P0 A · Decision proposal · 15 December 2026.** Instrument the loss of reusable history before introducing a shared cache. Give the replica a revocable retention preference with a bounded lifetime. Test cross-replica reads only where a meaningful fraction of otherwise lost work survives on a peer. Preserve the submitted prompt exactly. The evidence below comes from other systems.

## Three results that change the design

**Retention and ordering.** [Continuum v7, §§4.2–4.3, 5 and 6](https://arxiv.org/html/2511.02230v7) fits a per-tool empirical distribution of completion times, with pooled and fixed fallbacks. It maximizes expected benefit less retention cost. It prioritizes preempted work, then returns protected by an active timer, then program arrival order. Figure 16 adds program order, fixed lifetime and adaptive lifetime in stages. The empirical Bernstein bound and immediate demotion of long tools proposed in the blueprint are separate hypotheses. The paper's empirical distribution alone gives neither a high-confidence bound on the next duration nor knowledge of which call will run long.

Keep the numbers separate. [Continuum v7, introduction and Fig. 12](https://arxiv.org/html/2511.02230v7) summarizes delay improvements of 1.12–3.66× and throughput improvements of 1.10–3.22× across setups. It also cites up to 8.18× lower delay on the internal testbed. The live comparison used 500 SWE-bench Verified tasks on H100s, session-aware routing and a 15-minute environment cutoff that affected pass rates. Figure 12 compares completion delay and pass rate. It does not establish an 8.18× throughput multiplier for that run. Preserve timeouts in the denominator here.

**Prompt divergence.** [Malvankar et al., v2, Table 2 and Fig. 2](https://arxiv.org/html/2612.11419v2) attribute 1.8% of prefill to rewrites for AgentX main agents and 9.1% for subagents. An Exgentic harness that changes the tool shortlist reached 27.4%. In a separate simulation of 393 AgentX sessions at four million tokens, eviction accounted for 96% of misses under concurrent replay and 84% under spread arrivals. The authors also intervene in history rendering. That changes model inputs. Their live task results cannot certify exact prompt equivalence for this runtime.

**Peer visibility can cost more than it saves.** [CoRE and APP v1, §§5.1–5.3, Table 1](https://arxiv.org/html/2612.16206v1) served Qwen3-30B-A3B-Instruct-2507 on four Ascend 910B accelerators with vLLM and a 120 GB Mooncake host tier. CoRE changed mean time to first token on Codex from 24.73 to 15.31 seconds. On SWE-agent it moved from 423 to 464 ms, with p95 rising from 831 to 1,037 ms. Baseline reuse was already near saturation. Adding APP to CoRE improved neither of those means. APP ran on the host pool in this experiment. This is a useful crossover to reproduce on each GPU vendor.

## A replay that identifies the bottleneck

For each returning prompt of length N, build an offline record from strictly earlier materialized histories in the [authorized sharing domain](../../runtime/lib/state/repair.md). Include generated positions only after their inputs were processed. Preserve branch identity. Compute five nested prefix lengths with the same model, positions, state semantics and numerical lineage. Freeze one observation instant before dispatch.

| Quantity | Meaning |
| --- | --- |
| U | Longest exact token match with any eligible history assuming unlimited retention. |
| C | Longest prefix within U adoptable without replay if all legal page boundaries and permitted checkpoint opportunities were saved. |
| R | Longest such prefix using currently valid state across all authorized reachable tiers, including peers. |
| L | Same test restricted to the assigned replica and its existing host tier. |
| A | Prefix the local-only baseline actually reserves from that snapshot. |

For a contiguous baseline, `N − A = (N − U) + (U − C) + (C − R) + (R − L) + (L − A)`. These terms isolate new or changed input, representation constraints, missing state, possible peer gain and unclaimed local opportunity. Log changes between lookup and issue separately. A gap-repair path needs an interval ledger alongside these prefix counts. An uncovered recurrent checkpoint can make resident attention pages unusable. Count bytes, replay time and completions independently.

**Counterexample.** Two siblings share 8,192 positions. Branch A adds 4,096. B rewrites the suffix after the shared boundary. A then returns unchanged. A last-turn comparison predicts 8,192 reusable positions. An index that preserved A sees 12,288. If only B was retained, the apparent rewrite on A's return conceals a 4,096-position eviction loss. An eviction preference for obsolete tails must respect sibling references. Expiring a timer removes priority only. A copy, decode or repair still holding a [lease](../../runtime/lib/state/lease.md) prevents reclamation.

## Experiment that can remove a feature

Replay 300 complete 19-turn sessions with fixed fresh arrivals. Cross program ordering with no protection, fixed lifetime and empirical lifetime. Then hold order fixed and compare elapsed time, intervening requests and intervening unique bytes admitted as estimates of eviction pressure. Include equal-duration pauses under idle and burst traffic, sibling returns, schema changes, censored trace ends and synchronized tool completions. Fit on separate complete histories.

In a second paired experiment compare local plus host, peer directory in observation mode, and actual peer reads under identical placement and physical budgets. Charge directory work, transfer queues, destination space and every duplicate. Select a peer only when its predicted exposed delay plus a calibrated uncertainty allowance beats local recovery and preserves [mixed traffic](latency.md). Disable peer reads for strata where the benefit disappears. Promotion requires more qualifying sessions per GPU-hour with fresh waits, unfinished age and correctness inside the [predeclared gates](../../bench/QUALIFICATION.md) on the relevant device. A higher hit rate alone cannot pass.

## Token-plane block drafting versus workflow-plane action speculation

Agent workloads split speculative execution across two distinct planes that must not be conflated inside the inference worker:

- **Token plane (worker-owned).** Standard neural and n-gram drafters suffer steep rejection spikes when agents cross semantic block boundaries (`<thought>`, `<tool_call>`, `<observation>`). [AgentSpec](https://arxiv.org/abs/2608.24004) [F21](https://arxiv.org/abs/2608.24004) isolates draft history caches per semantic block via a lightweight Pushdown Automaton and allocates batch verification budgets proportionally to candidate redundancy, while [SuffixDecoding](https://arxiv.org/abs/2411.04975) [F22](https://arxiv.org/abs/2411.04975) exploits repetitive agent traces via nonparametric suffix trees. Test both under strict tenant/authorization partitioning and sweep concurrency from 1 through 128 against plain n-gram and native MTP/DSpark controls so low-concurrency suffix wins do not mask high-concurrency regressions.
- **Workflow and action plane (orchestrator-owned).** Pre-executing external API and tool calls concurrently with model reasoning ([Speculative Actions](https://arxiv.org/abs/2510.04371) [F23](https://arxiv.org/abs/2510.04371)) stays **outside** `spec-runtime`'s scheduler, which keeps task semantics and side-effecting tool execution out of the worker ([contract](../../AGENTS.md)). However, parallel speculative breadth amplifies inference token volume and API cost whenever speculative tool predictions miss [F23](https://arxiv.org/abs/2510.04371), requiring orchestrator-side dollar-EV and side-effect commit barriers ([Fareed](https://arxiv.org/abs/2606.07846) [F24](https://arxiv.org/abs/2606.07846)). At the worker boundary, treat caller-launched speculative action branches as lower-priority, cancellable requests that share read-only prefixes without mutating committed session history and are shed before non-speculative P0 traffic.
- **Disaggregated P/D KV speculation (future scope).** [Lynx](https://arxiv.org/abs/2607.01831) [F26](https://arxiv.org/abs/2607.01831) (progressive Anchor/Residual KV streaming with lossless repair) and [Callo](https://arxiv.org/abs/2611.18459) [F27](https://arxiv.org/abs/2611.18459) (drafting on invalidated KV during edited-turn re-prefill) target disaggregated Prefill-Decode clusters outside v0.9's single-node scope ([requirements](../../architecture/requirements.md)). Reopen them only after single-node local retention and gap-repair controls are measured, explicitly testing Decode-node saturation (where Callo's spare cycles vanish) and custom residual-quantization verification costs.

## Hybrid agent trace mechanics, benchmark staging and triage

[Premix](premix.md) reports metadata from roughly 189,000 calls across 8,900 production computer-use sessions ([§2.2](https://arxiv.org/html/2612.17776v1#S2.SS2)): median context 59K tokens, median newly introduced tokens 1K, 96.4% potentially reusable prompt tokens, median time to reuse 14 s (16.8% exceeding one minute), and median / P90 calls per session of 10 / 57. Those statistics motivate a sharp sensitivity law (checked in [check_hybrid_restore.py](../../tests/check_hybrid_restore.py)): when only 3.6% of prompt tokens are intrinsically new, replaying an additional 3.6% of already-seen tokens **doubles** total prefill token count, and near saturation a single extra long replay queues many short requests behind it. In Premix's evaluated configurations, replay accounted for 79% of prefill tokens (and 66–88% of P99 TTFT) on SGLang 0.5.23 / Qwen near saturation, and on GLM SGLang recomputed 52% of reusable tokens with missing recurrent states driving 62% of that replay while states occupied 46% of GPU memory and 95% saw no reuse.

**Hybrid dependencies exist without recurrent layers.** Premix Setup C evaluated Muse Spark Open (816B total / 42B active, 46 sliding-window layers of width 2,048 plus 16 full-attention layers, DP4/TP2/EP8) alongside Qwen3.8-27B (Setup A, 48 GDN + 16 full, TP2 single replica) and GLM-5.3-Flash (Setup B, 320B/18B, 34 KDA + 11 sparse latent, DEP=4). Note also that synthetic token traces reconstructed from prefix metadata test locality, contention and queueing, but do not reproduce semantic difficulty or necessarily MoE expert traffic.

**Read offline gap-closure and lookahead carefully.** Premix's 59–99% gap-closure result uses `gap_closed = (cost_vLLM - cost_Premix) / (cost_vLLM - cost_offline)` for fixed replay order and timing with future knowledge ([§6.2](https://arxiv.org/html/2612.17776v1#S6)). With costs 100, 40 and 25, gap closed is 80% even though Premix still costs 1.6× the offline optimum; it is neither a cache-hit rate nor a fraction of peak GPU throughput. Separately, granting clairvoyant lookahead of 256 and 1,024 future arrivals closed 80% and 95% of the remaining Premix-to-offline gap on Setup A — a sensitivity upper bound, not an online mechanism.

### Staged benchmark matrix and public trace hazards

Before introducing a coupled cache controller on 8× B300 or 8× MI355X, stage comparisons across seven progressively richer controls while keeping [vLLM 0.35.0](../engines/vllm.md) and [SGLang 1.0.0](../engines/sglang.md) separated into default-versus-default and tuned-versus-tuned series (see also [restore study](../../bench/restore-study.md)):

| Stage | Controlled comparison | What to hold fixed or isolate |
| --- | --- | --- |
| 0 · Cold control | Prefix reuse disabled, then unique cold prompts | Establish raw prefill/decode rates, kernel latency and batch policy |
| 1 · Local defaults | vLLM 0.35.0 and SGLang 1.0.0, one replica each | Same checkpoint, precision, parallelism and offered load from low load to saturation |
| 2 · Local tuning | vLLM retention/match/junction/admission flags; SGLang level 2/3, `lru` vs `state_cost` / eligible `joint_lru` | Vary one factor at a time; log resolved defaults and effective cache bytes after rounding |
| 3 · Host hierarchy | GPU-only, equal host budgets, then host-capacity sweep | Pin HBM, NUMA locality, CPU reservation, H2D bandwidth and unique vs duplicate host bytes ([offload](../../runtime/lib/state/offload.md)) |
| 4 · Replica placement | Load-only, prefix affinity, load-adjusted affinity, restore-cost estimate | Keep replica partition identical (for example four TP2 replicas, never TP8 vs 4×TP2); separate migration off and on ([state transfer](../../runtime/lib/transport/state-transfer.md)) |
| 5 · Policy experiment | Coherent-tail eviction, then full dependency planner if implemented | Compare against the strongest compatible stable setting with identical kernels |
| 6 · End-to-end | Production API, tool pauses, full output generation and real router | Preserve failures, P/D handoff if any, client TTFT/ITL and full session completion time |

Exercise seven distinct traffic patterns: cold independent prompts, warm append-only turns, repeated one-turn retries, interior edits and sibling forks, long tool pauses with return bursts, uneven replica histories, and a full-attention-only control. When replaying public traces, pin exact revisions of [SyFI TraceLab](https://tracelab.cs.washington.edu/) and [SemiAnalysis Weka v7 (`semianalysisai/cc-traces-weka-062126`)](https://huggingface.co/datasets/semianalysisai/cc-traces-weka-062126), and respect two dataset caveats: (1) local hash IDs are session-scoped (equal local IDs across unrelated sessions do not establish shared text), and (2) lengths derived from 64-token hash blocks can overcount tails. Publish filters, truncation rules, remapping and seeds; keep open-loop and closed-loop runs separate; never drop timed-out requests from tail statistics; and estimate uncertainty by resampling complete sessions or independent runs ([statistics](../../bench/statistics.md)).

### Diagnostic decision guide

Start with three triage questions — are we prefill-limited, is the missing reuse recoverable, and is there a cheaper fix than a new allocator? — then match the observed trace ([restart attribution](../../rfc/0005-restart-traces.md)) to the first intervention:

| Measured symptom | First engineering intervention |
| --- | --- |
| Long warm conversations, negligible prefill, slow generated tokens | Profile decoding, communication, batching, quantization and speculative acceptance before changing cache eviction |
| Long full-KV matches but short usable resume prefixes | Identify missing or misaligned recurrent/window state; test checkpoint placement, retention and state-to-KV pool balance |
| Frequent one-turn retries or unexpected interior forks | Test denser snapshots or targeted branch checkpoints before shrinking the state pool |
| Good local hit rate but high host reload stalls | Reduce GPU/host duplication and compare exposed reload time against local replay cost |
| High effective hit rate but poor multi-replica tail latency | Compare backlog plus restore cost, migration traffic and chunk-admission order |
| Material avoidable replay remains after tuning and cache types compete | Prototype dependency-aware eviction and measure incremental gain after charging planner CPU time |
