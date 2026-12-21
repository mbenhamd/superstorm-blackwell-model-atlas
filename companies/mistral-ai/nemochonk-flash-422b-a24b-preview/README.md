# NemoChonk Flash 422B A24B Preview

Mistral calls this **Mistral 5 Flash Preview**. The [publisher card](https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview/blob/bc99044e7a0f40f04f349437a65aa4d4677124fc/README.md) reports 422.1B total parameters and 24.1B active. The immutable [native configuration](https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview/blob/bc99044e7a0f40f04f349437a65aa4d4677124fc/params.json) sets 1,048,576 positions. The 240.53 GiB of checkpoint files include headers. Confirm the Mistral 5 Ecosystem Open-Weight License at the [selected revision](https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview/blob/bc99044e7a0f40f04f349437a65aa4d4677124fc/LICENSE.md).

| Question | Flash evidence |
|---|---|
| What gets loaded? | `mistralai/NemoChonk-Flash-422B-A24B-Preview` at `bc99044e7a0f40f04f349437a65aa4d4677124fc` |
| Which blocks retain state? | 40 Gated DeltaProduct mixers maintain recurrent state. 12 sparse attention mixers use indexed history. |
| How are experts selected? | Ten routed experts of 512, one shared expert and a 1,536-wide routed input |
| What is the starting width? | [NVIDIA recipe](https://raw.githubusercontent.com/vllm-project/vllm/ef9f40679a9f1aaf1393b18fe13c320a0651b3b3/recipes/models/mistralai/NemoChonk-Flash-422B-A24B-Preview.yaml) default TP4. The separate MI355X draft experiment uses TP4. |
| What is still unknown? | Packaged kernels, localized memory peaks, image handling, draft acceptance and KServe integration |

Compare [the other preview](../nemochonk-nano-95b-a7b-preview/README.md) using the [family comparison](../nemochonk/README.md). The image, GPU architecture and draft settings determine which paths can be tested.

[Architecture](architecture.md) · [Precision](precision.md) · [Serving](serving.md) · [Model catalog](../../../catalog/models.json) · [KServe configurations](../../../catalog/configurations.json) · [Measured recipes](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/tag/mi355x-results-2026-12-21-r2)
