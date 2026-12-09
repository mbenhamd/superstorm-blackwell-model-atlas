# Qwen 3.8 27B: architecture

## Data flow

Vision/text → [GDN → GDN → GDN → gated full attention] × 16, with dense MLPs → output head; optional MTP.

## When does token history overtake recurrent state?

![One token traverses three Gated DeltaNet layers and one global attention layer per group. The matrices keep their shape while the two KV rows gain a column.](architecture-flow.svg)

Follow one text sequence from 2,304 to 2,305 tokens. Count one unsharded copy of the current recurrent matrices at FP32 (four bytes per value) and separate, unpadded global keys and values at BF16 (two bytes per value). The first four boxes are zero-based layer indices. Each layer also has a dense feed-forward network, omitted from the drawing. [Publisher card, Model Overview](https://huggingface.co/Qwen/Qwen3.8-27B/raw/1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0/README.md) · [Pinned text configuration](https://huggingface.co/Qwen/Qwen3.8-27B/raw/1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0/config.json).

1. **Update the matrices.** In each Gated DeltaNet layer (GDN), the incoming representation updates a matrix for each of 48 value heads. Each matrix has 128 × 128 entries. One layer therefore holds 3 MiB and the 48 recurrent layers together hold 144 MiB. The entries change with the next token, while the dimensions stay fixed. [vLLM GDN state-shape inputs](https://raw.githubusercontent.com/vllm-project/vllm/4ba787ec9959e566d3b587a796dff07673324da5/vllm/model_executor/layers/mamba/gdn/qwen_gdn_linear_attn.py).
2. **Append the token history.** In each grouped-query attention layer (GQA), 24 query heads use four stored key/value heads of width 256. Keys determine which positions receive attention and values supply their content. The new position adds `2 × 4 × 256 × 2 = 4,096` bytes per global layer. Across 16 global layers that adds 64 KiB. [Pinned head counts, dimensions and layer order](https://huggingface.co/Qwen/Qwen3.8-27B/raw/1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0/config.json).
3. **Find the crossing.** At 2,304 positions, `2,304 × 64 KiB = 144 MiB`. At 2,305, the global history leads by 64 KiB. This equality concerns two logical payloads for one sequence. Convolution history, additional snapshots, padding and the engine’s allocator would also enter a physical memory budget.

## How the parts work together

Three Gated DeltaNet layers are followed by a gated full-attention layer, repeated through the text backbone. The linear-attention path maintains a recurrent matrix state with a short convolutional component. Full-attention layers retain ordinary token-history cache. Consequently, the model has both a context-dependent cache and a concurrency-dependent state pool.

The key and value head counts in the linear path differ. The full-attention path has its own query-head count, KV-head count and head dimension. Deriving head dimensions by dividing hidden width by a familiar head count would produce the wrong shapes here; use the explicit configuration.

The feed-forward network is dense, not MoE. Every token traverses those linears; there is no expert-parallel switch that turns it into a sparsely activated 27B model. The vision encoder is shared infrastructure for image/video inputs, with spatial merging and temporal patching before language processing.

MTP is an optional additional serving path. It changes scheduling and temporary-state needs, not the base model’s dense-versus-MoE identity. The official context extension beyond the native window is not evidence that every engine, quantization and workload preserves useful accuracy at that length.

The architecture facts above are drawn from the publisher card and configuration; the workload consequences are analytical interpretation. [qwen3.8-27b-CARD](https://huggingface.co/Qwen/Qwen3.8-27B/raw/1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0/README.md) [qwen3.8-27b-CFG](https://huggingface.co/Qwen/Qwen3.8-27B/raw/1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0/config.json)

## Configuration extraction

This is a **selected, normalized projection**, not a byte-for-byte copy of the complete config. Field labels have been made comparable across models. Layer counts are derived from `text_config.layer_types`; `rotary_dim` is `head_dim × partial_rotary_factor`; `nextn_layers` corresponds to `text_config.mtp_num_hidden_layers`. The extended-context claim comes from the card rather than the config.

| Property | Value |
| --- | --- |
| architecture_class | Qwen3_5ForConditionalGeneration |
| model_type | qwen3_5 |
| layers | 64 |
| hidden_size | 5120 |
| intermediate_size | 17408 |
| linear_attention_layers | 48 |
| full_attention_layers | 16 |
| full_attention_interval | 4 |
| full_attention_heads | 24 |
| full_kv_heads | 4 |
| full_head_dim | 256 |
| rotary_dim | 64 |
| linear_key_heads | 16 |
| linear_value_heads | 48 |
| linear_key_head_dim | 128 |
| linear_value_head_dim | 128 |
| linear_conv_width | 4 |
| mamba_ssm_dtype | float32 |
| nextn_layers | 1 |
| max_position_embeddings | 262144 |
| advertised_extended_context | 1000000 |
| vocab_size | 248320 |
| vision_layers | 27 |
| vision_hidden_size | 1152 |
| vision_heads | 16 |
| vision_intermediate_size | 4304 |
| vision_patch_size | 16 |
| vision_spatial_merge | 2 |
| vision_temporal_patch | 2 |
| vision_output_size | 5120 |


Source for the extraction: [qwen3.8-27b-CFG](https://huggingface.co/Qwen/Qwen3.8-27B/raw/1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0/config.json). Headline counts, modality descriptions and advertised extended context are additionally drawn from [qwen3.8-27b-CARD](https://huggingface.co/Qwen/Qwen3.8-27B/raw/1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0/README.md). A `transformers_version` metadata field is not by itself proof of a minimum compatible package version.

## Memory and performance consequences

A TP1 process is a memory-planning candidate on a 288 GB GPU. Multiplying the publisher's rounded 27B language-model headline by two bytes gives approximately 54 GB (50.3 GiB) at BF16. This is not a checkpoint byte census or a strict lower bound; vision, auxiliary modules and runtime allocations need separate accounting. Compare independent replicas with sharded layouts for total node goodput at the same workload and latency target.

The current Hub API reports 27,781,427,952 BF16 parameters (approximately 27.8B) for the stored artifact, while the card's rounded 27B describes the language model. This broader metadata count is not a newly measured active-parameter count. [TOPQ-27-API](https://huggingface.co/api/models/Qwen/Qwen3.8-27B) The pinned checkpoint index separately declares `total_size = 55,562,855,904` bytes, or about 51.75 GiB. This is publisher index metadata for the serialized checkpoint, not a tensor-header census or a GPU allocation. It must not replace the runtime accounting for loaded vision/MTP components, caches and workspaces. [RR-QWEN-27-PIN-RESOLVED-INDEX](https://huggingface.co/Qwen/Qwen3.8-27B/resolve/1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0/model.safetensors.index.json)

For the 16 full-attention layers, conventional unpadded BF16 KV payload is `2 × 16 × 4 × 256 × 262144 × 2` bytes, or 16 GiB per native-length sequence. The recurrent matrix alone is `48 × 48 × 128 × 128 × 4` bytes, or 144 MiB per state slot at FP32. Convolution state, cached snapshots, speculative verification and allocator overhead are additional. Neither calculation measures an engine's complete state pool.

The numeric examples are calculations from stated dimensions and assumptions, not measured allocations. [Memory mathematics](../../../reports/memory-math.md) explains the formulas and their limits. [qwen3.8-27b-CARD](https://huggingface.co/Qwen/Qwen3.8-27B/raw/1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0/README.md) [qwen3.8-27b-CFG](https://huggingface.co/Qwen/Qwen3.8-27B/raw/1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0/config.json) [HW](https://docs.nvidia.com/dgx/dgxb300-user-guide/introduction-to-dgxb300.html)

## Revision and conversation format

The October 16 recheck retains base revision `1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0`. The supplied report's `366a23fd246985933964e9d21ac63eb3a93190ab` exists, but its history adds an off-main commit titled `testing`. Its card, config, tokenizer configuration and resolved weight index match the atlas snapshot; its standalone chat template changes `content is string` to `content is tiger_royal`. Matching architecture metadata therefore does not establish an interchangeable serving artifact. [RR-QWEN-27-COMMITS](https://huggingface.co/api/models/Qwen/Qwen3.8-27B/commits/main), [RR-QWEN-27-ALT-COMMITS](https://huggingface.co/api/models/Qwen/Qwen3.8-27B/commits/366a23fd246985933964e9d21ac63eb3a93190ab), [RR-QWEN-27-PIN-CHAT_TEMPLATE](https://huggingface.co/Qwen/Qwen3.8-27B/raw/1d4bf0f2ff6012fd82039f2fa52739d0dd7c60c0/chat_template.jinja), [RR-QWEN-27-ALT-CHAT_TEMPLATE](https://huggingface.co/Qwen/Qwen3.8-27B/raw/366a23fd246985933964e9d21ac63eb3a93190ab/chat_template.jinja).

This difference can affect the normal Hugging Face loading path: Transformers 5.16.0 gives a standalone template precedence over the embedded `tokenizer_config.json` template. The unfamiliar test is a source-level compatibility concern; no template execution or engine failure was observed here. Pin and inspect the resolved template alongside the model and tokenizer. [RR-QWEN-TRANSFORMERS-TOKENIZER](https://raw.githubusercontent.com/huggingface/transformers/v5.16.0/src/transformers/tokenization_utils_base.py)

## What this report does not establish

Actual TP1 NVFP4 kernel efficiency on this B300 firmware/container combination; optimal hybrid-cache split; useful quality at the extended context; performance under the user’s language and tool distributions.

The public artifacts do not disclose every training-data, optimization or implementation detail. This report does not fill missing details with assumptions or present a complete formal reconstruction of private training.
