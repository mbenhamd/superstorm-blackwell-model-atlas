# NemoChonk Nano 95B A7B Preview

Mistral calls this **Mistral 5 Nano Preview**. The [publisher card](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview/blob/9cd610c3f4de49ebdaed5ca745acee74757713d6/README.md) reports 95.2B total parameters and 6.7B active. The immutable [native configuration](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview/blob/9cd610c3f4de49ebdaed5ca745acee74757713d6/params.json) sets 1,048,576 positions. The 58.94 GiB of checkpoint files include headers. Confirm the Mistral 5 Ecosystem Open-Weight License at the [selected revision](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview/blob/9cd610c3f4de49ebdaed5ca745acee74757713d6/LICENSE.md).

| Question | Nano evidence |
|---|---|
| What gets loaded? | `mistralai/NemoChonk-Nano-95B-A7B-Preview` at `9cd610c3f4de49ebdaed5ca745acee74757713d6` |
| Which blocks retain state? | 32 Gated DeltaProduct mixers maintain recurrent state. 8 sparse attention mixers use indexed history. |
| How are experts selected? | Ten routed experts of 512, one shared expert and a 768-wide routed input |
| What is the starting width? | [NVIDIA recipe](https://raw.githubusercontent.com/vllm-project/vllm/ef9f40679a9f1aaf1393b18fe13c320a0651b3b3/recipes/models/mistralai/NemoChonk-Nano-95B-A7B-Preview.yaml) default TP1. The separate MI355X draft experiment uses TP2. |
| What is still unknown? | Packaged kernels, localized memory peaks, image handling, draft acceptance and KServe integration |

Compare [the other preview](../nemochonk-flash-422b-a24b-preview/README.md) using the [family comparison](../nemochonk/README.md). The image, GPU architecture and draft settings determine which paths can be tested.

[Architecture](architecture.md) · [Precision](precision.md) · [Serving](serving.md) · [Model catalog](../../../catalog/models.json) · [KServe configurations](../../../catalog/configurations.json) · [Measured recipes](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/tag/mi355x-results-2026-12-21-r2)
