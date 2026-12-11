# Nemotron 3 Super 120B A12B: sources

All primary sources below were retrieved on **2026-12-11 UTC** and are recorded with URL, revision, retrieval time and response hash in [evidence/sources.json](../../../evidence/sources.json) (new IDs carry the `nemotron-3-super-` prefix). Model identities are pinned in [evidence/upstreams.lock.json](../../../evidence/upstreams.lock.json) and the [model catalog](../../../catalog/models.json).

## Checkpoint revisions

| Role | Repository | Immutable revision | Safetensors bytes (tree) |
| --- | --- | --- | ---: |
| Catalog export (BF16) | `nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16` | `2dc98e2afe4face0e4ce40972a915c45368bd34a` | `247,227,650,480` B (`230.25 GiB`; `50` files) |
| Variant `fp8` | `nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8` | `744b1880a37996c5d56bf454ae164dfd74d77c4e` | `128,350,001,680` B (`119.54 GiB`; `26` files) |
| Variant `nvfp4` | `nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4` | `ff433f5493e25d631c9f12b5d55c674229923d02` | `80,317,948,856` B (`74.80 GiB`; `17` files) |
| Additional: MTPv2 draft head | `nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2` | `c929f8a55d0527fea9f58b4cedc9e0c855cfc421` | `5,884,780,728` B (`5.48 GiB`; `1` files) |
| Additional: lineage (pre-trained base) | `nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-Base-BF16` | `b4cc202094ea3644bc4461c9fe58ec8b6a3695eb` | `247,227,652,064` B (`230.25 GiB`; `50` files) |

Every safetensors header of the BF16, FP8, NVFP4 and MTPv2 repositories was read with HTTP Range requests; tensor values were not downloaded. README snapshots are byte-identical copies (see [README](README.md#hugging-face-readme-snapshots)).

## Hugging Face: BF16 export

- `nemotron-3-super-CARD`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16 model card (pinned SHA 2dc98e2afe4f)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16/raw/2dc98e2afe4face0e4ce40972a915c45368bd34a/README.md) (local snapshot: [huggingface/README.md](huggingface/README.md), SHA-256 `cade76c064eda90d4f53e12614f45816ae6cfe43dacc8a9410abcc2fc7a17e59`)
- `nemotron-3-super-CFG`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16 config.json (pinned SHA 2dc98e2afe4f)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16/raw/2dc98e2afe4face0e4ce40972a915c45368bd34a/config.json)
- `nemotron-3-super-GENCFG`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16 generation_config.json (pinned SHA 2dc98e2afe4f)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16/raw/2dc98e2afe4face0e4ce40972a915c45368bd34a/generation_config.json)
- `nemotron-3-super-CODE`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16 modeling_nemotron_h.py (pinned SHA 2dc98e2afe4f)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16/raw/2dc98e2afe4face0e4ce40972a915c45368bd34a/modeling_nemotron_h.py)
- `nemotron-3-super-CFG-CODE`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16 configuration_nemotron_h.py (pinned SHA 2dc98e2afe4f)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16/raw/2dc98e2afe4face0e4ce40972a915c45368bd34a/configuration_nemotron_h.py)
- `nemotron-3-super-PARSER`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16 super_v3_reasoning_parser.py (pinned SHA 2dc98e2afe4f)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16/raw/2dc98e2afe4face0e4ce40972a915c45368bd34a/super_v3_reasoning_parser.py)
- `nemotron-3-super-CHAT-TEMPLATE`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16 chat_template.jinja (pinned SHA 2dc98e2afe4f)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16/raw/2dc98e2afe4face0e4ce40972a915c45368bd34a/chat_template.jinja)
- `nemotron-3-super-INDEX`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16 model.safetensors.index.json (pinned SHA 2dc98e2afe4f)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16/raw/2dc98e2afe4face0e4ce40972a915c45368bd34a/model.safetensors.index.json)
- `nemotron-3-super-API`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16 Hub API model info at the pinned SHA 2dc98e2afe4f](https://huggingface.co/api/models/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16/revision/2dc98e2afe4face0e4ce40972a915c45368bd34a)
- `nemotron-3-super-TREE`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16 file tree (pinned SHA 2dc98e2afe4f)](https://huggingface.co/api/models/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16/tree/2dc98e2afe4face0e4ce40972a915c45368bd34a?recursive=true&expand=false)
- `nemotron-3-super-HEADERS`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16 safetensors headers via HTTP Range requests (pinned SHA 2dc98e2afe4f)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16/resolve/2dc98e2afe4face0e4ce40972a915c45368bd34a/)

