# How to compare model sizes

[Catalog](../catalog/models.json) · [Serving configurations](configuration-reference.md) · [MI355X revisions](mi355x-checkpoints.md)

A parameter count answers a specific question. For model selection use the family headline with its stated scope. For weight placement use the exact export, tensor storage and per-rank allocation. For a throughput comparison use measurements from the same workload and hardware. A count of active parameters cannot determine sustained throughput.

## Field definitions

| Catalog field | Meaning | Interpretation |
|---|---|---|
| `family_total_b` | Rounded family or main-model count in decimal billions | Read `family_parameter_scope` before comparing. Some cards separate memory tables, drafts and vision. |
| `family_active_b` | Separately stated active parameters per token in billions | Dense size alone is insufficient. Leave the field empty when work differs between prefill and decode. |
| `total_b` and `active_b` | Existing model-specific values | Read `parameter_count_note`. Values can describe a checkpoint, a literature estimate or a rounded size. |
| `parameter_accounting` | Optional breakdown for a stated release | Fields ending in `_b` use billions. Logical element counts are whole numbers. Packed byte counts and scale tensors need separate treatment. |
| `family_parameter_source_ids` | Source of the family claim or evidence limit | Resolve the IDs in the [registry](../evidence/sources.json). The [artifact lock](../evidence/upstreams.lock.json) records the inspected pins and observed Hub heads under `parameter_review_2026_12_21` and `glm_december_23`. |

The 26 model records have 22 family sizes and 16 single active counts. GLM 5.3 and GLM-5.4 have conflicting active counts. The three DeepSeek V4.1 Flash releases require separate component or revision evidence. The five dense targets without a separate active claim retain a null family active field.

## When two numbers differ

| Release | Family evidence | What the artifact adds |
|---|---|---|
| [GLM-5.4](../companies/z-ai/glm-5.4/README.md) | 744.033B target including vision. Active claims differ. | NextN adds 9.953B for 753.986B total. The middle 28 layers execute twice with one set of weights. |
| [GLM 5.3 Flash](../companies/z-ai/glm-5.3-flash/README.md) | 320B total, 18B active | Hub metadata sums to 321.323B elements and includes MTP. The headline is rounded. |
| [Qwen3.8 Flash Next](../companies/alibaba-qwen/qwen3.8-flash-next/README.md) | 125B main, 6B active | 51B of n-gram embeddings and 4B of MTP give a rounded 180B sum. |
| [Qwen4 35B A3B](../companies/alibaba-qwen/qwen4-35b-a3b/README.md) | 35B main, 3B active | The publisher lists another 20B for n-gram embeddings and 2B for MTP. The existing 56.82B value follows the export census. |
| [DeepSeek Flash September](../companies/deepseek/deepseek-v4.1-flash-0909/README.md) | 552B backbone, 196B conditional memory | 8B active at prefill and 16B at decode. No single per-token value is implied. |
| [DeepSeek Flash 1017](../companies/deepseek/deepseek-v4.1-flash-1017/README.md) | No such pair on the publisher card | The logical census covers 763,205,315,794 elements including the draft and vision tower. A separate census of 1214 yields the same component sizes. |
| [Mistral Small 4](../companies/mistral-ai/mistral-small-4/README.md) | 119B, 6.5B active | The native serialization contains approximately 119.4B elements. The legacy lookup name `mistral-small-2603` must not create another model identity. |

## Reading the older comparison fields

The two legacy columns do not share a single counting rule. The console keeps them for continuity and exposes the family evidence separately. Avoid ranking models on the ratio of these mixed fields.

