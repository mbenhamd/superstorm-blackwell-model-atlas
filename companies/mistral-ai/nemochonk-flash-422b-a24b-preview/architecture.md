# NemoChonk Flash 422B A24B Preview architecture

## How do 92 sublayers form 52 Flash blocks?

![40 linear mixers and 12 sparse mixers start 52 blocks. 36 routed sublayers and four dense sublayers attach to their preceding mixers.](architecture-flow.svg)

Read the pinned [native parameters](https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview/blob/bc99044e7a0f40f04f349437a65aa4d4677124fc/params.json) together with the [vLLM parser](https://raw.githubusercontent.com/vllm-project/vllm/ef9f40679a9f1aaf1393b18fe13c320a0651b3b3/vllm/models/mistral/common/layer_pattern.py). The `hybrid_layer_pattern` has 92 symbols. An `M` starts a linear mixer and an asterisk starts an attention mixer. A following `E` adds a routed feed-forward sublayer and a dash adds a dense one. A mixer can also stand alone.

**Count the work.** 40 linear plus 12 attention mixers make 52 decoder blocks. Of those, 36 have MoE, four have dense feed-forward computation and 12 have no separate feed-forward sublayer. The optional draft has one layer with depth three and stays outside the target count. The first six symbols are `M-M-M*`. They form four blocks, with two dense feed-forwards and a standalone linear mixer before the first sparse attention mixer.

**One generated token.** The [GDP implementation](https://raw.githubusercontent.com/vllm-project/vllm/ef9f40679a9f1aaf1393b18fe13c320a0651b3b3/vllm/models/mistral/mistral5/nvidia/gdp.py) handles three Householder updates per configured mixer. Its recurrent state and convolution history persist across decode steps. The [sparse path](https://raw.githubusercontent.com/vllm-project/vllm/ef9f40679a9f1aaf1393b18fe13c320a0651b3b3/vllm/models/mistral/mistral5/nvidia/model.py) uses one KV head with 32 query heads and an index budget of 2,048. Selection limits the attention read set. It does not bound the stored historical index to 2,048 tokens. For a routed sublayer, ten experts are chosen from 512 and a shared expert also contributes. The chosen experts depend on the input.

## Further reading

**Vision input.** The [vision encoder configuration](https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview/blob/bc99044e7a0f40f04f349437a65aa4d4677124fc/params.json) specifies 30 layers, width 2,048, 16 heads and a patch size of 14. These layers are separate from the decoder schedule above. Check image token expansion against the processor and include vision workspace in peak rank memory.

[Architecture](architecture.md) · [Precision](precision.md) · [Serving](serving.md) · [Model catalog](../../../catalog/models.json) · [KServe configurations](../../../catalog/configurations.json) · [Measured recipes](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/tag/mi355x-results-2026-12-21-r2)
