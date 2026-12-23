# MI355X runtime and Mistral qualification

Reviewed 11 December 2026. A preview is an exact image and argument vector to try. All local GPU, latency and quality cells are **unmeasured**. Start with MI-001, the 1017 native vLLM TP8 coding baseline. MI-102 is the matched SGLang TP8/C1 candidate. The [application guide](mi355x-campaign.md) distinguishes runner eligibility from laboratory previews. For the four-way engine comparison, use the September DeepSeek weights in MI-076–079. This keeps the checkpoint, width, one-client cap and prefix-reuse policy fixed. [Campaign manifest](../config/campaigns/mi355x.csv)

| Weight family | Native vLLM | Native SGLang | Native ATOM | vLLM with ATOM |
|---|---|---|---|---|
| DeepSeek V4.1 Flash | 1017, September and AMD Quark have distinct IDs | 1017 TP8/C1 (MI-102), September port | September TP8, target alone | September TP8 probe, text only. AMD’s plugin recipe shows TP4 |
| Qwen3.8 27B | FP8 and separate quantization controls | FP8 probe | Publisher FP8 loader probe at TP1. Separate MXFP4/DFlash2 reproduction below | Exact deployment unqualified |
| Qwen4 35B A3B | Dedicated ROCm image | Dedicated ROCm image | Dedicated AMD FP8 TP1 image, FP8 KV, MTP3 | Unqualified |
| GLM 5.3 Flash | FP8 | Z.ai FP8 TP4 (MI-103), Red Hat and Quark paths | Z.ai FP8 TP4 bring-up, TP8 quality reference, text only | Unqualified |
| GLM 5.3 full | FP8 and MXFP4 experiments | Z.ai FP8 TP8 (MI-104), Red Hat and Quark experiments | Exact full FP8 export unqualified | Separate AMD MXFP4/LMCache TP4 source. Different weights and CPU cache policy |
| Kimi K3.1 Pro | Native checkpoint TP8 | TP8 port | Exact original Pro, TP8/DCP8, BF16 MLA KV, FP8 index cache. Verify AITER #7067 and strict weight loading | Published K3 plugin recipe targets the earlier checkpoint |
| Gemma 4 31B IT | BF16 and quantized controls | BF16 and quantized controls | Exact export unqualified | Unqualified |
| Mistral Small 4 / Medium 3.5 | Native FP8, TP1 then TP2 probes | Native FP8, TP1 then TP2 probes | Exact exports unqualified | Unqualified |
| Mistral Large 4 | Publisher FP8 converted at load and AMD Quark, TP4 | Publisher FP8 TP8 compatibility probe | Exact exports unqualified | Unqualified |

