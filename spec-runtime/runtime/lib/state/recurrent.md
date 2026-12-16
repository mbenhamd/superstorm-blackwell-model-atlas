# Live recurrence and resting snapshots

A hybrid decoder faces two different costs. During generation it moves a large state matrix each step. Between turns it pays to retain copies at potential restart positions. Reducing either cost can leave the other unchanged.

## A traffic bound for the live state

Let a layer's recurrent matrix occupy M bytes. Over L decode steps a conventional read-modify-write path transfers approximately 2LM matrix bytes. ReplaySSM represents the state by a checkpoint plus recent input records. It reads the checkpoint each step and folds records back once per window. For L = 16 the matrix term falls from 32M to 17M bytes, a 46.9% reduction before record traffic, extra arithmetic and cache effects. [S04](https://developer.nvidia.com/blog/replayssm-rethinking-state-storage-for-faster-hybrid-model-decoding/)

NVIDIA reports no speedup at batch one. At batch 256 across four models on H100 or B300 the kernel speedup was 1.46 to 1.80 times, versus 1.20 to 1.47 for the decode step. The experiment used FP32 state and one GPU per model. Compare synchronized flushes against staggered windows because average savings can coexist with periodic stream stalls. [S04](https://developer.nvidia.com/blog/replayssm-rethinking-state-storage-for-faster-hybrid-model-decoding/)

## How much error crosses a turn?

For the same sequence of update matrices A, a one-time checkpoint error E evolves as E multiplied by the subsequent matrices. Repeated rounding adds a new transformed error at every step. Even if each update is nonexpansive, repeated restores or changed upstream activations prevent inferring end-to-end equivalence from this bound. [S05](https://arxiv.cnoctave.top/pdf/2612.07603)

StateTier keeps FP32 running state and compresses resting copies to INT8. In its Qwen3.5-27B offline experiment on RTX PRO 6000, agent throughput was 898 versus 796 tokens/s for vLLM 0.33. On math without reuse it was 1,213 versus 1,230. The offline cases used 48 contexts with eight continuations each and 512 independent math questions. The paper tested Qwen3.8-27B for accuracy only. [S05](https://arxiv.cnoctave.top/pdf/2612.07603)

**Contract.** Track base position, committed record count, tentative count and representation separately. A published checkpoint must own every required record or materialize its state first. Never flush tentative records into a shared base. Gate lossy snapshots as a distinct numerical mode tested across repeated restores, tool calls and branching.

## Checkpoint spacing, branch rewrites and logarithmic thinning

Recurrent state size is roughly constant per checkpoint for a fixed architecture and precision, whereas full-attention KV grows with sequence length. In [Premix §2.1](../../../research/frontier/premix.md) for Qwen3.8-27B, one recurrent checkpoint occupied roughly the KV footprint of 2,350 tokens; saving a snapshot every 512 tokens would therefore consume roughly 4.59× the KV bytes of the same span before sharing, rounding or eviction.

**Why a single latest checkpoint fails under edits.** Consider a 60,000-token prompt whose first 56,000 tokens match full-attention KV, with a surviving recurrent checkpoint at 40,000 and another at 56,000. If an agent rewrites its tool call at token 41,000, the 56,000 checkpoint lies on the wrong branch and cannot be rewound; the 40,000 checkpoint saves almost the entire prefix (replaying 1,000 positions plus the new suffix instead of starting cold). Conversely, if the next turn appends after 56,000, the 40,000 checkpoint provides zero immediate savings yet still carries **fallback value**. Both facts hold simultaneously for the same physical cache.

**Capture versus retention are separate problems.** No eviction algorithm can preserve a checkpoint that the forward pass never captured or exported. Separate kernel export support (which boundaries can be emitted during prefill, decode or chunk yields) from victim selection (which captured boundaries remain in HBM or host DRAM; see [offload](offload.md)).

**Logarithmic thinning rule.** Along an unbranched path with latest position `T`, an older candidate checkpoint at `p` and its immediately preceding retained checkpoint at `q`, the low-complexity spacing rule in [Premix §7](https://arxiv.org/html/2612.17776v1#S7) retains `p` in the fast tier when:

```text
p - q >= (T - p) / 2    (with exceptions preserving recognized fork points)
```

This concentrates snapshots near the active tip while bounding unbranched checkpoint count logarithmically in `T`. Check boundary behavior, fork exceptions and the 41,000-token rewrite fallback in [check_hybrid_restore.py](../../../tests/check_hybrid_restore.py). For models that mix recurrent layers with sliding-window attention (SWA), apply each backend's exact trailing-window boundary and page-alignment rules (for example, width `W` retaining `W - 1` preceding positions when the current token is counted; see [repair](repair.md)).
