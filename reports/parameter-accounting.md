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
| `family_parameter_source_ids` | Source of the family claim or evidence limit | Resolve the IDs in the [registry](../evidence/sources.json). The [artifact lock](../evidence/upstreams.lock.json) records the inspected pins and observed Hub heads under `parameter_review_2026_12_21`. |

On December 21, 20 of the 25 records have a family size and 15 have a single reported active count. Each of the 25 includes an accounting note. The other five family totals are open for different reasons. GLM 5.3 has competing counting conventions, the LightSeek Inkling export lacks an applicable pair, and the three DeepSeek V4.1 Flash releases require separate component or revision evidence.

## When two numbers differ

| Release | Family evidence | What the artifact adds |
|---|---|---|
| [GLM 5.3 Flash](../companies/z-ai/glm-5.3-flash/README.md) | 320B total, 18B active | Hub metadata sums to 321.323B elements and includes MTP. The headline is rounded. |
| [Qwen3.8 Flash Next](../companies/alibaba-qwen/qwen3.8-flash-next/README.md) | 125B main, 6B active | 51B of n-gram embeddings and 4B of MTP give a rounded 180B sum. |
| [Qwen4 35B A3B](../companies/alibaba-qwen/qwen4-35b-a3b/README.md) | 35B main, 3B active | The publisher lists another 20B for n-gram embeddings and 2B for MTP. The existing 56.82B value follows the export census. |
| [DeepSeek Flash September](../companies/deepseek/deepseek-v4.1-flash-0909/README.md) | 552B backbone, 196B conditional memory | 8B active at prefill and 16B at decode. No single per-token value is implied. |
| [DeepSeek Flash 1017](../companies/deepseek/deepseek-v4.1-flash-1017/README.md) | No such pair on the publisher card | The logical census covers 763,205,315,794 elements including the draft and vision tower. The 1214 record retains its own evidence boundary. |
| [Mistral Small 4](../companies/mistral-ai/mistral-small-4/README.md) | 119B, 6.5B active | The native serialization contains approximately 119.4B elements. The legacy lookup name `mistral-small-2603` must not create another model identity. |

## Reading the older comparison fields

The two legacy columns do not share a single counting rule. The console keeps them for continuity and exposes the family evidence separately. Avoid ranking models on the ratio of these mixed fields.

- **Dense paths.** Qwen3.8 27B, Mistral Medium 3.5 and Gemma 4 31B use the dense size as a shorthand for `active_b`. Glimmer leaves it empty. All four keep `family_active_b` empty. The [Gemma table](../companies/google/gemma-4-31b-it/README.md) gives 30.7B text parameters and approximately 550M vision parameters separately.
- **Routed and repeated work.** [Mistral Large 4](../companies/mistral-ai/mistral-large-4/README.md) has a card headline of roughly 1T and 52B active. The original comparison uses 1.05T and 49B. The derived 49.82B text path and 52.34B with embedding and head use explicit counting conventions. [Inkling 2 Mini](../companies/thinking-machines/inkling-2-mini/README.md) reports 3.4B active, rising to about 5.4B effective work over three passes through shared layers.
- **Drafts and shared weights.** The BF16 censuses for [Super](../companies/nvidia/nemotron-3-super-120b-a12b/precision.md) and [Ultra](../companies/nvidia/nemotron-3-ultra-550b-a55b/precision.md) include 2.94B and 11.22B bundled MTP elements respectively. Super’s separate MTPv2 export is another artifact. For Qwen4, the advertised MTP size includes shared embeddings and the output head. Treat Flash Next’s 180B sum as rounded component labels until shared storage has been reconciled independently.
- **Family versus revision.** The 284B and 13B figures for [V4 Flash](../companies/deepseek/deepseek-v4-flash-0731/README.md) refer to the original family announcement. The 0731 logical census includes 19.85B bundled DSpark draft elements. Its revision-specific active count remains unknown.

## Import and comparison checks

1. Pin a full public Git revision and verify the source files against it. Preserve all original model fields, including variant-specific source IDs. A later Hub head may have changed only its README, or it may represent new weights.
2. Resolve a lookup alias to one canonical model. Preserve the original measured slug and the exact weight revision. If two rows share a Hub repository, compare their revisions and exports before any consolidation.
3. Keep all 106 B300 and 50 MI355X configuration references separate from measurement tables. Older references without a hardware field belong to the B300 assessment. Each reference keeps its engine arguments, environment and image provenance. A blocked candidate cannot enter a performance ranking.
4. Use the [measured archive](mi355x-checkpoints.md#reading-the-results-on-another-computer) for experiments. A recipe digest, deployed image, runtime settings, workload and concurrency are needed to reproduce a result. A family name alone cannot identify its serving configuration.
