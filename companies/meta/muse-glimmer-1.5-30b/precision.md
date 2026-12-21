# Glimmer 1.5 exports and assistants

Each row identifies a repository in the [publisher collection](https://huggingface.co/api/collections/meta-models/muse-glimmer-15). GiB sums the pinned safetensors files including headers. Assistant bytes are separate. The [publisher guide](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B/raw/4bc2b4050e6e7ea0d989131dbe55d7eb5b1a72aa/GETTING_STARTED.md) gives supported pairings.

| Repository | Role | File GiB | Immutable revision |
|---|---|---:|---|
| [Muse-Glimmer-1.5-30B](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B/tree/4bc2b4050e6e7ea0d989131dbe55d7eb5b1a72aa) | target | 55.463 | `4bc2b4050e6e7ea0d989131dbe55d7eb5b1a72aa` |
| [Muse-Glimmer-1.5-30B-INT4](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-INT4/tree/a40eef960bfbb0afd41ced4ba1fc168f46d968bf) | target | 14.920 | `a40eef960bfbb0afd41ced4ba1fc168f46d968bf` |
| [Muse-Glimmer-1.5-30B-NVFP4](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-NVFP4/tree/10be8b0abc62ea899ac715f7d9ad29517b203604) | target | 16.206 | `10be8b0abc62ea899ac715f7d9ad29517b203604` |
| [Muse-Glimmer-1.5-30B-GGUF](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-GGUF/tree/916bf4e6737f6e99751310a7d4c569f21da516aa) | packaged | See files | `916bf4e6737f6e99751310a7d4c569f21da516aa` |
| [Muse-Glimmer-1.5-30B-INT4-assistant](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-INT4-assistant/tree/1966a87abdb368b106ae19d1382667ecf6d0b928) | assistant | 1.630 | `1966a87abdb368b106ae19d1382667ecf6d0b928` |
| [Muse-Glimmer-1.5-30B-NVFP4-assistant](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-NVFP4-assistant/tree/29586efd3008f8df8f0c6fd573ec283e3cd85e43) | assistant | 1.742 | `29586efd3008f8df8f0c6fd573ec283e3cd85e43` |
| [Muse-Glimmer-1.5-30B-assistant](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-assistant/tree/f8417c127ef82fd30337acd210ea2a89c9f9f65c) | assistant | 5.164 | `f8417c127ef82fd30337acd210ea2a89c9f9f65c` |
| [Muse-Glimmer-1.5-30B-ExecuTorch](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-ExecuTorch/tree/e290bb1556dce9ffc4d90b19ee819ea3b5ad89f9) | packaged | See files | `e290bb1556dce9ffc4d90b19ee819ea3b5ad89f9` |

**BF16.** Use the base repository as the reference target. Its optional assistant has no precision suffix. The [configuration](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B/blob/4bc2b4050e6e7ea0d989131dbe55d7eb5b1a72aa/config.json) declares BF16. The 55.463 GiB file footprint excludes auxiliary runtime buffers and the assistant.

**NVFP4.** The [ModelOpt export](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-NVFP4/blob/10be8b0abc62ea899ac715f7d9ad29517b203604/config.json) declares mixed precision. The [publisher card](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B/blob/4bc2b4050e6e7ea0d989131dbe55d7eb5b1a72aa/README.md) distinguishes FP4 activations for feed-forward operations from BF16 activations on attention projections and the output head. The perception encoder uses a mix of NVFP4 and MXFP8. Pair with the NVFP4 assistant, which uses weight-only four-bit projections. Verify the per-module loader and CUDA kernels before comparing performance.

**INT4.** The [packed export](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-INT4/blob/a40eef960bfbb0afd41ced4ba1fc168f46d968bf/config.json) uses `fractional_q4`. Its group-256 weight scheme and matching assistant require a compatible loader or converter. A generic four-bit option does not establish support.

**Other packages.** The GGUF repository contains separate target, vision projector and draft files. ExecuTorch supplies platform-specific programs and tensor data. Adding files across platform directories would misstate the size of one deployment. These two packages are distribution references outside the KServe engine comparison.

[Architecture](architecture.md) · [Precision](precision.md) · [Serving](serving.md) · [Model catalog](../../../catalog/models.json) · [KServe configurations](../../../catalog/configurations.json) · [Measured recipes](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/tag/mi355x-results-2026-12-21-r2)
