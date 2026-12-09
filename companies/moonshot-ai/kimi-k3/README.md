# Kimi K3

**December 9, 2026 update.** Upstream stable engine references are now **vLLM v0.35.0** (`4cc0dd4cb9`) and **SGLang v1.0.0** (`168f85b3a1`, changing hybrid checkpoint default to `--hybrid-cache-checkpoints-level 2` under `#49886` and requiring `--admin-api-key`) under mandatory KServe. Under live **Artificial Analysis Intelligence Index v5.0.2**, Kimi K3 Low remains **17.419** and Max remains **null** (deprecated on AA to `kimi-k3-1-pro`, **46.554**). B300 execution remains unmeasured. [December 9 serving review](serving.md#december-9-2026-engine-review-vllm-v0350--sglang-v100) · [December 9 refresh](../../../reports/dec-2026-engine-and-model-refresh.md)

**November 20, 2026 (prior baseline).** The native checkpoint’s head now adds a README link to K3.1. The weight objects and configuration match the retained K3 pin. Prior engine references were vLLM v0.34.0 and SGLang v0.5.23 under required KServe. [November 20 serving review](serving.md#november-20-engine-and-benchmark-review)

**Reverified 2026-10-16 (UTC).** Publisher reports 2.8T total / 104B active; hybrid KDA + gated MLA; latent MoE. The publisher and NVIDIA heads matched their pins on that date. [Publisher identity](https://huggingface.co/api/models/moonshotai/Kimi-K3), [NVIDIA identity](https://huggingface.co/api/models/nvidia/Kimi-K3-NVFP4).

Treat K3 as a large hybrid system, not as a conventional trillion-parameter Transformer with a smaller file format. The ordinary release is already a low-precision, quantization-aware-trained artifact. The NVIDIA NVFP4 release is a different mixed-format artifact with a different loading and kernel contract. [kimi-k3-CARD](https://huggingface.co/moonshotai/Kimi-K3/blob/f831ab66814297da540d832a5235f8e904f29d06/README.md) [kimi-k3-CFG](https://huggingface.co/moonshotai/Kimi-K3/raw/f831ab66814297da540d832a5235f8e904f29d06/config.json)

**First serving comparison.** Use native MXFP4 TP8 target-only as the KServe control. Compare the vLLM RedHat compressed-tensors NVFP4 recipe and the SGLang NVIDIA ModelOpt NVFP4 recipe with the same inputs, caches and request limits. The concrete RedHat FP8-BLOCK weights exceed this node’s advertised HBM. [Precision evidence](precision.md)

Native MXFP4 already makes single-node weight storage plausible; NVIDIA NVFP4 is a separate option. The [precision report](precision.md) separates checkpoint bytes from residency, and the [serving report](serving.md) explains why the published AgentX throughput figures do not measure fresh output-token capacity or this NVIDIA export.

[Architecture](architecture.md) · [Precision and variants](precision.md) · [Serving decisions](serving.md) · [Sources](sources.md) · [Model catalog](../../../catalog/models.json)

## Architecture and serving implications

KDA layers maintain recurrent state, gated MLA layers retain compressed token history, and latent MoE layers execute routed and shared expert computation. The complete expert set remains part of weight storage. Optional DSpark adds a distinct target/draft compatibility contract and additional state. See [architecture](architecture.md), [precision and residency](precision.md) and [DSpark integration](dspark.md).

## Practical identity

| Property | Value |
| --- | --- |
| Exact base repository | moonshotai/Kimi-K3 |
| Configured positional limit | 1,048,576 tokens |
| Initial TP candidate | 8 |
| Base revision pin | `f831ab66814297da540d832a5235f8e904f29d06` |
| License scope | Kimi K3 License; pinned file reviewed |
| Verification level | Immutable publisher card/config/license retrieved; no local GPU load or benchmark |
| AA Intelligence Index v5.0.2 (third-party) | low: **17.419** (v5.0.1 `17.419`, v5.0 `17.419`); max: **null** (v5.0.1 `null`, v5.0 `null`). Null means incomplete AA coverage. The highest published variant is Low; AA publishes no Max composite, and no captured AA page carries a Kimi K3 release-level index. AA marks the release deprecated (successor `kimi-k3-1-pro`). [Kimi K3.1 Pro](../kimi-k3.1-pro/README.md) is a separate catalog family (**46.554** in v5.0.2); its score is not substituted. Not reproduced; not tied to this revision or any export. [Details](../../../reports/intelligence-index.md) [D09-AA-MODEL-KIMI-K3-LOW](https://artificialanalysis.ai/models/kimi-k3-low) [AA-MODEL-KIMI-K3](https://artificialanalysis.ai/models/kimi-k3) |


The positional limit is not a promise of that many usable tokens under arbitrary batching, image load or cache precision. [kimi-k3-CARD](https://huggingface.co/moonshotai/Kimi-K3/blob/f831ab66814297da540d832a5235f8e904f29d06/README.md) [kimi-k3-CFG](https://huggingface.co/moonshotai/Kimi-K3/raw/f831ab66814297da540d832a5235f8e904f29d06/config.json)

## The most important unresolved checks

Exact B300 SXM6-AC OEM topology; per-rank residency of the two NVFP4 exports; exact installed-image ancestry of mixed-format fixes; maximum safe long-context concurrency; native-versus-NVFP4 quality for the target tool/language distribution; actual DSpark acceptance for the target workload.

[Return to repository index](../../../README.md)

For the speculative integration and current development-image caveats, see [DSpark and state sizing](dspark.md).

## Hugging Face README snapshots

The additional November 20 rows link the newly inspected, revision-pinned publisher files.

These are unmodified README bytes fetched from immutable Hugging Face revisions on October 26 and November 20. The publisher target, catalog exports and additional drafts/candidates remain distinct. Original relative links and images are preserved; use the pinned upstream view to resolve assets. Publisher benchmarks and launch examples retain their original scope, including older or development images. Apply the atlas serving assessment for KServe/B300. Upstream terms apply; copying a card does not qualify its model or configuration.

| Artifact | Local README | Pinned upstream README |
| --- | --- | --- |
| Publisher target: `moonshotai/Kimi-K3` | [README](huggingface/README.md) | [f831ab668142](https://huggingface.co/moonshotai/Kimi-K3/blob/f831ab66814297da540d832a5235f8e904f29d06/README.md) |
| Catalog export: nvfp4: `nvidia/Kimi-K3-NVFP4` | [README](huggingface/nvfp4/README.md) | [b2428a0b83a8](https://huggingface.co/nvidia/Kimi-K3-NVFP4/blob/b2428a0b83a8b712ff2e1a8448a103d4175341f1/README.md) |
| Additional artifact (separate compatibility scope): `Inferact/Kimi-K3-DSpark` | [README](huggingface/additional/Inferact--Kimi-K3-DSpark/README.md) | [cf6b8244620e](https://huggingface.co/Inferact/Kimi-K3-DSpark/blob/cf6b8244620e7ea4b0651d214f28e89eac75bed6/README.md) |
| Additional artifact (separate compatibility scope): `RadixArk/Kimi-K3-DSpark` | [README](huggingface/additional/RadixArk--Kimi-K3-DSpark/README.md) | [3c5bac301d9c](https://huggingface.co/RadixArk/Kimi-K3-DSpark/blob/3c5bac301d9cf392706189d82ed947feca6c2f0f/README.md) |
| Additional artifact (separate compatibility scope): `modal-labs/Kimi-K3-DFlash` | [README](huggingface/additional/modal-labs--Kimi-K3-DFlash/README.md) | [c192d15a4340](https://huggingface.co/modal-labs/Kimi-K3-DFlash/blob/c192d15a43407bf758b5ae0880d5c72052fef1de/README.md) |
| Target export `RedHatAI/Kimi-K3-NVFP4` | [README](huggingface/nvfp4-redhat/README.md) | [13fd4e58db6a](https://huggingface.co/RedHatAI/Kimi-K3-NVFP4/blob/13fd4e58db6abe84bd75aecd055b7e18057cf607/README.md) |
| Target export `RedHatAI/Kimi-K3-FP8-BLOCK` | [README](huggingface/fp8-block/README.md) | [6409c37cf440](https://huggingface.co/RedHatAI/Kimi-K3-FP8-BLOCK/blob/6409c37cf440abeb76f0b44ab4fb7db8c8bccb4b/README.md) |
| Additional DSpark publication `RedHatAI/Kimi-K3-speculator.dspark` | [README](huggingface/additional/RedHatAI--Kimi-K3-speculator.dspark/README.md) | [38a88101e0d4](https://huggingface.co/RedHatAI/Kimi-K3-speculator.dspark/blob/38a88101e0d46bb22134b9da340f381b954d40d4/README.md) |

Revision, retrieval time and SHA-256 are recorded through each card’s source ID in [sources.json](../../../evidence/sources.json) and the [model catalog](../../../catalog/models.json). The hypothetical all-FP8 Kimi entry has no verified repository or README.
