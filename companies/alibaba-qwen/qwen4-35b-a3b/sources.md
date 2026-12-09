# Qwen4 35B A3B: sources

All primary sources below were retrieved and cross-checked on **2026-12-09 UTC** and are registered in [evidence/sources.json](../../../evidence/sources.json) and [evidence/upstreams.lock.json](../../../evidence/upstreams.lock.json).

## Checkpoint and draft revisions

| Artifact | Immutable revision | Serialized weight bytes |
| --- | --- | ---: |
| `Qwen/Qwen4-35B-A3B` (BF16) | `c93e56b88723044caa5fb44d752795e41f7a0cc8` | `113,646,722,552` B (`105.84 GiB`, 33 shards) |
| `Qwen/Qwen4-35B-A3B-FP8` (FP8) | `96ea0a8503cae69ab63ba4710bce595e50d2998e` | `60,165,780,266` B (`56.03 GiB`, 33 shards) |
| `RadixArk/Qwen4-35B-A3B-NVFP4` (ModelOpt NVFP4) | `b5e5f103d0413640b83981af5b9cb932fd0e6d53` | `46,877,915,780` B (`43.66 GiB`, 11 shards) |
| `RadixArk/Qwen4-35B-A3B-Dflash2` (external draft) | `162f0a55c9d0649a91eaf7d4514df15f6c5c95c8` | `790,326,352` B (`753.71 MiB`, 1 file) |

## Primary evidence links

- `qwen4-35b-a3b-CARD` / `qwen4-35b-a3b-CFG` / `qwen4-35b-a3b-TREE` — [BF16 README](https://huggingface.co/Qwen/Qwen4-35B-A3B/raw/c93e56b88723044caa5fb44d752795e41f7a0cc8/README.md) (local snapshot: [huggingface/README.md](huggingface/README.md), SHA-256 `eed00fb5a379276532f6441312e56ef0d80d1c51d429e72a1438cec40048db42`) and [BF16 config.json](https://huggingface.co/Qwen/Qwen4-35B-A3B/raw/c93e56b88723044caa5fb44d752795e41f7a0cc8/config.json)
- `qwen4-35b-a3b-FP8-CARD` / `qwen4-35b-a3b-FP8-CFG` / `qwen4-35b-a3b-FP8-TREE` — [FP8 README](https://huggingface.co/Qwen/Qwen4-35B-A3B-FP8/raw/96ea0a8503cae69ab63ba4710bce595e50d2998e/README.md) (local snapshot: [huggingface/README-FP8.md](huggingface/README-FP8.md), SHA-256 `0d324de58a8376448b1c65e13dc3a8032e1e1a31b45180d284053f6fb99b7727`) and [FP8 config.json](https://huggingface.co/Qwen/Qwen4-35B-A3B-FP8/raw/96ea0a8503cae69ab63ba4710bce595e50d2998e/config.json)
- `qwen4-35b-a3b-RADIXARK-NVFP4-CARD` / `qwen4-35b-a3b-RADIXARK-NVFP4-TREE` — [RadixArk NVFP4 README](https://huggingface.co/RadixArk/Qwen4-35B-A3B-NVFP4/raw/b5e5f103d0413640b83981af5b9cb932fd0e6d53/README.md) (local snapshot: [huggingface/README-RADIXARK-NVFP4.md](huggingface/README-RADIXARK-NVFP4.md), SHA-256 `d0d5ea8db615468f501e86ffd82161b54f0aa2dbccf68913ab9e245abe8bb969`) and [HF file tree](https://huggingface.co/api/models/RadixArk/Qwen4-35B-A3B-NVFP4/tree/b5e5f103d0413640b83981af5b9cb932fd0e6d53) (`46,877,915,780` B)
- `qwen4-35b-a3b-RADIXARK-DFLASH2-CFG` / `qwen4-35b-a3b-RADIXARK-DFLASH2-TREE` / `qwen4-35b-a3b-RADIXARK-DFLASH2-CARD` — [RadixArk DFlash2 config.json](https://huggingface.co/RadixArk/Qwen4-35B-A3B-Dflash2/raw/162f0a55c9d0649a91eaf7d4514df15f6c5c95c8/config.json), [HF file tree](https://huggingface.co/api/models/RadixArk/Qwen4-35B-A3B-Dflash2/tree/162f0a55c9d0649a91eaf7d4514df15f6c5c95c8) (`790,326,352` B), and [README](https://huggingface.co/RadixArk/Qwen4-35B-A3B-Dflash2/raw/162f0a55c9d0649a91eaf7d4514df15f6c5c95c8/README.md) (Apache-2.0)
- `D09-VLLM-V035-REG` / `D09-VLLM-MAIN-1752` (`090fad9329`, superseding earlier `D09-VLLM-MAIN`) / `D09-VLLM-PR71659` / `D09-VLLM-QWEN4-IMG` — [vLLM PR #71659](https://github.com/vllm-project/vllm/pull/71659) and [vLLM v0.35.0 registry.py](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/registry.py)
- `D09-SGLANG-V100-MODELS` / `D09-SGLANG-PR55182` (head `0603a611f8`) / `D09-SGLANG-QWEN4-IMG` — [SGLang open PR #55182](https://github.com/sgl-project/sglang/pull/55182)
- `qwen4-35b-a3b-VLLM-RECIPE` — [vLLM serving recipe](https://recipes.vllm.ai/Qwen/Qwen4-35B-A3B.md)
- `qwen4-35b-a3b-SGLANG-COOKBOOK` — [SGLang cookbook](https://docs.sglang.io/cookbook/autoregressive/Qwen/Qwen4-35B-A3B.md)
- `qwen4-35b-a3b-AA-V502` — [Artificial Analysis Intelligence Index v5.0.2](https://artificialanalysis.ai/models/qwen4-35b-a3b)
