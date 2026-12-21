# Mistral Medium 3.5

The MI355X catalog lists TP1 references for vLLM and SGLang. The upstream vLLM hardware reference is MI300X. The [measured recipes](../../../reports/mi355x-checkpoints.md) include vLLM TP1 and TP2 and SGLang TP2. Check KServe integration separately. [MI355X runtime evidence](../../../amd/inference/mi355x.md#mistral-sur-gfx950)

**December 9, 2026 update.** Upstream stable engine references are now **vLLM v0.35.0** (`4cc0dd4cb9`) and **SGLang v1.0.0** (`168f85b3a1`, strict flag validation and `--admin-api-key`) under mandatory KServe. Under live **Artificial Analysis Intelligence Index v5.0.2**, Mistral Medium 3.5 High remains **4.645**. B300 execution remains unmeasured. [December 9 serving review](serving.md#december-9-2026-engine-review-vllm-v0350--sglang-v100) · [December 9 refresh](../../../reports/dec-2026-engine-and-model-refresh.md)

**November 20, 2026 review (prior baseline).** Publisher FP8, NVIDIA mixed NVFP4 and the publisher EAGLE draft still match their pins. The NVIDIA repository uses a different HF serialization and chat template from the publisher’s native Mistral format. [November 20 engine and benchmark analysis](serving.md#november-20-release-and-benchmark-controls).

**As of 2026-10-15.** Dense 128B; 88 language layers, GQA, Pixtral vision; static FP8 export.

Mistral Medium 3.5 is a large dense multimodal model with a comparatively conventional GQA memory model. Its alternative checkpoint serializations require explicit download and storage accounting. [mistral-medium-3.5-CARD](https://huggingface.co/mistralai/Mistral-Medium-3.5-128B/blob/22b2b868a15677cfa6061277ed2f653d1349a9ab/README.md) [mistral-medium-3.5-CFG](https://huggingface.co/mistralai/Mistral-Medium-3.5-128B/raw/22b2b868a15677cfa6061277ed2f653d1349a9ab/config.json)

**Serving candidate.** KServe native FP8 target-only control. vLLM v0.34.0 NVIDIA mixed NVFP4 at TP4, then TP2, is a source-supported candidate. SGLang v0.5.23 mixed NVFP4 remains blocked by fused-projection lookup.

[Architecture](architecture.md) · [Precision and variants](precision.md) · [Serving decisions](serving.md) · [NVFP4 dossier](nvfp4.md) · [Sources](sources.md) · [Model catalog](../../../catalog/models.json)

## Architecture and serving implications

The dense language backbone uses GQA with full token-history KV in the inspected text configuration. Shared KV heads reduce cache requirements relative to an equal-query-head MHA layout, while retained history still grows with sequence length. The repository offers alternative checkpoint serializations; their file sizes must not be added as if both were required for one load. See [architecture and packaging](architecture.md) and [memory/precision accounting](precision.md).

## Practical identity

| Property | Value |
| --- | --- |
| Exact base repository | mistralai/Mistral-Medium-3.5-128B |
| NVFP4 variant (exporter) | nvidia/Mistral-Medium-3.5-128B-NVFP4 at `b8c66d2098edd8c9c26bde2b2ff41b5967e111ae`; 95,224,812,960 serialized bytes (0.713× FP8) |
| Native positional limit | 262,144 tokens |
| Initial TP candidate | Publisher FP8 example TP8. SGLang’s released cookbook selects TP2 for B300. NVIDIA mixed export on vLLM is a TP4 ×2 or TP2 ×4 qualification candidate |
| Base revision pin | `22b2b868a15677cfa6061277ed2f653d1349a9ab` |
| License scope | Modified MIT; revenue restriction in the publisher LICENSE file. NVFP4 export: card metadata `nvidia-open-model-license` vs body "governed by Mistral's Modified MIT"; no LICENSE file in the export (unresolved) |
| Verification level | Pinned cards, configs and index metadata rechecked; no model load or B300 benchmark |
| AA Intelligence Index v5.0.2 (third-party) | high: **4.645** (v5.0.1 `4.645`, v5.0 `null`). Not reproduced; not tied to this revision or any export. [Details](../../../reports/intelligence-index.md) [D09-AA-MODEL-MISTRAL-MEDIUM-3-5](https://artificialanalysis.ai/models/mistral-medium-3-5) |


The positional limit is not a promise of that many usable tokens under arbitrary batching, image load or cache precision. [mistral-medium-3.5-CARD](https://huggingface.co/mistralai/Mistral-Medium-3.5-128B/blob/22b2b868a15677cfa6061277ed2f653d1349a9ab/README.md) [mistral-medium-3.5-CFG](https://huggingface.co/mistralai/Mistral-Medium-3.5-128B/raw/22b2b868a15677cfa6061277ed2f653d1349a9ab/config.json)

## The most important unresolved checks

The NVIDIA export’s only published validation uses vLLM v0.21.0 on B200. vLLM v0.34.0 source handles fused projections in the mixed export. SGLang v0.5.23 source predicts a failure to resolve fused projections. Both findings require confirmation in the actual KServe image. Runtime memory, sustainable concurrency, the TP2/TP4 tradeoff and EAGLE acceptance on the mixed target still need B300 measurements. [Serving evidence](serving.md#november-20-release-and-benchmark-controls)

[Return to repository index](../../../README.md)

## Hugging Face README snapshots

These are unmodified README bytes fetched from immutable Hugging Face revisions on October 26. The publisher target, catalog exports and additional drafts/candidates remain distinct. Original relative links and images are preserved; use the pinned upstream view to resolve assets. Publisher benchmarks and launch examples retain their original scope, including older or development images. Apply the atlas serving assessment for KServe/B300. Upstream terms apply; copying a card does not qualify its model or configuration.

| Artifact | Local README | Pinned upstream README |
| --- | --- | --- |
| Publisher target: `mistralai/Mistral-Medium-3.5-128B` | [README](huggingface/README.md) | [22b2b868a156](https://huggingface.co/mistralai/Mistral-Medium-3.5-128B/blob/22b2b868a15677cfa6061277ed2f653d1349a9ab/README.md) |
| Additional artifact (separate compatibility scope): `mistralai/Mistral-Medium-3.5-128B-EAGLE` | [README](huggingface/additional/mistralai--Mistral-Medium-3.5-128B-EAGLE/README.md) | [d31694b0f55b](https://huggingface.co/mistralai/Mistral-Medium-3.5-128B-EAGLE/blob/d31694b0f55b51d4d962b5c3dbf0e03d1f019275/README.md) |
| Catalog variant `nvfp4` (NVIDIA mixed NVFP4/FP8 export; snapshot retrieved November 6): `nvidia/Mistral-Medium-3.5-128B-NVFP4` | [README](huggingface/additional/nvidia--Mistral-Medium-3.5-128B-NVFP4/README.md) | [b8c66d2098ed](https://huggingface.co/nvidia/Mistral-Medium-3.5-128B-NVFP4/blob/b8c66d2098edd8c9c26bde2b2ff41b5967e111ae/README.md) |

Revision, retrieval time and SHA-256 are recorded through each card’s source ID in [sources.json](../../../evidence/sources.json) and the [model catalog](../../../catalog/models.json).

**Byte-identity recheck, 2026-11-06T12:45:27Z:** the raw NVFP4 README at `b8c66d20` was fetched again: 9,839 bytes, SHA-256 `7bbf885d2e4fcb2418a3bcf16af9ac40b2d7ddf20e85a978206bc0c4bafeb764`, equal to the local copy; the Hub head still equals the pin. [mistral-medium-3.5-NV-NVFP4-CARD](https://huggingface.co/nvidia/Mistral-Medium-3.5-128B-NVFP4/raw/b8c66d2098edd8c9c26bde2b2ff41b5967e111ae/README.md) [mistral-medium-3.5-NV-NVFP4-API](https://huggingface.co/api/models/nvidia/Mistral-Medium-3.5-128B-NVFP4)