AMD’s native model registry, per-model recipes and plugin support table cover different model sets. The GLM Flash path covers text. For Kimi K3.1 the native recipe specifies a different attention/cache configuration from K3. The ATOM Ministral 3 8B guide targets **gfx1201 (RX 9070 XT)**. It cannot establish MI355X results for Small 4, Medium 3.5 or Large 4. [Native recipes](https://github.com/ROCm/ATOM/tree/7ef49c05b8b2bfd5bdbc8bf6754c5a32dd536139/recipes) · [Plugin guide](https://github.com/ROCm/ATOM/blob/7ef49c05b8b2bfd5bdbc8bf6754c5a32dd536139/docs/vllm_plugin_backend_guide.md) · [AMD Qwen4](https://www.amd.com/en/developer/resources/technical-articles/2026/day-0-support-for-qwen-4-0-on-amd-instinct-gpus.html)

## Four-way DeepSeek experiment

The command examples below run from the standalone MI355X kit. The campaign CSV also carries the expanded container entrypoint, args and environment. Run one server at a time. Use the same serialized test messages, output cap, sampling, requested effort, seed schedule and streams on all four. Confirm accepted request parameters from responses and logs. MI-076 uses the coding controller defaults and the other rows use different smoke defaults. Supply an explicit common request body to each timed run. Inspect tokenized length, actual reasoning/tool fields, Engram residency, KV/index formats, effective mono dispatch and admission count. A host-resident table or a different KV format changes what the comparison measures. Exclude an arm from the GPU-resident comparison if placement cannot be established.

```bash
python bench.py plan ds-0909 vllm --coding --disable-cache
python bench.py plan ds-0909 sglang
python bench.py plan ds-0909 atom
python bench.py plan ds-0909 vllm-atom
```

For the plugin, the model process must select ATOMPlatform and the ATOM DeepSeek V4.1 implementation. The controller checks the selected platform and registry entry in the pinned image before loading weights. Inspect the selected worker and model class after loading. Discovery of an installed package or successful HTTP response alone is insufficient. The plain plugin profile uses the V4 tokenizer, disables prefix caching and omits DSpark. The separately published state-checkpoint/LMCache path changes cache policy. The upstream native ATOM AgentX recipe forces an acceptance length of 3.51 for replay. Every campaign request uses ordinary decoding or genuine draft verification. [DeepSeek native](https://github.com/ROCm/ATOM/blob/7ef49c05b8b2bfd5bdbc8bf6754c5a32dd536139/recipes/DeepSeek-V4.1-Flash.md) · [DeepSeek plugin](https://github.com/ROCm/ATOM/blob/7ef49c05b8b2bfd5bdbc8bf6754c5a32dd536139/recipes/atom_vllm/DeepSeek-V4.1-Flash.md) · [AMD replay recipe](https://github.com/ROCm/ATOM/blob/7ef49c05b8b2bfd5bdbc8bf6754c5a32dd536139/recipes/DeepSeek-V4.1-Flash-Agentic.md)

## Mistral execution order

| Key | Start | Question |
|---|---|---|
| `ms4` | Small 4 FP8, TP1/C1, then TP2 | Check MoE routing, serialized chat, reasoning and function arguments. Compare engines at the same width. |
| `mm35` | Medium 3.5 FP8, TP1/C1, then TP2 | Check dense FP8, native Mistral loader on vLLM and HF path on SGLang. The vLLM hardware section names MI300X. |
| `ml4` | Large 4 publisher FP8, TP4/C1 | vLLM converts routed experts to MXFP4. Run target only, K3, then the latency-specialized K3 preset. This last change bundles a4w4 activations and specialized decode. |
| `ml4-quark` | Large 4 AMD Quark, TP4/C1 | Run the same three points with pre-quantized experts. Compare against converted publisher weights at matched activation and KV precision. |
| `ms31` | Small 3.1 24B BF16, MAX TP1 | P2 text-only baseline on a Modular-listed example. Qualify stream termination, usage accounting and tokenizer on gfx950. |

The full Hub snapshot can include both native and Transformers file layouts. Reserve disk for the entire snapshot. HBM budgeting uses the selected loader’s tensors, KV, temporary buffers and the peak per rank. Run a schema-checked two-turn tool task and inspect termination before long context. For Small and Medium, align prefix settings between engines or measure cold independent prompts and label the difference. SGLang’s published Large 4 results use other GPU families. The Large 4 specialized preset applies to small decode batches on MI355X. [vLLM Large 4 on MI355X](https://recipes.vllm.ai/mistralai/Mistral-Large-4-1T-A52B?hardware=mi355x&preset=mi355x_tp4_specialized&strategy=single_node_tp&variant=fp8) · [vLLM Mistral recipes](https://github.com/vllm-project/vllm/tree/61fffbc9c81d802c8c0b61cc647f5291e6f59f5f/recipes/models/mistralai) · [SGLang Mistral cookbooks](https://github.com/sgl-project/sglang/tree/168f85b3a1d85935da845cef2dd7fdd777329db1/docs/cookbook/autoregressive/Mistral)

```bash
python bench.py plan mm35 sglang --tp 1
python bench.py plan ml4 vllm --spec 3 --specialized
python bench.py plan ml4-quark vllm --spec 3 --specialized
python bench.py plan ms31 max
```

## Qwen 27B decode reference

AMD reports mean per-request decode rates of **535 → 1,091** on GSM8K, **443 → 913** on HumanEval and **412 → 824 tok/s** on MT-Bench. Single client, greedy, seven DFlash2 drafts, MXFP4 weights and up to 2,048 output tokens. The optimized path also changes precision of the head and drafter. These rates exclude the first token. Record TTFT, HumanEval test success and full task time separately. For reproduction use the linked build and workload, pin both target and external draft snapshots, and log compiler and GPU queue settings. The generic `q27 atom` row loads publisher FP8. [AMD test conditions](https://rocm.blogs.amd.com/software-tools-optimization/megakernel-intro/README.html) · [Pinned reproduction instructions](https://github.com/proaditya/ATOM/blob/352229d6d4a756cf58146bc5cb37519dd5d5aefd/blog_benchmark/README.md)

### Repeat the publisher workload separately

The release script accepts local target and draft paths. These revisions pin a new run. The article does not identify historical Hub SHAs for both inputs. Its Dockerfile pins the ROCm 10.0 base by digest. Record the resulting image ID and keep the downloaded prompt sets and their hashes with the run. Run in a new directory on a free MI355X.

```bash
git clone --branch qwen38-megakernels https://github.com/proaditya/ATOM.git atom-q27-src
git -C atom-q27-src checkout --detach 352229d6d4a756cf58146bc5cb37519dd5d5aefd
mkdir -p q27-models/target q27-models/draft q27-work
hf download Qwen/Qwen3.8-27B --revision 37561816e66b5b9153b1b64c10968c18c1e6f4a0 --local-dir q27-models/target
hf download incoai/Qwen3.8-27B-DFlash2 --revision 015e795645c74b1a0eeef3b570031fb62e769bc5 --local-dir q27-models/draft
docker build --iidfile q27-image.id -f atom-q27-src/blog_benchmark/Dockerfile atom-q27-src
docker run --rm --device=/dev/kfd --device=/dev/dri --group-add video --ipc=host \
  -e ROCR_VISIBLE_DEVICES=0 -e GPU_MAX_HW_QUEUES=1 \
  -e MODEL=/models/target -e DRAFT=/models/draft \
  -v "$PWD/q27-models:/models:ro" -v "$PWD/q27-work:/work" "$(cat q27-image.id)"
```

## Budget and scoring

Use the [GPU packing plan](mi355x-campaign.md#remplir-la-grille-pendant-la-qualification) for compatibility checks. Keep timed comparisons isolated. The application excludes native ATOM and MAX from this plan. Charge each trial by occupied GPUs × elapsed hours and count each plugin trial once. Reserve P2 MAX and optional llama.cpp/GGUF trials separately. For llama.cpp require an exact GGUF revision, a HIP build for gfx950, memory fit and a template match before scheduling. Transformers can provide short numerical and tokenization controls. Qualify production through the installed KServe integration with vLLM or SGLang. Native ATOM and MAX are lab tracks. Verify the plugin in a rendered vLLM pod before considering it for service. [MAX hardware](https://max.modular.com/gpu/hardware-compatibility/) · [MAX Mistral implementation](https://github.com/modular/modular/blob/0f0d62da9d2f3c75bf7e7841d7909cdb281eb62d/max/python/max/pipelines/architectures/mistral3/arch.py) · [llama.cpp HIP build](https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md)

Measure first-token and first-visible-answer latency, per-request generation speed, inter-token latency, confirmed prefix hits, real draft acceptance, valid parsed calls and tests passed per wall-clock hour. Record available request counts with p50 and p95. A measurement unavailable from one server stays missing. Run the same tasks in alternating engine order and report warmup, errors, truncations and cache state. [Benchmark protocol](mi355x-campaign.md) · [Coding pilot](mi355x-coding-pilot.md)
