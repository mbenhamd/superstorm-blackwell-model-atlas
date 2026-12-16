[Fleet](README.md) · [Checkpoints](checkpoints.csv) · [Configuration checker](../../tests/check_configs.py) · [Import design](../../architecture/model-compiler.md)

# What the 23 configurations actually say

The [checkpoint table](task-audit.md) records the source revisions. The [checkpoint manifest](checkpoints.csv) holds raw hashes and three independent comparison fingerprints per row. The [weight inventory](weight-inventory.csv) records export-level evidence. A configuration comparison can suggest a reader, never authorize a device path.

## A wrong design that passes a count check

Using the first member of `architectures` as a mandatory dispatch key accepts 22 rows and finds ten nonempty wrapper strings. Counting the absent wrapper as another class gives 11 buckets. The text projection also gives 11 groups. The assignments disagree.

| Question across 253 unordered pairs | Pairs that agree | Where that test breaks |
| --- | ---: | --- |
| Both first wrapper strings present and equal | 20 | Rows 16 and 17 collide. Rows 18 and 19 fail to meet. |
| Entire parsed configuration equal | 5 | 01–03 pairwise, 05/06 and 09/10. Cannot detect renderer, processor, weight or tokenizer changes outside the file. |
| Text projection equal | 20 | Good candidates for sharing a graph builder. May have different quantization, frontend constants, bindings or algorithms. |
| Quantization subtree equal | 6 | Includes 16/17. An identical rule set can resolve against completely different module trees. |

Rows 16 and 17 even declare the same static FP8 object and exclusions. Yet their nested model types are `mistral4` and `ministral3`. Replacing both with one family-wide attention plan would use the wrong state and feed-forward path. Rows 18 and 19 present the reverse problem. Their text and vision objects match even though the latter lacks `architectures`. Require a reviewed structural signature and inventory checks for 19. A permissive default class would hide errors.

## Shape and encoding fields

Depth excludes separately declared prediction heads. Width means `hidden_size`. Context is the declared limit, before the effective provider cap, modal expansion, the output reserve and policy. Heads are the literal attention / KV head fields. They can describe only one layer class, and latent-attention head counts cannot price a cache. Experts show the declared routed choice on a routed layer. Special phases and shared branches are outside that column. The final two counts are named exclusion entries and per-layer overrides in the serialized configuration, including patterns, **before** expansion to tensors.

Read the fields from [checkpoints.csv](checkpoints.csv). The export retains a blank for both absent and null scalar fields. Use the actual parsed field presence for dispatch. On 20–21 the expert count is explicitly null. On 12–14 and 17 it is absent. On 19 the root wrapper is absent. On 23 the nested text type is absent. These are different adapter branches.

## Reproduce the configuration audit

```sh
python3 tests/check_configs.py
python3 tests/check_configs.py --online
python3 tests/check_configs.py --online --compare 16 17
```

The offline check recomputes 253 pair comparisons from the recorded fields. Online it reads only the pinned public configuration JSON at the observed tree and file-change revisions, compares their bytes, checks raw SHA-256, rejects duplicate keys, recomputes projections and verifies the exported fields. To use an existing local mirror pass `--configs DIR` with each file at `DIR/1/config.json` through `DIR/23/config.json`. Use `--compare A B` with either source for immediate changed keys.

