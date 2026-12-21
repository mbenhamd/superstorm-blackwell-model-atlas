# NemoChonk Nano and Flash on MI355X

| Property | [NemoChonk Nano 95B A7B Preview](../nemochonk-nano-95b-a7b-preview/README.md) | [NemoChonk Flash 422B A24B Preview](../nemochonk-flash-422b-a24b-preview/README.md) |
|---|---:|---:|
| Publisher total / active parameters | 95.2B / 6.7B | 422.1B / 24.1B |
| Raw sublayers / decoder blocks | 72 / 40 | 92 / 52 |
| GDP / sparse MQA mixers | 32 / 8 | 40 / 12 |
| Dense / expert sublayers | 4 / 28 | 4 / 36 |
| Upstream vLLM default on B300 | TP1 | TP4 |
| Separate MI355X vLLM proposal | TP2 | TP4 |

The [native pattern parser](https://raw.githubusercontent.com/vllm-project/vllm/ef9f40679a9f1aaf1393b18fe13c320a0651b3b3/vllm/models/mistral/common/layer_pattern.py) groups a mixer and its optional feed-forward sublayer. The [Nano](https://raw.githubusercontent.com/vllm-project/vllm/ef9f40679a9f1aaf1393b18fe13c320a0651b3b3/recipes/models/mistralai/NemoChonk-Nano-95B-A7B-Preview.yaml) and [Flash](https://raw.githubusercontent.com/vllm-project/vllm/ef9f40679a9f1aaf1393b18fe13c320a0651b3b3/recipes/models/mistralai/NemoChonk-Flash-422B-A24B-Preview.yaml) recipes require development builds. Each target has a separate architecture diagram and a pair of KServe candidates in the [configuration catalog](../../../catalog/configurations.json).


Both preview configurations declare 512 routed experts and select ten per token. They set `moe.experts_fake_quant` to `mxfp4`. The [Nano parameters](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview/blob/9cd610c3f4de49ebdaed5ca745acee74757713d6/params.json) additionally configure FP8 E4M3 weights and dynamic FP8 E4M3 activations with 1 × 32 blocks and UE8M0 scales. The flags select attention projections and the indexer query projection and exclude `kv_a`. The [Flash parameters](https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview/blob/bc99044e7a0f40f04f349437a65aa4d4677124fc/params.json) omit the corresponding top-level quantization object. Training precision alone cannot resolve the stored trunk format.

| Sample from layer 12, expert 0, w1 | Logical input | U8 weight shape | U8 scale shape |
|---|---:|---:|---:|
| [mistralai/NemoChonk-Nano-95B-A7B-Preview](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview/blob/9cd610c3f4de49ebdaed5ca745acee74757713d6/README.md) | 768 | 4,096 × 384 | 4,096 × 24 |
| [mistralai/NemoChonk-Flash-422B-A24B-Preview](https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview/blob/bc99044e7a0f40f04f349437a65aa4d4677124fc/README.md) | 1,536 | 7,168 × 768 | 7,168 × 48 |

For both samples the stored width is half the configured latent width. One scale byte spans 32 logical values. This supports packed four-bit storage for the sampled projection. The exact byte ranges and hashes are in the [source registry](../../../evidence/sources.json) under `MI355-D21-NEMO-NANO-HEADER` and `MI355-D21-NEMO-FLASH-HEADER`. The [lock](../../../evidence/upstreams.lock.json) names the projection and scale. The sample cannot establish the format of every tensor or which kernel a binary dispatches.

In those same headers, the stored layer 12 attention projections `wq`, `wk`, `wv` and `wo` are **BF16** in both models. Nano also stores an F32 `wq.qscale_weight` array of shape 4,096 × 96 alongside its 4,096 × 3,072 query weight. The 32-to-one width ratio agrees with the configured block width. A configuration flag, a serialized tensor dtype and the precision executed by the GPU answer different questions. Verify any conversions at load time and the selected kernels in the exact build.

Start with target-only decode on the same weights and compare MTP3 at fixed width. Check actual acceptance, output agreement, tool parsing, cache precision and per-rank peaks. The [vLLM proposal](https://github.com/vllm-project/vllm/pull/75400) discusses Nano TP2 and Flash TP4. The [SGLang ROCm proposal](https://github.com/sgl-project/sglang/pull/59396) concerns a short Flash probe and depends on a [separate loader](https://github.com/sgl-project/sglang/pull/59290). All three were open at the December 21 check. Neither the source references nor a separately built laboratory image establish KServe readiness.

[Checkpoint index](../../../reports/mi355x-checkpoints.md) · [KServe controls](../../../amd/inference/mi355x.md)
