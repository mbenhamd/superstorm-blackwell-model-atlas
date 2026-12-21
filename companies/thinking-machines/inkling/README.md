# Inkling · LightSeek MXFP4

The [LightSeek card](https://huggingface.co/lightseekorg/Inkling-MXFP4/blob/bc3fdef230dd1432e8ae769159c16d893d3020ed/README.md) identifies the base as Thinking Machines Inkling. This is a separate release from [Inkling 2 Mini](../inkling-2-mini/README.md). The [export configuration](https://huggingface.co/lightseekorg/Inkling-MXFP4/blob/bc3fdef230dd1432e8ae769159c16d893d3020ed/config.json) lists 66 language layers with 55 local layers, a 512-token window and short convolutions. Six of 256 routed experts are selected per token, alongside two shared experts. Check the attention and convolution states separately.

**Storage.** Quark targets the routed experts. The file set includes an adapter and MTP weights. The 527.3 GiB serialized total alone cannot establish residency. Inspect the selected loader and measure the peak for each rank. Do not copy Mini’s loop schedule or its projected KV budget.

**KServe comparison.** The [MI355X references](../../../amd/inference/mi355x.md) propose vLLM and SGLang TP4. Qualify target-only text, then check image and audio handling separately. Match the exact [results archive](../../../reports/mi355x-checkpoints.md#reading-the-results-on-another-computer) by repository, revision and launch identity. The publisher’s TokenSpeed instructions do not validate either KServe integration.

## Active parameters and expert storage

The [original Inkling card](https://huggingface.co/thinkingmachines/Inkling/raw/828496eeae4c243ff1a22f7f28ff83694f2f7bc9/README.md) reports **975B total and 41B active**. The [base configuration](https://huggingface.co/thinkingmachines/Inkling/raw/828496eeae4c243ff1a22f7f28ff83694f2f7bc9/config.json) agrees with the export on target dimensions. This supports a family-level comparison. The exporter identifies the parent repository without specifying an exact parent weight revision. Local attention uses 64 query and 16 KV heads, global attention uses 64 and eight. Both use a head width of 128.

The [main shard headers](https://huggingface.co/lightseekorg/Inkling-MXFP4/resolve/bc3fdef230dd1432e8ae769159c16d893d3020ed/model-00001-of-00108.safetensors) show an exception to the MXFP4 shorthand. The two routed expert matrices at zero-based layer 2 are BF16. The other 63 MoE layers use packed U8 storage with scales. The check covered the 108 numbered files and excluded the separate adapter and MTP files. The [evidence registry](../../../evidence/sources.json) records the header digest under `INKLING-MX-HEADERS`. Activation precision and kernel dispatch still require runtime evidence.
