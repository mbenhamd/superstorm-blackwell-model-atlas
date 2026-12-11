# Inkling 2 Mini: precision and variants

**Verified 2026-12-09 UTC** against `thinkingmachines/Inkling-2-Mini` at pinned revision `fcd43a4241eb71e9f56f5f4d4bb125438cc613d9`. No separate BF16 or third-party FP8/NVFP4 re-export is published under the canonical family; the official checkpoint is natively distributed in a custom mixed-precision contract (`quant_method: "inkling2"` in `hf_quant_config.json`, while `config.json` summarizes `quant_method: "modelopt", quant_algo: "NVFP4"`).

## Tensor-level precision breakdown (`hf_quant_config.json`)

| Parameter group | Tensor count | Stored dtype / block layout | Activation / runtime contract |
| --- | ---: | --- | --- |
| Routed experts, layers `0–19` (`w13_weight`, `w2_weight`) | 40 | **NVFP4** (`uint8` packed E2M1, `weight_block_shape: [1, 16]`, E4M3 scales, `amax_denominator`) | Dynamic per-token NVFP4 activation quantization (`block_size: 16`, `scale_selection_rule: fouroversix_mae`) |
| Routed experts, layers `20–23` (`w13_weight`, `w2_weight`) | 8 | **MXFP8** (`float8_e4m3fn`; `hf_quant_config.json` declares `weight_block_shape: [32, 32]`, while serialized UE8M0 scale tensors and vLLM's loader use 1D `[1, 32]` K-blocks `[n, k//32]`, `127,401,984` B total) | Dynamic MXFP8 activation quantization (`block_size: 32`, `scale_dtype: ue8m0`) |
| Attention-residual queries, router biases & 2 loop cross-pass queries | 74 (+ 80 F32 NVFP4 amax/denominator scalars in safetensors) | **FP32** | Unquantized FP32 compute and output (23 attn queries + 24 MLP queries + 1 output query + 24 router biases + `middle_cycle_cross_pass_queries` + `middle_cycle_cross_pass_kv_queries`) |
| Embeddings, attention projections, short convolutions, norms, 23-layer ViT | 993 | **BF16** | Unquantized BF16 |
| Language-model unembedding (`model.llm.unembed.weight`) | 1 | **BF16** | BF16 weights with `fwd_output_dtype: float32` |
| Bundled DSpark draft (`mtp.safetensors`) | 54 | **BF16** | Unquantized BF16 |

Direct safetensors header inspection confirms that Hugging Face's **`26,388,646,440` parameter count covers the main shard (`model-00001-of-00001.safetensors`, `19,526,019,168` B) only**: `20,384,317,440` **logical/unpacked FP4 parameters** (stored in `10,192,158,720` packed `uint8` weight bytes plus `1,274,019,840` `F8_E4M3` block scales), `4,076,863,488` `F8_E4M3` (MXFP8 weights, plus `127,401,984` `uint8` UE8M0 scale bytes), `1,927,217,664` `BF16`, and `247,848` `F32` (including `5,160` scalar `amax`/`outer_scale_denominator` metadata elements). Bundled **`mtp.safetensors`** (`54` BF16 tensors, `635,801,416` B) adds **`317,897,872` BF16 parameters**, bringing the combined two-file package to **`26,706,544,312` parameters** across **`20,161,820,584` bytes (`18.78 GiB`)**. [inkling-2-mini-QCFG](https://huggingface.co/thinkingmachines/Inkling-2-Mini/raw/fcd43a4241eb71e9f56f5f4d4bb125438cc613d9/hf_quant_config.json) [inkling-2-mini-TREE](https://huggingface.co/api/models/thinkingmachines/Inkling-2-Mini/tree/fcd43a4241eb71e9f56f5f4d4bb125438cc613d9)

## Red Hat redistribution (December 11, 2026)

`RedHatAI/Inkling-2-Mini` at `f98b94b6845acc56d7070b2f0536de90d035affa` has one commit, "Duplicate from thinkingmachines/Inkling-2-Mini" (2026-11-23). It is not a re-quantization. The table compares the complete Hub trees by Git object ID (small files) and LFS SHA-256 (weights).

| Path | Native pin `fcd43a4241eb` | Red Hat `f98b94b6845a` |
| --- | --- | --- |
| `model-00001-of-00001.safetensors` (19,526,019,168 B), `mtp.safetensors` (635,801,416 B) | reference | identical |
| `config.json`, `hf_quant_config.json`, `model.safetensors.index.json`, `generation_config.json`, `processor_config.json` | reference | identical |
| `chat_template.jinja`, `tokenizer.json`, `tokenizer_config.json`, `special_tokens_map.json`, `tiktoken/tokenizer.model`, `.gitattributes` | reference | identical |
| `README.md` | 55,148 B | 54,898 B; equals the upstream README at `7a67ae2314b4` (before the 2026-11-30 NIM/Dynamo, Unsloth and llama.cpp link edits) |
| `.eval_results/Inkling-2-Mini.yaml` | present | absent |

The precision contract above therefore applies unchanged to the Red Hat repository. Treat a benchmark or serving result as transferable between the two names only after confirming that the loaded files carry these object IDs. [inkling-2-mini-REDHAT-TREE](https://huggingface.co/api/models/RedHatAI/Inkling-2-Mini/tree/f98b94b6845acc56d7070b2f0536de90d035affa?recursive=true&expand=false) [inkling-2-mini-REDHAT-CARD](https://huggingface.co/RedHatAI/Inkling-2-Mini/raw/f98b94b6845acc56d7070b2f0536de90d035affa/README.md)

## Kernel and parallelism constraints

- **Mixed expert dispatch:** layers `0–19` exercise Blackwell native NVFP4 MoE kernels (with `fouroversix_mae` activation scaling) while the final four coda layers (`20–23`) keep routed experts in MXFP8 (serialized 1D `[1, 32]` K-block UE8M0 scales despite `weight_block_shape: [32, 32]` in `hf_quant_config.json`). A loader or benchmarking script that labels the whole model "NVFP4" hides this dual expert dispatch.
- **No TP-sharding of NVFP4 experts in SGLang:** the SGLang Inkling 2 Mini cookbook explicitly specifies **`EP = TP`** because NVFP4 expert activation scales must cover each expert's full input width; multi-GPU deployments must shard experts across ranks via EP rather than splitting each expert's matrix across TP.
- **KV cache precision:** `config.json` leaves KV cache in model dtype (`bfloat16`); neither recipe enables FP4 KV quantization for Inkling 2 Mini. Qualify any FP8 KV experiment separately on long-context and coding accuracy.
