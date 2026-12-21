# December 21 · Model releases and serving paths

[Muse Glimmer 1.5 30B](../companies/meta/muse-glimmer-1.5-30b/README.md) · [NemoChonk Nano 95B A7B Preview](../companies/mistral-ai/nemochonk-nano-95b-a7b-preview/README.md) · [NemoChonk Flash 422B A24B Preview](../companies/mistral-ai/nemochonk-flash-422b-a24b-preview/README.md)

## Choose the checkpoint first

| Target | B300 KServe starting comparison | MI355X qualification boundary | What can go wrong |
|---|---|---|---|
| Meta Muse Glimmer 1.5 30B | BF16 and NVFP4, TP1, each alone and with its own DFlash2 assistant | BF16 text at TP1, TP2 and TP4 with each engine | A 1.0-compatible loader can mishandle spatial coordinates. A CUDA NVFP4 recipe does not qualify ROCm. |
| Mistral 5 NemoChonk Nano | TP1 target only, then MTP3 | Separate vLLM ROCm port at TP2 | Draft acceptance can vary by build. Distinguish quantization settings from tensor storage. |
| Mistral 5 NemoChonk Flash | TP4 target only, then MTP3 | Separate vLLM ROCm port at TP4. SGLang evidence is a short Flash probe. | Do not assume a compiled sparse kernel is present or assume parity with Nano. |

The B300 widths are unmeasured comparison controls. Follow the [consolidated configurations](../catalog/configurations.json) for exact arguments and Linux amd64 image digests. The [MI355X snapshot](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/tag/mi355x-results-2026-12-21-r2) preserves launch files separately. The source-only AMD references and the images used by the experiments differ.

## Engine checks

