# Gemma 4 31B IT: precision and provenance

| Variant | Exact artifact | Actual precision contract | Evidence |
| --- | --- | --- | --- |
| bf16 | google/gemma-4-31B-it | BF16 | Pinned publisher card/config inspected |
| fp8 | RedHatAI/gemma-4-31B-it-FP8-block | W8A8, 128×128 weight blocks, dynamic activation groups of 128 | Pinned exporter card/config inspected |
| fp8-dynamic | RedHatAI/gemma-4-31B-it-FP8-dynamic | W8A8, static per-output-channel weight scales, dynamic per-token activations; vision, embeddings/tied head and norms BF16 | Pinned card, config, tree and safetensors headers inspected 2026-12-11; not loaded |
| nvfp4 | RedHatAI/gemma-4-31B-it-NVFP4 | Text Linear W4A4 group 16, local activation scaling; vision/embedding/head retain precision | Pinned exporter card/config inspected |
| nvidia-nvfp4 | nvidia/Gemma-4-31B-IT-NVFP4 | ModelOpt NVFP4 MLPs; self-attention, vision and output head excluded | Additional exporter; metadata inspected, not loaded |
| unsloth-nvfp4 | unsloth/gemma-4-31B-it-NVFP4 | Mixed compressed-tensors: FP8 attention and selected MLPs, NVFP4 remaining MLPs; vision retained | Additional exporter; metadata inspected, not loaded |
| nvfp4-turbo | LilaRest/gemma-4-31B-it-NVFP4-turbo | Text-only ModelOpt NVFP4; publisher describes RTN attention plus inherited calibrated MLPs | Additional exporter; metadata inspected, publisher benchmarks only |

Fresh metadata on 2026-10-16 still resolves BF16 to `842da3794eaa0b77d5f08bae87a17459d91ff475`, FP8 to `d7242548c457ab4b45bd3adb8937f2659af4739d` and NVFP4 to `5df75ccad9b74546f5be758a2a68acc2e16bbc9b`. The supplied older BF16 revision has unchanged retrieved model configuration and weight-object metadata but different protocol assets; see [architecture](architecture.md). The exporter cards name the base repository without establishing that their evaluation reference used either of these exact base revisions.

## Red Hat FP8-dynamic (added December 11, 2026)

`RedHatAI/gemma-4-31B-it-FP8-dynamic` at `260f2143947c491ee6c2885706df5564d80473b7` is a data-free export. The card's creation snippet calls LLM Compressor `model_free_ptq` with scheme `FP8_DYNAMIC` and ignores vision, `lm_head` and `embed_tokens`. The configuration declares `compressed-tensors`, `float-quantized`, Linear targets, weights `strategy: channel` (static, symmetric, `memoryless_minmax` observer) and input activations `strategy: token` (dynamic). `kv_cache_scheme` is null. [gemma-4-31b-it-FP8DYN](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-dynamic/raw/260f2143947c491ee6c2885706df5564d80473b7/README.md) [gemma-4-31b-it-FP8DYN-CFG](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-dynamic/raw/260f2143947c491ee6c2885706df5564d80473b7/config.json)

The safetensors headers of both shards (read by HTTP range; tensor values not downloaded) establish the stored contract:

| Tensor group | Tensors | Stored dtype | Elements |
| --- | ---: | --- | ---: |
| Text projections: q/k/o/gate/up/down in 60 layers, v_proj in the 50 sliding layers | 410 | F8_E4M3 | 29,286,727,680 |
| Per-output-channel weight scales (shape `[out_features, 1]`) | 410 | BF16 | 4,229,120 |
| Token embedding (also the tied output head) | 1 | BF16 | 1,409,286,144 |
| Vision tower (355) and multimodal projector `embed_vision` (1) | 356 | BF16 | 575,743,536 |
| Norms and per-layer scalars | 421 | BF16 | 1,331,516 |
| **Total** | 1,598 | | **31,277,317,996** |

The ten global-attention layers have no `v_proj` because `attention_k_eq_v` is true, which accounts for 410 rather than 420 projections. Excluding the scale tensors gives 31,273,088,876 elements, equal to the Hub parameter total. The file sizes add up: 29,286,727,680 B of FP8 plus 2 × 1,990,590,316 B of BF16 gives 33,267,908,312 B, and the remaining 214,224 B are the two JSON headers (182,472 B and 31,736 B) and their 8-byte length prefixes. [gemma-4-31b-it-FP8DYN-HEADERS](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-dynamic/resolve/260f2143947c491ee6c2885706df5564d80473b7/model-00001-of-00002.safetensors)