## Hugging Face: FP8 export

- `nemotron-3-super-FP8-CARD`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8 model card (pinned SHA 744b1880a379)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8/raw/744b1880a37996c5d56bf454ae164dfd74d77c4e/README.md) (local snapshot: [huggingface/fp8/README.md](huggingface/fp8/README.md), SHA-256 `7d8cf610376dc7668b788b082b53c4b39229b3b0df5478f5504ba07e6a960228`)
- `nemotron-3-super-FP8-CFG`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8 config.json (pinned SHA 744b1880a379)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8/raw/744b1880a37996c5d56bf454ae164dfd74d77c4e/config.json)
- `nemotron-3-super-FP8-QCFG`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8 hf_quant_config.json (pinned SHA 744b1880a379)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8/raw/744b1880a37996c5d56bf454ae164dfd74d77c4e/hf_quant_config.json)
- `nemotron-3-super-FP8-INDEX`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8 model.safetensors.index.json via resolve (pinned SHA 744b1880a379)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8/resolve/744b1880a37996c5d56bf454ae164dfd74d77c4e/model.safetensors.index.json)
- `nemotron-3-super-FP8-API`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8 Hub API model info at the pinned SHA 744b1880a379](https://huggingface.co/api/models/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8/revision/744b1880a37996c5d56bf454ae164dfd74d77c4e)
- `nemotron-3-super-FP8-TREE`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8 file tree (pinned SHA 744b1880a379)](https://huggingface.co/api/models/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8/tree/744b1880a37996c5d56bf454ae164dfd74d77c4e?recursive=true&expand=false)
- `nemotron-3-super-FP8-HEADERS`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8 safetensors headers via HTTP Range requests (pinned SHA 744b1880a379)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-FP8/resolve/744b1880a37996c5d56bf454ae164dfd74d77c4e/)

## Hugging Face: NVFP4 export

- `nemotron-3-super-NVFP4-CARD`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4 model card (pinned SHA ff433f5493e2)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4/raw/ff433f5493e25d631c9f12b5d55c674229923d02/README.md) (local snapshot: [huggingface/nvfp4/README.md](huggingface/nvfp4/README.md), SHA-256 `75a09249ef13176b32cc198bae54d83c234d4bf3f75ec996b59ad81f902b68cd`)
- `nemotron-3-super-NVFP4-CFG`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4 config.json (pinned SHA ff433f5493e2)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4/raw/ff433f5493e25d631c9f12b5d55c674229923d02/config.json)
- `nemotron-3-super-NVFP4-QCFG`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4 hf_quant_config.json (pinned SHA ff433f5493e2)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4/raw/ff433f5493e25d631c9f12b5d55c674229923d02/hf_quant_config.json)
- `nemotron-3-super-NVFP4-PARSER`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4 super_v3_reasoning_parser.py (pinned SHA ff433f5493e2)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4/raw/ff433f5493e25d631c9f12b5d55c674229923d02/super_v3_reasoning_parser.py)
- `nemotron-3-super-NVFP4-INDEX`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4 model.safetensors.index.json via resolve (pinned SHA ff433f5493e2)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4/resolve/ff433f5493e25d631c9f12b5d55c674229923d02/model.safetensors.index.json)
- `nemotron-3-super-NVFP4-API`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4 Hub API model info at the pinned SHA ff433f5493e2](https://huggingface.co/api/models/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4/revision/ff433f5493e25d631c9f12b5d55c674229923d02)
- `nemotron-3-super-NVFP4-TREE`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4 file tree (pinned SHA ff433f5493e2)](https://huggingface.co/api/models/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4/tree/ff433f5493e25d631c9f12b5d55c674229923d02?recursive=true&expand=false)
- `nemotron-3-super-NVFP4-HEADERS`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4 safetensors headers via HTTP Range requests (pinned SHA ff433f5493e2)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4/resolve/ff433f5493e25d631c9f12b5d55c674229923d02/)

