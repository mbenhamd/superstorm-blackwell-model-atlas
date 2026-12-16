[Design](../../../architecture/concepts.md) · [Issue owner](issue-protocol.md) · [Sampling math](speculation.md) · [Determinism tests](../../../tests/conformance/batch-invariance.md)

# One commit rule for ordinary, constrained and speculative decoding

Use a single logical sequence transition at the replica. Let a device or host provider propose work and return evidence. Only the replica can advance a committed prefix. GPU residency is a performance hypothesis about a particular dependency path. A fast proposer does not remove grammar, rollback, output or transfer dependencies.

Start with linear chains and a target-only reference. A tree needs an explicit parent map and a separately verified sampling law. Calling a tree a batch of independent chains loses the probabilities of choosing between siblings.

## Smallest useful interface

These are proposed typed records and effects within the [existing plan hierarchy](../../../architecture/concepts.md). A record can describe a whole batch by offsets into owned arrays. It does not imply per-token host calls, one kernel per row or a new message transport.

| Operation and owner | Consumes | Produces and guarantees |
| --- | --- | --- |
| `fork` · replica | Sequence generation, accepted position, plan identity, model-state and grammar versions, stop matcher, sampler counter | Private branch with bounded leases and an immutable parent. Forking may share read-only storage. |
| `constrain` · grammar provider | Grammar revision, tokenizer, special-token policy, branch version and accepted ID prefix | Eligible ID set, explicit terminal or error, optionally a forced-ID run. Include vocabulary mapping and a readiness event. |
| `propose` · draft provider | Branch, capacity grant and draft profile | Ordered token IDs, parent positions, proposal-law identifier, optional exact conditional probabilities or reproducible distribution handle, confidence estimates and final-use obligations |
| `score` · target provider | Target plan, valid proposal positions, masks and ordered filters | Conditional target distributions or a sufficient typed result per prefix, private materialized state boundaries and ready events |
| `resolve` · sampling provider | Verified branch inputs, policy, seed, draw purpose and logical position | Accepted prefix, any replacement or bonus token, exact draw range, stop boundary and evidence needed by the requested output mode |
| `commit` · replica | One validated in-order result for a live issue | Advance committed IDs, parser, stop and sampler states once. Publish the reusable prefix only through the last complete materialized state. Retire each rejected or cancelled resource independently. |

Represent **valid proposed IDs, valid verification inputs, padded rows, accepted IDs, pending target ID and emitted bytes** separately. Ordinary decoding uses an empty proposal and a target draw. A deterministic suffix proposal is a point mass for a chosen ID, provided the history and choice rule are frozen. A neural drafter can be greedy or stochastic. A confidence score predicts utility. It cannot replace a normalized proposal probability.

The device can select prefix lengths within a pre-authorized upper envelope. The group plan must bound the proposal rows, workspace, masks, exchange order, output cap and state versions for every eligible choice. Report the realized mapping with the completion. If a legal selection changes the required collective schedule or exceeds the reservation, replan before authorization. After authorization apply the [failure protocol](issue-protocol.md). Host readback of lengths must never become an unaccounted condition for releasing storage.

## One branch, three different boundaries

Use one-based positions for this example. Suppose model state and committed history agree through position 100. A grammar permits `a b c` or `a d e`, with one token for each letter. The private proposal is `a b c`. The verifier accepts `a` and replaces `b` with `d`.

| Position | Logical decision | Required action |
| --- | --- | --- |
| 101 | Accept `a` | Promote only the matching model-state versions and advance the grammar from the parent through `a`. |
| 102 | Commit `d` | Restore the grammar after `a` and consume `d`. Record `d` as pending materialization unless a verified state for that exact branch already exists. |
| 103 | Discard `c` | Suppress its mask, stop decision and tentative output. The mask after `a b` would permit `c`, while the mask after `a d` must permit `e`. |

At this point the committed length is 102, the reusable materialized prefix can end at 101, and the adapter may have sent less than either. A late mask for position 103 must fail its **parent-version** check even though the row and position still match. If cancellation wins before the commit, keep position 100 and suppress this issue's output. Replay the case on [GLM Flash](../../../models/fleet/glm.md) at a partial-group boundary and [Qwen4](../../../models/fleet/qwen.md) at an n-gram reset. Include the tails and recurrent state of each accepted branch.

## Three optimizations with different legality rules

