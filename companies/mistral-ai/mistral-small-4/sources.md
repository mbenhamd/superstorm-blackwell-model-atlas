# Mistral Small 4: sources

All primary sources below were retrieved on **2026-12-11 UTC**. Each ID is defined once, with URL, retrieval time, revision, claim and response SHA-256, in [evidence/sources.json](../../../evidence/sources.json); artifact pins are in [evidence/upstreams.lock.json](../../../evidence/upstreams.lock.json).

## Checkpoint revisions

| Artifact | Immutable revision | Listed safetensors bytes |
| --- | --- | ---: |
| `mistralai/Mistral-Small-4-119B-2603` (FP8; two serializations) | `7ecb947bde3885a67436a956c76681660eb32456` | `241,850,185,032` B in total: `120,927,211,096` B Mistral-native `consolidated-*` + `120,922,973,936` B Transformers `model-*`; one set is loaded |
| `mistralai/Mistral-Small-4-119B-2603-NVFP4` | `084d6258f872f17ebb2e0cd77bed0f1d5c1c1a73` | `70,808,028,368` B (`consolidated-*` only) |
| `RedHatAI/Mistral-Small-4-119B-2603` (redistribution) | `c40904333af866e11f410f729d83e1035f248222` | `241,850,185,032` B (same LFS objects as the publisher pin) |
| `RedHatAI/Mistral-Small-4-119B-2603-NVFP4` (redistribution) | `6b0ef4c746c5672817e6ac6f6a56cceae9af7195` | `70,808,028,368` B (same LFS objects as the publisher NVFP4 pin) |
| `mistralai/Mistral-Small-4-119B-2603-eagle` (publisher drafter) | `452014facb0bf9f50076ac85507694cb11b38edf` | `391,695,220` B |
| `RedHatAI/Mistral-Small-4-119B-2603-speculator.dspark` (third-party drafter) | `1dcfc8a0c2cef296881de0b0752f383ae6d2a07f` | `4,563,519,194` B (`model.safetensors`; training-state `.pt` files excluded) |
| `RedHatAI/Mistral-Small-4-119B-2603.dflash` (third-party drafter) | `71650b5580abdc97a5e0bf0b02e93a9a4105d5de` | `4,429,292,376` B |
| `mistralai/Mistral-Small-3.2-24B-Instruct-2506` (lineage only, not a variant) | `95a6d26c4bfb886c58daf9d3f7332c857cb27b43` | not catalogued |

## Publisher checkpoint `mistralai/Mistral-Small-4-119B-2603`