- Full preserves the entire parsed object. Text selects `text_config` or the root and removes only its immediate `quantization_config`. Quant uses the root object at that key, nested inside `text_config` on 22. These yield 19 full, 11 text and 18 quant objects. Preserve arrays in order. For these frozen inputs the checker converts exactly integral float values within the safe integer range to integers and hashes sorted, compact, ASCII JSON. Use raw SHA-256 for byte identity.
- Shape fields prefer `max_position_embeddings`, `n_routed_experts` and `num_experts_per_tok` over the documented fallbacks `model_max_length`, `num_experts` and `num_experts_per_token`. Absence of an explicit placement or a dtype remains a separate binding question.
- On 14 the [prior file](https://huggingface.co/amd/Qwen3.8-27B-Quark-AWQ-MXFP4/raw/5233554c5fa56afda40150556b95573c2d7d29c0/config.json) and [selected file](https://huggingface.co/amd/Qwen3.8-27B-Quark-AWQ-MXFP4/raw/93245f7c00f1a8964b66a97c6e02e2fd09080be4/config.json) both list 127 exclusions. Fifteen MTP paths changed from parameters ending in `.weight` to module names, for example `mtp.layers.0.self_attn.q_proj`. The old full and quant fingerprints were stale. Check the names and selector semantics even if the text hash and list length agree.

**Production rejection case.** If the wrapper suggests an installed recipe but one nested discriminator differs, return the first conflicting JSON path and both values. If an unknown setting can affect math, do not silently reuse the plan. An absent wrapper is admissible only when an explicit adapter with a unique signed-off signature supplies it. Preserve the source and reason for every such decision in the import report.

## Choose one weight export and validate the index

The [weight inventory](weight-inventory.csv) covers the 23 observed repository revisions. Rows 16 and 17 each supply two independent file sets. Resolve **one export per import**. Reading every file ending in `.safetensors` would combine representations. The 25 export records come from 24 complete index files and one unindexed header on 14. We checked 43 shard headers, covering every shard on 13, 14, 20 and 21 and selected shards on the other rows. No tensor payloads were read.

| Case | What the pinned metadata shows | Import rule |
| --- | --- | --- |
| 01/02 versus 05/06 and 09/10 | 01 and 02 have identical index bytes yet different published shard hashes. Both GLM pairs match on all listed shard names, sizes and published hashes within each pair. | Use verified file identity for byte reuse. Bind tokenization, generation and state independently. |
| 01 and 04 | The same layer-zero expert 0 W1 shape [2304,2560] uses I8 with F8_E8M0 scales on 01 and U8 with U8 scales on 04. | Require an exporter-specific decoder. The container does not define the mathematical encoding. |
| 13 and 14 | Layer-zero MLP down projections have U8 storage [5120,8704] with U8 scales [5120,544]. The MTP counterpart is BF16 [5120,17408]. | Resolve draft and backbone weights separately. |
| 16–19 | On 16 the three-file model index has 1,485 keys including a fused expert down projection [128,4096,2048]. The seven-file consolidated index has 42,741 keys including individual experts. Only consolidated indices appear on 18 and 19. | Dispatch by export dialect before interpreting names, axes and scale groups. |
| 20/21 | Both sets of headers contain 1,598 keys. Index 20 covers them all. Index 21 lists 1,188 and omits 410 `weight_scale` entries, 341 and 69 per shard. The first MLP down projection has BF16 scales [42,168] on 20 versus [5376,1] on 21. | **Hold 21 for explicit reconciliation.** Require a reviewed mapping for every missing entry. The scales exist in the headers. |
| 22/23 | Kimi layer 1 expert 0 W1 has packed U8 storage [3072,1792] and U8 scales [3072,112]. Inkling layer 2 W2 uses BF16 [256,6144,3072], layer 3 uses U8 [256,6144,1536]. Its index also references adapter and MTP files. | Bind by layer, role and representation. Confirm adapter dependencies and task capability separately. |

[Run the checker](../../tests/check_weights.py) with `python3 tests/check_weights.py` for offline coverage and span controls. Add `--online` to recheck exact revisions, indices and recorded header ranges. The Hub revision endpoint uses `?blobs=true`. Header reads require HTTP 206. Hash the raw index or the unindexed JSON header without its eight-byte length. Manifest hashes use SHA-256 over compact sorted JSON tuples of path, size and published LFS SHA-256, or path and raw header SHA-256. Bytes are file sizes for one export, not device residency. Key counts use literal substrings `.experts.`, `vis`, `audio` and `mtp` in the index or sole header. These are naming clues. Before admission, verify all actual file hashes, every header and scale association and compare the decoded results with the reference.
