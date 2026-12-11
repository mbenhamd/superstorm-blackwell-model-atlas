# gpt-oss-120b: sources

All primary sources below were retrieved and cross-checked on **2026-12-11 UTC**. They are registered in [evidence/sources.json](../../../evidence/sources.json) and [evidence/upstreams.lock.json](../../../evidence/upstreams.lock.json).

## Checkpoint revisions

| Artifact | Immutable revision | Serialized weight bytes |
| --- | --- | ---: |
| `openai/gpt-oss-120b` | `b5c939de8f754692c1647ca79fbf85e8c1e70f8a` | `65,248,893,184` B served weight set: 15 root safetensors shards, `65,248,815,744` B tensor data (`60.77 GiB`). The repository also holds `original/` `65,248,869,800` B and `metal/model.bin` `65,238,253,568` B; repository total `195,764,040,609` B. |
| `RedHatAI/gpt-oss-120b` (redistribution) | `252afde33cb4282bb9b6db1a1a05a8be9bd0a0ae` | `65,248,893,184` B (same LFS objects as the OpenAI pin); repository total `195,764,047,347` B (README +6,738 B) |
| `nvidia/gpt-oss-120b-Eagle3-v3` (EAGLE3 draft, vLLM recipe) | `975baaffe27cc031ba21ae370602735d8e3df052` | `1,573,765,896` B |
| `lmsys/EAGLE3-gpt-oss-120b-bf16` (EAGLE3 draft, SGLang cookbook text) | `21e624039fdac60defaaa74344e03da5627a8678` | `1,770,322,408` B |
| `nvidia/gpt-oss-120b-Eagle3-long-context` (redirect target of `nvidia/gpt-oss-120b-Eagle3`, SGLang command generator) | `633caf45f31288cbb70ee237f7c939db707ecc94` | `430,964,464` B |

## Primary evidence links

Model and publisher:

- `gpt-oss-120b-CARD`: [Pinned model card](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/README.md). Local unmodified snapshot: [huggingface/README.md](huggingface/README.md), SHA-256 `92b0408cf5dce04e4c5e4e5f2be0361da710d3650baefd7d7519badd1c687919`.
- `gpt-oss-120b-CFG`: [Pinned config.json](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/config.json).
- `gpt-oss-120b-ORIG-CFG`: [Pinned original/config.json](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/original/config.json) and [original/dtypes.json](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/original/dtypes.json).
- `gpt-oss-120b-INDEX`: [Root index](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/model.safetensors.index.json) and [original/ index](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/original/model.safetensors.index.json) (both `total_size` `65,248,815,744`).
- `gpt-oss-120b-HEADERS`: safetensors headers of all 22 shards, read with HTTP Range requests from `https://huggingface.co/openai/gpt-oss-120b/resolve/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/<file>` (HTTP 206).
- `gpt-oss-120b-TREE`: [Pinned recursive Hub file tree](https://huggingface.co/api/models/openai/gpt-oss-120b/tree/b5c939de8f754692c1647ca79fbf85e8c1e70f8a?recursive=true&expand=false).
- `gpt-oss-120b-HUB-API`: [Hub model API](https://huggingface.co/api/models/openai/gpt-oss-120b/revision/b5c939de8f754692c1647ca79fbf85e8c1e70f8a) (safetensors parameter totals, tags, dates).
- `gpt-oss-120b-CHAT-TEMPLATE`: [chat_template.jinja](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/chat_template.jinja), [tokenizer_config.json](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/tokenizer_config.json).
- `gpt-oss-120b-GENCFG`: [generation_config.json](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/generation_config.json).
- `gpt-oss-120b-LICENSE`: [LICENSE](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/LICENSE) and [USAGE_POLICY](https://huggingface.co/openai/gpt-oss-120b/raw/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/USAGE_POLICY).
- `gpt-oss-120b-PAPER`: [arXiv 2508.10925](https://arxiv.org/abs/2508.10925) (v1), "gpt-oss-120b & gpt-oss-20b Model Card". v1 is the only version, submitted 2025-08-08.
- `gpt-oss-120b-GITHUB`: [openai/gpt-oss README at 277020131d52](https://github.com/openai/gpt-oss/blob/277020131d524f06bed5f66b694a92ed7f6e5224/README.md) (reference PyTorch/Triton/Metal implementations; `original/*` download), with related file [`gpt_oss/torch/model.py`](https://github.com/openai/gpt-oss/blob/277020131d524f06bed5f66b694a92ed7f6e5224/gpt_oss/torch/model.py) (sliding window on even layer indices, line 188; sliding mask, lines 161-165).

Red Hat redistribution:

- `gpt-oss-120b-RH-CARD`: [Red Hat README at 252afde33cb4](https://huggingface.co/RedHatAI/gpt-oss-120b/raw/252afde33cb4282bb9b6db1a1a05a8be9bd0a0ae/README.md). Local unmodified snapshot: [huggingface/redhat/README.md](huggingface/redhat/README.md), SHA-256 `4170319fda1089f109f9d88d7af9b7095a8c41f5c1f2a99defd4f1089d8d9906`.
- `gpt-oss-120b-RH-TREE`: [Red Hat Hub file tree](https://huggingface.co/api/models/RedHatAI/gpt-oss-120b/tree/252afde33cb4282bb9b6db1a1a05a8be9bd0a0ae?recursive=true&expand=false), compared object by object with `gpt-oss-120b-TREE`.

Engines:

- `D09-VLLM-V035-REL` / `D09-VLLM-V035-REG` / `D09-VLLM-V035-IMG`: [vLLM v0.35.0 release](https://github.com/vllm-project/vllm/releases/tag/v0.35.0) and [pinned registry.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/registry.py).
- vLLM v0.35.0 source:
  - `gpt-oss-120b-VLLM-MODEL`: `models/gpt_oss.py` and `layers/activation.py`.
  - `gpt-oss-120b-VLLM-MXFP4`: `quantization/mxfp4.py`, `fused_moe/oracle/mxfp4.py`, `fused_moe/experts/trtllm_mxfp4_moe.py`, `platforms/interface.py`, `config/quantization.py`, `config/kernel.py`.
  - `gpt-oss-120b-VLLM-ATTN-SINK`: `platforms/cuda.py`, `v1/attention/backend.py`, `v1/attention/backends/{flashinfer,flash_attn,fa_utils,triton_attn}.py`, `utils/flashinfer.py`.
  - `gpt-oss-120b-VLLM-KV`: `layers/attention/attention.py`, `config/cache.py`.
  - `gpt-oss-120b-VLLM-HARMONY`: `parser/harmony.py`, `parser/parser_manager.py`, chat-completion serving, tool and reasoning parser registries, `entrypoints/common/cli_args.py`.
  - `gpt-oss-120b-VLLM-LOADER`: `config/load.py`, `model_loader/weight_utils.py`, `model_loader/default_loader.py`.
  - `gpt-oss-120b-VLLM-STOP`: `config/model.py`, `v1/engine/input_processor.py`, `sampling_params.py` (`generation_config.json` EOS IDs merged into `stop_token_ids`).
  - `gpt-oss-120b-VLLM-SPEC`: `config/speculative.py`.
  - `gpt-oss-120b-VLLM-ARGS`: `engine/arg_utils.py`, `utils/argparse_utils.py` (dotted options such as `--quantization-config.moe.activation`), `config/parallel.py`, `config/model.py`.
  - `gpt-oss-120b-VLLM-EVAL-CONFIGS`: `tests/evals/gpt_oss/`.
- vLLM recipes:
  - `gpt-oss-120b-VLLM-RECIPE`: [in-tree recipe at the tag](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/recipes/models/openai/gpt-oss-120b.yaml).
  - `gpt-oss-120b-VLLM-RECIPE-MAIN`: [recipe change 92b74f8e87](https://github.com/vllm-project/vllm/commit/92b74f8e8763fe6726e267a7ef25c53f14c7c4b5).
  - `gpt-oss-120b-VLLM-RECIPE-SITE`: [rendered B300 recipe](https://recipes.vllm.ai/openai/gpt-oss-120b.md?hardware=b300) and [rendered B300 recipe with speculative decoding](https://recipes.vllm.ai/openai/gpt-oss-120b.md?hardware=b300&features=tool_calling%2Cspec_decoding).
- `D09-SGLANG-V100-REL` / `D09-SGLANG-V100-MODELS` / `D09-SGLANG-V100-IMG`: [SGLang v1.0.0 release](https://github.com/sgl-project/sglang/releases/tag/v1.0.0).
- SGLang v1.0.0 source:
  - `gpt-oss-120b-SGLANG-MODEL`: `srt/models/gpt_oss.py`, `srt/configs/model_config.py`.
  - `gpt-oss-120b-SGLANG-OVERRIDE`: `arg_groups/model_overrides/gpt_oss.py`, `utils/device.py`, `runtime_context.py`.
  - `gpt-oss-120b-SGLANG-MXFP4`: `layers/quantization/mxfp4.py`, `layers/moe/moe_runner/flashinfer_trtllm.py`, `layers/moe/fused_moe_triton/layer.py`, `arg_groups/fields/exec_.py`.
  - `gpt-oss-120b-SGLANG-ATTN`: `layers/attention/{trtllm_mha_backend,triton_backend}.py`.
  - `gpt-oss-120b-SGLANG-PARSERS`: `function_call/function_call_parser.py`, `function_call/parser_names.py`, `function_call/gpt_oss_detector.py`, `parser/reasoning_parser*.py`.
  - `gpt-oss-120b-SGLANG-ARGS`: `arg_groups/fields/*.py`, `arg_groups/choices.py`, `arg_groups/arg_utils.py`, `environ.py`, `server_args.py` (parser options, `--reasoning-parser` / `--tool-call-parser`, argparse prefix matching).
  - `gpt-oss-120b-SGLANG-LOADER`: `configs/load_config.py` (default `ignore_patterns`).
- SGLang documentation:
  - `gpt-oss-120b-SGLANG-COOKBOOK`: [cookbook at the tag](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/docs/cookbook/autoregressive/OpenAI/GPT-OSS.mdx) and [live page](https://docs.sglang.io/cookbook/autoregressive/OpenAI/GPT-OSS.md).
  - `gpt-oss-120b-SGLANG-DEPLOY-SNIPPET`: [command generator at the tag](https://raw.githubusercontent.com/sgl-project/sglang/168f85b3a1d85935da845cef2dd7fdd777329db1/docs/src/snippets/autoregressive/gpt-oss-deployment.jsx).
  - `gpt-oss-120b-SGLANG-PR28697`: [PR #28697](https://github.com/sgl-project/sglang/pull/28697), merged 2026-06-19.

EAGLE3 drafts:

- `gpt-oss-120b-EAGLE3-V3-CARD` / `-EAGLE3-V3-FILES`: [README](https://huggingface.co/nvidia/gpt-oss-120b-Eagle3-v3/raw/975baaffe27cc031ba21ae370602735d8e3df052/README.md) (local snapshot [huggingface/additional/nvidia--gpt-oss-120b-Eagle3-v3/README.md](huggingface/additional/nvidia--gpt-oss-120b-Eagle3-v3/README.md)), config, tree and safetensors header.
- `gpt-oss-120b-EAGLE3-LMSYS-CARD` / `-EAGLE3-LMSYS-FILES`: [README](https://huggingface.co/lmsys/EAGLE3-gpt-oss-120b-bf16/raw/21e624039fdac60defaaa74344e03da5627a8678/README.md) (local snapshot [huggingface/additional/lmsys--EAGLE3-gpt-oss-120b-bf16/README.md](huggingface/additional/lmsys--EAGLE3-gpt-oss-120b-bf16/README.md)), config, tree and safetensors header.
- `gpt-oss-120b-EAGLE3-LONGCTX-CARD` / `-EAGLE3-LONGCTX-FILES`: [README](https://huggingface.co/nvidia/gpt-oss-120b-Eagle3-long-context/raw/633caf45f31288cbb70ee237f7c939db707ecc94/README.md) (local snapshot [huggingface/additional/nvidia--gpt-oss-120b-Eagle3-long-context/README.md](huggingface/additional/nvidia--gpt-oss-120b-Eagle3-long-context/README.md)), config, tree, safetensors header and the HTTP 307 redirect from `nvidia/gpt-oss-120b-Eagle3`.

Deployment layer:

- `D09-KSERVE-REL`: [KServe releases](https://github.com/kserve/kserve/releases). The installed cluster version remains unknown.