- `mistral-small-4-CARD` — [mistralai/Mistral-Small-4-119B-2603 model card (pinned SHA 7ecb947bde)](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/README.md) (local unmodified snapshot: [huggingface/README.md](huggingface/README.md), SHA-256 `243f9d4f6cdb5644ca93d34d2e002822cb946803a6a7e3aed39b56d6ceeb1996`)
- `mistral-small-4-CFG` — [mistralai/Mistral-Small-4-119B-2603 config.json (pinned SHA 7ecb947bde)](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/config.json)
- `mistral-small-4-PARAMS` — [mistralai/Mistral-Small-4-119B-2603 params.json (pinned SHA 7ecb947bde)](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/params.json)
- `mistral-small-4-GENCFG` — [mistralai/Mistral-Small-4-119B-2603 generation_config.json (pinned SHA 7ecb947bde)](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/generation_config.json)
- `mistral-small-4-CHAT-TEMPLATE` — [mistralai/Mistral-Small-4-119B-2603 chat_template.jinja (pinned SHA 7ecb947bde)](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/chat_template.jinja)
- `mistral-small-4-HF-INDEX` — [mistralai/Mistral-Small-4-119B-2603 model.safetensors.index.json (pinned SHA 7ecb947bde)](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/model.safetensors.index.json)
- `mistral-small-4-NATIVE-INDEX` — [mistralai/Mistral-Small-4-119B-2603 consolidated.safetensors.index.json (pinned SHA 7ecb947bde)](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/raw/7ecb947bde3885a67436a956c76681660eb32456/consolidated.safetensors.index.json)
- `mistral-small-4-API` — [mistralai/Mistral-Small-4-119B-2603 Hub API record](https://huggingface.co/api/models/mistralai/Mistral-Small-4-119B-2603)
- `mistral-small-4-TREE` — [mistralai/Mistral-Small-4-119B-2603 file tree (pinned SHA 7ecb947bde)](https://huggingface.co/api/models/mistralai/Mistral-Small-4-119B-2603/tree/7ecb947bde3885a67436a956c76681660eb32456?recursive=true&expand=false)
- `mistral-small-4-HEADERS` — [Safetensors headers of all 10 weight files of mistralai/Mistral-Small-4-119B-2603 (HTTP Range reads at 7ecb947bde) plus selected BF16 scale values](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603/tree/7ecb947bde3885a67436a956c76681660eb32456)

## Publisher EAGLE draft

- `mistral-small-4-EAGLE-CARD` — [mistralai/Mistral-Small-4-119B-2603-eagle model card (pinned SHA 452014facb)](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603-eagle/raw/452014facb0bf9f50076ac85507694cb11b38edf/README.md) (local unmodified snapshot: [huggingface/additional/mistralai--Mistral-Small-4-119B-2603-eagle/README.md](huggingface/additional/mistralai--Mistral-Small-4-119B-2603-eagle/README.md), SHA-256 `320248f2d312481711c37c87ee8b90d0a7546e8a753b93e78d6b20624a15b5ba`)
- `mistral-small-4-EAGLE-PARAMS` — [mistralai/Mistral-Small-4-119B-2603-eagle params.json (pinned SHA 452014facb)](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603-eagle/raw/452014facb0bf9f50076ac85507694cb11b38edf/params.json)
- `mistral-small-4-EAGLE-TREE` — [mistralai/Mistral-Small-4-119B-2603-eagle file tree (pinned SHA 452014facb)](https://huggingface.co/api/models/mistralai/Mistral-Small-4-119B-2603-eagle/tree/452014facb0bf9f50076ac85507694cb11b38edf?recursive=true&expand=false)
- `mistral-small-4-EAGLE-HEADERS` — [Safetensors header of mistralai/Mistral-Small-4-119B-2603-eagle consolidated.safetensors (HTTP Range read at 452014facb)](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603-eagle/tree/452014facb0bf9f50076ac85507694cb11b38edf)

## Publisher NVFP4 export

- `mistral-small-4-NVFP4-CARD` — [mistralai/Mistral-Small-4-119B-2603-NVFP4 model card (pinned SHA 084d6258f8)](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603-NVFP4/raw/084d6258f872f17ebb2e0cd77bed0f1d5c1c1a73/README.md) (local unmodified snapshot: [huggingface/nvfp4/README.md](huggingface/nvfp4/README.md), SHA-256 `4ac7da1b14ee8461ab1d9f25610744bcf15d89fb1fc637d42694ccd10bc70182`)
- `mistral-small-4-NVFP4-PARAMS` — [mistralai/Mistral-Small-4-119B-2603-NVFP4 params.json (pinned SHA 084d6258f8)](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603-NVFP4/raw/084d6258f872f17ebb2e0cd77bed0f1d5c1c1a73/params.json)
- `mistral-small-4-NVFP4-TREE` — [mistralai/Mistral-Small-4-119B-2603-NVFP4 file tree (pinned SHA 084d6258f8)](https://huggingface.co/api/models/mistralai/Mistral-Small-4-119B-2603-NVFP4/tree/084d6258f872f17ebb2e0cd77bed0f1d5c1c1a73?recursive=true&expand=false)
- `mistral-small-4-NVFP4-HEADERS` — [Safetensors headers of all 13 weight files of mistralai/Mistral-Small-4-119B-2603-NVFP4 (HTTP Range reads at 084d6258f8)](https://huggingface.co/mistralai/Mistral-Small-4-119B-2603-NVFP4/tree/084d6258f872f17ebb2e0cd77bed0f1d5c1c1a73)

## Red Hat redistributions and drafters

- `mistral-small-4-REDHAT-CARD` — [RedHatAI/Mistral-Small-4-119B-2603 model card (pinned SHA c40904333a)](https://huggingface.co/RedHatAI/Mistral-Small-4-119B-2603/raw/c40904333af866e11f410f729d83e1035f248222/README.md) (local unmodified snapshot: [huggingface/redhat/README.md](huggingface/redhat/README.md), SHA-256 `9640dee5c43f13122c37bcfd40798e7b3a997ca593960bb5c3f5051274d206ec`)
- `mistral-small-4-REDHAT-TREE` — [RedHatAI/Mistral-Small-4-119B-2603 file tree (pinned SHA c40904333a)](https://huggingface.co/api/models/RedHatAI/Mistral-Small-4-119B-2603/tree/c40904333af866e11f410f729d83e1035f248222?recursive=true&expand=false)
- `mistral-small-4-REDHAT-NVFP4-CARD` — [RedHatAI/Mistral-Small-4-119B-2603-NVFP4 model card (pinned SHA 6b0ef4c746)](https://huggingface.co/RedHatAI/Mistral-Small-4-119B-2603-NVFP4/raw/6b0ef4c746c5672817e6ac6f6a56cceae9af7195/README.md) (local unmodified snapshot: [huggingface/redhat-nvfp4/README.md](huggingface/redhat-nvfp4/README.md), SHA-256 `4354c86d8db24e3915fa03f6d59afda15f8d0a1a7efe1a66c5c6dd0e0e9373a7`)
- `mistral-small-4-REDHAT-NVFP4-TREE` — [RedHatAI/Mistral-Small-4-119B-2603-NVFP4 file tree (pinned SHA 6b0ef4c746)](https://huggingface.co/api/models/RedHatAI/Mistral-Small-4-119B-2603-NVFP4/tree/6b0ef4c746c5672817e6ac6f6a56cceae9af7195?recursive=true&expand=false)
- `mistral-small-4-REDHAT-DSPARK-CARD` — [RedHatAI/Mistral-Small-4-119B-2603-speculator.dspark model card (pinned SHA 1dcfc8a0c2)](https://huggingface.co/RedHatAI/Mistral-Small-4-119B-2603-speculator.dspark/raw/1dcfc8a0c2cef296881de0b0752f383ae6d2a07f/README.md) (local unmodified snapshot: [huggingface/additional/RedHatAI--Mistral-Small-4-119B-2603-speculator.dspark/README.md](huggingface/additional/RedHatAI--Mistral-Small-4-119B-2603-speculator.dspark/README.md), SHA-256 `9cd883919804e90279cebfe19bbe3d94f05f0a0933e1f9f8abbf0a1e17a6a35b`)
- `mistral-small-4-REDHAT-DSPARK-CFG` — [RedHatAI/Mistral-Small-4-119B-2603-speculator.dspark config.json (pinned SHA 1dcfc8a0c2)](https://huggingface.co/RedHatAI/Mistral-Small-4-119B-2603-speculator.dspark/raw/1dcfc8a0c2cef296881de0b0752f383ae6d2a07f/config.json)
- `mistral-small-4-REDHAT-DSPARK-TREE` — [RedHatAI/Mistral-Small-4-119B-2603-speculator.dspark file tree (pinned SHA 1dcfc8a0c2)](https://huggingface.co/api/models/RedHatAI/Mistral-Small-4-119B-2603-speculator.dspark/tree/1dcfc8a0c2cef296881de0b0752f383ae6d2a07f?recursive=true&expand=false)
- `mistral-small-4-REDHAT-DFLASH-CARD` — [RedHatAI/Mistral-Small-4-119B-2603.dflash model card (pinned SHA 71650b5580)](https://huggingface.co/RedHatAI/Mistral-Small-4-119B-2603.dflash/raw/71650b5580abdc97a5e0bf0b02e93a9a4105d5de/README.md) (local unmodified snapshot: [huggingface/additional/RedHatAI--Mistral-Small-4-119B-2603.dflash/README.md](huggingface/additional/RedHatAI--Mistral-Small-4-119B-2603.dflash/README.md), SHA-256 `6c8e9a1c55b6a0aa901e11844377ff914dce8f9bf1b9eb99940e492e6d71eb8f`)
- `mistral-small-4-REDHAT-DFLASH-CFG` — [RedHatAI/Mistral-Small-4-119B-2603.dflash config.json (pinned SHA 71650b5580)](https://huggingface.co/RedHatAI/Mistral-Small-4-119B-2603.dflash/raw/71650b5580abdc97a5e0bf0b02e93a9a4105d5de/config.json)
- `mistral-small-4-REDHAT-DFLASH-TREE` — [RedHatAI/Mistral-Small-4-119B-2603.dflash file tree (pinned SHA 71650b5580)](https://huggingface.co/api/models/RedHatAI/Mistral-Small-4-119B-2603.dflash/tree/71650b5580abdc97a5e0bf0b02e93a9a4105d5de?recursive=true&expand=false)

## Hub search, related and lineage repositories

- `mistral-small-4-HUB-SEARCH` — [Hugging Face Hub search for Mistral Small 4 exports (2026-12-11)](https://huggingface.co/api/models?search=Mistral-Small-4&limit=200&sort=downloads)
- `mistral-small-4-HUB-NVIDIA` — [Hugging Face Hub query for NVIDIA Mistral Small 4 exports (2026-12-11)](https://huggingface.co/api/models?author=nvidia&search=Small-4&limit=100)
- `mistral-small-4-LEANSTRAL-API` — [mistralai/Leanstral-2603 Hub API record](https://huggingface.co/api/models/mistralai/Leanstral-2603)
- `mistral-small-4-LARGE3-PARAMS` — [mistralai/Mistral-Large-3-675B-Instruct-2512 params.json (pinned SHA 51330c9da6)](https://huggingface.co/mistralai/Mistral-Large-3-675B-Instruct-2512/raw/51330c9da67945183568346369a07be224e5e1b0/params.json)
- `mistral-small-4-SMALL32-CFG` — [mistralai/Mistral-Small-3.2-24B-Instruct-2506 config.json (pinned SHA 95a6d26c4b)](https://huggingface.co/mistralai/Mistral-Small-3.2-24B-Instruct-2506/raw/95a6d26c4bfb886c58daf9d3f7332c857cb27b43/config.json)

## Engine sources: vLLM v0.35.0 (`4cc0dd4cb95e7cbe783e2532778520cfda95b914`)

- `D09-VLLM-V035-REL` / `D09-VLLM-V035-REG` / `D09-VLLM-V035-IMG` — [vLLM v0.35.0 release](https://github.com/vllm-project/vllm/releases/tag/v0.35.0), [pinned registry.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/registry.py) and image digest
- `mistral-small-4-VLLM-ARGPARSE-UTILS` — [vLLM v0.35.0 FlexibleArgumentParser](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/utils/argparse_utils.py)
- `mistral-small-4-VLLM-ARGS` — [vLLM v0.35.0 engine CLI arguments](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/engine/arg_utils.py)
- `mistral-small-4-VLLM-CLI-ARGS` — [vLLM v0.35.0 frontend CLI arguments](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/entrypoints/common/cli_args.py)
- `mistral-small-4-VLLM-CONFIG-FORMAT` — [vLLM v0.35.0 configuration format selection](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/transformers_utils/config.py)
- `mistral-small-4-VLLM-CT` — [vLLM v0.35.0 compressed-tensors scheme selection](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/quantization/compressed_tensors/compressed_tensors.py)
- `mistral-small-4-VLLM-CUDA-PRIORITY` — [vLLM v0.35.0 CUDA attention backend priorities](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/platforms/cuda.py)
- `mistral-small-4-VLLM-CUTLASS-MLA` — [vLLM v0.35.0 CUTLASS_MLA backend](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/attention/backends/mla/cutlass_mla.py)
- `mistral-small-4-VLLM-DSV2` — [vLLM v0.35.0 DeepSeek-V2/V3 model code](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/deepseek_v2.py)
- `mistral-small-4-VLLM-DTYPE` — [vLLM v0.35.0 model dtype inference](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/transformers_utils/model_arch_config_convertor.py)
- `mistral-small-4-VLLM-FA-MLA` — [vLLM v0.35.0 FLASH_ATTN_MLA backend](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/attention/backends/mla/flashattn_mla.py)
- `mistral-small-4-VLLM-FI-MLA` — [vLLM v0.35.0 FLASHINFER_MLA backend](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/attention/backends/mla/flashinfer_mla.py)
- `mistral-small-4-VLLM-GATE-LINEAR` — [vLLM v0.35.0 MoE GateLinear](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/fused_moe/router/gate_linear.py)
- `mistral-small-4-VLLM-LOADER` — [vLLM v0.35.0 default weight loader](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/model_loader/default_loader.py)
- `mistral-small-4-VLLM-MISTRAL-CFG` — [vLLM v0.35.0 Mistral params.json adapter](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/transformers_utils/configs/mistral.py)
- `mistral-small-4-VLLM-ML3` — [vLLM v0.35.0 MistralLarge3ForCausalLM](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/mistral_large_3.py)
- `mistral-small-4-VLLM-ML3-EAGLE` — [vLLM v0.35.0 EagleMistralLarge3ForCausalLM](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/mistral_large_3_eagle.py)
- `mistral-small-4-VLLM-MLA-COMMON` — [vLLM v0.35.0 MLA common components](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/attention/mla_attention.py)
- `mistral-small-4-VLLM-MM-CFG` — [vLLM v0.35.0 MultiModalConfig](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/config/multimodal.py)
- `mistral-small-4-VLLM-MODEL-CONFIG` — [vLLM v0.35.0 ModelConfig](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/config/model.py)
- `mistral-small-4-VLLM-PARALLEL-CFG` — [vLLM v0.35.0 ParallelConfig](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/config/parallel.py)
- `mistral-small-4-VLLM-PIXTRAL` — [vLLM v0.35.0 PixtralForConditionalGeneration](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/pixtral.py)
- `mistral-small-4-VLLM-REASONING-REG` — [vLLM v0.35.0 reasoning parser registry](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/reasoning/__init__.py)
- `mistral-small-4-VLLM-RECIPE` — [vLLM in-tree recipe for Mistral-Small-4-119B-2603 at v0.35.0](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/recipes/models/mistralai/Mistral-Small-4-119B-2603.yaml)
- `mistral-small-4-VLLM-REPO-UTILS` — [vLLM v0.35.0 repository file helpers](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/transformers_utils/repo_utils.py)
- `mistral-small-4-VLLM-REQ-CUDA` — [vLLM v0.35.0 CUDA requirements](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/requirements/cuda.txt)
- `mistral-small-4-VLLM-SPEC` — [vLLM v0.35.0 SpeculativeConfig](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/config/speculative.py)
- `mistral-small-4-VLLM-TOKENIZER` — [vLLM v0.35.0 tokenizer registry](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/tokenizers/registry.py)
- `mistral-small-4-VLLM-TOOL-REG` — [vLLM v0.35.0 tool parser registry](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/tool_parsers/__init__.py)
- `mistral-small-4-VLLM-TORCH-UTILS` — [vLLM v0.35.0 dtype utilities](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/utils/torch_utils.py)
- `mistral-small-4-VLLM-TRITON-MLA` — [vLLM v0.35.0 TRITON_MLA backend](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/attention/backends/mla/triton_mla.py)
- `mistral-small-4-FLASHINFER-076-MLA` — [FlashInfer 0.7.6.post1 (tag commit f0f9df2bc4) flashinfer/mla/_utils.py](https://raw.githubusercontent.com/flashinfer-ai/flashinfer/f0f9df2bc4f0f8115cc128a6ea15891b2cd152bd/flashinfer/mla/_utils.py)

## Engine sources: SGLang v1.0.0 (`168f85b3a1d85935da845cef2dd7fdd777329db1`)

- `D09-SGLANG-V100-REL` / `D09-SGLANG-V100-MODELS` / `D09-SGLANG-V100-IMG` — [SGLang v1.0.0 release](https://github.com/sgl-project/sglang/releases/tag/v1.0.0), model directory and image index digest
- `mistral-small-4-SGLANG-ARG-UTILS` — [SGLang v1.0.0 argument utilities](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/arg_utils.py)
- `mistral-small-4-SGLANG-ATTN-REGISTRY` — [SGLang v1.0.0 attention backend registry](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/layers/attention/attention_registry.py)
- `mistral-small-4-SGLANG-CHOICES` — [SGLang v1.0.0 argument choices](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/choices.py)
- `mistral-small-4-SGLANG-CLI-SERVE` — [SGLang v1.0.0 sglang serve entry point](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/cli/serve.py)
- `mistral-small-4-SGLANG-COOKBOOK` — [SGLang cookbook: Mistral Small 4 at v1.0.0](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/docs/cookbook/autoregressive/Mistral/Mistral-Small-4.mdx)
- `mistral-small-4-SGLANG-DEVICE` — [SGLang v1.0.0 device utilities](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/utils/device.py)
- `mistral-small-4-SGLANG-DSV2` — [SGLang v1.0.0 DeepSeek-V2 model code](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/models/deepseek_v2.py)
- `mistral-small-4-SGLANG-DSV2-OVERRIDE` — [SGLang v1.0.0 DeepSeek-V2 family argument overrides](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/model_overrides/deepseek_v2.py)
- `mistral-small-4-SGLANG-DTYPE` — [SGLang v1.0.0 ModelConfig](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/configs/model_config.py)
- `mistral-small-4-SGLANG-FC-PARSER` — [SGLang v1.0.0 function-call parser registry](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/function_call/function_call_parser.py)
- `mistral-small-4-SGLANG-FIELDS-EXEC` — [SGLang v1.0.0 execution argument fields](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/fields/exec_.py)
- `mistral-small-4-SGLANG-FIELDS-MODEL` — [SGLang v1.0.0 model argument fields](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/fields/model.py)
- `mistral-small-4-SGLANG-FIELDS-PARALLEL` — [SGLang v1.0.0 parallel argument fields](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/fields/parallel.py)
- `mistral-small-4-SGLANG-FIELDS-SERVING` — [SGLang v1.0.0 serving argument fields](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/fields/serving.py)
- `mistral-small-4-SGLANG-FIELDS-SPEC` — [SGLang v1.0.0 speculative argument fields](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/fields/spec.py)
- `mistral-small-4-SGLANG-HF-COMMON` — [SGLang v1.0.0 hf_transformers common helpers](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/hf_transformers/common.py)
- `mistral-small-4-SGLANG-HF-CONFIG` — [SGLang v1.0.0 get_config](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/hf_transformers/config.py)
- `mistral-small-4-SGLANG-LOADER` — [SGLang v1.0.0 default model loader](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/model_loader/loader.py)
- `mistral-small-4-SGLANG-MISTRAL-UTILS` — [SGLang v1.0.0 Mistral params.json adapter](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/hf_transformers/mistral_utils.py)
- `mistral-small-4-SGLANG-ML3-EAGLE` — [SGLang v1.0.0 MistralLarge3ForCausalLMEagle](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/models/mistral_large_3_eagle.py)
- `mistral-small-4-SGLANG-PATH-HOOK` — [SGLang v1.0.0 model path hook](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/arg_groups/model_path_hook.py)
- `mistral-small-4-SGLANG-PIXTRAL` — [SGLang v1.0.0 PixtralForConditionalGeneration](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/models/pixtral.py)
- `mistral-small-4-SGLANG-PR20708` — [sgl-project/sglang PR #20708: Add Mistral Small 4 (Pixtral) support](https://github.com/sgl-project/sglang/pull/20708)
- `mistral-small-4-SGLANG-PR20708-COMPARE` — [GitHub compare: PR #20708 merge commit to SGLang v1.0.0 tag commit](https://api.github.com/repos/sgl-project/sglang/compare/6b8a6545b231e175a9534ee50ed57fcd6d5b75e5...168f85b3a1d85935da845cef2dd7fdd777329db1)
- `mistral-small-4-SGLANG-PYPROJECT` — [SGLang v1.0.0 python/pyproject.toml](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/pyproject.toml)
- `mistral-small-4-SGLANG-REASONING-NAMES` — [SGLang v1.0.0 reasoning parser names](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/parser/reasoning_parser_names.py)
- `mistral-small-4-SGLANG-RUNTIME-CONTEXT` — [SGLang v1.0.0 runtime context (platform probes)](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/runtime_context.py)
- `mistral-small-4-SGLANG-SERVER-ARGS` — [SGLang v1.0.0 server arguments](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/server_args.py)
- `mistral-small-4-SGLANG-SNIPPET` — [SGLang cookbook deployment generator for Mistral Small 4 at v1.0.0](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/docs/src/snippets/autoregressive/mistral-small-4-deployment.jsx)
- `mistral-small-4-FLASHINFER-074-MLA` — [FlashInfer 0.7.4 (tag commit 77039051b0) flashinfer/mla/_utils.py](https://raw.githubusercontent.com/flashinfer-ai/flashinfer/77039051b0be921788dc2784ec41423b558878ec/flashinfer/mla/_utils.py)

## Deployment layer

- `D09-KSERVE-REL` — KServe release reference. The installed KServe version, resource kind and runtime integration are unknown.