## Hugging Face: MTPv2 head

- `nemotron-3-super-MTPV2-CARD`: [nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2 model card (pinned SHA c929f8a55d05)](https://huggingface.co/nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2/raw/c929f8a55d0527fea9f58b4cedc9e0c855cfc421/README.md) (local snapshot: [huggingface/additional/nvidia--Nemotron-3-Super-120B-A12B-BF16-MTPv2/README.md](huggingface/additional/nvidia--Nemotron-3-Super-120B-A12B-BF16-MTPv2/README.md), SHA-256 `505b2b8d7626f14865e70de71d5c49025e9137af23082ce531108ad7c5fe49e7`)
- `nemotron-3-super-MTPV2-CFG`: [nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2 config.json (pinned SHA c929f8a55d05)](https://huggingface.co/nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2/raw/c929f8a55d0527fea9f58b4cedc9e0c855cfc421/config.json)
- `nemotron-3-super-MTPV2-CFG-CODE`: [nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2 configuration_nemotron_h.py (pinned SHA c929f8a55d05)](https://huggingface.co/nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2/raw/c929f8a55d0527fea9f58b4cedc9e0c855cfc421/configuration_nemotron_h.py)
- `nemotron-3-super-MTPV2-INDEX`: [nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2 model.safetensors.index.json (pinned SHA c929f8a55d05)](https://huggingface.co/nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2/raw/c929f8a55d0527fea9f58b4cedc9e0c855cfc421/model.safetensors.index.json)
- `nemotron-3-super-MTPV2-API`: [nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2 Hub API model info at the pinned SHA c929f8a55d05](https://huggingface.co/api/models/nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2/revision/c929f8a55d0527fea9f58b4cedc9e0c855cfc421)
- `nemotron-3-super-MTPV2-TREE`: [nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2 file tree (pinned SHA c929f8a55d05)](https://huggingface.co/api/models/nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2/tree/c929f8a55d0527fea9f58b4cedc9e0c855cfc421?recursive=true&expand=false)
- `nemotron-3-super-MTPV2-HEADERS`: [nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2 safetensors headers via HTTP Range requests (pinned SHA c929f8a55d05)](https://huggingface.co/nvidia/Nemotron-3-Super-120B-A12B-BF16-MTPv2/resolve/c929f8a55d0527fea9f58b4cedc9e0c855cfc421/)

## Hugging Face: Base-BF16 lineage

- `nemotron-3-super-BASE-CARD`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-Base-BF16 model card (pinned SHA b4cc202094ea)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-Base-BF16/raw/b4cc202094ea3644bc4461c9fe58ec8b6a3695eb/README.md) (local snapshot: [huggingface/additional/nvidia--NVIDIA-Nemotron-3-Super-120B-A12B-Base-BF16/README.md](huggingface/additional/nvidia--NVIDIA-Nemotron-3-Super-120B-A12B-Base-BF16/README.md), SHA-256 `d7796da5b6a9ab61439a18024a2b3a070d3b5624fcd163eb52278e84ecc0141b`)
- `nemotron-3-super-BASE-CFG`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-Base-BF16 config.json (pinned SHA b4cc202094ea)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-Base-BF16/raw/b4cc202094ea3644bc4461c9fe58ec8b6a3695eb/config.json)
- `nemotron-3-super-BASE-API`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-Base-BF16 Hub API model info at the pinned SHA b4cc202094ea](https://huggingface.co/api/models/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-Base-BF16/revision/b4cc202094ea3644bc4461c9fe58ec8b6a3695eb)
- `nemotron-3-super-BASE-TREE`: [nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-Base-BF16 file tree (pinned SHA b4cc202094ea)](https://huggingface.co/api/models/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-Base-BF16/tree/b4cc202094ea3644bc4461c9fe58ec8b6a3695eb?recursive=true&expand=false)

## Official recipes

- `nemotron-3-super-VLLM-RECIPE`: [vLLM Serving Recipe: nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16 (default rendering)](https://recipes.vllm.ai/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16.md)
- `nemotron-3-super-VLLM-RECIPE-B300`: [vLLM Serving Recipe renderings for hardware=b300 (seven query strings)](https://recipes.vllm.ai/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16.md?variant=fp8&hardware=b300)
- `nemotron-3-super-SGLANG-COOKBOOK`: [SGLang Cookbook: NVIDIA Nemotron3-Super](https://docs.sglang.io/cookbook/autoregressive/NVIDIA/Nemotron3-Super.md)

## vLLM v0.35.0 source (`4cc0dd4cb9`)

- `nemotron-3-super-VLLM-MODEL`: [vLLM v0.35.0 nemotron_h.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/nemotron_h.py)
- `nemotron-3-super-VLLM-MTP`: [vLLM v0.35.0 nemotron_h_mtp.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/nemotron_h_mtp.py)
- `nemotron-3-super-VLLM-MODELOPT`: [vLLM v0.35.0 modelopt.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/quantization/modelopt.py)
- `nemotron-3-super-VLLM-HYBRID-CFG`: [vLLM v0.35.0 model_executor/models/config.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/config.py)
- `nemotron-3-super-VLLM-CONFIG`: [vLLM v0.35.0 config/vllm.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/config/vllm.py)
- `nemotron-3-super-VLLM-CACHE`: [vLLM v0.35.0 config/cache.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/config/cache.py)
- `nemotron-3-super-VLLM-MAMBA-CFG`: [vLLM v0.35.0 config/mamba.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/config/mamba.py)
- `nemotron-3-super-VLLM-MAMBA-UTILS`: [vLLM v0.35.0 mamba_utils.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/mamba/mamba_utils.py)
- `nemotron-3-super-VLLM-BLOCK-ALIGN`: [vLLM v0.35.0 platforms/interface.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/platforms/interface.py)
- `nemotron-3-super-VLLM-ARGS`: [vLLM v0.35.0 engine/arg_utils.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/engine/arg_utils.py)
- `nemotron-3-super-VLLM-FRONTEND-ARGS`: [vLLM v0.35.0 entrypoints/common/cli_args.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/entrypoints/common/cli_args.py)
- `nemotron-3-super-VLLM-SPEC`: [vLLM v0.35.0 config/speculative.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/config/speculative.py)
- `nemotron-3-super-VLLM-PARSER`: [vLLM v0.35.0 parser/nemotron_v3.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/parser/nemotron_v3.py)
- `nemotron-3-super-VLLM-REASONING-REG`: [vLLM v0.35.0 reasoning/__init__.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/reasoning/__init__.py)
- `nemotron-3-super-VLLM-TOOL-REG`: [vLLM v0.35.0 tool_parsers/__init__.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/tool_parsers/__init__.py)
- `nemotron-3-super-VLLM-REQS`: [vLLM v0.35.0 requirements/common.txt](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/requirements/common.txt)
- `nemotron-3-super-VLLM-MODEL-CONFIG`: [vLLM v0.35.0 config/model.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/config/model.py)
- `nemotron-3-super-VLLM-UTILS`: [vLLM v0.35.0 model_executor/models/utils.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/utils.py)
- `nemotron-3-super-VLLM-KVCACHE-UTILS`: [vLLM v0.35.0 v1/core/kv_cache_utils.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/kv_cache_utils.py)
- `nemotron-3-super-VLLM-MTP-SPECCFG`: [vLLM v0.35.0 v1/worker/gpu/spec_decode/mtp/config.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/worker/gpu/spec_decode/mtp/config.py)
- `nemotron-3-super-VLLM-SPECULATOR-CFG`: [vLLM v0.35.0 v1/worker/gpu/spec_decode/speculator_config.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/worker/gpu/spec_decode/speculator_config.py)
- `nemotron-3-super-VLLM-EAGLE-CFG`: [vLLM v0.35.0 v1/worker/gpu/spec_decode/eagle/config.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/worker/gpu/spec_decode/eagle/config.py)
- `nemotron-3-super-VLLM-MTP-SPECULATOR`: [vLLM v0.35.0 v1/worker/gpu/spec_decode/mtp/speculator.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/worker/gpu/spec_decode/mtp/speculator.py)
- `nemotron-3-super-VLLM-EAGLE-UTILS`: [vLLM v0.35.0 v1/worker/gpu/spec_decode/eagle/utils.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/worker/gpu/spec_decode/eagle/utils.py)
- `nemotron-3-super-VLLM-LOADER`: [vLLM v0.35.0 model_executor/model_loader/__init__.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/model_loader/__init__.py)
- `nemotron-3-super-VLLM-INTERFACES`: [vLLM v0.35.0 model_executor/models/interfaces.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/interfaces.py)
- `nemotron-3-super-VLLM-TF-CONFIGS`: [vLLM v0.35.0 transformers_utils/configs/__init__.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/transformers_utils/configs/__init__.py)

## SGLang v1.0.0 source (`168f85b3a1`)

- `nemotron-3-super-SGLANG-MODEL`: [SGLang v1.0.0 models/nemotron_h.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/models/nemotron_h.py)
- `nemotron-3-super-SGLANG-MTP`: [SGLang v1.0.0 models/nemotron_h_mtp.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/models/nemotron_h_mtp.py)
- `nemotron-3-super-SGLANG-NVFP4-LAYOUT`: [SGLang v1.0.0 models/nemotron_h_nvfp4_layout.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/models/nemotron_h_nvfp4_layout.py)
- `nemotron-3-super-SGLANG-MODELOPT`: [SGLang v1.0.0 modelopt_quant.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/layers/quantization/modelopt_quant.py)
- `nemotron-3-super-SGLANG-QUANT-BASE`: [SGLang v1.0.0 quantization/base_config.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/layers/quantization/base_config.py)
- `nemotron-3-super-SGLANG-MODEL-CONFIG`: [SGLang v1.0.0 configs/model_config.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/configs/model_config.py)
- `nemotron-3-super-SGLANG-NH-CONFIG`: [SGLang v1.0.0 configs/nemotron_h.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/configs/nemotron_h.py)
- `nemotron-3-super-SGLANG-MAMBA-UTILS`: [SGLang v1.0.0 configs/mamba_utils.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/configs/mamba_utils.py)
- `nemotron-3-super-SGLANG-ARGS-EXEC`: [SGLang v1.0.0 arg_groups/fields/exec_.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/fields/exec_.py)
- `nemotron-3-super-SGLANG-ARGS-SPEC`: [SGLang v1.0.0 arg_groups/fields/spec.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/fields/spec.py)
- `nemotron-3-super-SGLANG-ARGS-PARALLEL`: [SGLang v1.0.0 arg_groups/fields/parallel.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/fields/parallel.py)
- `nemotron-3-super-SGLANG-ARGS-MODEL`: [SGLang v1.0.0 arg_groups/fields/model.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/fields/model.py)
- `nemotron-3-super-SGLANG-ARG-UTILS`: [SGLang v1.0.0 arg_groups/arg_utils.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/arg_utils.py)
- `nemotron-3-super-SGLANG-CHOICES`: [SGLang v1.0.0 arg_groups/choices.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/choices.py)
- `nemotron-3-super-SGLANG-SERVER-ARGS`: [SGLang v1.0.0 server_args.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/server_args.py)
- `nemotron-3-super-SGLANG-OVERRIDES`: [SGLang v1.0.0 arg_groups/overrides.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/overrides.py)
- `nemotron-3-super-SGLANG-SPEC-HOOK`: [SGLang v1.0.0 arg_groups/speculative_hook.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/speculative_hook.py)
- `nemotron-3-super-SGLANG-MAMBA-HOOK`: [SGLang v1.0.0 arg_groups/mamba_hook.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/mamba_hook.py)
- `nemotron-3-super-SGLANG-PARSERS`: [SGLang v1.0.0 parser/reasoning_parser.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/parser/reasoning_parser.py)
- `nemotron-3-super-SGLANG-TOOL-NAMES`: [SGLang v1.0.0 function_call/parser_names.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/function_call/parser_names.py)
- `nemotron-3-super-SGLANG-ENV`: [SGLang v1.0.0 environ.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/environ.py)
- `nemotron-3-super-SGLANG-RUNTIME-CTX`: [SGLang v1.0.0 runtime_context.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/runtime_context.py)
- `nemotron-3-super-SGLANG-DEVICE`: [SGLang v1.0.0 utils/device.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/utils/device.py)
- `nemotron-3-super-SGLANG-UTILS-INIT`: [SGLang v1.0.0 utils/__init__.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/utils/__init__.py)
- `nemotron-3-super-SGLANG-SERVING-HOOK`: [SGLang v1.0.0 arg_groups/serving_hook.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/serving_hook.py)
- `nemotron-3-super-SGLANG-HF-CONFIG`: [SGLang v1.0.0 hf_transformers/config.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/hf_transformers/config.py)
- `nemotron-3-super-SGLANG-HF-COMMON`: [SGLang v1.0.0 hf_transformers/common.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/hf_transformers/common.py)
- `nemotron-3-super-SGLANG-QUANT-REG`: [SGLang v1.0.0 layers/quantization/__init__.py](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/layers/quantization/__init__.py)

## Transformers v5.16.1 source (commit `93c8b7b485`)

- `nemotron-3-super-TF-NATIVE-CFG`: [Transformers v5.16.1 (commit 93c8b7b4) native NemotronHConfig](https://raw.githubusercontent.com/huggingface/transformers/93c8b7b485963a10800c91f55304db6be211c2bd/src/transformers/models/nemotron_h/configuration_nemotron_h.py)
- `nemotron-3-super-TF-AUTOCONFIG`: [Transformers v5.16.1 (commit 93c8b7b4) AutoConfig](https://raw.githubusercontent.com/huggingface/transformers/93c8b7b485963a10800c91f55304db6be211c2bd/src/transformers/models/auto/configuration_auto.py)
- `nemotron-3-super-TF-AUTO-MAPPINGS`: [Transformers v5.16.1 (commit 93c8b7b4) auto_mappings.py](https://raw.githubusercontent.com/huggingface/transformers/93c8b7b485963a10800c91f55304db6be211c2bd/src/transformers/models/auto/auto_mappings.py)

## Registered sources reused

- `D09-VLLM-V035-REL` / `D09-VLLM-V035-REG` / `D09-VLLM-V035-IMG`: [vLLM v0.35.0 release](https://github.com/vllm-project/vllm/releases/tag/v0.35.0), [pinned registry.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/registry.py) (lines 184-185 `NemotronHForCausalLM`, line 762 `NemotronHMTPModel`) and image metadata
- `D09-SGLANG-V100-REL` / `D09-SGLANG-V100-MODELS` / `D09-SGLANG-V100-IMG`: [SGLang v1.0.0 release](https://github.com/sgl-project/sglang/releases/tag/v1.0.0), pinned `srt/models` listing (contains `nemotron_h.py`, `nemotron_h_mtp.py`, `nemotron_h_nvfp4_layout.py`, `nemotron_h_utils.py`) and image metadata
- `D09-KSERVE-REL`: [KServe releases](https://github.com/kserve/kserve/releases)
- `nemotron-3-super-120b-a12b-AA-V502`: [Artificial Analysis Intelligence Index v5.0.2 record](../../../catalog/aa-intelligence-index.json) (registered with the AA catalog, not with this family)

[Return to the model overview](README.md)