### 1 · Draft precision is an independent choice

[vLLM 0.35's speculative configuration](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/config/speculative.py#L503-L543) makes target KV dtype inheritance a default with an override. The drafter can also have another attention backend or head encoding. Bind draft and target weights, cache, head, scale and accumulation independently. Make an actual shared state edge conditional on matching producer, logical history, numerical meaning, storage and lifetime. Even identical FP8 labels do not establish that equivalence.

The target sampling contract uses the distribution actually proposed under those choices. With a target of (½, ½), a greedy proposal always choosing A has law (1, 0). The [residual rule](speculation.md) accepts A half the time and otherwise emits B. If a stale distribution record says (½, ½), every proposed A is accepted. Matching the target vocabulary, tensor shape and nominal dtype did not prevent that failure. Keep the whole proposal law available for a residual draw, or prove an equivalent computation. Retain a target-only path before sampling when this contract cannot be met.

**Finite check performed.** Enumerate all ordered triples of nonnegative integers summing to four and divide by four. There are 15 distributions and 225 ordered target/proposal pairs. Exact rational summation of accepted mass min(pᵢ,qᵢ), plus each rejected branch's normalized positive residual, recovered the target for every pair, including zero support. Skip normalization when rejection mass is zero. This checks the arithmetic for a fixed prefix, not draft selection under adaptive stopping. Apply the [selection-law counterexample](../../../research/frontier/verification.md) before varying width based on draft values.

### 2 · Two values per rank are sufficient for one specific reduction

The [vLLM local argmax code](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/logits_processor.py#L205-L268) masks vocabulary padding, forms a score and global ID per rank, gathers pairs and reduces. Its [draft path](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/worker/gpu/spec_decode/speculator.py#L581-L626) explicitly rejects probabilistic drafting with this option. The configuration describes greedy non-tree drafting. For TP8, an example all-gather of eight pairs of two 32-bit fields produces **64 bytes per row at the receiver** before overhead. This is neither wire traffic nor the full cost of computing or verifying logits.

For our greedy reduction, first apply every eligibility rule relevant to the chosen law, including invalid lanes, grammar and any local score transforms. Resolve global filters with their own protocol. Maximize score with a declared total tie order, such as smaller canonical token ID first. Retain integer IDs, a validity indicator or a reserved invalid ID, and a nonfinite policy. Empty shards still participate. All empty means terminal or error according to the grammar contract. The maximum over eligible shard maxima equals the eligible global maximum under that same order. This does not produce log-normalizers, top-p mass, stochastic residuals, tree siblings or requested logprobs.

**Finite check performed.** Use shards {2,1} and {3,0}. Give each ID a score in {0,1,2} and a Boolean eligibility bit. Of 1,296 joint assignments, reducing eligible shard maxima matched the direct global result in all cases. Taking the shard winner first and filtering it afterward disagreed in **291 cases**, including false empty results. Both calculations used the same lower-ID tie rule and explicit empty result. If the drafter is intentionally unconstrained, it may propose a disallowed token. The verifier must then use the real proposal law and assign that token zero target mass. At the first proposal forbidden by the grammar, keep the parent mask for that rejection. Stop requesting transitions and masks below the invalid child. Discard its descendants, including any precomputed outputs. Filtering the actual proposal law after sampling would change the residual. Restart the matcher from the accepted parent plus the replacement.

### 3 · Forced bytes do not imply forced target tokens

The [llguidance fast-forward note](https://github.com/guidance-ai/llguidance/blob/98b07da3ed14b6518310b762e8c500bb4b91b2ed/docs/fast_forward.md#L24-L66) shows why a token may span the end of a forced prefix. [XGrammar's two query methods](https://github.com/mlc-ai/xgrammar/blob/d474cbc45c2f6c6212df50ee1b9bf259f9c29539/python/xgrammar/matcher.py#L412-L450) have different UTF-8 and tokenization contracts and do not advance the matcher. Require the exact output profile to prove a unique next ID under the entire promised sampling pipeline at each step. A grammar forcing the bytes `ab` may allow first IDs `a` and `ab`. Choosing the longest token alters the token history, positions, logprobs and possibly subsequent output. An explicit rendering policy that chooses a canonical path is a separate mode.

A second distinction concerns the target itself. Suppose A and B have equal first-step probability and both remain legal. Only one next token is valid after each. Its original probability is 0.9 after A and 0.1 after B. Per-step masking yields first-step probabilities (0.5, 0.5). Conditioning globally on a valid two-token completion gives (0.9, 0.1). Declare the locally masked target as the default experiment and compare against that exact sequential control. See the [future-validity analysis](https://arxiv.org/html/2605.07698v1). Schema compliance and semantic tool success remain distinct.

For an eligible forced run, trim to stop, EOS, request cap and remaining positions. Apply each accepted transition, generate all required model state in a causal chunk, and reproduce requested logprobs and logical RNG advancement. If a result depends on logits still unavailable, do not skip that draw. Compare every interior truncation against ordinary constrained decoding. Keep state private until commit.

**Mask capacity.** [XGrammar uses 32-bit words](https://github.com/mlc-ai/xgrammar/blob/d474cbc45c2f6c6212df50ee1b9bf259f9c29539/python/xgrammar/matcher.py#L15-L34) and [warns about uncovered logits](https://github.com/mlc-ai/xgrammar/blob/d474cbc45c2f6c6212df50ee1b9bf259f9c29539/python/xgrammar/matcher.py#L89-L95). On [Inkling](../../../models/fleet/kimi-inkling.md), 200,058 logical IDs need 6,252 words or 25,008 bytes, with six invalid high bits in the last word. Applying that mask to 201,024 physical logits without clipping leaves another 960 positions outside it. Either slice to logical logits first or cover the full 6,282 words and suppress every reserved lane. At 128 requests with six live logical masks each, the uncompressed payload alone is 19,206,144 bytes. Verify all lifetime, copy and synchronization costs before claiming full overlap.

## Research choices and rejection criteria

| Technique | What the source supports | Company trial |
| --- | --- | --- |
| device suffix | [vLLM's implementation](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/worker/gpu/spec_decode/suffix/speculator.py#L3-L20) uses a GPU proposal path with a cross-request corpus. The [engineering report](https://vllm.ai/blog/2026-11-30-suffix-decoding-mrv2) reports 36 MB for default corpus and index, plus per-request token history. | At 256 slots × 237,000 positions × four bytes the illustrative history alone is 231.45 MiB. Measure incremental allocation if existing history is shared. Test own-history first. Partition any shared corpus by authorization and tokenizer. Disable or freeze it in deterministic tests. |
| P-EAGLE | [Table 10](https://arxiv.org/html/2602.01469v1) measures one H200. GPT-OSS-120B MT-Bench at concurrency four gives 758 tokens/s for parallel K=7 versus 774 for autoregressive K=3. The [B200 experiment](https://vllm.ai/blog/2026-03-13-p-eagle) reports 55–69% gains at concurrency one on GPT-OSS-20B. | Seven is not a universal optimum. Treat the two studies separately. Sweep only available trained heads, widths and valid feature combinations. Include target-only and native MTP controls. |
| DSpark | [DeepInfer's EP64/DP64 estimate](https://github.com/deepseek-ai/DeepInfer/blob/5393484725695547dbe5e84f28688ea5b11ea762/doc/inference_deployment_qa.md#L301-L324) on Open-PerfectBlend changes verified length from 5 to 3.58 and estimates +5.4% at 60 sequences per rank. At 16 the estimate is −1.5%. | Calibrate conditional survival by task and position, compare fixed and variable widths at equal traffic, and charge proposal, packing, expert skew and exposed synchronization. Measure both providers independently. |
| two grammar engines | [SqueezeBits](https://blog.squeezebits.com/guided-decoding-performance-vllm-sglang) reports 0.12% versus 2.21% invalid JSON after excluding degeneration with llguidance 0.7.30 and XGrammar 0.1.21 on its older stack. | Expose one grammar interface. Qualify an additional engine only for matching supported language semantics and demonstrably better service results. Retain unsupported schemas, degeneration, timeouts and cancellations in the denominator. |

**Stop rule.** Count complete correct tool turns per allocated GPU-hour and visible output gaps on the real ingress path. Trace mask-ready, draft-ready, verify-start, resolution, commit, retirement and client delivery. A shorter kernel is insufficient if the service misses its latency class, stochastic law, authorization boundary or bundle-recovery gate. Keep the [per-device comparison](../../../bench/fleet.md) and [reproducibility profile](../../../tests/conformance/batch-invariance.md) attached to each result.