GitHub selected [vLLM 0.35.0](https://github.com/vllm-project/vllm/releases/tag/v0.35.0), [SGLang 1.0.0](https://github.com/sgl-project/sglang/releases/tag/v1.0.0) and [KServe 0.21.0](https://github.com/kserve/kserve/releases/tag/v0.21.0). The [SGLang 1.0.1 source tag](https://github.com/sgl-project/sglang/tree/48602b700b00aab999a28a1925c8012bec4c604a) is a separate observation. Installed KServe versions, resource kinds and launcher integration remain unknown.

| Engine source | Glimmer 1.5 | NemoChonk |
|---|---|---|
| vLLM `ef9f40679a9f` | [#75696](https://github.com/vllm-project/vllm/pull/75696) merged. Use the [1.5 recipe](https://raw.githubusercontent.com/vllm-project/vllm/ef9f40679a9f1aaf1393b18fe13c320a0651b3b3/recipes/models/meta-models/Muse-Glimmer-1.5-30B.yaml) and verify the actual contents of the model-specific image. | [#75326](https://github.com/vllm-project/vllm/pull/75326) merged, followed by [#75716](https://github.com/vllm-project/vllm/pull/75716). [Current dispatch](https://raw.githubusercontent.com/vllm-project/vllm/ef9f40679a9f1aaf1393b18fe13c320a0651b3b3/vllm/models/mistral/mistral5/__init__.py) selects NVIDIA modules. The AMD proposal [#75400](https://github.com/vllm-project/vllm/pull/75400) is open. |
| SGLang `1fea1ec933b5` | [#59492](https://github.com/sgl-project/sglang/pull/59492) merged into `muse-glimmer-1.5`. The [cookbook](https://github.com/sgl-project/sglang/pull/59497) landed on main while [the implementation](https://github.com/sgl-project/sglang/pull/59635) is still open. The [development recipe](https://raw.githubusercontent.com/sgl-project/sglang/1fea1ec933b56b1e2fe91f930b309f893dd641b6/docs/src/snippets/configs/meta-models/muse-glimmer-1.5.jsx) lists NVIDIA hardware. | [#59290](https://github.com/sgl-project/sglang/pull/59290) and [#59396](https://github.com/sgl-project/sglang/pull/59396) remain open. The AMD proposal depends on the common loader. |
| Earlier stable code | [vLLM](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/muse_glimmer.py) and [SGLang](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/models/muse_glimmer.py) have earlier Glimmer implementations. Verify IJ positions and video handling with the 1.5 processor. | The [vLLM registry](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/registry.py) and [SGLang model directory](https://api.github.com/repos/sgl-project/sglang/contents/python/sglang/srt/models?ref=168f85b3a1d85935da845cef2dd7fdd777329db1) predate dedicated Mistral 5 support. |

## What the image pins establish

Each Linux amd64 digest in the [image lock](../evidence/upstreams.lock.json) resolves to a manifest and a hashed configuration. The OCI source label identifies a commit to inspect. A build can contain patches or packages that differ from that source. Confirm the installed version, imported classes and kernel dispatch inside KServe before admitting traffic.

| Image tag at retrieval | Registry evidence | Qualification boundary |
|---|---|---|
| vLLM `nightly` · December 21 | The [NVIDIA dispatch](https://raw.githubusercontent.com/vllm-project/vllm/5abeebdb5b181f4c625f00d58ae0cabb58c179d0/vllm/models/mistral/mistral5/__init__.py), [Nano](https://raw.githubusercontent.com/vllm-project/vllm/5abeebdb5b181f4c625f00d58ae0cabb58c179d0/recipes/models/mistralai/NemoChonk-Nano-95B-A7B-Preview.yaml) and [Flash](https://raw.githubusercontent.com/vllm-project/vllm/5abeebdb5b181f4c625f00d58ae0cabb58c179d0/recipes/models/mistralai/NemoChonk-Flash-422B-A24B-Preview.yaml) recipes and [draft loader](https://raw.githubusercontent.com/vllm-project/vllm/5abeebdb5b181f4c625f00d58ae0cabb58c179d0/vllm/v1/worker/gpu/spec_decode/speculator_config.py) at `5abeebdb5b18` match the reviewed files byte for byte. | The registry ID `V034-NIGHTLY-IMAGE` follows a moving tag. Use the digest and dated recheck. Confirm the recipe's version requirement and compiled sparse kernels. |
| vLLM `muse-glimmer-15` · December 19 | [Glimmer code](https://raw.githubusercontent.com/vllm-project/vllm/07131eeac966f1314b7e05caf4acea36fcc6f020/vllm/model_executor/models/muse_glimmer.py) at `07131eeac966` differs from the later main file. Its [draft loader](https://raw.githubusercontent.com/vllm-project/vllm/07131eeac966f1314b7e05caf4acea36fcc6f020/vllm/v1/worker/gpu/spec_decode/speculator_config.py) reads a separate revision. | Use the matching assistant. Test image positions, video pooling, parsing and output stops. The ROCm image has a different digest and no OCI revision label. |
| SGLang `dev-muse-glimmer-15` · December 18 | [Source at the label](https://raw.githubusercontent.com/sgl-project/sglang/871b8b40bbc70334b8384e1d7f8f60dcc05a7b00/python/sglang/srt/models/muse_glimmer.py) has the IJ switch and video pooling found on the [feature branch](https://raw.githubusercontent.com/sgl-project/sglang/fe4a794aaf700b3800eaa78a699262dc09740e81/python/sglang/srt/models/muse_glimmer.py). The [reviewed main model file](https://raw.githubusercontent.com/sgl-project/sglang/1fea1ec933b56b1e2fe91f930b309f893dd641b6/python/sglang/srt/models/muse_glimmer.py) lacks both. | The NVIDIA cookbook offers BF16 for images and video, and NVFP4 for text. It provides no MI355X qualification. |

## Comparing two launches

1. Resolve the target by exact repository and revision. Keep processor, chat template, language-only mode and sampling constant. Check the KServe storage mount and verify the imported model class and backend on every rank.
2. Run the target alone. Validate final text, tool arguments, reasoning delimiters and termination before enabling speculation. Keep KV precision, input lengths, concurrency and batching fixed.
3. For MTP, the [target path fallback](https://raw.githubusercontent.com/vllm-project/vllm/ef9f40679a9f1aaf1393b18fe13c320a0651b3b3/vllm/v1/worker/gpu/spec_decode/mtp/config.py) and [separate draft revision](https://raw.githubusercontent.com/vllm-project/vllm/ef9f40679a9f1aaf1393b18fe13c320a0651b3b3/vllm/v1/worker/gpu/spec_decode/speculator_config.py) are independent. Set the embedded revision explicitly on the two B300 MTP controls. For Glimmer, select the matching 1.5 assistant as a different repository. Inspect acceptance and verification overhead.
4. Compare latency percentiles and per-user output at the same passing workload level. Include failed levels and per-rank peaks. A successful smoke request cannot establish sustained throughput.

The [artifact lock](../evidence/upstreams.lock.json) records the release, PR and image identities under `december_21_model_directory`. The [source registry](../evidence/sources.json) carries retrieval dates and hashes.
