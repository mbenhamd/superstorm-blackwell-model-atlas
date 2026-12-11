# Gemma 4 31B IT

**December 11, 2026 update.** The catalog adds Red Hat's `RedHatAI/gemma-4-31B-it-FP8-dynamic` (`260f2143947c`) as variant `fp8-dynamic`. It is the FP8 cell of the vLLM v0.35.0 Gemma 4 31B recipe: per-channel FP8 weights with per-token dynamic activations, 33,268,122,536 B, with the vision tower, embeddings and norms in BF16. Its `model.safetensors.index.json` is the BF16 base's file: it reports the base totals and omits the 410 weight-scale tensors. The Red Hat FP8-block and NVFP4 heads moved on 2026-12-02; the commits only added the chat template's final newline (and, for NVFP4, removed the tokenizer's `padding` block), so rendered prompts are unchanged and the catalog keeps the reviewed pins. The vLLM recipe's tool template differs from the Google template, including in tool-turn closure, so template choice is part of every tool-calling comparison. [Precision](precision.md#red-hat-fp8-dynamic-added-december-11-2026) · [Serving](serving.md#december-11-2026-red-hat-fp8-dynamic-variant-and-template-identity)

**December 9, 2026 update.** Upstream stable engine references are now **vLLM v0.35.0** (`4cc0dd4cb9`) and **SGLang v1.0.0** (`168f85b3a1`, strict flag validation, `--admin-api-key`, experimental `--enable-unified-memory`) under mandatory KServe. Under live **Artificial Analysis Intelligence Index v5.0.2**, Gemma 4 31B IT remains **4.384** (reasoning) and **null** (non-reasoning). B300 execution remains unmeasured. [December 9 serving review](serving.md#december-9-2026-engine-review-vllm-v0350--sglang-v100) · [December 9 refresh](../../../reports/dec-2026-engine-and-model-refresh.md)

**November 20, 2026 review (prior baseline).** The six target/export heads and separate Google assistant head match the retained revisions. Their immutable README snapshots and model configs were fetched again. [November 20 engine and benchmark analysis](serving.md#november-20-release-and-benchmark-controls).

**As of 2026-10-16.** Dense multimodal 31B; 5 sliding layers per global-attention layer.

The 31B instruction-tuned variant is dense. Its configuration explicitly disables MoE and has no audio encoder configuration, despite some generic examples listing an audio input limit. [gemma-4-31b-it-CARD](https://huggingface.co/google/gemma-4-31B-it/blob/842da3794eaa0b77d5f08bae87a17459d91ff475/README.md) [gemma-4-31b-it-CFG](https://huggingface.co/google/gemma-4-31B-it/raw/842da3794eaa0b77d5f08bae87a17459d91ff475/config.json)

The publisher's rounded component counts are 30.7B for the text model, about 550M for vision and about 500M for a separate drafter. Dense describes the text layers' computation; it does not mean every stored parameter, including vision, is used for every generated token. [TOPM-GEMMA-PAPER](https://arxiv.org/html/2607.02770v2#S1.T1)

**Serving candidate.** Use KServe TP1 BF16 as the text control for the FP8/NVFP4 exports. Limit image tests and TP2 encoder comparisons to vision-capable targets. Test the standard Google assistant with the standard target and the separately named QAT assistant with its QAT target. [Target and assistant identities](serving.md#november-20-release-and-benchmark-controls)

The existing Red Hat exports remain the comparison references. [Precision](precision.md) now also distinguishes NVIDIA's ModelOpt export, Unsloth's mixed FP8/NVFP4 export and LilaRest's text-only Turbo export. Turbo's 18.5 GiB and throughput figures describe its publisher's RTX PRO 6000 experiment; they do not establish B300 memory or performance. [Serving](serving.md) explains why the matching assistant, quantization format and attention backend must be qualified together.

[Architecture](architecture.md) · [Precision and variants](precision.md) · [Serving decisions](serving.md) · [Sources](sources.md) · [Model catalog](../../../catalog/models.json)

## Architecture and serving implications

Dense feed-forward blocks accompany interleaved local and global attention layers with different cache geometry. Input embeddings and the output head share weights; vision capability and the separate assistant require variant-specific accounting. Shared family token identifiers do not establish an audio encoder in this checkpoint. See [architecture and assistant integration](architecture.md), [export differences](precision.md) and [backend constraints](serving.md).

## Practical identity

| Property | Value |
| --- | --- |
| Exact base repository | google/gemma-4-31B-it |
| Native positional limit | 262,144 tokens |
| Initial TP candidate | 1 |
| Base revision pin | `842da3794eaa0b77d5f08bae87a17459d91ff475` |
| License scope | Apache-2.0 in the Google base and Red Hat derivative cards; Google license page reviewed |
| Verification level | Pinned cards, configs and file metadata rechecked; no model load or B300 benchmark |
| AA Intelligence Index v5.0.2 (third-party) | reasoning, no effort setting: **4.384** (v5.0.1 `4.384`, v5.0 `null`); non-reasoning: **null** (v5.0.1 `null`, v5.0 `null`). Null means incomplete AA coverage. Not reproduced; not tied to this revision or any export. [Details](../../../reports/intelligence-index.md) [D09-AA-MODEL-GEMMA-4-31B](https://artificialanalysis.ai/models/gemma-4-31b) [AA-MODEL-GEMMA-4-31B-NON-REASONING](https://artificialanalysis.ai/models/gemma-4-31b-non-reasoning) |


The positional limit is not a promise of that many usable tokens under arbitrary batching, image load or cache precision. [gemma-4-31b-it-CARD](https://huggingface.co/google/gemma-4-31B-it/blob/842da3794eaa0b77d5f08bae87a17459d91ff475/README.md) [gemma-4-31b-it-CFG](https://huggingface.co/google/gemma-4-31B-it/raw/842da3794eaa0b77d5f08bae87a17459d91ff475/config.json)

## The most important unresolved checks

Physical KV allocation under attention_k_eq_v in the selected engine; exact export-level SGLang compatibility; correct tool template at the final image revision; local B300 quality and latency.

[Return to repository index](../../../README.md)

## Hugging Face README snapshots

These are unmodified README bytes fetched from immutable Hugging Face revisions on October 26. The publisher target, catalog exports and additional drafts/candidates remain distinct. Original relative links and images are preserved; use the pinned upstream view to resolve assets. Publisher benchmarks and launch examples retain their original scope, including older or development images. Apply the atlas serving assessment for KServe/B300. Upstream terms apply; copying a card does not qualify its model or configuration.

| Artifact | Local README | Pinned upstream README |
| --- | --- | --- |
| Publisher target: `google/gemma-4-31B-it` | [README](huggingface/README.md) | [842da3794eaa](https://huggingface.co/google/gemma-4-31B-it/blob/842da3794eaa0b77d5f08bae87a17459d91ff475/README.md) |
| Catalog export: fp8: `RedHatAI/gemma-4-31B-it-FP8-block` | [README](huggingface/fp8/README.md) | [d7242548c457](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-block/blob/d7242548c457ab4b45bd3adb8937f2659af4739d/README.md) |
| Catalog export: fp8-dynamic: `RedHatAI/gemma-4-31B-it-FP8-dynamic` (fetched 2026-12-11) | [README](huggingface/fp8-dynamic/README.md) | [260f2143947c](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-dynamic/blob/260f2143947c491ee6c2885706df5564d80473b7/README.md) |
| Catalog export: nvfp4: `RedHatAI/gemma-4-31B-it-NVFP4` | [README](huggingface/nvfp4/README.md) | [5df75ccad9b7](https://huggingface.co/RedHatAI/gemma-4-31B-it-NVFP4/blob/5df75ccad9b74546f5be758a2a68acc2e16bbc9b/README.md) |
| Catalog export: nvidia-nvfp4: `nvidia/Gemma-4-31B-IT-NVFP4` | [README](huggingface/nvidia-nvfp4/README.md) | [4135a98a9b72](https://huggingface.co/nvidia/Gemma-4-31B-IT-NVFP4/blob/4135a98a9b728a548947683219633b25682223ac/README.md) |
| Catalog export: unsloth-nvfp4: `unsloth/gemma-4-31B-it-NVFP4` | [README](huggingface/unsloth-nvfp4/README.md) | [373c00b5ecb0](https://huggingface.co/unsloth/gemma-4-31B-it-NVFP4/blob/373c00b5ecb0a8ee43942b5ca08b93805de8eee4/README.md) |
| Catalog export: nvfp4-turbo: `LilaRest/gemma-4-31B-it-NVFP4-turbo` | [README](huggingface/nvfp4-turbo/README.md) | [782d58ea7f9c](https://huggingface.co/LilaRest/gemma-4-31B-it-NVFP4-turbo/blob/782d58ea7f9cf3a148be86e153f5689a2d73238b/README.md) |
| Additional artifact (separate compatibility scope): `google/gemma-4-31B-it-assistant` | [README](huggingface/additional/google--gemma-4-31B-it-assistant/README.md) | [627c5ec1458b](https://huggingface.co/google/gemma-4-31B-it-assistant/blob/627c5ec1458b9086b841a91e0512fd31fd2fbbf1/README.md) |

Revision, retrieval time and SHA-256 are recorded through each card’s source ID in [sources.json](../../../evidence/sources.json) and the [model catalog](../../../catalog/models.json).
