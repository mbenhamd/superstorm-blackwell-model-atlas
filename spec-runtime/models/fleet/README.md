[Home](../../README.md) · [Configuration comparison](configuration.md) · [Compiler design](../../architecture/model-compiler.md) · [Qualification](../../bench/fleet.md)

# 23 checkpoints, 11 candidate text recipes

**Fleet review · 15 December 2026**

The [16 December card snapshot](card-licenses.csv) records license labels only. The [catalog decision](../../specifications/catalog.md) describes the separate use, integrity and publication requirements.

For generated media, consult the [four separate revisions](visual-revisions.csv), [candidate and control profiles](../../bench/visual-profiles.csv) and [local component checks](../../tests/check_visual_profiles.py). The names Qwen and MiniMax alone cannot identify a compatible pipeline. Qualify the exact revision, task, output and local dependencies.

Use the [per-checkpoint task audit](task-audit.md) before advertising a text, image, video or acoustic route. The [specialist profiles](../../bench/task-profiles.csv) are a separate test queue.

A new checkpoint first gets an artifact record. A new combination of existing operations gets a recipe. A mathematical difference gets a separately testable primitive or variant. A faster implementation of an existing operation gets a guarded provider path. These boundaries let the company add weight exports without forking the scheduler.

| Read this when deciding | Evidence or decision |
| --- | --- |
| Can two of the 23 use the same builder? | [Configuration analysis](configuration.md), [23 machine-readable records](checkpoints.csv) and [pairwise checker](../../tests/check_configs.py) |
| What should a model declare? | [Recipe boundaries](../../architecture/model-compiler.md), [operations and counterexamples](../../runtime/lib/schema/fleet-primitives.md) and [scale binding](../../runtime/lib/artifact/precision-map.md) |
| How do we optimize cleanly? | [C++ registration and lowering](../../runtime/engineering/cpp/model-dispatch.md), [expert tile costs](../../runtime/providers/expert-shapes.md) and [paper experiments](../../research/frontier/fleet.md) |
| How would incumbents handle these cases? | [vLLM and SGLang traces](../../research/engines/model-dispatch.md) and [TensorRT-LLM and llama.cpp](../../research/engines/native-models.md) |
| What would count as support? | [Qualification protocol](../../bench/fleet.md), [failure fixtures](../../tests/conformance/model-import.md) and [release challenges](../../tests/conformance/failures.md) |

Check [registration in both release trees](../../research/engines/registry-matrix.md) before assuming an engine can select the right class. Test legal [pipeline cuts](../../runtime/lib/plan/stage-cuts.md) and expert placement separately.

## Choose a reader

The [checkpoint table](task-audit.md) pairs every public card and revision with the first test for its intended inputs. The two configuration copies were byte-identical per row in the [recheck](configuration.md). See the [weight inventory](weight-inventory.csv) for the selected index and header evidence. Hold the dynamic FP8 Gemma export on row 21 until every scale is reconciled.

**Coverage reported by the team.** 19 complete, two partial, two empty, totaling 60/69 entries. The nine open entries are three each on 18 and 22, one on 20 and two on 23. Dataset names, results, metrics, prompt hashes and the accelerator breakdown were not supplied. These counts cannot establish a quality pass or performance result. Neither provider is marked qualified by this review.

## Which differences cost engineering time?

| Text group | First contract to challenge | Reuse to investigate |
| --- | --- | --- |
| [D41 · 01–04](deepseek.md) | Source KV, compressed candidates and indexer ownership change through the decoder. Templates can change independently. | Same graph builder with new artifact and rendering fixtures. Row 04 adds a format adapter. |
| [G53 · 05–08](glm.md) | Shared top-k selections still require layer-local latent rows. | One logical selection can feed readers with different physical pages. |
| [G53F · 09–11](glm.md) | KDA, latent history and unfinished groups of four must resume together. | Share scoring and merge operators with G53 while retaining different histories. |
| [Q38 · 12–14](qwen.md) | Convolution, Gated DeltaNet and full attention coexist. One export declares KV quantization. | Reuse layer schedule and binding tests. Re-evaluate the cache arithmetic. |
| [Q4 · 15](qwen.md) | Hashed n-grams, delayed input history, sparse attention and routed blocks. | Reuse causal lookup machinery with D41 after selecting a distinct hash and boundary rule. |
| [MS · 16](mistral.md) | Latent attention with rotary channels, routed experts and static FP8. | Reuse the dense latent reader without an indexer. |
| [MM · 17](mistral.md) | Same wrapper as 16, dense GQA with a different context ceiling. | A useful controlled test for long-history bandwidth and TP. |
| [ML · 18–19](mistral.md) | KV sources and indexer ownership cross different layer boundaries. | Reuse the dependency analysis from D41. Bind different source maps and numerical contracts. |
| [GE · 20–21](gemma.md) | One raw projection can produce two distinct cache values. | Compare single-projection and duplicated packed QKV independently per encoding. |
| [K31 · 22](kimi-inkling.md) | One-based lists, a final attention exception and large expert fanout. | Test KDA machinery without importing GLM's pooling or router. |
| [INK · 23](kimi-inkling.md) | Relative positions, four convolution histories and joint shared/routed scaling. | Reuse window and causal history storage only after resolving model-specific mathematics. |

Treat the 11 groups as a way to organize review effort. It is still possible to combine implementations across groups or split a group after observing real weights and reference execution. The [earlier portfolio](../portfolio.md) adds historical probes and capacity illustrations.
