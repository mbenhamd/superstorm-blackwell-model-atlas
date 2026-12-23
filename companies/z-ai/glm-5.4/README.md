# GLM-5.4

[Z.ai’s model card](https://huggingface.co/zai-org/GLM-5.4/blob/cd20088dd857fdd2f08cf7a040e7d82a1133e32c/README.md) · [Configuration](https://huggingface.co/zai-org/GLM-5.4/blob/cd20088dd857fdd2f08cf7a040e7d82a1133e32c/config.json) · [Weight index](https://huggingface.co/zai-org/GLM-5.4/blob/cd20088dd857fdd2f08cf7a040e7d82a1133e32c/model.safetensors.index.json) · [KServe on MI355X](serving.md)

The December 23, 2026 review covers `zai-org/GLM-5.4` at `cd20088dd857fdd2f08cf7a040e7d82a1133e32c` under the [GLM-5.4 License](https://huggingface.co/zai-org/GLM-5.4/blob/cd20088dd857fdd2f08cf7a040e7d82a1133e32c/LICENSE). The [catalog](../../../catalog/models.json) identifies the native MXFP8 export as `glm-54`. The December 21 results release predates this candidate.

## What executes twice

The outer class is `GlmLoopForConditionalGeneration`. Dispatch must handle the visual encoder and the `glm_loop_text` decoder. A loader that recognizes [GLM 5.3](../glm-5.3/README.md) or [GLM 5.3 Flash](../glm-5.3-flash/README.md) still needs a distinct loop implementation.

| Component | Pinned configuration | Implication |
|---|---|---|
| Decoder | Width 6,144. Layers 0–25 run once, 26–53 twice and 54–77 once. | 78 stored layers yield 106 target slots per traversal of the decoder. Layer 78 is a separate NextN draft module. |
| Expert routing | Three dense layers of intermediate width 12,288, then 75 MoE layers with eight of 256 routed experts and one shared expert of width 2,048 | The second traversal reuses weights. Its routing and communication still cost work. |
| Latent attention | 64 query heads and 64 declared KV heads. Q rank 2,048 and KV rank 512. QK width 256 splits into 192 non-rotary and 64 rotary dimensions. V width 256. | The configuration omits a generic `head_dim`. Dividing 6,144 by 64 gives the wrong QK width. Use the actual latent cache layout for memory calculations. |
| Sparse selection | 32 index heads of width 128, top 2,048. The physical schedule has 21 full and 57 shared indexer entries. | These counts describe index selection. All 78 layers use indexed attention. |
| Vision | 24 layers, width 1,024, 16 heads, patch 14, temporal patch 2, spatial merge 2, output width 6,144 | Check image and video preprocessing and token placement separately from text. |

The [SGLang implementation notes](https://github.com/sgl-project/sglang/blob/f1377cc04840c494313025f803a6895faa865c0b/docs/cookbook/autoregressive/GLM/GLM-5.4.mdx#L62-L69) describe learned gates that blend loop outputs. On the second traversal, attention reuses the first traversal’s sparse selections over its full-context KV bank and also reads a 128-token window of the second bank. The 128-token limit applies only to that window. Shared weights do not eliminate the second bank. The inspected ROCm image implements this distinction in `srt/configs/glm_loop.py` and `srt/models/glm_loop.py`. See `GLM23-SLAYER` and the per-file hashes in the [artifact lock](../../../evidence/upstreams.lock.json).

## Parameters and storage

| Scope | Non-scale elements |
|---|---:|
| Text target including embeddings, output head and gates | 743,377,032,194 |
| Vision | 655,907,840 |
| **Target including vision** | **744,032,940,034** |
| Bundled NextN | 9,952,920,576 |
| **Entire checkpoint** | **753,985,860,610** |

The census reconciled all 118,980 tensor entries in 282 shard headers with the pinned index and listed file lengths. It classified `model.visual.*` separately, assigned `.layers.78.` to NextN and excluded U8 `weight_scale_inv` tensors from the parameter count. It checked the metadata and offsets only. Full weight contents still require integrity checks at deployment.

MXFP8 uses E4M3 weights in 1 × 32 blocks, UE8M0 scales and dynamic activation quantization. The headers contain 751,226,191,872 E4M3 elements, 2,759,649,282 BF16 elements, 19,456 FP32 elements and 23,475,818,496 bytes of scales. Together they occupy 780,221,386,756 bytes. Headers add 17,266,072 bytes. The shards total **780,238,652,828 bytes (726.65 GiB)** excluding the JSON index. Dividing by eight gives 90.83 GiB per GPU under ideal partitioning. Check replicated tensors, rank imbalance, KV, graphs and workspaces before setting a memory budget.

## Why the active count stays open

The [vLLM metadata](https://github.com/vllm-project/vllm/blob/30dee1ca13c395573f3e6e813cf60943be1565f3/recipes/models/zai-org/GLM-5.4.yaml#L31-L34) lists 32B active. The [SGLang cookbook](https://github.com/sgl-project/sglang/blob/f1377cc04840c494313025f803a6895faa865c0b/docs/cookbook/autoregressive/GLM/GLM-5.4.mdx#L64) gives approximately 42B physical and 56B compute-equivalent. The sources do not reconcile their definitions. Both single-value active fields remain null.

A calculation reproduces the scale of SGLang’s two estimates. Count every non-routed target tensor once, including vision and the complete embedding and output matrices. Weight the routed matrices by 8/256 per traversal. Omit scales and NextN.

- A single visit gives `744,032,940,034 − 724,775,731,200 × (1 − 8/256) = 41,906,450,434`.
- Repeating the middle block gives `41,906,450,434 + 5,787,581,184 + 270,582,939,648 × 8/256 = 56,149,748,482`.

These are size estimates. A text request may skip the visual encoder, embedding lookup selects rows, and routed experts can overlap between passes. Neither number measures FLOPs or unique weights read by a token.

## Request semantics

The text configuration and [tokenizer](https://huggingface.co/zai-org/GLM-5.4/blob/cd20088dd857fdd2f08cf7a040e7d82a1133e32c/tokenizer_config.json) allow 1,048,576 positions. Each [serving profile](serving.md) uses a smaller limit. The [template](https://huggingface.co/zai-org/GLM-5.4/blob/cd20088dd857fdd2f08cf7a040e7d82a1133e32c/chat_template.jinja) selects `low` or `high` explicitly and otherwise renders `max`. [Generation defaults](https://huggingface.co/zai-org/GLM-5.4/blob/cd20088dd857fdd2f08cf7a040e7d82a1133e32c/generation_config.json) include temperature 1 and top-p 0.95. Compare rendered tokens, reasoning history, tool round trips and stop IDs before interpreting speed differences.
