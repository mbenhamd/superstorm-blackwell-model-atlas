# Qwen 3.8 Flash Next: architecture

## Data flow

Text/image/video inputs → vision processing where needed + token embeddings → 12 groups of three GDN/MoE layers and one QSA/MoE layer → output. Gated residual branches span the backbone; n-gram/PLE features enter at its second layer. MTP adds an optional serving path.

## How do the last three token IDs change the lexical lookup?

![Two suffixes of the example IDs 17, 42 and 9 pass through two banks of hash functions. The retrieved rows enter the second backbone block.](architecture-flow.svg)

Suppose a text prefix ends in the illustrative token IDs `17, 42` and the next input ID is `9`. At the second decoder block (zero-based index 1), a per-layer embedding (PLE) adds learned features for short token sequences. In the first four-block group, blocks 0–2 use Gated DeltaNet (GDN), block 3 uses Qwen Sparse Attention (QSA), and each has a mixture-of-experts feed-forward stage. The drawing follows the extra input into block 1. [Publisher card, Model Overview](https://huggingface.co/Qwen/Qwen3.8-Flash-Next/raw/de4b8e4d43b917e7706784d8bb445c9af86a3540/README.md) · [Pinned PLE fields and layer types](https://huggingface.co/Qwen/Qwen3.8-Flash-Next/raw/de4b8e4d43b917e7706784d8bb445c9af86a3540/config.json).

1. **Form two suffixes.** The current ID ends both the bigram `(42, 9)` and the trigram `(17, 42, 9)`. Eight hash functions for each length turn its IDs into eight addresses in the learned table.
2. **Read 16 rows.** Each address supplies 160 values. Placing the rows end to end yields `8 × 160 + 8 × 160 = 2,560` values for this token. The block gates the retrieved features into its residual branches. Later QSA layers select positions from the request history, whereas PLE reads fixed model parameters. [SGLang PLE architecture](https://www.lmsys.org/blog/2026-08-26-qwen-flash-next) · [vLLM block initialization and PLE path](https://raw.githubusercontent.com/vllm-project/vllm/f8460ef23659afd69046a81529ec2295e4c3f686/vllm/models/qwen4_exp/nvidia/model.py).
3. **Change the oldest ID.** Compare a second prefix ending in `31, 42, 9` with the same model. All eight bigram addresses must match. The trigram inputs differ, but a hash function can send different inputs to the same address. The unchanged bigram accounts for eight guaranteed matches, or 1,280 coordinates in the concatenated vector. Additional matches depend on the hashes and table values. The rest of the decoder determines the eventual output.

## How the parts work together

The backbone combines three recurrent Gated DeltaNet layers with a sparse-attention layer in each four-layer group. Qwen specifies a selection budget of 512 complete four-token microblocks. In the target attention path described by SGLang, up to three visible tokens in the unfinished microblock are appended to the 2,048 selected positions. This gives at most 2,051 original token positions in the final attention. SGLang v0.5.22 allocates `token_topk + compress_ratio - 1` columns for its prefill selection. Future queries can select different blocks, so the engine still needs the original KV history. [Qwen model card](https://huggingface.co/Qwen/Qwen3.8-Flash-Next/raw/de4b8e4d43b917e7706784d8bb445c9af86a3540/README.md) · [SGLang QSA mechanism](https://www.lmsys.org/blog/2026-08-26-qwen-flash-next/) · [v0.5.22 indexer](https://raw.githubusercontent.com/sgl-project/sglang/baa9befa381511cd4d56f83980951e5a45fffc6d/python/sglang/srt/layers/attention/qsa/qsa_indexer.py)

A large n-gram embedding table provides an additional lookup path for local token patterns. At the second decoder block (configured layer ID 2, zero-based index 1), eight bigram and eight trigram hash heads select 16 rows per token. Each row contributes 160 values, concatenated into a 2,560-value feature. This sparse access makes offload plausible even though the table is large. The table is learned model storage, separate from request KV cache. [TOPQ-SGL-BLOG](https://www.lmsys.org/blog/2026-08-26-qwen-flash-next)

The main MoE selects ten routed experts plus one shared expert. Alongside it, the publisher describes four residual branches with data-dependent read gates and per-branch write gates. The configuration field `hc_count` alone does not establish equivalence to another model family's hyper-connection mechanism.

When MTP is enabled, its loader must respect its own expert precision, which differs from the main routed experts in NVIDIA's export. A target-only load cannot establish that this speculative path works.

The architecture facts above are drawn from the publisher card and configuration; the workload consequences are analytical interpretation. [qwen3.8-flash-next-CARD](https://huggingface.co/Qwen/Qwen3.8-Flash-Next/raw/de4b8e4d43b917e7706784d8bb445c9af86a3540/README.md) [qwen3.8-flash-next-CFG](https://huggingface.co/Qwen/Qwen3.8-Flash-Next/raw/de4b8e4d43b917e7706784d8bb445c9af86a3540/config.json)

## Configuration extraction

This is a **selected, normalized projection**, not a byte-for-byte copy of the complete config. Counts are derived from `text_config.layer_types`; its twelve `full_attention` labels implement QSA according to the publisher card. `rotary_dim` is `head_dim × partial_rotary_factor`, and the two linear head dimensions both equal 128. The shared-expert count and extended-context claim come from the card. `ple_layer_ids: [2]` denotes the second backbone layer; the NVIDIA quantization map names its zero-based tensor path `layers.1.ple`. [qwen3.8-flash-next-NV-CFG](https://huggingface.co/nvidia/Qwen3.8-Flash-Next-NVFP4/raw/fc694b54fb0174e0913e6adf86691ef85a4ead47/config.json)

| Property | Value |
| --- | --- |
| architecture_class | Qwen4ExpForConditionalGeneration |
| model_type | qwen4_exp |
| layers | 48 |
| hidden_size | 2560 |
| linear_attention_layers | 36 |
| sparse_attention_layers | 12 |
| full_attention_interval | 4 |
| attention_heads | 24 |
| num_key_value_heads | 2 |
| head_dim | 256 |
| rotary_dim | 64 |
| linear_key_heads | 16 |
| linear_value_heads | 48 |
| linear_head_dim | 128 |
| linear_conv_width | 4 |
| mamba_ssm_dtype | float32 |
| routed_experts | 512 |
| experts_per_token | 10 |
| shared_experts | 1 |
| moe_intermediate_size | 640 |
| indexer_budget | 2048 |
| indexer_compress_ratio | 4 |
| indexer_heads | 4 |
| indexer_kv_heads | 1 |
| indexer_head_dim | 128 |
| hc_count | 4 |
| hc_lowrank | 320 |
| ngram_vocab_size_base | 20000000 |
| ngram_size | 3 |
| heads_per_ngram | 8 |
| ple_layer_ids (one-based) | [2] |
| ple_embed_dim | 2560 |
| split_ngram_parts | 128 |
| mtp_layers | 1 |
| max_position_embeddings | 262144 |
| advertised_extended_context | 1000000 |
| vocab_size | 248320 |
| vision_layers | 27 |
| vision_hidden_size | 1152 |
| vision_heads | 16 |
| vision_patch_size | 16 |
| vision_output_size | 2560 |


Source for the extraction: [qwen3.8-flash-next-CFG](https://huggingface.co/Qwen/Qwen3.8-Flash-Next/raw/de4b8e4d43b917e7706784d8bb445c9af86a3540/config.json). Headline counts, modality descriptions and advertised extended context are additionally drawn from [qwen3.8-flash-next-CARD](https://huggingface.co/Qwen/Qwen3.8-Flash-Next/raw/de4b8e4d43b917e7706784d8bb445c9af86a3540/README.md). A `transformers_version` metadata field is not by itself proof of a minimum compatible package version.

## Memory and performance consequences

The publisher's rounded language-model accounting is 125B main + 51B n-gram + 4B MTP, approximately 180B in that scope. This sum is not an exact tensor census and does not separately account for the vision encoder. The 6B activated headline applies to the main path; it should not be divided by this combined scope to claim a precisely defined sparsity ratio.

The rounded 51B n-gram headline is approximately 51.2B table parameters in SGLang's architecture account: about 102.4 GB (95.4 GiB) at BF16 or 51.2 GB (47.7 GiB) at FP8, before scales and padding. Official FP8 and NVIDIA's mixed NVFP4 export both use FP8 for this table; “51 GB offload” therefore describes an approximate FP8 payload, not every variant's host-memory requirement. The main experts' four-bit storage does not cover this component. Runtime sharding and host sharing determine whether a node holds one table or several copies. [TOPQ-SGL-BLOG](https://www.lmsys.org/blog/2026-08-26-qwen-flash-next) [TOPQ-NEXTFP8-CFG](https://huggingface.co/Qwen/Qwen3.8-Flash-Next-FP8/raw/236dfdf285828023ca3bcd3f37366c58a3469b13/config.json) [qwen3.8-flash-next-NV-QUANT](https://huggingface.co/nvidia/Qwen3.8-Flash-Next-NVFP4/raw/fc694b54fb0174e0913e6adf86691ef85a4ead47/hf_quant_config.json)

The 36 GDN recurrent matrices contribute `36 × 48 × 128 × 128 × 4` bytes, or 108 MiB per FP32 state slot before convolution state, sharding, snapshots and allocator overhead. BF16 halves that matrix payload; it also changes numerical behavior. QSA retains KV history and indexer data from which each query selects its complete microblocks. The selection budget cannot be substituted for stored history length in a memory estimate. [qwen3.8-flash-next-CFG](https://huggingface.co/Qwen/Qwen3.8-Flash-Next/raw/de4b8e4d43b917e7706784d8bb445c9af86a3540/config.json), [RR-QWEN-VLLM-PIN-INDEXER](https://raw.githubusercontent.com/vllm-project/vllm/f8460ef23659afd69046a81529ec2295e4c3f686/vllm/models/qwen4_exp/nvidia/indexer_qsa.py).

The inspected vLLM NVIDIA path also allocates a separate PLE convolution state and marks its state specification as TP-replicated. Enabling native MTP retains an additional multi-stream hidden buffer proportional to the maximum batched tokens, four residual streams, hidden width and activation bytes. A target-only loader filters `mtp.` weights; stored checkpoint size, target residency and MTP-enabled residency consequently have different scopes. [RR-QWEN-VLLM-PIN-NVIDIA](https://raw.githubusercontent.com/vllm-project/vllm/f8460ef23659afd69046a81529ec2295e4c3f686/vllm/models/qwen4_exp/nvidia/model.py)

The numeric examples are calculations from stated dimensions and assumptions, not measured allocations. [Memory mathematics](../../../reports/memory-math.md) explains the formulas and their limits. [qwen3.8-flash-next-CARD](https://huggingface.co/Qwen/Qwen3.8-Flash-Next/raw/de4b8e4d43b917e7706784d8bb445c9af86a3540/README.md) [qwen3.8-flash-next-CFG](https://huggingface.co/Qwen/Qwen3.8-Flash-Next/raw/de4b8e4d43b917e7706784d8bb445c9af86a3540/config.json) [HW](https://docs.nvidia.com/dgx/dgxb300-user-guide/introduction-to-dgxb300.html)

## What this report does not establish

The general SGLang NVIDIA TP1 cell still needs validation. The separate B300 AgentX nightly demonstrates a load and throughput point under synthetic acceptance. Natural MTP acceptance, live tool-use quality, warm/cold PLE placement costs and eight-worker KServe capacity remain open. [Upstream run and conditions](serving.md#november-20-release-and-benchmark-controls)

The public artifacts do not disclose every training-data, optimization or implementation detail. This report does not fill missing details with assumptions or present a complete formal reconstruction of private training.
