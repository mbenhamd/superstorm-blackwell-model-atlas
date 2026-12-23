# MI355X checkpoint and runtime index

**December 23, 2026.** These 34 revisions include 33 archived exports and one additional [GLM-5.4 candidate](../companies/z-ai/glm-5.4/README.md). The [public results package](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/tag/mi355x-results-2026-12-23-r4) contains the measured launch settings and per-workload database. To match a result, join the full repository ID and revision first, then compare the image digest, arguments, environment, draft settings, workload and concurrency. The same display name can cover distinct revisions.

The [model catalog](../catalog/models.json) records the configuration hash, storage, declared context and exact references in `mi355x_checkpoints.records`. The [configuration catalog](../catalog/configurations.json) contains 41 vLLM and 31 SGLang references for MI355X. Of these, 70 match 26 of the listed revisions. The two retained Flash Next references are historical. The remaining eight revisions have no matching KServe reference here. They are included to identify their exports and explain what must be verified.

**Model dossiers** · [Inkling 2 Mini](../companies/thinking-machines/inkling-2-mini/README.md) · [Muse Glimmer 1.5 30B](../companies/meta/muse-glimmer-1.5-30b/README.md) · [NemoChonk Nano 95B A7B Preview](../companies/mistral-ai/nemochonk-nano-95b-a7b-preview/README.md) · [NemoChonk Flash 422B A24B Preview](../companies/mistral-ai/nemochonk-flash-422b-a24b-preview/README.md)

