# Amazon Ergo MXFP4 on MI355X

The [pinned configuration](https://huggingface.co/Amazon-FMR/Ergo/blob/6c3135eb42c8ef2ae46eb693e1a503f57432ff26/config.json) specifies 64 layers, global attention every fourth layer, a 512-token local window, eight KV heads of width 128, and eight selected experts out of 256. The [publisher card](https://huggingface.co/Amazon-FMR/Ergo/blob/6c3135eb42c8ef2ae46eb693e1a503f57432ff26/README.md) distinguishes this export from BF16 and MXFP8.

The [SGLang ROCm override](https://raw.githubusercontent.com/sgl-project/sglang/ce02f5d0b64dac5766847a537df5bef2680aeedf/python/sglang/srt/arg_groups/model_overrides/ergo.py) checks for gfx950, MXFP4 checkpoint metadata, BF16 activations and the AITER expert backend. Selecting a quantization flag on a different export cannot satisfy the checkpoint check. The vLLM reference requests FP8 KV with a sliding-window exception. Confirm the actual cache and tool adapter before comparing the two under KServe.

**Conditional KV estimate.** At 163,840 tokens, assume 16 global and 48 windowed layers with no sharing, BF16 keys and values and fully reclaimed local windows. The payload per full sequence is `2 × 8 × 128 × 2 × (16 × 163840 + 48 × 512)` bytes, or 10.09375 GiB across the replica. Perfect four-way sharding would leave 2.5234375 GiB per rank per sequence. At 32 full sequences this reaches 80.75 GiB per rank before paging, graphs and workspace. Check whether the runtime actually reclaims local blocks and shards the cache as assumed. A sequence cap alone does not reserve the required bytes.

[Checkpoint index](../../../reports/mi355x-checkpoints.md) · [KServe controls](../../../amd/inference/mi355x.md)
