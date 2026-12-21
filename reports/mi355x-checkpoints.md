# MI355X checkpoint and runtime index

**December 21, 2026.** The 32 revisions below identify specific weight exports. The [public results package](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/tag/mi355x-results-2026-12-21) contains the measured launch settings and per-workload database. To match a result, join the full repository ID and revision first, then compare the image digest, arguments, environment, draft settings, workload and concurrency. The same display name can cover distinct revisions.

The [model catalog](../catalog/models.json) records the configuration hash, storage, declared context and exact references in `mi355x_checkpoints.records`. The [configuration catalog](../catalog/configurations.json) contains 31 vLLM and 19 SGLang references. Of these, 48 match 23 of the listed revisions. The two retained Flash Next references are historical. The remaining nine revisions have no matching KServe reference here. They are included to identify their exports and explain what must be verified.

## Reading the results on another computer

The [release assets](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/tag/mi355x-results-2026-12-21) are separate from the Git checkout. Open the SQLite asset directly for analysis. To restore PostgreSQL, download the ZIP, extract it and follow its README from the extracted directory. The primary tables preserve one result per experiment identity. The history schema keeps each repeat separate.

```sh
gh release download mi355x-results-2026-12-21 --repo mbenhamd/superstorm-blackwell-model-atlas --dir mi355x-results
cd mi355x-results
shasum -a 256 -c SHA256SUMS
unzip mi355x-results-2026-12-21.zip -d snapshot
```

A measured launch uses the original recipe and YAML digests. Source-only references in the atlas can correspond to a local experimental build in the archive. Check the build notes before attempting a reproduction. Neither a database restore nor a successful run on one image establishes KServe compatibility.

## Checkpoints

Follow the repository name to the immutable configuration. GiB is the sum of all serialized safetensors file sizes divided by 2³⁰, rounded to one decimal. It includes headers and can include auxiliary tensors. Neither this sum nor the declared context establishes resident memory or usable concurrency. The final column describes engineering references, independent of the runs in the results release.

