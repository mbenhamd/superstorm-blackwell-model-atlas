[Task architecture](../../../architecture/routes.md) · [23 checkpoint audit](../../../models/fleet/task-audit.md) · [Source boundaries](../../../architecture/skeleton.md) · [Decode protocol](../../lib/replica/decode-contract.md)

# Adding a text generation model without extending the scheduler

**Proposed author contract.** Start by reproducing one prompt and the next-token distribution. Then move the prefill cut, reorder a batch, restore a prefix and stop inside a verified branch. The same conditioned prefix should give the same answer under the declared numerical and sampling profile. The hardest part of adding a model is often recovering precisely what the prefix meant.

## What to change

These are proposed source locations. A model author supplies data and a recipe during preparation. The service consumes checked records. It never needs a live family reader. Reuse the [onboarding classification](../../../models/onboarding.md) to track the scope of each change.

| Change | Future files | Required review |
| --- | --- | --- |
| New weights or revision | `models/<family>/read/<variant>.cpp`, artifact manifest and `tests/models/<family>/` | Bind exact revisions, conditional defaults, role aliases and tokenizer assets. Check every consumed slice and every permitted omission. Existing mapping may require only a manifest and fixtures. |
| New composition of existing layers | `models/<family>/recipe/<variant>.cpp` and inspector registration data | Emit an ordered `ModelSpec` with numerical operations, positions, state reads and writes, final transforms and available output taps. Associate each repeated layer with a stable source index. |
| Changed chat format or tool syntax | Family rendering data under `models/<family>/`, rendering interpreter in `processors/text/` (`sr_text`), wire protocol in `sr_edges` | Diff token IDs, control spans, role boundaries and parser outputs. Keep approved data available at serving time without importing the family target. Add interpreter logic only for a new rendering operation. |
| New generation action or completion rule | `tasks/generation/{contract,transition,results}.cpp` | Define valid inputs, action preconditions, bounded continuation, cancellation and ordered results. A model-specific list of stop IDs is data. |
| New layer law | `lib/schema/ops/<operation>.hpp`, family recipe, `tests/reference/`, planner checks and provider implementations | Give the operation a version, independent oracle and legal decomposition. Refuse an unavailable target path. |
| New packing or faster lowering | `lib/artifact/formats/<format>/`, `lib/plan/rewrite/` or `providers/{cuda,hip}/` according to scope | Keep the mathematical recipe unchanged for equivalent execution. A lossy conversion needs a new numerical profile, fixtures and quality evidence. |

**Sharing rule.** Share a builder when identical inputs, parameters, effects and ordering describe both consumers. Keep a composition used by one family private. Move it into a narrow common builder after a second concrete use validates the contract. Reject switches such as “if Qwen” in a shared operation. GLM Flash and Qwen4 can share [four-position accounting](../../lib/schema/regions.md). A learned gate plus position bias and a mean followed by normalization and rotation require distinct reducers. A provider may fuse either while preserving every observable output and lifetime. Shared operation changes run fixtures for all consumers, including the other GPU implementation.

