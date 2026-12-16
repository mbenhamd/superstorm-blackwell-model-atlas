[Research index](README.md) · [Routing contract](../../runtime/adapters/routing/compatibility.md) · [Streaming](../../runtime/lib/replica/backpressure.md)

# Avoid reprocessing the same conversation nineteen times

Fast JSON, a native BPE implementation and a low isolated mask time do not bound request arrival to first useful output. A returning coding agent can repeat nearly all the text it sent in the preceding turn. Optimize verified reuse first. Treat schema masks as a separate scheduling problem.

## Tokenization has its own reusable boundary

[Delta Tokenizer, §§3 and 4.5](https://arxiv.org/html/2610.19801v1) reuses token IDs up to a tokenizer-specific safe cut and schedules cold chunks alongside short continuations. With SGLang and Qwen3-8B, the reported warm-turn median TTFT for 400-character appends was 136.8 → 53.7 ms at 100K tokens and 29.1 → 29.2 ms at 8K. The effect depends on exposed CPU time. The paper's implementation and supported tokenizers do not establish parity for the internal chat templates.

**Failure of naive concatenation.** Take a toy BPE vocabulary where a and b merge into ab. The old text ends in a. Appending b can replace the last ID. The longest unchanged byte prefix, final stable token boundary and recoverable GPU state are three separate facts. A template can also rewrite the previous assistant message, insert a delimiter, render tools in a different order or strip prior reasoning.

- Bind the reusable record to the authorized domain, canonical rendered bytes, tokenizer assets, normalization, added tokens, special-token policy, template and rendering options. A session string is an index hint. It confers no right to reuse another history.
- Re-render canonically unless an equivalent incremental renderer is proved. Find a verified unchanged boundary. Restart normalization, pre-tokenization and merging from a safe anchor. Fall back to the full reference if no valid cut is available. Never hard-code a suffix length as universally safe.
- Share a digest and immutable ID stream across render, route and inference where allowed. Measure the actual number of full encodes. Saving one pass at the worker may leave the router doing the same work earlier.
- Charge transcript and CPU cache residency, limit retained versions and expire the associated text under the site's policy. Exercise Unicode splits, whitespace, partial special tokens, escaped tool JSON, middle edits, changed templates, compaction and A–B–A branches. Require exact token IDs before checking GPU reuse.

## Structured output has a different bottleneck

[XGrammar §4.1](https://arxiv.org/html/2411.15100v1) measured masks below 40 µs in two JSON cases with a Ryzen 9 7950X, RTX 4090 and Llama-3.1-8B-Instruct. That observation does not include every batched host-to-device dependency. The December [FACT preprint](https://arxiv.org/abs/2612.09790) proposes tokenizer-aware finite automata for bounded tool schemas. In [Figure 3b of the paper copy](https://arxiv.cnoctave.top/pdf/2612.09790#page=4), a representative batch of 256 with 16 schemas shows 14.69 ms of exposed CPU-side delay in a 30.04 ms iteration. This includes state updates and other operations. The two measurements use different systems and scopes.

Keep a general grammar engine as the correctness control. Test a compiled automaton for repeated bounded schemas only. Record compile cost, state count, GPU bytes, number of active schemas, masked vocabulary fraction and p99 time from accepted token to usable next mask. Unsupported recursion or a state explosion must choose an equivalent fallback or fail closed. Never relax the schema silently.

**Host-to-rank constraint handoff without breaking the module DAG.** Even fast CPU-side recognizers such as `llguidance` (~50 µs/token on one core for a 128k vocabulary) consume ~12.8 ms of CPU time across a 256-request batch, threatening a 19 ms ITL budget, while [FACT](https://arxiv.org/abs/2612.09790) reports 2.02× TPS under multi-schema workloads by running precompiled GPU-resident DFA tables ([audit](deep-research-2026.md)). Because `sr_rank` may not import `sr_generation` or JSON schema libraries ([modules.csv](../../architecture/modules.csv)), compile the schema once on the host into an immutable flat DFA/PDA transition table transferred to device memory, and pass only an opaque lightweight handle (`dfa_table_device_ptr`, `current_state_id`, `speculative_depth`) inside the step record. Device kernels mask logits directly in target precision (avoiding CPU-fallback float-type traps) and update/roll back `current_state_id` on speculative rejection without blocking async host scheduling. Bound DFA state count at compilation time and fail over to the host control on state explosion.

The mask is versioned by row, grammar revision, tokenizer, position and branch. Drafts get private grammar states. Promote only the accepted prefix and process any correction token under the right state. Compare valid next-token sets before logits processing, including EOS and empty masks. Syntactically valid arguments can still call the wrong tool. Score schema compliance and successful task completion separately.

## Select the cheaper intervention

Cross full versus incremental tokenization with cold versus warm GPU state, varying independent arrivals and template diversity. Then hold input IDs fixed and compare general CPU grammar, batched CPU masks and an eligible device automaton. Measure through the complete gateway. Retain the cheaper path when the proposed change saves CPU operations without moving tail latency, capacity or cost.
