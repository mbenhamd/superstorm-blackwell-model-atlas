# Inkling 2 Mini

**December 23 · MI355X.** The [revision 4 archive](../../../reports/mi355x-checkpoints.md#reading-the-results-on-another-computer) includes agentic code, multi-turn chat and unique prompts for native `fcd43a42` on SGLang TP1. MI-258 caps active sequences at 32 and MI-265 at 48. Both use the same development image and request no speculative decoding. These results apply to the native export. KServe qualification remains open.

**December 11, 2026 addition: Red Hat redistribution.** `RedHatAI/Inkling-2-Mini` (`f98b94b6845a`, created 2026-11-23 as a Hub "Duplicate from thinkingmachines/Inkling-2-Mini") is recorded as variant `redhat`. A complete Git/LFS tree comparison against the native pin `fcd43a4241eb` finds identical objects for both safetensors files (`20,161,820,584` B), `config.json`, `hf_quant_config.json`, the index, tokenizer files and `chat_template.jinja`. Only `README.md` differs (it equals the upstream README at `7a67ae2314b4`), and `.eval_results/` is absent. The two repository names therefore identify the same tensors and protocol files. A serving configuration that names the Red Hat repository at this revision would load the same files: the native mixed NVFP4/MXFP8 checkpoint and the bundled DSpark draft. [Precision](precision.md#red-hat-redistribution-december-11-2026) · [inkling-2-mini-REDHAT-TREE](https://huggingface.co/api/models/RedHatAI/Inkling-2-Mini/tree/f98b94b6845acc56d7070b2f0536de90d035affa?recursive=true&expand=false)

**December 9, 2026 review.** Thinking Machines Lab released `thinkingmachines/Inkling-2-Mini` on November 20, 2026 under Apache-2.0. The pinned checkpoint (`fcd43a4241eb71e9f56f5f4d4bb125438cc613d9`) is a single 20.16 GB (`18.78 GiB`) multimodal looped Mixture-of-Experts package (`19,526,019,168` B target weights + `635,801,416` B bundled DSpark draft). Stable **vLLM v0.35.0** (`4cc0dd4cb9`) registers `Inkling2LoopForConditionalGeneration` and `Inkling2DSparkModel` natively. Stable **SGLang v1.0.0** (`168f85b3a1`) does **not** include `inkling2.py`; SGLang support resides on `main` (PR `#51926`, commit `4817721258`) and in `lmsysorg/sglang:inkling-2-mini`. All deployment candidates assume the mandatory KServe platform. [Serving analysis](serving.md).

**As of 2026-12-09.** 26.4B total / 3.4B active (~5.4B effective active across 3 loop passes); 24 physical layers → 48 logical visits (40 sliding `W=1,024` + 8 global); 128 routed experts (top-8, 0 shared); mixed NVFP4/MXFP8 native export; bundled 3-layer DSpark draft.

[Architecture](architecture.md) · [Precision and variants](precision.md) · [Serving decisions](serving.md) · [Sources](sources.md) · [Model catalog](../../../catalog/models.json)

## Architecture and serving implications

Inkling 2 Mini separates **weight residency** from **logical depth and cache count**. Its 24 physical layers (`model-00001-of-00001.safetensors`, `19,526,019,168` B) store `26,388,646,440` parameters (with mixed NVFP4 experts in layers 0–19 and MXFP8 experts in layers 20–23), plus `317,897,872` BF16 parameters (`635,801,416` B) in bundled `mtp.safetensors` for `26,706,544,312` combined parameters across `20,161,820,584` B (`18.78 GiB`), easily fitting on a single B300 GPU (`TP1`). Because middle layers `6–17` execute **three passes per token** with shared weights and separate per-pass KV and short-convolution states, decode performs **48 logical layer visits** and allocates **48 KV + 48 conv-state caches** (`8` logical global + `40` logical sliding `W=1,024`). On multi-GPU SGLang runs, NVFP4 expert activation scales cannot be tensor-sharded, requiring `EP = TP`. See [architecture](architecture.md), [precision](precision.md) and [serving](serving.md).

## Practical identity

| Property | Value |
| --- | --- |
| Exact base repository | `thinkingmachines/Inkling-2-Mini` |
| Native positional limit | 1,048,576 tokens |
| Initial TP candidates | KServe vLLM v0.35.0 TP1 (up to 8 independent replicas on 8×B300); compare target-only vs bundled DSpark (`k=7`) and SGLang `main`/image TP1 (`EP1`) or TP4/EP4 latency comparator |
| Base revision pin | `fcd43a4241eb71e9f56f5f4d4bb125438cc613d9` |
| License scope | Apache-2.0 (`README.md` front matter + Model Acceptable Use Policy linked by publisher) |
| Verification level | Publisher card, `config.json`, `hf_quant_config.json`, file tree and engine registries verified on 2026-12-09 UTC; no weight load or B300 execution |
| AA Intelligence Index v5.0.2 (third-party) | **`20.132`** (`20.1315214698783`, single reasoning variant, release date `2026-11-20`): Briefcase Elo `1263.39`, AutomationBench `41.80%`, GDP.pdf `16.80%`, FrontierCode 2.0 `15.10%`, Terminal-Bench 4.1 `5.56%`, TB-Science `1.43%`, CritPt v2 Hard `17.00%`, Omniscience acc `20.53%` / non-hallucination `63.38%`, HLE-Diamond `15.20%` (reconstructed `20.133`, residual `-0.002`). Not reproduced and not tied to this revision. [AA breakdown](../../../reports/intelligence-index.md#december-9-additions-full-v502-component-breakdown) · [AA page](https://artificialanalysis.ai/models/inkling-2-mini) |

The 1,048,576-token limit is a `config.json` value (`text_config.model_max_length`). Per-request BF16 KV cache across 8 logical global layers plus 40 logical sliding layers (`W=1,024`) calculates to `32.16 GiB` at full 1M context before allocator overhead, batching, vision inputs or DSpark buffers. [inkling-2-mini-CFG](https://huggingface.co/thinkingmachines/Inkling-2-Mini/raw/fcd43a4241eb71e9f56f5f4d4bb125438cc613d9/config.json)

## The most important unresolved checks

- **vLLM v0.35.0 exact image qualification on B300:** `vllm/vllm-openai:v0.35.0` registers the model and DSpark class in source, while the upstream recipe page still refers to nightly wheels. Confirm CUDA 13.2.1 host-driver compatibility, resolved kernel dispatch (NVFP4 layers 0–19 vs MXFP8 layers 20–23), and KServe readiness/argument forwarding.
- **Natural DSpark acceptance vs target-only:** verify bundled `mtp.safetensors` (`num_speculative_tokens=7`, `draft_sample_method=probabilistic`) on real agentic coding and multimodal prompts rather than assuming uniform speedup.
- **SGLang channel alignment:** `v1.0.0` excludes `inkling2.py`; compare a pinned `main` build (`>= 4817721258`) or digest-pinned `lmsysorg/sglang:inkling-2-mini` (`sha256:efac853b...`) with `EP = TP` and matching `inkling` / `inkling2` parsers.
- **Repetitive reasoning loops:** the publisher card explicitly warns that the model can loop or over-check reasoning without max-token bounds; enforce explicit generation limits in KServe client/gateway policies.

[Return to repository index](../../../README.md)

## Hugging Face README snapshot

The snapshot below was fetched on 2026-12-09 UTC at immutable revision `fcd43a4241eb71e9f56f5f4d4bb125438cc613d9`. Original relative links, publisher benchmarks and launch commands retain their upstream scope.

| Artifact | Local README | Pinned upstream README |
| --- | --- | --- |
| Publisher native checkpoint: `thinkingmachines/Inkling-2-Mini` | [README](huggingface/README.md) | [fcd43a4241eb](https://huggingface.co/thinkingmachines/Inkling-2-Mini/blob/fcd43a4241eb71e9f56f5f4d4bb125438cc613d9/README.md) |
| Redistribution with identical files except README: `RedHatAI/Inkling-2-Mini` (fetched 2026-12-11) | [README](huggingface/redhat/README.md) | [f98b94b6845a](https://huggingface.co/RedHatAI/Inkling-2-Mini/blob/f98b94b6845acc56d7070b2f0536de90d035affa/README.md) |

Revision, retrieval time and SHA-256 (`275cf5967a1633d7dfd1d0891fb117999870ec6e7ac4e08cafbd65f022d7c610`) are recorded in [sources.json](../../../evidence/sources.json) and the [model catalog](../../../catalog/models.json).