**Why nested dispatch matters.** [vLLM's Mistral3 constructor](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/mistral3.py#L505-L520) passes the nested text configuration to a registered model. [SGLang's Mistral wrapper](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/models/mistral.py#L94-L105) changes image border handling and delegates to [separate text and vision resolution](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/models/llava.py#L785-L800). In our inspector, freeze the effective border rule and its source without mutating the shared configuration. [Rows 16 and 17](../../../models/fleet/mistral.md) need different text builders even with the same wrapper. Swap their nested configurations in a negative fixture and fail before allocating a cache.

## Bind a generation request

| Owner and record | Obligation |
| --- | --- |
| Family reader and `ModelSpec` | Define the token vocabulary, valid logit domain, causal and segment rules, optional encoder outputs, decoder states, trained head transforms and legal continuation boundaries. Keep user sampling choices and service deadlines outside the model. |
| Generation `TaskSpec` | Specify ordered text or validated [media inputs](../multimodal/README.md), allowed actions, generation profile, accepted output kinds, tokenizer and parser identities, stop precedence, output cap and terminal outcomes. Resolve defaults with field provenance. Reject unresolved conflicts. |
| Ready `WorkItem` | Bind one bounded stage to a parent generation, valid input interval, readiness proofs and upper limits on proposed, verified and returned tokens. Preparation can yield multiple prefill items. Only valid inputs advance history. |
| `BatchContract` and `StepPlan` | Require compatible execution region, numerical profile, shape, state layout, input dependencies, output taps and group communication. Bind actual row permutations, padding masks, sampler counters, lease generations and rank projections in the step. Different stop lists can share a kernel only when its per-row handling is qualified. |
| Replica result and public `ResultEvent` | The replica validates and commits issue results in order. The generation routine interprets the committed span. Only `sr_flow` publishes the event. Bind request incarnation, choice, event ordinal, committed span, payload kind and terminal reason when applicable. Distinguish tokens, visible bytes, complete tool calls and final accounting. Consume event credits independently of physical retirement. |

A plain text request enters prefill directly after rendering. An image-conditioned one waits for the required feature spans. A verified draft can use the same [commit transition](../../lib/replica/decode-contract.md) as ordinary sampling. Generation owns no global loop over every task. A pooled vector ends at its declared readout. A transcript or page can reuse a decoder only under the caller's own duration, ordering and completion rules.

## Replay a real configuration disagreement

[Qwen4 row 15](https://huggingface.co/Qwen/Qwen4-35B-A3B-FP8/blob/fd5053e6541c4ea28b49c71a7a631c6ee4750cdb/config.json) sets nested text EOS to 248044. Its [generation file](https://huggingface.co/Qwen/Qwen4-35B-A3B-FP8/blob/6795906dec26a4326f189d4e24ae424b051cc3c6/generation_config.json) lists 248046 and 248044 as end IDs and uses 248044 for padding and beginning of sequence. Check both files at the approved snapshot. For this test use the generation stop list, suppress the terminal token in displayed text and let a generated stop win over a coincident token limit. These choices must travel with the fixture.

| Phase | Synthetic input | Required observation |
| --- | --- | --- |
| Render | Prompt contains an intentional beginning ID 248044 and a masked pad carrying the same ID | Process the intentional input. The pad changes no state. Neither finishes generation. |
| Prefill | Cut at a media span, then resume after reordering physical batch rows | Match original IDs for [n-gram lookup](../../../models/fleet/qwen.md), expanded positions and state versions. Split only where the declared visibility and processor rules allow it. |
| Verify | From a fully materialized prefix of length P, inject a private verification result for `[visible, 248046, extra]` with room for three. Force acceptance through the second ID. | Commit two IDs, display only the first and record a stop. The test deliberately inserts a suffix after EOS. It must leave no public state. Repeat at width two with two output slots remaining to test the tie with the cap. |
| Resolve | Alternate run rejects the second proposal and samples 248044 as its replacement without forwarding the replacement | Commit the same count and terminal reason. Only P+1 inputs have matching materialized state. The second proposal's cache contains the wrong ID. Never reuse it for the correction. |
| Deliver | Delay the output consumer, then race cancellation against resolution | Honor the owner's single ordered decision. No duplicate event, speculative suffix, partial tool execution or automatic replay after a visible response. Retain all [last-use obligations](../../lib/state/last-use.md). |

Run a second fixture with forced ordinary display bytes split across token boundaries. With the exclusive stop string `END`, the chunks `abE`, `N`, `Dx` may release only `ab`. Hold the longest suffix that is a proper prefix of a stop, flush safe bytes after a mismatch and retain incomplete UTF-8 separately. Bound the matcher by admitted pattern sizes. Never derive accepted token count from visible bytes. Compare [direct and routed streams](../../lib/replica/backpressure.md).

**Offline boundary check.** Enumerating every possible nonempty chunk partition of the UTF-8 bytes for `abENDx`, `abEN!`, `abEN`, `πENDx`, `ENEND`, `ENDEND` and `EπNDE` gave 168 cases. A string of B bytes permits 2^(B−1) partitions. The incremental single-pattern rule above matched the first whole-string split and stop flag in all cases. Every partial release was a prefix of the expected text. At ordinary end of input, flush a retained incomplete match such as `EN`. This small check excludes malformed byte sequences, competing patterns, token decoding and network behavior.

## Qualification packet

1. Save independent expected rendering, selected intermediate rows, logits before and after the output transform, valid indices and stop decisions. Exercise a masked lane with the largest raw score. [Row 23](../../../models/fleet/kimi-inkling.md) has 966 excess vocabulary lanes in the cited implementation.
2. Run target-only decoding, resumed prefixes, mixed-length batches, row reordering and speculative truncation. Compare structural facts exactly. Apply [frozen numerical criteria](../../../tests/conformance/dual-device.md) to arithmetic and the [sampling law](../../lib/replica/speculation.md) to stochastic output. Preserve counter and grammar identity on rollback.
3. For each artifact and input path, require independent B300 and MI355X correctness receipts. Price preparation, prefill, decode, verification, retained state, stalled clients and rejected work separately. Report first visible text, completed valid outputs per allocated GPU-hour and tail gaps under the same arrival trace. Keep a correctness failure in the record even when a faster configuration exists.
