[Research index](README.md) · [Plan representations](../../architecture/concepts.md) · [Time and state](../../runtime/lib/plan/lifetimes.md)

# Compile the stable part of the serving loop

**Recommendation.** Keep state ownership and admission explicit in the native coordinator. Let a planner specialize how long state lives and when a dependent kernel, collective or copy may run. Pilot a checked, declarative plan interpreted by the C++ worker before funding a custom compiler. Separate the authoring language, offline code generation and the deployed runtime.

## TimelyRT offers the closest competing architecture

The [9 December TimelyRT preprint](https://arxiv.org/html/2612.14413v1) represents request flow, hardware restrictions and per-request mathematics separately. Its lowering reasons across steps, computes the number of live buffer versions, chooses capture regions and allows a host plan to query kernel resource bounds. That goes beyond a model DSL followed by a fixed forward call.

The decisive evidence is Table 2, read alongside §7.1. On Prefix-Agent the geometric mean across 12 setups is 1.10× vLLM throughput and **0.99× SGLang**. Within the hybrid 27B group it is 1.39× and 1.02× respectively. The vLLM 0.14.1 baseline had hybrid prefix caching disabled, while SGLang 0.5.8.post1 had hybrid reuse. Systems span NVIDIA 4090, A100 and H100. These results do not settle the comparison against the newer pinned engines or AMD.

The authors' compact specifications and generated code measure different work. Do not equate lines of model DSL with total engineering time. Count missing operator definitions, compiler edits, layout validation, failed captures and qualification time on both target families.

## Compare three placement choices

| Research | Which responsibility moves? | What to borrow | What stays out of the first shared contract? |
| --- | --- | --- | --- |
| [TimelyRT, §§4–6](https://arxiv.org/html/2612.14413v1) | Cross-step dependencies and resource planning become compiler inputs. | A checked schedule of reads, versions, waits, last consumers and permitted overlap. | Autonomous allocation, request ordering and failure recovery inside generated code. |
| [Mirage Persistent Kernel, OSDI 2026](https://www.usenix.org/conference/osdi26/presentation/cheng) | A persistent CUDA program schedules tasks at individual SM granularity. | An optional implementation of a legal bounded region where exposed launches dominate. | Any requirement that the common model or ABI expose SMs, CUDA synchronization or device-resident scheduling. |
| [Blink preprint, §§3–5](https://arxiv.org/html/2604.07609v1) | Network ingress and steady-state work migrate toward a SmartNIC and persistent GPU scheduler. | Measure interference and host scheduling as distinct hypotheses. | An assumption that the site supplies the paper's BlueField-3 data path or can bypass Conduit, the internal AIPC gateway, or any required proxy. |

## A company-specific comparison

Use the approved dense and hybrid revisions on 1 and 2 GPUs, and a sparse revision to exercise collective ordering. Keep the same kernels, sharding, numerical mode, effective memory limit and service front end. Compare four increments.

1. An eager region list with an ordinary event and lease ledger.
2. The same list with precomputed live intervals and explicit versioned slots.
3. Qualified graph regions selected by shape and measured resource contention. Compare against production engines with equivalent reuse and graph coverage enabled.
4. A single persistent or fused region only where an exposed gap remains. If the third increment already removes the gap, stop.

Replay with a throttled host, competing CPU work and affinity controls. Record residual host stalls, graph hit and rebuild rates, empty slot waits, total scratch, rank skew, changed binary size, cold startup, onboarding effort and session goodput. If any gain is explained by a weaker baseline's cache configuration, remove the compiler claim. If a checked plan secures the gain, retain the narrow planner.
