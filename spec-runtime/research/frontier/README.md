[Home](../../README.md) · [failure cases](../../tests/conformance/failures.md) · [Benchmark](../../bench/company-study.md) · [Earlier evidence](../SOURCES.md)

# Active research for the company's next inference worker

**16 December addendum.** [From Premix to a local decision](premix.md) compares a complete restore point with a physical page and a token path. Follow the [worked example](reprise.html) and the [paired experiment](../../bench/restore-study.md).

**Evidence cut · 15 December 2026.** The most promising experiment is to choose a usable history, a fresh-prompt chunk and verification depth under one measured resource and latency budget. The paper trail below tests separate parts of that idea. The combined design is a proposal. No cited study establishes it as a new state of the art.

The [December engine review](../SOTA.md) is the baseline. SGLang already has a shared layout search and experimental unified pools. vLLM can size extensible KV storage after warmup. Treat both as strong controls. A native rewrite needs a more specific reason to exist.

For the next design revision, use the [fleet experiments](fleet.md) to connect this literature to the named checkpoints and counterexamples.

## Eight research questions

| Question and evidence | What to try | Reason to stop |
| --- | --- | --- |
| [Which tool returns are worth protecting?](agent.md) · Continuum, Residency Is Not Enough, CoRE/APP, AgentSpec, SuffixDecoding | Measure input changes, missing state, peer availability and local admission separately. Compare program order with fixed/learned retention and isolate token-plane block drafting from caller action-plane speculation. | Most reusable state is already local, caller speculation starves P0 slots, or the gain comes from changed rendering. |
| [Can the front end avoid repeated work?](ingress.md) · Delta Tokenizer, XGrammar, FACT | Verify the tokenizer cut at each edited turn. Compare host masks with device automata for recurrent bounded schemas. | Token IDs differ, schema coverage falls, or time saved remains hidden. |
| [How much prefill fits?](latency.md) · Sarathi-Serve, SLOWeave, VelServe, Unison, Reservoir | Calibrate residual risk in the actual client population. Exercise uneven batch widths, tail chunks and startup interference. | Fresh or active traffic misses its objective even as aggregate throughput rises. |
| [Which draft tokens deserve verification?](verification.md) · Performance or Illusion?, NFP, DCore, DSpark, DFlash, SoloSpec, D-cut, BudgetSpec, EcoSpec, ADSD | Compare K=0, supported MTP/DSpark/SoloSpec, discrete NFP bucket enumeration, hybrid suffix+neural routing and `F_{t-1}` collapse breakers. Keep stochastic exactness, KV slot loss and quantization compression explicit. | Simpler bucket rounding wins, `τ_A/τ_B <= λ_A/λ_B`, KV slot loss hurts goodput, acceptance is biased or target routing changes. |
| [How should recurrence be restored?](recurrent.md) · TreeWY, SpecLA, SoloSpec, ReplaySSM, GDNShift | Compare bounded logs, lazy factor side-buffers, zero-KV LoRA drafting and accepted-prefix reconstruction. Keep migration separate. | Tail gaps, extra work or rounding outweigh memory gains. |
| [When does virtual memory help?](memory.md) · PagedAttention, vAttention, FlexInfer, eLLM, Elastic KV, VAMP, LoomKV | Start with measured shared arenas and smaller chunks. Test whole-extent lending under actual fragmentation. | Static placement closes the gap or a live working set exceeds total storage. |
| [Can local scheduling shorten the slowest expert layer?](moe.md) · One-sided EP, GC-MoE, Weave, KOSMOS | Hold traffic and assignments fixed while changing tile occupancy and readiness. | A fixed execution plan wins after overhead, or cross-rank progress becomes uncertain. |
| [Should the server loop be compiled?](compilation.md) · TimelyRT, MPK, Blink | Declare version lifetimes, waits and region boundaries. Interpret them before adding generation or persistent kernels. | An existing extension captures the improvement or the native plan costs more to maintain. |

## Combine the ideas only after attribution

The [worked request](../../architecture/requirements.md) gives one input trace to the eight investigations. Use this sequence within each P0 track.

1. **Adopt in the specification now.** Explicit state dependencies, lifetime versions, visible-gap measurement, exact rendering and sampling, phase-specific capacity and a deterministic failure model. These improve the ability to reason about failures independently of speed.
2. **Compare on the installed stack first.** Measure loss between turns, graph-boundary cost, end-to-end startup, mixed-load interference, EP8 skew and onboarding changes. Do this before depending on an implementation of the proposed worker.
3. **Run bounded alternatives.** Try [joint scheduling](../../runtime/lib/policy/joint-step.md), [lifetime-based packing](../../runtime/lib/plan/lifetimes.md), [sparse recovery anchors](../../runtime/lib/state/offload.md) and readiness-based MoE locally. Each must preserve an independently qualified fallback.
4. **Hold as distinct modes.** Target-expert pruning, lossy storage or communication and prompt rewriting change the quality question. Live migration, SmartNIC ingress and system-wide memory remapping need platform and failure evidence. They are outside the ordinary exact path.

## How to read the research

These are primary sources and implementation records selected for decisions, not a systematic review. Many 2026 studies are preprints. Where only an author abstract was available, the note says so or limits the account to the abstract. This applies in particular to SLOWeave, Elastic KV Cache, VAMP, LoomKV, Weave, KOSMOS and GDNShift. Some full texts were available through paper mirrors. Corresponding study notes link the original records and the inspected copies. Retain the versions, hardware and evaluation boundary when citing a result internally.

Elapsed startup, throughput per layer, accepted length, host mask time and useful sessions are different measurements. Do not combine their speedups. A speed advantage remains open until both providers meet the common correctness contract and each has a separate controlled performance comparison.

## Keep the evidence current

For each candidate, record its revision, concrete intervention, strongest eligible baseline, hardware, precision, workload, denominator, missing negative cases and the smallest local result that would change the decision. Recheck after a relevant model, provider or engine release. Retire a research branch when an incumbent closes its gap or a required capability proves infeasible. Preserve the negative result and the exact tested boundary.