- **Dense paths.** Qwen3.8 27B, Mistral Medium 3.5 and Gemma 4 31B use the dense size as a shorthand for `active_b`. Glimmer leaves it empty. All four keep `family_active_b` empty. The [Gemma table](../companies/google/gemma-4-31b-it/README.md) gives 30.7B text parameters and approximately 550M vision parameters separately.
- **Routed and repeated work.** [Mistral Large 4](../companies/mistral-ai/mistral-large-4/README.md) has a card headline of roughly 1T and 52B active. The original comparison uses 1.05T and 49B. The derived 49.82B text path and 52.34B with embedding and head use explicit counting conventions. [Inkling 2 Mini](../companies/thinking-machines/inkling-2-mini/README.md) reports 3.4B active, rising to about 5.4B effective work over three passes through shared layers.
- **Drafts and shared weights.** The BF16 censuses for [Super](../companies/nvidia/nemotron-3-super-120b-a12b/precision.md) and [Ultra](../companies/nvidia/nemotron-3-ultra-550b-a55b/precision.md) include 2.94B and 11.22B bundled MTP elements respectively. Super’s separate MTPv2 export is another artifact. For Qwen4, the advertised MTP size includes shared embeddings and the output head. Treat Flash Next’s 180B sum as rounded component labels until shared storage has been reconciled independently.
- **Family versus revision.** The 284B and 13B figures for [V4 Flash](../companies/deepseek/deepseek-v4-flash-0731/README.md) refer to the original family announcement. The 0731 logical census includes 19.85B bundled DSpark draft elements. Its revision-specific active count remains unknown.

## Active parameters and attention geometry

Geometry covers text targets. Active counts retain their cited family, phase or calculation scope. H is the residual width. Q/KV × d lists query heads, KV heads and the configured head dimension. Each model links to its dossier and each geometry entry links to its own pinned configuration. Active counts are in decimal billions. A tilde marks a computed path. The catalog links the family evidence separately in `family_parameter_source_ids`.

