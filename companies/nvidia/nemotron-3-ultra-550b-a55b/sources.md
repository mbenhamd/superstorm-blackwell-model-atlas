# Nemotron 3 Ultra 550B A55B: sources

All primary sources below were retrieved and cross-checked on **2026-12-11 UTC**. They are registered in [evidence/sources.json](../../../evidence/sources.json) and [evidence/upstreams.lock.json](../../../evidence/upstreams.lock.json). Engine files were checked against the pinned commits by Git blob ID.

## Checkpoint revisions

| Artifact | Immutable revision | Serialized weight bytes |
| --- | --- | ---: |
| `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16` (catalog base) | `77df655d5e9f8362164ed14dd8b48f8bce657498` | `1,121,055,890,600` B (`1,044.06 GiB`, 225 shards) |
| `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4` (primary B300 target) | `02462641f13d3af838b904f48195b9bb8a1e4ebc` | `352,308,689,576` B (`328.11 GiB`, 113 shards) |
| `RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-dynamic` (third party) | `0d08e59f6a3b4512f4694cb9780bdf667c2078e8` | `563,264,089,680` B (225 shards) |
| `RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-block` (third party, weights identical to FP8-dynamic) | `75b691c14f99b51a8018e62ffff43b2c36a4582e` | `563,264,089,680` B |
| `RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-speculator.dflash` (third-party drafter) | `f9e73643a2dc14d8879be5a55d8426deb12a2904` | `5,717,429,200` B (`model.safetensors`) |

Both NVIDIA pins equal the live Hub heads at 2026-12-11T09:46:45Z. `nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8` returns HTTP 401 (`nemotron-3-ultra-FP8-401`).

## Primary evidence links

Publisher checkpoints:

