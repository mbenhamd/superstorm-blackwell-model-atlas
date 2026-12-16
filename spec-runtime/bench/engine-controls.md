[Home](../README.md) · [Trial design](../rfc/0003-client-validation.md) · [Profile table](../runtime/adapters/http/task-api.md) · [Statistics](statistics.md)

# What to compare with vLLM and SGLang

This source inspection uses vLLM 0.35.0 at `4cc0dd4cb95e7cbe783e2532778520cfda95b914` and SGLang 1.0.0 at `168f85b3a1d85935da845cef2dd7fdd777329db1`. A router declaration is evidence about that file and revision. Enabled routes, accepted fields, serialization, supported models and installed gateway behavior need separate trials. The Sillage column describes proposals. CLIENT-01 remains open.

For generated pictures and clips, use the [separate comparison with vLLM-Omni and SGLang Diffusion](visual-serving.md). The path counts below cover discovery and the seven core operations only.

## Core path comparison

| Proposed Sillage operation | vLLM declaration | SGLang declaration | Test before matching |
| --- | --- | --- | --- |
| `GET /v1/models` | [Same path](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/entrypoints/openai/models/api_router.py#L20) | [Same path](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/entrypoints/http_server.py#L1998) | Visible, current and unique alias |
| `POST /v1/chat/completions` | [Same path](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/entrypoints/openai/chat_completion/api_router.py#L43-L45) | [Same path](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/entrypoints/http_server.py#L1873-L1881) | Real media contract, tool arguments, finish and end |
| `POST /v1/embeddings` | [Same path](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/entrypoints/pooling/embed/api_router.py#L28-L29) | [Same path](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/entrypoints/http_server.py#L1885-L1896) | Input role, dimension, normalization and duplicate order |
| `POST /v1/audio/transcriptions` | [Same path](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/entrypoints/speech_to_text/transcription/api_router.py#L48-L50) | [Same path](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/entrypoints/http_server.py#L1947-L1960) | Multipart decoding, language, flush and timing fields |
| `POST /v1/rerank` | [Same path](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/entrypoints/pooling/scoring/api_router.py#L84-L86) | [Same path](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/entrypoints/http_server.py#L2106-L2113) | Keep all indices, declared score space and tie order |
| `POST /v1/encode` | [Related `/pooling`](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/entrypoints/pooling/pooling/api_router.py#L28) | [Related `/encode`](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/entrypoints/http_server.py#L1028-L1036) | Validate requested heads and ragged offsets. An adapter may be needed. |
| `POST /v1/documents` | No dedicated match in the [routers inspected](https://github.com/vllm-project/vllm/tree/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/entrypoints) | No dedicated match in the [HTTP server inspected](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/entrypoints/http_server.py) | Compare a specialist on the same page output. A vision answer need not contain polygons. |
| `WS /v1/transcribe` | [`/v1/realtime`](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/entrypoints/speech_to_text/realtime/api_router.py#L17-L24) | [`/v1/realtime`](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/entrypoints/http_server.py#L1987-L1995) | Check upgrade, codec, acknowledgement, revisions, final segments and end. |

The five common names include discovery. Sillage targets existing client formats for three inference operations. Ranking remains an explicit project contract even though the path is shared. The scope does not include every operation of the other servers. For example, they declare a separate completions route.

## Execution and measurement

Follow the [three change trials](change-cost.md) for precise insertion points in both engines. The [attention experiment](attention-merge.md) distinguishes a source inspection, an isolated PyTorch function and a production GPU call.

| Mechanism | Existing code or paper | Smallest useful challenge |
| --- | --- | --- |
| Prefix ordering | vLLM can [rank waiting requests](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/sched/scheduler.py#L2934-L2972) and [manage block allocation](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/core/kv_cache_manager.py#L264-L499). SGLang includes [prefix and queue policies](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/schedule_policy.py#L326-L345) and [prefill admission and protection](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/schedule_policy.py#L1894-L2025). | With the same valid state and memory limits, compare the tuned policies, then one extension that estimates visible transfer time and queue impact. Pin flags. |
| Host path | Both contain Python scheduling code and compiled GPU operators. Inspect [vLLM native sources](https://github.com/vllm-project/vllm/tree/4cc0dd4cb95e7cbe783e2532778520cfda95b914/csrc) and [SGLang kernels](https://github.com/sgl-project/sglang/tree/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/kernels/aot/csrc). | Trace CPU planning, interprocess communication, device idle time and launch gaps separately. Hold kernels and effective batch constant before attributing anything to C++23. |
| Cache counters | vLLM’s [logger](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/v1/metrics/loggers.py#L675-L720) computes a ratio over prefix token queries and hits. SGLang’s [reporter](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/managers/scheduler_components/metrics_reporter.py#L828-L866) builds an effective token rate. Its [collector](https://github.com/sgl-project/sglang/blob/168f85b3a1d85935da845cef2dd7fdd777329db1/python/sglang/srt/observability/metrics_collector.py#L2188-L2213) distinguishes tiers. | Compare like-for-like raw counts and coverage over one fixed cohort. Do not average ratios, sum ranks or treat a prefill match as delivered output. Validate cold, warm, transferred and replayed cases with the [counter rules](../runtime/adapters/http/cache-policy.md). |

## Convert published mechanisms into experiments

Use the [versioned cache comparison](../research/frontier/premix.md) and [single-replica experiment](restore-study.md) before comparing a local change with a full serving system. The older engine versions in Premix are historical controls.

| Reference | What to reproduce | What can disprove the proposed benefit |
| --- | --- | --- |
| [PagedAttention](https://arxiv.org/abs/2309.06180) and [RadixAttention](https://arxiv.org/abs/2312.07104) | Measure shared prefix reuse and actual live bytes at equal memory limits. | A tuned incumbent already handles the workload within objectives. |
| [Marconi](https://arxiv.org/abs/2411.19379) | Branch a hybrid history between two recurrent checkpoints. | A textual match cannot supply a valid recurrent state. Compare replay and quality. |
| [CacheFlow](https://arxiv.org/abs/2604.25080) | Compare transfer, recomputation and overlap under shared bandwidth. | A simple restore/recompute split loses to measured overlap or its planner costs more than it saves. |
| [PARK](https://arxiv.org/abs/2611.34584v2) | Vary the pause between turns and routing while keeping the offered cohort fixed. | Affinity queues new work or retains state that is never reused. |
| [Tandem, table 1](https://arxiv.org/html/2612.14344v1) | Report full-program completion at several concurrency levels. Preserve CPU budgets and time limits. | An ordering can change with concurrency. The paper’s H100 results cannot rank these deployments. |

For every candidate mechanism, record the paper version, executable control, counterexample, expected quality, instrumentation and stop rule before tuning. Use development runs to select settings and untouched paired trials to judge the result. Preserve failures and negative results. The [four proposed tracks](QUALIFICATION.md) retain their existing thresholds. This comparison introduces no observed Sillage performance.
