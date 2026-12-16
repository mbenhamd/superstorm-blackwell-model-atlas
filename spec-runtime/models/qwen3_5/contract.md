# A model change without a scheduler fork

The public Qwen3.8-27B checkpoint declares a Qwen3.5-family text type. Treat that fact as a starting hypothesis. The internal artifact, its scope and its tensor transformations require independent verification. This worked change uses the public configuration and pinned Transformers model code. [A09](https://huggingface.co/Qwen/Qwen3.8-27B/raw/main/config.json) [A10](https://github.com/huggingface/transformers/blob/985973318902fa7fa9fe5b7a7ac150e52f4da0d0/src/transformers/models/qwen3_5/modeling_qwen3_5.py#L552-L894)

## Follow the weights into the plan

The full-attention path projects queries and output gates together. For 24 heads of width 256 it produces 12,288 channels, reshaped as 24 groups of 512, then split inside each head. Two contiguous halves of 6,144 are wrong even though both shapes and tensor byte counts pass. The first head consumes channels 0 through 255 for Q and 256 through 511 for its gate. Q for head one begins at 512.

Normalize Q and K before the configured rotary transformation. The example uses a 0.25 partial rotary factor, meaning 64 of 256 dimensions per head. The pinned reference applies sigmoid to the full-attention gate before multiplying the attention output. The public configuration also includes `output_gate_type` set to `swish`. Do not apply that field indiscriminately to this operation. Resolve any difference against the approved executable model revision before accepting the importer. Test per-head sentinel channels, nonzero positions and the transition between full and linear layers. A fused projection must reproduce all three.

Linear-attention layers produce convolution channels of 2 × 16 × 128 + 48 × 128 = 10,240. The gated delta operation also consumes per-head update and decay information. The reference explicitly promotes the exponential calculation. For the 48 linear layers only, a compact three-position BF16 history and FP32 recurrence cost 48 × (3 × 10,240 × 2 + 48 × 128 × 128 × 4) = **146.8125 MiB**. This assumes no speculative or buffered records. [A09](https://huggingface.co/Qwen/Qwen3.8-27B/raw/main/config.json) [A10](https://github.com/huggingface/transformers/blob/985973318902fa7fa9fe5b7a7ac150e52f4da0d0/src/transformers/models/qwen3_5/modeling_qwen3_5.py#L552-L894) [A11](https://github.com/vllm-project/vllm/blob/main/vllm/model_executor/layers/mamba/mamba_utils.py)

The pinned Transformers cache normally retains four convolution positions for kernel width four and can retain more for rollback. At the same dtypes, the extra position adds 48 × 10,240 × 2 = 983,040 bytes, bringing this subtotal to **147.75 MiB**. Neither figure includes full-attention KV, alignment, staging or extra live branches. Require a layout-specific estimate before sharding. [A29](https://github.com/huggingface/transformers/blob/985973318902fa7fa9fe5b7a7ac150e52f4da0d0/src/transformers/cache_utils.py#L1433-L1507)

See the capacity calculation for what happens when seven long histories resume together.

## Change ownership

The family importer maps weights and declares head grouping. The operation schema owns the named transform and state semantics. A target provider may lower them into fused regions. The state manager receives versioned state groups with explicit restart boundaries. The scheduling policy sees estimated cost and feasibility. It has no case label for Qwen.

**Blocking test.** Compare full and chunked evaluation at every layer around a split, with and without rollback, on both vendors. If the recipe requires a missing operation, report that gap before allocating weights. A missing operation is a different onboarding category from a new checkpoint using known operations.

## When recurrent snapshots cost more than KV

Consider the [public Qwen3.8-27B text configuration](https://huggingface.co/Qwen/Qwen3.8-27B/raw/main/config.json) as a design probe for the supplied long coding workload. This example assumes TP1, full BF16 K and V, compact convolution history, FP32 recurrence and no sharing, speculation or compression. It is a sensitivity calculation. Verify the approved revision, actual history distribution and context allowance before using it.

### Compute the marginal cost

Sixteen full-attention layers × two tensors × four KV heads × width 256 × two bytes = **64 KiB per position**. A 16-position physical block across all those layers therefore costs 1 MiB. One complete compact linear-state snapshot consumes **146.8125 MiB**, as much payload as **2,349 positions** of full-attention KV. A uniform interval shorter than 2,349 positions can put more bytes into snapshots than full KV even before considering their copying cost.

Take positions T and a checkpoint interval S. Retain the multiples of S up to T, plus a final state at T if needed. The initial empty state costs nothing. Freeze a terminal snapshot only once. Count ceil(T / 16) MiB of KV plus ceil(T / S) × 146.8125 MiB of linear state. The terminal state may require its own boundary mechanism when T is not block-aligned. If only complete aligned blocks are reusable, keep that terminal state private.

| Positions | Interval | Snapshots | KV GiB | Snapshot GiB | Total GiB | Histories within an illustrative 160 GiB pool |
| --- | --- | --- | --- | --- | --- | --- |
| 131,072 | 1,024 | 128 | 8.00 | 18.35 | 26.35 | 6 |
| 131,072 | 4,096 | 32 | 8.00 | 4.59 | 12.59 | 12 |
| 131,072 | 16,384 | 8 | 8.00 | 1.15 | 9.15 | 17 |
| 237,000 | 1,024 | 232 | 14.47 | 33.26 | 47.73 | 3 |
| 237,000 | 4,096 | 58 | 14.47 | 8.32 | 22.78 | 7 |
| 237,000 | 16,384 | 15 | 14.47 | 2.15 | 16.62 | 9 |

Totals use unrounded bytes. The last column is a storage ceiling for resting, independent histories in a hypothetical residual pool. It is **not a concurrency prediction**. The account gives approximately 237,000 as a worst case. This table deliberately models it as one resident history to stress the design. If it is cumulative work across turns, replace T with the measured peak context.

### Where the attractive estimate breaks

At 237,000 positions and interval 4,096, seven histories leave about 0.53 GiB free in that pool. Seven independent additional full snapshots would require about 1.00 GiB. If all seven resume simultaneously and each needs its own private copy, even this one transient term exceeds headroom. New KV, logits, attention partials and collective scratch can make the shortfall larger.

Before allocating the pool, subtract actual resident weights, runtime and allocator reservations, graph bindings, peak scratch, staging and fault reserve per rank without double charging suballocations. TP can shard some dimensions and replicate others. Price actual physical heads and state per rank. A 275,040 MiB observation on one device cannot set the policy for another.

### What to measure next

Cross the three intervals with branch-boundary and terminal-only controls. Keep the same total byte budget. Replay returning tasks, no-return calls, shared ancestors, changed histories and synchronized tool completions. Compare replay distance, exposed restore time, bytes copied, admission refusal, oldest cold wait and complete sessions. A larger interval saves memory while increasing replay on interior edits. If most returns hit the terminal snapshot, adding uniform checkpoints may buy very little.
