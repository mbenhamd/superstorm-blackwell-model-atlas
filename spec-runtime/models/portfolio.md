[Home](../README.md) · [Onboarding](onboarding.md) · [Gemma 4](gemma4/contract.md) · [Qwen hybrid](qwen3_5/contract.md) · [GLM experts](glm5/moe.md)

# Which state must survive the next token?

The [fleet index](fleet/README.md) supersedes generic family assumptions for the 23 specified repositories. Public evidence for the named Medium 3.5 revision is in the [Mistral study](fleet/mistral.md).

Use public checkpoints to test the design. A family name, on-disk size or matching parameter count cannot identify a deployed artifact. Before qualification, freeze the exact revision and hashes of weights, configuration, tokenizer, processor, template and any draft head. The links below to `main` are moving configuration references. The implementation links identify the revisions inspected. Resolve differences against the approved checkpoint before allocating state.

Each model needs a **state inventory per layer**. Record the producer, consumers, logical extent, boundary required for resumption, physical representation per rank and precision. Separate persistent history, recurrent state, incomplete groups, transient selection results and draft branches. Reusing an index selection, sharing a projection and sharing storage are distinct capabilities.

## GLM-5.3-Flash has three different clocks

The [publisher’s card](https://huggingface.co/zai-org/GLM-5.3-Flash) gives 320B total and 18B active parameters. The [text configuration](https://huggingface.co/zai-org/GLM-5.3-Flash/raw/46a050bec13002ad29ee795c16e61cf4fa3c4a9c/config.json) specifies 45 layers, including 34 Kimi Delta Attention (KDA) layers and 11 sparse latent attention layers at zero-based indices 3, 7, …, 43. The first three feed-forward blocks are dense. The remaining 42 route to eight of 288 experts plus one shared expert. A vision tower and one next-token prediction layer have separate costs. A 328 GB loading incident remains unattributed until the shard inventory matches.

| State | Progress rule | Payload illustration at 237,000 valid text positions |
|---|---|---:|
| Latent history | One 512-wide row per position for each of 11 layers, no additional rotary channel in this config | 11 × 512 × 237,000 bytes = **1.2431 GiB** at one byte per element |
| Completed index groups | One 128-wide key per four valid positions per sparse layer | 11 × 128 × 59,250 bytes = **79.56 MiB** at one byte per element |
| Recurrent matrix and short convolution | One latest boundary per KDA layer plus retained versions | **72.78125 MiB** with compact BF16 history and BF16 matrices, **140.78125 MiB** with FP32 matrices |

These are TP1 payload illustrations without scales, alignment, unfinished pools, graph buffers, replication or extra checkpoints. FP8 weights do not specify cache precision. The [reference latent path](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/glm5_next/modeling_glm5_next.py#L1201-L1244) can expand compressed state for computation. Charge expanded scratch separately.

**An index group is a real state transition.** The [reference indexer](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/glm5_next/modeling_glm5_next.py#L1005-L1103) has 32 query heads and one key projection of width 128. It pools keys using learned gate values. Multiplying key bytes by 32 would count query heads as independent stored keys. Retain the partial group's keys and gates or an equivalent sufficient representation. [Selection](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/glm5_next/modeling_glm5_next.py#L944-L999) scores complete groups, expands up to 512 winners to 2,048 positions and includes up to three extra valid tail positions. [vLLM reserves](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/models/glm5next/common/model.py#L129-L135) 2,176 aligned index slots. Those are transient selection slots. All older latent rows remain potential future selections.

**Decisive test.** Fork at 2,051 valid positions after inserting masked padding. Commit position 2,052 on one branch, reject it on the other and retry with a different token. The first branch now has 513 complete groups competing for 512 places. The second must recover the previous three-element tail, KDA boundary and corresponding latent history. Compare selected physical indices, invalid lanes, hidden outputs and logits to fresh recomputation. Repeat with a tool pause and reordering in a packed batch.

The [reference residual block](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/glm5_next/modeling_glm5_next.py#L1304-L1359) has two hyperconnection modules with an input mix and a residual update around each sublayer. Four streams describe the residual representation. A count of four kernel launches per block cannot be inferred. Compare intermediate mixed residuals before testing fusion.

## GLM-5.3 shares selection results across layers

The [full model configuration](https://huggingface.co/zai-org/GLM-5.3/raw/ba32f8c19c8738e2c57c71798c601d477a7bf844/config.json) lists 78 backbone layers and 21 full versus 57 shared indexer entries. The [reference](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/glm_moe_dsa/modeling_glm_moe_dsa.py#L439-L514) updates each layer’s own latent and rotary history. A shared layer consumes the preceding top-k selection. It still needs its own rows. [Indexer keys](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/glm_moe_dsa/modeling_glm_moe_dsa.py#L321-L348) have a separate cache.

| Illustrative one-copy plan | Bytes per valid position | GiB at 237,000 |
|---|---:|---:|
| 78 × (512 latent + 64 rotary), both one byte | 44,928 | 9.9167 |
| Same latent, two-byte rotary | 49,920 | 11.0185 |
| Additional one-byte index keys, 21 × 128 | 2,688 | 0.5933 |

The supplied 9.92 GiB accounts for the first row alone. Add the third row to the chosen plan before charging scales and padding. Use actual index ownership and replica counts per rank. Check that sharing a selection across layers preserves logical token identity if page tables differ. Force a rank-local permutation and test whether downstream consumers translate indices correctly. Keep expert placement and routing tests in the [distributed contract](glm5/moe.md).

## Kimi K3 and K3.1-Pro differ at the indexer

The [K3 configuration](https://huggingface.co/moonshotai/Kimi-K3/raw/main/config.json) and [K3.1-Pro configuration](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/blob/80aff651e9b2d2f5b9f70f92a0a7a77054418e16/config.json) use a 93-layer text stack. Their lists use **one-based** IDs. Full attention runs at 4, 8, …, 92 **and 93**. That gives 24 attention and 69 KDA layers. Generating every fourth layer alone changes the final block. Both specify 896 experts with 16 chosen and two shared experts. K3.1-Pro also lists 24 DSA layers with a 2,048 selection budget and index width 128. Do not copy the GLM four-token pooling policy into this model.

[vLLM’s NVIDIA branch](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/models/kimi_k3/nvidia/model.py#L740-L783) distinguishes DSA and ordinary latent attention. The [AMD path](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/models/kimi_k3/amd/linear.py#L618-L716) illustrates why NoPE alone cannot price storage. A projection can reserve 512 + 64 channels while rotation is disabled. At 237,000 positions and one byte per element, 24 × 512 yields **2.7122 GiB**. A physical width of 576 gives **3.0513 GiB**. One unpooled 128-wide key per position for 24 indexers would add **0.6781 GiB**. Verify actual strides and key ownership on each backend. Neither a blanket 75% saving nor a single-node fit follows from the layer ratio.

## Recurrent checkpoints include short history

For the [vLLM KDA shape](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/mamba/mamba_utils.py#L298-L321) used by [GLM Flash](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/models/glm5next/common/model.py#L1300-L1328) and [Kimi](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/models/kimi_k3/nvidia/model.py#L1590-L1619), assume equal head counts H for Q, K and V, width D = 128, convolution width four, TP1 and zero speculative slots. Each layer stores H × D² recurrent values plus 3 × H × D × 3 history values. Additional speculative depth extends the history in this implementation.

| Case | Matrix only, BF16 | Compact BF16 history | Both, with FP32 matrix |
|---|---:|---:|---:|
| Flash, 34 × 64 heads | 68 MiB | 4.78125 MiB | 140.78125 MiB |
| Kimi, 69 × 96 heads | 207 MiB | 14.55469 MiB | 428.55469 MiB |

[Qwen3.8-27B](https://huggingface.co/Qwen/Qwen3.8-27B/raw/main/config.json) has unequal heads and explicitly specifies FP32 recurrent state. Its [separate calculation](qwen3_5/contract.md) gives 146.8125 MiB including compact BF16 convolution history. A saved pointer permits constant-time rollback only to an existing immutable version. Rejecting halfway through a draft requires a retained intermediate version or replay from an earlier boundary. Budget the copies or replay work before promising rollback latency.

## Additional model probes

| Public evidence | Required design test |
|---|---|
| [DeepSeek V4.1-Flash card](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash) specifies 552B backbone parameters, 8B active at prefill and 16B at decode. The 284B figure belongs to V4-Flash. Its [configuration](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash/raw/314113f8a7dadb388215396ba5fbee2c610a04d6/config.json) declares a 128-position window, source-layer maps and DSpark block size five. | Trace shared encoder-derived rows, index candidates and bounded window replay. Distinguish the published global KV figure from total live state. Derive draft width from the actual runner and checkpoint before reserving verification slots. |
| [Mistral Large 4](https://huggingface.co/mistralai/Mistral-Large-4-1T-A52B) reports roughly 1T total and 52B active. Its [configuration](https://huggingface.co/mistralai/Mistral-Large-4-1T-A52B/blob/6c0166e17ab8a3d504ff1553804abec9fb0993dc/config.json) contains both KV source layers and indexer types. | Validate two independent ownership maps. Retire shared rows only after the last consuming layer. An internal Mistral Medium alias remains unidentified. |
| [GPT-OSS 120B](https://huggingface.co/openai/gpt-oss-120b/raw/main/config.json) specifies 36 layers, 128-position local windows, top four of 128 experts, MXFP4 and 131,072 maximum positions. | Profile actual routed row counts and padded expert shapes. Reject a single 237,000-position context unless a separately approved policy changes it. Report any truncation. |
| [NVIDIA Nemotron 3.5 Super VL](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Super-VL-120B-A12B-NVFP4) describes a Mamba-2 hybrid with a vision encoder and MTP. | Define a Mamba-specific state transition and verify image expansion and draft rejection. The public VL variant cannot identify a private deployment by name alone. |

**Release evidence.** For each approved revision, require a per-rank allocation trace, comparison with a trusted fresh forward at each restoration boundary, and numerical acceptance on both B300 and MI355X. Qualify performance independently. An unknown representation blocks that model and provider combination from making a capacity claim.
