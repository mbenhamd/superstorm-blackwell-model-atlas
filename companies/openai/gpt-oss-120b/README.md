# gpt-oss-120b

**December 11, 2026 review.** OpenAI published `openai/gpt-oss-120b` on the Hugging Face Hub on 2025-08-04 under Apache-2.0 (with a one-paragraph `USAGE_POLICY`). The pinned revision `b5c939de8f754692c1647ca79fbf85e8c1e70f8a` (last modified 2025-08-26) holds three copies of the same weights: the Transformers-format checkpoint at the repository root (15 safetensors shards, `65,248,893,184` B), the reference-implementation checkpoint under `original/` (7 shards, `65,248,869,800` B) and a Metal checkpoint (`metal/model.bin`, `65,238,253,568` B). Both safetensors trees carry the same `65,248,815,744` B of tensor data (`60.77 GiB`, matching the paper's "60.8GiB"). The model is a 36-layer Mixture-of-Experts decoder with alternating 128-token sliding-window and full attention, learned attention sinks and MXFP4 expert weights. Stable **vLLM v0.35.0** (`4cc0dd4cb9`) registers `GptOssForCausalLM` and selects the FlashInfer TRT-LLM MXFP4 MoE kernel on the SM100 family, which includes B300 (SM103). Stable **SGLang v1.0.0** (`168f85b3a1`) registers the same class and defaults to `trtllm_mha` attention and the `flashinfer_mxfp4` MoE runner on SM100. `RedHatAI/gpt-oss-120b` (`252afde33cb4`) is recorded as variant `redhat`: every file except `README.md` has the same Git/LFS object ID as the OpenAI pin. All deployment candidates assume the mandatory KServe platform. [Serving analysis](serving.md).

**As of 2026-12-11.** 116.83B total parameters (card: "117B") / 5.13B active per token (card: "5.1B"; unembedding counted, embedding not); 36 layers (18 sliding `W=128` + 18 full); 64 query heads, 8 KV heads, `head_dim 64`; 128 experts, top-4, no shared expert; YaRN RoPE to 131,072 tokens; MXFP4 (E2M1 + UE8M0 per 32 elements) routed-expert weights, BF16 elsewhere; Harmony response format required.

[Architecture](architecture.md) · [Precision and variants](precision.md) · [Serving decisions](serving.md) · [Sources](sources.md) · [Model catalog](../../../catalog/models.json)

## Architecture and serving implications

The weight footprint is set by the experts and the cache footprint by the full-attention layers. Routed experts hold `114,661,785,600` of the `116,829,156,672` parameters (98.1%). They are stored as MXFP4: `57,330,892,800` B of packed E2M1 values plus `3,583,180,800` B of UE8M0 scales, 4.25 bits per parameter. Attention, router, embedding, unembedding, norms and expert biases stay BF16 (`4,334,742,144` B; `4,255,115,904` B excluding expert biases). The serialized checkpoint therefore fits one 288 GB B300 GPU. vLLM v0.35.0's TRT-LLM MXFP4 path pads the hidden dimension from 2880 to 3072 and the per-rank expert width to a multiple of 128, and casts the expert biases to FP32. That raises TP1 resident weights to about `70.84 GB` (`65.97 GiB`, derived), 24.6% of nominal HBM before KV cache, activations and CUDA graphs.

KV cache grows only in the 18 full-attention layers: `18 × 2 × 8 × 64 × 2 B = 36,864 B/token` in BF16. The 18 sliding layers are capped at 128 tokens, `4,718,592` B per sequence. A 131,072-token sequence therefore needs about `4.50 GiB` of BF16 KV, half the `9.0 GiB` it would need if every layer were full attention. vLLM v0.35.0 marks even-indexed layers as windowed (`layer_idx % 2 == 0`) and gives them a sliding-window KV manager. SGLang v1.0.0 reads `layer_types` and uses its hybrid SWA memory pool. Both keep the two cache groups separate. That makes eight independent TP1 replicas the first candidate on 8×B300, with TP2/TP4/TP8 as latency comparators. See [architecture](architecture.md), [precision](precision.md) and [serving](serving.md).

## Practical identity

| Property | Value |
| --- | --- |
| Exact base repository | `openai/gpt-oss-120b` |
| Base revision pin | `b5c939de8f754692c1647ca79fbf85e8c1e70f8a` (Hub `lastModified` 2025-08-26T17:25:03Z) |
| Redistribution | `RedHatAI/gpt-oss-120b` @ `252afde33cb4282bb9b6db1a1a05a8be9bd0a0ae`. Same objects for 36 of 37 files; only `README.md` differs. |
| Native positional limit | 131,072 tokens (`max_position_embeddings`; YaRN factor 32 over `original_max_position_embeddings` 4,096) |
| Serving weight set | Root `model-000{00..14}-of-00014.safetensors` (15 files, `65,248,893,184` B). `original/` is skipped by both engines' default `ignore_patterns` (vLLM `config/load.py:101`, SGLang `configs/load_config.py:145`). vLLM's safetensors download filter, which keeps only the index `weight_map` files, also excludes `metal/`. SGLang's handling of `metal/` was not traced. |
| Initial TP candidates | KServe + vLLM v0.35.0 TP1 (up to 8 replicas on 8×B300), target-only, then the `nvidia/gpt-oss-120b-Eagle3-v3` draft (`k=7`). SGLang v1.0.0 comparators: the TP1/TP2 source defaults (`trtllm_mha` + `flashinfer_mxfp4`) and the cookbook's B300 TP8 command (Triton attention + Triton BF16-dequantized MoE). |
| Response protocol | Harmony (`o200k_harmony` vocabulary, 201,088 tokens; channels `analysis` / `commentary` / `final`). vLLM: `--tool-call-parser openai --reasoning-parser openai_gptoss`. SGLang: `--tool-call-parser gpt-oss --reasoning-parser gpt-oss`. |
| License scope | Apache-2.0 (`LICENSE`, card front matter) plus `USAGE_POLICY` (201 B: comply with applicable law). The NVIDIA Eagle3 draft cards state that the drafts are governed by the NVIDIA Open Model License, and add Apache-2.0 as additional information (Hub `license: other`). The `lmsys` draft declares no license. |
| Verification level | Card, paper (arXiv v1), `config.json`, `original/config.json`, both indexes, all 22 safetensors headers (HTTP Range), file tree and engine sources inspected on 2026-12-11 UTC. No weight load or B300 execution. |
| AA Intelligence Index | v5.0.2, captured 2026-12-11: gpt-oss-120b (High) 3.820; gpt-oss-120b (Low) not scored (no non-null v5 component values). AA endpoint results, not tied to this revision, precision or engine. [AA record](../../../catalog/aa-intelligence-index.json) (source ID `gpt-oss-120b-AA-V502`) |

The 131,072-token limit is a configuration value. The paper states that YaRN extends the dense (full-attention) layers to 131,072 tokens. The sliding layers attend to a 128-position band (the current token and 127 previous tokens) at any context length. [gpt-oss-120b-CFG](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/config.json) · [gpt-oss-120b-PAPER](https://arxiv.org/abs/2508.10925)

## The most important unresolved checks

- **Resolved kernels on SM103 in the pinned images.** vLLM v0.35.0 auto-selects `FLASHINFER_TRTLLM_MXFP4_BF16` (MXFP4 weights, BF16 activations) on the SM100 family. Its B300 recipe adds `--quantization-config.moe.activation mxfp8`, which selects `FLASHINFER_TRTLLM_MXFP4_MXFP8`. SGLang v1.0.0 defaults to MXFP8 activations on the same FlashInfer kernel. Confirm the chosen backends from start-up logs or profiler traces on B300, and compare accuracy across the two activation precisions.
- **Attention-sink backend availability.** vLLM uses FlashInfer for sinks on SM10x only when TRT-LLM attention is not disabled (`--attention-config.use_trtllm_attention false` turns sink support off) and the TRT-LLM attention cubins are present (`flashinfer-cubin` package or `VLLM_HAS_FLASHINFER_CUBIN`) or downloadable from NVIDIA's artifactory at start-up. Otherwise selection falls through to FlashAttention, then Triton. Whether the v0.35.0 image ships the cubins is unverified. This matters for KServe pods without egress.
- **SGLang B300 cookbook command.** The cookbook's B300 rows (added by PR #28697) force `--attention-backend triton --moe-runner-backend triton`. In v1.0.0 that path dequantizes MXFP4 experts to BF16 at load: `30.58 GB` of BF16 expert weights per rank at TP8 (derived; experts only), against `8.66 GB` of padded MXFP4 expert weights for vLLM's TRT-LLM path. The PR gives no gpt-oss-specific reason. Test the source defaults against it before adopting either.
- **Draft choice and acceptance.** Three EAGLE3 drafts are referenced: `nvidia/gpt-oss-120b-Eagle3-v3` (vLLM recipe), `lmsys/EAGLE3-gpt-oss-120b-bf16` (SGLang cookbook text) and `nvidia/gpt-oss-120b-Eagle3` (SGLang command generator; redirects to `-long-context`). They differ in auxiliary layers, vocabulary and RoPE. Measure acceptance per engine on representative Harmony traffic. Publisher acceptance figures come from B200 runs and older engine versions.
- **Reasoning output on vLLM v0.35.0.** The in-tree recipe at the tag sets only `--tool-call-parser openai`. With no reasoning parser, `HarmonyParser` drops `analysis`-channel text. vLLM `main` and the live recipe site add `--reasoning-parser openai_gptoss`, which v0.35.0 already registers.

[Return to repository index](../../../README.md)

## Hugging Face README snapshots

The snapshots below were fetched on 2026-12-11 UTC at immutable revisions. Original relative links, publisher benchmarks and launch commands keep their upstream scope.

| Artifact | Local README | Pinned upstream README |
| --- | --- | --- |
| Publisher checkpoint: `openai/gpt-oss-120b` | [README](huggingface/README.md) | [b5c939de8f75](https://huggingface.co/openai/gpt-oss-120b/blob/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/README.md) |
| Redistribution with identical files except README: `RedHatAI/gpt-oss-120b` | [README](huggingface/redhat/README.md) | [252afde33cb4](https://huggingface.co/RedHatAI/gpt-oss-120b/blob/252afde33cb4282bb9b6db1a1a05a8be9bd0a0ae/README.md) |
| EAGLE3 draft (vLLM recipe): `nvidia/gpt-oss-120b-Eagle3-v3` | [README](huggingface/additional/nvidia--gpt-oss-120b-Eagle3-v3/README.md) | [975baaffe27c](https://huggingface.co/nvidia/gpt-oss-120b-Eagle3-v3/blob/975baaffe27cc031ba21ae370602735d8e3df052/README.md) |
| EAGLE3 draft (SGLang cookbook text): `lmsys/EAGLE3-gpt-oss-120b-bf16` | [README](huggingface/additional/lmsys--EAGLE3-gpt-oss-120b-bf16/README.md) | [21e624039fda](https://huggingface.co/lmsys/EAGLE3-gpt-oss-120b-bf16/blob/21e624039fdac60defaaa74344e03da5627a8678/README.md) |
| EAGLE3 draft (SGLang command generator, via redirect): `nvidia/gpt-oss-120b-Eagle3-long-context` | [README](huggingface/additional/nvidia--gpt-oss-120b-Eagle3-long-context/README.md) | [633caf45f312](https://huggingface.co/nvidia/gpt-oss-120b-Eagle3-long-context/blob/633caf45f31288cbb70ee237f7c939db707ecc94/README.md) |

Revisions, retrieval times and SHA-256 values are recorded in [sources.json](../../../evidence/sources.json) and the [model catalog](../../../catalog/models.json). README SHA-256 values:

- OpenAI: `92b0408cf5dce04e4c5e4e5f2be0361da710d3650baefd7d7519badd1c687919`
- Red Hat: `4170319fda1089f109f9d88d7af9b7095a8c41f5c1f2a99defd4f1089d8d9906`
- Eagle3-v3: `1beb5efdd7e6a9e45bbe8fe4a08f1bf191e2addc17462e05d36d6ade50db92ec`
- lmsys: `a65d6f351a62c776075f7285b906892a5cfabc4ca5471285cd9ce8f667bd2203`
- long-context: `d68f8d7ad37ad23cf424447dc5bae029f4217fe4b262fdc54ff30adb0a466fd5`
