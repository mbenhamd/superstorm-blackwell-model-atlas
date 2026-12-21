# Inkling · LightSeek MXFP4

The [LightSeek card](https://huggingface.co/lightseekorg/Inkling-MXFP4/blob/bc3fdef230dd1432e8ae769159c16d893d3020ed/README.md) identifies the base as Thinking Machines Inkling. This is a separate release from [Inkling 2 Mini](../inkling-2-mini/README.md). The [export configuration](https://huggingface.co/lightseekorg/Inkling-MXFP4/blob/bc3fdef230dd1432e8ae769159c16d893d3020ed/config.json) lists 66 language layers with 55 local layers, a 512-token window and short convolutions. Six of 256 routed experts are selected per token, alongside two shared experts. Check the attention and convolution states separately.

**Storage.** Quark targets the routed experts. The file set includes an adapter and MTP weights. The 527.3 GiB serialized total alone cannot establish residency. Inspect the selected loader and measure the peak for each rank. Do not copy Mini’s loop schedule or its projected KV budget.

**KServe comparison.** The [MI355X references](../../../amd/inference/mi355x.md) propose vLLM and SGLang TP4. Qualify target-only text, then check image and audio handling separately. Match the exact [results archive](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/tag/mi355x-results-2026-12-21-r2) by repository, revision and launch identity. The publisher’s TokenSpeed instructions do not validate either KServe integration.