| Release | Active B | H | Attention geometry | Structure and other head widths |
|---|---:|---:|---|---|
| [Kimi K3](../companies/moonshot-ai/kimi-k3/README.md) | 104 | 7168 | [96 Q, QK 128 + 64, V128, rank 512](https://huggingface.co/moonshotai/Kimi-K3/raw/f831ab66814297da540d832a5235f8e904f29d06/config.json) | 69 KDA × 96 heads of width 128, 24 MLA layers |
| [Kimi K3.1 Pro](../companies/moonshot-ai/kimi-k3.1-pro/README.md) | 104 | 7168 | [96 Q, QK 128 + 64, V128, rank 512](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/raw/d9e99b0792a5e93b78ea9bea62a68167e36ddd9e/config.json) | 69 KDA × 96 heads of width 128, 24 sparse MLA layers, indexer 32 × 128 |
| [GLM-5.4](../companies/z-ai/glm-5.4/README.md) | [32 vs ~42 physical / ~56 equivalent](../companies/z-ai/glm-5.4/README.md#why-the-active-count-stays-open) | 6144 | [64 Q, QK 192 + 64, V256, rank 512](https://huggingface.co/zai-org/GLM-5.4/blob/cd20088dd857fdd2f08cf7a040e7d82a1133e32c/config.json) | 78 physical layers, 106 target slots, indexer 32 × 128 |
| [GLM 5.3](../companies/z-ai/glm-5.3/README.md) | 39 or 40 | 6144 | [64 Q, QK 192 + 64, V256, rank 512](https://huggingface.co/zai-org/GLM-5.3/raw/ba32f8c19c8738e2c57c71798c601d477a7bf844/config.json) | 78 sparse MLA layers, indexer 32 × 128 |
| [GLM 5.3 Flash](../companies/z-ai/glm-5.3-flash/README.md) | 18 | 4096 | [64 Q, QK 256 + 0, V256, rank 512](https://huggingface.co/zai-org/GLM-5.3-Flash/raw/46a050bec13002ad29ee795c16e61cf4fa3c4a9c/config.json) | 34 KDA layers with 64 × 128, 11 sparse MLA layers, indexer 32 × 128 |
| [DeepSeek V4 Flash 0731](../companies/deepseek/deepseek-v4-flash-0731/README.md) | 13 (family) | 4096 | [64/1 × 512](https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash-0731/raw/7872f01b1d1fe23eabc4c98b48bffcef5a386062/config.json) | 43 target layers, indexer 64 × 128 |
| [DeepSeek V4.1 Flash 1017](../companies/deepseek/deepseek-v4.1-flash-1017/README.md) | ~15.8 decode, ~16.1 with Engram projections | 5120 | [64/1 × 512](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1017/raw/1bae0e1088993b9b82de08f59de5be5a34e42170/config.json) | 40 target layers, indexer 32 × 128 |
| [Qwen 3.8 27B](../companies/alibaba-qwen/qwen3.8-27b/README.md) | dense, unreported | 5120 | [24/4 × 256](https://huggingface.co/Qwen/Qwen3.8-27B/raw/1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0/config.json) | 48 linear and 16 full, linear K16 × 128 and V48 × 128 |
| [Qwen 3.8 Flash Next](../companies/alibaba-qwen/qwen3.8-flash-next/README.md) | 6 | 2560 | [24/2 × 256](https://huggingface.co/Qwen/Qwen3.8-Flash-Next/raw/de4b8e4d43b917e7706784d8bb445c9af86a3540/config.json) | 36 linear and 12 indexed full, linear K16 × 128 and V48 × 128, indexer 4 × 128 |
| [Gemma 4 31B IT](../companies/google/gemma-4-31b-it/README.md) | dense, unreported | 5376 | [local 32/16 × 256, global 32/4 × 512](https://huggingface.co/google/gemma-4-31B-it/raw/842da3794eaa0b77d5f08bae87a17459d91ff475/config.json) | 50 local and 10 global, local window 1,024 |
| [Mistral Medium 3.5](../companies/mistral-ai/mistral-medium-3.5/README.md) | dense, unreported | 12288 | [96/8 × 128](https://huggingface.co/mistralai/Mistral-Medium-3.5-128B/raw/22b2b868a15677cfa6061277ed2f653d1349a9ab/config.json) | 88 layers |
| [Mistral Large 4](../companies/mistral-ai/mistral-large-4/README.md) | 52 | 6144 | [64 Q, QK 64 + 64, V128, rank 512](https://huggingface.co/mistralai/Mistral-Large-4-1T-A52B/raw/af26e7869af601441d5cdf75a1272469ddc3d059/config.json) | 72 indexed MLA layers, indexer 32 × 128 |
| [Muse Glimmer 30B](../companies/meta/muse-glimmer-30b/README.md) | dense, unreported | 6656 | [32/2 × 128](https://huggingface.co/meta-models/Muse-Glimmer-30B/raw/cec94fcfd6512f2cfe708138c32533b346ea4f69/config.json) | 39 local and 13 global, window 2,048 |
| [Inkling 2 Mini](../companies/thinking-machines/inkling-2-mini/README.md) | 3.4 (5.4 effective) | 2304 | [24/8 × 128](https://huggingface.co/thinkingmachines/Inkling-2-Mini/raw/fcd43a4241eb71e9f56f5f4d4bb125438cc613d9/config.json) | 24 physical layers, 48 visits, local window 1,024 |
| [Qwen4 35B A3B](../companies/alibaba-qwen/qwen4-35b-a3b/README.md) | 3 | 2048 | [16/2 × 256](https://huggingface.co/Qwen/Qwen4-35B-A3B/raw/c93e56b88723044caa5fb44d752795e41f7a0cc8/config.json) | 30 linear and 10 indexed full, linear K16 × 128 and V32 × 128, indexer 4 × 128 |
| [Mistral Small 4](../companies/mistral-ai/mistral-small-4/README.md) | 6.5 | 4096 | [32 Q, QK 64 + 64, V128, rank 256](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/config.json) | 36 MLA layers, query rank 1,024 |
| [gpt-oss-120b](../companies/openai/gpt-oss-120b/README.md) | 5.1 | 2880 | [64/8 × 64](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/config.json) | 18 local and 18 full, local window 128 |
| [Nemotron 3 Super 120B A12B](../companies/nvidia/nemotron-3-super-120b-a12b/README.md) | 12 | 4096 | [32/2 × 128](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16/raw/2dc98e2afe4face0e4ce40972a915c45368bd34a/config.json) | 40 Mamba and 40 MoE sublayers, 8 attention, Mamba 128 × 64 |
| [Nemotron 3 Ultra 550B A55B](../companies/nvidia/nemotron-3-ultra-550b-a55b/README.md) | 55 | 8192 | [64/2 × 128](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16/raw/77df655d5e9f8362164ed14dd8b48f8bce657498/config.json) | 48 Mamba and 48 MoE sublayers, 12 attention, Mamba 256 × 64 |
| [Muse Glimmer 1.5 30B](../companies/meta/muse-glimmer-1.5-30b/README.md) | dense, unreported | 6656 | [32/2 × 128](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B/raw/4bc2b4050e6e7ea0d989131dbe55d7eb5b1a72aa/config.json) | 39 local and 13 global, window 2,048 |
| [NemoChonk Nano 95B A7B Preview](../companies/mistral-ai/nemochonk-nano-95b-a7b-preview/README.md) | 6.7 | 3072 | [16/1 × 256](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview/raw/9cd610c3f4de49ebdaed5ca745acee74757713d6/params.json) | 32 GDP and 8 sparse mixers, GDP QK24 × 128 and V24 × 64, indexer 4 × 128 |
| [NemoChonk Flash 422B A24B Preview](../companies/mistral-ai/nemochonk-flash-422b-a24b-preview/README.md) | 24.1 | 5632 | [32/1 × 256](https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview/raw/bc99044e7a0f40f04f349437a65aa4d4677124fc/params.json) | 40 GDP and 12 sparse mixers, GDP QK40 × 128 and V40 × 64, indexer 8 × 128 |
| [Ergo](../companies/amazon/ergo/README.md) | 55 | 8192 | [64/8 × 128](https://huggingface.co/Amazon-FMR/Ergo/raw/6c3135eb42c8ef2ae46eb693e1a503f57432ff26/config.json) | 64 layers, global every fourth layer, local window 512 |
| [Inkling · LightSeek MXFP4](../companies/thinking-machines/inkling/README.md) | 41 (base card) | 6144 | [local 64/16 × 128, global 64/8 × 128](https://huggingface.co/lightseekorg/Inkling-MXFP4/raw/bc3fdef230dd1432e8ae769159c16d893d3020ed/config.json) | 55 local and 11 global, window 512 |
| [DeepSeek V4.1 Flash 1214](../companies/deepseek/deepseek-v4.1-flash-1214/README.md) | ~15.8 decode, ~16.1 with Engram projections | 5120 | [64/1 × 512](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214/raw/8108c1f477ea07125394e8be834696f6f9b13cfe/config.json) | 40 target layers, indexer 32 × 128 |
| [DeepSeek V4.1 Flash · September](../companies/deepseek/deepseek-v4.1-flash-0909/README.md) | 8 prefill, 16 decode | 5120 | [64/1 × 512](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash/raw/314113f8a7dadb388215396ba5fbee2c610a04d6/config.json) | 40 target layers, indexer 32 × 128 |

### How to read the dimensions

- Read QK as the configured non-rotary and rotary components in MLA. V is the value width and rank is the KV latent width. GLM 5.3 declares a raw `head_dim` of 192 and Flash declares zero. Both have 256 QK components and a V width of 256. GLM-5.4 omits the generic field and specifies QK and V widths of 256 directly. Kimi exposes `mla_use_nope` and the Transformers configuration for Mistral Large has a layer-specific `no_rope_layers` schedule. Nine of its 72 layers point to layer 35 for KV through `kv_source_layers`. Configuration components alone cannot establish the live cache layout.
- The [Mistral Large native configuration](https://huggingface.co/mistralai/Mistral-Large-4-1T-A52B/raw/6c0166e17ab8a3d504ff1553804abec9fb0993dc/params.json) at `6c0166e1` reports a `head_dim` of 128. The Transformers configuration in the table uses a different revision, `af26e786`, and reports 64. Both specify 64 + 64 QK and V128. For Small 4 the latent width of 256 plus 64 rotary components explains a 320-wide cache representation. A projection width cannot be inferred by dividing H by the head count.
- The [1017 implementation](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1017/blob/1bae0e1088993b9b82de08f59de5be5a34e42170/inference/model.py) and [1214 implementation](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214/raw/8108c1f477ea07125394e8be834696f6f9b13cfe/inference/model.py) subtract the rotary width from the total head width. For these pins, 512 includes 64 rotary dimensions. The shared KV path, indexer and per-layer compression ratios affect cache size. The catalog summarizes the target schedule separately from trailing entries. In hybrid models the widths of recurrent, linear and indexing heads describe separate operations.
- Nemotron Ultra lists 108 entries in `layers_block_type`. NemoChonk Nano and Flash list 72 and 92 sublayers respectively. Counting GDP and sparse attention gives 40 and 52 sequence mixers. MoE and dense feed-forward entries account for the difference.
- Inkling 2 Mini reuses layers 6 through 17 on three passes. This gives 48 visits across 24 physical layers, including 40 local and eight global visits. The [publisher](https://huggingface.co/thinkingmachines/Inkling-2-Mini/raw/fcd43a4241eb71e9f56f5f4d4bb125438cc613d9/README.md) estimates 5.4B effective active parameters including repeated computation. Its 3.4B headline counts the active weights once. Full Inkling has a different architecture.

### Text decode estimates for the October and December revisions

The [1017 census](../companies/deepseek/deepseek-v4.1-flash-1017/architecture.md) and [1214 census](../companies/deepseek/deepseek-v4.1-flash-1214/README.md) independently yield the following estimate. Select six of 384 routed experts, add other backbone tensors and include the full output head.

```text
543,581,798,400 × 6 / 384 + 6,660,554,864 + 661,913,600 = 15,815,934,064
15,815,934,064 + 314,654,720 Engram non-table elements = 16,130,588,784
```

This estimate excludes lookups into the input and Engram tables, draft weights and vision. Counting all remaining tensors is a structural approximation. Conditional execution, replay and sparse access change actual work. The September publisher's phase-specific counts stay with September. No prefill value is inferred for the other revisions.

### GLM 5.3 reporting conventions

GLM 5.3 uses competing conventions. The [vLLM recipe](https://raw.githubusercontent.com/vllm-project/recipes/d5fc1f55cee70f4e1944f2dd4f7569cb8276ad94/models/zai-org/GLM-5.3.yaml) states 39B active. The [NVIDIA export card](https://huggingface.co/nvidia/GLM-5.3-NVFP4/raw/e3b8f9f2fad29727dfa95e766c5cac18ea1414bf/README.md) states 40B. Both appear in `parameter_accounting.active_reports` and the single family value stays unset.

## Import and comparison checks

1. Pin a full public Git revision and verify the source files against it. Preserve all original model fields, including variant-specific source IDs. A later Hub head may have changed only its README, or it may represent new weights.
2. Resolve a lookup alias to one canonical model. Preserve the original measured slug and the exact weight revision. If two rows share a Hub repository, compare their revisions and exports before any consolidation.
3. Keep all 106 B300 and 72 MI355X configuration references separate from measurement tables. Older references without a hardware field belong to the B300 assessment. Each reference keeps its engine arguments, environment and image provenance. A blocked candidate cannot enter a performance ranking.
4. Use the [measured archive](mi355x-checkpoints.md#reading-the-results-on-another-computer) for experiments. A recipe digest, deployed image, runtime settings, workload and concurrency are needed to reproduce a result. A family name alone cannot identify its serving configuration.