The NemoChonk column counts raw sublayers from `n_layers`. The [native parser](https://raw.githubusercontent.com/vllm-project/vllm/ef9f40679a9f1aaf1393b18fe13c320a0651b3b3/vllm/models/mistral/common/layer_pattern.py) groups Nano’s 72 sublayers into 40 decoder blocks and Flash’s 92 into 52. Read [the current engine comparison](december-21-serving.md) for the distinction between NVIDIA dispatch and the ROCm proposals.

## Reading the results on another computer

The [revision 4 release assets](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/tag/mi355x-results-2026-12-23-r4) are separate from the Git checkout. After pulling this repository, run the following from the root with curl, jq, shasum and unzip installed. No GitHub login is needed. On systems with only sha256sum, replace `shasum -a 256` with `sha256sum` here and in the overlay verification step of the release README. The temporary directory keeps earlier snapshots intact. The first hash check uses the digest pinned in this checkout, then the two manifests check the downloads and extracted files.

```sh
(
set -eu
tag=mi355x-results-2026-12-23-r4
expected=$(jq -er '.sources["MI355-R4-DB"].checksums_sha256' evidence/sources.json)
dest=$(mktemp -d)
base="https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/download/$tag"
cd "$dest"
for asset in SHA256SUMS README.md mi355x.sqlite results.csv "$tag.zip"
do
  curl -fsSL --retry 3 "$base/$asset" -o "$asset"
done
printf '%s  SHA256SUMS\n' "$expected" | shasum -a 256 -c -
shasum -a 256 -c SHA256SUMS
unzip -q "$tag.zip" -d snapshot
cd snapshot
shasum -a 256 -c SHA256SUMS
jq -e --arg tag "$tag" '.tag == $tag' snapshot.json
pwd
)
```

Open `mi355x.sqlite` directly for analysis. For PostgreSQL, follow the extracted README and run `restore.sql` from the directory printed above in a fresh database. The primary tables hold one result per experiment identity. The history schema keeps each repeat separate. For a v7 installation, verify and plan the `generation-v7/` import first. Importing the repeats over the primary keys will cause conflicts.

Revision 4 preserves the [revision 3 archive](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/tag/mi355x-results-2026-12-21-r3) and adds 38 recipes. The cutoff is December 23 at 17:20 UTC. In `snapshot.json`, `primary` counts the generation-v7 records and `all_runs` includes the 77 historical repeats. In the primary set, 116 of 118 recipes cover all three workloads. `MI-026-LC163840` covers agentic code and multi-turn chat. `MI-099-LC163840-B8` covers chat only. A complete ladder can include failed levels.

In SQLite, join `checkpoints.model_key` to `model_metadata.key` for family figures and their scope. Read `checkpoints.attention_geometry` at the exact revision. For individual SLO assessments use `slo_levels` in SQLite or `mi355x.slo_levels` in PostgreSQL. Join by experiment identity, run, preset and client count when comparing assessments.

A measured launch uses the original recipe and YAML digests. Source-only references in the atlas can correspond to a local experimental build in the archive. Check the build notes before attempting a reproduction. Neither a database restore nor a successful run on one image establishes KServe compatibility.

For comparisons with another GPU platform, [match the launch and apply the full SLO](benchmark-insights.md#comparing-mi355x-and-b300-under-a-common-slo). Peak combined throughput, maximum passing concurrency and sustainable output per user answer different questions.

### Which runtimes are in the database?

Read the engine and its full build from the [released database](https://github.com/mbenhamd/superstorm-blackwell-model-atlas/releases/download/mi355x-results-2026-12-23-r4/mi355x.sqlite). For the standalone SQLite file, compare its SHA-256 with `MI355-R4-DB.asset_sha256` in the [source registry](../evidence/sources.json). This query counts each workload sweep once. The `results` view repeats a sweep for each SLO preset.

```sql
SELECT r.engine, e.runtime_version, count(DISTINCT r.recipe_sha256) AS recipes,
       sum(CASE WHEN e.run = 1 THEN 1 ELSE 0 END) AS primary_sweeps,
       sum(CASE WHEN e.run > 1 THEN 1 ELSE 0 END) AS repeats
FROM experiments AS e
JOIN recipes AS r USING (recipe_sha256)
GROUP BY r.engine, e.runtime_version
ORDER BY r.engine, e.runtime_version;
```

| Engine | Recipes | Primary sweeps | Repeats |
|---|---:|---:|---:|
| vLLM | 82 | 243 | 56 |
| SGLang | 34 | 102 | 21 |
| Native ATOM | 2 | 6 | 0 |
| **Total** | **118** | **351** | **77** |

The two native ATOM profiles use DeepSeek V4.1 Flash 1214 on four GPUs. MI-316 requests the target alone and MI-317 requests DSpark with five speculative tokens. Both use `atom-v0.1.13-dev77-g4aa604701` and cover all three workloads. The archive includes the authentication adapter and records the image digest. It contains no measured vLLM–ATOM plugin or Modular MAX sweep.

[Native ATOM and its vLLM plugin](../amd/inference/mi355x.md) require different evidence. Count a native server under ATOM only when its launch and measurements are present. A plugin needs evidence of activation inside its host engine. ROCm identifies the software stack and AITER supplies kernels. Neither an AITER flag nor a prepared container establishes an ATOM measurement. For exact reproduction, inspect `build_provenance`, the image digest, overlays, YAML and engine arguments. Fields such as `kv_cache_requested` and `moe_requant_requested` record requests. Confirm the selected kernel and activation type separately.

### Resolving a measured weight

Join a recipe to `mi355x_checkpoints.records` on both `hf_id` and the full `revision`. Each record identifies a model and a concrete variant through `model_key` and `variant_key`. The recorded value of `archive_model_name` can refer to several exports. This occurs for GLM 5.3, GLM 5.3 Flash and Gemma 4. Never use a display label alone to transfer a measurement, including between Inkling 2 Mini and full Inkling.

Revision 4 retains the 33 target revisions from revision 3, including native Inkling 2 Mini. The Ergo and Kimi external drafts are separate entries in the recipes’ `mount_sources`. `archive_source_id` identifies the snapshot that supplied each label. Eighteen additional variants carry an AMD-only reference scope. They leave the B300 comparison set unchanged. GLM-5.4 has null archive fields. The [GLM comparison](../companies/z-ai/glm-5.4/serving.md) explains the separate December 23 image pins. For the 70 serving references with a checkpoint, `artifact_variant_key` resolves this exact export. Keep the historical `variant` label and configuration ID for existing links. Two older Flash Next references at `7fb48d70` have no matching archive pin. Leave them unlinked. Falling back to their `variant` label would point to a different revision (`236dfdf2`). A measured weight can have no matching atlas launch reference. Use the release recipe hash for its actual arguments.

## Checkpoints

Follow the repository name to the immutable configuration. GiB counts the distinct files in one weight index, including headers and any indexed auxiliary weights. For an export with just one weight file and no index, it counts that file. Configured positions describe the text configuration. Verify the supported input and output budget separately against the model card and the serving cap. The final column describes engineering references, independent of the runs in the results release.

| Publisher and checkpoint | Declared precision or storage | File GiB per layout | Layers | Configured positions | KServe engine references |
|---|---|---:|---:|---:|---|
| [Amazon-FMR/Ergo](https://huggingface.co/Amazon-FMR/Ergo/blob/6c3135eb42c8ef2ae46eb693e1a503f57432ff26/config.json) | MXFP4 checkpoint. The inspected SGLang ROCm AITER path requires BF16 activations. | 583.1 | 64 | 1,048,576 | vLLM TP4, SGLang TP4 |
| [amd/DeepSeek-V4.1-Flash-Quark-MXFP4](https://huggingface.co/amd/DeepSeek-V4.1-Flash-Quark-MXFP4/blob/49d59dac4847146bb83631950e3a30faf1fa4387/config.json) | Quark MXFP4 routed and shared experts with dynamic MXFP4 activations. Derived from the September checkpoint. | 474.6 | 40 | 1,048,576 | No exact reference |
| [amd/GLM-5.3-Flash-Quark-MXFP4](https://huggingface.co/amd/GLM-5.3-Flash-Quark-MXFP4/blob/fc676278b68ba33f6b4724be286af9d7f6c814c2/config.json) | Quark MXFP4 MoE including shared experts. Dynamic MXFP4 activations in the MoE. | 172.4 | 45 | 1,048,576 | SGLang TP4 and TP8/EP8 with source overlay |
| [amd/GLM-5.3-Quark-MXFP4-AttnFP8](https://huggingface.co/amd/GLM-5.3-Quark-MXFP4-AttnFP8/blob/3710dfe1d0df5f6f001f2fa173db57ab7b8755aa/config.json) | Quark MXFP4 routed and shared experts with dynamic MXFP4 activations. Block FP8 attention. | 381.4 | 78 | 1,048,576 | vLLM TP8 |
| [amd/Mistral-Large-4-1T-A52B-Quark-MXFP4](https://huggingface.co/amd/Mistral-Large-4-1T-A52B-Quark-MXFP4/blob/793c850b6b8104a5c65ae86a28fb8e7fb877b975/params.json) | Quark MXFP4 routed experts with dynamic MXFP4 activations. | 538.2 | 72 | 1,048,576 | vLLM TP4 |
| [amd/Qwen3.8-27B-Quark-AWQ-MXFP4](https://huggingface.co/amd/Qwen3.8-27B-Quark-AWQ-MXFP4/blob/93245f7c00f1a8964b66a97c6e02e2fd09080be4/config.json) | Quark MXFP4 weights and dynamic MXFP4 activations for selected layers. AMD identifies AWQ in the model card. | 18.4 | 64 | 262,144 | vLLM TP1 |
| [amd/Qwen4-35B-A3B-Quark-MXFP4](https://huggingface.co/amd/Qwen4-35B-A3B-Quark-MXFP4/blob/3a6923b99623cdad0d42ad68935a7fbc7d85cce5/config.json) | Quark MXFP4 routed experts with dynamic MXFP4 activations. The card keeps MTP weights in BF16. | 61.8 | 40 | 1,048,576 | vLLM TP1/2, SGLang TP1 |
| [deepseek-ai/DeepSeek-V4.1-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash/blob/314113f8a7dadb388215396ba5fbee2c610a04d6/config.json) | FP8 in 32 × 32 blocks with UE8M0 scales and FP4 experts. September revision. | 475.3 | 40 | 1,048,576 | No exact reference |
| [deepseek-ai/DeepSeek-V4.1-Flash-1017](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1017/blob/08c8657f02291e11b6f6b63e0e16014f8e748518/config.json) | FP8 in 32 × 32 blocks with UE8M0 scales and FP4 experts. October revision. | 475.3 | 40 | 1,048,576 | vLLM TP8, SGLang TP8 |
| [deepseek-ai/DeepSeek-V4.1-Flash-1214](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214/blob/8108c1f477ea07125394e8be834696f6f9b13cfe/config.json) | FP8, 32 × 32 blocks, UE8M0 scales and FP4 experts | 475.3 | 40 | 1,048,576 | vLLM TP4, SGLang TP4 |
| [google/gemma-4-31B-it](https://huggingface.co/google/gemma-4-31B-it/blob/842da3794eaa0b77d5f08bae87a17459d91ff475/config.json) | BF16 reference with no declared quantization method. | 58.3 | 60 | 262,144 | vLLM TP1, SGLang TP1 |
| [lightseekorg/Inkling-MXFP4](https://huggingface.co/lightseekorg/Inkling-MXFP4/blob/bc3fdef230dd1432e8ae769159c16d893d3020ed/config.json) | LightSeek Quark MXFP4 routed experts with dynamic MXFP4 activations. Check the 55 local layers, 512-token window and short convolution. | 527.3 | 66 | 1,048,576 | vLLM TP4, SGLang TP4 |
| [meta-models/Muse-Glimmer-1.5-30B](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B/blob/4bc2b4050e6e7ea0d989131dbe55d7eb5b1a72aa/config.json) | BF16 reference, no quantization method declared | 55.5 | 52 | 1,048,576 | vLLM TP1/2/4, SGLang TP1/2/4 |
| [mistralai/Mistral-Large-4-1T-A52B](https://huggingface.co/mistralai/Mistral-Large-4-1T-A52B/blob/6c0166e17ab8a3d504ff1553804abec9fb0993dc/params.json) | FP8 E4M3 with block scaling. Runtime conversion of the experts is a separate choice. | 987.7 | 72 | 1,048,576 | vLLM TP4, SGLang TP8 (blocked) |
| [mistralai/Mistral-Medium-3.5-128B](https://huggingface.co/mistralai/Mistral-Medium-3.5-128B/blob/ff62230e1c990bdf05bbf6efa1c73fefe094ebf4/params.json) | FP8 E4M3 with tensor activation scaling in params.json. | 124.430 / 124.430 | 88 | 262,144 | vLLM TP1, SGLang TP1 |
| [mistralai/Mistral-Small-4-119B-2603](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/blob/7ecb947bde3885a67436a956c76681660eb32456/params.json) | FP8 E4M3 with tensor activation scaling in params.json. | 112.618 / 112.622 | 36 | 1,048,576 (card lists [256k](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/README.md)) | vLLM TP2 |
| [mistralai/NemoChonk-Flash-422B-A24B-Preview](https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview/blob/bc99044e7a0f40f04f349437a65aa4d4677124fc/params.json) | MXFP4 expert setting. Sampled w1 fits four-bit packing. No top-level quantization scheme. Sampled attention query stored in BF16. | 240.5 | 92 | 1,048,576 | vLLM TP4 (blocked), SGLang TP4 (blocked) |
| [mistralai/NemoChonk-Nano-95B-A7B-Preview](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview/blob/9cd610c3f4de49ebdaed5ca745acee74757713d6/params.json) | MXFP4 expert setting. Sampled w1 fits four-bit packing. FP8 E4M3 block configuration with dynamic activations. Sampled attention query stored in BF16. | 58.9 | 72 | 1,048,576 | vLLM TP2 (blocked) |
| [moonshotai/Kimi-K3.1-Pro](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/blob/80aff651e9b2d2f5b9f70f92a0a7a77054418e16/config.json) | Compressed-tensors MXFP4 weights in groups of 32. The card describes MXFP8 activations during training. The export sets input_activations to null. Verify runtime activations. | 1,454.1 | 93 | 1,048,576 | vLLM TP8, SGLang TP8 |
| [nvidia/Qwen4-35B-A3B-NVFP4](https://huggingface.co/nvidia/Qwen4-35B-A3B-NVFP4/blob/00b1f612ea8c24739c2fc38d010d92ce54349e22/config.json) | ModelOpt NVFP4 expert weights and static FP4 input quantization in groups of 16. Separate FP8 group for the specified PLE embedding. | 43.7 | 40 | 1,048,576 | No exact reference |
| [Qwen/Qwen3.8-27B-FP8](https://huggingface.co/Qwen/Qwen3.8-27B-FP8/blob/c3a462cc3d38cf351f3b26cbd763469eeb74ef81/config.json) | FP8 E4M3, 128 × 128 blocks. Check exclusions for the vision component. | 28.7 | 64 | 262,144 | vLLM TP1, SGLang TP1 |
| [Qwen/Qwen4-35B-A3B-FP8](https://huggingface.co/Qwen/Qwen4-35B-A3B-FP8/blob/96ea0a8503cae69ab63ba4710bce595e50d2998e/config.json) | FP8 in 128 × 128 blocks with dynamic activation scaling and explicit exclusions. | 56.0 | 40 | 1,048,576 | vLLM TP1, SGLang TP1 |
| [RedHatAI/gemma-4-31B-it](https://huggingface.co/RedHatAI/gemma-4-31B-it/blob/5c938b552ab24cfe30e4247108fcb407a781b9a6/config.json) | BF16 redistribution. Check the separate chat template and tokenizer configuration. | 58.3 | 60 | 262,144 | No exact reference |
| [RedHatAI/gemma-4-31B-it-FP8-block](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-block/blob/5f5219032b1eff7a928d54a3f89c363ec6d3f57e/config.json) | Compressed tensors FP8 block scheme. Check the exact scale shapes before loading. | 31.0 | 60 | 262,144 | vLLM TP1 |
| [RedHatAI/gemma-4-31B-it-FP8-dynamic](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-dynamic/blob/260f2143947c491ee6c2885706df5564d80473b7/config.json) | Compressed tensors FP8 dynamic scheme. Compare scale granularity with the block export. | 31.0 | 60 | 262,144 | vLLM TP1 |
| [RedHatAI/GLM-5.3](https://huggingface.co/RedHatAI/GLM-5.3/blob/221286e748713369a22e6ce847d7453bc68a12be/config.json) | FP8 E4M3, 128 × 128 blocks with excluded modules. Red Hat revision. | 703.7 | 78 | 1,048,576 | No exact reference |
| [RedHatAI/GLM-5.3-Flash](https://huggingface.co/RedHatAI/GLM-5.3-Flash/blob/bfdaec046373aa7ef8056fd44d9206da8fe5cd09/config.json) | FP8 E4M3 with explicit exclusions in the Red Hat configuration. | 305.8 | 45 | 1,048,576 | No exact reference |
| [RedHatAI/GLM-5.3-MXFP4](https://huggingface.co/RedHatAI/GLM-5.3-MXFP4/blob/e99d41ff15d589966729a52556e53670e902a5d1/config.json) | Compressed-tensors MXFP4 weights with dynamic MXFP4 activations in the selected group. Check exclusions. | 375.6 | 78 | 1,048,576 | No exact reference |
| [RedHatAI/Qwen3.8-27B-MXFP4](https://huggingface.co/RedHatAI/Qwen3.8-27B-MXFP4/blob/827157c687e48f7b7e69002465cad08a7ad6b7e9/config.json) | Compressed-tensors MXFP4 weights with static activation ordering and dynamic MXFP4 activations in the selected group. | 18.5 | 64 | 262,144 | vLLM TP1 |
| [RedHatAI/Qwen4-35B-A3B-MXFP4xFP8](https://huggingface.co/RedHatAI/Qwen4-35B-A3B-MXFP4xFP8/blob/fa36a09fd02a09c152f7fc65798fccab83b9e4ac/config.json) | Compressed tensors MXFP4 weights with FP8 activations for the declared group. | 58.7 | 40 | 1,048,576 | vLLM TP1, SGLang TP1 |
| [thinkingmachines/Inkling-2-Mini](https://huggingface.co/thinkingmachines/Inkling-2-Mini/blob/fcd43a4241eb71e9f56f5f4d4bb125438cc613d9/config.json) | NVFP4 routed experts in layers 0–19 and MXFP8 in 20–23. Indexed target only. | 18.2 | 24 | 1,048,576 | No exact reference |
| [zai-org/GLM-5.3](https://huggingface.co/zai-org/GLM-5.3/blob/ba32f8c19c8738e2c57c71798c601d477a7bf844/config.json) | FP8 E4M3, 128 × 128 blocks with excluded modules. Publisher revision. | 703.7 | 78 | 1,048,576 | vLLM TP8, SGLang TP8 |
| [zai-org/GLM-5.3-Flash](https://huggingface.co/zai-org/GLM-5.3-Flash/blob/46a050bec13002ad29ee795c16e61cf4fa3c4a9c/config.json) | FP8 E4M3 with excluded projections and state parameters. | 305.8 | 45 | 1,048,576 | vLLM TP4, SGLang TP4 |
| [zai-org/GLM-5.4](https://huggingface.co/zai-org/GLM-5.4/blob/cd20088dd857fdd2f08cf7a040e7d82a1133e32c/config.json) | MXFP8 E4M3, 1 × 32 blocks with UE8M0 scales. Includes vision and NextN. | 726.7 | 78 | 1,048,576 | vLLM TP1/DP8/EP8, SGLang TP8 |

### Interpreting the checkpoint table

**Mistral layouts.** The two figures for Small 4 ([model](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/model.safetensors.index.json) and [consolidated](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/consolidated.safetensors.index.json)) and Medium 3.5 ([model](https://huggingface.co/mistralai/Mistral-Medium-3.5-128B/raw/ff62230e1c990bdf05bbf6efa1c73fefe094ebf4/model.safetensors.index.json) and [consolidated](https://huggingface.co/mistralai/Mistral-Medium-3.5-128B/raw/ff62230e1c990bdf05bbf6efa1c73fefe094ebf4/consolidated.safetensors.index.json)) follow the index order shown here. Each pair represents alternative layouts. Download the files required by the chosen loader. Adding both layouts gives the repository total, which overstates the size of one layout. Small 4 has 1,048,576 configured positions in both formats. The publisher advertises 256k context. The larger value does not establish usable context.

**Inkling 2 Mini geometry.** In the [pinned configuration](https://huggingface.co/thinkingmachines/Inkling-2-Mini/raw/fcd43a4241eb71e9f56f5f4d4bb125438cc613d9/config.json), `text_config.local_layer_ids` lists 20 local layers. Its complement among indices 0–23 is 5, 11, 17 and 23. The repeated core covers indices 6–17 inclusive and contains ten local and two global layers. Two extra passes add 20 local and four global visits, giving 40 local and eight global visits over 24 physical layers.

**Auxiliary weights.** The [Inkling 2 Mini index](https://huggingface.co/thinkingmachines/Inkling-2-Mini/raw/fcd43a4241eb71e9f56f5f4d4bb125438cc613d9/model.safetensors.index.json) covers the target only. Its separate MTP file adds 635,801,416 bytes to the repository total. The [full Inkling index](https://huggingface.co/lightseekorg/Inkling-MXFP4/raw/bc3fdef230dd1432e8ae769159c16d893d3020ed/model.safetensors.index.json) includes 2.51 GiB of adapter files and 9.80 GiB of MTP weights. The Red Hat Qwen3.8 and Qwen4 MXFP4 indexes also include MTP files. Inkling declares its length through `text_config.model_max_length`. Verify what the loader places on each GPU. The catalog retains exact bytes per layout and repository.

**Secondary mounts.** For the modified Small 4 SGLang recipe, the tokenizer path is another mount of the target revision. The Ergo DSpark recipe requires [Amazon-FMR/Ergo-dspark](https://huggingface.co/Amazon-FMR/Ergo-dspark/raw/dd6ea892381880c614a3b6167efb37ebd6dc781f/README.md) as a separate draft checkpoint. The release records each mount in `recipes.json` under `mount_sources`. The draft is excluded from the count of target revisions.

**Kimi and Qwen.** The [Kimi card](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/raw/80aff651e9b2d2f5b9f70f92a0a7a77054418e16/README.md) describes quantization-aware training. The exported MXFP4 group excludes attention and shared experts. Its null activation entry leaves serving precision to be established independently. The [AMD Qwen3.8 card](https://huggingface.co/amd/Qwen3.8-27B-Quark-AWQ-MXFP4/raw/93245f7c00f1a8964b66a97c6e02e2fd09080be4/README.md) names AWQ explicitly. The config describes weight and activation formats without identifying that algorithm.

**Precision at launch.** Check `moe_requant_requested` and `kv_cache_requested` in the release before grouping measurements by checkpoint. Some vLLM launches from the Qwen4 and Mistral Large 4 FP8 exports requested MXFP4 expert conversion. Treat those settings as requests until confirmed by kernel evidence. Check `build_provenance` as well. A version string can identify several builds.

## Engine and runtime checks

KServe is the required deployment layer. The [December 23 GLM review in the lock](../evidence/upstreams.lock.json) records official release metadata, the exact head of each default branch and separate distribution channels. For vLLM, SGLang and KServe the release column follows the GitHub latest endpoint on December 23. The ROCm component row retains the December 21 observation. A source tag, a container tag and a packaged wheel can describe different builds.

| Component | Release selected by GitHub | What was checked separately |
|---|---|---|
| vLLM | [0.35.0](https://github.com/vllm-project/vllm/releases/tag/v0.35.0) | The [stable registry](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/registry.py) has Qwen4Exp and Muse Glimmer. The [December 21 branch snapshot](https://github.com/vllm-project/vllm/blob/d743315c93bb45410426d4e819dbd9f076092cf9/vllm/model_executor/models/registry.py) also maps the exact `Qwen4MoeForConditionalGeneration` and `ErgoForCausalLM` names. The ROCm 10.1 nightly wheel and ROCm nightly container have their own identities. |
| SGLang | [1.0.1](https://github.com/sgl-project/sglang/releases/tag/v1.0.1) | The [release commit](https://github.com/sgl-project/sglang/tree/48602b700b00aab999a28a1925c8012bec4c604a), the dated MI35X nightly and the dedicated GLM-5.4 ROCm image have separate identities. Inspect the individual kernel file when comparing images. |
| KServe | [0.21.0](https://github.com/kserve/kserve/releases/tag/v0.21.0) | [0.22.0-rc1](https://github.com/kserve/kserve/releases/tag/v0.22.0-rc1) is a prerelease. The installed version, resource kind, runtime integration and an independently pinned nightly remain unknown. |
| ROCm components | [AITER 0.1.33](https://github.com/ROCm/aiter/releases/tag/v0.1.33) and [ATOM 0.1.12](https://github.com/ROCm/ATOM/releases/tag/v0.1.12) | The AITER release changed since the December 20 observation. Check which AITER version the image actually imports. Native ATOM remains a laboratory comparison. |

### Which changes matter

- **Qwen4.** The AMD configuration declares 30 linear and ten full-attention layers. Its routed-expert export, Red Hat’s packed MXFP4 with dynamic FP8 activations, the NVIDIA ModelOpt export and the native FP8 revision exercise different loaders. Check parameter names and scale shapes before timing. The [v1.0.1 QSA path](https://github.com/sgl-project/sglang/blob/48602b700b00aab999a28a1925c8012bec4c604a/python/sglang/srt/layers/attention/qsa/mqa.py#L130) returns three prefill stages outside gfx942. [Change 58076](https://github.com/sgl-project/sglang/pull/58076) and the [later source](https://github.com/sgl-project/sglang/blob/ce02f5d0b64dac5766847a537df5bef2680aeedf/python/sglang/srt/layers/attention/qsa/mqa.py#L129) select one stage on HIP. That addresses a compilation path. It cannot establish that an export loads correctly or that a full sweep will finish.
- **[NemoChonk](../companies/mistral-ai/nemochonk/README.md).** The sampled expert weights support four-bit packing. Both sampled `layers.12` attention query weights are stored as BF16, including Nano with its FP8 block settings. Verify each loader separately. A successful short Flash request leaves Nano, long context and tools open.
- **[Amazon Ergo](../companies/amazon/ergo/README.md).** The SGLang ROCm path requires MXFP4 checkpoint metadata and BF16 activations. Confirm expert dispatch and sliding-window reclamation before interpreting the sequence cap.
- **[DeepSeek 1214](../companies/deepseek/deepseek-v4.1-flash-1214/README.md).** Distinguish the September derivative and the native October and December snapshots. Changes to speculative acceptance, Engram residency or the sparse index change the comparison.
- **[Muse Glimmer 1.5](../companies/meta/muse-glimmer-1.5-30b/README.md).** The pinned 1.5 text configuration has 39 sliding layers with a 2,048-token window and 13 full-attention layers. Two KV heads make replication at TP4 a question to measure. Compare equal text inputs and account for vision residency. Keep the older 30B release separate.
- **[Large 4](../companies/mistral-ai/mistral-large-4/README.md).** The inspected [SGLang HIP guard](https://github.com/sgl-project/sglang/blob/ce02f5d0b64dac5766847a537df5bef2680aeedf/python/sglang/srt/models/mistral_large_4.py#L639) rejects the KV-sharing path. Switching to Quark alone cannot remove that check.

## Revision drift

The December 21 tree comparison uses path, size, Git blob and LFS identity when available. Twenty-five repository heads match the selected revisions. Eight differ. Inkling 2 Mini, DeepSeek 1214, both NemoChonk previews and AMD GLM Flash differ only in README.md. The AMD GLM 5.3 export changes evaluation files. AMD Large 4 changes documentation, an evaluation image and Git attributes. Kimi changes executable `encoding_k3.py`. Preserve the original encoder with the original weights. None of these eight changes replaces a safetensors file.

Separately, at the reviewed pins, each Red Hat GLM FP8 redistribution and its Z.ai counterpart differ in README.md and one evaluation file. Matching listed objects leaves the tokenizer invocation, parser, cache precision and kernel path to verify. Keep both identities.

For source IDs, changed filenames and the sampled headers, see `mi355x_december_21` in the [artifact lock](../evidence/upstreams.lock.json) and the [source registry](../evidence/sources.json). The [MI355X guide](../amd/inference/mi355x.md) explains the comparison controls and [KServe checks](../frameworks/DECISION.md).