| Publisher and checkpoint | Declared precision or storage | GiB | Layers | Context limit | KServe engine references |
|---|---|---:|---:|---:|---|
| [Amazon-FMR/Ergo](https://huggingface.co/Amazon-FMR/Ergo/blob/6c3135eb42c8ef2ae46eb693e1a503f57432ff26/config.json) | Static MXFP4 checkpoint. BF16 compute on the SGLang ROCm path | 583.1 | 64 | 1,048,576 | vLLM TP4, SGLang TP4 |
| [amd/DeepSeek-V4.1-Flash-Quark-MXFP4](https://huggingface.co/amd/DeepSeek-V4.1-Flash-Quark-MXFP4/blob/49d59dac4847146bb83631950e3a30faf1fa4387/config.json) | Quark MXFP4 routed and shared experts. Derived from the September checkpoint. | 474.6 | 40 | 1,048,576 | No exact reference |
| [amd/GLM-5.3-Flash-Quark-MXFP4](https://huggingface.co/amd/GLM-5.3-Flash-Quark-MXFP4/blob/fc676278b68ba33f6b4724be286af9d7f6c814c2/config.json) | Quark MXFP4 MoE including shared experts. Dynamic MXFP4 activations in the MoE. | 172.4 | 45 | 1,048,576 | No exact reference |
| [amd/GLM-5.3-Quark-MXFP4-AttnFP8](https://huggingface.co/amd/GLM-5.3-Quark-MXFP4-AttnFP8/blob/3710dfe1d0df5f6f001f2fa173db57ab7b8755aa/config.json) | Quark MXFP4 routed and shared experts with block FP8 attention. | 381.4 | 78 | 1,048,576 | No exact reference |
| [amd/Mistral-Large-4-1T-A52B-Quark-MXFP4](https://huggingface.co/amd/Mistral-Large-4-1T-A52B-Quark-MXFP4/blob/793c850b6b8104a5c65ae86a28fb8e7fb877b975/params.json) | Quark MXFP4 routed experts with dynamic MXFP4 activations. | 538.2 | 72 | 1,048,576 | vLLM TP4 |
| [amd/Qwen3.8-27B-Quark-AWQ-MXFP4](https://huggingface.co/amd/Qwen3.8-27B-Quark-AWQ-MXFP4/blob/93245f7c00f1a8964b66a97c6e02e2fd09080be4/config.json) | Quark AWQ MXFP4 weights and MXFP4 activations for selected layers. | 18.4 | 64 | 262,144 | vLLM TP1 |
| [amd/Qwen4-35B-A3B-Quark-MXFP4](https://huggingface.co/amd/Qwen4-35B-A3B-Quark-MXFP4/blob/3a6923b99623cdad0d42ad68935a7fbc7d85cce5/config.json) | Quark MXFP4 routed experts. The card keeps MTP weights in BF16. | 61.8 | 40 | 1,048,576 | vLLM TP1/2, SGLang TP1 |
| [deepseek-ai/DeepSeek-V4.1-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash/blob/314113f8a7dadb388215396ba5fbee2c610a04d6/config.json) | FP8 in 32 × 32 blocks with UE8M0 scales and FP4 experts. September revision. | 475.3 | 40 | 1,048,576 | No exact reference |
| [deepseek-ai/DeepSeek-V4.1-Flash-1017](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1017/blob/08c8657f02291e11b6f6b63e0e16014f8e748518/config.json) | FP8 in 32 × 32 blocks with UE8M0 scales and FP4 experts. October revision. | 475.3 | 40 | 1,048,576 | vLLM TP8, SGLang TP8 |
| [deepseek-ai/DeepSeek-V4.1-Flash-1214](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214/blob/8108c1f477ea07125394e8be834696f6f9b13cfe/config.json) | FP8, 32 × 32 blocks, UE8M0 scales and FP4 experts | 475.3 | 40 | 1,048,576 | vLLM TP4, SGLang TP4 |
| [google/gemma-4-31B-it](https://huggingface.co/google/gemma-4-31B-it/blob/842da3794eaa0b77d5f08bae87a17459d91ff475/config.json) | BF16 reference with no declared quantization method. | 58.3 | 60 | 262,144 | vLLM TP1, SGLang TP1 |
| [lightseekorg/Inkling-MXFP4](https://huggingface.co/lightseekorg/Inkling-MXFP4/blob/bc3fdef230dd1432e8ae769159c16d893d3020ed/config.json) | LightSeek Quark MXFP4 routed experts. Confirm the Quark loader and recurrent state handling. | 527.3 | 66 | 1,048,576 | vLLM TP4, SGLang TP4 |
| [meta-models/Muse-Glimmer-1.5-30B](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B/blob/4bc2b4050e6e7ea0d989131dbe55d7eb5b1a72aa/config.json) | BF16 reference, no quantization method declared | 55.5 | 52 | 1,048,576 | vLLM TP1/2/4, SGLang TP1/2/4 |
| [mistralai/Mistral-Large-4-1T-A52B](https://huggingface.co/mistralai/Mistral-Large-4-1T-A52B/blob/6c0166e17ab8a3d504ff1553804abec9fb0993dc/params.json) | FP8 E4M3 with block scaling. Runtime conversion of the experts is a separate choice. | 987.7 | 72 | 1,048,576 | vLLM TP4, SGLang TP8 (blocked) |
| [mistralai/Mistral-Medium-3.5-128B](https://huggingface.co/mistralai/Mistral-Medium-3.5-128B/blob/ff62230e1c990bdf05bbf6efa1c73fefe094ebf4/params.json) | FP8 E4M3 with tensor activation scaling in params.json. | 248.9 | 88 | 262,144 | vLLM TP1, SGLang TP1 |
| [mistralai/Mistral-Small-4-119B-2603](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/blob/7ecb947bde3885a67436a956c76681660eb32456/params.json) | FP8 E4M3 with tensor activation scaling in params.json. | 225.2 | 36 | 1,048,576 | vLLM TP2 |
| [mistralai/NemoChonk-Flash-422B-A24B-Preview](https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview/blob/bc99044e7a0f40f04f349437a65aa4d4677124fc/params.json) | Packed MXFP4 routed experts. Trunk compute depends on the implementation | 240.5 | 92 | 1,048,576 | vLLM TP4 (blocked), SGLang TP4 (blocked) |
| [mistralai/NemoChonk-Nano-95B-A7B-Preview](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview/blob/9cd610c3f4de49ebdaed5ca745acee74757713d6/params.json) | Packed MXFP4 routed experts. FP8 E4M3 weight configuration | 58.9 | 72 | 1,048,576 | vLLM TP2 (blocked) |
| [moonshotai/Kimi-K3.1-Pro](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/blob/80aff651e9b2d2f5b9f70f92a0a7a77054418e16/config.json) | Publisher describes MXFP4 weights and MXFP8 activations. Confirm the selected activation path. | 1,454.1 | 93 | 1,048,576 | vLLM TP8, SGLang TP8 |
| [nvidia/Qwen4-35B-A3B-NVFP4](https://huggingface.co/nvidia/Qwen4-35B-A3B-NVFP4/blob/00b1f612ea8c24739c2fc38d010d92ce54349e22/config.json) | ModelOpt NVFP4 routed experts with FP8 per-layer embeddings. | 43.7 | 40 | 1,048,576 | No exact reference |
| [Qwen/Qwen3.8-27B-FP8](https://huggingface.co/Qwen/Qwen3.8-27B-FP8/blob/c3a462cc3d38cf351f3b26cbd763469eeb74ef81/config.json) | FP8 E4M3, 128 × 128 blocks. Check exclusions for the vision component. | 28.7 | 64 | 262,144 | vLLM TP1, SGLang TP1 |
| [Qwen/Qwen4-35B-A3B-FP8](https://huggingface.co/Qwen/Qwen4-35B-A3B-FP8/blob/96ea0a8503cae69ab63ba4710bce595e50d2998e/config.json) | FP8 in 128 × 128 blocks with dynamic activation scaling and explicit exclusions. | 56.0 | 40 | 1,048,576 | vLLM TP1, SGLang TP1 |
| [RedHatAI/gemma-4-31B-it](https://huggingface.co/RedHatAI/gemma-4-31B-it/blob/5c938b552ab24cfe30e4247108fcb407a781b9a6/config.json) | BF16 redistribution. Check the separate chat template and tokenizer configuration. | 58.3 | 60 | 262,144 | No exact reference |
| [RedHatAI/gemma-4-31B-it-FP8-block](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-block/blob/5f5219032b1eff7a928d54a3f89c363ec6d3f57e/config.json) | Compressed tensors FP8 block scheme. Check the exact scale shapes before loading. | 31.0 | 60 | 262,144 | vLLM TP1 |
| [RedHatAI/gemma-4-31B-it-FP8-dynamic](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-dynamic/blob/260f2143947c491ee6c2885706df5564d80473b7/config.json) | Compressed tensors FP8 dynamic scheme. Compare scale granularity with the block export. | 31.0 | 60 | 262,144 | vLLM TP1 |
| [RedHatAI/GLM-5.3](https://huggingface.co/RedHatAI/GLM-5.3/blob/221286e748713369a22e6ce847d7453bc68a12be/config.json) | FP8 E4M3, 128 × 128 blocks with excluded modules. Red Hat revision. | 703.7 | 78 | 1,048,576 | No exact reference |
| [RedHatAI/GLM-5.3-Flash](https://huggingface.co/RedHatAI/GLM-5.3-Flash/blob/bfdaec046373aa7ef8056fd44d9206da8fe5cd09/config.json) | FP8 E4M3 with explicit exclusions in the Red Hat configuration. | 305.8 | 45 | 1,048,576 | No exact reference |
| [RedHatAI/GLM-5.3-MXFP4](https://huggingface.co/RedHatAI/GLM-5.3-MXFP4/blob/e99d41ff15d589966729a52556e53670e902a5d1/config.json) | Compressed tensors with an MXFP4 packed group. Inspect the retained layers separately. | 375.6 | 78 | 1,048,576 | No exact reference |
| [RedHatAI/Qwen3.8-27B-MXFP4](https://huggingface.co/RedHatAI/Qwen3.8-27B-MXFP4/blob/827157c687e48f7b7e69002465cad08a7ad6b7e9/config.json) | Compressed tensors with an MXFP4 packed group. | 18.5 | 64 | 262,144 | vLLM TP1 |
| [RedHatAI/Qwen4-35B-A3B-MXFP4xFP8](https://huggingface.co/RedHatAI/Qwen4-35B-A3B-MXFP4xFP8/blob/fa36a09fd02a09c152f7fc65798fccab83b9e4ac/config.json) | Compressed tensors MXFP4 weights with FP8 activations for the declared group. | 58.7 | 40 | 1,048,576 | vLLM TP1, SGLang TP1 |
| [zai-org/GLM-5.3](https://huggingface.co/zai-org/GLM-5.3/blob/ba32f8c19c8738e2c57c71798c601d477a7bf844/config.json) | FP8 E4M3, 128 × 128 blocks with excluded modules. Publisher revision. | 703.7 | 78 | 1,048,576 | vLLM TP8, SGLang TP8 |
| [zai-org/GLM-5.3-Flash](https://huggingface.co/zai-org/GLM-5.3-Flash/blob/46a050bec13002ad29ee795c16e61cf4fa3c4a9c/config.json) | FP8 E4M3 with excluded projections and state parameters. | 305.8 | 45 | 1,048,576 | vLLM TP4, SGLang TP4 |

## Engine and runtime checks

KServe is the required deployment layer. The [December 21 lock](../evidence/upstreams.lock.json) records official release metadata, the exact head of each default branch and separate distribution channels. Release selection below follows the upstream GitHub latest endpoint. A source tag, a container tag and a packaged wheel can describe different builds.

| Component | Release selected by GitHub | What was checked separately |
|---|---|---|
| vLLM | [0.35.0](https://github.com/vllm-project/vllm/releases/tag/v0.35.0) | The [stable registry](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/registry.py) has Qwen4Exp and Muse Glimmer. The [December 21 branch snapshot](https://github.com/vllm-project/vllm/blob/9ecae9917cf9f15f2c465032afd4ff64ee70d55b/vllm/model_executor/models/registry.py) also maps the exact `Qwen4MoeForConditionalGeneration` and `ErgoForCausalLM` names. The ROCm 10.1 nightly wheel and ROCm nightly container have their own identities. |
| SGLang | [1.0.0](https://github.com/sgl-project/sglang/releases/tag/v1.0.0) | [1.0.1](https://github.com/sgl-project/sglang/releases/tag/v1.0.1) has a distinct tag and MI35x image. Inspect the individual kernel file when comparing dated ROCm images. |
| KServe | [0.21.0](https://github.com/kserve/kserve/releases/tag/v0.21.0) | [0.22.0-rc1](https://github.com/kserve/kserve/releases/tag/v0.22.0-rc1) is a prerelease. The installed version, resource kind, runtime integration and an independently pinned nightly remain unknown. |
| ROCm components | [AITER 0.1.33](https://github.com/ROCm/aiter/releases/tag/v0.1.33) and [ATOM 0.1.12](https://github.com/ROCm/ATOM/releases/tag/v0.1.12) | The AITER release changed since the December 20 observation. Check which AITER version the image actually imports. Native ATOM remains a laboratory comparison. |

### Which changes matter

- **Qwen4.** The AMD configuration declares 30 linear and ten full-attention layers. Its routed-expert export, Red Hat’s packed MXFP4 with dynamic FP8 activations, the NVIDIA ModelOpt export and the native FP8 revision exercise different loaders. Check parameter names and scale shapes before timing. The [v1.0.1 QSA path](https://github.com/sgl-project/sglang/blob/48602b700b00aab999a28a1925c8012bec4c604a/python/sglang/srt/layers/attention/qsa/mqa.py#L130) returns three prefill stages outside gfx942. [Change 58076](https://github.com/sgl-project/sglang/pull/58076) and the [later source](https://github.com/sgl-project/sglang/blob/ce02f5d0b64dac5766847a537df5bef2680aeedf/python/sglang/srt/layers/attention/qsa/mqa.py#L129) select one stage on HIP. That addresses a compilation path. It cannot establish that an export loads correctly or that a full sweep will finish.
- **[NemoChonk](../companies/mistral-ai/nemochonk/README.md).** The two sample expert headers support a packed representation. Nano and Flash require distinct trunk precision checks. A successful short Flash request leaves Nano, long context and tools open.
- **[Amazon Ergo](../companies/amazon/ergo/README.md).** The SGLang ROCm path requires MXFP4 checkpoint metadata and BF16 activations. Confirm expert dispatch and sliding-window reclamation before interpreting the sequence cap.
- **[DeepSeek 1214](../companies/deepseek/deepseek-v4.1-flash-1214/README.md).** Distinguish the September derivative and the native October and December snapshots. Changes to speculative acceptance, Engram residency or the sparse index change the comparison.
- **[Muse Glimmer 1.5](../companies/meta/muse-glimmer-30b/README.md).** The pinned 1.5 text configuration has 39 sliding layers with a 2,048-token window and 13 full-attention layers. Two KV heads make replication at TP4 a question to measure. Compare equal text inputs and account for vision residency. Keep the older 30B release separate.
- **[Large 4](../companies/mistral-ai/mistral-large-4/README.md).** The inspected [SGLang HIP guard](https://github.com/sgl-project/sglang/blob/ce02f5d0b64dac5766847a537df5bef2680aeedf/python/sglang/srt/models/mistral_large_4.py#L639) rejects the KV-sharing path. Switching to Quark alone cannot remove that check.

## Revision drift

The December 21 tree comparison uses path, size, Git blob and LFS identity when available. Twenty-five repository heads match the selected revisions. Seven differ. DeepSeek 1214, both NemoChonk previews and AMD GLM Flash differ only in README.md. The AMD GLM 5.3 export changes evaluation files. AMD Large 4 changes documentation, an evaluation image and Git attributes. Kimi changes executable `encoding_k3.py`. Preserve the original encoder with the original weights. None of these seven changes replaces a safetensors file.

Separately, at the reviewed pins, each Red Hat GLM FP8 redistribution and its Z.ai counterpart differ in README.md and one evaluation file. Matching listed objects leaves the tokenizer invocation, parser, cache precision and kernel path to verify. Keep both identities.

For source IDs, changed filenames and the sampled headers, see `mi355x_december_21` in the [artifact lock](../evidence/upstreams.lock.json) and the [source registry](../evidence/sources.json). The [MI355X guide](../amd/inference/mi355x.md) explains the comparison controls and [KServe checks](../frameworks/DECISION.md).