**Exporter metadata inconsistency.** The repository's `model.safetensors.index.json` has the same Git object ID as the index of `google/gemma-4-31B-it@842da3794eaa` (`17fcef4a…`, 120,246 B): the whole file is the BF16 base's index. Its metadata reports `total_size` 62,546,177,752 and `total_parameters` 32,682,372,656. Its `weight_map` lists the 1,188 base tensor names, each on the shard that holds it, and omits the 410 `weight_scale` tensors present in the headers. Tools that enumerate tensors or size downloads and memory from the index will miss the scales and overstate the size of this export. [gemma-4-31b-it-FP8DYN-INDEX](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-dynamic/raw/260f2143947c491ee6c2885706df5564d80473b7/model.safetensors.index.json)

**FP8-dynamic versus FP8-block.** Both keep the same modules in BF16 and differ in scale granularity, and neither is uniformly finer. FP8-dynamic stores one weight scale per output row (4,229,120 BF16 scale elements) and computes one activation scale per token. FP8-block stores one weight scale per 128×128 tile (1,787,520 scale elements, from the FP8-block headers at `d7242548c457`) and computes one activation scale per 128 input elements (42 per token for 5,376-wide inputs). The size difference is exactly (4,229,120 − 1,787,520) × 2 B plus 408 B of header, or 4,883,608 B. The cards do not isolate which granularity drives the accuracy differences below. Red Hat's thinking-enabled BFCLv4 rows (publisher measurements, not reproduced) are:

| BFCLv4 category | Google baseline | FP8-dynamic | FP8-block |
| --- | ---: | ---: | ---: |
| Overall | 70.77% | 69.64% | 67.59% |
| Single Turn | 84.99% | 85.15% | 85.15% |
| Multi-Turn | 66.25% | 66.38% | 67.62% |
| Agentic | 65.82% | 62.50% | 56.53% |