- `nemotron-3-ultra-CARD`: [BF16 model card at 77df655d5e](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16/raw/77df655d5e9f8362164ed14dd8b48f8bce657498/README.md). Local unmodified snapshot: [huggingface/README.md](huggingface/README.md), SHA-256 `8ac2780e2662ac579b68f2a228f566839f8b1608ac39ee6bde29f2580a08dcec`.
- `nemotron-3-ultra-CFG` / `-GEN` / `-CHAT` / `-TOKCFG` / `-REASONING-PLUGIN`: [config.json](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16/raw/77df655d5e9f8362164ed14dd8b48f8bce657498/config.json), [generation_config.json](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16/raw/77df655d5e9f8362164ed14dd8b48f8bce657498/generation_config.json), [chat_template.jinja](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16/raw/77df655d5e9f8362164ed14dd8b48f8bce657498/chat_template.jinja), [tokenizer_config.json](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16/raw/77df655d5e9f8362164ed14dd8b48f8bce657498/tokenizer_config.json) and [ultra_v3_reasoning_parser.py](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16/raw/77df655d5e9f8362164ed14dd8b48f8bce657498/ultra_v3_reasoning_parser.py).
- `nemotron-3-ultra-TREE` / `-API` / `-INDEX` / `-HEADERS`: [BF16 file tree](https://huggingface.co/api/models/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16/tree/77df655d5e9f8362164ed14dd8b48f8bce657498?recursive=true), Hub API record, index, and header census of all 225 shards (HTTP Range reads).
- `nemotron-3-ultra-NVFP4-CARD`: [NVFP4 model card at 02462641f1](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4/raw/02462641f13d3af838b904f48195b9bb8a1e4ebc/README.md). Local unmodified snapshot: [huggingface/nvfp4/README.md](huggingface/nvfp4/README.md), SHA-256 `2e751d64dc5cc49f9fe2ab3ba675721c9e4934b0c255ec9a0a39c75e3ca10e4c`.
- `nemotron-3-ultra-NVFP4-CFG` / `-NVFP4-QCFG` / `-NVFP4-GEN`: [config.json](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4/raw/02462641f13d3af838b904f48195b9bb8a1e4ebc/config.json), [hf_quant_config.json](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4/raw/02462641f13d3af838b904f48195b9bb8a1e4ebc/hf_quant_config.json) and generation_config.json.
- `nemotron-3-ultra-NVFP4-INDEX` / `-NVFP4-SHARD-INDEXES` / `-NVFP4-HEADERS` / `-NVFP4-TREE` / `-NVFP4-API`: [global index (LFS object)](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4/resolve/02462641f13d3af838b904f48195b9bb8a1e4ebc/model.safetensors.index.json), the 113 per-shard `model-000NN-of-00113.json` files, header census of all 113 shards, file tree and Hub API record.
- `nemotron-3-ultra-BASE-API` / `-GENRM-API` / `-FP8-401` / `-HUB-SEARCH`: related NVIDIA repositories, the FP8 lookup and four Hub search queries.

Third-party artifacts:

- `nemotron-3-ultra-RH-DFLASH-CARD` / `-RH-DFLASH-CFG` / `-RH-DFLASH-TREE` / `-RH-DFLASH-API`: [DFlash drafter README at f9e73643a2](https://huggingface.co/RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-speculator.dflash/raw/f9e73643a2dc14d8879be5a55d8426deb12a2904/README.md). Local unmodified snapshot: [huggingface/additional/RedHatAI--NVIDIA-Nemotron-3-Ultra-550B-A55B-speculator.dflash/README.md](huggingface/additional/RedHatAI--NVIDIA-Nemotron-3-Ultra-550B-A55B-speculator.dflash/README.md), SHA-256 `ea23d4142cd7e81c9496b64d2cd3e1f81165a8baaa4548492a57baa7570ace59`.
- `nemotron-3-ultra-RH-FP8DYN-CARD` / `-RH-FP8DYN-CFG` / `-RH-FP8DYN-TREE` / `-RH-FP8DYN-HEADERS`: [FP8-dynamic README at 0d08e59f6a](https://huggingface.co/RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-dynamic/raw/0d08e59f6a3b4512f4694cb9780bdf667c2078e8/README.md). Local snapshot: [huggingface/additional/RedHatAI--NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-dynamic/README.md](huggingface/additional/RedHatAI--NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-dynamic/README.md), SHA-256 `f0f8b66ab91501b62a728f03fc6fb9ea559f6ffc632f4fbb603f6609738dc15c`.
- `nemotron-3-ultra-RH-FP8BLOCK-CARD` / `-RH-FP8BLOCK-TREE`: [FP8-block README at 75b691c14f](https://huggingface.co/RedHatAI/NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-block/raw/75b691c14f99b51a8018e62ffff43b2c36a4582e/README.md). Local snapshot: [huggingface/additional/RedHatAI--NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-block/README.md](huggingface/additional/RedHatAI--NVIDIA-Nemotron-3-Ultra-550B-A55B-FP8-block/README.md), SHA-256 `c424e77a227e38429661377c338afb48aef431cf312578a0fece3fda439eef24`.
- `nemotron-3-ultra-RH-NVFP4-TREE` / `-RH-BF16-TREE` / `-UNSLOTH-NVFP4-TREE` / `-UNSLOTH-BF16-TREE` / `-RH-W4A16-API`: mirrors compared object by object with the NVIDIA pins, and the W4A16 Hub record.
- `nemotron-3-ultra-RH-NVFP4-API` / `-UNSLOTH-NVFP4-API`: Hub API parameter metadata of the two NVFP4 mirrors, which differs from the NVIDIA record for byte-identical shards.

Engines, recipes and releases:

- `D09-VLLM-V035-REL` / `D09-VLLM-V035-REG` / `D09-VLLM-V035-IMG`: [vLLM v0.35.0 release](https://github.com/vllm-project/vllm/releases/tag/v0.35.0) and [pinned registry.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/registry.py).
- `nemotron-3-ultra-VLLM-*`: vLLM `v0.35.0` source files at `4cc0dd4cb9`:
  - models: `nemotron_h.py`, `nemotron_h_mtp.py`;
  - configuration and arguments: `engine/arg_utils.py`, `entrypoints/common/cli_args.py`, `config/{speculative,mamba,cache}.py`, `model_executor/models/config.py`;
  - speculative draft configuration: `v1/worker/gpu/spec_decode/{speculator_config,mtp/config,eagle/config}.py`;
  - layers: `fused_moe/router/gate_linear.py`, `mamba/{mamba_utils,mamba_mixer2}.py`, `quantization/modelopt.py`, `linear.py`, `model_executor/utils.py`, `platforms/interface.py`;
  - environment, parsers and requirements: `envs.py`, `utils/torch_utils.py`, the reasoning and tool parser registries, `parser/nemotron_v3.py`, `requirements/{common,cuda}.txt`.
- `D09-SGLANG-V100-REL` / `D09-SGLANG-V100-MODELS` / `D09-SGLANG-V100-IMG`: [SGLang v1.0.0 release](https://github.com/sgl-project/sglang/releases/tag/v1.0.0).
- `nemotron-3-ultra-SGLANG-*`: SGLang `v1.0.0` source files at `168f85b3a1`:
  - models: `models/nemotron_h{,_mtp,_nvfp4_layout}.py`;
  - configuration: `configs/{nemotron_h,mamba_utils,model_config}.py`, `layers/quantization/{__init__,modelopt_quant}.py`, `environ.py`;
  - arguments: `arg_groups/{arg_utils,overrides,mamba_hook,serving_hook,speculative_hook,choices}.py`, `arg_groups/fields/{model,parallel,schedule,exec_,spec,serving,memory,observability}.py`, `server_args.py`;
  - parser name registries;
  - draft model resolution and loading: `managers/{tp_worker,scheduler}.py`, `arg_groups/model_path_hook.py`, `model_loader/loader.py`.
- `nemotron-3-ultra-VLLM-RECIPE`: [vLLM recipe YAML at recipes main 8eaeb5ac6c](https://raw.githubusercontent.com/vllm-project/recipes/8eaeb5ac6c8db00ee99ce8f2acb0cab4fb937472/models/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-BF16.yaml).
- `nemotron-3-ultra-SGLANG-COOKBOOK` / `-SGLANG-COOKBOOK-SNIPPET` / `-SGLANG-COOKBOOK-MAIN`: [SGLang cookbook at the v1.0.0 commit](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/docs/cookbook/autoregressive/NVIDIA/Nemotron3-Ultra.mdx), its command generator, and the `main` revision.
- `nemotron-3-ultra-TF-CONFIG` / `-TF-CONFIG-UTILS`: transformers `v5.16.1` (`93c8b7b485`) `NemotronHConfig` and legacy layer-type remap.
- `nemotron-3-ultra-VLLM-RELEASE-RECHECK` / `-SGLANG-RELEASE-RECHECK` / `-KSERVE-RELEASE-RECHECK` and `D09-KSERVE-REL`: latest-release rechecks on 2026-12-11.

The DFlash repository's `train_command.txt` was read for the review but is not reproduced here.
