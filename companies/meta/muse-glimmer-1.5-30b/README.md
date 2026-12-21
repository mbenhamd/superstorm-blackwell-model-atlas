# Muse Glimmer 1.5 30B

**December 18 release.** Meta’s [publisher card](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B/blob/4bc2b4050e6e7ea0d989131dbe55d7eb5b1a72aa/README.md) describes a dense model of approximately 29.6B parameters including the vision encoder. The [December 18 revision](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B/commit/4bc2b4050e6e7ea0d989131dbe55d7eb5b1a72aa) and [upstream recipe](https://raw.githubusercontent.com/vllm-project/vllm/ef9f40679a9f1aaf1393b18fe13c320a0651b3b3/recipes/models/meta-models/Muse-Glimmer-1.5-30B.yaml) identify the new release. Meta distributes eight repositories in its [1.5 collection](https://huggingface.co/api/collections/meta-models/muse-glimmer-15). The BF16 target is `meta-models/Muse-Glimmer-1.5-30B` at `4bc2b4050e6e7ea0d989131dbe55d7eb5b1a72aa`.

| Decision | [Original Glimmer](../muse-glimmer-30b/README.md) | [Glimmer 1.5 configuration](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B/blob/4bc2b4050e6e7ea0d989131dbe55d7eb5b1a72aa/config.json) |
|---|---|---|
| Text positions | 131,072 | 1,048,576, eight times the original |
| Attention | Three local layers for each global layer | Same 39 local and 13 global layers, 2,048-token local window |
| Multimodal checks | Original projector and position handling | Check IJ positions on non-square images and video compression ratio 4 |
| Speculation | Original companion | Matching 1.5 DFlash2 assistant for each weight format |

The public MI355X archive contains BF16 text runs at TP1, TP2 and TP4 with each engine. Those runs leave image and video behavior, quantized variants, long-context quality and draft acceptance open. Keep earlier Glimmer scores and assistants attached to the original release.

[Architecture](architecture.md) · [Precision](precision.md) · [Serving](serving.md) · [Model catalog](../../../catalog/models.json) · [KServe configurations](../../../catalog/configurations.json) · [Measured recipes](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/tag/mi355x-results-2026-12-21-r2)