The FP8-dynamic README was last edited on 2026-08-13 (`d4ab4f579dd3`); the 2026-12-02 commit only added the final newline to `chat_template.jinja`, which now matches the Google base byte for byte. Both cards evaluate against `google/gemma-4-31B-it` without naming the base revision or the evaluator commit, and the Google-baseline rows are identical in the two cards. Both reproduction servers pass `--chat-template examples/tool_chat_template_gemma4.jinja`, `--language-model-only`, `--async-scheduling` and thinking enabled by default, and both cards list validation on vLLM 0.24.0; the vLLM revision of the template is not stated. The 5.97-point agentic gap between the two FP8 exports needs a paired, item-level reproduction under one template and parser before it informs a choice. [gemma-4-31b-it-FP8DYN-TREE](https://huggingface.co/api/models/RedHatAI/gemma-4-31B-it-FP8-dynamic/tree/260f2143947c491ee6c2885706df5564d80473b7?recursive=true&expand=false)

**Retained Red Hat pins and the December 2 synchronization.** The FP8-block (`d7242548c457` → head `5f5219032b1e`) and NVFP4 (`5df75ccad9b7` → head `254f13461ffb`) repositories received the same synchronization commit. Weights and `config.json` are unchanged. In both, `chat_template.jinja` gained only its final newline; the rendered prompt is unchanged. NVFP4 also removed the top-level `padding` block (`BatchLongest`, left, `<pad>`) from `tokenizer.json`; vocabulary, added tokens, normalizer and pre-tokenizer are unchanged. The retained pins therefore serialize prompts exactly like the heads. The catalog keeps the reviewed pins and records the heads in each variant's `latest_identity_recheck`. [D11-GEMMA-REDHAT-HUB-RECHECK](https://huggingface.co/api/models/RedHatAI/gemma-4-31B-it-FP8-block/tree/5f5219032b1eff7a928d54a3f89c363ec6d3f57e?recursive=true&expand=false)

## Additional NVFP4 exporters are different artifacts

The following exact names resolve in fresh Hub metadata. They extend the comparison; the Red Hat FP8/NVFP4 references above retain their identity.

| Exporter | Immutable revision | What the pinned configuration establishes |
| --- | --- | --- |
| NVIDIA | `4135a98a9b728a548947683219633b25682223ac` | `quant_method=modelopt`, `quant_algo=NVFP4`, group 16. All 60 text self-attention modules, vision and `lm_head` are excluded from quantization. |
| Unsloth | `373c00b5ecb0a8ee43942b5ca08b93805de8eee4` | `quant_method=compressed-tensors`, `format=mixed-precision`. Attention projections and MLPs in zero-based layers 1, 57, 58, 59 use FP8 weights with dynamic token activation scaling; other text MLPs use group-16 NVFP4 with local activation scaling. |
| LilaRest Turbo | `782d58ea7f9cf3a148be86e153f5689a2d73238b` | `Gemma4ForCausalLM`, ModelOpt group-16 W4A4, no vision configuration; the index contains attention scale tensors and no vision/audio tensors. |

[TOPM-GEMMA-NVIDIA-CFG](https://huggingface.co/nvidia/Gemma-4-31B-IT-NVFP4/raw/4135a98a9b728a548947683219633b25682223ac/config.json), [TOPM-GEMMA-UNSLOTH-CFG](https://huggingface.co/unsloth/gemma-4-31B-it-NVFP4/raw/373c00b5ecb0a8ee43942b5ca08b93805de8eee4/config.json), [TOPM-GEMMA-TURBO-CFG](https://huggingface.co/LilaRest/gemma-4-31B-it-NVFP4-turbo/raw/782d58ea7f9cf3a148be86e153f5689a2d73238b/config.json), [TOPM-GEMMA-TURBO-INDEX](https://huggingface.co/LilaRest/gemma-4-31B-it-NVFP4-turbo/raw/782d58ea7f9cf3a148be86e153f5689a2d73238b/model.safetensors.index.json).

Turbo's publisher describes rounding the previously BF16 attention weights to NVFP4 without calibration, retaining NVIDIA's calibrated MLPs and BF16 embeddings, and removing multimodal components. The index supports the text-only structure and presence of attention scales; it does not independently establish calibration quality or equality of retained tensor values. The 31B base already has no audio encoder, so removing vision is the material modality loss. NVIDIA's card names Model Optimizer 0.42.0 while its configuration records producer 0.37.0; retain that provenance discrepancy. [TOPM-GEMMA-TURBO-CARD](https://huggingface.co/LilaRest/gemma-4-31B-it-NVFP4-turbo/raw/782d58ea7f9cf3a148be86e153f5689a2d73238b/README.md), [TOPM-GEMMA-NVIDIA-CARD](https://huggingface.co/nvidia/Gemma-4-31B-IT-NVFP4/raw/4135a98a9b728a548947683219633b25682223ac/README.md).

## Scope of Turbo's memory and speed claims

The card attributes its performance table to **one RTX PRO 6000**, `vllm bench`, random 1,000-token inputs and 200-token outputs. Its reported GPU-memory figures are 58.9 GiB for BF16, 31 GiB for NVIDIA's export and 18.5 GiB for Turbo. Those displayed values imply about **68.6% lower memory than BF16**; the card labels it 68%. This is not the serialized file size below or a prediction of available B300 KV capacity. [TOPM-GEMMA-TURBO-CARD](https://huggingface.co/LilaRest/gemma-4-31B-it-NVFP4-turbo/raw/782d58ea7f9cf3a148be86e153f5689a2d73238b/README.md).

The headline roughly 2.5× throughput comes from 1,244 versus 494 batched output tokens/s; 6.22 versus 4.56 requests/s gives roughly 36% over NVIDIA's export. The committed script selects the maximum request throughput across its load sweep without a latency cutoff. At those separate peaks, its Turbo/NVIDIA CSVs report p95 time to first token of **27.94/40.24 seconds**, respectively. Its “prefill” rate is input length divided by mean time to first token, not an isolated prefill-kernel measurement. These observations qualify the publisher experiment; they do not rank B300 engines or establish latency-constrained goodput. [TOPM-GEMMA-TURBO-BENCH](https://huggingface.co/LilaRest/gemma-4-31B-it-NVFP4-turbo/raw/782d58ea7f9cf3a148be86e153f5689a2d73238b/bench/bench.sh), [TOPM-GEMMA-TURBO-RESULTS](https://huggingface.co/LilaRest/gemma-4-31B-it-NVFP4-turbo/raw/782d58ea7f9cf3a148be86e153f5689a2d73238b/bench/results/LilaRest--gemma-4-31B-it-NVFP4-turbo.csv), [TOPM-GEMMA-NVIDIA-RESULTS](https://huggingface.co/LilaRest/gemma-4-31B-it-NVFP4-turbo/raw/782d58ea7f9cf3a148be86e153f5689a2d73238b/bench/results/nvidia--Gemma-4-31B-IT-NVFP4.csv).

Turbo reports GPQA 75.71→72.73 and MMLU Pro 85.25→83.93: losses of **2.98 and 1.32 percentage points**, approximately 3.94% and 1.55% relative. That does not support a uniform 1–2% loss across tasks. NVIDIA separately reports six selected quality metrics with 0–0.45 percentage-point differences, but uses a different GPQA baseline and incompletely pinned evaluation metadata. Neither table establishes near-BF16 quality for every metric, vision or tool workflow. [TOPM-GEMMA-TURBO-CARD](https://huggingface.co/LilaRest/gemma-4-31B-it-NVFP4-turbo/raw/782d58ea7f9cf3a148be86e153f5689a2d73238b/README.md), [TOPM-GEMMA-NVIDIA-CARD](https://huggingface.co/nvidia/Gemma-4-31B-IT-NVFP4/raw/4135a98a9b728a548947683219633b25682223ac/README.md).

## Published quality is task dependent

Red Hat's pinned cards report these **publisher measurements with thinking enabled**; they have not been reproduced here. Differences are percentage points, with each card's Google baseline as the denominator for its recovery column.

| BFCLv4 category | Google baseline | FP8-block | FP8 change | NVFP4 | NVFP4 change |
| --- | ---: | ---: | ---: | ---: | ---: |
| Overall | 70.77% | 67.59% | −3.18 | 71.24% | +0.47 |
| Single Turn | 84.99% | 85.15% | +0.16 | 84.92% | −0.07 |
| Multi-Turn | 66.25% | 67.62% | +1.37 | 68.50% | +2.25 |
| Agentic | 65.82% | 56.53% | −9.29 | 64.50% | −1.32 |

For FP8 Agentic, `56.53 / 65.82 = 85.89%` recovery means a 14.11% relative reduction, not a 9.29% relative reduction. Close instruction/reasoning scores do not erase this tool-workflow regression. These tables also do not establish that NVFP4 causally improves overall quality: paired item outputs and uncertainty are absent. [gemma-4-31b-it-FP8](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-block/raw/d7242548c457ab4b45bd3adb8937f2659af4739d/README.md), [gemma-4-31b-it-NV](https://huggingface.co/RedHatAI/gemma-4-31B-it-NVFP4/raw/5df75ccad9b74546f5be758a2a68acc2e16bbc9b/README.md).

BFCLv4's documented overall formula weights Agentic 40%, Multi-Turn 30%, Live 10%, Non-Live 10% and Hallucination 10%. The four exporter rows therefore cannot be averaged to recover Overall. Its card does not pin the evaluator commit, item counts, external search state or evaluated base SHA, so the benchmark site's current 5,088 scored cases cannot be assumed to be that run's denominator. Require per-category sample counts and item-level results in a reproduction. [RR-GM-BFCL-METHOD](https://gorilla.cs.berkeley.edu/blogs/15_bfcl_v4_web_search.html).

The cards describe repeated seeds and provide a text-only server command, but their lighteval examples request 65,536 output tokens against a 32,768 total-token server cap. A reproduction must resolve input-plus-output budgeting, rejection/truncation behavior and thinking mode explicitly. It must also pin the template and parser, evaluator/data revisions and base/quantized models. Any repaired budget is a documented new experiment, not an exact reproduction. [optimization guide](../../../reports/optimization.md).


## Interpretation

Red Hat’s FP8-block configuration declares `compressed-tensors`, 128×128 weight blocks and dynamic activation groups of 128. The NVFP4 configuration declares `nvfp4-pack-quantized`, group size 16 and local activation scaling. The published recipes preserve vision, embeddings and the output head at their original precision. These descriptions identify the export contract; no weight tensors were loaded in this audit. [gemma-4-31b-it-FP8-CFG](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-block/raw/d7242548c457ab4b45bd3adb8937f2659af4739d/config.json) [gemma-4-31b-it-NV-CFG](https://huggingface.co/RedHatAI/gemma-4-31B-it-NVFP4/raw/5df75ccad9b74546f5be758a2a68acc2e16bbc9b/config.json)

The pinned tree metadata lists the following safetensors file totals, including headers. These are reported artifact sizes, not downloaded-byte measurements or GPU memory readings.

| Artifact | Listed weight-file bytes | Decimal GB | Source |
| --- | ---: | ---: | --- |
| Google BF16 | 62,546,338,248 | 62.546 | [gemma-4-31b-it-BASE-TREE](https://huggingface.co/api/models/google/gemma-4-31B-it/tree/842da3794eaa0b77d5f08bae87a17459d91ff475?recursive=false&expand=false) |
| Red Hat FP8-block | 33,263,238,928 | 33.263 | [gemma-4-31b-it-FP8-TREE](https://huggingface.co/api/models/RedHatAI/gemma-4-31B-it-FP8-block/tree/d7242548c457ab4b45bd3adb8937f2659af4739d?recursive=false&expand=false) |
| Red Hat FP8-dynamic | 33,268,122,536 | 33.268 | [gemma-4-31b-it-FP8DYN-TREE](https://huggingface.co/api/models/RedHatAI/gemma-4-31B-it-FP8-dynamic/tree/260f2143947c491ee6c2885706df5564d80473b7?recursive=true&expand=false) |
| Red Hat NVFP4 | 23,265,401,144 | 23.265 | [gemma-4-31b-it-NV-TREE](https://huggingface.co/api/models/RedHatAI/gemma-4-31B-it-NVFP4/tree/5df75ccad9b74546f5be758a2a68acc2e16bbc9b?recursive=false&expand=false) |
| NVIDIA NVFP4 | 32,633,477,808 | 32.633 | [TOPM-GEMMA-NVIDIA-TREE](https://huggingface.co/api/models/nvidia/Gemma-4-31B-IT-NVFP4/tree/4135a98a9b728a548947683219633b25682223ac?recursive=true&expand=false) |
| Unsloth mixed NVFP4 | 24,765,757,504 | 24.766 | [TOPM-GEMMA-UNSLOTH-TREE](https://huggingface.co/api/models/unsloth/gemma-4-31B-it-NVFP4/tree/373c00b5ecb0a8ee43942b5ca08b93805de8eee4?recursive=true&expand=false) |
| LilaRest Turbo | 19,295,277,512 | 19.295 | [TOPM-GEMMA-TURBO-TREE](https://huggingface.co/api/models/LilaRest/gemma-4-31B-it-NVFP4-turbo/tree/782d58ea7f9cf3a148be86e153f5689a2d73238b?recursive=true&expand=false) |

Dividing the listed BF16 file total by the NVFP4 total gives about 2.69×, so the exporter’s fourfold parameter-bit reduction does not describe the complete artifact size. Scales and higher precision components remain, and runtime caches and workspaces add further memory. Keep the pinned BF16 checkpoint as the reference for text, vision and tool tests.

Here that 2.69× comparison is specifically **Red Hat NVFP4**. Turbo's listed files total about **17.97 GiB**, distinct from its publisher's **18.5 GiB GPU-memory** figure; NVIDIA's listed files total about 30.39 GiB and Unsloth's about 23.06 GiB. Exporter names and units must accompany every capacity claim. No observed file size proves that NVFP4 is the fastest format across decode, prefill and concurrency.

[gemma-4-31b-it-CARD](https://huggingface.co/google/gemma-4-31B-it/blob/842da3794eaa0b77d5f08bae87a17459d91ff475/README.md) [gemma-4-31b-it-NV](https://huggingface.co/RedHatAI/gemma-4-31B-it-NVFP4/blob/5df75ccad9b74546f5be758a2a68acc2e16bbc9b/README.md) [gemma-4-31b-it-FP8](https://huggingface.co/RedHatAI/gemma-4-31B-it-FP8-block/blob/d7242548c457ab4b45bd3adb8937f2659af4739d/README.md)

## Deployment rule

Pin the model revision, tokenizer/processor revision, quantization configuration, runtime commit and image digest together. A root BF16 `dtype` can coexist with quantized weights. The real contract includes serialized tensor types, scales, grouping, excluded modules, activation precision and runtime repacking. Do not cast a quantized checkpoint to BF16 and call it the original BF16 reference.

For every candidate, compare target-only quality against the appropriate reference before enabling lower-precision KV or speculation. [Precision analysis](../../../reports/precision-and-kernels.md) distinguishes NVFP4, MXFP4, FP8 and BF16. [NV4](https://developer.nvidia.com/blog/introducing-nvfp4-for-efficient-and-accurate-low-precision-inference/) [TE](https://docs.nvidia.com/deeplearning/transformer-engine/examples/fp8_primer.html)

## License provenance

The pinned Google base card and both Red Hat cards identify Apache-2.0 and link to Google’s [Gemma Apache 2.0 license page](https://ai.google.dev/gemma/apache_2), rechecked on 2026-10-15. This records the published license identity. The ZIP contains no model weights. Original model terms and derivative exporter terms remain separate from this repository’s original code and prose.
