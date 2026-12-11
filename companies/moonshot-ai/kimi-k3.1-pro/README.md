# Kimi K3.1 Pro

**December 9, 2026 update.** **Kimi K3.1 Pro graduated into both upstream stable engine releases:** vLLM **`v0.35.0`** (`4cc0dd4cb9`, `#66037` / `#66532` / `#65685` / `#66027` / `#68701`, registering `KimiK31ForConditionalGeneration` and GQA DSpark drafts) and SGLang **`v1.0.0`** (`168f85b3a1`, `KimiK31ForConditionalGeneration` with DSA indexer in `kimi_k3.py`). Under live **Artificial Analysis Intelligence Index v5.0.2**, Kimi K3.1 Pro (Max) scores **46.554** (`+0.101` vs v5.0.1 `46.453`). B300 KServe execution remains unmeasured. [December 9 refresh](../../../reports/dec-2026-engine-and-model-refresh.md)

**November 20, 2026 (prior baseline).** The native revision remains d9e99b07. NVIDIA now publishes a separate mixed NVFP4 checkpoint. Inferact’s non-preview DSpark is also available. Prior engine references were vLLM v0.34.0 and SGLang v0.5.23 under required KServe. [November 20 serving review](serving.md#november-20-engine-and-benchmark-review-historical-superseded-by-december-9-graduation-into-vllm-v0350-and-sglang-v100)

Moonshot describes K3.1 Pro as a post-trained Kimi K3. Each of the 24 gated MLA layers gains a DeepSeek Sparse Attention (DSA) indexer that selects up to 2,048 history tokens per query. The indexers add 120 BF16 tensors totaling 357,052,416 bytes. The other 497,220 tensor names have the same stored shapes and dtypes as native K3. Serving adds indexer computation and a cache for indexer keys. [kimi-k3.1-pro-CARD](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/blob/d9e99b0792a5e93b78ea9bea62a68167e36ddd9e/README.md) [kimi-k3.1-pro-CFG](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/raw/d9e99b0792a5e93b78ea9bea62a68167e36ddd9e/config.json) [Checkpoint comparison](architecture.md#memory-and-performance-consequences)

**First serving comparison.** Qualify native MXFP4 TP8 target-only on **vLLM `v0.35.0`** or **SGLang `v1.0.0`** under required KServe (both stable releases now include K3.1). Compare the NVIDIA mixed NVFP4 target separately on its exporter-documented images. [Precision evidence](precision.md)

[Architecture](architecture.md) · [Precision and variants](precision.md) · [Serving decisions](serving.md) · [Sources](sources.md) · [Model catalog](../../../catalog/models.json)

## What changed from Kimi K3

| Field | Kimi K3 (`f831ab66`) | Kimi K3.1 Pro (`d9e99b07`) | Serving consequence |
| --- | --- | --- | --- |
| Architecture class / `model_type` | `KimiK3ForConditionalGeneration` / `kimi_k3` | `KimiK31ForConditionalGeneration` / `kimi_k31` | Requires a new engine registry entry. K3 support does not load K3.1. |
| Full-attention layers | 24 gated MLA (dense over history) | Same 24 layers. `dsa_config` adds an indexer with 32 heads, head dim 128, no RoPE, top-k 2,048 and frequency 1 | Sparse MLA kernels plus an indexer-key cache. Per-token cache grows; per-step attention over long history is bounded by top-k. |
| Layers, KDA/MLA split, experts, latent dim, heads, vocabulary, context | 93; 69 KDA / 24 MLA; 896 routed / 16 active / 2 shared; 3,584; 96; 163,840; 1,048,576 | Identical | No change in weight-sharding topology |
| Attention-residual block size, SiTU constants | 12; 4.0 / 25.0 | Identical | Same activation contract |
| Quantization | compressed-tensors MXFP4 group 32, routed experts; `input_activations` null | Identical format. The ignore list now names router gate and latent projections, which K3 already stored in BF16 | Preserve the SiTU activation and verify the selected MoE kernel on the K3.1 build |
| Indexer tensors | none | 24 × 7,438,592 = 178,526,208 BF16 parameters × 2 B = 357,052,416 bytes | +0.023% serialized bytes |
| Vision tower, processor, tokenizer, chat encoder | MoonViT-V2 (401M per card) | Identical config and processor. Tokenizer model and encoder logic are unchanged | Same `kimi_k3` parsers |
| License | Kimi K3 License | Kimi K3.1-Pro License; only the title and attribution name differ | Same commercial thresholds |

[kimi-k3.1-pro-CFG](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/raw/d9e99b0792a5e93b78ea9bea62a68167e36ddd9e/config.json) [kimi-k3-CFG](https://huggingface.co/moonshotai/Kimi-K3/raw/f831ab66814297da540d832a5235f8e904f29d06/config.json) [kimi-k3.1-pro-INDEX](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/resolve/d9e99b0792a5e93b78ea9bea62a68167e36ddd9e/model.safetensors.index.json) [kimi-k3.1-pro-HDR-00004](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/resolve/d9e99b0792a5e93b78ea9bea62a68167e36ddd9e/model-00004-of-000096.safetensors) [kimi-k3.1-pro-LICENSE](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/blob/d9e99b0792a5e93b78ea9bea62a68167e36ddd9e/LICENSE)

## Practical identity

| Property | Value |
| --- | --- |
| Exact base repository | moonshotai/Kimi-K3.1-Pro |
| Configured positional limit | 1,048,576 tokens |
| Initial TP candidate | 8 |
| Base revision pin | `d9e99b0792a5e93b78ea9bea62a68167e36ddd9e` |
| Serialized tensor bytes (index) | 1,561,217,377,280 bytes (1,454.00 GiB) |
| License scope | Kimi K3.1-Pro License; pinned file reviewed |
| Verification level | Pinned card, configuration, license and index reviewed. November 20 comparison covers all 96 native shard headers in each version. GPU execution remains unmeasured. |
| AA Intelligence Index v5.0.2 (third-party) | max: **46.554** (v5.0.1 `46.453`, v5.0 `46.003`). AA weights link equals this repository; AA records no revision, precision or endpoint. Predecessor [Kimi K3](../kimi-k3/README.md) is scored separately. Not reproduced; not tied to this revision or any export. [Details](../../../reports/intelligence-index.md) [D09-AA-MODEL-KIMI-K3-1-PRO](https://artificialanalysis.ai/models/kimi-k3-1-pro) |

The positional limit is not a promise of usable concurrent context. KDA state slots, MLA-plus-indexer KV, draft caches and images each consume separate budgets. [kimi-k3.1-pro-CFG](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/raw/d9e99b0792a5e93b78ea9bea62a68167e36ddd9e/config.json)

## Release identity

Artificial Analysis lists release date 2026-10-23, 2.8T total / 104B active and "Open Weights (Commercial Use Restricted)". These are third-party metadata. The publisher card confirms 2.8T / 104B, and the LICENSE confirms commercial conditions. The Hub repository was created on 2026-11-02. The blog announces same-day API availability with weights "by Nov 4". The date therefore marks API launch, not weight publication. [AA-MODEL-KIMI-K3-1-PRO](https://artificialanalysis.ai/models/kimi-k3-1-pro) [kimi-k3.1-pro-API](https://huggingface.co/api/models/moonshotai/Kimi-K3.1-Pro) [kimi-k3.1-pro-BLOG](https://www.kimi.ai/blog/kimi-k3-1-pro)

## The most important unresolved checks

- Exact image-digest provenance for `vllm/vllm-openai:v0.35.0` (`sha256:626d4b15...`) and `lmsysorg/sglang:v1.0.0` vs `v1.0.0-runtime` (note Dec 1 vs Dec 4 Docker Hub timestamp divergence).
- DSA indexer and sparse-MLA kernel dispatch on SM103.
- Actual per-rank residency and KV/state capacity after load.
- Natural (not synthetic) draft acceptance for the target workload.
- Long-context quality under FP8 or NVFP4 KV and top-2048 selection.
- The unpublished base revision `535833b1` used to build the RadixArk draft.

[Return to repository index](../../../README.md)

## Hugging Face README snapshots

The first snapshots were retrieved November 6. November 20 adds the NVIDIA mixed export and the non-preview co-published DSpark cards. Original relative links and images are preserved; use the pinned upstream view to resolve assets. Publisher and author benchmarks retain their original scope. Upstream terms apply; copying a card does not qualify its model or configuration.

| Artifact | Local README | Pinned upstream README |
| --- | --- | --- |
| Publisher target: `moonshotai/Kimi-K3.1-Pro` | [README](huggingface/README.md) | [d9e99b0792a5](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/blob/d9e99b0792a5e93b78ea9bea62a68167e36ddd9e/README.md) |
| Additional artifact (vLLM recipe draft, preview): `Inferact/Kimi-K3.1-Pro-DSpark-preview` | [README](huggingface/additional/Inferact--Kimi-K3.1-Pro-DSpark-preview/README.md) | [6a2ef20a05ef](https://huggingface.co/Inferact/Kimi-K3.1-Pro-DSpark-preview/blob/6a2ef20a05efe88aabbf9ecaa12d020c3b0edf94/README.md) |
| Additional artifact (SGLang cookbook draft, preview): `RadixArk/Kimi-K3.1-Dflash2-Preview` | [README](huggingface/additional/RadixArk--Kimi-K3.1-Dflash2-Preview/README.md) | [ea257b38a8ee](https://huggingface.co/RadixArk/Kimi-K3.1-Dflash2-Preview/blob/ea257b38a8ee755b65287bb8ccd0938b519ce26b/README.md) |
| Additional artifact (third-party draft): `LithosAI/Kimi-K3.1-Pro-DSpark` | [README](huggingface/additional/LithosAI--Kimi-K3.1-Pro-DSpark/README.md) | [d791d217d1cc](https://huggingface.co/LithosAI/Kimi-K3.1-Pro-DSpark/blob/d791d217d1cc679e07877721761bfcc09d70d514/README.md) |
| Target export `nvidia/Kimi-K3.1-Pro-NVFP4` | [README](huggingface/nvfp4/README.md) | [3af0462972c9](https://huggingface.co/nvidia/Kimi-K3.1-Pro-NVFP4/blob/3af0462972c9cc07e5ba6e0867b44f961ce95e9b/README.md) |
| Additional DSpark publication `Inferact/Kimi-K3.1-Pro-DSpark` | [README](huggingface/additional/Inferact--Kimi-K3.1-Pro-DSpark/README.md) | [50f5a10c9385](https://huggingface.co/Inferact/Kimi-K3.1-Pro-DSpark/blob/50f5a10c9385fb9a225c534dda8f7a1f5ae87110/README.md) |
| Additional DSpark publication `RedHatAI/Kimi-K3.1-Pro-DSpark` | [README](huggingface/additional/RedHatAI--Kimi-K3.1-Pro-DSpark/README.md) | [fdb8bdea778a](https://huggingface.co/RedHatAI/Kimi-K3.1-Pro-DSpark/blob/fdb8bdea778a5260a9d9fbc7811044de46433959/README.md) |

**December 11 recheck of `RedHatAI/Kimi-K3.1-Pro-DSpark`.** The Hub head moved to [`85e6bc6c2db3`](https://huggingface.co/RedHatAI/Kimi-K3.1-Pro-DSpark/blob/85e6bc6c2db3cbece1c2ab093c285f00c2fc4b70/README.md) on 2026-12-09. The complete-tree comparison shows a README-only change: it adds a Training section with a Speculators configuration (verifier `moonshotai/Kimi-K3.1-Pro`, feature layers `[76, 80, 84, 88, 92]`, block 7). The serialized `config.json`, unchanged, names the verifier `Inferact/Kimi-K3.1-Pro` with the same layers and block size. `model.safetensors`, `config.json` and `config.py` keep their object IDs and remain identical to `Inferact/Kimi-K3.1-Pro-DSpark@50f5a10c9385`. The snapshot above stays at the reviewed pin. Both the pinned and the head README load the Inferact repository name in their vLLM example. A deployment that names the Red Hat repository would load the same draft tensors; its revision is pinned separately. [D11-REDHATAI-KIMI-K31-PRO-DSPARK-RECHECK](https://huggingface.co/api/models/RedHatAI/Kimi-K3.1-Pro-DSpark/tree/85e6bc6c2db3cbece1c2ab093c285f00c2fc4b70?recursive=true&expand=false)

Revision, retrieval time and SHA-256 are recorded through each card's source ID in [sources.json](../../../evidence/sources.json) and the [model catalog](../../../catalog/models.json).
